from types import SimpleNamespace

import pytest

from app.providers import MailProvider, ProviderError, mime_message
from tests.conftest import register


def test_gmail_history_carries_pagination_and_applies_deletion(monkeypatch):
    provider = MailProvider.__new__(MailProvider)
    provider.gmail = True
    provider.account = SimpleNamespace(sync_cursor={"gmail_history": "22", "gmail_pages": {}})
    responses = iter([
        {"history": [{"messagesAdded": [{"message": {"id": "new"}}]}],
         "nextPageToken": "page-two", "historyId": "25"},
        {"history": [{"messagesDeleted": [{"message": {"id": "old"}}]}], "historyId": "25"},
    ])
    calls = []

    def call(method, path, **kwargs):
        calls.append((method, path, kwargs["params"]))
        return next(responses)

    def message(message_id):
        if message_id == "old":
            raise ProviderError(404)
        return {"provider_id": message_id, "folder": "inbox"}

    monkeypatch.setattr(provider, "call", call)
    monkeypatch.setattr(provider, "gmail_message", message)
    assert list(provider.recent()) == [{"provider_id": "new", "folder": "inbox"}]
    assert provider.account.sync_cursor["gmail_history"] == "22"
    assert provider.account.sync_cursor["gmail_history_page"] == "page-two"
    assert list(provider.recent()) == [{"provider_id": "old", "deleted_from": "*"}]
    assert provider.account.sync_cursor["gmail_history"] == "25"
    assert "gmail_history_page" not in provider.account.sync_cursor
    assert calls[1][2]["pageToken"] == "page-two"


def test_gmail_backfill_requests_small_pages_and_resumes(monkeypatch):
    provider = MailProvider.__new__(MailProvider)
    folders = ("inbox", "sent", "archive", "trash", "spam", "draft")
    cursor = {}
    calls = []

    def call(method, path, *, params=None):
        if path == "/profile":
            return {"historyId": "22"}
        if path == "/history":
            return {"historyId": "23"}
        calls.append(params)
        if params.get("labelIds") == "INBOX" and "pageToken" not in params:
            return {"messages": [{"id": "first"}], "nextPageToken": "inbox-next"}
        if params.get("pageToken") == "inbox-next":
            return {"messages": [{"id": "second"}]}
        return {}

    monkeypatch.setattr(provider, "call", call)
    monkeypatch.setattr(provider, "gmail_message", lambda message_id: {"provider_id": message_id})
    assert list(provider.gmail_sync(cursor, folders)) == [{"provider_id": "first"}]
    assert len(calls) == len(folders)
    assert all(call["maxResults"] == 5 for call in calls)
    assert cursor["gmail_pages"] == {"inbox": "inbox-next"}
    assert list(provider.gmail_sync(cursor, folders)) == [{"provider_id": "second"}]
    assert calls[-1]["pageToken"] == "inbox-next"
    assert cursor["gmail_pages"] == {}


def test_graph_cursors_are_per_folder_and_reject_other_hosts(monkeypatch):
    provider = MailProvider.__new__(MailProvider)
    provider.gmail = False
    provider.base = "https://graph.microsoft.com/v1.0/me"
    provider.account = SimpleNamespace(sync_cursor={})
    provider.token = "not-a-real-token"
    with pytest.raises(ProviderError):
        provider.call("GET", "https://outside.example/v1.0/me/messages")
    calls = []
    current_link = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$deltatoken=token"

    def call(method, path, **kwargs):
        calls.append(path)
        if path == current_link:
            return {"value": [{"id": "m1", "@removed": {"reason": "deleted"}}], "@odata.deltaLink": current_link}
        if path == "/mailFolders/inbox/messages/delta":
            return {"value": [{"id": "m1", "subject": "Subject"}], "@odata.deltaLink": current_link}
        return {"value": []}

    monkeypatch.setattr(provider, "call", call)
    first = list(provider.recent())
    assert first[0]["subject"] == "Subject"
    assert provider.account.sync_cursor["graph_pages"] == {"inbox": current_link}
    assert list(provider.recent()) == [{"provider_id": "m1", "deleted_from": "inbox"}]
    assert current_link in calls


def test_formatted_compose_escapes_html_and_generates_alternative(client):
    register(client)
    content = "**Hello**\n\n<script>alert(1)</script>\n\n![external](https://example.com/tracking.png)"
    preview = client.post("/api/messages/preview", json={"body": content})
    assert preview.status_code == 200, preview.text
    assert "<strong>Hello</strong>" in preview.json()["html"]
    assert "<script>" not in preview.json()["html"] and "<img" not in preview.json()["html"]
    saved = client.post("/api/messages", json={"subject": "Hi", "body": content, "body_format": "markdown"})
    assert saved.json()["body_format"] == "markdown"
    message = mime_message("sender@example.com", ["recipient@example.com"], "Hi", content,
                           key="test", body_format="markdown")
    assert "<strong>Hello</strong>" in message.get_body(preferencelist=("html",)).get_content()
    assert "Hello" in message.get_body(preferencelist=("plain",)).get_content()
