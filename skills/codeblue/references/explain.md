# One-page explainers

`CB explain --out <dir> --node <id> [--kind answer|comparison|diagnosis] [--file out.md]` produces a one-page markdown explainer. Three styles:

## answer
"What is X / how does X work." Structure:
1. One-paragraph answer (from overlay summary + relations).
2. **What uses it** (callers — what may break if it changes).
3. **What it depends on** (callees).
4. Columns/fields when it's a table.
5. Footer: generated-by line + spot-check reminder.

## comparison
Side-by-side of two nodes (e.g. two services that overlap). Pull both subtrees with `CB query <a> --out <dir> --callers` and `--callees`, diff the relation sets, write: shared purpose, differences, when to use each.

## diagnosis
"Why is X slow/broken?" Start from the symptom node, `trace --to` the suspected cause, list the hop path, each hop's file, and what to check (config, queries, external calls). End with the 2–3 most likely causes ranked.

## Curation
For repeated explainers, keep curated specs in `explainables/` (commit them) and pass `--spec spec.json`:
```json
{ "kind": "comparison", "nodes": ["svc:payments", "svc:billing"], "title": "Payments vs Billing" }
```