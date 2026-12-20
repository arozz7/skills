# Engram (formerly graphify) and CodeBlue

`@sentropic/engram` (CLI `engram`; `graphify` is a deprecated alias) turns a folder into a knowledge graph. CodeBlue uses it as an **optional** enrichment (`--engram`) and stays zero-dependency without it.

## What CodeBlue uses
| engram feature | how CodeBlue uses it |
|---|---|
| `engram extract` (tree-sitter AST, `--no-cluster`, `--exclude`) | imports, calls, inherits, method and reference edges merged into the blueprint, marked `source: engram` |
| edge confidence (`EXTRACTED` / `INFERRED` / `AMBIGUOUS`) | anything but `EXTRACTED` becomes `inferred: true`; the inspector tags it "inferred" and communities weight it half |
| the report's ideas: communities, god nodes, surprising connections | **re-implemented natively** (`lib/communities.mjs`: Louvain-style greedy modularity over the file graph, deterministic) so they work for every scan, with or without engram; engram's richer call edges simply make them better |

## What CodeBlue does not use, and why
| engram feature | status |
|---|---|
| semantic extraction, `describe`, `label` (LLM or assistant mode) | not called: they need an LLM backend or an assistant round trip. Write summaries in `overlay.json` instead, or run `engram` yourself and use its `graph.json` separately |
| `merge-graphs`, `path`, `serve` (MCP server), `wiki`, `export` (Obsidian, GraphML, Neo4j), `store`, `hook`, `watch`, `studio` | outside CodeBlue's job. `engram serve` is a good companion when an agent should query the graph over MCP |
| `update` / `cluster-only` | they write `.engram/` into the repo and need a labelling step; CodeBlue computes communities itself instead |

Engram writes to a work folder under `.codeblue/engram-work` (not into your repo). It exits non-zero when non-code files need semantic extraction; CodeBlue ignores that and uses the AST fragment.
