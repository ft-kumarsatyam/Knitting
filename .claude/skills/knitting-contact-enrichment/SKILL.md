---
name: knitting-contact-enrichment
description: Professional contact research, provenance and email verification states. Use for contacts or verification.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 6.4, 6.5, 9.4. Inspect the actual code before assuming a path or API.

## Do
- Record source and verification metadata on contactMethod.
- Downgrade conflicting results to unknown or risky.
- Keep providers optional behind adapters.

## Do not
- Never mark a guessed address as valid.
- Do not buy a provider plan without approval.

## Done when
- Relevant tests pass and the docs match what was built.
