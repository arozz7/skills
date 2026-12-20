// Stack assessment: what is each repo built with, and which CodeBlue flags fit it.
// Pure detection from manifests, file extensions and well-known files. No network.
import fs from 'node:fs';
import path from 'node:path';
import { walk, rel } from './scanner.mjs';
import { findCoverageReports } from './coverage.mjs';
import { detectControlM } from './controlm.mjs';
import { DB_EXTS } from './dbscan.mjs';
import { isTestFile } from './enrich.mjs';

// language -> how deeply CodeBlue understands it
const LANG = {
  '.ts': ['TypeScript', 'deep'], '.tsx': ['TypeScript', 'deep'], '.js': ['JavaScript', 'deep'], '.jsx': ['JavaScript', 'deep'], '.mjs': ['JavaScript', 'deep'], '.cjs': ['JavaScript', 'deep'],
  '.py': ['Python', 'deep'], '.java': ['Java', 'deep'], '.kt': ['Kotlin', 'deep'], '.cs': ['C#', 'deep'], '.rs': ['Rust', 'deep'],
  '.go': ['Go', 'basic'], '.rb': ['Ruby', 'basic'], '.php': ['PHP', 'basic'], '.swift': ['Swift', 'basic'], '.scala': ['Scala', 'basic'],
  '.c': ['C', 'basic'], '.h': ['C/C++', 'basic'], '.cpp': ['C++', 'basic'], '.cc': ['C++', 'basic'],
  '.sql': ['SQL', 'deep'], '.pks': ['PL/SQL', 'deep'], '.pkb': ['PL/SQL', 'deep'], '.prc': ['PL/SQL', 'deep'], '.fnc': ['PL/SQL', 'deep'], '.trg': ['PL/SQL', 'deep'],
  '.tab': ['SQL', 'deep'], '.vw': ['SQL', 'deep'], '.prisma': ['Prisma', 'deep'], '.proto': ['Protobuf', 'basic'], '.graphql': ['GraphQL', 'basic'],
  '.tf': ['Terraform', 'basic'], '.sh': ['Shell', 'none'], '.ps1': ['PowerShell', 'none'], '.html': ['HTML', 'none'], '.css': ['CSS', 'none'], '.scss': ['CSS', 'none'],
  '.vue': ['Vue', 'none'], '.svelte': ['Svelte', 'none'], '.dart': ['Dart', 'none'], '.lua': ['Lua', 'none'],
};

