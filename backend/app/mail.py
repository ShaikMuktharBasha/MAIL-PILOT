from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from .auth import CurrentUser, limit_request
from .config import settings
from .db import now
from .http import DB, owned, page, serialize, utc_naive
from .library import attachment_bytes, attachments
from .models import Account, Application, Campaign, Delivery, Followup, Message, Notification, Recipient, Suppression
from .providers import MailProvider, ProviderError, markdown, mime_message

router = APIRouter(prefix="/api")
FOLDERS = {"inbox", "sent", "draft", "scheduled", "archive", "starred", "important", "trash", "spam", "failed", "simulated"}
CATEGORIES = {"Recruiters", "Internship Opportunities", "Job Opportunities", "Interviews", "Assessments",
              "Offers", "Personal", "General"}


class MailData(BaseModel):
    account_id: str | None = None
    recipients: list[EmailStr] = Field(default_factory=list, max_length=20)
    cc: list[EmailStr] = Field(default_factory=list, max_length=10)
    bcc: list[EmailStr] = Field(default_factory=list, max_length=10)
    subject: str = Field(default="", max_length=500, pattern=r"^[^\r\n]*$")
    body: str = Field(default="", max_length=100_000)
    body_format: Literal["plain", "markdown"] = "plain"
    attachment_ids: list[str] = Field(default_factory=list, max_length=5)
    scheduled_at: datetime | None = None
    mode: Literal["sandbox", "live"] = "sandbox"
    action: Literal["draft", "send", "schedule", "provider_draft"] = "draft"
    confirm: bool = False


class MailPreview(BaseModel):
    body: str = Field(default="", max_length=100_000)


class MailEdit(BaseModel):
    read: bool | None = None
    starred: bool | None = None
    category: str | None = None
    folder: Literal["archive", "trash", "inbox"] | None = None


def provider_failure(error):
    return HTTPException(429 if error.status == 429 else 502, str(error))


def choose_account(db, owner, account_id):
    if not account_id:
        raise HTTPException(422, "Select a connected sender")
    account = owned(db, Account, owner, account_id)
    if not account.active:
        raise HTTPException(409, "The selected mailbox is disconnected")
    return account


def classify(subject):
    text = subject.lower()
    for markers, category in ((("interview invitation", "schedule an interview", "interview confirmation"), "Interviews"),
                              (("coding assessment", "technical assessment", "assessment invitation"), "Assessments"),
                              (("offer letter", "employment offer"), "Offers"),
                              (("internship opportunity",), "Internship Opportunities"),
                              (("job opportunity",), "Job Opportunities")):
        if any(marker in text for marker in markers):
            return category
    return "General"


def attach_reply(db, account, message):
    if not message.thread_id or not message.sender or message.folder != "inbox":
        return False
    candidate_rows = db.scalars(select(Recipient).join(Campaign).where(
        Campaign.account_id == account.id, Campaign.user_id == account.user_id,
        Recipient.user_id == account.user_id, Recipient.email == message.sender,
        Recipient.thread_id == message.thread_id, Recipient.accepted_at <= message.created_at).limit(2)).all()
    if len(candidate_rows) != 1:
        return False
    recipient = candidate_rows[0]
    if recipient.status == "replied":
        message.category = "Recruiters"
        return False
    app = db.scalar(select(Application).where(Application.recipient_id == recipient.id).with_for_update())
    if not app:
        return False
    recipient.status = "replied"
    if app.status in {"Applied", "Email Sent", "No Response"}:
        app.status = "HR Responded"
    app.last_contact_at = message.created_at
    message.category = "Recruiters"
    followups = db.scalars(select(Followup).where(Followup.application_id == app.id,
                           Followup.status.in_(["pending", "approved"]))).all()
    for followup in followups:
        followup.status = "cancelled"
        if followup.message_id:
            scheduled = db.get(Message, followup.message_id)
            if scheduled and scheduled.folder == "scheduled":
                scheduled.folder = "cancelled"
    db.add(Notification(user_id=account.user_id, title="Recruiter reply", body=message.subject or "A recruiter replied."))
    return True


@router.post("/accounts/{account_id}/sync")
def sync_account(account_id: str, request: Request, db: DB, user: CurrentUser):
    limit_request(db, request, "mailbox-sync", 5, identity=user.id)
    return synchronize_mailbox(db, user.id, account_id)


