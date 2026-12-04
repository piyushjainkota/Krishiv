# KRISHIV Seed Intake Platform

The original seed website and integrated warehouse dispatch app are prepared in `apps/web` for GitHub source, the Vercel website, a Render backend and MongoDB Atlas. Users are created inside the app with usernames, passwords and roles. The migration is **not deployed**. The owner chose preparation only, without hosting charges. See [the release guide](docs/vercel-migration.md).

The current live combined app remains on [Netlify](https://krishiv-dispatch.netlify.app/hub). Its Atlas records remain unchanged. The original standalone API stays read-only for operational changes; local records and backups are retained.

For an isolated split-service preview, run `npm ci --ignore-scripts`, `npm run build:backend --workspace @krishiv/web`, `npm run build --workspace @krishiv/web`, then `npm run preview:local --workspace @krishiv/web -- --split`. Open `http://localhost:3003/platform`. The preview uses synthetic records, separate frontend/backend processes and a temporary local MongoDB replica set; it sends no email and never connects to Atlas. Generated test login details are in the ignored `apps/web/private/local-qa-auth.json` file. The former standalone setup is documented in [docs/khareef-2026.md](docs/khareef-2026.md).

Production-oriented monorepo scaffold for a seed producing company to manage:

- farmer registration imports from Excel
- raw seed intake against valid crop registrations
- certification-safe lot creation and allocation
- godown and stack traceability
- audit logs and role-aware workflows
- official raw seed intake reporting outputs

## Workspace Layout

- `docs/` implementation-ready product, architecture, reporting, and roadmap documents
- `apps/api/` Fastify + Prisma API scaffold
- `apps/web/` Next.js operator dashboard scaffold
- `packages/domain/` shared domain contracts and allocation rules

## Core Design Principles

- intake cannot exist without a valid linked crop registration
- lot quantity cannot exceed `200 QTL`
- stack segregation drives lot separation
- every receipt line remains traceable to registration, stack, lot, and report row
- certification rules are enforced at UI, API, service, and persistence layers
