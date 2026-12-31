from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import select

from app import accounts, mail, worker, workspace
from app.config import settings
from app.db import SessionLocal, now
from app.main import app
from app.models import Account, Application, Campaign, Delivery, Document, DocumentContent, Followup, Message, Recipient
from app.providers import ProviderError, cipher
from tests.conftest import register


def test_auth_and_tenant_isolation(client):
    assert client.get("/api/users/me").status_code == 401
    register(client)
    response = client.post("/api/contacts", json={"email": "hr@example.com", "name": "Recruiter"})
    assert response.status_code == 201, response.text
    contact = response.json()
    with TestClient(app) as other:
        register(other, "Other User", "other@example.com")
        assert other.get("/api/contacts/" + contact["id"]).status_code == 404
        assert other.post("/api/campaigns", json={"name": "Campaign", "subject": "Subject", "body": "Body",
                          "contact_ids": [contact["id"]]}).status_code == 404
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/users/me").status_code == 401
    assert client.post("/api/auth/login", json={"email": "candidate@example.com", "password": "incorrect"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "candidate@example.com", "password": "an-example-password"}).status_code == 200
    assert client.post("/api/contacts", json={"email": "blocked@example.com"}, headers={"Origin": "https://unrelated.example"}).status_code == 403


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
def test_import_review_mapping_and_duplicates(client, kind):
    register(client)
    rows = [("Work address", "Employer"), ("hr@example.com", "Acme"), ("bad", "Invalid"), ("HR@example.com", "Dup")]
    if kind == "csv":
        content = "\n".join(",".join(row) for row in rows).encode()
    else:
        workbook = Workbook()
        for row in rows:
            workbook.active.append(row)
        buffer = BytesIO()
        workbook.save(buffer)
        content = buffer.getvalue()
    files = {"file": ("recruiters." + kind, content)}
    inspected = client.post("/api/imports/inspect", files=files)
    assert inspected.json()["columns"] == ["Work address", "Employer"]
    mapping = '{"email": 0, "company": 1}'
    invalid = client.post("/api/imports", files=files, data={"mapping": '{"email": 99}'})
    assert invalid.status_code == 422
    review = client.post("/api/imports", files=files, data={"mapping": mapping}).json()
    assert (review["total"], review["valid"], review["imported"]) == (3, 1, 0)
    assert client.get("/api/contacts").json() == []
    result = client.post("/api/imports", files=files, data={"mapping": mapping, "confirm": True}).json()
    assert result["imported"] == 1
    assert {item["reason"] for item in result["rejected"]} == {"Duplicate", "Invalid address or field value"}
    assert "Duplicate" in client.get(f'/api/imports/{result["id"]}/rejected.csv').text
    assert client.get("/api/contacts").json()[0]["company"] == "Acme"


@pytest.mark.parametrize("database_storage", [False, True])
def test_private_documents(client, monkeypatch, database_storage):
    monkeypatch.setattr(settings(), "storage_in_database", database_storage)
    register(client)
    assert client.post("/api/resumes", files={"file": ("bad.pdf", b"not a PDF")}).status_code == 422
    content = b"%PDF-1.5\nTest payload"
    created = client.post("/api/resumes", files={"file": ("resume.pdf", content)})
    assert created.status_code == 201, created.text
    data = created.json()
    if database_storage:
        with SessionLocal() as db:
            key = db.get(Document, data["id"]).key
            assert db.get(DocumentContent, key).content == content
            assert not (settings().storage_path / key).exists()
    route = f'/api/resumes/{data["id"]}/download'
    assert "key" not in data
    assert client.get(route).content == content
    assert client.post(f'/api/resumes/{data["id"]}/share', json={"confirm": False}).status_code == 422
    link = client.post(f'/api/resumes/{data["id"]}/share', json={"confirm": True}).json()["url"].replace("http://localhost:3000", "")
    with TestClient(app) as guest:
        assert guest.get(link).content == content
        assert guest.get(link + "invalid").status_code == 404
    with TestClient(app) as other:
        register(other, "Other User", "other@example.com")
        assert other.get(route).status_code == 404
    assert client.delete(f'/api/resumes/{data["id"]}').status_code == 204
    assert client.get(route).status_code == 404
    assert client.get(link).status_code == 404