// [display name, kind, regex tested against manifest text]
const FRAMEWORKS = [
  ['React', 'frontend', /["']react["']\s*:/], ['Vue', 'frontend', /["']vue["']\s*:/], ['Angular', 'frontend', /["']@angular\/core["']/],
  ['Svelte', 'frontend', /["']svelte["']\s*:/], ['Next.js', 'fullstack', /["']next["']\s*:/], ['Vite', 'build', /["']vite["']\s*:/],
  ['Express', 'backend', /["']express["']\s*:/], ['NestJS', 'backend', /["']@nestjs\/core["']/], ['Fastify', 'backend', /["']fastify["']\s*:/],
  ['Electron', 'desktop', /["']electron["']\s*:/], ['Tauri', 'desktop', /["']@tauri-apps\/|^\s*tauri\s*=|\btauri\b\s*=\s*[{"]/m],
  ['Prisma', 'orm', /["']@?prisma(?:\/client)?["']/], ['TypeORM', 'orm', /["']typeorm["']/], ['Sequelize', 'orm', /["']sequelize["']/], ['Mongoose', 'orm', /["']mongoose["']/],
  ['Spring Boot', 'backend', /spring-boot|org\.springframework\.boot/], ['Spring', 'backend', /org\.springframework|spring-(?:web|context|core)/],
  ['Hibernate/JPA', 'orm', /hibernate|jakarta\.persistence|javax\.persistence|spring-boot-starter-data-jpa/], ['MyBatis', 'orm', /mybatis/i],
  ['Quarkus', 'backend', /quarkus/], ['Micronaut', 'backend', /micronaut/], ['Ktor', 'backend', /io\.ktor/],
  ['Django', 'backend', /^\s*django\b|["']django["']|Django[=<>~]/im], ['Flask', 'backend', /^\s*flask\b|Flask[=<>~]/im], ['FastAPI', 'backend', /^\s*fastapi\b|fastapi[=<>~]/im],
  ['SQLAlchemy', 'orm', /sqlalchemy/i], ['Pydantic', 'lib', /pydantic/i], ['PyTorch', 'ml', /^\s*torch\b|["']torch["']/im],
  ['Axum', 'backend', /^\s*axum\s*=/m], ['Actix', 'backend', /^\s*actix-web\s*=/m], ['Tokio', 'runtime', /^\s*tokio\s*=/m], ['sqlx', 'orm', /^\s*sqlx\s*=/m], ['Diesel', 'orm', /^\s*diesel\s*=/m],
  ['Gin', 'backend', /gin-gonic\/gin/], ['Echo', 'backend', /labstack\/echo/], ['GORM', 'orm', /gorm\.io/],
  ['ASP.NET Core', 'backend', /Microsoft\.AspNetCore|Microsoft\.NET\.Sdk\.Web/], ['Entity Framework', 'orm', /EntityFramework/],
  ['Rails', 'backend', /^\s*gem ['"]rails['"]/m], ['Laravel', 'backend', /laravel\/framework/], ['Symfony', 'backend', /symfony\//],
];
const TEST_FW = [
  ['Jest', /["']jest["']/], ['Vitest', /["']vitest["']/], ['Mocha', /["']mocha["']/], ['Playwright', /["']@playwright\/test["']|playwright/],
  ['Cypress', /["']cypress["']/], ['JUnit', /junit/i], ['TestNG', /testng/i], ['Mockito', /mockito/i], ['pytest', /pytest/i], ['xUnit', /xunit/i], ['NUnit', /nunit/i],
  ['RSpec', /rspec/i], ['PHPUnit', /phpunit/i], ['Go test', /\bgo\.mod\b/],
];
const DB_SIGNS = [
  ['Oracle', /jdbc:oracle|ojdbc|oracledb|cx_Oracle|Oracle\.ManagedDataAccess|oracle\/oracle|image:\s*\S*oracle/i], ['PostgreSQL', /jdbc:postgresql|\bpostgres(?:ql)?:\/\/|psycopg|\bpg["']\s*:|asyncpg|npgsql|image:\s*postgres|provider\s*=\s*"postgresql"/i],
  ['MySQL/MariaDB', /jdbc:(?:mysql|mariadb)|mysql2?["']\s*:|pymysql|mysqlclient|image:\s*(?:mysql|mariadb)|provider\s*=\s*"mysql"/i], ['SQL Server', /jdbc:sqlserver|mssql|System\.Data\.SqlClient|Microsoft\.Data\.SqlClient|provider\s*=\s*"sqlserver"/i],
  ['SQLite', /sqlite|provider\s*=\s*"sqlite"/i], ['MongoDB', /mongodb(?:\+srv)?:\/\/|mongoose|pymongo|image:\s*mongo/i], ['Redis', /redis(?:s)?:\/\/|["']ioredis["']|image:\s*redis|redis-py|^\s*redis\s*=/im],
  ['H2', /jdbc:h2/i], ['Kafka', /kafka/i], ['RabbitMQ', /rabbitmq|amqp:\/\//i],
];
const CI = [['GitHub Actions', '.github/workflows'], ['GitLab CI', '.gitlab-ci.yml'], ['Jenkins', 'Jenkinsfile'], ['Azure Pipelines', 'azure-pipelines.yml'],
  ['CircleCI', '.circleci'], ['Bitbucket Pipelines', 'bitbucket-pipelines.yml'], ['Travis', '.travis.yml']];

const DB_EXT_LIST = new RegExp('\\.(' + [...DB_EXTS].map(e => e.slice(1)).join('|') + ')$', 'i');
const readHead = (p, n = 256 * 1024) => { try { const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(n); const k = fs.readSync(fd, b, 0, n, 0); fs.closeSync(fd); return b.toString('utf8', 0, k); } catch { return ''; } };
const read = (p, max = 400 * 1024) => { try { const s = fs.statSync(p); return s.size <= max ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; } };

export function assessStack(repoDir, { repoName = path.basename(repoDir), since = null } = {}) {
  const langs = new Map();
  const manifests = [];
  const manifestText = [];
  const rels = [];
  let testFiles = 0, codeFiles = 0, total = 0;
  walk(repoDir, file => {
    total++;
    const r = rel(repoDir, file);
    rels.push(r);
    const base = path.basename(file);
    const ext = path.extname(file).toLowerCase();
    const info = LANG[ext];
    if (info) {
      const cur = langs.get(info[0]) || { lang: info[0], depth: info[1], files: 0, loc: 0 };
      cur.files++;
      if (cur.files <= 4000) { try { cur.loc += (fs.readFileSync(file).toString('latin1').match(/\n/g) || []).length; } catch { /* unreadable */ } }
      langs.set(info[0], cur);
      codeFiles++;
      if (isTestFile(r)) testFiles++;
    }
    if (/^(package\.json|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|Cargo\.toml|pyproject\.toml|requirements[\w.-]*\.txt|go\.mod|Gemfile|composer\.json|[\w.-]+\.csproj|docker-compose[\w.-]*\.ya?ml|application[\w.-]*\.(ya?ml|properties)|schema\.prisma)$/i.test(base)) {
      manifests.push(r); manifestText.push(read(file));
    }
  });
  const allText = manifestText.join('\n');
  const totalLoc = [...langs.values()].reduce((a, l) => a + l.loc, 0) || 1;
  const languages = [...langs.values()].map(l => ({ ...l, pct: Math.round(1000 * l.loc / totalLoc) / 10 })).sort((a, b) => b.loc - a.loc);

  let frameworks = FRAMEWORKS.filter(([, , re]) => re.test(allText)).map(([name, kind]) => ({ name, kind }));
  if (frameworks.some(f => f.name === 'Spring Boot')) frameworks = frameworks.filter(f => f.name !== 'Spring');
  const databases = DB_SIGNS.filter(([, re]) => re.test(allText)).map(([name]) => name);
  const dbRepo = rels.some(r => DB_EXT_LIST.test(r) && !/\.sql$/i.test(r)) || rels.filter(r => /\.sql$/i.test(r)).length >= 3;
  if (rels.some(r => /\.(pks|pkb|prc|fnc)$/i.test(r)) && !databases.includes('Oracle')) databases.push('Oracle');
  const migrations = rels.filter(r => /(^|\/)(migrations?|flyway|liquibase|db\/changelog)\//i.test(r)).length;

  const testFw = TEST_FW.filter(([, re]) => re.test(allText)).map(([n]) => n);
  const ci = CI.filter(([, p]) => rels.some(r => r === p || r.startsWith(p + '/'))).map(([n]) => n);
  const infra = [];
  if (rels.some(r => /(^|\/)Dockerfile/i.test(r))) infra.push('Docker');
  if (rels.some(r => /docker-compose/i.test(r))) infra.push('Docker Compose');
  if (rels.some(r => /(^|\/)Chart\.yaml$/i.test(r))) infra.push('Helm');
  if (rels.some(r => /\.tf$/.test(r))) infra.push('Terraform');
  if (rels.some(r => /(^|\/)(k8s|kubernetes|manifests)\//i.test(r))) infra.push('Kubernetes');

  // schedulers: Control-M exports, Airflow, Quartz/@Scheduled
  const schedulers = [];
  const controlmFiles = rels.filter(r => /\.(xml|json|csv)$/i.test(r) && !/(^|\/)(package(-lock)?|tsconfig[\w.-]*|pom)\.(json|xml)$/.test(r) && !/node_modules/.test(r))
    .filter(r => { const t = readHead(path.join(repoDir, r)); return t && detectControlM(t, r); });
  if (controlmFiles.length) schedulers.push({ name: 'Control-M', evidence: controlmFiles.slice(0, 5) });
  if (rels.some(r => /(^|\/)dags\/.*\.py$/i.test(r)) || /apache-airflow/i.test(allText)) schedulers.push({ name: 'Airflow', evidence: ['dags/'] });
  if (/quartz|@EnableScheduling|spring-boot-starter-quartz/i.test(allText)) schedulers.push({ name: 'Quartz / Spring scheduling', evidence: manifests.slice(0, 2) });
  const iniFiles = rels.filter(r => /\.ini$/i.test(r));

  const coverageReports = findCoverageReports(repoDir).map(f => rel(repoDir, f));
  const hasGit = fs.existsSync(path.join(repoDir, '.git'));
  const shallow = hasGit && fs.existsSync(path.join(repoDir, '.git', 'shallow'));

  // overall shape of the repo
  const kinds = new Set(frameworks.map(f => f.kind));
  const top = languages[0] && languages[0].lang;
  let shape = 'library / tooling';
  if (dbRepo && !kinds.has('backend') && ['SQL', 'PL/SQL'].includes(top)) shape = 'database repository';
  else if (kinds.has('desktop')) shape = 'desktop application';
  else if (kinds.has('backend') && kinds.has('frontend')) shape = 'full-stack application';
  else if (kinds.has('fullstack')) shape = 'full-stack web application';
  else if (kinds.has('backend')) shape = 'backend service';
  else if (kinds.has('frontend')) shape = 'frontend application';
  else if (controlmFiles.length && languages.length <= 2 && !kinds.size) shape = 'scheduler definitions';
  else if (!languages.length && infra.length) shape = 'infrastructure';

  // recommended flags — each one has a reason the agent can relay
  const recommend = [];
  if (controlmFiles.length) recommend.push({ flag: `--controlm ${path.dirname(controlmFiles[0]) || '.'}`, why: `Control-M definitions found (${controlmFiles.length} file(s), e.g. ${controlmFiles[0]})` });
  if (iniFiles.length && controlmFiles.length) recommend.push({ flag: `--controlm ${path.dirname(iniFiles[0]) || '.'}`, why: `INI SQL libraries found (${iniFiles.length}) — jobs link to their tables/procedures` });
  if (coverageReports.length) recommend.push({ flag: `--coverage ${coverageReports[0]}`, why: `measured coverage report found (${coverageReports.length}); picked up automatically, pass a path only to use another` });
  else if (testFiles) recommend.push({ flag: '(no flag)', why: 'no coverage report found — test status stays a naming/call-graph estimate; run the suite with coverage to get measured numbers' });
  if (total > 3000) recommend.push({ flag: '--lite (automatic)', why: `${total} files — method nodes are skipped above 3000 files; use --full to keep them` });
  if (shallow) recommend.push({ flag: '--deepen', why: 'shallow clone — Timeline/Changes/authorship are empty until history is fetched' });
  if (!hasGit) recommend.push({ flag: '--no-history', why: 'not a git repository' });
  const generated = rels.filter(r => /(^|\/)(gen|generated|__generated__|\.generated)\//i.test(r) || /\.(pb\.go|pb\.cc|min\.js|designer\.cs)$/i.test(r));
  if (generated.length >= 5) recommend.push({ flag: '--exclude "**/generated/**,**/gen/**,*.pb.go,*.min.js"', why: `${generated.length} generated files add noise` });
  const fixtures = rels.filter(r => /(^|\/)(fixtures?|testdata|__snapshots__)\//i.test(r));
  if (fixtures.length >= 5) recommend.push({ flag: '--exclude "**/fixtures/**,**/testdata/**"', why: `${fixtures.length} fixture/testdata files would appear as real code` });
  if (languages.filter(l => l.depth === 'deep').length >= 2 && total > 200) recommend.push({ flag: '--engram', why: 'polyglot repo — tree-sitter AST adds precise call edges when @sentropic/engram is installed' });

  const notes = [];
  for (const l of languages.filter(x => x.depth !== 'deep' && x.pct >= 10)) notes.push(`${l.lang} (${l.pct}%) is parsed ${l.depth === 'basic' ? 'with generic rules only: files and imports, few call edges' : 'as files only'} — author flows in overlay.json`);

  return { repo: repoName, shape, files: total, codeFiles, testFiles, languages, frameworks, databases, migrations, testFrameworks: testFw, ci, infra, schedulers,
    iniSqlFiles: iniFiles.length, coverageReports, shallow, manifests: manifests.slice(0, 12), recommend, notes };
}

export function stackMarkdown(stack) {
  const L = [];
  for (const s of Object.values(stack || {})) {
    L.push(`### ${s.repo} — ${s.shape}`, '');
    L.push(`- **Languages:** ${s.languages.slice(0, 6).map(l => `${l.lang} ${l.pct}%${l.depth === 'deep' ? '' : ` (${l.depth})`}`).join(', ') || 'none detected'}`);
    if (s.frameworks.length) L.push(`- **Frameworks:** ${s.frameworks.map(f => f.name).join(', ')}`);
    if (s.databases.length) L.push(`- **Data / messaging:** ${s.databases.join(', ')}${s.migrations ? ` (${s.migrations} migration files)` : ''}`);
    if (s.schedulers.length) L.push(`- **Scheduling:** ${s.schedulers.map(x => x.name).join(', ')}`);
    L.push(`- **Tests:** ${s.testFiles} test file(s)${s.testFrameworks.length ? ' · ' + s.testFrameworks.join(', ') : ''}${s.coverageReports.length ? ` · ${s.coverageReports.length} coverage report(s)` : ' · no coverage report'}`);
    if (s.ci.length || s.infra.length) L.push(`- **Delivery:** ${[...s.ci, ...s.infra].join(', ')}`);
    for (const n of s.notes) L.push(`- ⚠ ${n}`);
    if (s.recommend.length) { L.push('- **Recommended flags:**'); for (const r of s.recommend) L.push(`  - \`${r.flag}\` — ${r.why}`); }
    L.push('');
  }
  return L.join('\n');
}
