# Deployment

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
| STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_REGION | Private S3-compatible bucket and optional endpoint. Production requires a bucket. |
| STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY | Optional storage credentials. Prefer workload identity when available. |
| SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM | Password-recovery mail via an SMTP relay with STARTTLS. |

Enable live sending only after configuring an isolated provider test mailbox and checking sender permissions and provider restrictions. Campaign logs distinguish sandbox simulation, provider acceptance, and uncertain outcomes. Review an uncertain send against the provider’s Sent folder before attempting a fresh send.
