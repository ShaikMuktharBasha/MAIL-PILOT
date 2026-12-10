import csv
import io
import json
import re
import zipfile
from pathlib import Path
from datetime import timedelta
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import uuid4

import boto3
from cryptography.fernet import InvalidToken
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Form, HTTPException, Query, Response, UploadFile
from openpyxl import load_workbook
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .auth import CurrentUser
from .config import settings
from .db import now
from .providers import cipher
from .http import DB, owned, page, serialize
from .models import Application, Contact, Document, DocumentContent, ImportRun, Message, Recipient, Suppression, Template

router = APIRouter(prefix="/api")
FIELDS = ("name", "email", "company", "role", "industry", "location", "website", "linkedin", "source", "notes", "tags")
MAX_FILE = 5 * 1024 * 1024
MAX_ROWS = 5000
PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
VARIABLE = re.compile(r"{{\s*([A-Z_]+)\s*}}")
VARIABLES = {"HR_NAME", "COMPANY_NAME", "JOB_ROLE", "CANDIDATE_NAME", "CANDIDATE_EMAIL", "CANDIDATE_PHONE", "RESUME_LINK"}


def normalized(value):
    return validate_email(value.strip(), check_deliverability=False).normalized.lower()


def spreadsheet_cell(value):
    value = str(value or "")
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r", "\n")) else value


def csv_response(rows, filename):
    buffer = io.StringIO(newline="")
    csv.writer(buffer).writerows([spreadsheet_cell(item) for item in row] for row in rows)
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


class ContactData(BaseModel):
    name: str = Field(default="", max_length=160)
    email: EmailStr
    company: str = Field(default="", max_length=160)
    role: str = Field(default="", max_length=160)
    industry: str = Field(default="", max_length=160)
    location: str = Field(default="", max_length=160)
    website: str = Field(default="", max_length=400)
    linkedin: str = Field(default="", max_length=400)
    source: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=5000)
    tags: str = Field(default="", max_length=500)


class TemplateData(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: str = Field(default="Custom", max_length=120)
    subject: str = Field(min_length=1, max_length=500, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=20_000)


class DocumentData(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    category: str = Field(default="", max_length=120)


class ShareDocument(BaseModel):
    confirm: Literal[True]
    hours: int = Field(default=72, ge=1, le=720)


class SuppressionData(BaseModel):
    email: EmailStr
    reason: str = Field(default="Opt-out", max_length=200)


def contact_values(payload):
    return dict(name=payload.name.strip(), email=payload.email.lower(), company=payload.company.strip(),
                role=payload.role.strip(), details=payload.model_dump(exclude={"name", "email", "company", "role"}))


def contacts_query(user, q=""):
    query = select(Contact).where(Contact.user_id == user.id)
    if q:
        criteria = "%" + q.replace("%", "\\%").replace("_", "\\_") + "%"
        query = query.where(Contact.email.ilike(criteria, escape="\\") | Contact.name.ilike(criteria, escape="\\") |
                            Contact.company.ilike(criteria, escape="\\") | Contact.role.ilike(criteria, escape="\\"))
    return query


@router.get("/contacts")
def contacts(db: DB, user: CurrentUser, q: Annotated[str, Query(max_length=100)] = "",
             limit: Annotated[int, Query(ge=1, le=500)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return [serialize(row) for row in page(db, contacts_query(user, q), Contact, limit, offset)]


@router.post("/contacts", status_code=201)
def add_contact(payload: ContactData, db: DB, user: CurrentUser):
    row = Contact(user_id=user.id, **contact_values(payload))
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "This email is already in your contacts") from None
    return serialize(row)


@router.get("/contacts/export.csv")
def contact_export(db: DB, user: CurrentUser):
    rows = db.scalars(contacts_query(user).order_by(Contact.email)).yield_per(250)
    return csv_response([FIELDS, *((getattr(row, key) if key in {"name", "email", "company", "role"} else
                                    row.details.get(key, "") for key in FIELDS) for row in rows)], "contacts.csv")


@router.get("/contacts/{contact_id}")
def get_contact(contact_id: str, db: DB, user: CurrentUser):
    row = owned(db, Contact, user.id, contact_id)
    recipients = page(db, select(Recipient).where(Recipient.user_id == user.id, Recipient.email == row.email), Recipient, 25)
    applications = page(db, select(Application).where(Application.user_id == user.id, Application.email == row.email), Application, 25)
    replies = page(db, select(Message).where(Message.user_id == user.id, Message.sender == row.email), Message, 25)
    return {**serialize(row), "campaigns": [serialize(item) for item in recipients],
            "applications": [serialize(item) for item in applications], "messages": [serialize(item) for item in replies]}


@router.put("/contacts/{contact_id}")
def edit_contact(contact_id: str, payload: ContactData, db: DB, user: CurrentUser):
    row = owned(db, Contact, user.id, contact_id)
    for key, value in contact_values(payload).items():
        setattr(row, key, value)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "This email is already in your contacts") from None
    return serialize(row)


@router.delete("/contacts/{contact_id}", status_code=204)
def delete_contact(contact_id: str, db: DB, user: CurrentUser):
    db.delete(owned(db, Contact, user.id, contact_id))
    db.commit()


@router.get("/settings/suppression")
def suppressions(db: DB, user: CurrentUser):
    return [serialize(row) for row in page(db, select(Suppression).where(Suppression.user_id == user.id), Suppression, 200)]


@router.post("/settings/suppression", status_code=201)
def suppress(payload: SuppressionData, db: DB, user: CurrentUser):
    row = Suppression(user_id=user.id, email=payload.email.lower(), reason=payload.reason)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "This recipient is already suppressed") from None
    return serialize(row)


@router.delete("/settings/suppression/{record_id}", status_code=204)
def unsuppress(record_id: str, db: DB, user: CurrentUser):
    db.delete(owned(db, Suppression, user.id, record_id))
    db.commit()


def bounded_zip(data, *, maximum=55 * 1024 * 1024):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 2000 or sum(entry.file_size for entry in entries) > maximum:
            raise ValueError("Archive is too large when decompressed")
        if any(entry.flag_bits & 1 for entry in entries):
            raise ValueError("Encrypted archives are unsupported")
        return {entry.filename for entry in entries}


def spreadsheet(filename, content):
    suffix = Path(filename).suffix.lower()
    try:
        if suffix == ".csv":
            text = content.decode("utf-8-sig")
            reader = csv.reader(io.StringIO(text, newline=""), strict=True)
            return collect_rows(reader)
        if suffix == ".xlsx":
            bounded_zip(content)
            workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True, keep_links=False)
            try:
                return collect_rows(workbook.active.iter_rows(max_col=101, values_only=True))
            finally:
                workbook.close()
    except (ValueError, csv.Error, zipfile.BadZipFile, KeyError, OSError, SyntaxError) as error:
        raise HTTPException(422, "Spreadsheet could not be read. Check its format and size.") from error
    raise HTTPException(422, "Choose a UTF-8 CSV or XLSX file")


