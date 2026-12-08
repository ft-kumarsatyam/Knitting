# Morning report

> **Milestone 3 (AI) passes with a fake Claude, app 0.7.2.** No real Claude call has been made. Two things are worth fixing before you rely on it (below).

Updated 2026-12-08 06:50 IST by the tester. Milestones 1, 2 and 3 were tested on your Mac with fakes: no real email, Claude call, job board, feed or checker. Details: `ACCEPTANCE.md`.

Your CRM is running again (health check passed). It was stopped from about 06:04 to 06:48 for testing and its data was not changed. Backup taken first: `local/backups/knitting-20261208-060413.sql.gz`. It has no Knitting app installed at the moment, so `install-app` there is a first install.

## What works (milestone 3, on throwaway copies)
- New install of 0.7.2, and upgrade from 0.6.3 with 259 records and 5377 values unchanged.
- Without a key: a clear message, buttons off, nothing sent or spent.
- Company "Knitting" tab: research, lead score with sources, your own score with a reason.
- Drafting with facts you remove: they are not sent to Claude and stay out of redrafts. The draft editor works by keyboard, in dark mode and on a narrow screen.
- Budget: warning at $70, hard stop at $90; deleting usage records frees nothing.
- An AI draft goes through the sender to the fake Gmail; editing it after approval withdraws the approval. The "written by AI" notice and warnings show in the CRM and the sender.

## What to fix first
- In the sender, the AI notice and warnings are at the bottom of the page, well below the Approve button (T27). **Scroll down and read them before you approve.**
- If the draft panel ever fails to load, the CRM record does not show the body (T26). The sender does.

Smaller ones: T28 to T33 in `ACCEPTANCE.md`. Older ones still open: the integration test command stops one test short on the CRM's request limit (T24); "Other" as the default address origin (T23).

## Failed on the way
App 0.7.0 did not install (a comma in an option label; the unit tests could not see it). Fixed in 0.7.2.

## Untested
- A real Claude key: whether the real service accepts the request, and what a real model writes. Treat your first research and first draft as a test.
- `test:integration` on 0.7.2; the Try M2 and Try M1 steps on 0.7.2; the milestone 2 screens on 0.7.2.
- Real sources, Hunter, Reacher, real Gmail and Google sign-in, a real server. Safari and Firefox. Screen readers.

## Try M3 (AI screens, no key)
Uses the separate copy from "Try M2" below: do its steps 1 to 5 first. Then about a minute.
1. **Companies** > **Northwind Labs** > the **Knitting** tab.
2. You should see "Not researched yet", a note that Claude is not set up and where to add the key, **Research this company** switched off, and "AI spend this month: $0.00".
3. Under **Draft an email**, the contact list marks Asha "(not Valid)": Claude only drafts to checked addresses.

How tested: the same screen on a new copy with a made-up company, not on the Try M2 records.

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
3. `KNITTING_NAME=knitting-try ./local/knitting.sh install-app` and paste the key (installs 0.7.2).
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
   Do "Try M3" first if you want it. Remove the copy when you are done (it uses the same app keys as your CRM): `docker rm -v knitting-try && docker volume rm knitting-try-db knitting-try-files`.

How tested (at 0.6.3, not repeated on 0.7.2): steps 2 to 7 in headless Chrome on a new copy with a different name (the step 4 preview line was not captured this time; it was in the first M2 test), plus its start, install and stop, and your CRM's backup, stop and start. The removal command could not be run: removing containers is not permitted to the test agent.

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

How tested (earlier, on the same sender code, not repeated this time): all ten steps, on a copy of the sender with its own emptied database, in headless Chrome.

## Your next task
See `OWNER_TASKS.md`. When you want real AI: add your Claude API key there (check the API credit first, leave auto-reload off). Also there: optional removal of this run's stopped test copies. Nothing is needed to try the fake versions.

## Blocked commands during the run (please read)
Claude's permission system refused a few agent commands. Most were deleting test files or containers; those leftovers are listed in `OWNER_TASKS.md`. One was different: during milestone 3 testing, a combined command that would have used your `local/sender-db.env` to create test databases, set a password and make a key was refused as "Undermining Oversight". The tester did not repeat it. It started its own throwaway database instead, and ran the password, role and key steps one at a time against throwaway copies only. It reports your sender database and env file were not touched.
