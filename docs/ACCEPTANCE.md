# Quality gates

The tester fills in evidence (command and result, or screenshot path). A box is ticked only with evidence. A gate that fails blocks the work that depends on it.

## G1 Design (before screens are built)
- [ ] `DESIGN_SPEC.md` covers every screen in master plan 19.3 with loading, empty, error and filled states.
- [ ] It follows `knitting/DESIGN.md` and the current UI in `knitting-app/`.

## G2 Sending safety (before any other part may rely on the sender)
- [ ] All of `CONTRACT.md` section 9 passes against real Postgres, 20 runs in a row.
- [ ] Reviewer reports no open critical or high finding.

## G3 Data and discovery
- [ ] Every discovered record has source, time and evidence. Re-import creates no duplicates.
- [ ] Guessed or unbacked addresses cannot stay `VALID`.
- [ ] App installs fresh and upgrades from 0.3.1 without losing records.
- [ ] Manual add and CSV import save a record with its source.
- [ ] Greenhouse, Lever and Ashby adapters pass on saved samples; unstated salary and remote policy stay empty or Unknown.
- [ ] Funding feed adapters (Entrackr, Inc42, TechCrunch) pass on saved samples; unstated amount or round stays empty.
- [ ] A failed source shows its reason and the run is "Partly done"; other sources still finish.
- [ ] No code fetches LinkedIn, Crunchbase or the Y Combinator directory, including pasted links and redirects.

## G4 AI
- [ ] Drafts use only approved facts and supplied evidence; injection samples have no effect.
- [ ] Budget hard stop works. AI code cannot approve or send.

## G5 Screens
- [ ] Each screen checked in a browser: light and dark, keyboard only, narrow width, long text.
- [ ] No console errors, dead buttons or placeholder data.
- [ ] M2 interface section: screenshots of the simplified sidebar and Overview from a running throwaway copy (the owner's own CRM is not changed during the run).

## G6 Security
- [ ] No secret in the repository, logs, browser bundle or error pages.
- [ ] Approval page checks in `CONTRACT.md` section 8 tested.
- [ ] Dependency audit run; high findings fixed or explained.

## G7 Production readiness (prepared and rehearsed locally, not deployed)
- [ ] Uses production CRM images and `NODE_ENV=production`, not the development image.
- [ ] Logic functions work with the production setting (they are disabled by default).
- [ ] TLS reverse proxy, only needed ports open, secrets outside the repository.
- [ ] The Knitting name and theme from `local/` also apply to the production images.
- [ ] Health checks, restart policy, log rotation, disk-space and failed-backup warnings.
- [ ] Encrypted backups of both databases and files; a restore into empty volumes verified.
- [ ] Upgrade and rollback runbook tried once.
- [ ] Licence duties for the modified build written down (AGPL source offer, trademark).

## G8 Handoff
- [ ] A clean start from the written steps works.
- [ ] `OWNER_TASKS.md` names every value and where it goes.
- [ ] Report lists passed, failed and untested items.
