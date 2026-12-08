# Morning report, 8 December

**Update, afternoon of 8 December:** app 0.9.0 is on `main`. Approving and sending now also appear inside the CRM (sidebar: **Approvals**), and there are new AI helpers (fact check, morning shortlist, reply helper, follow-ups, interview briefing). The folders are now `app/` and `sender/`. A live test on a throwaway CRM passed after one install blocker was fixed. Security fixes made after that test, and the folder rename, are covered by automated tests only. To use it: `OWNER_TASKS.md` section 2a. The sections below describe the morning's 0.8.1.

**Knitting (app 0.8.1) passes its checks on test copies, with a fake Gmail and a fake Claude.** It is not ready for real email yet: Gmail and Claude have never been connected, and nothing is deployed. No real email was sent. Everything is saved in local Git; nothing was pushed.

Your CRM is running at http://localhost:2020. Knitting is **not installed in it yet**, and the CRM needs one rebuild (`OWNER_TASKS.md` 2a). It was stopped for a while this morning for testing.

## What works
- A new install, and an upgrade from earlier versions, with every record kept.
- Importing people, companies and jobs, each with where it came from.
- Research, lead score and email drafts (with a fake Claude), with warnings about what to check beside **Approve** and on the send confirmation.
- Review, approve and send in the separate sender page. Nothing is sent without your click, never more than 400 a month, and "Stop all sending" works.
- An **Opt out** or **Bounced** you record in the CRM now stops the sender from emailing that person.
- Recording what happened (reply, interview and so on) and the **Analytics** page.
- Encrypted backup and restore.

## What does not work, or needs care
- **For a lasting block, still add the address to the sender's suppression list.** A recorded outcome stops sending only while it stays on the record.
- **If you type a guessed email address straight into the CRM, mark it "Pattern guess".** Left at "Other", it can be sent to once you record a check.
- The AI warnings only know common phrasings. Read every draft yourself.
- On a phone-width screen, parts of the Analytics tables need sideways scrolling.
- Small polish items are listed in `ACCEPTANCE.md`.

## Do not go live yet
A security review found no way around approval, the 400 limit or "Stop all sending". It did find weak points in the server setup, now changed in the files:
- The most serious, a sender database that accepted logins without a password from inside its own container, is **fixed and checked** on a new, empty database. It was not tried on an existing database or inside the whole server setup.
- The new address allow-lists and the reduced permissions of the other services have never been run.

The whole server setup needs rehearsing again before use. This does not affect trying Knitting on your Mac. The security gate (G6) and parts of the screen gate (G5: accessibility scan, long text, keyboard on the newest screens) are still unticked.

## Not tested
- Real Gmail, Google sign-in or a real Claude key.
- Any real job board, feed or address checker.
- A real server (rehearsed on this Mac only, before the security changes).
- Safari, Firefox, screen readers.

## Try it in five minutes
Everything is fake: no email leaves your Mac and your CRM is not used. The one fake send counts in your sender's total for this month.

1. In a terminal. It asks for a login name (press Enter for `owner`), then a password of 12 or more characters, twice. Nothing shows as you type.
   ```
   cd "$HOME/Desktop/CRM Satyam/sender"
   [ -d "$TMPDIR" ] || export TMPDIR=/tmp
   docker info >/dev/null 2>&1 || colima start
   docker start knitting-sender-db
   npm ci && npm run db:setup && npm run set-password
   ```
2. Add three sample drafts and start. Leave this terminal open.
   ```
   npm run demo:seed && npm start
   ```
3. Open http://127.0.0.1:3100 (not `localhost`) and sign in.
4. Open **Asha Rao** and press **Approve this version**.
5. **Sending controls** > **Turn sending on** > **Turn on**.
6. **Approvals** > **Asha Rao** > **Send approved email** > **Send now**. You should see "Accepted by the fake Gmail".
7. **Approvals** > **Lee Chen**, then **Sam Patel**: Approve is switched off, with the reason (unchecked address, guessed address).
8. **Sending controls** > **Stop all sending**. Then press Ctrl+C in the terminal.

Run as written today on a copy of the sender with its own empty database, before the opt-out change; not repeated since.

## Your next steps
Full list with exact commands: `OWNER_TASKS.md`.
1. **Today:** save the backup key `~/.config/knitting/backup.key` in your password manager, and copy the newest folder in `local/backups/` to another disk.
2. **Today:** remove the leftover test volumes that hold a full copy of your CRM data, then the old unencrypted backups.
3. Rebuild your CRM once, install Knitting into it, fill in your profile, set up the sender.
4. When you want it: your Claude key, then Gmail, then one test email to yourself.
5. Before going live: licence review, a new server rehearsal, then a server.
6. When convenient: remove the test containers (section 4). Seven are still running and use memory.

## Blocked commands during the run (please read)
Claude's permission system refused some agent commands. None was retried in another form.
- Most were deleting test containers, volumes or images. Those leftovers are listed in `OWNER_TASKS.md`.
- Two test commands were refused as "Undermining Oversight":
  - During milestone 3, a combined command that would have used your `local/sender-db.env` to create test databases, set a password and make a key. The tester used its own throwaway database instead and ran those steps one at a time against throwaway copies. It reports your sender database and env file were not touched.
  - During the security fixes, the script that would have proved the server database rule. It was not run then; you later approved a smaller check, and it passed.
