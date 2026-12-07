---
name: knitting-ui-design
description: Screen patterns, accessibility and UI checks for Knitting. Use when building or changing any user-facing screen.
---

Requirements: `docs/KNITTING_Implementation_Master_Plan.md`, sections 11, 19. Inspect the actual code before assuming a path or API.

## Do
- Read knitting/DESIGN.md and reuse existing components.
- Give every screen loading, empty, error and populated states.
- Check keyboard use and narrow layouts, and say if you could not view the screen.

## Do not
- Do not show status by colour alone.
- Do not ship dead buttons or placeholder charts.

## Done when
- Relevant tests pass and the docs match what was built.
