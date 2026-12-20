# Phase — CodeBlue skill (codebase blueprints)

Created the CodeBlue skill: a zero-dependency codebase-blueprint CLI and viewer.

## Created
- `skills/codeblue/SKILL.md` — skill contract: workflow, diagram-type table, viewer cheat-sheet, recent-work/AI review, test coverage, security, trace/walk/stories, uitest, DB/Control-M, sharing, references, limits.
- `skills/codeblue/scripts/codeblue.mjs` — zero-dependency Node CLI: `scan digest query validate build render present stories explain publish refresh serve recent security`.
- `skills/codeblue/scripts/lib/scanner.mjs` — regex static scanner (JS/TS, Python, Java/Kotlin/C#, SQL, Prisma, YAML/k8s), layer inference, import/call resolution.
- `skills/codeblue/scripts/lib/graph.mjs` — blueprint load/save, overlay merge, node-id conventions, BFS trace, redaction, grading.
- `skills/codeblue/scripts/lib/history.mjs` — git sessions, AI-trailer detection, shallow-clone warning, uncommitted files.
- `skills/codeblue/scripts/lib/security.mjs` — 20-rule secret/PII/injection scan, redacted snippets, test/doc severity drops, `codeblue-ignore`.
- `skills/codeblue/scripts/lib/render.mjs` — static SVG diagrams + sequence renderer.
- `skills/codeblue/scripts/lib/viewer.mjs` + `viewer.html` — self-contained interactive viewer (semantic zoom, drill-down, search, walk, trace, stories, PNG/SVG/JSON export, themes).
- `skills/codeblue/scripts/lib/reports.mjs` — digest, query, validate, explain, publish/zip.
- `skills/codeblue/references/` — overlay.md, explain.md, multi-repo.md, security.md, sharing-and-refresh.md, blueprint-schema.md, ui-testing.md, database-and-scheduling.md.
- `skills/codeblue/tests/codeblue.test.mjs` — 6 node:test suites (scan, overlay round-trip, query, security redaction, render, digest/stories). All passing.

## Field-tuning pass (tested against a private 186-file Rust + Python repo)
- Added Rust support: `use`/`mod` imports resolved to in-repo `.rs` files (`crate::`/`super::`), fn/struct/enum/trait symbols, axum `.route("…", get(…))` + `#[get("…")]` routes (40 routes found in the test repo), external crates as `pkg:cargo:*` (std/core/alloc excluded).
- Python imports now `pkg:py:*` instead of mislabelled `pkg:npm:*`.
- Placeholder hosts (`localhost`, `example.*`, `*.test`, bare IPs) filtered from `ext:` nodes — cut externals from 16 noisy to 6 real.
- Fixed git session parsing: `%x1f` escapes (raw 0x1F mangled by shell), `%x1e` record separator (multiline `%b` bodies polluted file lists and created empty sessions), `--since 60d` normalized to `60 days ago` (git approxidate unreliable here), AI detection matches trailer values (`Co-Authored-By: Claude …`). the test repo: 27 sessions / 15 AI-assisted.
- Security: only secret-shaped rules redact snippets; code-sink rules (weak-crypto etc.) show the match — `***` snippets were useless.
- Viewer: embedded blueprint JSON escapes `<`/`>` (a `</script>` in scanned code would break the page) and uses a function replacer so `$`-patterns in code are safe.

## Viewer v2 + Engram (graphify) integration (same session)
- **Viewer rewrite** — fixed the dropdown bug (most view types rendered nothing; `render()` reset the select). Now: real per-view layouts (tree/timeline/sequence-lifelines/waterfall-depth/trace-impact columns), hover neighbour highlighting, kind legend, drill-down, header shows **CodeBlue — <repos>** (also in `document.title` and SVG exports). Headless smoke test exercises all 14 views + scoped variants (`tests/viewer-smoke.mjs`).
- **Engram adapter** — `CB scan --engram` runs `engram extract` (tree-sitter AST) into `<out>/.codeblue/engram-work` and merges nodes/edges (`imports/contains/calls/method/inherits/references/uses`) marked `source: engram`. the test repo: +2,002 nodes / +4,286 AST edges (1,633 real call edges). Engram optional; CodeBlue stays zero-dep and skips gracefully.
- Fixed: repeatable `--exclude`, option-aware positional parsing, engram nested `.engram/.engram` fragment path, non-zero exit on non-code corpus files still yields the AST fragment, null-id engram nodes skipped.
- Side effect to clean up (user approval needed): the test repo's `.engram/` folder was created by an early test run before workDir was redirected.

## Rich cards + facts/test coverage (same session)
- **`scripts/lib/enrich.mjs`** — build-time per-node facts: lines, complexity (branch heuristic), fan-in/out, symbol count, commits + last-touched, AI-assisted %, hotspot, and test-coverage status via naming-convention mapping (`FooTest.java→Foo`, `test_foo.py→foo`, `foo.spec.ts→foo`, `foo_tests.rs→foo`, `__tests__/`) + 3-hop indirect reachability.
- **Cards** now show: name, relative path, summary, `N sym · in X / out Y · C commits · age`, and a test badge (✓ tested / ! indirect / ✗ untested) plus 🤖 AI% — like the reference UI.
- **Side panel** rebuilt: OPEN IN DIAGRAM quick buttons, FACTS table, TESTS list (direct/indirect tags), CONTAINS, USED BY / DEPENDS ON grouped by relation (click to walk), HISTORY (recent sessions with AI badge).
- Fixed along the way: `file:<repo>/<path>` id parsing (repo is segment 0; rel path is slice(1)), facts now persisted into blueprint.json on both scan and build.
- **Skips implemented:** per-method coverage (`withMethodTests` — symbols inside directly-tested files get ✓/✗ badges when their name appears in the test sources; the test repo: 279/961), minimap (bottom-left overview + viewport rect, click to jump), path tool (toolbar `path` button → pick two cards → BFS shortest path highlighted + hop count in status bar). 8/8 unit tests green.
- Deleted stray the test repo's `.engram/` folder (user-approved).
- **Left navigation panel** (multi-repo ready) — collapsible sections built from the blueprint: REPOSITORIES, COMPONENTS, ENTRY POINTS, DATABASE ASSETS, TOPICS & QUEUES, EXTERNAL SERVICES, PACKAGES, STORIES, TEST COVERAGE — each item click scopes the graph and opens the right view (repo→architecture, route→trace, table→erd, else module).
- **Right-click context menu on cards** — open in module/class/workflow/sequence/tests/trace/waterfall, drill into, path from here, trace to…, walk from here, copy node id / copy as markdown.
- **Sticky selection** — clicking a card now holds the neighbour highlight (like hover) until another card is clicked, the background is clicked, or Esc is pressed.
- **Repo overview panel** — selecting the top-level repo card (or its nav entry) shows PROJECT OVERVIEW: components/files/symbols/LOC/entry points/sessions/AI%, LAYERS breakdown, TEST COVERAGE bar (direct/indirect/untested), top COMPONENTS and ENTRY POINTS (click to jump), HOTSPOTS.

## Deferred (documented as contracts in references/, not faked)
- (all of the above were implemented in Phase 3b below)
---

# Phase 3b — Hardening, stack assessment, enterprise flags, UI (plan, approved by user "then proceed")

Review of 2026-12-19 found SKILL.md documented features the CLI lacked. Decision: **implement the flags, don't cut them**, add a proper repo **stack assessment**, and upgrade the viewer UX. Database and scheduler features are tested only against hand-written synthetic fixtures.

| Phase | Work | Tests first |
|-------|------|-------------|
| 0 | Snapshot; doc-contract test (`tests/contract.test.mjs`): every documented command/flag exists in HELP and is read by code | contract test red list = checklist |
| 1 | Fixes: `--deepen` guard, engram dangling edges, `--exclude` globs, security false positives + `.gitignore` + score, Rust `#[cfg(test)]`, merge-commit sessions, comp ids, `--type/--scope/--view-file` | one failing test per fix |
| 2 | `lib/stack.mjs` stack assessment: languages, frameworks, DBs, schedulers, CI/IaC, test frameworks, coverage reports; recommended flags in digest + viewer + SKILL.md workflow | fixture repos per stack |
| 3 | `--controlm`, Oracle/PL-SQL lineage, `--coverage` (JaCoCo/lcov/cobertura), `--full`/auto-lite, `refresh --pull`, `publish --host`, `auto-*` stories | synthetic fixtures |
| 4 | Viewer: split `viewer.html` (>600 lines) into parts joined at build; fit-to-view, component edges, search/filter, breadcrumbs, keyboard help, minimap, saved views, better panels | headless-browser tests |
| 5 | `uitest` (optional Playwright, detected like engram, skips cleanly) and WebM/MP4 | skip-path test |


## Phase 3b — outcome
Implemented: all documented flags (doc-contract test enforces it), stack assessment (`lib/stack.mjs`, `references/stack-assessment.md`), Oracle/PL-SQL + service→DB lineage (`dbscan.mjs`), `--controlm` (`controlm.mjs`), `--coverage` (`coverage.mjs`), auto-lite/`--full`, `refresh --pull/--publish`, `publish --host/--zip/--strip`, auto stories and slide decks, security rewrite (gitignore-aware, masking, score), a rebuilt viewer (`lib/viewer/` parts: fit-to-view, component connectors, search palette, filters, overlays, minimap, breadcrumbs, shortcuts, deep links, stack panel, video export), and `CB uitest` over the DevTools protocol (zero install; Playwright was not used).

Tests: `node --test tests/` — 41 pass (contract, fixes, stack/DB, viewer VM + real headless browser, uitest, video). All fixtures synthetic.

Moved/split: viewer HTML (772 lines) → `lib/viewer/{shell.html,style.css,core.js,layout.js,views.js,render.js,ui.js,story.js}`, joined by `lib/viewer.mjs`. `codeblue.mjs` → router + `lib/cmd-scan.mjs`, `lib/cmd-misc.mjs`.
Removed (confirmed): the unused `scripts/lib/viewer.html`.
Not implemented (listed under "Planned" in SKILL.md): call-edge parsing for Go/Ruby/PHP/Swift/C++, Control-M calendars/resources/variables, other schedulers.

## Phase 3c — viewer readability
- Links: cards have an opaque base so links never cross card text; each link uses its own attachment point on a card; resting links are faint, the hovered or selected card's links animate (dashed flow, off under reduced-motion).
- Class and Tree views: new `packBlocks` layout (`lib/viewer/layout.js`) packs each file or directory into a compact block and wraps blocks into rows (Class view was ~9,200 px wide, now ~1,800). Tree note now shows the real count.

## Phase 3d — trace, AI in Changes, story builder
- Trace impact now works for every node kind: components and repositories follow their rolled-up links (`reachOver`), a route traces through its handling file, a session opens its Changes view; an isolated node explains why nothing was found.
- Changes view: AI badge on every changed file with AI commits, purple ring for AI-heavy files, summary line in the status bar (commit-trailer based).
- Story builder: new viewer part `lib/viewer/storybuilder.js` (`JS_PARTS` + `shell.html` `#builder` + CSS). Stories ▸ New story / Edit; add steps from the selected card, reorder, path-to, preview, save via the existing `/story` endpoint or a download. `saveStory(story)` now takes an optional story. Test: `story builder` in `tests/viewer.test.mjs` (46 tests pass).

## Phase 3e — story shortcuts, link polish
- Right-click a card: Start story here / Add to story / Set as path end; inspector gets a + Story button (`startBuilder(existing, first)`, `addBuilderStep(card)`, `setPathEnd`).
- Links: swept arrowheads, glow on the selected card's links, travelling dots (`setPulses`), round caps. Filter ▸ Links ▸ Animate links toggle (`S.anim`, saved in localStorage, respects reduced-motion; `core.js` stays DOM-free via `savedAnim()`).
- Tests: 47 pass (new: story from a card, path end, pulses on/off).

## Phase 3f — arrows at the ends, graphite theme
- Arrowheads only where a link meets a card. A pair A→B and B→A is now one line with a head at each end (`mergeReciprocal`, marker `auto-start-reverse`). The travelling dots were removed; "Animate links" now only controls the dashed flow on the selected card's links.
- Dark theme is now graphite (neutral grey: bg #1c1d20, panel #232529, line #3a3d43) in the viewer, static SVG render and exports; relation colours for import/uses/contains are neutral greys, semantic colours unchanged. Light theme unchanged.

## Phase 3g — constant arrow size
- Arrowheads keep a constant on-screen size (20 px) at any zoom: marker `viewBox` fixed, `sizeMarkers()` resizes the marker box on every `applyT`. SVG/PNG exports use 22 px at 1:1; the static `render.mjs` markers are 14 px. Test: arrowheads keep a constant size (48 tests pass).

## Phase 3h — minimap fixes
- Bug: `body.empty` (set by Tests and by empty views) was never cleared, so the minimap and zoom controls stayed hidden in every later view. `draw()` now clears it.
- Minimap fits the cards' bounding box (`miniXform`, shared by drawing and click-to-jump) instead of the padded layout width, hides itself when a view has no cards, and moves left of an open inspector, walk or builder panel. Test added (49 pass).

## Phase 3i — state machines, tree review
- New `lib/statemachine.mjs` (`extractEnums`, `findTransitions`, `detectStateMachines`), run from `enrichBlueprint`: enums become `fsm`/`state` nodes with `transition` edges (label = enclosing function, up to 3 source locations); idempotent on rebuild; test files skipped; ranked so state-named enums come first and non-state enums (value mappings) are dropped. `overlay.stateMachines` authored machines (`mergeOverlay` now carries the field). Terminal comes from the state name only (inferred machines can miss transitions).
- State view rewritten: layered diagram, ▶ initial / ■ terminal, labelled arrows (`edgeMid`, `.elabel`), machine picker under STATE MACHINES in the left list, digest section "State machines".
- Tree view reviewed: no longer capped at the 60 busiest files (400 files, "show more" lifts it), every directory a block labelled with file count and % tested, files sorted by name, blocks never narrower than their label, root shown as "(root)".
- Tests: new `tests/statemachine.test.mjs` (6) — 55 tests pass.

## Phase 3j — suggested views follow the node
- `viewsFor(node)` (core.js, DOM-free) decides which views suit each kind; the right-click menu and a new inspector "OPEN IN" row both use it. Previously every node got the same six views, several empty (e.g. Workflow/Sequence/Waterfall for components, everything for external services, State always showed the first machine).
- The left list now marks the selection (or its component / machine / scope) and scrolls to it (`markNav`, called from `applySel`).
- Test: every suggestion opens a non-empty view for every node kind, and the list follows selection (56 pass).

## Phase 3k — release housekeeping (1.4.0)
- `views.js` (308 lines) split: the state, timeline, changes, waterfall, tests, trace, schedule and custom models moved unchanged to `views2.js` (195 + 116 lines); `JS_PARTS` and the VM test load both. Reassembly was checked byte for byte before the original was trimmed.
- `scripts/dev/verify.ps1`: manifests parse, file-size limits (300 soft warning, 600 hard failure), staged-diff privacy scan (verified to fire on a real path), CodeBlue tests. Documented in README and CLAUDE.md.
- Plugin 1.4.0; README row and tree updated; SKILL.md description mentions state machines (651 chars).
- README: "CodeBlue at a glance" with a GIF and six screenshots (`docs/img/`), all from a made-up "Acme Shop" sample project (no real project data; image bytes checked for paths and metadata). `scripts/dev/readme-media/` regenerates them (sample repo generator, screenshot script, GIF builder).
- Codex, Gemini and Pi copies of `codeblue` refreshed from the repo (SKILL.md, scripts, references; no tests).

## Phase 3l — portability fixes
- Crash fixed: scanning code that calls a name every JS object inherits (`constructor`, `toString`, `valueOf`, ...) died with `targets.filter is not a function`, because the cross-file call lookup in `scanner.mjs` was a plain `{}`. It is now `Object.create(null)`. CodeBlue's own source triggered it, so `scan` on the skill folder failed.
- `--open` now works on Windows, macOS and Linux: new `lib/open.mjs` (`rundll32 url.dll,FileProtocolHandler` / `open` / `xdg-open`, spawned without a shell, so paths with spaces or quotes are safe). When no launcher exists (headless Linux, containers, ssh) it prints `Open manually: <path>` instead of failing.
- Tests: `tests/portability.test.mjs` (inherited-name scan, self-scan, launcher per OS, missing launcher). Both scan tests failed before the fix. 60 tests pass.