def create_reviewed_campaign(client, *, mode="sandbox", account_id=None):
    contact = client.post("/api/contacts", json={"email": "hr@example.com", "name": "Nora", "company": "Acme"}).json()
    file = client.post("/api/resumes", files={"file": ("resume.pdf", b"%PDF-1.5\nResume")}).json()
    response = client.post("/api/campaigns", json={"name": "Internship outreach", "role": "Java Intern",
                           "subject": "{{JOB_ROLE}} at {{COMPANY_NAME}}", "body": "Hello {{HR_NAME}},\n{{CANDIDATE_NAME}}",
                           "mode": mode, "account_id": account_id, "contact_ids": [contact["id"]],
                           "emails": ["hr@example.com", "invalid"], "attachment_ids": [file["id"]]})
    assert response.status_code == 201, response.text
    campaign = response.json()
    recipient = campaign["recipients"][0]
    assert campaign["recipient_count"] == 1 and len(campaign["excluded"]) == 2
    assert recipient["subject"] == "Java Intern at Acme" and recipient["body"] == "Hello Nora,\nTaylor Candidate"
    link = f'/api/campaigns/{campaign["id"]}'
    assert client.post(link + "/send", json={"confirm": True, "recipient_count": 1}).status_code == 409
    approval = client.patch(link + "/preview/" + recipient["id"], json={
        "subject": recipient["subject"], "body": recipient["body"], "reviewed": True})
    assert approval.status_code == 200, approval.text
    assert client.post(link + "/send", json={"confirm": False, "recipient_count": 1}).status_code == 422
    accepted = client.post(link + "/send", json={"confirm": True, "recipient_count": 1})
    assert accepted.status_code == 200, accepted.text
    return campaign["id"], link


def test_campaign_review_sandbox_and_execution_controls(client, monkeypatch):
    def deny(*args, **kwargs):
        pytest.fail("Sandbox attempted to call the mail provider")
    monkeypatch.setattr(worker, "MailProvider", deny)
    register(client)
    campaign_id, link = create_reviewed_campaign(client)
    assert client.post(link + "/pause").json()["status"] == "paused"
    worker.send_campaign_recipient.run(campaign_id)
    assert client.get(link + "/logs").json() == []
    assert client.post(link + "/resume").json()["status"] == "queued"
    worker.send_campaign_recipient.run(campaign_id)
    worker.send_campaign_recipient.run(campaign_id)
    assert client.get(link).json()["status"] == "completed"
    logs = client.get(link + "/logs").json()
    assert len(logs) == 1 and logs[0]["outcome"] == "simulated"
    assert client.get("/api/analytics/report").json()["provider_accepted"] == 0
    assert client.get("/api/applications").json() == []
    second = client.post("/api/campaigns", json={"name": "Cancel me", "subject": "Hi", "body": "Body",
                         "emails": ["second@example.com"]}).json()
    cancelled = client.post("/api/campaigns/" + second["id"] + "/cancel").json()
    assert cancelled["status"] == "cancelled" and cancelled["counts"]["cancelled"] == 1


