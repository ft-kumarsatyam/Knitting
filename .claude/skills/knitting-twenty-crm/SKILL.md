---
name: knitting-twenty-crm
description: Extend the CRM through the app platform - objects, relations, views, navigation, roles. Use for any CRM or app work.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 4, 5, 8. Inspect the actual code before assuming a path or API.

## Do
- Read the example apps in knitting/packages/twenty-apps and the SDK types before using an API.
- Keep identifiers in src/constants/universal-identifiers.ts stable.
- Check reserved object and field names (job, type and others).
- Type-check, then apply to a local test server and run integration tests.

## Do not
- Never change an existing universal identifier: the data behind it is dropped.
- Do not give the app role email permission flags.

## Done when
- Relevant tests pass and the docs match what was built.
