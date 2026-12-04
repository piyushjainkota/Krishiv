# KRISHIV operational interface reference

The user explicitly requested on 24 October 2026 that the KRISHIV Seeds web app use the same interface and visual style as SATHI / SeedTrace. Use the reviewed SATHI screens as the direct reference for future operational UI work.

## Implemented visual system

- A 50 px burnt-orange header with a darker 230 px KRISHIV wordmark area, navigation toggle, intake/processing module links and organization account menu.
- A cream 230 px sidebar with KRISHIV identity, status, menu search, line icons and expandable navigation groups.
- A slim announcement ribbon and light-gray application background.
- A pale season/crop context panel, pastel dashboard metric cards and white dashboard panels.
- Brown transaction-panel title bars, white form bodies, compact bordered inputs and warm action buttons.
- Bordered data tables and consistent styling across intake, finance, reports and processing.
- Mobile navigation drawer with close overlay and Escape support; forms stack on narrow screens.

The operational theme retains KRISHIV branding. The public marketing homepage is outside this visual change. Existing API calls, data rules, reports and document generation remain in their respective modules.

## Source locations

- `apps/web/app/components/portal-chrome.tsx`: shared header, sidebar, announcement/context components and sidebar hook.
- `apps/web/app/seedtrace-theme.css`: operational theme, scoped to `.appShell` and `.loginShell`; loaded after the existing stylesheet.
- `apps/web/app/platform/page.tsx`: intake platform shell, navigation, context filters and dashboard cards.
- `apps/web/app/processing/page.tsx`: processing workspace shell.

Year and season identify the selected workspace/database and are read-only in the context panel. Crop and variety select the working context throughout Raw Seed Intake: registration/import views, intake entry/edit, lots, discrepancies, slips, farmer vouchers, dashboards and reports. The selection persists for the season when the page is refreshed. Do not imply that changing a visual season field changes the backing database.

Show All restores the combined working records, grouped alphabetically by crop and variety, then by farmer name. Explicit table sorts operate within those groups. Reports with a specific grouping (for example, daily payment registers) retain that report's own order. Report API previews and Excel exports enforce exact crop/variety context independently of additional free-text filters. Complete bootstrap data remains separate from the filtered view, and receipt numbering remains global to the season. Godown/stack masters remain available even before a variety's first intake. Organizer settlements shared across varieties require Show All so an entire organizer payment is never attributed to only one variety.

## Verification

The web production build and TypeScript checks passed. Browser checks covered sign-in, intake rendering, finance/report navigation, menu search, crop filtering/reset, desktop sidebar collapse, mobile navigation and Escape, processing data loading, and phone-width overflow. No intake or financial records were submitted during the UI checks.

Screenshots and the compact verification record are in `docs/ui-evidence/2026-10-24/`. Reference screenshots of SATHI are in `seedtrace-review-2026-10-23/evidence/`.

Start the existing season app with `npm run dev:khareef-2026` and open `http://localhost:3001/platform`. The earlier/default season uses the same UI source.
