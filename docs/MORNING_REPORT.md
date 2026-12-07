# Morning report

Updated 2026-12-08 03:20 IST. **Milestone 1 passes** with a fake Gmail on your Mac: a draft written in the CRM can be reviewed, approved and sent from the sender, and the status shows back in the CRM. No real email has ever been sent. Details: `ACCEPTANCE.md`.

## Built and committed
- Sender service (`knitting-sender/`): review, approve, send with a **fake** Gmail, limits, kill switch. 386 tests pass, 20 runs in a row.
- CRM app 0.5.1: draft record, "Review and send" panel, draft views. 60 unit tests and 3 integration tests pass.
- Screen design (`DESIGN_SPEC.md`) and M2 plan.

## Works (tested in a browser on throwaway copies)
- A contact and draft entered in the CRM, opened with "Review in the sender", approved, sent through the fake Gmail, status back in the CRM.
- The limits: 400 a month (one slot raced by 8 sends), kill switch, suppression, unverified address, edit after approval, unknown result, crash during a send.
- Fresh install, and upgrade from 0.3.1 with no record changed.

## Not right yet
- Ctrl+C hanging (T10) is fixed in code and tests, but not yet retried with a real `npm start`.
- Stopping the CRM does not shut its database down cleanly; it recovered each time (T9).
- Smaller: the sender's CRM key can change a draft's "created by" (T11); a few invisible characters are not marked (T12); "Risky" is green in the CRM (T13).

## Untested
- Real Gmail, Google sign-in, a real server. Safari and Firefox. Screen readers.
- Your own CRM was not changed and the new app version was not installed on it. It was stopped for about 50 minutes for testing and is running again (health check passed).

## Try it
About five minutes. Everything is fake: no email can leave your Mac, and your CRM is not touched.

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
10. **Sending controls** > **Stop all sending**. Then Ctrl+C in the first terminal. If the prompt does not come back within a few seconds, press `Ctrl+\` (Control and backslash).

How these steps were tested: run in one real terminal and headless Chrome, on a copy of the sender in a temporary folder with its own empty database (so the folder in step 1 and the database names differed). Password typed by a script; `colima start` was not needed. All steps passed with no workaround; in step 10 Ctrl+C did not return the prompt, `Ctrl+\` did, and `npm start` worked again.

## Your tasks
See `OWNER_TASKS.md`. Nothing new is needed to try the fake version.