def synchronize_mailbox(db, owner_id, account_id):
    account = owned(db, Account, owner_id, account_id, lock=True)
    if not account.active:
        raise HTTPException(409, "The selected mailbox is disconnected")
    imported = replies = 0
    try:
        provider = MailProvider(db, account)
        for values in provider.recent():
            provider_id = values["provider_id"]
            row = db.scalar(select(Message).where(Message.account_id == account.id, Message.provider_id == provider_id))
            if "deleted_from" in values:
                if row and (values["deleted_from"] in {"*", row.folder}):
                    row.folder = "deleted"
                continue
            fresh = row is None
            entering_inbox = values["folder"] == "inbox" and (fresh or row.folder != "inbox")
            if fresh:
                row = Message(user_id=owner_id, account_id=account.id, **values, category=classify(values["subject"]))
                db.add(row)
                imported += 1
            else:
                for key, value in values.items():
                    if key != "body" or row.body_format != "markdown":
                        setattr(row, key, value)
            if entering_inbox:
                replied = attach_reply(db, account, row)
                replies += int(replied)
                if fresh:
                    from .workspace import trigger_workflows
                    db.flush()
                    trigger_workflows(db, row, replied)
            if fresh and row.category in {"Interviews", "Assessments", "Offers"}:
                db.add(Notification(user_id=owner_id, title=row.category, body=row.subject))
        db.commit()
    except ProviderError as error:
        db.rollback()
        if error.status == 401:
            account.active = False
            db.add(Notification(user_id=owner_id, title="Mailbox authorization expired", body="Reconnect " + account.email))
            db.commit()
        raise provider_failure(error) from None
    return {"imported": imported, "replies": replies}


@router.get("/inbox")
@router.get("/messages")
def list_messages(db: DB, user: CurrentUser, folder: str = "inbox",
                  q: Annotated[str, Query(max_length=100)] = "",
                  limit: Annotated[int, Query(ge=1, le=100)] = 30,
                  offset: Annotated[int, Query(ge=0)] = 0, unread: bool = False):
    if folder not in FOLDERS:
        raise HTTPException(422, "Unknown folder")
    query = select(Message).where(Message.user_id == user.id)
    if folder == "starred":
        query = query.where(Message.starred.is_(True))
    elif folder == "important":
        query = query.where(Message.category.in_(["Recruiters", "Interviews", "Assessments", "Offers"]))
    else:
        query = query.where(Message.folder == folder)
    if unread:
        query = query.where(Message.read.is_(False))
    if q:
        needle = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        query = query.where(Message.subject.ilike(needle, escape="\\") | Message.sender.ilike(needle, escape="\\") |
                            Message.body.ilike(needle, escape="\\"))
    return [serialize(row, "body", "bcc") for row in page(db, query, Message, limit, offset)]


@router.get("/messages/{message_id}")
def read_message(message_id: str, db: DB, user: CurrentUser):
    row = owned(db, Message, user.id, message_id)
    thread = []
    if row.thread_id:
        thread = db.scalars(select(Message).where(Message.user_id == user.id, Message.account_id == row.account_id,
                            Message.thread_id == row.thread_id).order_by(Message.created_at.desc()).limit(50)).all()
    application = None
    if row.folder == "inbox" and row.thread_id:
        application = db.scalar(select(Application).join(Recipient).join(Campaign).where(
            Application.user_id == user.id, Campaign.account_id == row.account_id, Recipient.email == row.sender,
            Recipient.thread_id == row.thread_id, Recipient.status == "replied").limit(1))
    return {**serialize(row), "thread": [serialize(item, "bcc") for item in reversed(thread) if item.id != row.id],
            "related_application": {"id": application.id, "title": application.title, "company": application.company}
            if application else None}


@router.get("/threads/{message_id}")
def read_thread(message_id: str, db: DB, user: CurrentUser):
    return read_message(message_id, db, user)["thread"]


