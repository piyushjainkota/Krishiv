# Original website migration — prepared, not deployed

Status on 4 December 2026: the owner requested that the migration remain ready without incurring hosting charges. No paid plan was started. No Vercel release, production database migration or live-site switch has been performed.

## Prepared architecture

- Existing GitHub repository: `piyushjainkota/Krishiv`.
- Existing Vercel project: `krishiv-web`, root directory `apps/web`, Node.js 24.
- Intended existing site: `https://krishivseed.vercel.app`.
- MongoDB Atlas retains the existing dispatch database and the separate current/historical seed databases. Changing hosts does not require copying or resetting their records.
- The original marketing home page, brown seed application header, intake sidebar and processing screens are retained.
- Next.js route handlers host the dispatch backend and the adapted Fastify seed services under the same origin. MongoDB transactions protect stock and challan numbering across instances. Historical seed context is isolated per request.

## Routes and retained functions

| Route | Purpose |
| --- | --- |
| `/` | Original public seed website; link to Seed operations |
| `/platform` | Original seed intake, dashboard, masters, finance and seed reports |
| `/processing` | Original processing and government lot mapping |
| `/dispatch` | Challans, billing, process Kanban, printing/packing progress and warehouse reports |
| `/lot-transfers` | Review a mapped seed lot, approve the bag plan and transfer it to Expected |
| `/settings` | Admin-controlled future transfer mode, role mapping and current seed season |

Current seed season loads by default. Historical seasons load when selected and remain view-only. The seed season and dispatch financial-year/season series are independent. The seed dashboard also shows current packed bags not dispatched, clearly labelled as current warehouse stock.

The process board retains Expected lot → Printing labels → Printing bags → Departmental tags → Bags packed → Dispatch. Packing before tags remains allowed after the printing requirements are met. Dispatch requires both received tags and physical packed stock. One tag and one printed label are required per bag; each lot has a fixed bag weight. Cancellation restores stock immediately without reusing its challan number.

Transfers default to supervisor confirmation. An approved transfer creates an Expected lot with zero received tags and zero packed stock; raw intake bags never become finished packed stock automatically. Admin settings can change future transfers to automatic after plan approval. Transfer retries cannot duplicate stock or consume challan numbers.

Shared login uses the existing owner Google identity or staff access codes. Server-side permissions apply to every request. Staff with no seed access can still open their authorized warehouse module. Old seed password users are not reactivated.

PDFs are generated on demand. Excel/CSV exports, BUSY pending-invoice filters and the 30 warehouse reports are retained. The daily report endpoint is protected by `CRON_SECRET`; the prepared schedule is 02:30 UTC / 08:00 IST. Email remains disabled until the existing Gmail connection is checked and explicitly enabled. An enabled report uses the previous actual issue day and sends nothing for empty days.

The application uses deterministic workflow rules and reports. There is no new LLM integration, model API key or AI usage charge in this migration.

## Validation

Run from the repository root:

```text
npm ci --ignore-scripts
npm run typecheck --workspace @krishiv/web
npm run test:unified --workspace @krishiv/web
npm run test:season
npm audit --omit=dev --workspace @krishiv/web --audit-level=high
npm run build --workspace @krishiv/web
npm run preview:local --workspace @krishiv/web
```

With the isolated preview running, use a second terminal:

```text
npm run test:browser --workspace @krishiv/web
```

Browser QA uses a separate headless Chrome profile, synthetic fixture data and temporary local MongoDB. Evidence and test credentials are saved under the ignored `apps/web/private` directory. Do not use the fixture against a public site. The test server defaults to port 3003. Real Atlas data is verified with read-only checks; no production test challans or lots are created.

The active web app has no reported production dependency advisories in the recorded audit. The retired standalone API has a separate dependency tree with legacy advisories; it is not part of the Vercel app and should not be reopened as a production writer.

## Remaining release steps

1. Resolve the hosting plan decision. The existing Vercel team is on Hobby. [Vercel's terms, section 4](https://vercel.com/legal/terms) restrict Hobby to personal or non-commercial use. [Pro pricing](https://vercel.com/docs/plans/pro-plan) starts at US$20/month plus applicable taxes and excess usage. No upgrade is authorized.
2. Add the intended site's `/auth/google/callback` URL to the existing Google OAuth web client, retaining the current Netlify callback during transition. Owner review/sign-in may be needed. Google sign-in for the new host has not been tested live.
3. Configure the server-only environment values in the existing Vercel project. A private prepared configuration is retained outside Git. Preserve `AUTH_SECRET` so an existing encrypted Gmail credential remains readable. Begin with writes and daily email disabled. Never add credentials to `NEXT_PUBLIC_` variables.
4. Build a staged production deployment without assigning the existing domains. Verify the deployed frontend, server handlers, Atlas reads and Google sign-in before promotion. The branch `migration/seed-dispatch-vercel` has automatic deployment disabled in `apps/web/vercel.json`.
5. Snapshot and reconcile live data immediately before cutover. Temporarily close old-site writes, promote the tested deployment and enable the new writer. Keep the old site read-only with a link to the restored address. Do not run the original import again over live cloud records or reset counters.
6. Update the original local API's cutover marker URL after the successful switch. Its existing guard stays in place until then. Verify email authorization and report history before enabling the daily report.

No Netlify site, Atlas database, historical record, user, challan or serial counter is deleted by this migration.
