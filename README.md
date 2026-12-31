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

## Use OpenClaw for local drafts

1. [Install OpenClaw](https://docs.openclaw.ai/install) and onboard a dedicated local Gateway with a working model. An [Ollama model](https://docs.openclaw.ai/providers/ollama) can run on your own hardware without a paid model API.
2. In that Gateway's configuration, set `gateway.bind` to `"loopback"`, `gateway.auth.mode` to `"token"`, and `gateway.http.endpoints.chatCompletions.enabled` to `true`. Set `tools.deny` to `["*"]` and keep the dedicated Gateway free of connected accounts and third-party skills. [Gateway API documentation](https://docs.openclaw.ai/gateway/openai-http-api)
3. Run MailPilot's backend natively on the same machine. In MailPilot's local `.env`, set `OPENCLAW_GATEWAY_TOKEN` to the Gateway's token. Set `OPENCLAW_GATEWAY_PORT` if the Gateway uses a port other than `18789`, then restart the backend.
4. Open MailPilot's **AI Assistant**, choose **OpenClaw (local gateway)**, and send a prompt. MailPilot sends your prompt and recent turns from that AI chat, and saves the generated result in your history. Use your own example text and keep synced Gmail content out of the prompt.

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