def collect_rows(reader):
    columns = list(next(iter(reader), ()))
    while columns and columns[-1] in (None, ""):
        columns.pop()
    if not columns or len(columns) > 100 or any(len(str(value or "")) > 250 for value in columns):
        raise HTTPException(422, "The sheet must have a header with 1–100 columns")
    rows = []
    for index, values in enumerate(reader, 2):
        if index > MAX_ROWS + 1:
            raise HTTPException(422, f"Import up to {MAX_ROWS} rows at a time")
        cells = [str(value).strip() if value is not None else "" for value in values[:len(columns)]]
        if any(cells) or any(value not in (None, "") for value in values[len(columns):]):
            rows.append({"line": index, "values": cells, "extra": any(value not in (None, "") for value in values[len(columns):])})
    return [str(value or "") for value in columns], rows


async def read_upload(file):
    content = await file.read(MAX_FILE + 1)
    if not content or len(content) > MAX_FILE:
        raise HTTPException(422, "Choose a file between 1 byte and 5 MB")
    return content


def check_import(db, user, rows, mapping, column_count):
    if "email" not in mapping or any(key not in FIELDS or type(index) is not int or index < 0 or index >= column_count
                                     for key, index in mapping.items()):
        raise HTTPException(422, "Map the email column and select valid contact fields")
    existing = set(db.scalars(select(Contact.email).where(Contact.user_id == user.id)))
    valid, rejected = [], []
    for row in rows:
        cells = row["values"]
        fields = {field: cells[column] if column < len(cells) else "" for field, column in mapping.items()}
        try:
            if row["extra"]:
                raise ValueError("The row has data beyond the header columns")
            candidate = ContactData(**fields)
            values = contact_values(candidate)
            if values["email"] in existing:
                rejected.append({"line": row["line"], "email": values["email"], "reason": "Duplicate"})
                continue
        except ValueError:
            rejected.append({"line": row["line"], "email": fields.get("email", "")[:320], "reason": "Invalid address or field value"})
            continue
        existing.add(values["email"])
        valid.append({"line": row["line"], "contact": values})
    return valid, rejected


@router.post("/imports/inspect")
async def inspect_import(file: UploadFile, user: CurrentUser):
    columns, rows = spreadsheet(file.filename or "", await read_upload(file))
    return {"columns": columns, "rows": rows[:10], "total": len(rows), "fields": FIELDS}


