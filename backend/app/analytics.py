import csv
import io
from collections import Counter
from datetime import UTC, timedelta

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from .auth import CurrentUser
from .db import now
from .http import DB, page
from .models import Account, Application, Campaign, Delivery, Followup, Message, Recipient

router = APIRouter(prefix="/api/analytics")


def count(db, model, owner, *conditions):
    return db.scalar(select(func.count()).select_from(model).where(model.user_id == owner, *conditions))


def item(row, label, date):
    return {"id": row.id, "label": label, "at": date.replace(tzinfo=UTC)}


@router.get("/dashboard")
def dashboard(db: DB, user: CurrentUser):
    owner = user.id
    sent = count(db, Message, owner, Message.folder == "sent")
    received = count(db, Message, owner, Message.folder == "inbox")
    accepted = count(db, Recipient, owner, Recipient.accepted_at.is_not(None),
                     Recipient.provider_id.not_in(select(Message.provider_id).where(Message.user_id == owner,
                         Message.folder == "sent", Message.provider_id.is_not(None))))
    since = now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=13)
    dates = db.execute(select(Message.created_at, Message.folder).where(
        Message.user_id == owner, Message.created_at >= since, Message.folder.in_(["inbox", "sent"])))
    activity = Counter((date.date(), folder) for date, folder in dates)
    live_accepts = db.scalars(select(Recipient.accepted_at).where(
        Recipient.user_id == owner, Recipient.accepted_at >= since,
        Recipient.provider_id.not_in(select(Message.provider_id).where(Message.user_id == owner,
            Message.folder == "sent", Message.provider_id.is_not(None)))))
    activity.update((date.date(), "sent") for date in live_accepts)
    days = [(since + timedelta(days=offset)).date() for offset in range(14)]
    recent = lambda model, *criteria: page(db, select(model).where(model.user_id == owner, *criteria), model, 5)
    return {
        "totals": {
            "sent": sent + accepted, "received": received,
            "campaigns": count(db, Campaign, owner, Campaign.status.in_(["scheduled", "queued", "sending", "paused"])),
            "applications": count(db, Application, owner, Application.status.not_in(["Interested", "Not Applied"])),
            "replies": count(db, Recipient, owner, Recipient.status == "replied"),
            "followups": count(db, Followup, owner, Followup.status == "pending", Followup.due_at <= now()),
            "failed": count(db, Recipient, owner, Recipient.status == "failed") + count(db, Message, owner, Message.folder == "failed"),
            "accounts": count(db, Account, owner, Account.active.is_(True)),
        },
        "activity": [{"day": date.strftime("%d %b"), "sent": activity[date, "sent"],
                      "received": activity[date, "inbox"]} for date in days],
        "campaigns": [item(row, row.name, row.created_at) for row in recent(Campaign)],
        "replies": [item(row, row.subject, row.created_at) for row in recent(Message, Message.category == "Recruiters", Message.folder == "inbox")],
        "followups": [item(row, row.subject, row.due_at) for row in recent(Followup, Followup.status == "pending")],
        "scheduled": [item(row, row.subject, row.scheduled_at) for row in recent(Message, Message.folder == "scheduled") if row.scheduled_at],
    }


