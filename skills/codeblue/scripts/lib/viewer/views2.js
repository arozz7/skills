// ===== views (2/2): state, timeline, changes, waterfall, tests, trace, schedule and custom models (DOM-free) =====
// State machine: states as cards (initial and terminal marked), one labelled arrow per transition.
function stateModel(scope) {
  const ms = BP.nodes.filter(n => n.kind === 'fsm');
  if (!ms.length) return { empty: 'No state machines found. CodeBlue detects enums named *State / *Status / *Phase / *Stage with transitions in the code (Rust, TypeScript, Python, Java, Kotlin, C#). Author one in overlay.json (stateMachines) for flows it cannot see.' };
  const m = scope && scope.kind === 'fsm' ? scope : scope && scope.kind === 'state' && byId(scope.machine) || ms[0];
  const states = outE(m.id).filter(e => e.kind === 'defines').map(e => byId(e.to)).filter(Boolean);
  const set = new Set(states.map(s => s.id));
  const edges = edgesAmong(set, new Set(['transition']));
  const authored = /authored/.test(m.summary || '');
  const others = ms.length > 1 ? ' ' + (ms.length - 1) + ' other machine' + (ms.length > 2 ? 's' : '') + ': pick one under STATE MACHINES in the left list.' : '';
  const how = authored ? ' Authored in overlay.json.' : ' Inferred from code (assignments, match/case arms, transition tables); dynamic or config-driven changes are not visible.';
  return { kind: 'cards', layout: layeredLayout(states, edges), edges, title: 'State machine: ' + m.label, note: (edges.length ? '' : 'No transitions were found between these states. ') + 'Initial states are marked \u25B6, terminal states \u25A0.' + how + others, scopeId: m.id };
}

function timelineModel(scope) {
  let ss = BP.nodes.filter(n => n.kind === 'session' && (!scope || scope.kind !== 'repo' || n.repo === scope.label));
  if (!ss.length) return { empty: 'No git sessions in the scan window.' + (BP.meta.shallow ? ' This is a shallow clone: re-scan with --deepen.' : ' Re-scan with a longer --since.') };
  ss = ss.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const by = {}; ss.forEach(s => (by[(s.date || '?').slice(0, 7)] = by[(s.date || '?').slice(0, 7)] || []).push(s));
  const ai = ss.filter(s => s.ai).length;
  return { kind: 'cards', layout: gridLayout(Object.keys(by).sort().map(k => ({ label: k + ' \u00b7 ' + by[k].length + ' sessions', nodes: by[k] })), { w: 200, h: 54 }, 5), edges: [], title: 'Work sessions', note: ai + ' of ' + ss.length + ' sessions AI-assisted (purple).' };
}

// "AI-assisted" = a session whose commits carry an AI trailer; a file is AI-heavy when half or more of its commits do.
function aiSummary(sessions, files) {
  const as = sessions.filter(s => s.ai).length, heavy = files.filter(f => (f.facts || {}).aiShare >= 50 && (f.facts || {}).commits).length;
  return 'AI-assisted: ' + as + ' of ' + sessions.length + ' session' + (sessions.length === 1 ? '' : 's') + ', ' + heavy + ' of ' + files.length + ' changed files are mostly AI (\u{1F916} with purple ring; % = share of the file\u2019s commits). Detected from commit trailers, so unmarked AI work counts as human.';
}
function changesModel(scope) {
  const sessions = scope && scope.kind === 'session' ? [scope] : sessionsRecent(5);
  if (!sessions.length) return { empty: 'No sessions to show changes for.' };
  const files = new Map();
  sessions.forEach(s => outE(s.id).filter(e => e.kind === 'touched').forEach(e => files.set(e.to, byId(e.to))));
  const impacted = new Map();
  for (const f of files.keys()) for (const e of inE(f)) if (FLOW_KINDS.has(e.kind) && byId(e.from) && byId(e.from).kind === 'file' && !files.has(e.from)) impacted.set(e.from, byId(e.from));
  const groups = [{ label: 'SESSIONS', nodes: sessions }, { label: 'CHANGED FILES', nodes: [...files.values()].filter(Boolean) }, { label: 'IMPACTED DEPENDENTS (blast radius)', nodes: [...impacted.values()].slice(0, 40) }].filter(g => g.nodes.length);
  const set = new Set(groups.flatMap(g => g.nodes.map(n => n.id)));
  return { kind: 'cards', layout: placeColumns(groups, true), edges: edgesAmong(set, new Set([...FLOW_KINDS, 'touched'])), title: sessions.length === 1 ? 'Changes in ' + sessions[0].label : 'Changes in the last ' + sessions.length + ' sessions', note: aiSummary(sessions, [...files.values()].filter(Boolean)) };
}

