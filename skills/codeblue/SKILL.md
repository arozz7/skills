---
name: codeblue
description: Map any codebase (one repo or many) into an interactive blueprint. Assesses the stack first, then explores architecture, module, workflow, sequence, data-flow, ERD, state-machine, Control-M schedule, test-coverage, change-impact and trace diagrams with search, drill-down and guided stories. Tracks recent AI-assisted work from git, runs security health checks, reads Oracle/PL-SQL, Control-M and coverage reports, exports SVG, PNG, slide decks and video. Use to understand, document, visualize, onboard onto, review or present a codebase; for "how does X work / what calls Y / what changed / what did the AI build"; or to relate several repositories.
---

# CodeBlue — codebase blueprints

CodeBlue = a zero-dependency Node CLI (`scripts/codeblue.mjs`, Node 18+) that **scans** code into a graph (`blueprint.json`) plus a self-contained **interactive viewer** (`index.html`). You add the understanding layer by writing `overlay.json` (summaries, authored diagrams, stories), then rebuild.

`CB` below means `node <skill-dir>/scripts/codeblue.mjs`. Output lives in `<target>/.codeblue/` (pass `--out` for elsewhere). On Windows PowerShell 5.1 avoid inline JSON in arguments: use `--type`/`--scope` or `--view-file`.

## Workflow

1. **Scan.** `CB scan <repo>` (or a folder of repos, or several paths). It ends by printing the **stack assessment** per repo (languages, frameworks, databases, schedulers, tests) and the **flags that fit it**. Read that before anything else, then re-run with the flags that apply:
   - `--controlm <dir>` Control-M exports (XML, Jobs-as-Code JSON, CSV, INI SQL) · `--coverage <report|dir>` JaCoCo / lcov / Cobertura / istanbul (auto-found otherwise)
   - `--exclude "gen/**,*.pb.go"` (globs, commas, repeatable; applies to the scan and to engram) · `--since 30d` git window · `--no-history`
   - `--deepen` fetches full history of a **shallow clone** (never shortens a complete repo; the scan continues) · `--lite` / `--full`: repos over 3000 files go lite automatically (no method nodes), `--full` keeps them
   - `--engram` adds tree-sitter AST call edges when the optional `@sentropic/engram` package (formerly graphify) is installed; skipped cleanly otherwise. What CodeBlue does and does not use from it: `references/engram.md` · `--open` opens the viewer
   Details of what is detected and why each flag is recommended: `references/stack-assessment.md`.
2. **Read the digest**, not the JSON: `CB digest --out <dir>` (stack, components, entry points, data model, scheduling, recent sessions with 🤖 = AI-assisted, security summary). Add `--security` for the finding list.
3. **Answer questions with queries** before reading source: `CB query --out <dir> OrderService` (fuzzy, or an exact id) · `--callers` / `--callees` with `--depth 3` · `--to <id>` for the shortest path. Then open only the files the graph points at.
4. **Enrich** — write `<dir>/.codeblue/overlay.json` (`references/overlay.md`): `summaries`, authored `diagrams` for flows static analysis cannot see (async, DI, config-driven), `stories`. Story ids starting with `auto-` are reserved. Then `CB validate --out <dir>` and `CB build --out <dir>`.
5. **Deliver** what was asked:
   - interactive: `<dir>/.codeblue/index.html` (tell the user the viewer basics below)
   - static diagram: `CB render --out <dir> --type sequence --scope "route:api:POST /orders" [--to <id>] --theme light --file x.svg` (or `--view-file spec.json`; `--view '{...}'` works in bash only)
   - slide deck: `CB present --out <dir> --story auto-tour` writes a self-contained HTML deck (arrow keys, print to PDF); `CB stories` lists ids
   - one-page explainer: `CB explain --out <dir> --node <id>` (styles: `references/explain.md`)
   - video: viewer **Export ▸ Video of a story** records WebM (MP4 where the browser can)
   - share: `CB publish --out <dir> --zip` (sanitised: no local paths; `--strip security,authors,env`; `--host` adds static-hosting files)

Re-scan after code changes: `CB refresh --out <dir> [--pull] [--publish]` repeats the saved settings and writes a drift report. `scan` keeps `overlay.json`. Never paste raw secrets from findings; snippets are masked.

## Diagram types and scopes