@router.patch("/messages/{message_id}")
def update_message(message_id: str, payload: MailEdit, db: DB, user: CurrentUser):
    row = owned(db, Message, user.id, message_id, lock=True)
    values = payload.model_dump(exclude_none=True)
    if values.get("category") and values["category"] not in CATEGORIES:
        raise HTTPException(422, "Unknown category")
    if row.folder in {"sending", "scheduled"}:
        raise HTTPException(409, "This message is scheduled or sending")
    provider_values = {key: value for key, value in values.items() if key != "category"}
    if provider_values and row.provider_id and row.account_id:
        account = choose_account(db, user.id, row.account_id)
        try:
            MailProvider(db, account).change(row, provider_values)
        except ProviderError as error:
            raise provider_failure(error) from None
    for key, value in values.items():
        setattr(row, key, value)
    db.commit()
    return serialize(row)


@router.delete("/messages/{message_id}", status_code=204)
def cancel_message(message_id: str, db: DB, user: CurrentUser):
    row = owned(db, Message, user.id, message_id, lock=True)
    if row.folder not in {"draft", "scheduled"}:
        raise HTTPException(409, "Only a draft or scheduled message can be cancelled here")
    row.folder = "cancelled"
    db.commit()


def store_message(payload, db, user, row=None):
    if row and row.folder != "draft":
        raise HTTPException(409, "Only a draft can be edited")
    account = choose_account(db, user.id, payload.account_id) if payload.account_id else None
    files = attachments(db, user.id, payload.attachment_ids)
    outbound = payload.action != "draft"
    if outbound and (not payload.recipients or not payload.subject.strip() or not payload.body.strip()):
        raise HTTPException(422, "Add a recipient, subject, and message body")
    scheduled = utc_naive(payload.scheduled_at)
    if payload.action == "schedule" and (not scheduled or scheduled <= now()):
        raise HTTPException(422, "Choose a future time")
    if payload.action in {"send", "schedule"} and not payload.confirm:
        raise HTTPException(422, "Confirm the message before sending")
    if outbound and payload.mode == "live" and (settings().mail_sandbox or not account):
        raise HTTPException(409, "Live delivery requires a connected mailbox and an enabled deployment")
    if payload.action == "provider_draft" and not account:
        raise HTTPException(422, "Select a mailbox to save a provider draft")
    row = row or Message(user_id=user.id)
    for field in ("account_id", "subject", "body", "body_format", "attachment_ids"):
        setattr(row, field, getattr(payload, field))
    for field in ("recipients", "cc", "bcc"):
        setattr(row, field, list(dict.fromkeys(value.lower() for value in getattr(payload, field))))
    row.sender = account.email if account else user.email
    row.folder = "draft" if payload.action in {"draft", "provider_draft"} else (
        "simulated" if payload.mode == "sandbox" and payload.action == "send" else "scheduled")
    row.scheduled_at = scheduled if row.folder == "scheduled" and scheduled else (now() if row.folder == "scheduled" else None)
    row.category = "Sandbox" if payload.mode == "sandbox" else "General"
    db.add(row)
    db.flush()
    if payload.action == "provider_draft":
        if row.provider_id:
            raise HTTPException(409, "This draft is already saved with the provider")
        try:
            provider = MailProvider(db, account)
            envelope = mime_message(row.sender, row.recipients, row.subject, row.body, key=row.id,
                                    cc=row.cc, bcc=row.bcc, body_format=row.body_format,
                                    attachments=attachment_bytes(db, row.user_id, row.attachment_ids))
            row.provider_id = provider.draft(envelope)
        except ProviderError as error:
            raise provider_failure(error) from None
    db.commit()
    return serialize(row)


@router.post("/messages/preview")
def preview_message(payload: MailPreview, user: CurrentUser):
    return {"html": markdown.render(payload.body)}


@router.post("/messages", status_code=201)
def compose(payload: MailData, db: DB, user: CurrentUser):
    return store_message(payload, db, user)


@router.put("/messages/{message_id}")
def update_draft(message_id: str, payload: MailData, db: DB, user: CurrentUser):
    return store_message(payload, db, user, owned(db, Message, user.id, message_id, lock=True))


