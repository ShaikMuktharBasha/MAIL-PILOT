from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, JSON, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, Owned, Record


class User(Record, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str | None] = mapped_column(Text)
    google_subject: Mapped[str | None] = mapped_column(String(255), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    profile: Mapped[dict] = mapped_column(JSON, default=dict)
    preferences: Mapped[dict] = mapped_column(JSON, default=dict)


class Session(Owned, Base):
    __tablename__ = "sessions"
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    purpose: Mapped[str] = mapped_column(String(24), default="session")
    expires_at: Mapped[datetime]


class RateLimit(Base):
    __tablename__ = "rate_limits"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    count: Mapped[int]
    expires_at: Mapped[datetime] = mapped_column(index=True)


class Account(Owned, Base):
    __tablename__ = "email_accounts"
    __table_args__ = (UniqueConstraint("user_id", "provider", "email"),)
    provider: Mapped[str] = mapped_column(String(16))
    email: Mapped[str] = mapped_column(String(320))
    credentials: Mapped[str] = mapped_column(Text)
    sync_cursor: Mapped[dict] = mapped_column(JSON, default=dict)
    active: Mapped[bool] = mapped_column(default=True)


class Contact(Owned, Base):
    __tablename__ = "hr_contacts"
    __table_args__ = (UniqueConstraint("user_id", "email"),)
    name: Mapped[str] = mapped_column(String(160), default="")
    email: Mapped[str] = mapped_column(String(320))
    company: Mapped[str] = mapped_column(String(160), default="")
    role: Mapped[str] = mapped_column(String(160), default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict)


class Suppression(Owned, Base):
    __tablename__ = "suppression_list"
    __table_args__ = (UniqueConstraint("user_id", "email"),)
    email: Mapped[str] = mapped_column(String(320))
    reason: Mapped[str] = mapped_column(String(200), default="")


class Document(Owned, Base):
    __tablename__ = "resume_files"
    name: Mapped[str] = mapped_column(String(255))
    key: Mapped[str] = mapped_column(String(160), unique=True)
    media_type: Mapped[str] = mapped_column(String(140))
    size: Mapped[int]
    category: Mapped[str] = mapped_column(String(120), default="")
    version: Mapped[int] = mapped_column(default=1)
    archived: Mapped[bool] = mapped_column(default=False)


class DocumentContent(Base):
    __tablename__ = "resume_file_contents"
    key: Mapped[str] = mapped_column(ForeignKey("resume_files.key", ondelete="CASCADE"), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)


class Template(Owned, Base):
    __tablename__ = "email_templates"
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(120), default="Custom")
    subject: Mapped[str] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text)


class Campaign(Owned, Base):
    __tablename__ = "campaigns"
    name: Mapped[str] = mapped_column(String(160))
    role: Mapped[str] = mapped_column(String(160), default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    subject: Mapped[str] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text)
    account_id: Mapped[str | None] = mapped_column(ForeignKey("email_accounts.id"))
    attachment_ids: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(32), default="draft", index=True)
    mode: Mapped[str] = mapped_column(String(12), default="sandbox")
    interval_seconds: Mapped[int] = mapped_column(default=60)
    daily_limit: Mapped[int] = mapped_column(default=30)
    starts_at: Mapped[datetime | None]
    next_send_at: Mapped[datetime | None]
    approved_at: Mapped[datetime | None]