function waterfallModel(scope) {
  if (!scope) scope = bestRoute(); if (!scope) return { empty: 'Pick an entry point to see its call tree.' };
  const t = callTree(scope.id, S.depth + 1, 40);
  if (!t.rows.length) return { empty: scope.label + ' has no outgoing calls in the scan.' };
  const rows = [{ n: scope, depth: 0 }, ...t.rows];
  return { kind: 'waterfall', rows, title: 'Call tree from ' + scope.label, edges: [], layout: { items: [], bands: [], width: 900, height: rows.length * 34 + 80 } };
}

function testsModel(scope) {
  let files = BP.nodes.filter(n => n.kind === 'file' && n.facts && n.facts.testStatus !== 'test');
  if (scope && scope.kind === 'comp') files = files.filter(f => f.comp === scope.id); else if (scope && scope.kind === 'repo') files = files.filter(f => repoOf(f) === scope.label);
  const cnt = { direct: 0, indirect: 0, untested: 0 }; files.forEach(f => cnt[f.facts.testStatus]++);
  const measured = BP.meta.coverage ? ' Measured coverage from ' + BP.meta.coverage.reports + ' report(s).' : ' Estimated from naming and call edges; no coverage report found.';
  const note = cnt.direct + ' tested \u00b7 ' + cnt.indirect + ' indirect \u00b7 ' + cnt.untested + ' untested.' + measured;
  if (!files.length) return { empty: 'No source files to assess in this scope.' };
  const rows = files.map(f => ({ n: f, status: f.facts.testStatus, lines: f.facts.lines || 0, used: f.facts.fanIn || 0, cov: f.facts.coverage ? f.facts.coverage.pct : null, comp: (byId(f.comp) || {}).label || '.', hot: f.facts.hotspot || 0 }));
  return { kind: 'table', rows, cnt, title: 'Test coverage', note, edges: [], tableCols: [['status', 'Status'], ['n', 'File'], ['comp', 'Component'], ['lines', 'Lines'], ['used', 'Used by'], ['cov', 'Coverage'], ['hot', 'Hotspot']] };
}

// Hop distance from `id` over an explicit edge list (components and repositories keep their own lists).
function reachOver(list, id, dir, depth) {
  const levels = new Map([[id, 0]]); let fr = [id];
  for (let d = 1; d <= depth && fr.length; d++) {
    const nx = [];
    for (const x of fr) for (const e of list) {
      const nb = dir !== 'up' && e.from === x ? e.to : dir !== 'down' && e.to === x ? e.from : null;
      if (nb && !levels.has(nb)) { levels.set(nb, d); nx.push(nb); }
    }
    fr = nx;
  }
  return levels;
}