def delivery_report(db, user):
    statuses = dict(db.execute(select(Recipient.status, func.count()).where(
        Recipient.user_id == user.id).group_by(Recipient.status)).all())
    applications = dict(db.execute(select(Application.status, func.count()).where(
        Application.user_id == user.id).group_by(Application.status)).all())
    accepted = count(db, Recipient, user.id, Recipient.accepted_at.is_not(None))
    current = now()
    campaigns = db.execute(select(Campaign.id, Campaign.name, Recipient.status, func.count(Recipient.id))
                           .outerjoin(Recipient, Recipient.campaign_id == Campaign.id)
                           .where(Campaign.user_id == user.id)
                           .group_by(Campaign.id, Campaign.name, Recipient.status)).all()
    comparison = {}
    for campaign_id, name, status, total in campaigns:
        row = comparison.setdefault(campaign_id, {"name": name, "accepted": 0, "replies": 0, "failed": 0, "simulated": 0})
        if status in {"provider_accepted", "delivered", "replied", "bounced"}:
            row["accepted"] += total
        if status == "replied":
            row["replies"] += total
        if status in {"failed", "uncertain", "bounced"}:
            row["failed"] += total
        if status == "simulated":
            row["simulated"] += total
    start = current.replace(hour=0, minute=0, second=0, microsecond=0)
    start -= timedelta(days=start.weekday() + 49)
    outreach = Counter((date.date() - timedelta(days=date.weekday()))
                       for date in db.scalars(select(Recipient.accepted_at).where(
                           Recipient.user_id == user.id, Recipient.accepted_at >= start)))
    weeks = [(start + timedelta(weeks=index)).date() for index in range(8)]
    applied = Counter(date.strftime("%Y-%m") for date in db.scalars(select(Application.created_at).where(
        Application.user_id == user.id, Application.created_at >= current - timedelta(days=200),
        Application.status.not_in(["Interested", "Not Applied"]))))
    replies_times = db.execute(select(Recipient.accepted_at, func.min(Message.created_at))
                              .select_from(Recipient).join(Campaign, Campaign.id == Recipient.campaign_id)
                              .join(Message, (Message.account_id == Campaign.account_id) & (Message.thread_id == Recipient.thread_id) &
                                    (Message.sender == Recipient.email) & (Message.created_at >= Recipient.accepted_at))
                              .where(Recipient.user_id == user.id, Message.user_id == user.id, Recipient.status == "replied")
                              .group_by(Recipient.id, Recipient.accepted_at)).all()
    response_hours = [(replied - sent).total_seconds() / 3600 for sent, replied in replies_times]
    return {"attempted": count(db, Delivery, user.id, Delivery.outcome != "simulated"),
            "provider_accepted": accepted, "confirmed_deliveries": statuses.get("delivered", 0),
            "replies": statuses.get("replied", 0), "bounces": statuses.get("bounced", 0),
            "simulated": statuses.get("simulated", 0), "failed": statuses.get("failed", 0),
            "reply_rate": round(100 * statuses.get("replied", 0) / accepted, 1) if accepted else 0,
            "application_status": applications, "campaign_performance": list(comparison.values()),
            "weekly_outreach": [{"name": date.strftime("%d %b"), "total": outreach[date]} for date in weeks],
            "monthly_applications": [{"name": name, "total": total} for name, total in sorted(applied.items())],
            "average_response_hours": round(sum(response_hours) / len(response_hours), 1) if response_hours else None}


@router.get("/report")
def report(db: DB, user: CurrentUser):
    return delivery_report(db, user)


@router.get("/report.csv")
def report_csv(db: DB, user: CurrentUser):
    report_data = delivery_report(db, user)
    applications = report_data.pop("application_status")
    comparisons = report_data.pop("campaign_performance")
    weeks = report_data.pop("weekly_outreach")
    months = report_data.pop("monthly_applications")
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["Metric", "Value"])
    writer.writerows(report_data.items())
    writer.writerows((f"Applications: {status}", total) for status, total in applications.items())
    writer.writerows(("Outreach week " + row["name"], row["total"]) for row in weeks)
    writer.writerows(("Applications month " + row["name"], row["total"]) for row in months)
    writer.writerow([])
    writer.writerow(["Campaign", "Provider accepted", "Replies", "Failed or uncertain", "Simulated"])
    from .library import spreadsheet_cell
    writer.writerows((spreadsheet_cell(row["name"]), row["accepted"], row["replies"], row["failed"], row["simulated"])
                     for row in comparisons)
    return Response(stream.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="mailpilot-report.csv"'})