class Recipient(Owned, Base):
    __tablename__ = "campaign_recipients"
    __table_args__ = (UniqueConstraint("campaign_id", "email"),)
    campaign_id: Mapped[str] = mapped_column(ForeignKey("campaigns.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[str | None] = mapped_column(ForeignKey("hr_contacts.id", ondelete="SET NULL"))
    email: Mapped[str] = mapped_column(String(320))
    name: Mapped[str] = mapped_column(String(160), default="")
    company: Mapped[str] = mapped_column(String(160), default="")
    subject: Mapped[str] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="pending", index=True)
    personalization: Mapped[str] = mapped_column(String(24), default="none", server_default="none", index=True)
    personalization_started: Mapped[datetime | None]
    reviewed_at: Mapped[datetime | None]
    retry_at: Mapped[datetime | None]
    claimed_at: Mapped[datetime | None]
    accepted_at: Mapped[datetime | None]
    attempts: Mapped[int] = mapped_column(default=0)
    provider_id: Mapped[str | None] = mapped_column(String(512))
    thread_id: Mapped[str | None] = mapped_column(String(512))
    error: Mapped[str | None] = mapped_column(Text)


class Delivery(Owned, Base):
    __tablename__ = "email_delivery_logs"
    __table_args__ = (UniqueConstraint("recipient_id", "attempt"),)
    recipient_id: Mapped[str] = mapped_column(ForeignKey("campaign_recipients.id"), index=True)
    attempt: Mapped[int]
    outcome: Mapped[str] = mapped_column(String(32))
    detail: Mapped[str] = mapped_column(Text, default="")


class Message(Owned, Base):
    __tablename__ = "email_messages"
    __table_args__ = (UniqueConstraint("account_id", "provider_id"),)
    account_id: Mapped[str | None] = mapped_column(ForeignKey("email_accounts.id"), index=True)
    provider_id: Mapped[str | None] = mapped_column(String(512))
    thread_id: Mapped[str | None] = mapped_column(String(512), index=True)
    internet_id: Mapped[str | None] = mapped_column(String(512))
    sender: Mapped[str] = mapped_column(String(320), default="")
    recipients: Mapped[list] = mapped_column(JSON, default=list)
    cc: Mapped[list] = mapped_column(JSON, default=list)
    bcc: Mapped[list] = mapped_column(JSON, default=list)
    subject: Mapped[str] = mapped_column(String(500), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    body_format: Mapped[str] = mapped_column(String(16), default="plain", server_default="plain")
    folder: Mapped[str] = mapped_column(String(32), default="draft", index=True)
    category: Mapped[str] = mapped_column(String(64), default="General")
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    starred: Mapped[bool] = mapped_column(Boolean, default=False)
    attachment_ids: Mapped[list] = mapped_column(JSON, default=list)
    scheduled_at: Mapped[datetime | None]
    error: Mapped[str | None] = mapped_column(Text)


class Application(Owned, Base):
    __tablename__ = "applications"
    recipient_id: Mapped[str | None] = mapped_column(ForeignKey("campaign_recipients.id"), unique=True)
    company: Mapped[str] = mapped_column(String(160))
    recruiter: Mapped[str] = mapped_column(String(160), default="")
    email: Mapped[str] = mapped_column(String(320), default="")
    title: Mapped[str] = mapped_column(String(160))
    status: Mapped[str] = mapped_column(String(48), default="Interested")
    notes: Mapped[str] = mapped_column(Text, default="")
    interview_at: Mapped[datetime | None]
    last_contact_at: Mapped[datetime | None]


class Followup(Owned, Base):
    __tablename__ = "followups"
    __table_args__ = (UniqueConstraint("application_id", "sequence"),)
    application_id: Mapped[str] = mapped_column(ForeignKey("applications.id"), index=True)
    message_id: Mapped[str | None] = mapped_column(ForeignKey("email_messages.id"))
    sequence: Mapped[int] = mapped_column(default=1)
    due_at: Mapped[datetime]
    subject: Mapped[str] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24), default="pending")


class Notification(Owned, Base):
    __tablename__ = "notifications"
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(Text)
    read: Mapped[bool] = mapped_column(default=False)


class Generation(Owned, Base):
    __tablename__ = "ai_generations"
    provider: Mapped[str] = mapped_column(String(16))
    operation: Mapped[str] = mapped_column(String(60))
    output: Mapped[str] = mapped_column(Text)


class AssistantChat(Owned, Base):
    __tablename__ = "assistant_chats"
    title: Mapped[str] = mapped_column(String(100))
    provider: Mapped[str] = mapped_column(String(16))
    use_workspace: Mapped[bool] = mapped_column(Boolean)
    updated_at: Mapped[datetime] = mapped_column(index=True)
    revision: Mapped[int]


class AssistantChatTurn(Record, Base):
    __tablename__ = "assistant_chat_turns"
    __table_args__ = (UniqueConstraint("chat_id", "position"),)
    chat_id: Mapped[str] = mapped_column(ForeignKey("assistant_chats.id", ondelete="CASCADE"))
    generation_id: Mapped[str] = mapped_column(ForeignKey("ai_generations.id", ondelete="CASCADE"), unique=True)
    position: Mapped[int]
    prompt: Mapped[str] = mapped_column(Text)
    edited_reply: Mapped[str | None] = mapped_column(Text)


class ImportRun(Owned, Base):
    __tablename__ = "contact_imports"
    report: Mapped[dict] = mapped_column(JSON)


class Workflow(Owned, Base):
    __tablename__ = "automation_workflows"
    name: Mapped[str] = mapped_column(String(160))
    active: Mapped[bool] = mapped_column(default=False)
    nodes: Mapped[list] = mapped_column(JSON)


class Execution(Owned, Base):
    __tablename__ = "workflow_executions"
    workflow_id: Mapped[str] = mapped_column(ForeignKey("automation_workflows.id"), index=True)
    status: Mapped[str] = mapped_column(String(24))
    detail: Mapped[dict] = mapped_column(JSON)


class Audit(Owned, Base):
    __tablename__ = "audit_logs"
    action: Mapped[str] = mapped_column(String(80))
    target: Mapped[str] = mapped_column(String(160))
