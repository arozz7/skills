# blueprint.json structure (custom tooling)

```jsonc
{
  "meta": {
    "scannedAt": "ISO timestamp",
    "repos": ["repoA", "repoB"],
    "since": "90d",          // git window used
    "lite": false,           // true = no method/symbol nodes
    "shallow": false         // true = shallow clone, history views empty
  },
  // nodes — kind: repo, comp, file, sym, route, table, topic, ext, pkg, session, commit, community
  // file/sym nodes carry `facts` (build-time enrichment): lines, complexity, fanIn,
  // fanOut, symbols, commits, lastTouched, aiShare, hotspot, testStatus
  // (direct|indirect|untested|test), testsDirect[], testsIndirect[]
  "nodes": [
    // kind: repo | comp | file | sym | route | table | topic | pkg | ext | session | commit
    { "id": "file:api/src/orders.ts", "kind": "file", "label": "orders.ts",
      "layer": "api", "comp": "comp:api/src", "loc": 210, "repo": "api" },
    { "id": "table:db:ORDER", "kind": "table", "label": "ORDER", "repo": "db",
      "columns": [{ "name": "id", "type": "Int" }] },
    { "id": "session:api:a1b2c3d4", "kind": "session", "label": "2026-06-01 dev",
      "date": "2026-06-01", "author": "dev", "commits": ["a1b2c3d4…"],
      "files": ["src/orders.ts"], "ai": true, "subject": "add order endpoint" }
  ],
  "edges": [
    // kind: import | call | http | sql | defines | served-by | inside | touched | link | extends | references | uses
    // inferred: true when the edge is a best guess (name-matched call, etc.)
    // source: 'engram' + relation: present on tree-sitter AST edges from `CB scan --engram`
    { "from": "file:api/src/orders.ts", "to": "file:api/src/store.ts", "kind": "import", "inferred": false }
  ],
  "overlay": {           // merged from overlay.json at build time
    "summaries": { "<nodeId>": "one line" },
    "diagrams": [ { "id": "...", "type": "...", "title": "...", "steps": [{ "node": "...", "to": "...", "text": "..." }] } ],
    "stories":  [ { "id": "...", "title": "...", "steps": [{ "node": "...", "to": "...", "text": "..." }] } ]
  }
}
```

## Node-id conventions
`repo:<r>` · `comp:<r>/<path>` · `file:<r>/<path>` · `sym:<r>/<path>#<Name>` · `route:<r>:<METHOD> <path>` · `table:<r>:<name>` · `topic:<name>` · `pkg:<eco>:<name>` · `ext:<host>` · `svc:<r>:<name>` · `session:<r>:<id>` · `commit:<r>:<sha>`

## Layers
`ui | api | domain | integration | data | shared | infra` — inferred from path segments (`references/../scripts/lib/scanner.mjs` LAYER_HINTS).

## Notes
- Edges are deduplicated per (from, to, kind).
- `inferred` edges are name-matched calls or ambiguous targets — treat with suspicion in impact analysis.
- The viewer reads only `nodes`, `edges`, `overlay` — safe to post-process (e.g. strip `meta`) for sharing.

## Added in 1.3
- **Node kinds:** `job`, `folder`, `sched` (Control-M), `ds` (data source from a JDBC URL). `table` nodes may carry `schema`, `isView`, `grants`, `columns[{name,type,nullable,pk,fk}]`. `sym` nodes from PL/SQL have `sub: 'plsql' | 'plsql-package' | 'plsql-trigger'`.
- **Edge kinds:** `reads`, `writes`, `fk`, `triggers`, `defines`, `uses`, `cond` (job dependency), `runs` (job → script / repo), `contains`.
- **Top level:** `stack` (per repo, see `stack-assessment.md`), `compEdges` and `repoEdges` (`[{from,to,count,kinds}]`, file edges rolled up for the architecture view).
- **meta:** `settings` (saved scan settings, used by refresh), `security` (`{grade, score, high, medium, low, top[]}`), `coverage` (`{reports, files}`), `drift` (last refresh steps), `lite`, `shallow`.
- **file facts:** `facts.coverage = {pct, covered, total, measured}` when a coverage report matched; `facts.inlineTests` for Rust `#[cfg(test)]`.
- **Component ids** are `comp:<repo>/<dir>` (root dir is `comp:<repo>/.`).
- **Structure:** `communities` `[{id,name,size,cohesion,top[],files}]` and `node.community` (id) on files and symbols; `godNodes` `[{id,degree}]` (most connected non-test files); `surprising` `[{from,to,why}]`.
- **Stories:** ids starting `auto-` are regenerated on every build (`auto-tour`, `auto-recent`, `auto-security`, `auto-structure`, `auto-since-last`).
- **State machines:** `stateMachines` `[{id,name,file,repo,authored,states:[{name,initial,terminal,in,out,entry}],transitions:[{from,to,count,label,locs[]}]}]`. Nodes `fsm` (machine) and `state` (`machine`, `initial`, `terminal`), edges `defines` (machine to state) and `transition` (state to state, `label` = the function that makes the change, `locs` = up to 3 file/line sites, `inferred`). Rebuilds replace them; they never duplicate.