@router.post("/imports")
async def import_contacts(file: UploadFile, db: DB, user: CurrentUser, mapping: Annotated[str, Form()],
                          confirm: Annotated[bool, Form()] = False):
    import json

    try:
        fields = json.loads(mapping)
        if not isinstance(fields, dict):
            raise ValueError
    except ValueError:
        raise HTTPException(422, "Invalid column mapping") from None
    columns, rows = spreadsheet(file.filename or "", await read_upload(file))
    valid, rejected = check_import(db, user, rows, fields, len(columns))
    imported = 0
    if confirm:
        for item in valid:
            try:
                with db.begin_nested():
                    db.add(Contact(user_id=user.id, **item["contact"]))
                    db.flush()
                imported += 1
            except IntegrityError:
                rejected.append({"line": item["line"], "email": item["contact"]["email"], "reason": "Duplicate"})
    report = {"total": len(rows), "valid": len(rows) - len(rejected), "imported": imported, "rejected": rejected}
    if confirm:
        run = ImportRun(user_id=user.id, report=report)
        db.add(run)
        db.commit()
        return {**report, "id": run.id}
    return report


@router.get("/imports")
def import_history(db: DB, user: CurrentUser):
    return [serialize(run) for run in page(db, select(ImportRun).where(ImportRun.user_id == user.id), ImportRun, 30)]


@router.get("/imports/{run_id}/rejected.csv")
def import_errors(run_id: str, db: DB, user: CurrentUser):
    run = owned(db, ImportRun, user.id, run_id)
    return csv_response([["Row", "Email", "Reason"], *([row["line"], row["email"], row["reason"]]
                        for row in run.report["rejected"])], "rejected-contacts.csv")


def s3():
    config = settings()
    credentials = {}
    if config.storage_access_key:
        credentials = {"aws_access_key_id": config.storage_access_key, "aws_secret_access_key": config.storage_secret_key}
    return boto3.client("s3", endpoint_url=config.storage_endpoint or None, region_name=config.storage_region, **credentials)


def put_object(key, content, content_type):
    config = settings()
    if config.storage_bucket:
        s3().put_object(Bucket=config.storage_bucket, Key=key, Body=content, ContentType=content_type)
    else:
        path = config.storage_path / key
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as stream:
            stream.write(content)


def read_object(db, key):
    config = settings()
    if config.storage_in_database:
        stored = db.get(DocumentContent, key)
        if stored is None:
            raise FileNotFoundError(key)
        return stored.content
    if config.storage_bucket:
        body = s3().get_object(Bucket=config.storage_bucket, Key=key)["Body"]
        try:
            return body.read(MAX_FILE + 1)
        finally:
            body.close()
    return (config.storage_path / key).read_bytes()


def delete_object(key):
    config = settings()
    if config.storage_bucket:
        s3().delete_object(Bucket=config.storage_bucket, Key=key)
    else:
        (config.storage_path / key).unlink(missing_ok=True)


@router.get("/resumes")
def documents(db: DB, user: CurrentUser):
    return [serialize(row, "key") for row in page(db, select(Document).where(
        Document.user_id == user.id, Document.archived.is_(False)), Document, 200)]


@router.post("/resumes", status_code=201)
async def upload_document(file: UploadFile, db: DB, user: CurrentUser,
                          category: Annotated[str, Form(max_length=120)] = "",
                          previous_id: Annotated[str, Form()] = ""):
    content = await read_upload(file)
    name = Path((file.filename or "").replace("\\", "/")).name[:255]
    suffix = Path(name).suffix.lower()
    if suffix == ".pdf" and content.startswith(b"%PDF-"):
        media_type = PDF
    elif suffix == ".docx":
        try:
            entries = bounded_zip(content)
            if "[Content_Types].xml" not in entries or "word/document.xml" not in entries or any(
                name.lower().endswith("vbaproject.bin") for name in entries
            ):
                raise ValueError
        except (ValueError, zipfile.BadZipFile):
            raise HTTPException(422, "Choose a valid DOCX document") from None
        media_type = DOCX
    else:
        raise HTTPException(422, "Choose a valid PDF or DOCX document")
    version = owned(db, Document, user.id, previous_id).version + 1 if previous_id else 1
    key = f"{user.id}/{uuid4().hex}"
    row = Document(user_id=user.id, name=name, key=key, media_type=media_type, size=len(content), category=category, version=version)
    database_storage = settings().storage_in_database
    if not database_storage:
        put_object(key, content, media_type)
    db.add(row)
    try:
        if database_storage:
            db.flush()
            db.add(DocumentContent(key=key, content=content))
        db.commit()
    except Exception:
        if not database_storage:
            delete_object(key)
        raise
    return serialize(row, "key")


