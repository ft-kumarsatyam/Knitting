---
name: knitting-discovery
description: Company and job source adapters, provenance, deduplication and imports. Use when building discovery.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 6.2, 6.3, 9.1, 10. Inspect the actual code before assuming a path or API.

## Do
- Store source link, retrieval time and evidence snippet for every record.
- Make runs idempotent and rate limited.
- Check each source's terms before using it.

## Do not
- No LinkedIn scraping or bypassing logins and limits.
- Never invent salary, remote status or vacancies.

## Done when
- Relevant tests pass and the docs match what was built.
