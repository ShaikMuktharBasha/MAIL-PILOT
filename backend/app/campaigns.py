from datetime import datetime
from typing import Annotated, Literal

from email_validator import EmailNotValidError
from fastapi import APIRouter, HTTPException, Query
from pydantic import AnyHttpUrl, BaseModel, Field
from sqlalchemy import select

from .auth import CurrentUser
from .config import settings
from .db import now
from .http import DB, owned, page, serialize, utc_naive
from .library import VARIABLE, attachments, normalized, validate_template
from .models import Account, Audit, Campaign, Contact, Delivery, Recipient, Suppression

router = APIRouter(prefix="/api/campaigns")
OUTBOUND = {"queued", "scheduled", "sending"}
PENDING = {"pending", "retry"}
MAX_RECIPIENTS = 500


class CampaignData(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    role: str = Field(default="", max_length=160)
    category: str = Field(default="Internship application", max_length=100)
    description: str = Field(default="", max_length=1500)
    industry: str = Field(default="", max_length=160)
    objective: str = Field(default="", max_length=500)
    subject: str = Field(min_length=1, max_length=500, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=20_000)
    account_id: str | None = None
    attachment_ids: list[str] = Field(default_factory=list, max_length=5)
    resume_link: AnyHttpUrl | None = None
    contact_ids: list[str] = Field(default_factory=list, max_length=MAX_RECIPIENTS)
    emails: list[str] = Field(default_factory=list, max_length=MAX_RECIPIENTS)
    exclude_previously_contacted: bool = True
    mode: Literal["sandbox", "live"] = "sandbox"
    interval_seconds: int = Field(default=60, ge=15, le=86_400)
    daily_limit: int = Field(default=30, ge=1, le=100)
    starts_at: datetime | None = None


class PreviewEdit(BaseModel):
    subject: str = Field(min_length=1, max_length=500, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=20_000)
    reviewed: bool = False
    excluded: bool = False


class Approval(BaseModel):
    confirm: Literal[True]
    recipient_count: int = Field(ge=1, le=MAX_RECIPIENTS)


def matching(db, user_id, model, emails=None):
    query = select(model.email).where(model.user_id == user_id)
    if emails is not None:
        query = query.where(model.email.in_(emails))
    return set(db.scalars(query))


def validate_sender(db, user_id, campaign):
    if campaign.mode == "sandbox":
        return
    if settings().mail_sandbox:
        raise HTTPException(409, "Live delivery is disabled for this deployment")
    if not campaign.account_id:
        raise HTTPException(422, "Select a connected mailbox for live delivery")
    account = owned(db, Account, user_id, campaign.account_id)
    if not account.active:
        raise HTTPException(409, "Reconnect the selected mailbox before sending")


def render(value, context):
    return VARIABLE.sub(lambda match: context.get(match[1]) or match[0], value)


def issues(subject, body):
    missing = sorted(set(VARIABLE.findall(subject + "\n" + body)))
    if ("{{" in subject + body or "}}" in subject + body) and not missing:
        return ["Malformed template variable"]
    return (["Missing " + value for value in missing]
            + (["Subject and body are required"] if not subject.strip() or not body.strip() else [])
            + (["Subject exceeds 500 characters"] if len(subject) > 500 else [])
            + (["Body exceeds 20,000 characters"] if len(body) > 20_000 else [])
            + (["Subject cannot contain a line break"] if "\n" in subject or "\r" in subject else []))


def recipients_query(campaign):
    return select(Recipient).where(Recipient.campaign_id == campaign.id, Recipient.user_id == campaign.user_id)


def campaign_response(db, campaign, *, include=False):
    rows = db.scalars(recipients_query(campaign).order_by(Recipient.created_at, Recipient.id)).all()
    counts = {}
    for row in rows:
        counts[row.status] = counts.get(row.status, 0) + 1
    response = {**serialize(campaign), "counts": counts, "recipient_count": len(rows),
                "reviewed_count": sum(row.reviewed_at is not None and row.status != "excluded" for row in rows),
                "personalization_pending": sum(row.personalization in {"queued", "running"} for row in rows),
                "excluded": campaign.details.get("excluded", [])}
    if include:
        response["recipients"] = [{**serialize(row), "issues": issues(row.subject, row.body)} for row in rows]
        response["documents"] = [serialize(row, "key") for row in attachments(
            db, campaign.user_id, campaign.attachment_ids, allow_archived=True)]
        response["sender"] = owned(db, Account, campaign.user_id, campaign.account_id).email if campaign.account_id else None
    return response


@router.get("")
def list_campaigns(db: DB, user: CurrentUser, limit: Annotated[int, Query(ge=1, le=100)] = 30,
                   offset: Annotated[int, Query(ge=0)] = 0):
    return [campaign_response(db, row) for row in page(db, select(Campaign).where(
        Campaign.user_id == user.id), Campaign, limit, offset)]


@router.post("", status_code=201)
def create_campaign(payload: CampaignData, db: DB, user: CurrentUser):
    validate_template(payload.subject, payload.body)
    if payload.resume_link and payload.resume_link.scheme != "https" and (settings().production or
             payload.resume_link.host not in {"localhost", "127.0.0.1"}):
        raise HTTPException(422, "Use an HTTPS resume link")
    attachments(db, user.id, payload.attachment_ids)
    if payload.account_id:
        owned(db, Account, user.id, payload.account_id)
    contact_ids = set(payload.contact_ids)
    contacts = db.scalars(select(Contact).where(Contact.user_id == user.id, Contact.id.in_(contact_ids))).all()
    if len(contacts) != len(contact_ids):
        raise HTTPException(404, "One or more contacts are unavailable")
    candidates = {}
    rejected = []
    for email, contact in [(row.email, row) for row in contacts] + [(email, None) for email in payload.emails]:
        try:
            address = normalized(email)
        except (EmailNotValidError, ValueError):
            rejected.append({"email": email[:320], "reason": "Invalid email"})
            continue
        if address in candidates:
            rejected.append({"email": address, "reason": "Duplicate recipient"})
        else:
            candidates[address] = contact
    if len(candidates) > MAX_RECIPIENTS:
        raise HTTPException(422, f"Select up to {MAX_RECIPIENTS} distinct recipients")
    suppressed = matching(db, user.id, Suppression, candidates)
    previous = set()
    if payload.exclude_previously_contacted:
        previous = set(db.scalars(select(Recipient.email).where(Recipient.user_id == user.id,
                        Recipient.email.in_(candidates), Recipient.accepted_at.is_not(None))))
    campaign = Campaign(user_id=user.id, **payload.model_dump(exclude={"contact_ids", "emails",
                        "exclude_previously_contacted", "starts_at", "category", "description", "industry", "objective", "resume_link"}), starts_at=utc_naive(payload.starts_at))
    selected = [(email, row) for email, row in candidates.items() if email not in suppressed | previous]
    rejected.extend({"email": email, "reason": "Suppressed recipient" if email in suppressed else "Previously contacted"}
                    for email in candidates if email in suppressed | previous)
    if not selected:
        raise HTTPException(422, "No eligible recipients. Check addresses or suppression preferences.")
    campaign.details = {**payload.model_dump(include={"category", "description", "industry", "objective",
                                                      "exclude_previously_contacted"}), "excluded": rejected}
    db.add(campaign)
    db.flush()
    for email, contact in selected:
        context = {"HR_NAME": (contact.name if contact else "") or "Hiring Team",
                   "COMPANY_NAME": contact.company if contact else "", "JOB_ROLE": campaign.role,
                   "CANDIDATE_NAME": user.name, "CANDIDATE_EMAIL": user.email,
                   "CANDIDATE_PHONE": user.profile.get("phone", ""), "RESUME_LINK": str(payload.resume_link) if payload.resume_link else ""}
        db.add(Recipient(user_id=user.id, campaign_id=campaign.id, email=email,
                         contact_id=contact.id if contact else None, name=context["HR_NAME"],
                         company=context["COMPANY_NAME"], subject=render(payload.subject, context),
                         body=render(payload.body, context)))
    db.commit()
    return {**campaign_response(db, campaign, include=True), "excluded": rejected}


@router.get("/{campaign_id}")
@router.get("/{campaign_id}/preview")
def get_campaign(campaign_id: str, db: DB, user: CurrentUser):
    campaign = owned(db, Campaign, user.id, campaign_id)
    return campaign_response(db, campaign, include=True)


@router.patch("/{campaign_id}/preview/{recipient_id}")
def update_preview(campaign_id: str, recipient_id: str, payload: PreviewEdit, db: DB, user: CurrentUser):
    campaign = owned(db, Campaign, user.id, campaign_id, lock=True)
    if campaign.status != "draft":
        raise HTTPException(409, "Only draft campaigns can be edited")
    row = owned(db, Recipient, user.id, recipient_id)
    if row.campaign_id != campaign.id:
        raise HTTPException(404, "Recipient not found")
    if row.personalization in {"queued", "running"} and not payload.excluded:
        raise HTTPException(409, "Wait for personalization to finish before editing this message")
    if payload.excluded:
        row.personalization = "none"
    problems = issues(payload.subject, payload.body)
    if payload.reviewed and problems and not payload.excluded:
        raise HTTPException(422, "; ".join(problems))
    row.subject, row.body = payload.subject, payload.body
    row.status = "excluded" if payload.excluded else "pending"
    row.reviewed_at = now() if payload.reviewed and not payload.excluded else None
    db.commit()
    return {**serialize(row), "issues": problems}


@router.post("/{campaign_id}/send")
def approve_campaign(campaign_id: str, payload: Approval, db: DB, user: CurrentUser):
    campaign = owned(db, Campaign, user.id, campaign_id, lock=True)
    if campaign.approved_at:
        if campaign.status in OUTBOUND | {"paused", "completed", "partially_completed", "failed"}:
            return campaign_response(db, campaign)
        raise HTTPException(409, "This campaign has already been approved")
    if campaign.status != "draft":
        raise HTTPException(409, "Only draft campaigns can be approved")
    validate_sender(db, user.id, campaign)
    attachments(db, user.id, campaign.attachment_ids)
    rows = db.scalars(recipients_query(campaign).where(Recipient.status == "pending")).all()
    if len(rows) != payload.recipient_count or any(not row.reviewed_at or row.personalization in {"queued", "running"}
                                                 or issues(row.subject, row.body) for row in rows):
        raise HTTPException(409, "Review and approve every included recipient before confirming")
    if matching(db, user.id, Suppression, [row.email for row in rows]):
        raise HTTPException(409, "An included address was suppressed. Exclude it before confirming.")
    current = now()
    campaign.approved_at = current
    campaign.next_send_at = max(campaign.starts_at or current, current)
    campaign.status = "scheduled" if campaign.next_send_at > current else "queued"
    db.add(Audit(user_id=user.id, action="campaign.approved." + campaign.mode, target=campaign.id))
    db.commit()
    return campaign_response(db, campaign)


@router.post("/{campaign_id}/{action}")
def transition(campaign_id: str, action: Literal["pause", "resume", "cancel"], db: DB, user: CurrentUser):
    campaign = owned(db, Campaign, user.id, campaign_id, lock=True)
    allowed = {"pause": OUTBOUND, "resume": {"paused"}, "cancel": OUTBOUND | {"paused", "draft"}}
    if campaign.status not in allowed[action]:
        raise HTTPException(409, "Action is unavailable for the current campaign status")
    if action == "pause":
        campaign.status = "paused"
    elif action == "resume":
        validate_sender(db, user.id, campaign)
        campaign.status = "scheduled" if (campaign.next_send_at or now()) > now() else "queued"
    else:
        campaign.status = "cancelled"
        for row in db.scalars(recipients_query(campaign).where(Recipient.status.in_(PENDING))).all():
            row.status = "cancelled"
    db.add(Audit(user_id=user.id, action="campaign." + action, target=campaign.id))
    db.commit()
    return campaign_response(db, campaign)


@router.get("/{campaign_id}/logs")
def campaign_logs(campaign_id: str, db: DB, user: CurrentUser):
    row = owned(db, Campaign, user.id, campaign_id)
    log_query = select(Delivery).join(Recipient, Delivery.recipient_id == Recipient.id).where(
        Delivery.user_id == user.id, Recipient.campaign_id == row.id)
    return [serialize(entry) for entry in page(db, log_query, Delivery, 100)]
