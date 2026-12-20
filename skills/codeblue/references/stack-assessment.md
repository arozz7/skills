# Stack assessment

Every scan assesses each repository and stores it in `blueprint.stack[<repo>]`. It is printed at the end of `CB scan`, shown first in `CB digest`, in the viewer's repository panel, and in the `auto-tour` story. **Read it before choosing flags.**

## What it detects
| field | from |
|-------|------|
| `shape` | frameworks + languages: backend service, frontend application, full-stack application, desktop application, database repository, scheduler definitions, infrastructure, library / tooling |
| `languages` | extension counts and lines of code, with how deeply CodeBlue parses each (`deep`: JS/TS, Python, Java, Kotlin, C#, Rust, SQL / PL/SQL / Prisma; `basic`: Go, Ruby, PHP, Swift, Scala, C/C++, proto, GraphQL, Terraform; `none`: shell, HTML, CSS, others) |
| `frameworks` | manifests: package.json, pom.xml, build.gradle, Cargo.toml, pyproject / requirements, go.mod, *.csproj, Gemfile, composer.json |
| `databases` | JDBC URLs, drivers, Prisma providers, compose images, PL/SQL file extensions, migrations folders; also Kafka / RabbitMQ / Redis |
| `schedulers` | Control-M exports (content-checked, not by name), Airflow DAGs, Quartz / Spring scheduling |
| `testFrameworks`, `testFiles`, `coverageReports` | manifests, test-file naming, JaCoCo / lcov / Cobertura / istanbul reports (searched in `target/`, `build/`, `coverage/` too) |
| `ci`, `infra` | GitHub Actions, GitLab CI, Jenkins, Azure, CircleCI; Docker, Compose, Helm, Terraform, Kubernetes |
| `notes` | honest limits, e.g. "Go (60%) is parsed with generic rules only" |
| `recommend` | flags that fit this repo, each with the reason |

## Recommended flags
| flag | recommended when |
|------|------------------|
| `--controlm <dir>` | Control-M XML / JSON / CSV exports (and INI SQL libraries) are in the repo |
| `--coverage <report>` | a coverage report exists (it is also picked up automatically; pass a path to use another) |
| `--exclude "<globs>"` | 5+ generated files (`gen/`, `*.pb.go`, `*.min.js`) or fixtures / testdata |
| `--deepen` | shallow clone: Timeline, Changes and authorship are empty until history is fetched |
| `--no-history` | not a git repository |
| `--engram` | polyglot repo with 200+ files (needs the optional `@sentropic/engram` package) |
| `--lite` / `--full` | automatic lite above 3000 files; `--full` keeps method nodes |

Detection is heuristic. The assessment says "found" only for what it saw, and notes what it cannot parse deeply; it never guesses a framework from a language alone.
