# Database schema

PostgreSQL is the application database. Alembic manages the initial schema plus the campaign personalization and message-format revisions. The automated API tests also run against disposable SQLite databases.

| Area | Tables and invariants |
| --- | --- |
| Identity | users, sessions, rate_limits, and audit_logs. User emails are unique. Session and recovery tokens are stored as hashes with expiration. |
| Mail | email_accounts and email_messages. Provider credentials are encrypted. Provider message identifiers are unique within each provider account. An account stores mailbox continuation cursors. |
| Outreach | hr_contacts, contact_imports, and suppression_list. Contact and suppression addresses are unique within a user workspace. |
| Documents | resume_files and email_templates. Document rows reference private storage keys. Campaigns record exact attachment references. |
| Campaign execution | campaigns, campaign_recipients, and email_delivery_logs. Recipients are unique by campaign and email. Each delivery attempt has one log entry. PostgreSQL row locks protect claims and state changes. |
| Applications | applications and followups. Campaign recipients link to their application. Each application can use a sequence position only once. |
| Workflow and activity | automation_workflows, workflow_executions, ai_generations, and notifications. A paused execution retains its node definition and resume position. |

User-owned rows carry an indexed owner reference. Resource access resolves IDs inside the current user's workspace. Provider thread identifiers live on message and recipient records. Profile, preferences, template category, contact tags, and workflow node data use columns or JSON fields on their owning records.

A live provider can accept a send before MailPilot commits the result. A lost response or worker interruption can therefore leave an uncertain outcome. The worker records that outcome for reconciliation without automatically sending the recipient another message.
