# MailPilot architecture

This project starts in an empty directory inside a broader Git working tree. Node.js and Python 3.11 are available on the development machine. npm and Python dependencies, PostgreSQL, Redis, and a Docker runtime are required for the full stack.

The browser uses the Next.js App Router and a same-origin API proxy. FastAPI validates requests and resolves the authenticated user from an opaque session cookie. SQLAlchemy and Alembic manage the database. Redis and Celery dispatch work from durable database records. The worker persists each recipient attempt and distinguishes provider acceptance from confirmed delivery.

- frontend/app and frontend/components contain routes and the design system.
- backend/app contains the HTTP API, database models, provider integrations, and worker.
- backend/migrations and backend/tests contain database revisions and regression tests.
- docs and root scripts contain architecture, operations, and Windows setup.

Gmail and Microsoft Graph use separate OAuth connections. Gemini is the primary AI provider. Private files use local storage in development and an S3-compatible store in production. The sandbox is an explicit sending mode and produces simulated outcomes.
