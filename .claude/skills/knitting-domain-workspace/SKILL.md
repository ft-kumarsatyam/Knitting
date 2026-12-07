---
name: knitting-domain-workspace
description: satyam-dev.in, Google Workspace mailbox and email DNS records. Use for domain or mail setup.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 22. Inspect the actual code before assuming a path or API.

## Do
- Start from docs/DOMAIN_AND_WORKSPACE_READINESS.md and re-check live DNS.
- Show an exact record diff and rollback before any change.

## Do not
- Do not touch apex or www records.
- No purchase, seat or DNS change without approval.

## Done when
- Relevant tests pass and the docs match what was built.
