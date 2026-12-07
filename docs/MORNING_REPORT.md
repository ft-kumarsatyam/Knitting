# Morning report

Updated 2026-12-08 05:20 IST. **Milestone 1 passes. Milestone 2 does not pass yet** (tested at app 0.6.2). Both were tested on your Mac with fakes: no real email has been sent and no real job board, feed or checker has been contacted. Details: `ACCEPTANCE.md`.

## Why M2 does not pass
- An address that was never checked can still show "Valid", and the sender would then accept it after your approval.
- Fixes are written on two branches (`fix/m2-app`, `fix/m2-sender`) but are not merged and not tested. Next: merge, update the sender database, retest.
- Do not install 0.6.2 on your own CRM to send from it. Wait for the retest.

## Built and committed
- Sender service (`knitting-sender/`): review, approve, send with a **fake** Gmail, limits, kill switch. 423 tests pass, 20 runs in a row.
- CRM app 0.6.2: draft panel and views, Discover screen (add by hand, CSV and LinkedIn export import, job boards, careers pages, funding feeds), simpler sidebar, Overview. 331 unit tests and 8 integration tests pass.

## Works (tested in a browser on throwaway copies)
- The M1 flow: draft in the CRM, review, approve, send through the fake Gmail, status back in the CRM. All sending limits.
- Preview before import, duplicates, re-import adds nothing, source and evidence on each record, clear reasons when a source fails.
- LinkedIn, Crunchbase and the Y Combinator directory are not fetched, also through pasted links and redirects.
- Fresh install, and upgrade from M1 and from 0.3.1 with no record changed.
- Ctrl+C now stops the sender.

Pictures of the new sidebar and Overview: `screenshots/m2/overview-and-sidebar-light.png` and `-dark.png`.

## Not right yet
Besides the address problem: archive or mirror links to LinkedIn pages are fetched; Overview rows open unfiltered lists; some coloured text is faint; some run counts read oddly; the screen runs one source at a time; Ctrl+C during a send does not wait for the result (it is then marked "unknown" and not resent). Full list: `ACCEPTANCE.md`, "Open defects".

## Untested
- Real sources, Hunter, Reacher, real Gmail and Google sign-in, a real server. Safari and Firefox. Screen readers. Very large CSV files.
- Your own CRM was not changed and the new app version was not installed on it. It was stopped for about an hour for testing and is running again (health check passed). Backup taken first: `local/backups/knitting-20261208-041117.sql.gz`.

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
2. Open http://localhost:2020 and sign up with a made-up email and password. Then Settings > Developers > Create API key (any name, role Admin, Save) and copy the key.
3. `KNITTING_NAME=knitting-try ./local/knitting.sh install-app` and paste the key.
4. **Discover** > **Add by hand**: Link `https://www.linkedin.com/in/asha-example`, Company name `Northwind Labs`, First name `Asha`, Last name `Rao`, Email `asha@northwind.example`. **Preview** ("1 found · 1 new"), then **Import** ("Added: 1 company, 1 person, 1 address.").
5. **Discover** (sidebar) > **Import a CSV file**, paste these three lines, **Next: match columns**, **Preview import** ("2 found · 1 new · 1 already in Knitting"), **Import 1 record**:
   ```
   Company,First Name,Last Name,Email
   Northwind Labs,Asha,Rao,asha@northwind.example
   Contoso,Lee,Chen,lee@contoso.example
   ```
   Do it again: "0 new · 2 already", and Import is off.
6. Click **Overview**, then **Discover** > **Add a job board or careers page**: Kind "Careers page", link `https://www.linkedin.com/company/northwind`, Company `Northwind Labs`, **Preview results**. You should see "Never fetched".
7. **Overview** shows 2 contacts awaiting verification and the latest runs.
8. Go back to your CRM (you may have to sign in again):
   ```
   KNITTING_NAME=knitting-try ./local/knitting.sh stop
   ./local/knitting.sh start
   ```
   Remove the copy when you are done (it uses the same app keys as your CRM): `docker rm -v knitting-try && docker volume rm knitting-try-db knitting-try-files`.

How tested: steps 2 to 7 and the copy's start, install and stop, on a throwaway copy with a different name, from a temporary copy of the code, with sign-up and the key made by a script in headless Chrome. Your CRM's backup, stop and start were run during testing. The removal command was not run.

## Try M1 (review and send)
About five minutes. Everything is fake and your CRM is not touched.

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
3. Add two sample drafts and start. Leave this terminal open:
   ```
   npm run demo:seed && npm start
   ```
4. Open http://127.0.0.1:3100 (not `localhost`) and sign in with your password.
5. Under "Waiting for review" open **Asha Rao**. Press **Approve this version**.
6. **Sending controls** > **Turn sending on** > **Turn on**.
7. **Approvals** > **Asha Rao** > **Send approved email** > **Send now**. You should see "Accepted by the fake Gmail".
8. Wait 15 seconds. In a second terminal: `cd "$HOME/Desktop/CRM Satyam/knitting-sender" && grep -E '"(personName|senderStatus)"' data/fake-crm.json`. Asha shows `SENT`.
9. **Approvals** > **Lee Chen** > **Approve this version**. Send stays off because the address is Unverified.
10. **Sending controls** > **Stop all sending**. Then Ctrl+C in the first terminal.

How tested: steps 1 to 9 were last run in the M1 test (before the M2 changes), on a copy of the sender with its own empty database. Ctrl+C was retested on this version with a browser open.

## Your tasks
See `OWNER_TASKS.md`. New: remove some leftover test copies when convenient, and one choice about company icons. Nothing is needed to try the fake versions.
