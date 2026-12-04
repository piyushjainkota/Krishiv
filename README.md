# KRISHIV Seed Intake Platform

The original seed website and integrated warehouse dispatch app are prepared in `apps/web` for the existing GitHub → Vercel → MongoDB Atlas structure. The migration is **not deployed**. The owner chose to keep it ready without hosting charges on 4 December 2026. See [the migration guide](docs/vercel-migration.md).

The current live combined app remains on [Netlify](https://krishiv-dispatch.netlify.app/hub). Its Atlas records remain unchanged. The original standalone API stays read-only for operational changes; local records and backups are retained.

For an isolated preview of the prepared migration, run `npm ci --ignore-scripts`, `npm run build --workspace @krishiv/web`, then `npm run preview:local --workspace @krishiv/web`. Open `http://localhost:3003/platform`. The preview uses synthetic records and a temporary local MongoDB replica set; it sends no email and never connects to Atlas. Its generated test access code is in the ignored `apps/web/private/local-qa-auth.json` file. The former standalone setup is documented in [docs/khareef-2026.md](docs/khareef-2026.md).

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