@router.get("/resumes/{document_id}/download")
def download_document(document_id: str, db: DB, user: CurrentUser, preview: bool = False):
    row = owned(db, Document, user.id, document_id)
    return document_response(db, row, preview=preview)


def document_response(db, row, *, preview=False):
    if not row or row.archived:
        raise HTTPException(404, "Document not found")
    disposition = "inline" if preview and row.media_type == PDF else "attachment"
    try:
        content = read_object(db, row.key)
    except FileNotFoundError:
        raise HTTPException(404, "Document not found") from None
    return Response(content, media_type=row.media_type,
                    headers={"Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(row.name, safe='')}",
                             "Content-Security-Policy": "sandbox; default-src 'none'"})


@router.post("/resumes/{document_id}/share")
def share_document(document_id: str, payload: ShareDocument, db: DB, user: CurrentUser):
    from .models import Audit

    row = owned(db, Document, user.id, document_id)
    if row.archived:
        raise HTTPException(404, "Document not found")
    expiration = (now() + timedelta(hours=payload.hours)).isoformat()
    contents = json.dumps({"purpose": "document-share", "id": row.id, "owner": user.id, "expiration": expiration})
    token = cipher().encrypt(contents.encode()).decode().rstrip("=")
    db.add(Audit(user_id=user.id, action="document.link_created", target=row.id))
    db.commit()
    return {"url": settings().frontend_url.rstrip("/") + "/api/resumes/share/" + token,
            "expires_at": expiration + "Z"}


@router.get("/resumes/share/{token}")
def shared_document(token: str, db: DB):
    if len(token) > 1000:
        raise HTTPException(404, "Document link not found")
    try:
        padded_token = token + "=" * (-len(token) % 4)
        value = json.loads(cipher().decrypt(padded_token.encode(), ttl=30 * 86400))
        if value["purpose"] != "document-share" or value["expiration"] < now().isoformat():
            raise ValueError
    except (InvalidToken, KeyError, ValueError):
        raise HTTPException(404, "Document link not found") from None
    return document_response(db, owned(db, Document, value["owner"], value["id"]))


@router.put("/resumes/{document_id}")
def edit_document(document_id: str, payload: DocumentData, db: DB, user: CurrentUser):
    row = owned(db, Document, user.id, document_id)
    row.name, row.category = payload.name, payload.category
    db.commit()
    return serialize(row, "key")


@router.delete("/resumes/{document_id}", status_code=204)
def archive_document(document_id: str, db: DB, user: CurrentUser):
    row = owned(db, Document, user.id, document_id)
    row.archived = True
    if user.preferences.get("default_resume") == document_id:
        user.preferences = {**user.preferences, "default_resume": ""}
    db.commit()


def attachments(db, user_id, ids, *, allow_archived=False):
    files = [owned(db, Document, user_id, item) for item in dict.fromkeys(ids)]
    if any(row.archived for row in files) and not allow_archived:
        raise HTTPException(422, "An attachment has been archived")
    if sum(row.size for row in files) > MAX_FILE:
        raise HTTPException(422, "Combined attachments must be 5 MB or less")
    return files


def attachment_bytes(db, user_id, ids):
    return [(row.name, row.media_type, read_object(db, row.key))
            for row in attachments(db, user_id, ids, allow_archived=True)]


def validate_template(subject, body):
    unknown = set(VARIABLE.findall(subject + "\n" + body)) - VARIABLES
    if unknown:
        raise HTTPException(422, "Unknown template variables: " + ", ".join(sorted(unknown)))


@router.get("/templates")
def templates(db: DB, user: CurrentUser):
    return [serialize(row) for row in page(db, select(Template).where(Template.user_id == user.id), Template, 200)]


@router.post("/templates", status_code=201)
def create_template(payload: TemplateData, db: DB, user: CurrentUser):
    validate_template(payload.subject, payload.body)
    row = Template(user_id=user.id, **payload.model_dump())
    db.add(row)
    db.commit()
    return serialize(row)


@router.put("/templates/{template_id}")
def update_template(template_id: str, payload: TemplateData, db: DB, user: CurrentUser):
    validate_template(payload.subject, payload.body)
    row = owned(db, Template, user.id, template_id)
    for field, value in payload.model_dump().items():
        setattr(row, field, value)
    db.commit()
    return serialize(row)


@router.delete("/templates/{template_id}", status_code=204)
def remove_template(template_id: str, db: DB, user: CurrentUser):
    db.delete(owned(db, Template, user.id, template_id))
    if user.preferences.get("default_template") == template_id:
        user.preferences = {**user.preferences, "default_template": ""}
    db.commit()
