---
name: knitting-product-architecture
description: Product boundaries, phases and architecture for Knitting. Use when planning a feature or changing architecture.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 1, 4, 15, 16. Inspect the actual code before assuming a path or API.

## Do
- Check docs/KNITTING_REPOSITORY_AUDIT.md and docs/PHASE_1_HANDOFF.md for the current design.
- Put product data and UI in knitting-app/; put anything that can send mail, approve or count quota in the separate sender service.
- Record a design change in the audit before building it.

## Do not
- Do not add a second CRM or copy company and person records.
- Do not change core files under knitting/ without recording why.

## Done when
- Relevant tests pass and the docs match what was built.
