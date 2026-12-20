# Multi-repo workspaces

CodeBlue combines related projects into one blueprint — that is the point of the skill.

## Scanning
- `CB scan <dir-containing-repos>` auto-discovers git repos one level down.
- `CB scan repoA repoB --out ./shared` scans explicit repos into one output.
- Each repo keeps its own id namespace (`repo:<name>`); components/files are `<repo>/<path>`.

## How cross-repo edges are inferred
1. **Import resolution** never crosses repo roots — relative imports stay inside a repo.
2. **HTTP edges**: URL literals (`https://host/...`) become `ext:<host>` nodes; a second repo calling the same host visually lines up in the architecture view.
3. **Overlay links** are the reliable way: `{ "from": "file:web/src/checkout.ts", "to": "route:api:POST /orders", "kind": "calls" }` — wire the frontend repo to the API repo explicitly.
4. **Shared tables/topics**: `table:<repo>:<NAME>` and `topic:<name>` nodes with the same name across repos are the same real object; the architecture view groups them.

## Manual links (recommended for every workspace)
Author a `links` block in `overlay.json` for: service→service calls, queue producers/consumers, shared databases, SSO/auth dependencies. Validate after.

## Workspace hygiene
- One `--out` folder per workspace; keep `overlay.json` in a docs repo or the primary repo.
- `CB digest` lists every repo, so onboarding readers see the whole system on one page.
5. **Database links cross repos**: a service repo's `{call PKG.PROC}`, SQL strings and `@Table` entities link to the tables and routines of a scanned database repo by name; Control-M jobs link to scripts and jars in scanned repos.
6. Cross-repo edges are rolled up in `blueprint.repoEdges`; the multi-repo architecture view draws them.
