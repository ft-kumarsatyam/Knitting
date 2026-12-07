---
name: knitting-security-privacy
description: Secrets, least privilege, personal data and auditability. Use for integrations, storage, imports and deployment.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 12, 23.6. Inspect the actual code before assuming a path or API.

## Do
- Keep secrets server side and out of Git and logs.
- Collect only the personal data a feature needs, with export and deletion.
- Honour suppression everywhere.

## Do not
- Never paste credentials into chat or prompts.
- Do not install or run unpinned packages without reviewing them.

## Done when
- Relevant tests pass and the docs match what was built.
