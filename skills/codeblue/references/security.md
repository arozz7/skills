# Security rules & false positives

`CB security <paths> [--fail-on high] [--json] [--no-history]` — CI-friendly: exits 1 when any finding ≥ `--fail-on` (default `high`). `--json` returns `{ grade, score, findings, fail }`.

## Rule catalogue (id → severity)
| id | severity | what |
|----|----------|------|
| aws-key | high | `AKIA…` access key ids |
| private-key | high | PEM private key blocks |
| hardcoded-secret | high | `key/secret/token/password = "…"` literals ≥ 8 chars |
| cred-in-url | high | user:pass@ in connection URLs / JDBC |
| ssn | high | `\d{3}-\d{2}-\d{4}` |
| iban | medium | ISO country + check digits |
| committed-env | high | `.env*` files in the tree (`.env.example/.sample/.template` are templates, not flagged) |
| eval | high | bare `eval(` calls (`model.eval()` and other `.eval(` methods are not flagged) |
| sql-concat | high | SQL built with `+` / `${}` |
| shell-inject | high | exec/spawn with interpolated strings |
| xss | medium | `dangerouslySetInnerHTML`, `innerHTML=`, `| safe` |
| unsafe-deser | high | pickle.loads, yaml.load, ObjectInputStream, unserialize |
| path-traversal | medium | request data used as file path |
| ssrf | medium | request data used as outbound URL |
| weak-crypto | medium | whole-word MD5/SHA1/DES/3DES/RC4/ECB (`SIDES` is not `DES`) |
| tls-disabled | high | rejectUnauthorized:false, InsecureSkipVerify, TRUST_ALL |
| jwt-none | high | `algorithm: none` |
| cors-wild | medium | CORS `*` |
| pii-email | low | personal email addresses |
| debug-mode | low | debug flags on |
| secret-in-history | medium | a secret-shaped value added in the last 300 commits of any branch (rotate it, removal does not help) |

## False-positive handling
- **Suppress a line** by adding `codeblue-ignore` anywhere on it.
- **Severity drops** one level in tests / fixtures / templates (`*.example`), two levels in docs (`.md`, `docs/`).
- **Never scanned:** build output, lock files, tool folders (`.claude`, `.agent`, `.cursor`, `.codex`, `.gemini`, `.codeblue`), and files that are git-ignored **and** untracked. A file that is untracked **but not ignored** is flagged with a note, because `git add -A` would commit it.
- **Placeholders** (`changeme`, `your-key`, `${VAR}`, `xxxx`, `example.com` e-mails, version strings like `pkg@0.160.0`) are skipped.
- Spot-check before reporting: `IN (%s)` placeholder lists and documentation examples are still common false positives.
- **Masking:** secrets are never shown. `password = "***"`, `postgres://user:***@host`, `AKIA***`. Never paste raw findings into chat or commits.
- Git history (`--no-history` to skip) is scanned for secret-shaped values only; a deleted secret still counts until rotated.

## Scoring
`score = 100 − (15 per high, 5 per medium, 1 per low)`, counting each rule+file once so one noisy file cannot sink the grade. Grade A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, F below. Report the grade and score, not just counts.
