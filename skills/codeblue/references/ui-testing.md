# UI test (`CB uitest`)

**Status: implemented, with no extra install.** It drives the Chrome or Edge you already have over the DevTools protocol (`scripts/lib/cdp.mjs`: spawn + Node's built-in `fetch`/`WebSocket`). It is **not** Playwright.

`CB uitest --out <dir> [--sample N] [--grep "stories"] [--headed] [--browser <path>]`

- Needs Node 22+ and a Chrome / Edge install (auto-detected; `--browser` overrides). Otherwise it prints `UITEST NOT RUN` and exits **2** (not run is never reported as a pass). Exit 0 = all passed, 1 = failures.
- Checks are generated from the output's own blueprint: the page boots with no script errors; every diagram type renders; drill targets for each node kind (`--sample N` per kind); search; inspector opens on selection; deep links restore the view; stories step; fit / zoom / theme controls respond.
- `<dir>/ui-test-results/gaps.md` lists **gaps**: views offered but empty for this blueprint (with the reason), natural views that are empty, files with no links at all (a language the scan could not parse), shallow clone, no stories.
- `<dir>/.codeblue/ui-test-screenshot.png` — a screenshot of the architecture view.

Run it after every `refresh --publish` and before sharing. `--grep` filters checks by name.

Related, manual: `node tests/viewer-smoke.mjs <out-dir>` renders every view plus one scoped variant per node kind and prints the card counts.

Not covered (deliberately): pixel/visual regression, cross-browser, mobile layouts.
