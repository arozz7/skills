// Auto stories: always available, regenerated on every build (ids start with "auto-").
// Authored stories in overlay.json never use the auto- prefix.
const label = n => n.label || n.id;

function topBy(nodes, score, n) {
  return nodes.map(x => [x, score(x)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([x]) => x);
}

export function autoStories(bp, { drift = null } = {}) {
  const stories = [];
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  const degree = new Map();
  for (const e of bp.edges) { degree.set(e.to, (degree.get(e.to) || 0) + 1); }

  // 1) tour: repos -> busiest components -> entry points -> data stores
  const tour = [];
  for (const r of bp.nodes.filter(n => n.kind === 'repo').slice(0, 6)) {
    const s = bp.stack && bp.stack[r.label];
    tour.push({ node: r.id, text: `**${label(r)}**${s ? ` — ${s.shape}. ${s.languages.slice(0, 3).map(l => `${l.lang} ${l.pct}%`).join(', ')}${s.frameworks.length ? '; ' + s.frameworks.slice(0, 4).map(f => f.name).join(', ') : ''}.` : ''}` });
  }
  const comps = topBy(bp.nodes.filter(n => n.kind === 'comp'), c => bp.nodes.filter(f => f.comp === c.id).reduce((a, f) => a + (degree.get(f.id) || 0), 0), 5);
  for (const c of comps) tour.push({ node: c.id, text: `Core component \`${label(c)}\` — ${bp.nodes.filter(f => f.comp === c.id).length} files, layer **${c.layer || 'domain'}**. Most of the codebase depends on it.` });
  for (const r of bp.nodes.filter(n => n.kind === 'route').slice(0, 4)) tour.push({ node: r.id, text: `Entry point \`${label(r)}\`. Trace it to see what it touches.` });
  for (const t of topBy(bp.nodes.filter(n => n.kind === 'table'), x => degree.get(x.id) || 0, 3)) tour.push({ node: t.id, text: `Data: \`${label(t)}\` is used by ${degree.get(t.id)} code or job element(s).` });
  if (tour.length) stories.push({ id: 'auto-tour', title: 'Guided tour', auto: true, steps: tour });

  // 2) recent work (AI-assisted sessions first)
  const sessions = bp.nodes.filter(n => n.kind === 'session').sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const ai = sessions.filter(s => s.ai);
  const pick = (ai.length ? ai : sessions).slice(0, 6);
  const recent = pick.map(s => {
    const fid = (s.files || []).map(f => `file:${s.repo}/${f}`).find(id => byId.has(id));
    return { node: s.id, ...(fid ? { to: fid } : {}), text: `${s.ai ? '🤖 AI-assisted' : 'Work'} session ${s.date} by ${s.author}: ${s.subject || '(no subject)'} — ${(s.files || []).length} file(s), ${(s.commits || []).length} commit(s).` };
  });
  if (recent.length) stories.push({ id: 'auto-recent', title: 'Recent work', auto: true, steps: recent });

  // 3) security: highest-severity findings that land on a known file
  const top = (bp.meta && bp.meta.security && bp.meta.security.top) || [];
  const sec = [];
  for (const f of top) {
    const id = Object.keys(bp.meta.repoDirs || {}).map(r => `file:${r}/${f.file}`).find(x => byId.has(x));
    if (id) sec.push({ node: id, text: `**${f.severity.toUpperCase()}** — ${f.what} (line ${f.line || '–'}). Snippet is masked; verify before reporting.` });
    if (sec.length >= 8) break;
  }
  if (sec.length) stories.push({ id: 'auto-security', title: `Security review (grade ${bp.meta.security.grade})`, auto: true, steps: sec });

  // 3b) structure: communities, core abstractions, surprising links
  const struct = [];
  for (const c of (bp.communities || []).slice(0, 4)) struct.push({ node: c.top[0], text: `**${c.name}** — ${c.size} files that work together (cohesion ${c.cohesion}). Core: ${c.top.slice(0, 3).map(t => label(byId.get(t))).join(', ')}.` });
  for (const g of (bp.godNodes || []).slice(0, 3)) if (byId.get(g.id)) struct.push({ node: g.id, text: `**Core abstraction: ${label(byId.get(g.id))}** is linked to ${g.degree} other files. A change here has the widest blast radius.` });
  for (const s of (bp.surprising || []).slice(0, 2)) if (byId.get(s.from)) struct.push({ node: s.from, text: `**Surprising link:** ${label(byId.get(s.from))} reaches ${label(byId.get(s.to))}; it ${s.why}.` });
  if (struct.length >= 2) stories.push({ id: 'auto-structure', title: 'Structure: clusters and core abstractions', auto: true, steps: struct });

  // 4) drift since the previous scan (refresh only)
  if (drift && drift.steps.length) stories.push({ id: 'auto-since-last', title: 'Since the last scan', auto: true, steps: drift.steps });
  return stories;
}
