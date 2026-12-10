import asyncio
import logging
from datetime import timedelta

from celery import Celery
from sqlalchemy import delete, func, select

from .campaigns import OUTBOUND, PENDING, matching
from .config import settings
from .db import SessionLocal, now
from .library import attachment_bytes
from .models import Account, Application, Campaign, Delivery, Followup, Message, Notification, RateLimit, Recipient, Session, Suppression, User
from .providers import MailProvider, ProviderError, mime_message

config = settings()
celery = Celery("mailpilot", broker="memory://" if config.embedded_jobs else config.redis_url)
celery.conf.update(
    timezone="UTC", task_acks_late=True, task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1, task_ignore_result=True, broker_connection_retry_on_startup=True,
    task_always_eager=config.embedded_jobs,
    beat_schedule={"dispatch-due-mail": {"task": "mailpilot.dispatch", "schedule": 5.0},
                   "clean-expired-sessions": {"task": "mailpilot.cleanup", "schedule": 3600.0},
                   "poll-connected-mailboxes": {"task": "mailpilot.poll_mailboxes", "schedule": 300.0},
                   "workflow-tick": {"task": "mailpilot.workflow_tick", "schedule": 30.0}},
)


async def run_embedded_scheduler(stop: asyncio.Event):
    logger = logging.getLogger(__name__)
    loop = asyncio.get_running_loop()
    entries = celery.conf.beat_schedule
    due = {name: loop.time() for name in entries}
    while not stop.is_set():
        for name, entry in entries.items():
            if stop.is_set():
                return
            if loop.time() >= due[name]:
                try:
                    await asyncio.to_thread(celery.tasks[entry["task"]].apply, throw=True)
                except Exception:
                    logger.exception("Embedded task %s failed", name)
                due[name] = loop.time() + entry["schedule"]
        try:
            await asyncio.wait_for(stop.wait(), timeout=max(0, min(due.values()) - loop.time()))
        except TimeoutError:
            pass


def finish(db, campaign):
    statuses = set(db.scalars(select(Recipient.status).where(Recipient.campaign_id == campaign.id)))
    if campaign.status not in OUTBOUND or statuses & (PENDING | {"sending"}):
        return
    success = bool(statuses & {"simulated", "provider_accepted", "delivered", "replied"})
    problems = bool(statuses & {"failed", "uncertain", "suppressed", "bounced"})
    campaign.status = "partially_completed" if problems and success else "failed" if problems else "completed"
    db.add(Notification(user_id=campaign.user_id, title=f"Campaign {campaign.status.replace('_', ' ')}",
                        body=campaign.name + (" · simulated" if campaign.mode == "sandbox" else "")))


def claim(db, campaign_id):
    current = now()
    campaign = db.scalar(select(Campaign).where(Campaign.id == campaign_id).with_for_update())
    if not campaign or campaign.status not in OUTBOUND or (campaign.next_send_at and campaign.next_send_at > current):
        return None
    active = db.scalar(select(Recipient).where(Recipient.campaign_id == campaign.id, Recipient.status == "sending"))
    if active:
        return None
    row = db.scalar(select(Recipient).where(Recipient.campaign_id == campaign.id,
                    Recipient.status.in_(PENDING), (Recipient.retry_at.is_(None) | (Recipient.retry_at <= current)))
                    .order_by(Recipient.created_at, Recipient.id).limit(1).with_for_update())
    if not row:
        finish(db, campaign)
        db.commit()
        return None
    if matching(db, campaign.user_id, Suppression, [row.email]):
        row.status = "suppressed"
        row.error = "Recipient is on the suppression list"
        db.flush()
        finish(db, campaign)
        db.commit()
        return None
    midnight = current.replace(hour=0, minute=0, second=0, microsecond=0)
    daily = db.scalar(select(func.count()).select_from(Delivery).join(Recipient).where(
        Recipient.campaign_id == campaign.id, Delivery.created_at >= midnight))
    if campaign.mode == "live":
        owner = db.scalar(select(User).where(User.id == campaign.user_id).with_for_update())
        if campaign.details.get("exclude_previously_contacted", True):
            prior = db.scalar(select(Recipient.id).join(Campaign).where(Recipient.user_id == campaign.user_id,
                Recipient.campaign_id != campaign.id, Recipient.email == row.email, Campaign.mode == "live",
                (Recipient.accepted_at.is_not(None) | Recipient.status.in_(["sending", "uncertain"]))).limit(1))
            if prior:
                row.status = "suppressed"
                row.error = "Recipient already contacted or being processed in another campaign"
                db.flush()
                finish(db, campaign)
                db.commit()
                return None
        account = db.scalar(select(Account).where(Account.id == campaign.account_id).with_for_update())
        if config.mail_sandbox or not account or not account.active:
            campaign.status = "paused"
            db.add(Notification(user_id=campaign.user_id, title="Campaign paused", body="Live delivery or the sender account is unavailable."))
            db.commit()
            return None
        account_attempts = db.scalar(select(func.count()).select_from(Delivery).join(Recipient).join(Campaign).where(
            Campaign.account_id == account.id, Campaign.mode == "live", Delivery.created_at >= midnight))
        regular_attempts = db.scalar(select(func.count()).select_from(Message).where(
            Message.account_id == account.id, Message.scheduled_at >= midnight,
            Message.folder.in_(["sending", "sent", "failed", "uncertain"])))
        daily = max(daily, account_attempts + regular_attempts)
    effective_limit = min(campaign.daily_limit, owner.preferences.get("daily_limit", 100)) if campaign.mode == "live" else campaign.daily_limit
    if daily >= effective_limit:
        campaign.next_send_at = midnight + timedelta(days=1)
        db.commit()
        return None
    campaign.status = "sending"
    campaign.next_send_at = current + timedelta(seconds=campaign.interval_seconds)
    row.status, row.claimed_at, row.attempts = "sending", current, row.attempts + 1
    db.add(Delivery(user_id=row.user_id, recipient_id=row.id, attempt=row.attempts, outcome="sending"))
    db.commit()
    return row