def send_single(db, message_id):
    followup = db.scalar(select(Followup).where(Followup.message_id == message_id))
    application = None
    if followup:
        application = db.scalar(select(Application).where(Application.id == followup.application_id).with_for_update())
        db.refresh(followup)
    row = db.scalar(select(Message).where(Message.id == message_id).with_for_update())
    if not row or row.folder != "scheduled" or row.scheduled_at > now():
        return
    if application and application.status not in {"Applied", "Email Sent", "No Response"}:
        row.folder, followup.status = "cancelled", "cancelled"
        db.commit()
        return
    if row.category == "Sandbox":
        row.folder = "simulated"
        if followup:
            followup.status = "simulated"
        db.commit()
        return
    account = db.scalar(select(Account).where(Account.id == row.account_id).with_for_update())
    blocked = db.scalar(select(Suppression.id).where(Suppression.user_id == row.user_id,
                        Suppression.email.in_(row.recipients + row.cc + row.bcc)).limit(1))
    if settings().mail_sandbox or not account or not account.active or blocked:
        row.folder, row.error = "failed", "Mailbox unavailable or recipient suppressed"
        if followup:
            followup.status = "failed"
        db.commit()
        return
    midnight = now().replace(hour=0, minute=0, second=0, microsecond=0)
    attempts = db.scalar(select(func.count()).select_from(Message).where(
        Message.account_id == account.id, Message.scheduled_at >= midnight,
        Message.folder.in_(["sending", "sent", "failed", "uncertain"])))
    attempts += db.scalar(select(func.count()).select_from(Delivery).join(Recipient).join(Campaign).where(
        Campaign.account_id == account.id, Campaign.mode == "live", Delivery.created_at >= midnight))
    from .models import User
    limit = db.get(User, row.user_id).preferences.get("daily_limit", 100)
    if attempts >= limit:
        from datetime import timedelta
        row.scheduled_at = midnight + timedelta(days=1)
        db.commit()
        return
    row.folder = "sending"
    row.scheduled_at = now()
    db.commit()
    try:
        reply = db.get(Recipient, application.recipient_id) if application and application.recipient_id else None
        thread = reply.thread_id if reply else None
        envelope = mime_message(account.email, row.recipients, row.subject, row.body, key=row.id, cc=row.cc,
                                bcc=row.bcc, attachments=attachment_bytes(db, row.user_id, row.attachment_ids),
                                body_format=row.body_format,
                                reply_to=row.internet_id or ("<" + reply.id + "@" + account.email.rsplit("@", 1)[1] + ">" if reply and thread else None))
        provider = MailProvider(db, account)
        db.commit()
        row.provider_id, row.thread_id = provider.send(envelope, thread_id=thread)
        row.folder = "sent"
        if followup:
            followup.status = "sent"
    except ProviderError as error:
        row.folder, row.error = ("uncertain" if error.ambiguous else "failed"), str(error)
        if followup:
            followup.status = row.folder
    except Exception:
        db.rollback()
        row.folder, row.error = "uncertain", "Processing was interrupted. Check the provider’s Sent folder."
        if followup:
            followup.status = "uncertain"
    db.add(Notification(user_id=row.user_id, title="Scheduled email " + row.folder, body=row.subject))
    db.commit()


@router.get("/messages/{message_id}/attachments")
def message_attachments(message_id: str, db: DB, user: CurrentUser):
    row = owned(db, Message, user.id, message_id)
    if not row.provider_id or not row.account_id:
        return [{"name": file.name, "size": file.size, "href": "/api/resumes/" + file.id + "/download"}
                for file in attachments(db, user.id, row.attachment_ids, allow_archived=True)]
    account = choose_account(db, user.id, row.account_id)
    try:
        files = MailProvider(db, account).attachments(row.provider_id)
        db.commit()
    except ProviderError as error:
        raise provider_failure(error) from None
    return [{"name": name, "size": len(data), "href": f"/api/messages/{row.id}/attachments/{index}"}
            for index, (name, _, data) in enumerate(files)]


@router.get("/messages/{message_id}/attachments/{index}")
def download_attachment(message_id: str, index: int, db: DB, user: CurrentUser):
    row = owned(db, Message, user.id, message_id)
    if not row.provider_id or not row.account_id:
        raise HTTPException(404, "Attachment not found")
    try:
        files = MailProvider(db, choose_account(db, user.id, row.account_id)).attachments(row.provider_id)
        db.commit()
    except ProviderError as error:
        raise provider_failure(error) from None
    if not 0 <= index < len(files):
        raise HTTPException(404, "Attachment not found")
    name, _, data = files[index]
    return Response(data, media_type="application/octet-stream",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name, safe='')}"})
