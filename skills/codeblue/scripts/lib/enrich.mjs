// Per-node facts + test-coverage mapping, computed at build time.
// Cards show: path, symbols, fan-in/out, commits + age, AI-assisted %, hotspot,
// test status (tested directly / indirectly / untested) — like the reference UI.
import path from 'node:path';

// ---------- complexity (rough static heuristic) ----------
const BRANCH_RE = /\b(if|for|while|switch|match|case|catch)\b|&&|\|\||\?\?|\?[^.]/g;
function complexity(src) { return (src.match(BRANCH_RE) || []).length; }

// ---------- test-file → source mapping (naming conventions) ----------
// FooTest.java / FooTests.java / FooIT.java -> Foo
// test_foo.py -> foo ; foo_test.py -> foo
// foo.test.ts / foo.spec.ts / foo.test.js -> foo ; __tests__/foo.ts -> foo
// foo_tests.rs (rust) -> foo.rs ; *_tests.rs -> strip _tests
export function testSourcePair(testRel, allFiles) {
  const base = testRel.split('/').pop();
  const noExt = base.replace(/\.[^.]+$/, '');
  const candidates = [
    noExt.replace(/(Tests?|IT|Specs?)$/, ''),                       // FooTest -> Foo
    noExt.replace(/^test_/, ''),                                     // test_foo -> foo
    noExt.replace(/_tests?$/, ''),                                   // foo_tests -> foo
    noExt.replace(/\.(test|spec)$/, ''),                             // foo.test -> foo
  ];
  const stem = rel => rel.replace(/\.[^.\/]+$/, '');
  const stems = new Map();
  for (const f of allFiles) {
    const b = f.split('/').pop();
    const s = stem(b);
    if (!stems.has(s)) stems.set(s, f); // first (prefer non-test dirs if scanned in order)
  }
  for (const c of candidates) {
    if (!c) continue;
    const hit = stems.get(c);
    if (hit && hit !== testRel) return hit;
  }
  // __tests__/foo.ts -> foo.ts anywhere
  const dir = testRel.split('/');
  if (dir.includes('__tests__')) {
    const name = dir[dir.length - 1].replace(/\.(test|spec)\./, '.');
    const hit = allFiles.find(f => f.endsWith('/' + name) && !f.includes('__tests__'));
    if (hit) return hit;
  }
  return null;
}

const TEST_FILE_RE = /(^|\/)(test_[^/]+|[^/]+\.(test|spec)\.[^/]+|[^/]+_tests?\.[^/]+|[^/]+Tests?\.[^/]+|[^/]+IT\.[^/]+|[^/]+_test\.[^/]+)$|(^|\/)__tests__\//i;
export const isTestFile = rel => TEST_FILE_RE.test('/' + rel);

