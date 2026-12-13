from urllib.parse import parse_qs, urlsplit

import pytest

from app import accounts
from app.config import settings
from tests.conftest import register

CLIENT_ID = "test-client.apps.googleusercontent.com"


@pytest.fixture
def google_claims(monkeypatch):
    monkeypatch.setattr(settings(), "google_client_id", CLIENT_ID)
    claims = {"sub": "stable-google-subject", "email": "candidate@example.com", "email_verified": True,
              "name": "Google Candidate"}

    def verify(credential, transport, *, audience):
        assert audience == CLIENT_ID
        if credential != "verified-credential":
            raise ValueError("Invalid token")
        return dict(claims)

    monkeypatch.setattr(accounts, "verify_oauth2_token", verify)
    return claims


def challenge(client, claims):
    response = client.get("/api/auth/google/config")
    assert response.json()["client_id"] == CLIENT_ID
    assert "HttpOnly" in response.headers["set-cookie"]
    claims["nonce"] = response.json()["nonce"]


def test_google_creates_session_without_client_secret(client, google_claims):
    assert not settings().google_client_secret
    challenge(client, google_claims)
    response = client.post("/api/auth/google/credential", json={"credential": "verified-credential"})
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Google Candidate"
    assert client.get("/api/users/me").json()["id"] == response.json()["id"]
    assert client.post("/api/auth/google/credential", json={"credential": "verified-credential"}).status_code == 400
    assert client.post("/api/auth/logout").status_code == 204
    challenge(client, google_claims)
    google_claims["email"] = "updated@example.com"
    again = client.post("/api/auth/google/credential", json={"credential": "verified-credential"})
    assert again.json()["id"] == response.json()["id"]


def test_google_rejects_invalid_token_nonce_and_unverified_email(client, google_claims):
    challenge(client, google_claims)
    assert client.post("/api/auth/google/credential", json={"credential": "unverified-token"}).status_code == 401
    google_claims["nonce"] = "a-nonce-from-another-browser"
    assert client.post("/api/auth/google/credential", json={"credential": "verified-credential"}).status_code == 400
    challenge(client, google_claims)
    google_claims["email_verified"] = False
    assert client.post("/api/auth/google/credential", json={"credential": "verified-credential"}).status_code == 422
    assert client.get("/api/users/me").status_code == 401


def test_google_keeps_existing_password_accounts_separate(client, google_claims):
    register(client)
    client.post("/api/auth/logout")
    challenge(client, google_claims)
    response = client.post("/api/auth/google/credential", json={"credential": "verified-credential"})
    assert response.status_code == 409
    assert client.get("/api/users/me").status_code == 401


def test_google_redirect_sign_in_opens_everyday_email(client, google_claims, monkeypatch):
    monkeypatch.setattr(settings(), "google_client_secret", "test-secret")
    monkeypatch.setattr(accounts, "token_exchange", lambda *_args, **_kwargs: {"access_token": "test-token"})
    monkeypatch.setattr(accounts, "account_identity", lambda *_args: google_claims)
    start = client.get("/api/auth/google", follow_redirects=False)
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    response = client.get("/api/oauth/google/callback", params={"state": state, "code": "test-code"},
                          follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "http://localhost:3000/workspace/email"
    assert client.get("/api/users/me").json()["email"] == google_claims["email"]
