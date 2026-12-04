# Khareef 2026

Start both services from the repository root:

```powershell
npm run dev:khareef-2026
```

- Platform: http://localhost:3001/platform
- Processing: http://localhost:3001/processing
- API health: http://localhost:4001/health
- MongoDB database: `krishiv_seed_khareef_2026` on the local MongoDB server.
- Backups: `mongo-backups/khareef-2026`.
- Season profile: `seasons/khareef-2026.json`.

Use the existing default login accounts: `admin` / `admin123`, `manager` / `manager123`, or `user` / `user123`. Farmer imports retain the configured admin import password.

The season begins with empty registrations, godowns, stacks, organizers, receipts, lots, payments, vouchers, discrepancies, and processing records. Login creates the standard access accounts. Add masters, then import this season's farmer registrations. The report season uses the standard code `KHARIF 2026`; the workspace is labelled `Khareef 2026`.

The same application code and features serve both seasons. Regular `dev:api` and `dev:web` commands retain the original configuration. The new launcher selects a separate database, ports, browser storage keys, and Next.js output folder. It never resets a database; restarting preserves new season entries.

To use another MongoDB server for this season, set `SEASON_MONGODB_URI` before running the launcher. Database selection remains fixed to the season profile. The local database was selected because the existing cloud connection was unavailable during setup.

Run `npm run test:season` to verify empty bootstrap, season imports, intake numbering, lot capacity and processing. The test uses a temporary local test database and removes only that database when it finishes.