// Impact works for every node kind: files and symbols follow call/import links, components and repositories
// follow their rolled-up links, a route is traced through the file that handles it, a session shows its changes.
function traceModel(scope) {
  if (!scope) scope = BP.nodes.filter(n => n.kind === 'file').sort((a, b) => degree(b.id) - degree(a.id))[0]; if (!scope) return { empty: 'Nothing to trace.' };
  if (scope.kind === 'session') return changesModel(scope);
  let focus = scope, lead = '';
  if (scope.kind === 'route') { const e = outE(scope.id).find(x => x.kind === 'served-by' || x.kind === 'in'); const f = e && byId(e.to); if (f) { focus = f; lead = scope.label + ' is handled in ' + f.label + '. '; } }
  const rolled = focus.kind === 'comp' ? (BP.compEdges || []) : focus.kind === 'repo' ? (BP.repoEdges || []) : null;
  const skip = d => S.dir === (d === 'up' ? 'down' : 'up');
  const walk = d => skip(d) ? new Map() : rolled ? reachOver(rolled, focus.id, d, S.depth) : reach(focus.id, d, S.depth, FLOW_KINDS);
  const up = walk('up'), down = walk('down');
  const layout = traceLayout(focus, up, down);
  const set = new Set(layout.items.map(i => i.n.id));
  const edges = rolled ? rolled.filter(e => set.has(e.from) && set.has(e.to)).map(e => ({ ...e, kind: Object.keys(e.kinds || {}).sort((a, b) => e.kinds[b] - e.kinds[a])[0] || 'call' })) : edgesAmong(set, FLOW_KINDS);
  const alone = layout.items.length <= 1;
  return { kind: 'cards', layout, edges, title: 'Impact of ' + focus.label, note: lead + (alone ? 'No links to or from ' + focus.label + ' were found by the static scan (dynamic calls, DI and config-driven wiring are not visible).' : 'Left: what uses it (breaks if it changes). Right: what it depends on.'), focus: focus.id };
}

function scheduleModel(scope) {
  let jobs = BP.nodes.filter(n => n.kind === 'job');
  if (scope && scope.kind === 'folder') jobs = jobs.filter(j => j.folder === scope.label);
  else if (scope && scope.kind === 'job') { const near = reach(scope.id, 'both', 2, new Set(['cond', 'contains'])); jobs = jobs.filter(j => near.has(j.id)); }
  if (!jobs.length) return { empty: 'No Control-M jobs. Re-scan with --controlm <folder with the exports>.' };
  const c = capNodes(jobs, 140); const set = new Set(c.nodes.map(n => n.id));
  const folders = BP.nodes.filter(n => n.kind === 'folder' && c.nodes.some(j => j.folder === n.label));
  folders.forEach(f => set.add(f.id)); const sched = byId('sched:controlm'); if (sched && !scope) set.add(sched.id);
  const targets = new Map(); c.nodes.forEach(j => outE(j.id).forEach(e => { if (['runs', 'reads', 'writes', 'call'].includes(e.kind) && targets.size < 40) targets.set(e.to, byId(e.to)); }));
  [...targets.keys()].forEach(id => set.add(id));
  const nodes = [...set].map(byId).filter(Boolean);
  const edges = edgesAmong(set, new Set(['contains', 'cond', 'runs', 'reads', 'writes', 'call']));
  return { kind: 'cards', layout: layeredLayout(nodes, edges), edges, title: 'Schedule', note: c.cut ? 'Showing 140 of ' + jobs.length + ' jobs.' : '' };
}

function customModel() {
  const d = ((BP.overlay && BP.overlay.diagrams) || []).find(x => x.id === S.id);
  if (!d) return { empty: 'Authored diagram not found.' };
  const ids = [...new Set((d.steps || []).flatMap(s => [s.node, s.to].filter(Boolean)))];
  const nodes = ids.map(byId).filter(Boolean); const set = new Set(ids);
  const edges = (d.steps || []).filter(s => s.to).map(s => ({ from: s.node, to: s.to, kind: 'step', label: s.text }));
  return { kind: 'cards', layout: layeredLayout(nodes, edges.concat(edgesAmong(set, FLOW_KINDS))), edges, title: d.title };
}
