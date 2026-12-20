# Sharing, publishing & staying current

## Publish
- `CB publish --out <dir>` writes a **sanitised copy** to `<out>/.codeblue/publish` (blueprint.json, a rebuilt self-contained index.html, overlay.json, explainables, drift reports, `start-here.html`). **Local absolute paths and scan settings are always removed**; the original files are not touched.
- `--dest <folder>` publish elsewhere; `--zip` also produces `<folder>.zip` (PowerShell `Compress-Archive` on Windows, `zip` elsewhere).
- `--host` adds static-hosting files: `.nojekyll`, `404.html`, `robots.txt` (disallow all) and `HOSTING.md`.
- `--strip security,authors,env` for wider audiences: `security` drops the grade, findings and the auto-security story; `authors` blanks author names on sessions; `env` removes data-source nodes and job hosts.
- The viewer is fully self-contained (no CDN, works from `file://`).

## Serve (live session)
`CB serve --out <dir> [--port 8765]` — static server for the viewer; the viewer's "save as story" POSTs to `/story`, which appends to `overlay.json` so walks become durable stories.

## What to commit
- `overlay.json` — the durable understanding layer (summaries, links, authored diagrams, stories).
- `explainables/` — curated explainer specs.
- Everything else (`blueprint.json`, `index.html`, digests, reports) regenerates — gitignore it or let CI rebuild nightly.

## Refresh & drift
`CB refresh --out <dir> [--pull] [--publish]` re-scans with the **saved settings** (paths, `--exclude`, `--since`, `--controlm`, `--coverage`, `--engram`, `--deepen` are stored in `blueprint.json`), then writes `changes/<stamp>-changes.md`:
- new / removed endpoints, external systems and data sources, tables, scheduled jobs and files
- security delta (grade and counts before → after)
- overlay entries to review: summaries, links, diagrams and stories that point at nodes that no longer exist

It also adds the **Since the last scan** story (`auto-since-last`) to the viewer. `--pull` runs `git pull --ff-only` in each repo first (a failure is reported and the scan continues with what is on disk). `--publish` publishes afterwards (honours `--strip`, `--host`, `--zip`). Review the drift report before re-publishing.

## CI automation (suggested nightly job, run locally or on your own runner)
```
CB scan <repos> --out build --no-history
CB security <repos> --fail-on high --json > security.json   # fails the build
CB refresh --out build
CB uitest --out build
CB publish --out build --dest site --zip --strip security,authors
```