| type | shows | scope |
|------|-------|-------|
| `architecture` | repos (multi-repo) or components in layer bands with component-to-component connectors, stores, topics, externals | none / `repo:*` |
| `module` | files in a component, imports/calls, dimmed neighbours | `comp:*`, `repo:*` |
| `class` | symbols grouped by file with extends/uses | comp / file |
| `erd` | tables with columns, PK/FK, grants, views, grouped by schema | none / repo / table |
| `tree` | directory map of files | repo / comp |
| `workflow` | entry points → handlers → data, downstream from a node | none / route / symbol / file |
| `sequence` | static call trace, arrows labelled by edge kind; with `--to` the shortest path | route / function |
| `dataflow` | APIs → components → stores / topics / externals | none |
| `state` | lifecycle from `*State` / `*Status` types (inferred) | none |
| `timeline` | git sessions by month, AI-assisted highlighted | none / repo |
| `changes` | recent session files + impacted dependents (blast radius) | none / `session:*` |
| `waterfall` | call-tree bars from an entry | route / symbol |
| `tests` | every file green (tested) / amber (indirect) / red (untested); measured % when a report matched | none / repo / comp |
| `trace` | upstream ← node → downstream impact | any node |
| `schedule` | Control-M scheduler → folders → jobs, conditions, linked scripts and tables | none / folder / job |

Authored diagrams: `{ "type": "<type>", "custom": "<overlay diagram id>" }`.
Node ids: `repo:<r>`, `comp:<r>/<dir>`, `file:<r>/<path>`, `sym:<r>/<path>#<Class.method>`, `route:<r>:<METHOD> <path>`, `table:<r>:<NAME>`, `topic:<name>`, `pkg:<eco>:<name>`, `ext:<host>`, `ds:<vendor>:<host>/<db>`, `job:cm:<folder>/<job>`, `session:<r>:<id>`.

## Viewer basics (tell users)

Structure is always computed: **communities** (Overlay ▸ Communities), **core abstractions** (the most connected files, flagged in the inspector) and **surprising connections** (rare links between clusters). They appear in the digest and the `auto-structure` story.

Left list (filterable) and **search `/` or Ctrl+K** (files, routes, tables, symbols, views, stories) · click a card for the inspector (facts, tests, measured coverage, security, relations to walk, history; repo cards show the **stack** and recommended flags) · double-click drills into the natural next diagram · **scroll to zoom: zoom deep onto a card to enter it, zoom far out to go up** · `0` fit, `+`/`-` zoom · the legend chips hide/show relation kinds · **Filter** (layers, test files, relations, depth) · **Overlay** (recent work, AI-authored, security risk, hotspots, coverage) · **Walk** `W` and **Path** `P` · **Stories** ◀ ▶ / arrow keys, Auto, **Present** (fullscreen) · Export SVG / PNG / JSON / video / copy link · `T` theme · Backspace or Alt+← back · `?` shows all shortcuts. The URL hash stores view, scope, selection and overlay (deep links).

## Recent work, AI-built code, test coverage

`CB recent <repo> --since 14d` lists sessions (merge commits are not sessions; AI detected from `Co-authored-by:` / "Generated with" trailers). To review AI work: open `changes` for the session, `trace` the most-depended-on changed files, check their security findings, and write a story: intent → implementation → risks.

Test status per file: **direct** (naming convention, declared subjects, calls from tests; Rust `#[cfg(test)]` counts), **indirect** (reached through ≤3 hops), **untested**. Mocked types are excluded. **Measured** reports found in the repo or passed with `--coverage` override the estimate (shown as %). Present it as an estimate unless measured.

## Security health check

`CB security <paths> [--fail-on high] [--json] [--no-history]` exits 1 on findings at or above the level. 20 rules plus git-history scanning (secrets, PII, injection sinks, weak crypto, disabled TLS, JWT none, CORS `*`, debug mode). Output has a **grade A–F and a score /100**. It skips `.gitignore`d untracked files, downgrades tests / docs / templates, ignores placeholders, and masks every secret. Suppress a line with `codeblue-ignore`. Rules and false-positive handling: `references/security.md`. Spot-check findings before reporting them as vulnerabilities.

## Databases and Control-M (`references/database-and-scheduling.md`)

Oracle / SQL repos are read automatically, including Toad / SQL Developer extensions: tables with PK/FK and grants, views, PL/SQL packages, routines and triggers with reads / writes / call lineage. Services link to the routines and tables they use (`{call}`, `SimpleJdbcCall`, SQL strings, MyBatis XML, `@Table`); JDBC URLs become data-source nodes. `--controlm` builds scheduler → folder → job with condition dependencies and links jobs to scripts, jars and INI SQL. Use ERD, Trace "used by" on a table, Sequence through procedures, and Schedule.

