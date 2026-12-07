---
name: knitting-approval-quota
description: Human approval, content hashes, suppression, 400 per month quota and kill switch. Use for any outbound change.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 3, 6.9, 7. Inspect the actual code before assuming a path or API.

## Do
- Reserve quota in one database transaction in the sender service, month keyed in Asia/Kolkata.
- Bind approval to a content hash; any edit voids it.
- Test the one-slot-left race, suppression and kill switch.

## Do not
- Never raise the 400 cap.
- No automatic sending or follow-ups. A CRM stage change must never send.

## Done when
- Relevant tests pass and the docs match what was built.
