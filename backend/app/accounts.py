import json
import secrets
from functools import partial
from urllib.parse import urlsplit

from cryptography.fernet import InvalidToken
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from pydantic import BaseModel, SecretStr
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .auth import CurrentUser, current_user, limit_request, public_user, start_session
from .config import settings
from .http import DB, owned, serialize
from .models import Account, Audit, User
from .providers import (ProviderError, account_identity, authorization_url, cipher,
                        oauth_config, token_exchange)

router = APIRouter(prefix="/api")
OAUTH_COOKIE = "mailpilot_oauth"
GOOGLE_NONCE_COOKIE = "mailpilot_google_nonce"
GOOGLE_NONCE_TTL = 900
GOOGLE_CREDENTIAL_PATH = "/api/auth/google/credential"


class GoogleCredential(BaseModel):
    credential: SecretStr


def get_google_user(db, identity):
    subject = identity.get("sub")
    email = identity.get("email")
    if not isinstance(subject, str) or not 0 < len(subject) <= 255:
        raise HTTPException(422, "Google did not return an account identity")
    if identity.get("email_verified") is not True or not isinstance(email, str):
        raise HTTPException(422, "Google did not return a verified email address")
    try:
        email = validate_email(email, check_deliverability=False).normalized.lower()
    except EmailNotValidError:
        raise HTTPException(422, "Google did not return a valid email address") from None

    user = db.scalar(select(User).where(User.google_subject == subject))
    if user:
        return user
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "This email already has a MailPilot account. Use your existing sign-in method.")

    name = identity.get("name")
    name = name.strip() if isinstance(name, str) else ""
    try:
        with db.begin_nested():
            user = User(email=email, name=(name or email)[:160], google_subject=subject)
            db.add(user)
            db.flush()
            db.add(Audit(user_id=user.id, action="account.registered.google", target=user.id))
    except IntegrityError:
        user = db.scalar(select(User).where(User.google_subject == subject))
        if not user:
            raise HTTPException(409, "This email already has a MailPilot account. Use your existing sign-in method.") from None
    return user


@router.get("/auth/google/config")
def google_config(response: Response):
    config = settings()
    if not config.google_client_id or len(config.secret_key) < 32:
        return {"enabled": False}
    nonce = secrets.token_urlsafe(32)
    binding = cipher().encrypt(("google-signin:" + nonce).encode()).decode()
    response.set_cookie(GOOGLE_NONCE_COOKIE, binding, max_age=GOOGLE_NONCE_TTL, httponly=True,
                        samesite="lax", secure=config.production, path=GOOGLE_CREDENTIAL_PATH)
    return {"enabled": True, "client_id": config.google_client_id, "nonce": nonce}


@router.post("/auth/google/credential")
def google_credential(payload: GoogleCredential, request: Request, response: Response, db: DB):
    config = settings()
    if not config.google_client_id or len(config.secret_key) < 32:
        raise HTTPException(503, "Google sign-in has not been configured")
    credential = payload.credential.get_secret_value()
    if not 0 < len(credential) <= 8192:
        raise HTTPException(422, "Google returned an invalid sign-in credential")
    try:
        binding = cipher().decrypt(request.cookies[GOOGLE_NONCE_COOKIE].encode(), ttl=GOOGLE_NONCE_TTL)
    except (KeyError, InvalidToken):
        raise HTTPException(400, "Google sign-in expired. Reload the sign-in page and try again.") from None
    limit_request(db, request, "google-signin", 30)
    try:
        identity = verify_oauth2_token(credential, partial(GoogleRequest(), timeout=10), audience=config.google_client_id)
    except TransportError:
        raise HTTPException(503, "Google sign-in is temporarily unavailable. Try again shortly.") from None
    except (ValueError, GoogleAuthError):
        raise HTTPException(401, "Google could not verify this sign-in. Try again.") from None
    nonce = identity.get("nonce")
    if not isinstance(nonce, str) or not secrets.compare_digest(binding, ("google-signin:" + nonce).encode()):
        raise HTTPException(400, "Google sign-in did not match this browser. Reload the sign-in page and try again.")
    user = get_google_user(db, identity)
    start_session(db, response, user)
    response.delete_cookie(GOOGLE_NONCE_COOKIE, path=GOOGLE_CREDENTIAL_PATH, secure=config.production,
                           httponly=True, samesite="lax")
    return public_user(user)


def google_oauth_origin(request: Request) -> str:
    # The frontend proxy passes the external hostname. Only configured origins
    # can select a callback, and forwarded headers never supply the scheme.
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    origins = settings().frontend_origins
    return next((origin for origin in origins if urlsplit(origin).netloc.lower() == host.lower()), origins[0])


def oauth_start(provider, origin, owner=None):
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    url = authorization_url(provider, state, verifier, origin)
    payload = cipher().encrypt(json.dumps({"provider": provider, "owner": owner, "origin": origin,
                                         "state": state, "verifier": verifier}).encode()).decode()
    response = RedirectResponse(url)
    response.set_cookie(OAUTH_COOKIE, payload, max_age=600, httponly=True,
                        samesite="lax", secure=settings().production, path="/api")
    return response


