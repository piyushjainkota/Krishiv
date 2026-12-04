# Public release preparation — Vercel, Render and Atlas

Status: prepared, not published. On 4 December 2026 the owner selected Vercel for the website, Render for the backend and MongoDB Atlas for data, with in-app user logins. No paid plan, Render service or production deployment was created. The current Netlify app and live data remain unchanged.

## Final architecture

| Component | Responsibility |
| --- | --- |
| GitHub `piyushjainkota/Krishiv` | Source and CI; draft PR #2, branch `migration/seed-dispatch-vercel` |
| Vercel `krishiv-web`, `apps/web`, Node 24 | Original public website, seed/warehouse interface and same-origin API forwarding |
| Render Node web service | Account authentication, stock/challan operations, seed services, reports and on-demand PDF generation |
| MongoDB Atlas | Existing dispatch database and isolated current/historical seed databases |

The intended website address remains `https://krishivseed.vercel.app`. No Render URL is invented or preconfigured: set it only after the owned service has been created and its URL verified. The frontend refuses API calls when the backend URL or bridge secret is missing.

Browsers call the Vercel website's own API paths. A server-only bridge key authenticates requests to Render, so the public Render endpoint cannot bypass the website gateway. Browser-supplied client-IP headers are replaced; login attempts are rate limited. Session cookies remain HTTP-only, use SameSite=Lax, and are secure on HTTPS. Binary Excel downloads, cookie updates and original API paths survive the forwarding layer. The frontend has no MongoDB credentials or Google client secret.

## Website and permissions

The original marketing homepage, brown seed header, intake sidebar and processing layout remain in place. The public homepage is accessible without a business login. All seed records, warehouse stock, reports, user administration and backups require an authenticated account and the appropriate role.

| Route | Purpose |
| --- | --- |
| `/` | Original public seed website |
| `/platform` | Seed intake, dashboard, masters, finance and seed reports |
| `/processing` | Processing and government lot mapping |
| `/dispatch` | Challans, billing, six-stage Kanban, preparation progress and 30 warehouse reports |
| `/lot-transfers` | Approved seed-to-Expected-lot transfer |
| `/settings` | Admin integration settings and seed season/access policy |
| `/users` | Admin-created usernames, passwords, roles and access status |
| `/account` | Signed-in user's password change |
| `/setup` | One-time owner administrator setup using a private setup key |

Google sign-in is disabled in this candidate and is not required. The unsaved Google callback change was discarded; the current Netlify OAuth setup remains intact. Existing staff access codes remain a compatibility option during transition, while new logins are created in the app.

The first administrator chooses their username and password at `/setup`, using the private `ADMIN_SETUP_TOKEN` supplied through the backend environment. Setup updates the existing owner identity rather than creating a new owner, and refuses to run again after its password has been set. There is no public self-registration or default administrator password. Disable/remove the setup token after setup. Passwords use salted bcrypt hashes and require at least 12 characters (maximum 72 UTF-8 bytes).

An administrator manages staff under User logins. Role, username, password and access changes revoke previous sessions. Staff can change their own password after providing the current password; other sessions are revoked. The owner must remain an active administrator. Passwords and password hashes are never returned in account lists, snapshots or audit entries.

## Preserved business rules

Current seed season loads by default; historical seasons load on request and are view-only. Seed seasons are independent of dispatch financial-year/season counters. The dashboard distinguishes current packed stock from raw seed intake.

The board retains Expected lot → Printing labels → Printing bags → Departmental tags → Bags packed → Dispatch. Packing before tags remains allowed after whole-lot printing is complete. Dispatch requires both received tags and physical packed stock. Cancellation restores stock without reusing its challan number.

Seed transfers default to supervisor confirmation and create Expected lots with zero received tags and zero packed stock. Transfer retries cannot duplicate stock or allocate challan numbers. Admins may change future transfers to automatic after bag-plan approval.

PDFs are generated on demand. Seed Excel reports, BUSY pending-invoice filters and the 30 warehouse reports remain available. Email remains off; Render hosting does not supply an email sender. The retained daily-report logic can be enabled only after an email delivery provider is configured and verified. The prepared Vercel scheduler calls the protected Render report endpoint at 02:30 UTC / 08:00 IST through the gateway. Empty days send no report. No new AI model API is added.

## Local validation

From the repository root:

```text
npm ci --ignore-scripts
npm run typecheck --workspace @krishiv/web
npm run test:unified --workspace @krishiv/web
npm run test:season
npm audit --omit=dev --workspace @krishiv/web --audit-level=high
npm run build:backend --workspace @krishiv/web
npm run build --workspace @krishiv/web
npm run preview:local --workspace @krishiv/web -- --split
```

With the preview running, use a second terminal:

```text
npm run test:browser --workspace @krishiv/web
```

The preview uses synthetic records and a temporary local MongoDB replica set. Its frontend process has no database or Google credentials, exercising the actual split-service boundary. It sends no email and never connects to Atlas. Test logins and evidence live in ignored `apps/web/private` files. Chrome must be installed for browser checks.

The recorded checks cover password setup and session revocation, authorization, cross-site request blocking, shared login across modules, historical isolation, concurrent dispatch/tag limits, cancellations, approved transfers, Excel responses, on-demand PDFs, six-stage Kanban and phone layouts with a 9pt text floor. The active web app's production audit reports zero advisories. The retired standalone API has a separate legacy dependency tree and must remain read-only.

## Launch steps — not authorized yet

1. Resolve Vercel's plan requirement. The existing team remains on Hobby; [Vercel terms section 4](https://vercel.com/legal/terms) restrict Hobby to personal/non-commercial use. Moving the backend to Render does not remove that website-hosting restriction. No upgrade is authorized.
2. Review `render.yaml`. It defines one Free Node backend, no Render database and no persistent disk. Applying the Blueprint creates the service and starts its first deployment even though subsequent auto-deploys are off. Do not apply it during preparation only.
3. Configure Render using `apps/web/backend/.env.example` and the prepared private values. Preserve the existing `AUTH_SECRET`. Keep business writes and email off during staging. Never commit secrets, source snapshots or setup keys.
4. After verifying the owned Render service and its HTTPS URL, set `RENDER_API_URL` in the Vercel project. `API_PROXY_SECRET` must match at both hosts. The Vercel settings are prepared with `API_ROLE=gateway`; MongoDB and Google secrets have been removed from the frontend project. `CRON_SECRET` protects the scheduler at both hosts.
5. Stage and verify the website/backend together using the correct `APP_URL` for the reviewed staging origin. Set the canonical production origin before the production build. Confirm password setup/sign-in, cookies, data reads, exports and role enforcement. Automatic Vercel deployment is disabled for the migration branch; main remains unchanged.
6. Reconcile and snapshot live records immediately before cutover. Close the old writer, promote the verified release, enable the new writer and leave the old site read-only with the new address. Update the original local API cutover-marker URL only after the switch. Do not rerun imports over live records, reset counters or create test business records in production.

[Render Free instances](https://render.com/docs/free) sleep after 15 minutes of inactivity and may take about a minute to restart. They have a 750-hour monthly workspace allowance and limited resources; Render recommends paid instances for production. An idle free service is unsuitable for dependable background schedules without an external trigger. This preparation does not create a paid service, add a payment method or authorize extra usage charges.
