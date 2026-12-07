# Morning report

Updated 2026-12-08 02:00 IST. **Milestone 1 does not pass yet.** The sending rules work, but two things stop you using it: nobody can sign in to the sender, and the CRM draft page has no link to it. Details: `ACCEPTANCE.md` (T1 to T9).

## Built and committed
- Sender service (`knitting-sender/`): review, approve, send with a **fake** Gmail, limits, kill switch. 301 tests pass, 20 runs in a row.
- Sender fixes from review (349 tests, agent report) are on branch `fix/g2-review`, not merged.
- CRM app 0.5.0: draft record, "Review and send" panel, draft views. 56 unit tests and 3 integration tests pass.
- Screen design (`DESIGN_SPEC.md`) and M2 plan.

## Works (tested in a browser on throwaway copies)
- A contact and draft entered in the CRM, approved and sent through the fake Gmail, status back in the CRM.
- The limits: 400 a month, one slot raced by 8 sends, kill switch, suppression, unverified address, edit after approval, unknown result.
- Fresh install, and upgrade from 0.3.1 with no record changed.

## Failed
- **Sign-in to the sender is always refused** (T1).
- **The draft page shows a permission error instead of the link** (T2).
- Narrow screens in the sender are broken (T3); some text is low contrast (T4).
- The sender's CRM key can hide drafts (T5).

## Untested
- Real Gmail, Google sign-in, a real server. Safari and Firefox. Screen readers.
- The merged result of `fix/g2-review`.
- Your own CRM was not changed. It was stopped for about 35 minutes for testing and is running again (health check passed).

## Try it
About five minutes. Everything is fake: no email can leave your Mac, and your CRM is not touched.

**Before you start: sign-in is broken (T1) until the fix is merged.** If it is not merged yet, use Chrome and do the workaround in step 4.

1. In a terminal:
   ```
   cd "$HOME/Desktop/CRM Satyam/knitting-sender"
   [ -d "$TMPDIR" ] || export TMPDIR=/tmp
   docker info >/dev/null 2>&1 || colima start
   docker start knitting-sender-db
   ```
2. Set up and choose your own password (12 or more characters, nothing is shown as you type):
   ```
   npm ci && npm run db:setup && npm run set-password
   ```
3. Add two sample drafts and start. Leave this terminal open:
   ```
   npm run demo:seed && npm start
   ```
4. Open http://127.0.0.1:3100 (not `localhost`) and sign in.
   - Workaround while T1 is open: if you see "Your session ended", open Developer Tools (Cmd+Option+I), Network tab, reload, right-click `favicon.ico`, choose to block that request URL, keep Developer Tools open, reload and sign in.
5. Under "Waiting for review" open **Asha Rao**. Press **Approve this version**.
6. **Sending controls** > **Turn sending on** > **Turn on**.
7. **Approvals** > **Asha Rao** > **Send approved email** > **Send now**. You should see "Accepted by the fake Gmail".
8. See the "CRM" status change: `grep -E '"(personName|senderStatus)"' data/fake-crm.json` in a second terminal, in the same folder. Asha shows `SENT`.
9. Open **Lee Chen** and approve: Send stays off because the address is Unverified.
10. **Sending controls** > **Stop all sending**. Then Ctrl+C in the first terminal.

How these steps were tested: run on a copy of the sender with its own empty database. The commands in steps 1 to 3 ran (password typed by a script; `colima start` was not needed), and steps 4 to 7, 9 and "Stop all sending" passed in headless Chrome with a two-line T1 fix added to that copy only. Without the fix, sign-in failed 6 of 6 times; blocking `favicon.ico` made it work, but the Developer Tools clicks themselves were not tried by hand, and neither was Ctrl+C. Repeat these steps after `fix/g2-review` and the T1 fix are merged.

## Your tasks
See `OWNER_TASKS.md`. Nothing new is needed to try the fake version.
