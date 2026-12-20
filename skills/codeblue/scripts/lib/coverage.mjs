// Measured test coverage: JaCoCo XML, lcov.info, Cobertura/coverage.py XML, istanbul coverage-summary.json.
// Measured numbers override the naming-convention estimate in enrich.mjs.
import fs from 'node:fs';
import path from 'node:path';

const REPORT_NAMES = /^(jacoco[\w.-]*\.xml|lcov\.info|cobertura[\w.-]*\.xml|coverage\.xml|coverage-summary\.json)$/i;
const NO_ENTER = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__']);

// Bounded search (coverage output lives in dirs the code scanner skips: target/, build/, coverage/).
export function findCoverageReports(root, maxDepth = 6) {
  const found = [];
  let visited = 0;
  (function go(dir, depth) {
    if (depth > maxDepth || visited++ > 20000) return;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!NO_ENTER.has(e.name)) go(full, depth + 1); }
      else if (REPORT_NAMES.test(e.name)) found.push(full);
    }
  })(root, 0);
  return found;
}

const pct = (covered, total) => (total ? Math.round((1000 * covered) / total) / 10 : 0);

// -> Map(path -> { covered, total })  (path as written in the report, "/"-separated)
export function parseCoverage(file) {
  const text = fs.readFileSync(file, 'utf8');
  const out = new Map();
  const put = (p, covered, total) => {
    const k = p.replace(/\\/g, '/');
    const cur = out.get(k) || { covered: 0, total: 0 };
    cur.covered += covered; cur.total += total; out.set(k, cur);
  };
  if (file.endsWith('.json')) {
    const j = JSON.parse(text);
    for (const [k, v] of Object.entries(j)) if (k !== 'total' && v && v.lines) put(k, v.lines.covered, v.lines.total);
    return out;
  }
  if (/lcov\.info$/i.test(file)) {
    for (const rec of text.split('end_of_record')) {
      const sf = (rec.match(/^SF:(.+)$/m) || [])[1];
      const lf = +((rec.match(/^LF:(\d+)/m) || [])[1] || 0);
      const lh = +((rec.match(/^LH:(\d+)/m) || [])[1] || 0);
      if (sf) put(sf.trim(), lh, lf);
    }
    return out;
  }
  if (/<report\b/.test(text) && /<sourcefile\b/.test(text)) { // JaCoCo
    for (const pk of text.matchAll(/<package name="([^"]*)">([\s\S]*?)<\/package>/g)) {
      for (const sf of pk[2].matchAll(/<sourcefile name="([^"]*)">([\s\S]*?)<\/sourcefile>/g)) {
        const c = sf[2].match(/<counter type="LINE" missed="(\d+)" covered="(\d+)"/);
        if (c) put(`${pk[1]}/${sf[1]}`, +c[2], +c[1] + +c[2]);
      }
    }
    return out;
  }
  for (const cl of text.matchAll(/<class\b[^>]*\bfilename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g)) { // Cobertura
    const lines = [...cl[2].matchAll(/<line\b[^>]*\bhits="(\d+)"/g)];
    put(cl[1], lines.filter(l => +l[1] > 0).length, lines.length);
  }
  return out;
}

// Attach measured coverage to file nodes. Returns { reports, files }.
export function applyCoverage(bp, reportFiles) {
  const entries = new Map();
  for (const f of reportFiles) {
    try { for (const [k, v] of parseCoverage(f)) { const cur = entries.get(k) || { covered: 0, total: 0 }; cur.covered += v.covered; cur.total += v.total; entries.set(k, cur); } } catch { /* unreadable report: skip */ }
  }
  if (!entries.size) return { reports: reportFiles.length, files: 0 };
  const byBase = new Map();
  for (const [k, v] of entries) { const b = k.split('/').pop(); (byBase.get(b) || byBase.set(b, []).get(b)).push([k, v]); }
  let files = 0;
  for (const n of bp.nodes) {
    if (n.kind !== 'file' || !n.facts) continue;
    const rel = n.id.split('/').slice(1).join('/');
    const cand = (byBase.get(rel.split('/').pop()) || []).find(([k]) => k === rel || rel.endsWith('/' + k) || k.endsWith('/' + rel));
    if (!cand) continue;
    const { covered, total } = cand[1];
    n.facts.coverage = { pct: pct(covered, total), covered, total, measured: true };
    if (n.facts.testStatus !== 'test') n.facts.testStatus = covered === 0 ? 'untested' : pct(covered, total) >= 50 ? 'direct' : 'indirect';
    files++;
  }
  return { reports: reportFiles.length, files };
}
