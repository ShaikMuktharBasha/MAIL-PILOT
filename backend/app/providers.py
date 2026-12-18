import base64
import hashlib
import io
import re
from datetime import UTC, datetime, timedelta
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import getaddresses, parseaddr
from html.parser import HTMLParser
from urllib.parse import quote, urlencode, urlsplit

import httpx
from cryptography.fernet import Fernet
from fastapi import HTTPException
from markdown_it import MarkdownIt

from .config import settings
from .db import now
from .http import utc_naive

GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
GRAPH = "https://graph.microsoft.com/v1.0/me"
GOOGLE_SCOPE = "openid email profile"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify"
markdown = MarkdownIt("commonmark", {"html": False, "linkify": False}).disable("image")
GRAPH_SCOPE = "offline_access User.Read Mail.ReadWrite Mail.Send"


class ProviderError(Exception):
    def __init__(self, status, *, ambiguous=False, retry_after=None):
        self.status = status
        self.ambiguous = ambiguous
        self.retry_after = retry_after
        super().__init__(f"Mail provider returned HTTP {status}" if status else "Mail provider connection interrupted")


def cipher():
    secret = settings().secret_key
    if len(secret) < 32:
        raise HTTPException(503, "Set SECRET_KEY to enable provider connections")
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())
    return Fernet(key)


def oauth_config(provider, origin=None):
    config = settings()
    primary = config.frontend_url.rstrip("/")
    root = origin or primary
    if provider in {"gmail", "google"}:
        signin = provider == "google"
        callback = root + "/api/oauth/google/callback" if signin else (
            (config.google_redirect_uri if root == primary else "") or root + "/api/accounts/oauth/gmail/callback")
        return (config.google_client_id, config.google_client_secret,
                "https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token",
                callback, GOOGLE_SCOPE if signin else GOOGLE_SCOPE + " " + GMAIL_SCOPE)
    if provider == "outlook":
        tenant = quote(config.microsoft_tenant_id, safe="")
        authority = f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0"
        return (config.microsoft_client_id, config.microsoft_client_secret, authority + "/authorize",
                authority + "/token", root + "/api/accounts/oauth/outlook/callback", GRAPH_SCOPE)
    raise HTTPException(404, "Unknown provider")


def authorization_url(provider, state, verifier, origin=None):
    client_id, secret, url, _, callback, scope = oauth_config(provider, origin)
    if not client_id or not secret:
        raise HTTPException(503, "This provider has not been configured")
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params = {"client_id": client_id, "redirect_uri": callback, "response_type": "code",
              "scope": scope, "state": state, "code_challenge": challenge, "code_challenge_method": "S256"}
    if provider == "gmail":
        params.update(access_type="offline", prompt="consent")
    return url + "?" + urlencode(params)


def checked(response, *, sending=False):
    if response.is_error:
        delay = response.headers.get("Retry-After", "")
        raise ProviderError(response.status_code, ambiguous=sending and response.status_code >= 500,
                            retry_after=int(delay) if delay.isdigit() else None)
    return response.json() if response.content else {}


def request(method, url, *, token=None, sending=False, client=None, **kwargs):
    headers = kwargs.pop("headers", {})
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        send_request = client.request if client is not None else httpx.request
        response = send_request(method, url, headers=headers, timeout=25, **kwargs)
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
        raise ProviderError(None) from None
    except httpx.TransportError:
        raise ProviderError(None, ambiguous=sending) from None
    return checked(response, sending=sending)


def token_exchange(provider, *, origin=None, **data):
    client_id, secret, _, url, callback, scope = oauth_config(provider, origin)
    data.update(client_id=client_id, client_secret=secret)
    if data.get("grant_type") == "authorization_code":
        data["redirect_uri"] = callback
    if provider == "outlook":
        data["scope"] = scope
    token = request("POST", url, data=data)
    token["expires"] = now().replace(tzinfo=UTC).timestamp() + int(token.get("expires_in", 3600))
    return token


def account_identity(provider, token):
    if provider == "outlook":
        info = request("GET", GRAPH, token=token, params={"$select": "id,mail,userPrincipalName,displayName"})
        return {"email": info.get("mail") or info.get("userPrincipalName"), "name": info.get("displayName")}
    return request("GET", "https://openidconnect.googleapis.com/v1/userinfo", token=token)


class PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.buffer = io.StringIO()
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.hidden += 1
        if tag in {"br", "p", "div", "li", "tr"} and not self.hidden:
            self.buffer.write("\n")

    def handle_endtag(self, tag):
        if tag in {"script", "style"} and self.hidden:
            self.hidden -= 1

    def handle_data(self, data):
        if not self.hidden:
            self.buffer.write(data)

    def value(self):
        return self.buffer.getvalue().strip()


def plain(html):
    parser = PlainText()
    parser.feed(html)
    return parser.value()


def decode_gmail(data):
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


class MailProvider:
    def __init__(self, db, account):
        import json

        self.account = account
        self.gmail = account.provider == "gmail"
        self.base = GMAIL if self.gmail else GRAPH
        tokens = json.loads(cipher().decrypt(account.credentials.encode()))
        if tokens.get("expires", 0) <= now().replace(tzinfo=UTC).timestamp() + 60:
            if not tokens.get("refresh_token"):
                raise ProviderError(401)
            fresh = token_exchange(account.provider, grant_type="refresh_token",
                                   refresh_token=tokens["refresh_token"])
            tokens.update(fresh)
            account.credentials = cipher().encrypt(json.dumps(tokens).encode()).decode()
            db.flush()
        self.token = tokens["access_token"]

    def call(self, method, path, **kwargs):
        headers = kwargs.pop("headers", {})
        if not self.gmail:
            headers["Prefer"] = 'IdType="ImmutableId", outlook.body-content-type="text", odata.maxpagesize=25'
        url = self.base + path
        if not path.startswith("/"):
            parts = urlsplit(path)
            if self.gmail or parts.scheme != "https" or parts.netloc != "graph.microsoft.com" or not parts.path.startswith("/v1.0/"):
                raise ProviderError(502)
            url = path
        return request(method, url, token=self.token, headers=headers, client=getattr(self, "_sync_client", None),
                       **kwargs)

    def send(self, message, *, thread_id=None):
        content = message.as_bytes(policy=policy.SMTP)
        if self.gmail:
            payload = {"raw": base64.urlsafe_b64encode(content).decode()}
            if thread_id:
                payload["threadId"] = thread_id
            data = self.call("POST", "/messages/send", json=payload, sending=True)
            return data.get("id"), data.get("threadId")
        draft = self.call("POST", "/messages", content=base64.b64encode(content),
                          headers={"Content-Type": "text/plain"})
        self.call("POST", "/messages/" + quote(draft["id"], safe="") + "/send", sending=True)
        return draft["id"], draft.get("conversationId")

    def draft(self, message):
        content = message.as_bytes(policy=policy.SMTP)
        if self.gmail:
            result = self.call("POST", "/drafts", json={"message": {"raw": base64.urlsafe_b64encode(content).decode()}})
            return result["message"]["id"]
        result = self.call("POST", "/messages", content=base64.b64encode(content),
                           headers={"Content-Type": "text/plain"})
        return result["id"]

    def recent(self):
        latest_folders = ("inbox", "sent", "archive", "trash", "spam", "draft")
        cursor = dict(self.account.sync_cursor or {})
        # Reuse the connection across message reads and folder listings within one sync.
        with httpx.Client() as client:
            self._sync_client = client
            try:
                if self.gmail:
                    yield from self.gmail_sync(cursor, latest_folders)
                else:
                    yield from self.graph_sync(cursor, latest_folders)
            finally:
                self._sync_client = None
        self.account.sync_cursor = cursor

    def gmail_sync(self, cursor, folders):
        history_id = cursor.get("gmail_history")
        history_token = cursor.get("gmail_history_page")
        pages = dict(cursor.get("gmail_pages", {}))
        seen = set()
        if history_id:
            params = {"startHistoryId": history_id, "maxResults": 10}
            if history_token:
                params["pageToken"] = history_token
            try:
                changes = self.call("GET", "/history", params=params)
            except ProviderError as error:
                if error.status != 404:
                    raise
                history_id = None
                cursor.pop("gmail_history_page", None)
            else:
                for entry in changes.get("history", []):
                    for event_type in ("messagesAdded", "messagesDeleted", "labelsAdded", "labelsRemoved"):
                        for event in entry.get(event_type, []):
                            provider_id = event["message"]["id"]
                            if provider_id in seen:
                                continue
                            seen.add(provider_id)
                            try:
                                yield self.gmail_message(provider_id)
                            except ProviderError as error:
                                if error.status != 404:
                                    raise
                                yield {"provider_id": provider_id, "deleted_from": "*"}
                if next_page := changes.get("nextPageToken"):
                    cursor["gmail_history_page"] = next_page
                else:
                    cursor.pop("gmail_history_page", None)
                    cursor["gmail_history"] = changes.get("historyId", history_id)
        if not history_id:
            cursor["gmail_history"] = self.call("GET", "/profile")["historyId"]
            pages = {folder: "" for folder in folders}

        for folder, page_token in list(pages.items()):
            label = {"sent": "SENT", "trash": "TRASH", "spam": "SPAM", "draft": "DRAFT", "inbox": "INBOX"}.get(folder)
            params = {"maxResults": 5}
            if label:
                params["labelIds"] = label
                params["includeSpamTrash"] = "true"
            else:
                params["q"] = "-in:inbox -in:sent -in:drafts -in:spam -in:trash"
            if page_token:
                params["pageToken"] = page_token
            try:
                listing = self.call("GET", "/messages", params=params)
            except ProviderError as error:
                if not page_token or error.status not in {400, 404}:
                    raise
                pages[folder] = ""
                continue
            for entry in listing.get("messages", []):
                provider_id = entry["id"]
                if provider_id not in seen:
                    seen.add(provider_id)
                    try:
                        yield self.gmail_message(provider_id)
                    except ProviderError as error:
                        if error.status != 404:
                            raise
                        yield {"provider_id": provider_id, "deleted_from": "*"}
            if token := listing.get("nextPageToken"):
                pages[folder] = token
            else:
                del pages[folder]
        cursor["gmail_pages"] = pages

    def graph_sync(self, cursor, folders):
        pages = dict(cursor.get("graph_pages", {}))
        fields = ("id,conversationId,internetMessageId,from,toRecipients,ccRecipients,subject,body,"
                  "isRead,flag,sentDateTime,receivedDateTime")
        for folder in folders:
            graph_folder = {"sent": "sentitems", "trash": "deleteditems", "spam": "junkemail", "draft": "drafts"}.get(folder, folder)
            initial = f"/mailFolders/{graph_folder}/messages/delta"
            try:
                data = self.call("GET", pages[folder]) if folder in pages else self.call("GET", initial, params={"$select": fields, "$orderby": "receivedDateTime desc"})
            except ProviderError as error:
                if error.status in {404, 410} and folder in pages:
                    del pages[folder]
                    continue
                if error.status == 404 and folder == "archive":
                    continue
                raise
            for entry in data.get("value", []):
                if "@removed" in entry:
                    yield {"provider_id": entry["id"], "deleted_from": folder}
                else:
                    yield self.graph_message(entry, folder)
            if link := data.get("@odata.nextLink") or data.get("@odata.deltaLink"):
                pages[folder] = link
        cursor["graph_pages"] = pages

    def gmail_message(self, provider_id):
        raw = self.call("GET", "/messages/" + quote(provider_id, safe=""), params={"format": "raw"})
        envelope = BytesParser(policy=policy.default).parsebytes(decode_gmail(raw["raw"]))
        part = envelope.get_body(preferencelist=("plain", "html"))
        body = part.get_content() if part else ""
        if part and part.get_content_type() == "text/html":
            body = plain(body)
        labels = raw.get("labelIds", [])
        folder = next((name for label, name in (("TRASH", "trash"), ("SPAM", "spam"),
                      ("DRAFT", "draft"), ("INBOX", "inbox"), ("SENT", "sent")) if label in labels), "archive")
        return dict(provider_id=provider_id, thread_id=raw.get("threadId"), internet_id=str(envelope.get("Message-ID") or ""),
                    sender=parseaddr(str(envelope.get("From", "")))[1].lower(),
                    recipients=[address for _, address in getaddresses(envelope.get_all("To", []))],
                    cc=[address for _, address in getaddresses(envelope.get_all("Cc", []))],
                    subject=str(envelope.get("Subject", ""))[:500], body=body[:100_000], folder=folder,
                    read="UNREAD" not in labels, starred="STARRED" in labels,
                    created_at=datetime.fromtimestamp(int(raw["internalDate"]) / 1000, UTC).replace(tzinfo=None))

    @staticmethod
    def graph_message(entry, folder):
        body = entry.get("body") or {}
        sender = ((entry.get("from") or {}).get("emailAddress") or {}).get("address", "")
        addresses = lambda key: [item["emailAddress"]["address"] for item in entry.get(key, []) if item.get("emailAddress", {}).get("address")]
        date = entry.get("sentDateTime" if folder == "sent" else "receivedDateTime")
        content = body.get("content") or ""
        return dict(provider_id=entry["id"], thread_id=entry.get("conversationId"), internet_id=entry.get("internetMessageId"),
                    sender=sender.lower(), recipients=addresses("toRecipients"), cc=addresses("ccRecipients"),
                    subject=(entry.get("subject") or "")[:500],
                    body=(plain(content) if body.get("contentType") == "html" else content)[:100_000], folder=folder,
                    read=entry.get("isRead", False), starred=entry.get("flag", {}).get("flagStatus") == "flagged",
                    created_at=utc_naive(datetime.fromisoformat(date)) if date else now())

    def change(self, message, changes):
        path = "/messages/" + quote(message.provider_id, safe="")
        if self.gmail:
            add, remove = [], []
            for key, label, inverted in (("read", "UNREAD", True), ("starred", "STARRED", False)):
                if key in changes:
                    (add if changes[key] != inverted else remove).append(label)
            folder = changes.get("folder")
            if folder == "trash":
                self.call("POST", path + "/trash")
            elif folder in {"inbox", "archive"}:
                (add if folder == "inbox" else remove).append("INBOX")
                if message.folder == "trash":
                    self.call("POST", path + "/untrash")
            if add or remove:
                self.call("POST", path + "/modify", json={"addLabelIds": add, "removeLabelIds": remove})
        else:
            update = {}
            if "read" in changes:
                update["isRead"] = changes["read"]
            if "starred" in changes:
                update["flag"] = {"flagStatus": "flagged" if changes["starred"] else "notFlagged"}
            if update:
                self.call("PATCH", path, json=update)
            if folder := changes.get("folder"):
                destination = {"inbox": "inbox", "archive": "archive", "trash": "deleteditems"}[folder]
                result = self.call("POST", path + "/move", json={"destinationId": destination})
                if result.get("id"):
                    message.provider_id = result["id"]

    def attachments(self, provider_id):
        path = "/messages/" + quote(provider_id, safe="")
        if self.gmail:
            raw = self.call("GET", path, params={"format": "raw"})
            envelope = BytesParser(policy=policy.default).parsebytes(decode_gmail(raw["raw"]))
            return [(part.get_filename() or "attachment", part.get_content_type(), part.get_payload(decode=True))
                    for part in envelope.iter_attachments() if part.get_payload(decode=True) is not None]
        data = self.call("GET", path + "/attachments")
        return [(item.get("name") or "attachment", item.get("contentType") or "application/octet-stream",
                 base64.b64decode(item["contentBytes"])) for item in data.get("value", []) if item.get("contentBytes")]


def mime_message(sender, to, subject, body, *, key, cc=(), bcc=(), attachments=(), reply_to=None, body_format="plain"):
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, ", ".join(to), subject
    message["Message-ID"] = "<" + key + "@" + sender.rsplit("@", 1)[1] + ">"
    if cc:
        message["Cc"] = ", ".join(cc)
    if bcc:
        message["Bcc"] = ", ".join(bcc)
    if reply_to and re.fullmatch(r"<[^<>\s]+>", reply_to):
        message["In-Reply-To"] = reply_to
        message["References"] = reply_to
    if body_format == "markdown":
        html = markdown.render(body)
        message.set_content(plain(html))
        message.add_alternative(html, subtype="html")
    else:
        message.set_content(body)
    for name, content_type, data in attachments:
        main, sub = content_type.split("/", 1)
        message.add_attachment(data, maintype=main, subtype=sub, filename=name)
    return message
