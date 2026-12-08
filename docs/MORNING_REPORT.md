# Morning report, 8 December

**Knitting (app 0.8.0) passed today's final check on test copies, with a fake Gmail and a fake Claude.** It is not ready for real email yet: Gmail and Claude have never been connected, and nothing is deployed. No real email was sent.

Your CRM is running at http://localhost:2020. Knitting is **not installed in it yet**. It was stopped from 07:21 to 07:46 for testing; its data was not touched.

## What works
- A new install, and an upgrade from the previous version, with every record kept.
- Importing people, companies and jobs, each with where it came from.
- Research, lead score and email drafts (with a fake Claude), with warnings about what to check.
- Review, approve and send in the separate sender page. Nothing is sent without your click, never more than 400 a month, and "Stop all sending" works.
- The AI warnings now sit beside **Approve** and on the send confirmation.
- Recording what happened (reply, interview, opt out and so on) and the new **Analytics** page.
- Encrypted backup and restore.

## What does not work, or needs care
- **If you type a guessed email address straight into the CRM, mark it "Pattern guess".** Left at "Other", it can be sent to once you record a check.
- **An opt-out or bounce you record in the CRM does not block the address.** The screen tells you to add it to the sender's suppression list; do that.
- The AI warnings only know common phrasings. Read every draft yourself.
- On a phone-width screen, parts of the Analytics tables need sideways scrolling.
- Small polish items are listed in `ACCEPTANCE.md`.

## Not tested
- Real Gmail, Google sign-in or a real Claude key.
- Any real job board, feed or address checker.
- A real server (rehearsed on this Mac only).
- Safari, Firefox, screen readers.

## Try it in five minutes
Everything is fake: no email leaves your Mac and your CRM is not used. The one fake send counts in your sender's total for this month.

1. In a terminal. It asks for a login name (press Enter for `owner`), then a password of 12 or more characters, twice. Nothing shows as you type.
   ```
   cd "$HOME/Desktop/CRM Satyam/knitting-sender"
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

Tested today as written, on a copy of the sender with its own empty database.

## Your next steps
Full list with exact commands: `OWNER_TASKS.md`.
1. **Today:** save the backup key `~/.config/knitting/backup.key` in your password manager, and copy the newest folder in `local/backups/` to another disk.
2. **Today:** remove the leftover test volumes that hold a full copy of your CRM data, then the old unencrypted backups.
3. Install Knitting into your CRM, fill in your profile, set up the sender.
4. When you want it: your Claude key, then Gmail, then one test email to yourself.
5. Before going live: licence review, then a server.

## Blocked commands during the run (please read)
Claude's permission system refused a few agent commands. Most were deleting test files or containers; those leftovers are listed in `OWNER_TASKS.md`. One was different: during milestone 3 testing, a combined command that would have used your `local/sender-db.env` to create test databases, set a password and make a key was refused as "Undermining Oversight". The tester did not repeat it. It started its own throwaway database instead, and ran the password, role and key steps one at a time against throwaway copies only. It reports your sender database and env file were not touched.

In today's final check no command was refused, and `local/sender-db.env` was not used.
