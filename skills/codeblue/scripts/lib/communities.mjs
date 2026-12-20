// Communities, core abstractions ("god nodes") and surprising connections, computed from the blueprint graph.
// Same ideas as engram/graphify's report (Louvain communities, god nodes, surprising connections), but deterministic,
// zero-dependency and available with or without engram. Engram's richer AST edges make the result better.
const LINK_KINDS = new Set(['import', 'call', 'uses', 'extends', 'references', 'reads', 'writes', 'http', 'runs', 'cond', 'fk']);
const GENERIC = new Set(['src', 'lib', 'app', 'main', 'index', 'mod', 'init', '__init__', 'utils', 'common', 'core']);

function fileOf(bp, id, byId) { const n = byId.get(id); if (!n) return null; return n.kind === 'file' ? n.id : n.file && byId.has(n.file) ? n.file : null; }

// Weighted undirected graph between files.
function fileGraph(bp, byId) {
  const w = new Map(), adj = new Map();
  const add = (a, b, x) => { const k = a < b ? a + '\u0000' + b : b + '\u0000' + a; w.set(k, (w.get(k) || 0) + x); for (const [p, q] of [[a, b], [b, a]]) { if (!adj.has(p)) adj.set(p, new Map()); adj.get(p).set(q, (adj.get(p).get(q) || 0) + x); } };
  for (const e of bp.edges) {
    if (!LINK_KINDS.has(e.kind)) continue;
    const a = fileOf(bp, e.from, byId), b = fileOf(bp, e.to, byId);
    if (a && b && a !== b) add(a, b, e.inferred ? 0.5 : 1);
  }
  return { w, adj };
}

// Louvain phase 1 (greedy modularity): each file starts alone and moves to the neighbouring community that raises
// modularity most, repeated until nothing moves. Fixed visiting order, so the same repo always gives the same result.
function propagate(adj) {
  const ids = [...adj.keys()].sort(), label = new Map(ids.map(i => [i, i]));
  const k = new Map(ids.map(i => [i, [...adj.get(i).values()].reduce((a, b) => a + b, 0)]));
  const m2 = [...k.values()].reduce((a, b) => a + b, 0) || 1;
  const tot = new Map(ids.map(i => [i, k.get(i)]));
  for (let round = 0; round < 30; round++) {
    let moved = 0;
    for (const id of ids) {
      const cur = label.get(id), links = new Map();
      for (const [nb, x] of adj.get(id)) { if (nb === id) continue; links.set(label.get(nb), (links.get(label.get(nb)) || 0) + x); }
      tot.set(cur, tot.get(cur) - k.get(id));
      let best = cur, bestGain = (links.get(cur) || 0) - tot.get(cur) * k.get(id) / m2;
      for (const [c, kin] of [...links].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { const gain = kin - tot.get(c) * k.get(id) / m2; if (gain > bestGain + 1e-9) { best = c; bestGain = gain; } }
      tot.set(best, (tot.get(best) || 0) + k.get(id));
      if (best !== cur) { label.set(id, best); moved++; }
    }
    if (!moved) break;
  }
  return label;
}

function nameOf(bp, files, byId, degree) {
  const dirs = new Map();
  for (const f of files) { const parts = f.split('/').slice(1, -1).filter(p => !GENERIC.has(p.toLowerCase())); const d = parts.slice(-2).join('/') || parts[0]; if (d) dirs.set(d, (dirs.get(d) || 0) + 1); }
  const top = [...dirs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const hub = files.slice().sort((a, b) => (degree.get(b) || 0) - (degree.get(a) || 0) || a.localeCompare(b))[0];
  const hubName = byId.get(hub).label.replace(/\.[a-z0-9]+$/i, '');
  return top && top[1] >= files.length / 2 ? top[0] + ' \u00b7 ' + hubName : hubName + ' cluster';
}

export function detectCommunities(bp) {
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  const { w, adj } = fileGraph(bp, byId);
  for (const n of bp.nodes) delete n.community;
  const degree = new Map([...adj].map(([id, m]) => [id, [...m.values()].reduce((a, b) => a + b, 0)]));
  const label = propagate(adj), groups = new Map();
  for (const [id, l] of label) (groups.get(l) || groups.set(l, []).get(l)).push(id);
  const real = [...groups.values()].filter(g => g.length >= 3).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  const communities = real.map((files, i) => {
    const set = new Set(files); let inner = 0, total = 0;
    for (const f of files) for (const [nb, x] of adj.get(f)) { total += x; if (set.has(nb)) inner += x; }
    return { id: i, name: nameOf(bp, files, byId, degree), size: files.length, cohesion: total ? +(inner / total).toFixed(2) : 0, top: files.slice().sort((a, b) => degree.get(b) - degree.get(a) || a.localeCompare(b)).slice(0, 5), files };
  });
  const of = new Map(); communities.forEach(c => c.files.forEach(f => of.set(f, c.id)));
  for (const n of bp.nodes) { const f = fileOf(bp, n.id, byId); if (f && of.has(f)) n.community = of.get(f); }

  // core abstractions: the most connected source files (by any link kind, counted once per neighbour)
  const nodeDeg = new Map();
  for (const e of bp.edges) if (LINK_KINDS.has(e.kind) && e.from !== e.to) for (const id of [e.from, e.to]) { const n = byId.get(id); if (n && n.kind === 'file' && !(n.facts && n.facts.testStatus === 'test')) nodeDeg.set(id, (nodeDeg.get(id) || 0) + 1); }
  const godNodes = [...nodeDeg].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([id, d]) => ({ id, degree: d }));

  // surprising connections: links between two communities that are otherwise barely connected
  const pair = new Map(), edgesBetween = [];
  for (const [k, x] of w) { const [a, b] = k.split('\u0000'), ca = of.get(a), cb = of.get(b); if (ca == null || cb == null || ca === cb) continue; const pk = Math.min(ca, cb) + ':' + Math.max(ca, cb); pair.set(pk, (pair.get(pk) || 0) + 1); edgesBetween.push({ a, b, ca, cb, pk, x }); }
  const surprising = edgesBetween.filter(e => pair.get(e.pk) <= 2).sort((p, q) => (communities[p.ca].size + communities[p.cb].size) - (communities[q.ca].size + communities[q.cb].size) || p.a.localeCompare(q.a)).slice(0, 8)
    .map(e => ({ from: e.a, to: e.b, why: `links "${communities[e.ca].name}" to "${communities[e.cb].name}", which are otherwise almost unconnected` }));

  bp.communities = communities.map(({ files, ...c }) => ({ ...c, files: files.length }));
  bp.godNodes = godNodes; bp.surprising = surprising;
  return bp.communities.length;
}
