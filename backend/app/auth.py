import hashlib
import secrets
import smtplib
import ssl
from datetime import UTC, timedelta
from email.message import EmailMessage
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from .config import settings
from .db import now
from .http import DB, page, serialize
from .models import Audit, RateLimit, Session, User

router = APIRouter(prefix="/api")
hasher = PasswordHasher()
cookie_name = "mailpilot_session"
dummy_hash = hasher.hash(secrets.token_urlsafe(32))
SESSION_SECONDS = 7 * 24 * 60 * 60


class Login(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class Registration(Login):
    name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=12, max_length=256)


class Recovery(BaseModel):
    email: EmailStr


class Reset(BaseModel):
    token: str = Field(min_length=32, max_length=150)
    password: str = Field(min_length=12, max_length=256)


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(default="", max_length=50)
    skills: str = Field(default="", max_length=5000)
    title: str = Field(default="", max_length=160)
    onboarded: bool = True


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def limit_request(db, request, action, maximum, *, identity=None):
    minute = int(now().replace(tzinfo=UTC).timestamp()) // 60
    client = request.client.host if request.client else "unknown"
    key = digest(f"{action}:{identity or client}:{minute}")
    statement = select(RateLimit).where(RateLimit.key == key).with_for_update()
    row = db.scalar(statement)
    if row is None:
        try:
            with db.begin_nested():
                row = RateLimit(key=key, count=0, expires_at=now() + timedelta(minutes=2))
                db.add(row)
                db.flush()
        except IntegrityError:
            row = db.scalar(statement)
    if row.count >= maximum:
        raise HTTPException(429, "Too many requests. Try again shortly.", headers={"Retry-After": "60"})
    row.count += 1
    db.commit()


def start_session(db, response, user):
    token = secrets.token_urlsafe(32)
    db.add(Session(user_id=user.id, digest=digest(token),
                   expires_at=now() + timedelta(seconds=SESSION_SECONDS)))
    db.commit()
    response.set_cookie(cookie_name, token, max_age=SESSION_SECONDS,
                        httponly=True, secure=settings().production, samesite="lax", path="/")


def current_user(db: DB, token: Annotated[str | None, Cookie(alias=cookie_name)] = None):
    if token and len(token) <= 150:
        user = db.scalar(select(User).join(Session, Session.user_id == User.id).where(
            Session.digest == digest(token), Session.expires_at > now(), Session.purpose == "session"
        ))
        if user:
            return user
    raise HTTPException(401, "Sign in to continue")


CurrentUser = Annotated[User, Depends(current_user)]


def public_user(user):
    return serialize(user, "password_hash", "google_subject")


@router.post("/auth/register", status_code=201)
def register(payload: Registration, request: Request, response: Response, db: DB):
    limit_request(db, request, "register", 10)
    user = User(email=payload.email.lower(), name=payload.name.strip(),
                password_hash=hasher.hash(payload.password))
    if not user.name:
        raise HTTPException(422, "Name is required")
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "Registration could not be completed") from None
    db.add(Audit(user_id=user.id, action="account.registered", target=user.id))
    start_session(db, response, user)
    return public_user(user)


@router.post("/auth/login")
def login(payload: Login, request: Request, response: Response, db: DB):
    limit_request(db, request, "login", 30)
    limit_request(db, request, "login-account", 8, identity=payload.email.lower())
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    try:
        valid = hasher.verify((user.password_hash if user else None) or dummy_hash, payload.password)
    except (VerifyMismatchError, InvalidHashError):
        valid = False
    if not valid or not user or not user.password_hash:
        raise HTTPException(401, "Email or password is incorrect")
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hasher.hash(payload.password)
    start_session(db, response, user)
    return public_user(user)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: DB):
    if token := request.cookies.get(cookie_name):
        db.execute(delete(Session).where(Session.digest == digest(token), Session.purpose == "session"))
        db.commit()
    response.delete_cookie(cookie_name, path="/", secure=settings().production, httponly=True, samesite="lax")


@router.post("/auth/recover", status_code=202)
def recover(payload: Recovery, request: Request, db: DB):
    limit_request(db, request, "recover", 6)
    config = settings()
    if not config.smtp_host or not config.smtp_from:
        raise HTTPException(503, "Password recovery email has not been configured")
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if user and user.password_hash:
        token = secrets.token_urlsafe(36)
        row = Session(user_id=user.id, digest=digest(token), purpose="reset",
                      expires_at=now() + timedelta(minutes=20))
        db.add(row)
        db.commit()
        message = EmailMessage()
        message["From"], message["To"], message["Subject"] = config.smtp_from, user.email, "Reset your MailPilot password"
        message.set_content(f"Open {config.frontend_url}/reset-password#token={token} within 20 minutes.")
        try:
            with smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=8) as connection:
                connection.starttls(context=ssl.create_default_context())
                if config.smtp_username:
                    connection.login(config.smtp_username, config.smtp_password)
                connection.send_message(message)
        except (OSError, smtplib.SMTPException):
            db.delete(row)
            db.commit()
    return {"status": "accepted"}


@router.post("/auth/reset", status_code=204)
def reset(payload: Reset, request: Request, db: DB):
    limit_request(db, request, "reset", 10)
    row = db.scalar(select(Session).where(Session.digest == digest(payload.token),
                    Session.purpose == "reset", Session.expires_at > now()).with_for_update())
    if not row:
        raise HTTPException(422, "Reset link is invalid or expired")
    user = db.get(User, row.user_id)
    user.password_hash = hasher.hash(payload.password)
    db.execute(delete(Session).where(Session.user_id == user.id))
    db.add(Audit(user_id=user.id, action="password.reset", target=user.id))
    db.commit()


@router.get("/users/me")
def me(user: CurrentUser):
    return public_user(user)


@router.put("/users/me")
def update_profile(payload: Profile, db: DB, user: CurrentUser):
    user.name = payload.name.strip()
    if not user.name:
        raise HTTPException(422, "Name is required")
    user.profile = payload.model_dump(exclude={"name"})
    db.commit()
    return public_user(user)


@router.get("/users/security")
def security(db: DB, user: CurrentUser):
    sessions = db.scalars(select(Session).where(Session.user_id == user.id,
                         Session.purpose == "session", Session.expires_at > now())).all()
    events = page(db, select(Audit).where(Audit.user_id == user.id), Audit, 25)
    return {"sessions": len(sessions), "events": [serialize(event) for event in events]}


@router.post("/users/security/revoke", status_code=204)
def revoke(request: Request, db: DB, user: CurrentUser):
    db.execute(delete(Session).where(Session.user_id == user.id,
                Session.digest != digest(request.cookies[cookie_name])))
    db.add(Audit(user_id=user.id, action="sessions.revoked", target=user.id))
    db.commit()
