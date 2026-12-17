from app import personalization
from app.config import settings
from tests.conftest import register


def test_bulk_ai_persists_reviewable_draft(client, monkeypatch):
    register(client)
    monkeypatch.setattr(settings(), "gemini_paid_no_training_confirmed", True)
    monkeypatch.setattr(settings(), "gemini_api_key", "test-key")
    monkeypatch.setattr(personalization, "ai_text", lambda *_: "Hello, I am interested in this internship.")
    response = client.post("/api/campaigns", json={"name": "Internship", "subject": "Application",
                           "body": "Initial", "emails": ["hr@example.com", "hr@example.com"]})
    assert response.status_code == 201, response.text
    campaign = response.json()
    path = "/api/campaigns/" + campaign["id"]
    assert client.get(path).json()["excluded"][0]["reason"] == "Duplicate recipient"
    queued = client.post(path + "/personalization/start")
    assert queued.status_code == 202 and queued.json()["personalization_pending"] == 1
    assert client.post(path + "/send", json={"confirm": True, "recipient_count": 1}).status_code == 409
    personalization.process_personalization.run(campaign["id"])
    personalized = client.get(path).json()
    assert personalized["personalization_pending"] == 0
    assert personalized["reviewed_count"] == 0
    recipient = personalized["recipients"][0]
    assert recipient["personalization"] == "ready"
    assert recipient["body"] == "Hello, I am interested in this internship."
    assert client.patch(path + "/preview/" + recipient["id"], json={
        "subject": recipient["subject"], "body": recipient["body"], "reviewed": True}).status_code == 200
    assert client.post(path + "/send", json={"confirm": True, "recipient_count": 1}).status_code == 200
