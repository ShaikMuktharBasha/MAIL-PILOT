import os
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.config import Config
import pytest

workspace = TemporaryDirectory(prefix="mailpilot-tests-")
root = Path(workspace.name)
os.environ["DATABASE_URL"] = "sqlite:///" + (root / "test.db").as_posix()
os.environ["STORAGE_PATH"] = str(root / "private")
os.environ["STORAGE_BUCKET"] = ""
os.environ["APP_ENV"] = "development"
os.environ["MAIL_SANDBOX"] = "true"
os.environ["SECRET_KEY"] = "test-only-key-for-local-integration-tests"
os.environ["FRONTEND_URL"] = "http://localhost:3000"
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["GOOGLE_CLIENT_SECRET"] = ""

from app.db import Base, engine, SessionLocal
from app.main import app
from fastapi.testclient import TestClient


@pytest.fixture(scope="session", autouse=True)
def migrate():
    command.upgrade(Config("alembic.ini"), "head")
    yield
    engine.dispose()
    workspace.cleanup()


@pytest.fixture(autouse=True)
def reset_database():
    with SessionLocal.begin() as db:
        for table in reversed(Base.metadata.sorted_tables):
            db.execute(table.delete())


@pytest.fixture
def client():
    with TestClient(app) as connection:
        yield connection


def register(client, name="Taylor Candidate", email="candidate@example.com"):
    response = client.post("/api/auth/register", json={"name": name, "email": email, "password": "an-example-password"})
    assert response.status_code == 201, response.text
    return response.json()