def oauth_finish(provider, request, db, state, code):
    if not code or not state or len(state) > 200 or len(code) > 5000:
        raise HTTPException(400, "Authorization was cancelled or the callback is invalid")
    try:
        payload = json.loads(cipher().decrypt(request.cookies[OAUTH_COOKIE].encode(), ttl=600))
    except (KeyError, InvalidToken):
        raise HTTPException(400, "Authorization session has expired") from None
    if payload["provider"] != provider or not secrets.compare_digest(payload["state"], state):
        raise HTTPException(400, "Authorization state is invalid")
    primary = settings().frontend_origins[0]
    origin = payload.get("origin", primary)
    expected_origin = primary if provider == "outlook" else google_oauth_origin(request)
    if origin != expected_origin:
        raise HTTPException(400, "Authorization was started on another MailPilot address")
    user = None
    if provider != "google":
        user = current_user(db, request.cookies.get("mailpilot_session"))
        if user.id != payload["owner"]:
            raise HTTPException(403, "Authorization does not match this workspace")
    try:
        token = token_exchange(provider, grant_type="authorization_code", code=code,
                               code_verifier=payload["verifier"], origin=origin)
        identity = account_identity(provider, token["access_token"])
    except (ProviderError, KeyError):
        raise HTTPException(502, "The email provider could not complete authorization") from None
    if not identity.get("email") or (provider != "outlook" and identity.get("email_verified") is not True):
        raise HTTPException(422, "The provider did not return a verified email address")
    email = identity["email"].lower()
    root = origin
    if provider == "google":
        user = get_google_user(db, identity)
        response = RedirectResponse(root + "/workspace/email", status_code=303)
        start_session(db, response, user)
    else:
        account = db.scalar(select(Account).where(Account.user_id == user.id, Account.provider == provider,
                                                  Account.email == email).with_for_update())
        if not token.get("refresh_token") and account and account.credentials:
            previous = json.loads(cipher().decrypt(account.credentials.encode()))
            token["refresh_token"] = previous.get("refresh_token")
        if not token.get("refresh_token"):
            raise HTTPException(422, "The provider did not grant offline access. Reconnect and approve the requested permissions.")
        encrypted = cipher().encrypt(json.dumps(token).encode()).decode()
        if account:
            account.credentials, account.active = encrypted, True
        else:
            account = Account(user_id=user.id, provider=provider, email=email, credentials=encrypted)
            db.add(account)
            try:
                db.flush()
            except IntegrityError:
                raise HTTPException(409, "This mailbox was connected by another request. Reopen connected accounts.") from None
        db.add(Audit(user_id=user.id, action="mailbox.connected", target=account.id))
        db.commit()
        response = RedirectResponse(root + "/workspace/settings/accounts", status_code=303)
    response.delete_cookie(OAUTH_COOKIE, path="/api", secure=settings().production, httponly=True, samesite="lax")
    return response


@router.get("/auth/google")
def google(request: Request):
    config = settings()
    if not config.google_client_id or not config.google_client_secret or len(config.secret_key) < 32:
        return RedirectResponse(config.frontend_url.rstrip("/") + "/login?google=unconfigured", status_code=303)
    return oauth_start("google", google_oauth_origin(request))


@router.get("/oauth/google/callback")
def google_callback(request: Request, db: DB, state: str = "", code: str = ""):
    return oauth_finish("google", request, db, state, code)


@router.get("/accounts")
def accounts(db: DB, user: CurrentUser):
    rows = db.scalars(select(Account).where(Account.user_id == user.id, Account.active.is_(True))
                      .order_by(Account.created_at.desc())).all()
    config = settings()
    options = {name: bool(oauth_config(name)[0] and oauth_config(name)[1] and len(config.secret_key) >= 32)
               for name in ("gmail", "outlook")}
    return {"accounts": [serialize(row, "credentials", "sync_cursor") for row in rows],
            "configured": options, "sandbox": config.mail_sandbox}


@router.get("/accounts/oauth/{provider}")
def connect(provider: str, user: CurrentUser, request: Request):
    if provider not in {"gmail", "outlook"}:
        raise HTTPException(404, "Unknown mailbox provider")
    if provider == "outlook" and google_oauth_origin(request) != settings().frontend_origins[0]:
        raise HTTPException(400, "Connect Outlook from the original MailPilot address")
    return oauth_start(provider, google_oauth_origin(request), user.id)


@router.get("/accounts/oauth/{provider}/callback")
def connect_callback(provider: str, request: Request, db: DB, state: str = "", code: str = ""):
    if provider not in {"gmail", "outlook"}:
        raise HTTPException(404, "Unknown mailbox provider")
    return oauth_finish(provider, request, db, state, code)


@router.delete("/accounts/{account_id}", status_code=204)
def disconnect(account_id: str, db: DB, user: CurrentUser):
    account = owned(db, Account, user.id, account_id, lock=True)
    account.credentials = ""
    account.active = False
    db.add(Audit(user_id=user.id, action="mailbox.disconnected", target=account.id))
    db.commit()
