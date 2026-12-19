import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from . import accounts, analytics, auth, campaigns, library, mail, personalization, worker, workspace
from .config import settings
from .db import SessionLocal


@asynccontextmanager
async def lifespan(app):
    config = settings()
    if config.production and (len(config.secret_key) < 32 or not config.frontend_url.startswith("https://")):
        raise RuntimeError("Production requires a strong SECRET_KEY and an HTTPS FRONTEND_URL")
    if config.production and (not config.database_url.startswith("postgresql")
                              or not (config.storage_bucket or config.storage_in_database)):
        raise RuntimeError("Production requires PostgreSQL and private document storage")
    if config.embedded_jobs and not config.database_maintenance:
        stop = asyncio.Event()
        scheduler = asyncio.create_task(worker.run_embedded_scheduler(stop))
        try:
            yield
        finally:
            stop.set()
            await scheduler
    else:
        yield


app = FastAPI(title="MailPilot", version="0.1.0", lifespan=lifespan)
for module in (auth, accounts, mail, library, campaigns, personalization, workspace, analytics):
    app.include_router(module.router)


@app.middleware("http")
async def request_security(request: Request, call_next):
    if (settings().database_maintenance and request.url.path.startswith("/api/")
            and request.url.path != "/api/health"):
        return JSONResponse({"detail": "MailPilot is moving its database. Please retry shortly."},
                            status_code=503, headers={"Retry-After": "120", "Cache-Control": "no-store"})
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") not in settings().frontend_origins:
            return JSONResponse({"detail": "Origin is not allowed"}, status_code=403)
        if request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse({"detail": "Cross-site request rejected"}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse({"status": "unavailable"}, status_code=503)
    return {"status": "ok", "sandbox": settings().mail_sandbox}
