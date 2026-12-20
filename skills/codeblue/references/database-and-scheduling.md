# Database repos & scheduling

**Status: implemented** (synthetic-fixture tests in `tests/stack-db.test.mjs`). Regex-based, like the rest of the scanner: spot-check lineage before relying on it.

## Database repos
- Read automatically: `.sql .tab .pks .pkb .prc .fnc .vw .trg .cnt .alt .per .pls .pck .plb .tps .tpb .seq .syn .idx .con .pkg` (Toad / SQL Developer extensions).
- **Tables:** `CREATE TABLE [schema.]name` with columns, types, NOT NULL, PK, inline and table-level FK (`REFERENCES`), `ALTER TABLE … ADD … FOREIGN KEY`, and `GRANT … ON … TO …`. Grouped by schema in the ERD.
- **Views:** `CREATE [OR REPLACE] [MATERIALIZED] VIEW` → a `table` node (`isView`) with `reads` edges to the tables in its SELECT.
- **PL/SQL:** packages (spec and body), standalone procedures/functions, triggers. Each routine is a `sym` node (`PKG.PROC`) with `reads` / `writes` edges to tables, `call` edges to other routines (cross-package `PKG.PROC(` and local calls inside a package) and `triggers` edges to the table.
- **Services → database:** `{call PKG.PROC(?)}`, `prepareCall`, `SimpleJdbcCall.withProcedureName`, `@Procedure`, SQL strings in code (SELECT/INSERT/UPDATE/DELETE/MERGE → `reads`/`writes` on the tables they name), `@Table` / `__tablename__` / `db_table` / `[Table("x")]` (`defines`), MyBatis mapper XML, and JDBC URLs (`jdbc:oracle:thin:@//host:1521/ORCL` → a `ds:` data-source node, `uses` edge).
- Links resolve across repositories, by table / routine name (case-insensitive).
- **Views to use:** ERD (cards list columns with PK/FK, FK lines), Trace "used by" on a table, Sequence through stored procedures.

Limits: dynamic SQL built from fragments, `EXECUTE IMMEDIATE` with variables and ORM-generated SQL are invisible. Table names are matched without schema, so two schemas with the same table name merge.

## Control-M
`CB scan <repos> --controlm <dir|file> [--controlm <more>]` reads, recursively:
- **XML** definitions (`DEFTABLE` / `FOLDER` / `SMART_FOLDER` / `JOB`, `INCOND`, `OUTCOND`).
- **Jobs-as-Code JSON** (`Type: Folder`, `Job:*`, `eventsToWaitFor` / `eventsToAdd`).
- **CSV** report exports (columns found by header: Job Name, Folder, Application, Command / File Name, File Path, In/Out Conditions).
- **INI SQL libraries** (`[section]` blocks of SQL) — a job whose command mentions the section name links to those tables / procedures.

Builds `sched:controlm` → `folder:cm:<name>` → `job:cm:<folder>/<job>` with `cond` edges (an out-condition feeding an in-condition) and `runs` edges to the script in a scanned repo (first command token that is a scanned file) or the repo behind a `*.jar`. Use the **Schedule** view.

Not covered: calendars, resources/quantitative limits, cyclic jobs' run times, job-level variables (`%%` auto-edits), and exports in other schedulers' formats (Airflow DAGs are only *detected* by the stack assessment).

## Overlay interaction
Hand-written DB `links` are usually unnecessary once the DB repo is scanned. Keep them for runtime facts the code can't show (which database instance each environment binds to):
```json
{ "links": [ { "from": "comp:api/src/db", "to": "ds:oracle:prod-db.example.com/ORCL", "kind": "binds-to", "note": "prod datasource" } ] }
```