def create_application(db, row, campaign):
    if db.scalar(select(Application.id).where(Application.recipient_id == row.id)):
        return
    application = Application(user_id=row.user_id, recipient_id=row.id, company=row.company,
                              recruiter=row.name, email=row.email, title=campaign.role or campaign.name,
                              status="Email Sent", last_contact_at=now())
    db.add(application)
    db.flush()
    candidate = db.get(User, row.user_id)
    for sequence, days in enumerate(candidate.preferences.get("followup_days", [5, 12, 20]), 1):
        db.add(Followup(user_id=row.user_id, application_id=application.id, sequence=sequence,
                        due_at=now() + timedelta(days=days), subject="Re: " + row.subject[:496],
                        body=f"Hello {row.name},\n\nI’m following up on my application and would appreciate any update you can share.\n\nThank you."))
    from .workspace import trigger_event
    trigger_event(db, row.user_id, ["application_sent"], application=application)


def record(db, row_id, outcome, detail="", *, provider_id=None, thread_id=None, retry_after=None):
    candidate = db.get(Recipient, row_id)
    if not candidate:
        return
    campaign = db.scalar(select(Campaign).where(Campaign.id == candidate.campaign_id).with_for_update()
                         .execution_options(populate_existing=True))
    row = db.scalar(select(Recipient).where(Recipient.id == row_id).with_for_update().execution_options(populate_existing=True))
    if row.status != "sending":
        return
    if outcome == "retry":
        if campaign.status == "cancelled":
            outcome = "cancelled"
        elif row.attempts >= 4:
            outcome = "failed"
        else:
            row.retry_at = now() + timedelta(seconds=max(30 * 2 ** (row.attempts - 1), retry_after or 0))
    row.status, row.error = outcome, detail or None
    delivery = db.scalar(select(Delivery).where(Delivery.recipient_id == row.id, Delivery.attempt == row.attempts))
    delivery.outcome, delivery.detail = outcome, detail
    if outcome == "provider_accepted":
        row.provider_id, row.thread_id, row.accepted_at = provider_id, thread_id, now()
        account = db.scalar(select(Account).where(Account.id == campaign.account_id).with_for_update())
        if provider_id and not db.scalar(select(Message.id).where(
            Message.account_id == account.id, Message.provider_id == provider_id
        )):
            db.add(Message(user_id=row.user_id, account_id=account.id, provider_id=provider_id, thread_id=thread_id,
                           internet_id="<" + row.id + "@" + account.email.rsplit("@", 1)[1] + ">",
                           sender=account.email, recipients=[row.email], subject=row.subject, body=row.body,
                           folder="sent", read=True, attachment_ids=campaign.attachment_ids))
        create_application(db, row, campaign)
    db.flush()
    finish(db, campaign)
    db.commit()


