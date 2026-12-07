# Phase 1 handoff (2026-12-07)

## Built, in `knitting-app/`
- 9 objects: candidate profile, skill, project, experience, education, job (`jobOpening`, since `job` is reserved), contact method, outreach campaign, pipeline entry (`campaignContact`).
- 10 relations to each other and to the existing company and person records; extra fields on both.
- Kanban views for jobs and pipeline; a flat job-search sidebar with a "My profile" folder; an overview start page (sending status, what needs attention, pipeline stage counts, record totals). App version 0.3.1.
- Install hook: one profile, 51 skills (`Needs confirmation`, Redis `Learning`), IncidentOps Copilot. Nothing is approved for outreach.
- Contact check: lowercases email addresses and withdraws `Valid` from guessed or unbacked entries.
- Role with no email permission.

## Verified
- Type check; 12 unit tests; 3 integration tests on `twentycrm/twenty-app-dev:v2.70.0` with SDK 2.68.0.
- First-time install from a locally published package ran the seed under the app role.

## Not done or not verified
- The integration test changed with the overview and has not been re-run. A first-time install of 0.3.1 has not been rehearsed (installs and upgrades of 0.2.0 to 0.3.1 were).
- Screens were checked in a preview copy with made-up data (`docs/screenshots/`), mostly light mode on a desktop width; not every dialog, menu or settings sub-page was opened.
- Layouts of tables, boards and record pages are the underlying CRM's. Only the theme, sidebar, start page and overview are Knitting's own.
- CSV import and export are the CRM's built-in ones; not tested with these objects.
- No custom profile editor (tabs, bulk skill entry, completeness indicator, fact preview). Native tables and record pages only.
- The contact check runs just after a save, so it is not a guarantee. The sender service must re-check at send time.
- The renamed source in `knitting/` has still not been built; the local run applies the name to the upstream image instead (see below). Some upstream wording and links may remain.

## Run it
The CLI needs Node 24.5 or newer. This Mac's Node 22 is too old for it and Node 25 crashed, so the CLI was run inside the test container.
```
cd knitting-app
yarn install && yarn typecheck && yarn test
# with a server on :2020 and TWENTY_API_URL / TWENTY_API_KEY set
yarn twenty app apply --create && yarn test:integration
```
`app apply` does not run install hooks; install a published package to seed.

## Running it on this Mac
`local/` holds a thin layer over `twentycrm/twenty-app-dev:v2.70.0`: Knitting name and logo, no demo workspace, IMAP/SMTP off, analytics database off. Own secrets are in `local/.env`.
```
./local/knitting.sh start | stop | status | logs | install-app | backup
```
First run: sign up at http://localhost:2020, create an API key (Settings > Developers, Admin role), run `install-app`.

Rehearsed on a throwaway copy: start, sign-up, install, seed, 3 integration tests (Phase 1), backup file creation. Restoring a backup has not been tested.

Limits: this is the upstream development image (`NODE_ENV=development`), listening on this Mac only. Do not expose it to a network. Changing `knitting-app` later needs a higher version in `package.json` before `install-app`. Changing `local/Dockerfile` needs a rebuild and a new container (data volumes are kept). The earlier `knitting-dev` demo server was removed.

## Look and naming (2026-12-08)
- `local/brand/knitting.css` is the theme for every screen: colour scale and surfaces at the top. `logo.svg` and `knitting-help.html` sit beside it.
- `local/rebrand.mjs` renames remaining text, points documentation links at the local help page, starts the app on the overview, and injects the theme. It stops the build if the upstream code it patches changes.
- The theme hides: links to the upstream company, its promo banners, the app marketplace, the Community page link and the record "Send Email" button. Hidden is not disabled; the role and mailbox settings are what prevent sending.
- `install-app` also removes the Opportunities, Tasks, Notes, Dashboards, Automations and mail Campaigns sidebar entries (records are kept) and unlists third-party apps.
- Unchanged on purpose: licence files, legal agreement documents, protocol header names. If Knitting is ever hosted for other people, the AGPL source-offer duty applies.
- Apply a change: `docker build -t knitting-local:2.70.0 local`, then recreate the `knitting` container (data is in the `knitting-db` and `knitting-files` volumes).

## Next: Phase 2
Company and job source adapters, contact import, verification adapters, deduplication.
