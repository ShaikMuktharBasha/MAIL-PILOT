from datetime import timedelta

from app.db import SessionLocal, now
from app.models import Execution
from app.workspace import run_workflow_tick
from tests.conftest import register


def test_workflow_branch_delay_and_approval(client):
    register(client)
    message = client.post("/api/messages", json={"subject": "Interview invitation", "body": "Can we talk?"}).json()
    workflow = client.post("/api/workflows", json={"name": "Recruiting workflow", "active": True, "nodes": [
        {"type": "trigger", "value": "manual"},
        {"type": "keyword", "value": "unmatched", "on_false": 3},
        {"type": "notify", "value": "Unexpected"},
        {"type": "delay", "value": "1"},
        {"type": "draft", "value": "Thanks for writing"},
        {"type": "approval"},
        {"type": "notify", "value": "Approved"},
        {"type": "end"},
    ]})
    assert workflow.status_code == 201, workflow.text
    run = client.post(f'/api/workflows/{workflow.json()["id"]}/run', json={"message_id": message["id"]}).json()
    assert run["status"] == "delayed"
    assert run["detail"]["nodes"] == ["keyword", "delay"]
    with SessionLocal.begin() as db:
        execution = db.get(Execution, run["id"])
        execution.detail = {**execution.detail, "due_at": (now() - timedelta(seconds=10)).isoformat()}
    with SessionLocal() as db:
        run_workflow_tick(db)
    updated = client.get("/api/automation").json()[0]
    assert updated["status"] == "awaiting_review"
    assert updated["detail"]["draft_id"]
    response = client.post(f'/api/automation/{run["id"]}/review', json={"approve": True})
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "completed"
    notices = [item["body"] for item in client.get("/api/notifications").json()]
    assert "Approved" in notices and "Unexpected" not in notices


def test_scheduled_workflow_is_one_time(client):
    register(client)
    start_at = (now() - timedelta(minutes=1)).isoformat() + "Z"
    row = client.post("/api/workflows", json={"name": "Reminder", "active": True, "nodes": [
        {"type": "trigger", "value": "scheduled", "at": start_at},
        {"type": "notify", "value": "Check interviews"},
        {"type": "end"},
    ]})
    assert row.status_code == 201, row.text
    with SessionLocal() as db:
        run_workflow_tick(db)
        run_workflow_tick(db)
    assert len(client.get("/api/automation").json()) == 1
    assert client.get("/api/workflows").json()[0]["active"] is False