## Explaining trace and walk

- **Trace** = impact around one card. Left columns *use* it (what may break if it changes); right columns are what it *depends on*; each column is one hop further.
- **Walk** = click connected cards to hop; the panel lists next hops and a breadcrumb. **Replay as story** or **Save as story** (`CB serve` writes `overlay.json`; otherwise it downloads JSON to paste).
- **Story builder**: Stories ▸ **+ New story…** opens a side panel. Select a card, press **+ Add step**, edit each step's text (supports **bold** and `code`), reorder with ↑/↓, optionally draw a **→ path** from a step to the selected card, then **Preview** or **Save** (`CB serve` writes `overlay.json`; otherwise a `story-*.json` is downloaded to paste into `overlay.json`). Authored stories can be reopened with Stories ▸ **Edit: …**. Saved stories play in the viewer, in `CB present` decks and in video export; ids never start with `auto-`. Right-click a card ▸ **Start story here** (or **Add to story** / **Set as path end** while building), or use the inspector's **+ Story** button.
- **Suggested views**: right-click a card, or use the inspector's **OPEN IN** row, to open it in the views that fit its kind (`viewsFor`). Workflow / Sequence / Waterfall appear only when the node has calls to follow, Types only when the component has symbols, ERD for tables, Schedule for jobs, State machine for machines and states. The left list highlights the selected node (or its component / machine, or the scope when nothing is selected) and scrolls to it.
- **Links**: faint at rest; selecting or hovering a card makes its links glow, shows arrowheads (only where a link meets a card) in the relation colour and gets a dashed flow in the direction of the link; a two-way pair is one line with an arrowhead at each end. **Filter ▸ Links ▸ Animate links** turns the motion off (saved in the browser; off by default when the OS asks for reduced motion).
- **State machines** (State view, left list ▸ STATE MACHINES): enums used as lifecycle states (Rust, TypeScript/JavaScript, Python, Java, Kotlin, C#) become a diagram of states (▶ initial, ■ terminal) with one labelled arrow per transition. Transitions are inferred from assignments and setter calls (guarded by the nearest `if`/`match`/`case`), `A => B` match arms and `A: [B, C]` tables, with the function name as the label. Best effort: dynamic or config-driven changes are invisible, and "terminal" comes from the state name only. Author machines in `overlay.json` (`stateMachines`, see `references/overlay.md`). Test files are skipped.
- **Stories**: `auto-tour`, `auto-recent`, `auto-security`, `auto-structure` always exist; `auto-since-last` appears after `refresh`.

## Validating an output

`CB uitest --out <dir> [--sample N] [--grep "stories"] [--headed] [--browser <path>]` drives the **installed Chrome or Edge** over the DevTools protocol (Node 22+, no npm install). It checks that every diagram type renders, drill targets work, search, inspector, deep links, stories and controls respond, and writes `ui-test-results/gaps.md` (empty views offered, files with no links, shallow clone). Exit 2 means it could not run, not that it passed. `references/ui-testing.md`.

## References (load only when needed)

`references/stack-assessment.md` · `engram.md` · `overlay.md` · `explain.md` · `multi-repo.md` · `security.md` · `sharing-and-refresh.md` · `blueprint-schema.md` · `ui-testing.md` · `database-and-scheduling.md`

## Limits (be candid with users)

Parsing is regex-based. JS/TS, Python, Java, Kotlin, C#, Rust and SQL / PL/SQL / Prisma are parsed deeply; Go, Ruby, PHP, Swift, Scala and C/C++ get files and imports only (the stack assessment says so per repo). `${placeholders}` in routes and URLs resolve from `application*.yml` / `.properties` / `.env`. Calls resolve through imports, same-package types, typed fields and interface dispatch (some edges are marked inferred); reflection, DI wiring and runtime config stay invisible, so author those flows in the overlay. Sequence and waterfall are static traces, not profiles. Table names are matched without schema.

## Planned (not implemented)

Deeper parsing for Go, Ruby, PHP, Swift and C/C++ (call edges); Control-M calendars, resources and job variables; non-Control-M schedulers beyond detection; pixel/visual regression and mobile layouts in the UI test.
