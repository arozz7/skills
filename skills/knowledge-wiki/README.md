# knowledge-wiki

A portable, harness-independent skill that has a coding agent build and maintain a **persistent, interconnected, security-first knowledge wiki** for a software project: architecture, decisions and their reasons, conventions, constraints, dependencies and lessons learned. The next session, in any harness, starts from what is already known instead of rediscovering it.

- **Markdown and git only.** No database, embeddings, external service or MCP server.
- **Compounding.** Knowledge is captured as work happens, reconciled with what is already there, linked, indexed and logged (after [Karpathy's LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)).
- **Disciplined.** Every page cites its sources and states its confidence (`verified`, `inferred`, `unverified`) and lifecycle status. History is superseded, never erased.
- **Safe to commit by design.** Deny-by-default classification, a whole-wiki secret and PII scan, and semantic review. See [SECURITY.md](SECURITY.md).

Version 1.0.0.

## Contents

| Path | Purpose |
|---|---|
| `SKILL.md` | The skill: rules and the seven operations (initialize, capture, ingest, query, update, audit, report) |
| `SECURITY.md` | Classification, never-store list, safe replacements, detection and its limits |
| `references/page-standards.md` | Frontmatter, confidence, lifecycle, provenance, knowledge types |
| `references/wiki-layout.md` | Wiki location, folder tree, how existing ADRs are handled |
| `templates/` | Knowledge page, decision record, project overview, index, log, wiki README |
| `scripts/wiki_security.py` | Secret and PII scan of the whole wiki (plus Gitleaks if installed) |
| `scripts/wiki_audit.py` | Structural audit: links, orphans, index coverage, frontmatter, missing sources, staleness |
| `tests/` | Unit tests for both scripts |

## Install

**Claude Code (this plugin):** included in `tz-skills`; run `claude --plugin-dir <path-to-tz-skills>`. It triggers from context, or call `/tz-skills:knowledge-wiki`.

**Claude Code (one project only):** copy this folder to `<project>/.claude/skills/knowledge-wiki/`.

**Other harnesses (Roo Code, GitHub Copilot, Windsurf, Cursor, Codex and others):** copy this folder into the project, for example `.agents/skills/knowledge-wiki/`, and add the snippet below to the harness's instruction file (`AGENTS.md`, `.github/copilot-instructions.md`, `.windsurfrules`, `.roo/rules/`, etc.) so the agent knows to read `SKILL.md`.

## Instruction-file snippet (optional)

Add this to `AGENTS.md`, `CLAUDE.md` or your harness's equivalent. Adjust the skill path.

```markdown
## Project Knowledge

This project keeps a persistent knowledge wiki in `wiki/`, maintained with the
knowledge-wiki skill (`.agents/skills/knowledge-wiki/SKILL.md`).

1. Consult `wiki/index.md` when you need project context; verify
   implementation details against the code.
2. Follow the knowledge-wiki skill when capturing or updating knowledge.
3. Never store secrets, credentials, `.env` values, personal data or
   confidential information in the wiki.
4. Update the relevant pages after significant architectural or
   implementation changes, and log them in `wiki/log.md`.
5. Keep every wiki change safe to commit; never commit or push it
   automatically.
```

## Use

Just ask:

- "Initialize a knowledge wiki for this project."
- "Remember that we chose SQLite over Redis because of single-binary deployment."
- "What do we know about how auth works?"
- "Ingest `docs/architecture.md` into the wiki."
- "We just replaced the event bus; update the wiki."
- "Audit the wiki." / "Give me a report on known technical debt."

## Scripts

Python 3, standard library only (tested on 3.12). Each prints JSON. Exit codes: `0` clean, `1` findings, `2` wiki folder not found.

```powershell
python <skill-dir>/scripts/wiki_security.py wiki            # add --no-gitleaks to skip Gitleaks
python <skill-dir>/scripts/wiki_audit.py wiki --stale-days 180
```

The audit resolves `sources:` paths against the nearest git root above the wiki (or the wiki's parent if there is none); pass `--project-root` to override. The report shows the root it used.

They are written in Python rather than PowerShell so the same scripts run on every OS and harness. Optionally run `wiki_security.py` from a pre-commit hook. It never prints a full secret, only a redacted excerpt and the line.

Run the tests:

```powershell
python -m unittest discover -s <skill-dir>/tests
```

## Limits

- No scanner proves a file safe. Keep human review of wiki diffs and repository-level secret scanning (pre-commit hooks, push protection).
- Contradictions, outdated claims and duplicate knowledge need judgement; the agent checks them during an audit, the script does not.
- The Markdown index suits a few hundred pages. Larger wikis can split the index per category; search or MCP integration can come later without changing the layout.
