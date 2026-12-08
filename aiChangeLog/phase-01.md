# Phase 01: knowledge-wiki skill (v1.0.0)

Date: 2026-12-07

## Goal
Add a reusable, harness-independent `knowledge-wiki` skill. The agent builds and maintains a persistent, security-first Markdown knowledge base for a project, following Karpathy's LLM-wiki model with source attribution, confidence levels and lifecycle statuses.

## Added
- `skills/knowledge-wiki/SKILL.md`: rules and the seven operations (initialize, capture, ingest, query, update, audit, report). Kept short; detail loads on demand from the files below.
- `skills/knowledge-wiki/SECURITY.md`: six-level classification (deny by default), never-store list, safe replacements, detection and its limits, incident steps, untrusted-content rule.
- `skills/knowledge-wiki/references/page-standards.md`: frontmatter, confidence, lifecycle, provenance, knowledge types.
- `skills/knowledge-wiki/references/wiki-layout.md`: wiki location rule, default tree, how existing ADRs are handled (linked, not copied, so it does not compete with `architect-decision-engine`).
- `skills/knowledge-wiki/templates/`: `knowledge-page.md`, `decision-record.md`, `project-overview.md`, `index.md`, `log.md`, `wiki-readme.md`.
- `skills/knowledge-wiki/scripts/wiki_security.py`: whole-wiki secret and PII scan. It matches values, not words, and prints only redacted excerpts. Runs Gitleaks too if installed.
- `skills/knowledge-wiki/scripts/wiki_audit.py`: broken links, orphans, index coverage, frontmatter validity, missing sources, stale, unverified and superseded-without-successor pages, duplicate titles.
- `skills/knowledge-wiki/tests/`: 45 unittest cases, written before the scripts. They include must-not-flag cases (prose about JWT, `${VAR}` placeholders, masked values, example.com, `max_tokens`-style settings, public IPs and version numbers), a UTF-8 BOM case and a nested-wiki project-root case.
- `skills/knowledge-wiki/README.md`: install for Claude Code and other harnesses, plus an `AGENTS.md`/`CLAUDE.md` snippet.
- `.gitignore`: ignores `__pycache__/` and `*.pyc` for new files.

## Changed
- `README.md`: knowledge-wiki added to the skills table and the project tree.
- `CLAUDE.md`: knowledge-wiki added to the skills list.

## Decisions
- Scripts are Python (stdlib only), not PowerShell, so they run on every OS and harness; the repo already uses Python for skill scripts.
- Did not reuse `security-auditor/scripts/scan_secrets.py` patterns: they match the bare words `secret|token|password|auth` and would flag every page about authentication.
- Already-tracked `.pyc` files in other skills were left alone.

## Fixes after review
- `wiki_audit.py` now resolves sources against the nearest git root, not the wiki's parent. A `docs/wiki/` layout previously reported every source as missing. The report now includes `project_root`.
- `wiki_security.py` no longer flags settings like `max_tokens=4096` or `SESSION_TOKEN_TTL=3600`; `DB_PASSWORD=<digits>` is still flagged. A `private_ip` pattern was added to match the SECURITY.md never-store list.

## Verification
- `python -m unittest discover -s skills/knowledge-wiki/tests`: 45 tests, OK (Python 3.12.7).
- Not verified: the Gitleaks integration (Gitleaks is not installed here), other Python versions, and linting (no linter configured in this repo).
- Smoke test: a sample wiki built from the templates (including a BOM-encoded index) gave a clean security scan and a clean audit (exit 0).
- Found and fixed during the smoke test: frontmatter after a UTF-8 BOM was not detected (Windows PowerShell 5.1 writes a BOM); both scripts now read `utf-8-sig`.

## Release
- Plugin version bumped 1.0.0 -> 1.1.0 in `.claude-plugin/plugin.json`.
