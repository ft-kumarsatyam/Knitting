---
name: knitting-gmail-safety
description: OAuth, token storage, Gmail sending and unknown-result handling. Use for any Gmail work.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 6.8, 9.3, 22.4. Inspect the actual code before assuming a path or API.

## Do
- Only the sender service holds the Gmail token, with the gmail.send scope.
- Treat a timeout as unknown. gmail.send cannot read the Sent folder, so the owner reconciles by hand.
- Test with a mocked Gmail.

## Do not
- Never connect Gmail inside the CRM.
- Never send real mail in tests or retry an unknown send blindly.

## Done when
- Relevant tests pass and the docs match what was built.