def test_live_adapter_retry_and_reply_linkage(client, monkeypatch):
    user = register(client)
    with SessionLocal.begin() as db:
        account = Account(user_id=user["id"], provider="gmail", email="candidate@example.com", credentials="")
        db.add(account)
        db.flush()
        account_id = account.id
    monkeypatch.setattr(settings(), "mail_sandbox", False)
    campaign_id, link = create_reviewed_campaign(client, mode="live", account_id=account_id)

    class FakeProvider:
        attempts = 0

        def __init__(self, db, account):
            pass

        def send(self, message):
            type(self).attempts += 1
            assert message["To"] == "hr@example.com"
            assert message["Cc"] is None and message["Bcc"] is None
            assert len(list(message.iter_attachments())) == 1
            if self.attempts == 1:
                raise ProviderError(429, retry_after=90)
            return "fake-sent-id", "fake-thread-id"

        def recent(self):
            yield {"provider_id": "unrelated", "thread_id": "fake-thread-id", "sender": "other@example.com",
                   "created_at": now() + timedelta(seconds=3), "subject": "Unrelated", "folder": "inbox"}
            yield {"provider_id": "fake-reply-id", "thread_id": "fake-thread-id", "sender": "hr@example.com",
                   "created_at": now() + timedelta(seconds=3), "subject": "Re: Java Intern", "folder": "inbox"}

    monkeypatch.setattr(worker, "MailProvider", FakeProvider)
    monkeypatch.setattr(mail, "MailProvider", FakeProvider)
    worker.send_campaign_recipient.run(campaign_id)
    with SessionLocal.begin() as db:
        recipient = db.scalar(select(Recipient).where(Recipient.campaign_id == campaign_id))
        assert recipient.status == "retry" and recipient.retry_at > now() + timedelta(seconds=75)
        assert db.scalar(select(Delivery.outcome)) == "retry"
        recipient.retry_at = now() - timedelta(seconds=1)
        db.get(Campaign, campaign_id).next_send_at = now() - timedelta(seconds=1)
    worker.send_campaign_recipient.run(campaign_id)
    worker.send_campaign_recipient.run(campaign_id)
    assert FakeProvider.attempts == 2
    assert client.get(link).json()["counts"] == {"provider_accepted": 1}
    followup = client.get("/api/followups").json()[0]
    approved = client.post("/api/followups/" + followup["id"] + "/approve", json={"confirm": True, "mode": "live"})
    assert approved.status_code == 200, approved.text
    assert client.get("/api/applications").json()[0]["status"] == "Email Sent"
    synced = client.post(f"/api/accounts/{account_id}/sync").json()
    assert synced == {"imported": 2, "replies": 1}
    tracking = client.get("/api/applications").json()[0]
    assert tracking["status"] == "HR Responded"
    reply = next(row for row in client.get("/api/messages").json() if row["sender"] == "hr@example.com")
    assert client.get("/api/messages/" + reply["id"]).json()["related_application"]["id"] == tracking["id"]
    assert all(row["status"] == "cancelled" for row in client.get("/api/followups").json())
    assert client.get(link).json()["counts"] == {"replied": 1}
    assert client.post(f"/api/accounts/{account_id}/sync").json() == {"imported": 0, "replies": 0}


def test_oauth_state_and_credential_encryption(client, monkeypatch):
    register(client)
    config = settings()
    monkeypatch.setattr(config, "google_client_id", "test-client")
    monkeypatch.setattr(config, "google_client_secret", "test-secret")
    begin = client.get("/api/accounts/oauth/gmail", follow_redirects=False)
    assert begin.status_code == 307
    assert "code_challenge=" in begin.headers["location"]
    from urllib.parse import parse_qs, urlparse
    state = parse_qs(urlparse(begin.headers["location"]).query)["state"][0]
    assert client.get("/api/accounts/oauth/gmail/callback?code=code&state=invalid").status_code == 400
    monkeypatch.setattr(accounts, "token_exchange", lambda *args, **kwargs: {"access_token": "private-access", "refresh_token": "private-refresh"})
    monkeypatch.setattr(accounts, "account_identity", lambda *args: {"email": "mailbox@example.com", "email_verified": True})
    result = client.get("/api/accounts/oauth/gmail/callback", params={"state": state, "code": "code"}, follow_redirects=False)
    assert result.status_code == 303
    assert "private-access" not in client.get("/api/accounts").text
    with SessionLocal() as db:
        stored = db.scalar(select(Account.credentials))
        assert "private-access" not in stored and b"private-access" in cipher().decrypt(stored.encode())


