// Regex-based static scanner. Languages: JS/TS, Python, Java, Kotlin, C#, Go,
// Ruby, PHP, SQL/Prisma/proto/GraphQL/OpenAPI/compose/k8s/Terraform.
// Deliberately regex-based (no AST deps): calls resolved through imports and
// same-package symbols; unmatched edges are marked inferred where we guess.
import fs from 'node:fs';
import path from 'node:path';
import { ids } from './graph.mjs';
import { makeMatcher } from './glob.mjs';
import { DB_EXTS, scanDb, resolvePlsqlCalls, dbRefsOf, sqlTables } from './dbscan.mjs';

export const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', 'out', 'obj',
  '.next', '.nuxt', 'vendor', 'coverage', '__pycache__', '.venv', 'venv',
  '.idea', '.vscode', '.codeblue', 'test-results', 'playwright-report',
]);

const LANGS = {
  '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'js', '.ts': 'ts', '.tsx': 'tsx',
  '.py': 'py', '.java': 'java', '.kt': 'kotlin', '.cs': 'csharp', '.go': 'go', '.rs': 'rust',
  '.rb': 'ruby', '.php': 'php', '.swift': 'swift', '.c': 'c', '.cpp': 'cpp', '.h': 'c',
  '.sql': 'sql', '.prisma': 'prisma', '.proto': 'proto', '.graphql': 'graphql', '.gql': 'graphql',
  '.yml': 'yaml', '.yaml': 'yaml', '.json': 'json', '.tf': 'tf',
  '.scala': 'scala', '.tab': 'sql', '.pks': 'sql', '.pkb': 'sql', '.prc': 'sql', '.fnc': 'sql', '.vw': 'sql', '.trg': 'sql',
  '.cnt': 'sql', '.alt': 'sql', '.per': 'sql', '.pls': 'sql', '.pck': 'sql', '.plb': 'sql', '.tps': 'sql', '.tpb': 'sql', '.seq': 'sql',
  '.syn': 'sql', '.idx': 'sql', '.con': 'sql', '.pkg': 'sql',
  '.sh': 'shell', '.ksh': 'shell', '.bash': 'shell', '.bat': 'shell', '.cmd': 'shell', '.ps1': 'shell',  // scheduled scripts: file nodes only
};
const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.java', '.kt', '.cs', '.go', '.rs', '.rb', '.php', '.swift', '.c', '.cpp', '.h', '.sql', '.prisma', '.proto', '.graphql', '.gql']);

