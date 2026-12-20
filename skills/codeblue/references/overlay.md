# overlay.json format

`<target>/.codeblue/overlay.json` is the understanding layer the assistant authors. `CB build` / `CB scan` merge it into `blueprint.json` (idempotent — re-scans keep it). `CB validate` checks every id you reference.

```json
{
  "summaries": {
    "comp:api/src/orders": "Order intake and lifecycle",
    "file:api/src/orders/service.ts": "Validates cart, charges payment, writes Order rows"
  },
  "links": [
    { "from": "file:web/src/checkout.ts", "to": "route:api:POST /orders", "kind": "calls", "note": "fetch on submit" }
  ],
  "diagrams": [
    {
      "id": "order-flow",
      "type": "workflow",
      "title": "Order checkout flow",
      "steps": [
        { "node": "route:api:POST /orders", "to": "sym:api/src/orders/service.ts#place", "text": "Checkout posts the cart" },
        { "node": "sym:api/src/orders/service.ts#place", "to": "table:db:ORDER", "text": "Writes the order row" }
      ]
    }
  ],
  "stories": [
    {
      "id": "auto-order",
      "title": "How an order is placed",
      "steps": [
        { "node": "route:api:POST /orders", "to": "sym:api/src/orders/service.ts#place", "text": "Start at the route; it hands off to place()." }
      ]
    }
  ]
}
```

## Fields

- **summaries** — map of node id → one line. Shown on viewer cards and in `CB digest`. Key by exact id (`CB query <term>` prints ids).
- **links** — manual edges when static analysis can't see them (runtime wiring, cross-service HTTP, config-driven dispatch). `kind` is free text (`calls`, `reads`, `writes`, `publishes`, `binds-to`…). Once a DB repo is scanned, hand-written DB links are usually unneeded — keep only runtime facts (which DB instance each environment binds to).
- **diagrams** — authored flows for what static analysis can't see: async queues, DI, config-driven routing, saga/state machines. Each step: `node` (focus), optional `to` (arrow target), `text` (narration). `type` may be `workflow | sequence | state | dataflow | waterfall`.
- **stateMachines** — machines the scan cannot infer (config-driven, dynamic, or cross-service). Each: `id`, `name`, `states` (optional: derived from the transitions), `initial`, `terminal` (a name or a list), `transitions: [{ from, to, label }]` (`from` may be `*` for "set on entry"). Shown in the **State** view next to the machines inferred from enums.
- **stories** — guided walkthroughs. Each step: `node`, optional `to`, `text`. Story ids starting with `auto-` are regenerated; yours should not.

## Rules

1. Every `node`/`from`/`to` must be an exact id from `blueprint.json` — `CB validate` fails otherwise.
2. After editing: `CB validate --out <dir>` then `CB build --out <dir>`.
3. Commit `overlay.json` to the repo; it is the durable part (everything else regenerates).