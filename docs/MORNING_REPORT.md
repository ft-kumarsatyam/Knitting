# Morning report

> **Update 06:05:** milestones 1 and 2 pass. Milestone 3 (AI research and drafts) is merged and its 528 tests pass, but it has not been installed or tried in a browser yet; review and testing are running.

Updated 2026-12-08 06:05 IST. **Milestone 1 passes. Milestone 2 passes** (tested at app 0.6.3). Both were tested on your Mac with fakes: no real email has been sent and no real job board, feed or checker has been contacted. Details: `ACCEPTANCE.md`.

One thing is not clean: the command `npm run test:integration` stops one test short when run in one go, because the CRM allows 100 requests a minute. Every test passes when its two files run one at a time. No test gave a wrong result. It is still to be fixed (T24).

## Built and committed
- Sender service (`knitting-sender/`): review, approve, send with a **fake** Gmail, limits, kill switch. 476 tests pass, 20 runs in a row.
- CRM app 0.6.3: draft panel and views, Discover screen (add by hand, CSV and LinkedIn export import, job boards, careers pages, funding feeds), simpler sidebar, Overview. 421 unit tests pass; 10 integration tests (see above).
- Milestone 3 (AI) is on a separate branch, not merged and not tested.

## Works (tested on throwaway copies)
- An address that was never checked cannot be approved or sent: also after a rename, a rename during a check, or a guess. A check you record by hand fills "Verified address" by itself and can then be sent.
- Draft in the CRM, review, approve, send through the fake Gmail, status back in the CRM. All sending limits.
- Preview before import, duplicates, re-import adds nothing, source and evidence on each record, clear reasons when a source fails.
- LinkedIn, Crunchbase and the Y Combinator directory are not fetched, also through pasted links, redirects and mirror sites on Knitting's list.
- Upgrade from 0.6.2 with no record changed. Ctrl+C during a send now waits up to 5 seconds for the result, otherwise marks it "unknown" and never resends it.

## Before you use 0.6.3 on your own CRM
- Addresses already marked Valid cannot be sent to until you check them again and set "Verified at" to now. This was tried and works.
- On an address you type into the CRM yourself, set "Discovery source". If you leave it, it says "Other" and Knitting does not treat it as a guess (T23).

## Not right yet
The test command (T24) and "Other" as the default origin (T23). Overview rows open unfiltered lists; some coloured text is faint; some run counts read oddly ("1 found · 3 new"); the screen runs one source at a time; `install-app` cannot be repeated for the same version (T25). Full list: `ACCEPTANCE.md`, "Open defects".

## Untested
- Real sources, Hunter, Reacher, real Gmail and Google sign-in, a real server. Safari and Firefox. Screen readers. Very large CSV files.
- Your own CRM was not changed and the new app version was not installed on it. It was stopped for about 35 minutes for testing and is running again (health check passed). Backup taken first: `local/backups/knitting-20261208-052820.sql.gz`.

## Try M2 (discovery)
About fifteen minutes, in a separate copy. Your CRM data is not touched. Do not press "New run" on a real job board: that contacts the real site.

1. In a terminal:
   ```
   cd "$HOME/Desktop/CRM Satyam"
   [ -d "$TMPDIR" ] || export TMPDIR=/tmp
   ./local/knitting.sh start
   ./local/knitting.sh backup
   ./local/knitting.sh stop
   KNITTING_NAME=knitting-try ./local/knitting.sh start
   ```
   The first start takes a few minutes.
2. Open http://localhost:2020 and sign up with a made-up email and password. Then the gear icon (Settings) > Developers > Create API key (any name, role Admin, Save) and copy the key.
3. `KNITTING_NAME=knitting-try ./local/knitting.sh install-app` and paste the key.
4. **Discover** > **Add by hand**: Link `https://www.linkedin.com/in/asha-example`, Company name `Northwind Labs`, First name `Asha`, Last name `Rao`, Email `asha@northwind.example`. Leave "Where the address came from" at "Not stated" (it is then saved as a guess). **Preview** ("1 found · 1 new"), then **Import 1 record** ("Added: 1 company, 1 person, 1 address.").
5. **Back to Discover** > **Import a CSV file**, paste these three lines, **Next: match columns**, **Preview import** ("2 found · 1 new · 1 already in Knitting"), **Import 1 record**:
   ```
   Company,First Name,Last Name,Email
   Northwind Labs,Asha,Rao,asha@northwind.example
   Contoso,Lee,Chen,lee@contoso.example
   ```
   Do it again (**Back to Discover** first): "0 new · 2 already", and Import is off.
6. Click **Overview**, then **Discover** > **Add a job board or careers page**: Kind "Careers page", link `https://www.linkedin.com/company/northwind`, Company `Northwind Labs`, **Preview results**. You should see "Never fetched".
7. **Overview** shows 2 contacts awaiting verification and the latest runs.
8. Go back to your CRM (you may have to sign in again):
   ```
   KNITTING_NAME=knitting-try ./local/knitting.sh stop
   ./local/knitting.sh start
   ```
   Remove the copy when you are done (it uses the same app keys as your CRM): `docker rm -v knitting-try && docker volume rm knitting-try-db knitting-try-files`.

How tested: steps 2 to 7 in headless Chrome on a new copy with a different name (the step 4 preview line was not captured this time; it was in the first M2 test), plus its start, install and stop, and your CRM's backup, stop and start. The removal command could not be run: removing containers is not permitted to the test agent.

## Try M1 (review and send)
About five minutes. Everything is fake and your CRM is not touched. The fake sends do count in this month's numbers on your sender.

1. In a terminal:
   ```
   cd "$HOME/Desktop/CRM Satyam/knitting-sender"
   [ -d "$TMPDIR" ] || export TMPDIR=/tmp
   docker info >/dev/null 2>&1 || colima start
   docker start knitting-sender-db
   ```
2. Set up. It asks for a login name (for example `owner`), then your own password twice (12 or more characters, nothing is shown as you type):
   ```
   npm ci && npm run db:setup && npm run set-password
   ```
3. Add three sample drafts and start. Leave this terminal open:
   ```
   npm run demo:seed && npm start
   ```
4. Open http://127.0.0.1:3100 (not `localhost`) and sign in with your password.
5. Under "Waiting for review" open **Asha Rao**. Press **Approve this version**.
6. **Sending controls** > **Turn sending on** > **Turn on**.
7. **Approvals** > **Asha Rao** > **Send approved email** > **Send now**. You should see "Accepted by the fake Gmail".
8. Wait 15 seconds. In a second terminal: `cd "$HOME/Desktop/CRM Satyam/knitting-sender" && grep -E '"(personName|senderStatus)"' data/fake-crm.json`. Asha shows `SENT`.
9. **Approvals** > **Lee Chen**: **Approve this version** is off and the page says the address is Unverified. **Approvals** > **Sam Patel**: also off, because the address is a pattern guess, although it reads Valid.
10. **Sending controls** > **Stop all sending**. Then Ctrl+C in the first terminal.

How tested: all ten steps on this version, on a copy of the sender with its own emptied database, in headless Chrome.

## Your tasks
See `OWNER_TASKS.md`. New: one more stopped test copy to remove when convenient. Nothing is needed to try the fake versions.
