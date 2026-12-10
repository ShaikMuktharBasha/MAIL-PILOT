# Deployment

## Render free preview

In Render, create a Blueprint for `ShaikMuktharBasha/MAIL-PILOT` on `main` and choose `render.free.yaml` as the Blueprint path. The plan should contain one Free web service and one Free PostgreSQL database. The web service runs Next.js, the loopback-only FastAPI server, and scheduled jobs. PostgreSQL stores app data and private uploads. Render sets the public origin and database connection and generates the session secret.

Wait for `/api/health` to return `{"status":"ok","sandbox":true}` on the Render URL. Create an email/password account, then queue a sandbox campaign to verify simulated delivery. For Google sign-in, set `GOOGLE_CLIENT_ID` on the web service and add the exact Render HTTPS origin in Google Cloud. [Google sign-in setup](#sign-in-with-google)

The web service sleeps after 15 minutes without inbound traffic. Jobs resume when a request wakes the service. The database has 1 GB of space and expires after 30 days. Export data before expiry if you need to retain it. [Render free-tier limits](https://render.com/docs/free)

## Render

The root `render.yaml` defines the public Next.js frontend, private FastAPI API, Celery worker, one scheduler, PostgreSQL, and private Render Key Value. The services use Singapore and paid compute plans. Review the resource list and charges in Render before applying the Blueprint. [Render pricing](https://render.com/pricing)

1. Create a private S3-compatible bucket and a credential scoped to that bucket. This bucket is shared by the API and worker for uploads and campaign attachments.
2. Open [Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FShaikMuktharBasha%2FMAIL-PILOT), sign in, and review the Blueprint. Enter `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, and `STORAGE_SECRET_KEY` in Render. For AWS S3, the endpoint can be `https://s3.<region>.amazonaws.com`. Keep these values in Render's environment settings.
3. Wait for the web service to pass `/api/health`. The API runs Alembic before starting. The frontend uses Render's private service address for the API, and the API uses the frontend's generated HTTPS origin for browser requests and sign-in.
4. Set `GOOGLE_CLIENT_ID` on the API and add the deployed frontend origin to the Google OAuth client's **Authorized JavaScript origins**. If you later configure mailbox or AI integrations, set their credentials on both the API and worker so they can execute background tasks. Set `FRONTEND_URL` on both services to the actual public origin if you switch to a custom domain.
5. Register a test user and queue an approved sandbox campaign. Verify that the worker records a simulated delivery before enabling live mail. Update `MAIL_SANDBOX` in the shared environment group when you are ready for live delivery.

Automatic application deployments are off in the Blueprint. Deploy a new commit from the Render dashboard after its GitHub checks pass. The Blueprint defines exactly one Celery scheduler. [Render Blueprint reference](https://render.com/docs/blueprint-spec)

## Vercel frontend

1. Import `ShaikMuktharBasha/MAIL-PILOT` into Vercel. Use `main` as the production branch, `frontend` as the Root Directory, and Next.js as the framework. Reserve the production hostname before configuring the API. [Vercel monorepo setup](https://vercel.com/docs/monorepos)
2. Deploy the API, one Celery worker, and one Celery scheduler from the repository root using `backend/Dockerfile` on a container host. Provision PostgreSQL, a Redis endpoint that supports the Redis protocol, and a private S3-compatible bucket. The API needs an HTTPS hostname that Vercel can reach. Keep the workers and datastores private where supported.
3. Set `APP_ENV=production`, `FRONTEND_URL` to the Vercel production origin, and `MAIL_SANDBOX=true` for the initial smoke test. Use one generated `SECRET_KEY` across the API and workers. Configure storage, PostgreSQL, and Redis using the environment variables below. Hosted PostgreSQL URLs starting with `postgresql://` or `postgres://` use the app's installed Psycopg driver.
4. Run `alembic upgrade head` once against the production database before starting the first API or workers. The API's default container command listens on port `8000`. Set the worker startup command to `celery -A app.worker:celery worker --loglevel=INFO --concurrency=2` and the scheduler startup command to `celery -A app.worker:celery beat --loglevel=INFO --schedule=/tmp/mailpilot-beat`.
5. Set `BACKEND_URL` in the Vercel project to the API's HTTPS origin, with no path, then deploy. The Next.js rewrite serves the API under `/api` on the frontend domain so browser sessions use that same domain. Preview authentication requires a test backend configured for that preview's origin. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)
6. Verify `/api/health` on the Vercel domain, register a test user, and queue a sandbox campaign. Confirm the worker records a simulated delivery. Add the Vercel production origin to the OAuth client's **Authorized JavaScript origins** before trying Google sign-in.

Railway can host the API, worker, scheduler, and backing services. Set `RAILWAY_DOCKERFILE_PATH=backend/Dockerfile` for each of the three application services, keep the repository root as the build context, and set the API's health check to `/api/health` and port to `8000`. Use the API's pre-deploy command for migrations, then start the worker and scheduler. [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) · [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)

## Services

Use PostgreSQL, Redis, one or more Celery workers, one scheduler, a migration job, the FastAPI service, and the Next.js web application. The provided Compose file is a local development stack.

For a production deployment, run Alembic once before starting the new API and workers. Set the frontend build argument and runtime BACKEND_URL to the internal HTTPS or private-network API address. Serve the frontend over HTTPS and set FRONTEND_URL to its external origin. Keep PostgreSQL, Redis, and the API private. Terminate TLS at the ingress, configure upload limits, and disable reverse-proxy access logging for OAuth callback query strings and signed document paths. Monitor the API health check, queue age, provider failures, and uncertain delivery records. Back up PostgreSQL and enable versioning and backups for the private storage bucket.

Use a managed PostgreSQL instance and create a database and application role for MailPilot. Set DATABASE_URL using the postgresql+psycopg scheme. Use authenticated Redis with TLS where supported and set REDIS_URL. Run Celery beat as a single replica. On Windows use Docker Desktop, a Linux Redis service, or a managed Redis instance. Native Windows development runs Celery with the solo pool.

## Sign in with Google

Create or select a **Web application** client in Google Cloud. Add the exact value of `FRONTEND_URL` to **Authorized JavaScript origins** for that client. For local development, use `http://localhost:3000`. Google also recommends adding `http://localhost` for local testing. Complete the app branding and audience settings. [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

Set `GOOGLE_CLIENT_ID` and a randomly generated `SECRET_KEY` of at least 32 characters, then restart the backend. The sign-in button opens Google's popup. MailPilot verifies the returned ID token for the configured client and checks the browser nonce before signing in. The popup flow uses only the client ID.

## Gmail mailbox connection

Enable the Gmail API, then add the complete public URL ending in `/api/accounts/oauth/gmail/callback` to **Authorized redirect URIs**. Set `GOOGLE_CLIENT_SECRET` on the backend in addition to the client ID. Set `GOOGLE_REDIRECT_URI` to the callback URL if it differs from the default. Gmail requests Gmail modify access for reading, composing, and changing labels. Complete any Google verification required for your deployment. The existing server-side sign-in redirect also uses the secret and the `/api/oauth/google/callback` redirect URI when used.

See the [Gmail authorization guide](https://developers.google.com/workspace/gmail/api/auth/web-server) and the [history synchronization API](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list).

## Outlook OAuth

Register a Microsoft Entra web application for the desired account types. Add /api/accounts/oauth/outlook/callback on the public frontend origin as a web redirect URI. Grant delegated permissions for User.Read, Mail.ReadWrite, and Mail.Send. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, and MICROSOFT_TENANT_ID. Use the tenant identifier for an organization-restricted deployment.

See [Microsoft Graph permissions](https://learn.microsoft.com/en-us/graph/permissions-reference) and the [message delta API](https://learn.microsoft.com/en-us/graph/delta-query-messages).

## Environment

| Variable | Purpose |
| --- | --- |
| APP_ENV | Set production for HTTPS-only cookies and startup validation. |
| FRONTEND_URL, BACKEND_URL | External frontend origin and internal API address. |
| DATABASE_URL, REDIS_URL | PostgreSQL and Redis connections. |
| POSTGRES_PASSWORD | Local Compose database password. URL-encode special characters when configuring a database URL. |
| SECRET_KEY | Unique secret of 32 characters or more for provider credential and OAuth state encryption. Store it in a secret manager. Rotating it requires reconnecting existing accounts. |
| JWT_SECRET | Reserved environment slot. MailPilot sessions use opaque browser cookies. |
| MAIL_SANDBOX | Set true to block live mail delivery globally. |
| GEMINI_API_KEY, GEMINI_MODEL | Gemini API key and model. Gemini is available when the key is set. |
| OPENAI_API_KEY, OPENAI_MODEL | Optional OpenAI key and model. |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI | Google OAuth credentials and optional full Gmail callback URL. |
| MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID | Microsoft OAuth credentials and tenant. |
| STORAGE_PATH | Directory for private files when no bucket is configured. |
| STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_REGION | Private S3-compatible bucket and optional endpoint. |
| STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY | Optional storage credentials. Prefer workload identity when available. |
| STORAGE_IN_DATABASE | Store private document contents in PostgreSQL. Enabled by `render.free.yaml`. |
| EMBEDDED_JOBS | Run the Celery schedule within the API process. Enabled by `render.free.yaml`. |
| SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM | Password-recovery mail via an SMTP relay with STARTTLS. |

Enable live sending only after configuring an isolated provider test mailbox and checking sender permissions and provider restrictions. Campaign logs distinguish sandbox simulation, provider acceptance, and uncertain outcomes. Review an uncertain send against the provider’s Sent folder before attempting a fresh send.