def test_ai_context_and_workflow(client, monkeypatch):
    register(client)
    captured = []
    monkeypatch.setattr(workspace, "ai_text", lambda provider, prompt: captured.append((provider, prompt)) or "Draft output")
    response = client.post("/api/ai", json={"operation": "generate", "prompt": "Write an introduction"})
    assert response.json()["output"] == "Draft output"
    assert captured[0][0] == "gemini" and "Taylor Candidate" in captured[0][1][1]["content"]
    assert client.get("/api/ai").json()[0]["operation"] == "generate"
    workflow = client.post("/api/workflows", json={"name": "Draft", "active": True, "nodes": [
        {"type": "trigger", "value": "manual"}, {"type": "draft", "value": "Edit before sending"},
        {"type": "approval", "value": ""}, {"type": "end", "value": ""}]}).json()
    response = client.post(f'/api/workflows/{workflow["id"]}/run', json={})
    assert response.json()["status"] == "awaiting_review"
    assert client.get("/api/messages?folder=draft").json()[0]["subject"] == "Draft"
    assert client.get("/api/notifications").json()[0]["title"] == "Review workflow output"


def test_schedule_simulated_mail(client):
    register(client)
    values = {"action": "schedule", "mode": "sandbox", "confirm": True, "recipients": ["hr@example.com"],
              "subject": "Hello", "body": "Message", "scheduled_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat()}
    result = client.post("/api/messages", json=values)
    assert result.status_code == 201, result.text
    message_id = result.json()["id"]
    with SessionLocal.begin() as db:
        db.get(Message, message_id).scheduled_at = now() - timedelta(seconds=1)
    worker.single_task.run(message_id)
    assert client.get("/api/messages/" + message_id).json()["folder"] == "simulated"

def test_api_keys_alone_do_not_enable_external_ai(client, monkeypatch):
    from app import workspace

    register(client)
    config = workspace.settings()
    monkeypatch.setattr(config, "gemini_api_key", "test-key")
    monkeypatch.setattr(config, "groq_api_key", "test-key")
    monkeypatch.setattr(config, "groq_no_training_confirmed", False)
    monkeypatch.setattr(config, "openai_api_key", "test-key")
    monkeypatch.setattr(config, "gemini_paid_no_training_confirmed", False)
    monkeypatch.setattr(config, "openai_no_training_confirmed", False)

    def unexpected_transfer(*args, **kwargs):
        raise AssertionError("A prompt left the application")

    monkeypatch.setattr(workspace.httpx, "post", unexpected_transfer)
    assert client.get("/api/settings").json()["providers"] == {"gemini": False, "openai": False, "groq": False}
    for provider in ("gemini", "openai", "groq"):
        response = client.post("/api/ai", json={"prompt": "Summarize inbox", "provider": provider, "use_workspace": True})
        assert response.status_code == 503


def test_groq_inference_uses_selected_model(client, monkeypatch):
    register(client)
    monkeypatch.setattr(workspace.settings(), "groq_api_key", "synthetic-key")
    monkeypatch.setattr(workspace.settings(), "groq_no_training_confirmed", True)

    calls = []

    def completion(url, *, headers, json, timeout):
        assert url == "https://api.groq.com/openai/v1/chat/completions"
        assert headers["Authorization"] == "Bearer synthetic-key"
        assert json["model"] == "openai/gpt-oss-120b"
        calls.append(json["messages"])
        return workspace.httpx.Response(200, request=workspace.httpx.Request("POST", url),
                                        json={"choices": [{"message": {"content": "Synthetic reply"}}]})

    monkeypatch.setattr(workspace.httpx, "post", completion)
    assert client.put("/api/settings", json={"ai_provider": "groq"}).status_code == 200
    result = client.post("/api/ai", json={"prompt": "Hello"}).json()
    assert (result["provider"], result["output"]) == ("groq", "Synthetic reply")
    followup = client.post("/api/ai", json={
        "prompt": "Make it shorter.",
        "turns": [{"prompt": "Hello", "reply": result["output"]}],
    })
    assert followup.status_code == 200
    assert "Hello" in calls[0][1]["content"]
    assert calls[1][1:3] == [
        {"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Synthetic reply"},
    ]
    assert calls[1][-1]["content"].startswith("assist: Make it shorter.")


def test_openclaw_drafts_receive_only_the_prompt(client, monkeypatch):
    register(client)
    config = settings()
    monkeypatch.setattr(config, "openclaw_gateway_token", "test-gateway-token")
    requests = []

    def completion(url, *, headers, json, timeout, trust_env):
        requests.append(json)
        assert trust_env is False
        assert url == f"http://127.0.0.1:{config.openclaw_gateway_port}/v1/chat/completions"
        assert headers["Authorization"] == "Bearer test-gateway-token"
        return workspace.httpx.Response(200, request=workspace.httpx.Request("POST", url), json={
            "choices": [{"message": {"content": "Example draft"}}],
        })

    monkeypatch.setattr(workspace.httpx, "post", completion)
    assert client.get("/api/settings").json()["providers"]["openclaw"] is True
    payload = {"prompt": "Write a thank-you note.", "operation": "generate", "provider": "openclaw"}
    for context in ({"use_workspace": True}, {"message_id": "message"}, {"recipient_id": "recipient"}):
        assert client.post("/api/ai", json={**payload, **context}).status_code == 422
    assert not requests

    response = client.post("/api/ai", json=payload)
    assert response.status_code == 200
    assert response.json()["output"] == "Example draft"
    assert client.get("/api/ai").json()[0]["provider"] == "openclaw"
    assert requests[0]["model"] == "openclaw/default"
    assert requests[0]["messages"][1] == {"role": "user", "content": "generate: Write a thank-you note."}
    assert "Taylor Candidate" not in str(requests[0])

    monkeypatch.setattr(config, "app_env", "production")
    assert "openclaw" not in client.get("/api/settings").json()["providers"]
    assert client.post("/api/ai", json=payload).status_code == 503
    assert len(requests) == 1


def test_saved_chat_reopens_edits_and_continues(client, monkeypatch):
    register(client)
    calls = []

    def reply(provider, messages):
        calls.append((provider, messages))
        return "First draft" if len(calls) == 1 else "Follow-up draft"

    monkeypatch.setattr(workspace, "ai_text", reply)
    chat_path = "/api/ai/chats/" + str(uuid4())
    first_request = {
        "request_id": str(uuid4()), "revision": 0, "provider": "groq", "prompt": "Draft a note to Jordan.",
    }
    first = client.post(chat_path + "/turns", json=first_request)
    assert first.status_code == 200, first.text
    chat = first.json()
    assert chat["title"] == first_request["prompt"]
    assert chat["turns"][0]["reply"] == "First draft"
    assert client.post(chat_path + "/turns", json=first_request).json() == chat
    assert len(calls) == 1
    assert client.get(chat_path).json() == chat
    assert client.get("/api/ai/chats").json()["chats"][0]["id"] == chat["id"]

    turn_path = chat_path + "/turns/" + chat["turns"][0]["id"]
    edited = client.patch(turn_path, json={"revision": 1, "reply": "Edited first draft"}).json()
    assert edited["turns"][0]["reply"] == "Edited first draft"
    assert client.get(chat_path).json() == edited
    later_request = {"request_id": str(uuid4()), "revision": 1, "prompt": "Make it warmer."}
    assert client.post(chat_path + "/turns", json=later_request).status_code == 409
    assert len(calls) == 1
    later_request["revision"] = 2
    continued = client.post(chat_path + "/turns", json=later_request).json()
    assert [turn["reply"] for turn in continued["turns"]] == ["Edited first draft", "Follow-up draft"]
    assert calls[1][0] == "groq"
    assert calls[1][1][2] == {"role": "assistant", "content": "Edited first draft"}

    with TestClient(app) as other:
        register(other, "Other Candidate", "other@example.com")
        assert other.get("/api/ai/chats").json()["chats"] == []
        assert other.get(chat_path).status_code == 404
        assert other.post(chat_path + "/turns", json=first_request).status_code == 404
        assert other.post(chat_path + "/turns", json=later_request).status_code == 404
        assert other.patch(turn_path, json={"revision": 3, "reply": "Unauthorized edit"}).status_code == 404
    assert client.get(chat_path).json() == continued


def test_rename_and_delete_saved_chat(client, monkeypatch):
    register(client)
    monkeypatch.setattr(workspace, "ai_text", lambda _provider, messages: messages[-1]["content"])
    earlier = client.post("/api/ai", json={"prompt": "Standalone draft"}).json()
    chat_path = "/api/ai/chats/" + str(uuid4())
    other_path = "/api/ai/chats/" + str(uuid4())
    payload = {"request_id": str(uuid4()), "revision": 0, "prompt": "First chat prompt", "provider": "groq"}
    chat = client.post(chat_path + "/turns", json=payload).json()
    second = client.post(other_path + "/turns", json={
        **payload, "request_id": str(uuid4()), "prompt": "Another chat",
    }).json()
    assert client.patch(chat_path, json={"title": "  "}).status_code == 422
    renamed = client.patch(chat_path, json={"title": "  Renamed chat  "})
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Renamed chat"
    assert client.get(chat_path).json() == {**chat, "title": "Renamed chat"}
    assert any(row["title"] == "Renamed chat" for row in client.get("/api/ai/chats").json()["chats"])

    with TestClient(app) as other:
        register(other, "Other Candidate", "other@example.com")
        assert other.patch(chat_path, json={"title": "Other user"}).status_code == 404
        assert other.delete(chat_path).status_code == 404

    assert client.delete(chat_path).status_code == 204
    assert client.get(chat_path).status_code == 404
    assert client.get(other_path).json() == second
    assert [row["id"] for row in client.get("/api/ai/chats").json()["chats"]] == [second["id"]]
    history = client.get("/api/ai").json()
    assert len(history) == 2
    assert earlier["id"] in {row["id"] for row in history}
    assert all("First chat prompt" not in row["output"] for row in history)
    assert client.post(chat_path + "/turns", json={
        **payload, "request_id": str(uuid4()), "revision": 1,
    }).status_code == 404


def test_google_oauth_keeps_each_mailpilot_address(client, monkeypatch):
    from urllib.parse import parse_qs, urlparse

    register(client)
    config = settings()
    old = "https://mailpilot-automation.onrender.com"
    new = "https://mailpilot.is-cool.dev"
    monkeypatch.setattr(config, "frontend_url", old)
    monkeypatch.setattr(config, "additional_frontend_url", new)
    monkeypatch.setattr(config, "google_client_id", "test-client")
    monkeypatch.setattr(config, "google_client_secret", "test-secret")
    monkeypatch.setattr(config, "google_redirect_uri", old + "/api/accounts/oauth/gmail/callback")
    exchanged = []

    def exchange(provider, *, origin, **data):
        exchanged.append((provider, origin))
        return {"access_token": "test-access", "refresh_token": "test-refresh"}

    monkeypatch.setattr(accounts, "token_exchange", exchange)
    monkeypatch.setattr(accounts, "account_identity", lambda *_: {
        "email": "google-user@example.com", "email_verified": True, "sub": "test-google-subject",
    })
    assert client.post("/api/auth/login", headers={"Origin": new}, json={
        "email": "candidate@example.com", "password": "an-example-password",
    }).status_code == 200
    for origin in (new, old):
        headers = {"X-Forwarded-Host": urlparse(origin).netloc}
        for provider, start, callback, destination in (
            ("gmail", "/api/accounts/oauth/gmail", "/api/accounts/oauth/gmail/callback", "/workspace/settings/accounts"),
            ("google", "/api/auth/google", "/api/oauth/google/callback", "/workspace/email"),
        ):
            begin = client.get(start, headers=headers, follow_redirects=False)
            query = parse_qs(urlparse(begin.headers["location"]).query)
            assert query["redirect_uri"] == [origin + callback]
            params = {"state": query["state"][0], "code": "test-code"}
            other = old if origin == new else new
            assert client.get(callback, params=params, headers={"X-Forwarded-Host": urlparse(other).netloc},
                              follow_redirects=False).status_code == 400
            response = client.get(callback, params=params, headers=headers, follow_redirects=False)
            assert response.status_code == 303, response.text
            assert response.headers["location"] == origin + destination
            assert exchanged[-1] == (provider, origin)
