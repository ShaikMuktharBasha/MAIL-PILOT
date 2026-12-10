# MAIL-PILOT

MailPilot combines a connected inbox, recruiter contacts, reviewed outreach campaigns, application tracking, and approved follow-ups. The web app is built with Next.js. The API uses FastAPI and SQLAlchemy, with PostgreSQL for persistence and Redis and Celery for background jobs.

## Run locally on Windows

With Docker Desktop in Linux container mode, open a terminal in this directory and run:

```bat
start-dev.bat
```

Open http://localhost:3000. The API reference is available at http://localhost:8000/docs. Startup includes migrations. Live delivery is disabled by default.

For native development, run `setup.bat`, configure PostgreSQL and Redis in `.env`, and start these commands in separate terminals:

```bat
start-backend.bat
start-frontend.bat
start-worker.bat
start-worker.bat beat
```

The Windows worker uses the solo pool. Compose is the supported option for a closer production environment.

## Verify

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest -q
cd ..\frontend
npm.cmd run typecheck
npm.cmd run build
```

The backend tests use isolated storage and a disposable database. Provider integration tests use test doubles and never contact a live mailbox.

To run the browser acceptance test on Windows with Microsoft Edge installed, run from the frontend directory:

```powershell
$env:MAILPILOT_TEST_PYTHON = (Resolve-Path '..\.venv\Scripts\python.exe').Path
$env:MAILPILOT_BROWSER_CHANNEL = 'msedge'
npm.cmd run test:e2e
```

On other systems, install Playwright Chromium with `npx playwright install chromium` and run `npm run test:e2e` with the backend dependencies installed.

## Deploy

For a free preview, create a Render Blueprint using `render.free.yaml`. It deploys the app with simulated mail delivery and a free PostgreSQL database that expires after 30 days. [Free Render deployment guide](docs/DEPLOYMENT.md#render-free-preview)

For paid hosting with a dedicated worker and private bucket, use the default Blueprint. [Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FShaikMuktharBasha%2FMAIL-PILOT) · [Paid Render deployment guide](docs/DEPLOYMENT.md#render)

See [Deployment](docs/DEPLOYMENT.md) for OAuth, AI, production services, and environment variables. See [Development progress](DEVELOPMENT_PROGRESS.md) for verified functionality and remaining work.
