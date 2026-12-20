// Blueprint loading, overlay merge, id helpers, graph traversal.
import fs from 'node:fs';
import path from 'node:path';

export const BP_DIR = '.codeblue';

export function outDir(out) {
  return path.resolve(out || process.cwd());
}
export function bpPath(out) { return path.join(outDir(out), BP_DIR, 'blueprint.json'); }
export function overlayPath(out) { return path.join(outDir(out), BP_DIR, 'overlay.json'); }
export function viewerPath(out) { return path.join(outDir(out), BP_DIR, 'index.html'); }

export function loadBlueprint(out) {
  const p = bpPath(out);
  if (!fs.existsSync(p)) throw new Error(`No blueprint at ${p}. Run 'CB scan' first.`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
export function saveBlueprint(out, bp) {
  const p = bpPath(out);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(bp, null, 1));
}
export function loadOverlay(out) {
  const p = overlayPath(out);
  if (!fs.existsSync(p)) return { summaries: {}, diagrams: [], stories: [], links: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// Merge assistant-authored overlay.json into the scanned blueprint (idempotent).
export function mergeOverlay(bp, ov) {
  bp.overlay = bp.overlay || {};
  bp.overlay.summaries = ov.summaries || {};
  bp.overlay.diagrams = ov.diagrams || [];
  bp.overlay.stories = ov.stories || [];
  bp.overlay.stateMachines = ov.stateMachines || [];
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  for (const [id, text] of Object.entries(ov.summaries || {})) {
    const n = byId.get(id);
    if (n) n.summary = text;
  }
  const have = new Set(bp.edges.map(e => `${e.from}\u0000${e.to}\u0000${e.kind}`));
  for (const l of ov.links || []) {
    const kind = l.kind || 'link';
    const key = `${l.from}\u0000${l.to}\u0000${kind}`;
    if (have.has(key)) continue; // idempotent: rebuilding must not duplicate overlay links
    have.add(key);
    bp.edges.push({ from: l.from, to: l.to, kind, note: l.note || '', inferred: false });
  }
  return bp;
}

// ---- id conventions (see references/blueprint-schema.md) ----
export const ids = {
  repo: r => `repo:${r}`,
  comp: (r, p) => `comp:${r}/${p}`,
  file: (r, p) => `file:${r}/${p}`,
  sym: (r, p, name) => `sym:${r}/${p}#${name}`,
  route: (r, method, p) => `route:${r}:${method} ${p}`,
  table: (r, name) => `table:${r}:${name}`,
  topic: name => `topic:${name}`,
  pkg: (eco, name) => `pkg:${eco}:${name}`,
  ext: host => `ext:${host}`,
  session: (r, id) => `session:${r}:${id}`,
  commit: (r, sha) => `commit:${r}:${sha}`,
};

const norm = s => (s || '').toLowerCase();

// Resolve a query to node ids: exact id, then fuzzy on label/path.
export function resolveNodes(bp, query) {
  const q = norm(query);
  const exact = bp.nodes.filter(n => n.id === query);
  if (exact.length) return exact.map(n => n.id);
  const hits = bp.nodes.filter(n => norm(n.label).includes(q) || norm(n.id).includes(q));
  return hits.slice(0, 20).map(n => n.id);
}

export function edgesFrom(bp, id) { return bp.edges.filter(e => e.from === id); }
export function edgesTo(bp, id) { return bp.edges.filter(e => e.to === id); }

// Breadth-first traversal. direction: 'callers' (incoming), 'callees' (outgoing), 'both'.
export function trace(bp, from, to, { direction = 'both', depth = 5 } = {}) {
  const adj = id => {
    if (direction === 'callers') return edgesTo(bp, id).map(e => e.from);
    if (direction === 'callees') return edgesFrom(bp, id).map(e => e.to);
    return [...edgesFrom(bp, id).map(e => e.to), ...edgesTo(bp, id).map(e => e.from)];
  };
  const prev = new Map([[from, null]]);
  let frontier = [from];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next = [];
    for (const id of frontier) {
      for (const nb of adj(id)) {
        if (!prev.has(nb)) { prev.set(nb, id); next.push(nb); }
      }
    }
    if (to && prev.has(to)) {
      const pathIds = [to];
      while (prev.get(pathIds[0])) pathIds.unshift(prev.get(pathIds[0]));
      return { found: true, path: pathIds, depth: pathIds.length - 1 };
    }
    frontier = next;
  }
  return { found: false, visited: [...prev.keys()], depth };
}

export function nodeById(bp, id) { return bp.nodes.find(n => n.id === id); }

// Security redaction: keep first 4 chars, mask the rest (never reveals the tail of a secret).
export function redact(s) {
  if (s.length <= 8) return '*'.repeat(s.length);
  return s.slice(0, 4) + '***';
}

export function severityRank(s) { return { high: 3, medium: 2, low: 1 }[s] || 0; }

// 100 = clean. High -15, medium -5, low -1 (each rule+file counts once so one noisy file cannot sink the grade).
export function scoreOf(findings) {
  const seen = new Set();
  let penalty = 0;
  for (const f of findings) {
    const key = `${f.rule}|${f.file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    penalty += { high: 15, medium: 5, low: 1 }[f.severity] || 0;
  }
  return Math.max(0, 100 - penalty);
}

export function grade(findings) {
  const s = scoreOf(findings);
  return s >= 90 ? 'A' : s >= 75 ? 'B' : s >= 60 ? 'C' : s >= 40 ? 'D' : 'F';
}
