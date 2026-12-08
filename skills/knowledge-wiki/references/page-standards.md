# Page Standards

Every knowledge page (anything other than the root `README.md`, `index.md` and `log.md`) starts with this frontmatter. `wiki_audit.py` checks it.

```yaml
---
title: Event System
category: architecture
status: active
created: 2026-12-07
updated: 2026-12-07
confidence: verified
sources:
  - src/core/event-bus.ts
  - user: rationale explained during the refactor (2026-12-07)
tags: [events, messaging]
---
```

A superseded page adds `superseded_by: ../architecture/new-page.md` (a relative link to its successor).

| Field | Required | Values |
|---|---|---|
| `title` | yes | Human-readable title, unique in the wiki |
| `category` | yes | One of the knowledge types below |
| `status` | yes | `proposed`, `active`, `deprecated`, `superseded`, `archived` |
| `created` | yes | `YYYY-MM-DD` |
| `updated` | yes | `YYYY-MM-DD`; bump it on every content change |
| `confidence` | yes | `verified`, `inferred`, `unverified` |
| `sources` | for factual claims | See provenance below |
| `tags` | no | Short lowercase words |
| `superseded_by` | when superseded | Relative link to the page that replaces this one |

## Confidence

| Value | Meaning | Allowed when |
|---|---|---|
| `verified` | Checked against the code or an authoritative document | You read the cited source in this session and it supports the claim |
| `inferred` | Reasoned from evidence but not directly confirmed | For example deduced from naming, call sites or behaviour |
| `unverified` | Reported but not checked | For example a user's recollection, or an old doc not yet compared with the code |

A page's confidence is that of its weakest important claim. Mark individual claims inline when they differ: *"(inferred)"*. Never promote a claim to `verified` without checking.

The page body ends with a **Verification** section: when it was last verified and how (source inspection, a test run, a user's confirmation).

## Lifecycle

| Status | Meaning |
|---|---|
| `proposed` | Under consideration, not yet in effect |
| `active` | Current and in effect |
| `deprecated` | Still present in the code but being phased out; say what replaces it |
| `superseded` | Replaced; keep it for history, and set `superseded_by` |
| `archived` | No longer relevant, kept for reference only |

Pages are not deleted to retire knowledge. Change the status, keep the history, and update the index (move the page to an "Archive" or "Superseded" section).

## Provenance

Each `sources:` entry is one of:

- a **repository path** relative to the project root: `src/auth/jwt.ts`, `docs/adr/0003-sqlite.md`. A `#section` or `:12-40` suffix is allowed. The audit checks that the file still exists.
- `url: https://…`: an approved public external reference.
- `user: <what was explained> (YYYY-MM-DD)`: an explanation from a human in a session. Describe the topic; do not name private individuals.
- `external: <description>`: anything else that is not a file, such as a published standard.

## Knowledge types (`category`)

| Category | Holds | Folder |
|---|---|---|
| `overview` | What the project is and does | root |
| `architecture` | How the system is structured; cross-cutting design | `architecture/` |
| `component` | How a specific module or service works (implementation) | `components/` |
| `decision` | Why something was chosen (ADR) | `decisions/` (or the project's ADR folder) |
| `constraint` | Technical limitations and hard requirements | `architecture/` or the component's page |
| `convention` | How code is written, tested and documented here | `conventions/` |
| `dependency` | Relationships between components; external services and libraries | `architecture/` or `components/` |
| `operations` | Setup, build, deploy, run | `operations/` |
| `troubleshooting` | Problems met before and how they were solved | `operations/` |
| `pattern` | Recurring design and implementation patterns | `patterns/` |
| `research` | Evaluations of libraries and approaches | `research/` |
| `tech-debt` | Known areas needing improvement, with impact | `tech-debt/` |

## Writing style
- Lead with the answer; keep pages focused on one topic (split above roughly 300 lines).
- Use relative links between pages and backticked repo paths for code.
- Prefer describing behaviour and reasons over pasting code; short illustrative excerpts are fine if they contain nothing sensitive.
- Date every time-sensitive statement.