@celery.task(name="mailpilot.send_campaign_recipient")
def send_campaign_recipient(campaign_id):
    with SessionLocal() as db:
        row = claim(db, campaign_id)
        if row is None:
            return
        row_id = row.id
        campaign = db.get(Campaign, campaign_id)
        if campaign.mode == "sandbox":
            record(db, row_id, "simulated", "Sandbox simulation. No email was sent.")
            return
        account = db.get(Account, campaign.account_id)
        try:
            files = attachment_bytes(db, row.user_id, campaign.attachment_ids)
            envelope = mime_message(account.email, [row.email], row.subject, row.body, key=row.id, attachments=files)
            provider = MailProvider(db, account)
            db.commit()
            provider_id, thread_id = provider.send(envelope)
        except ProviderError as error:
            outcome = ("uncertain" if error.ambiguous else "retry" if error.status in (None, 429, 500, 502, 503, 504)
                       else "failed")
            db.rollback()
            record(db, row_id, outcome, str(error), retry_after=error.retry_after)
        except Exception:
            db.rollback()
            record(db, row_id, "uncertain", "Processing was interrupted. Check the provider before retrying.")
            raise
        else:
            record(db, row_id, "provider_accepted", provider_id=provider_id, thread_id=thread_id)


@celery.task(name="mailpilot.send_single")
def single_task(message_id):
    from .mail import send_single
    with SessionLocal() as db:
        send_single(db, message_id)


@celery.task(name="mailpilot.dispatch")
def dispatch():
    from .personalization import process_personalization

    current = now()
    expired_before = current - timedelta(minutes=10)
    with SessionLocal() as db:
        stale = db.scalars(select(Recipient.id).where(Recipient.status == "sending", Recipient.claimed_at < expired_before)).all()
        for row_id in stale:
            record(db, row_id, "uncertain", "Worker interrupted. Check the provider before retrying.")
        db.query(Message).filter(Message.folder == "sending", Message.scheduled_at < expired_before).update(
            {"folder": "uncertain", "error": "Worker interrupted. Check the provider’s Sent folder."})
        db.commit()
        pending_ai = db.execute(select(Campaign.user_id, func.min(Campaign.id)).join(Recipient)
            .where(Campaign.status == "draft", (Recipient.personalization == "queued") |
                   ((Recipient.personalization == "running") & (Recipient.personalization_started < current - timedelta(minutes=5))))
            .group_by(Campaign.user_id).limit(50)).all()
        campaigns = db.scalars(select(Campaign.id).where(Campaign.status.in_(OUTBOUND),
                               Campaign.next_send_at <= current).order_by(Campaign.next_send_at).limit(100)).all()
        messages = db.scalars(select(Message.id).where(Message.folder == "scheduled", Message.scheduled_at <= current)
                              .order_by(Message.scheduled_at).limit(100)).all()
    for _, campaign_id in pending_ai:
        process_personalization.delay(campaign_id)
    for row_id in campaigns:
        send_campaign_recipient.delay(row_id)
    for row_id in messages:
        single_task.delay(row_id)


@celery.task(name="mailpilot.sync_mailbox")
def sync_mailbox(owner_id, account_id):
    from fastapi import HTTPException
    from .mail import synchronize_mailbox

    with SessionLocal() as db:
        try:
            synchronize_mailbox(db, owner_id, account_id)
        except HTTPException as error:
            if error.status_code not in {404, 409}:
                from celery.utils.log import get_task_logger
                get_task_logger(__name__).warning("Mailbox sync ended with status %d", error.status_code)


@celery.task(name="mailpilot.poll_mailboxes")
def poll_mailboxes():
    with SessionLocal() as db:
        accounts = db.execute(select(Account.user_id, Account.id).where(Account.active.is_(True))).all()
    for owner_id, account_id in accounts:
        sync_mailbox.delay(owner_id, account_id)


@celery.task(name="mailpilot.workflow_tick")
def workflow_tick():
    from .workspace import run_workflow_tick
    with SessionLocal() as db:
        run_workflow_tick(db)


@celery.task(name="mailpilot.cleanup")
def cleanup():
    with SessionLocal() as db:
        current = now()
        db.execute(delete(RateLimit).where(RateLimit.expires_at < current))
        db.execute(delete(Session).where(Session.expires_at < current))
        db.commit()
