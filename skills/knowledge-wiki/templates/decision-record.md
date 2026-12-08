---
title: ADR-{{NNN}} {{Decision title}}
category: decision
status: {{proposed | active | superseded}}
created: {{YYYY-MM-DD}}
updated: {{YYYY-MM-DD}}
confidence: {{verified | inferred | unverified}}
sources:
  - {{path/or user: explanation (YYYY-MM-DD)}}
tags: [decision, {{tag}}]
---

# ADR-{{NNN}}: {{Decision title}}

> Use this template only when the project has no ADR folder of its own. If it does (for example `docs/adr/`), write the ADR there in its existing format and link to it from the wiki.

## Status

{{Proposed | Accepted (YYYY-MM-DD) | Superseded by [ADR-NNN](ADR-NNN-title.md) (YYYY-MM-DD)}}

## Context

{{The problem, the forces at play, and the constraints at the time. Write it so it still makes sense once the context has changed.}}

## Options Considered

| Option | Pros | Cons |
|---|---|---|
| {{Option A}} | {{…}} | {{…}} |
| {{Option B}} | {{…}} | {{…}} |

## Decision

{{What was chosen, stated plainly.}}

## Rationale

{{Why this option won. Note who or what the reasoning came from, without naming private individuals (for example "explained by the maintainer in review").}}

## Consequences

- **Positive:** {{…}}
- **Negative / trade-offs:** {{…}}
- **Rules this imposes on future work:** {{…}}

## Related Knowledge

- [{{Affected page}}]({{../category/page.md}})
