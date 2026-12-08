# Wiki Layout

## Location
1. If the project already has a knowledge wiki (a folder with an `index.md` and `log.md` that follow this skill, often `wiki/` or `docs/wiki/`), use it.
2. Otherwise create `wiki/` at the project root.
3. If the project's instruction file (`AGENTS.md`, `CLAUDE.md`, etc.) names a wiki location, that wins.

The skill itself is installed separately (for example `.agents/skills/knowledge-wiki/`, `.claude/skills/knowledge-wiki/`, or a plugin). The skill defines *how*; the wiki holds *what*.

## Default tree

Create the four core files at initialization. Create each folder only when its first page is written, so the wiki never holds empty placeholders.

```text
wiki/
├── README.md              # what this folder is and the rules (from templates/wiki-readme.md)
├── index.md               # catalogue of every page (from templates/index.md)
├── log.md                 # append-only activity log (from templates/log.md)
├── project-overview.md    # what the project is (from templates/project-overview.md)
├── architecture/          # overview.md, system design, data, security model, integrations
├── components/            # one page per major module or service
├── decisions/             # ADRs, only if the project has no ADR folder of its own
├── conventions/           # coding standards, testing, documentation
├── operations/            # dev setup, build, deploy, troubleshooting
├── patterns/              # design and implementation patterns
├── research/              # technology evaluations
└── tech-debt/             # known debt, with impact and suggested fix
```

File names are lowercase kebab-case (`event-system.md`). ADRs are `ADR-NNN-short-title.md`, numbered in sequence.

## Decisions and existing ADRs
- If the project already keeps ADRs (for example `docs/adr/`, the folder the `architect-decision-engine` skill writes to), **those stay the record of decisions.** The wiki links to them from `index.md` and from the pages they affect, and lists them as `sources:`. Do not copy them into `wiki/decisions/`.
- New decisions go where the project's ADRs already go. Only when there is no ADR folder are they written to `wiki/decisions/` from `templates/decision-record.md`.

## Scale
The Markdown index is enough for a few hundred pages. Past that, split `index.md` into per-category indexes linked from the root index. Search tools or an MCP server can be added later without changing the layout.
