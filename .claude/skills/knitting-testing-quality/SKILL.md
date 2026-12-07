---
name: knitting-testing-quality
description: Unit, integration and concurrency testing. Use for all implementation and review.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 14. Inspect the actual code before assuming a path or API.

## Do
- In knitting-app run typecheck, test and test:integration.
- Integration tests need a local server on port 2020.
- Report what was not run.

## Do not
- Do not point tests at production.
- Do not call work complete with failing tests.

## Done when
- Relevant tests pass and the docs match what was built.
