---
title: {{Title}}
category: {{architecture | component | constraint | convention | dependency | operations | troubleshooting | pattern | research | tech-debt}}
status: active
created: {{YYYY-MM-DD}}
updated: {{YYYY-MM-DD}}
confidence: {{verified | inferred | unverified}}
sources:
  - {{path/to/source-file.ext}}
tags: [{{tag}}, {{tag}}]
---

# {{Title}}

## Overview

{{Two or three sentences: what this is and why it matters to someone changing the code.}}

## Implementation

{{Where it lives and how it works. Reference files as `path/to/file.ext`. Describe behaviour; quote code only briefly.}}

## Responsibilities

- {{What it does}}

## Dependencies

- {{What it relies on, linked: [Page](../category/page.md)}}
- {{What relies on it}}

## Constraints

- {{Rules future changes must respect, and why}}

## Known Issues and Gotchas

- {{Pitfalls found the hard way; remove this section if there are none}}

## Related Knowledge

- [{{Related page}}]({{relative/path.md}})

## Sources

- `{{path/to/source-file.ext}}`

## Verification

Last verified: {{YYYY-MM-DD}}

Method: {{source code inspection | test run | confirmed by the user | not yet verified}}
