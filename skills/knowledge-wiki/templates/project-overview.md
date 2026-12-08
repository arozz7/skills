---
title: Project Overview
category: overview
status: active
created: {{YYYY-MM-DD}}
updated: {{YYYY-MM-DD}}
confidence: {{verified | inferred}}
sources:
  - README.md
  - {{package manifest, e.g. package.json / pyproject.toml / Cargo.toml}}
tags: [overview]
---

# Project Overview

## What It Is

{{One paragraph: what the project does and for whom.}}

## Technology Stack

| Area | Technology | Notes |
|---|---|---|
| Language | {{…}} | {{version if pinned}} |
| Framework | {{…}} | |
| Data | {{…}} | {{storage only, never connection details}} |
| Testing | {{…}} | |
| Build / Package | {{…}} | |

## Structure

| Path | Purpose |
|---|---|
| `{{src/}}` | {{…}} |
| `{{tests/}}` | {{…}} |

## Entry Points

- `{{path}}`: {{what starts here}}

## Major Components

- [{{Component}}](components/{{component}}.md): {{one line}}

## Key Decisions

- {{Link to ADRs, in the project's ADR folder or `decisions/`}}

## Where to Start

{{What a new developer or agent should read first, and the commands to build and test (names of scripts, not secrets).}}

## Verification

Last verified: {{YYYY-MM-DD}}

Method: {{inspection of README, manifests and source layout}}