// ---------- main enrichment ----------
export function enrichFacts(bp) {
  const files = bp.nodes.filter(n => n.kind === 'file');
  const fileRel = new Map(files.map(f => [f.id, f.id.split('/').slice(1).join('/')]));
  const allRels = [...fileRel.values()];

  // sessions that touched each file
  const sessions = bp.nodes.filter(n => n.kind === 'session');
  const touched = {}; // fileId -> [{date, ai}]
  for (const s of sessions) {
    for (const f of s.files || []) {
      const fid = `file:${s.repo}/${f.split(path.sep).join('/')}`;
      (touched[fid] ||= []).push({ date: s.date, ai: !!s.ai });
    }
  }
  // session files are relative to repo root; also match by touched edges
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  for (const e of bp.edges) {
    if (e.kind !== 'touched') continue;
    const sn = byId.get(e.from) || {};
    (touched[e.to] ||= []).push({ date: sn.date, ai: sn.ai });
  }
  // degree + symbol counts in one pass each (was a full edge/node scan per file)
  const fanInOf = new Map(), fanOutOf = new Map(), symsOf = new Map();
  for (const e of bp.edges) {
    fanInOf.set(e.to, (fanInOf.get(e.to) || 0) + 1);
    fanOutOf.set(e.from, (fanOutOf.get(e.from) || 0) + 1);
  }
  for (const n of bp.nodes) if (n.kind === 'sym' && n.file) symsOf.set(n.file, (symsOf.get(n.file) || 0) + 1);

  // test mapping: source file -> {direct: [testIds], }
  const testOf = {}; // source fileId -> test fileIds (naming-convention direct)
  const importOf = {}; // any fileId -> set of fileIds importing it
  for (const e of bp.edges) {
    if (e.kind === 'import' || e.kind === 'call' || e.kind === 'references' || e.kind === 'uses') {
      (importOf[e.to] ||= new Set()).add(e.from);
    }
  }
  for (const f of files) {
    const rel = fileRel.get(f.id);
    if (!isTestFile(rel)) continue;
    const src = testSourcePair(rel, allRels);
    if (src) {
      const repo = f.id.split('/')[0].replace('file:', '');
      const srcId = `file:${repo}/${src}`;
      (testOf[srcId] ||= []).push(f.id);
    }
  }

  // indirect tests: source reachable within 3 hops from a directly-tested file
  const indirect = {};
  const adj = {};
  for (const e of bp.edges) (adj[e.from] ||= []).push(e.to);
  for (const [srcId] of Object.entries(testOf)) {
    let frontier = [srcId];
    const seen = new Set(frontier);
    for (let d = 0; d < 3; d++) {
      const next = [];
      for (const id of frontier) for (const nb of adj[id] || []) if (!seen.has(nb)) { seen.add(nb); next.push(nb); }
      for (const id of next) (indirect[id] ||= new Set()).add(srcId);
      frontier = next;
    }
  }

  for (const f of files) {
    const rel = fileRel.get(f.id);
    const fanIn = fanInOf.get(f.id) || 0;
    const fanOut = fanOutOf.get(f.id) || 0;
    const symCount = symsOf.get(f.id) || 0;
    const t = touched[f.id] || [];
    const dates = t.map(x => x.date).filter(Boolean).sort();
    const last = dates[dates.length - 1] || null;
    const aiShare = t.length ? Math.round(100 * t.filter(x => x.ai).length / t.length) : 0;
    const directTests = testOf[f.id] || [];
    const indTests = indirect[f.id] ? [...indirect[f.id]] : [];
    const testStatus = isTestFile(rel) ? 'test'
      : directTests.length ? 'direct'
      : indTests.length ? 'indirect' : 'untested';
    f.facts = {
      lines: f.loc || 0,
      complexity: f.complexity ?? null,
      fanIn, fanOut,
      symbols: symCount,
      commits: t.length,
      lastTouched: last,
      aiShare,
      hotspot: +(t.length * (fanIn + fanOut) / 100).toFixed(2),
      testStatus,
      testsDirect: directTests,
      testsIndirect: indTests.slice(0, 5),
    };
  }

  // complexity needs file content — done by caller via readSrc hook
  return { testOf, enrich: files };
}

// Rust (and similar) keep unit tests inside the source file: #[cfg(test)] mod tests / #[test].
const INLINE_TEST = /#\[cfg\(test\)\]|#\[(?:tokio::)?test\b/;
export function withInlineTests(bp, readSrc) {
  let n = 0;
  for (const f of bp.nodes) {
    if (f.kind !== 'file' || !f.facts || !/\.rs$/.test(f.id) || f.facts.testStatus === 'direct' || f.facts.testStatus === 'test') continue;
    const src = readSrc(f);
    if (src && INLINE_TEST.test(src)) { f.facts.testStatus = 'direct'; f.facts.inlineTests = true; n++; }
  }
  return n;
}

// Caller supplies a file-content reader (kept out so this module stays pure).
export function withComplexity(bp, readSrc) {
  for (const f of bp.nodes) {
    if (f.kind !== 'file' || !f.facts) continue;
    const src = readSrc(f);
    if (src != null) f.facts.complexity = complexity(src);
  }
}

// Per-method coverage: for symbols inside directly-tested files, check whether the
// symbol name appears in the test sources. Marked sym.facts.test = covered|not-covered.
export function withMethodTests(bp, readSrc) {
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  let covered = 0, total = 0;
  for (const s of bp.nodes) {
    if (s.kind !== 'sym' || !s.file) continue;
    const f = byId.get(s.file);
    if (!f || !f.facts || !f.facts.testsDirect || !f.facts.testsDirect.length) continue;
    total++;
    let src = '';
    for (const t of f.facts.testsDirect) src += readSrc({ id: t }) || '';
    if (!src) continue;
    const hit = src.includes(s.label) || src.includes(String(s.label || '').replace(/[^A-Za-z0-9_]/g, '_'));
    s.facts = Object.assign({}, s.facts, { test: hit ? 'covered' : 'not-covered' });
    if (hit) covered++;
  }
  return { total, covered };
}

export function agoLabel(dateStr, now = new Date()) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const days = Math.round((now - d) / 86400000);
  if (days <= 0) return 'today';
  if (days < 30) return days + 'd ago';
  if (days < 365) return Math.round(days / 30) + 'mo ago';
  return Math.round(days / 365) + 'y ago';
}