const LAYER_HINTS = [
  [/\/(ui|web|frontend|pages|components?|views?|screens?)\//i, 'ui'],
  [/\/(api|routes?|controllers?|endpoints?|handlers?)\//i, 'api'],
  [/\/(domain|service|core|business|usecases?)\//i, 'domain'],
  [/\/(integration|clients?|adapters?|gateways?|repositories?|repos?)\//i, 'integration'],
  [/\/(data|db|database|persistence|dao|models?)\//i, 'data'],
  [/\/(shared|common|util|lib|helpers?)\//i, 'shared'],
  [/\/(infra|config|ops|deploy|k8s|terraform)\//i, 'infra'],
];

export function layerOf(relPath) {
  const p = '/' + relPath.replace(/\\/g, '/');
  for (const [re, layer] of LAYER_HINTS) if (re.test(p)) return layer;
  return 'domain';
}

// skip(relPath) -> true drops a file or a whole directory (used for --exclude).
export function walk(dir, onFile, skip = null, root = dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') && ent.name !== '.github') continue;
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (skip && skip(rel(root, full))) continue;
    if (ent.isDirectory()) walk(full, onFile, skip, root);
    else if (ent.isFile()) onFile(full);
  }
}

export function rel(repoDir, file) {
  return path.relative(repoDir, file).split(path.sep).join('/');
}

// ---------- per-language extraction ----------
function extractJs(src) {
  const imports = [...src.matchAll(/(?:import\s[^'"]*from\s*|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g)].map(m => m[1]);
  const exports = [...src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const)\s+(\w+)/g)].map(m => m[1]);
  const symbols = [
    ...[...src.matchAll(/(?:function|class)\s+(\w+)/g)].map(m => m[1]),
    ...exports,
  ];
  const routes = [...src.matchAll(/(?:app|router|server)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)]
    .map(m => ({ method: m[1].toUpperCase(), path: m[2] }));
  const calls = [...src.matchAll(/(\w+)\s*\(/g)].map(m => m[1]);
  const urls = [...src.matchAll(/https?:\/\/([\w.-]+)/g)].map(m => m[1]);
  return { imports, symbols: [...new Set(symbols)], routes, calls, urls };
}

function extractPy(src) {
  const imports = [...src.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)].map(m => m[1] || m[2]);
  const symbols = [...src.matchAll(/^(?:async\s+)?def\s+(\w+)|^class\s+(\w+)/gm)].map(m => m[1] || m[2]);
  const routes = [...src.matchAll(/@app\.route\(\s*['"]([^'"]+)['"](?:.*methods\s*=\s*\[([^\]]+)\])?/g)]
    .map(m => ({ method: (m[2] || 'GET').replace(/['"]/g, '').trim(), path: m[1] }));
  const calls = [...src.matchAll(/(\w+)\s*\(/g)].map(m => m[1]);
  const urls = [...src.matchAll(/https?:\/\/([\w.-]+)/g)].map(m => m[1]);
  return { imports, symbols: [...new Set(symbols)], routes, calls, urls };
}

function extractJava(src) {
  const imports = [...src.matchAll(/^import\s+(?:static\s+)?([\w.]+)(?:\.\*)?\s*;/gm)].map(m => m[1]);
  const symbols = [...src.matchAll(/(?:class|interface|enum|record)\s+(\w+)/g)].map(m => m[1]);
  const methods = [...src.matchAll(/(?:public|protected|private)?\s*(?:static\s+)?[\w<>\[\], ]+\s+(\w+)\s*\(/g)].map(m => m[1]);
  const base = (src.match(/@RequestMapping\(\s*(?:value\s*=\s*|path\s*=\s*)?["']([^"']+)["']\s*\)\s*(?:public\s+)?(?:class|interface)/) || [])[1] || '';
  const routes = [...src.matchAll(/@(Get|Post|Put|Patch|Delete|Request)Mapping(?:\(\s*(?:(?:value|path)\s*=\s*)?["']([^"']*)["'][^)]*\))?/g)]
    .filter(m => !(m[1] === 'Request' && /\n?\s*(?:public\s+)?(?:class|interface)\b/.test(src.slice(m.index + m[0].length, m.index + m[0].length + 60))))
    .map(m => ({ method: m[1] === 'Request' ? 'ANY' : m[1].toUpperCase(), path: (base + (m[2] || '')).replace(/\/{2,}/g, '/') || '/' }));
  const calls = [...src.matchAll(/(\w+)\s*\(/g)].map(m => m[1]);
  const urls = [...src.matchAll(/https?:\/\/([\w.-]+)/g)].map(m => m[1]);
  return { imports, symbols: [...new Set([...symbols, ...methods])], routes, calls, urls };
}

function extractRust(src) {
  const imports = [...src.matchAll(/^\s*(?:pub\s+)?use\s+([\w:<>]+)(?:\s*;|\s*\{|\s*as\s)/gm)].map(m => m[1]);
  const mods = [...src.matchAll(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm)].map(m => m[1]);
  const symbols = [
    ...[...src.matchAll(/^\s*(?:pub(\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/gm)].map(m => m[2]),
    ...[...src.matchAll(/^\s*(?:pub(\([^)]*\))?\s+)?(?:struct|enum|trait|type)\s+(\w+)/gm)].map(m => m[2]),
  ];
  // axum/actix routes: .route("/path", get(handler)) / #[get("/path")]
  const routes = [
    ...[...src.matchAll(/\.route\(\s*"([^"]+)"\s*,\s*(?:(get|post|put|patch|delete)\s*\(|(\w+)::)/g)].map(m => ({ method: (m[2] || m[3] || 'ANY').toUpperCase(), path: m[1] })),
    ...[...src.matchAll(/#\[(get|post|put|patch|delete)\(\s*"([^"]+)"\s*\)\]/gi)].map(m => ({ method: m[1].toUpperCase(), path: m[2] })),
  ];
  const calls = [...src.matchAll(/(\w+)\s*\(/g)].map(m => m[1]);
  const urls = [...src.matchAll(/https?:\/\/([\w.-]+)/g)].map(m => m[1]);
  return { imports: [...new Set([...imports, ...mods])], symbols: [...new Set(symbols)], routes, calls, urls };
}

function extractPrisma(src) {
  const models = [...src.matchAll(/model\s+(\w+)\s*\{([^}]*)\}/g)].map(m => ({
    name: m[1],
    columns: [...m[2].matchAll(/^\s*(\w+)\s+([\w.]+)(\[\])?(\?)?/gm)].map(c => ({ name: c[1], type: c[2] })),
  }));
  return { models };
}

// ---------- main scan ----------
export function scanRepo(repoDir, { repoName, lite = false, exclude = [] } = {}) {
  const repo = repoName || path.basename(repoDir);
  const nodes = [];
  const edges = [];
  const files = {};
  const nodeById = new Map();  // O(1) de-duplication: large repos made the old linear find() quadratic
  const edgeKeys = new Set();
  // A later mention can enrich an earlier node (e.g. a table first seen in a query, later defined with columns).
  const addNode = n => {
    const cur = nodeById.get(n.id);
    if (!cur) { nodeById.set(n.id, n); nodes.push(n); return; }
    for (const [k, v] of Object.entries(n)) {
      if (Array.isArray(v) && Array.isArray(cur[k])) cur[k] = [...cur[k], ...v];
      else if (cur[k] === undefined || cur[k] === null || (Array.isArray(cur[k]) && !cur[k].length)) cur[k] = v;
    }
  };
  const dbRefs = {};
  const dbCtx = { procByName: new Map(), pendingCalls: [] };
  const addEdge = (from, to, kind, inferred = false) => {
    const key = `${from}\u0000${to}\u0000${kind}`;
    if (from !== to && !edgeKeys.has(key)) { edgeKeys.add(key); edges.push({ from, to, kind, inferred }); }
  };
  const skip = exclude.length ? makeMatcher(exclude) : null;

  addNode({ id: ids.repo(repo), kind: 'repo', label: repo });

  walk(repoDir, file => {
    const ext = path.extname(file).toLowerCase();
    const relPath = rel(repoDir, file);
    const lang = LANGS[ext];
    if (!lang) {
      if (ext === '.yml' || ext === '.yaml') scanYaml(file, relPath, repo, addNode, addEdge);
      else if (ext === '.xml') scanMapperXml(file, relPath, repo, addNode, dbRefs);
      return;
    }
    let src;
    try { src = fs.readFileSync(file, 'utf8'); } catch { return; }
    if (src.length > 512 * 1024) return; // skip generated monsters

    const fileId = ids.file(repo, relPath);
    const comp = compOf(relPath, repo);
    addNode({ id: comp.id, kind: 'comp', label: comp.label, layer: comp.layer, repo });
    addNode({ id: fileId, kind: 'file', label: path.basename(file), layer: comp.layer, comp: comp.id, loc: src.split('\n').length });
    addEdge(fileId, comp.id, 'inside');

    if (ext === '.prisma') {
      for (const m of extractPrisma(src).models) {
        const tid = ids.table(repo, m.name);
        addNode({ id: tid, kind: 'table', label: m.name, repo, columns: m.columns });
        addEdge(fileId, tid, 'defines');
      }
      return;
    }
    if (DB_EXTS.has(ext)) {
      scanDb(src, relPath, repo, fileId, addNode, addEdge, dbCtx);
      const t = sqlTables(src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' '));
      for (const [list, kind] of [[t.reads, 'reads'], [t.writes, 'writes']]) for (const name of list) {
        const tid = ids.table(repo, name);
        addNode({ id: tid, kind: 'table', label: name, repo });
        addEdge(fileId, tid, kind);
      }
      return;
    }

    const ex = lang === 'py' ? extractPy(src)
      : ['java', 'kotlin', 'cs'].includes(lang) ? extractJava(src)
      : lang === 'rust' ? extractRust(src)
      : lang === 'shell' ? { imports: [], symbols: [], routes: [], calls: [], urls: [...src.matchAll(/https?:\/\/([\w.-]+)/g)].map(m => m[1]) }
      : lang === 'sql' ? { tables: [] }
      : extractJs(src);

    files[relPath] = ex;
    const refs = dbRefsOf(src, relPath);
    if (refs.reads.length || refs.writes.length || refs.defines.length || refs.procs.length || refs.ds.length) dbRefs[fileId] = refs;

    if (!lite) {
      for (const s of ex.symbols || []) {
        addNode({ id: ids.sym(repo, relPath, s), kind: 'sym', label: s, file: fileId, repo });
        addEdge(ids.sym(repo, relPath, s), fileId, 'in');
      }
    }
    for (const r of ex.routes || []) {
      const rid = ids.route(repo, r.method, r.path);
      addNode({ id: rid, kind: 'route', label: `${r.method} ${r.path}`, file: fileId, repo });
      addEdge(rid, fileId, 'served-by');
    }
    for (const host of ex.urls || []) {
      if (isPlaceholderHost(host)) continue; // test fixtures / docs examples are not real externals
      const eid = ids.ext(host);
      addNode({ id: eid, kind: 'ext', label: host, repo });
      addEdge(fileId, eid, 'http');
    }
    for (const imp of ex.imports || []) {
      const target = resolveImport(imp, relPath, repoDir, repo);
      if (target) addEdge(fileId, target, 'import');
      else if (lang === 'rust') {
        // crate::/super:: module paths → in-repo .rs file; external crates → pkg:cargo nodes.
        const rt = resolveRustImport(imp, relPath, repoDir, repo);
        if (rt) addEdge(fileId, rt, 'import');
        else {
          const crateName = imp.split('::')[0];
          if (!['crate', 'super', 'self', 'std', 'core', 'alloc'].includes(crateName)) {
            addNode({ id: ids.pkg('cargo', crateName), kind: 'pkg', label: crateName });
            addEdge(fileId, ids.pkg('cargo', crateName), 'import');
          }
        }
      } else if (!imp.startsWith('.') && !imp.startsWith('/')) {
        const eco = lang === 'py' ? 'py' : 'npm';
        const pkg = imp.split('/')[0].split('.')[0];
        addNode({ id: ids.pkg(eco, pkg), kind: 'pkg', label: pkg });
        addEdge(fileId, ids.pkg(eco, pkg), 'import');
      }
    }
  }, skip);

  resolvePlsqlCalls(dbCtx, addEdge);

  // Cross-file call resolution: symbol nodes matched by name (inferred when ambiguous).
  if (!lite) {
    const symByName = Object.create(null); // no prototype: a call named "constructor" or "toString" must not match
    for (const n of nodes) if (n.kind === 'sym') (symByName[n.label] ||= []).push(n.id);
    for (const [relPath, ex] of Object.entries(files)) {
      const fileId = ids.file(repo, relPath);
      for (const call of new Set(ex.calls || [])) {
        const targets = symByName[call];
        if (!targets) continue;
        const sameFile = targets.filter(t => t.startsWith(`sym:${repo}/${relPath}#`));
        if (sameFile.length) addEdge(fileId, sameFile[0], 'call');
        else if (targets.length === 1) addEdge(fileId, targets[0], 'call', true);
      }
    }
  }
  return { repo, nodes, edges, dbRefs };
}

// Test fixtures / docs examples that are not real external systems.
function isPlaceholderHost(host) {
  if (!host.includes('.')) return true; // "api", "backend": a service alias or a truncated URL, not a host
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|game\.test|example\.(com|invalid|test)|.*\.example\.(com|invalid)|placeholder|your[-.].*)$/i.test(host)
    || /^\d{1,3}(\.\d{1,3}){3}$/.test(host); // bare IPs are env configs, not externals
}

function compOf(relPath, repo) {
  const parts = relPath.split('/');
  const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
  return { id: ids.comp(repo, dir), label: dir === '.' ? '.' : dir, layer: layerOf(relPath) };
}

function resolveRustImport(imp, fromRel, repoDir, repo) {
  // crate::a::b / super::x → src/a/b.rs | src/a/b/mod.rs (or sibling of current module)
  if (!/^(crate|super|self)::|^\w+::/.test(imp)) return null;
  const parts = imp.split('::').filter(p => p !== 'crate' && p !== 'super' && p !== 'self');
  if (!parts.length) return null;
  const base = imp.startsWith('super::') || imp.startsWith('self::')
    ? path.join(path.dirname(fromRel), ...parts)
    : path.join('src', ...parts);
  const norm = base.split(path.sep).join('/');
  for (const cand of [norm + '.rs', norm + '/mod.rs']) {
    if (fs.existsSync(path.join(repoDir, cand))) return ids.file(repo, cand);
  }
  return null;
}

function resolveImport(imp, fromRel, repoDir, repo) {
  if (!imp.startsWith('.') && !imp.startsWith('/')) return null;
  const base = imp.startsWith('/') ? imp.slice(1) : path.join(path.dirname(fromRel), imp);
  const norm = base.split(path.sep).join('/');
  for (const cand of [norm, norm + '.ts', norm + '.tsx', norm + '.js', norm + '.jsx', norm + '.py',
    norm + '/index.ts', norm + '/index.js', norm + '/index.tsx', norm + '/__init__.py']) {
    if (fs.existsSync(path.join(repoDir, cand))) return ids.file(repo, cand);
  }
  return null;
}

function scanYaml(file, relPath, repo, addNode, addEdge) {
  let src; try { src = fs.readFileSync(file, 'utf8'); } catch { return; }
  if (/k8s|kind:|apiVersion:/i.test(src)) {
    const kinds = [...src.matchAll(/^kind:\s*(\w+)/gm)].map(m => m[1]);
    for (const k of kinds) addNode({ id: ids.ext(`k8s:${k}`), kind: 'ext', label: `k8s ${k}` });
  }
  if (/image:\s*\S+/i.test(src)) {
    for (const m of src.matchAll(/image:\s*([\w./-]+?)(?::[\w.-]+)?\s*$/gm))
      addNode({ id: ids.ext(m[1]), kind: 'ext', label: m[1] });
  }
  addNode({ id: ids.file(repo, relPath), kind: 'file', label: path.basename(file), comp: null, repo });
}
// MyBatis-style mapper XML: SQL statements inside <select|insert|update|delete>.
function scanMapperXml(file, relPath, repo, addNode, dbRefs) {
  let src; try { src = fs.readFileSync(file, 'utf8'); } catch { return; }
  if (!/<mapper\b/.test(src) || src.length > 512 * 1024) return;
  const fileId = ids.file(repo, relPath);
  addNode({ id: fileId, kind: 'file', label: path.basename(file), comp: null, repo, loc: src.split('\n').length });
  const refs = dbRefsOf(src, relPath);
  if (refs.reads.length || refs.writes.length || refs.procs.length) dbRefs[fileId] = refs;
}
