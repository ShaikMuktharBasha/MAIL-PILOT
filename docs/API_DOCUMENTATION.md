# API documentation

FastAPI serves OpenAPI at /docs and /openapi.json. Browser requests use a same-origin proxy under /api. The session cookie scopes all workspace resources to a user. A share URL grants temporary access only to the document explicitly shared.

| Route family | Implemented operations |
| --- | --- |
| /api/health | Persistence readiness and sandbox state |
| /api/auth and /api/users | Register, sign in, sign out, OAuth sign-in, recovery, profile, and session revocation |
| /api/accounts | OAuth connection, provider configuration, incremental mailbox sync, and disconnect |
| /api/inbox, /api/messages, and /api/threads | Filter folders, fetch message and conversation, handle attachments, update supported mailbox state, preview formatted content, save drafts, and schedule sends |
| /api/contacts and /api/imports | Contact records, contact history, CSV export, inspect sheets, map and validate rows, commit import, and download rejected rows |
| /api/resumes and /api/templates | Private files and versions, authenticated download, signed share URLs, reusable templates, and defaults |
| /api/campaigns | Create and list, persist exclusions, edit and review recipient previews, queue personalization, approve, pause, resume, cancel, and inspect delivery logs |
| /api/applications and /api/followups | Create and update applications, export records, review follow-up drafts, approve a send, and cancel |
| /api/workflows and /api/automation | Save and activate workflows, trigger manual runs, read execution history, and approve or cancel pending runs |
| /api/ai | Authorized draft generation, summaries, suggested replies, classifications, and saved generation history |
| /api/analytics | Dashboard, aggregate report, and report CSV |
| /api/notifications and /api/settings | Read notices, manage provider choice, set send defaults, and maintain the suppression list |

Lists used by inbox, contacts, campaigns, and applications support pagination. Typical responses are 401 for an unavailable session, 404 for an unavailable or cross-tenant resource, 409 for an invalid state transition, 422 for validation errors, and 429 for rate limits.
