// Digest (markdown summary of the graph), query, validate, stories/present,
// explainers, publish/serve/refresh helpers.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { trace, resolveNodes, nodeById, edgesFrom, edgesTo, outDir, BP_DIR } from './graph.mjs';
import { securityScan } from './security.mjs';
import { stackMarkdown } from './stack.mjs';
import { buildViewer } from './viewer.mjs';

export function digest(bp, { withSecurity = true, roots = [] } = {}) {
  const L = [];
  const count = k => bp.nodes.filter(n => n.kind === k).length;
  L.push(`# CodeBlue digest — ${bp.meta?.repos?.join(', ') || '?'}`, '');
  L.push(`Scanned ${new Date(bp.meta?.scannedAt || 0).toISOString().slice(0, 10)} · ${count('repo')} repo(s), ${count('comp')} components, ${count('file')} files, ${count('sym')} symbols, ${count('route')} routes, ${count('table')} tables, ${count('ext')} externals.`, '');
  if (bp.meta?.shallow) L.push('> ⚠ shallow clone detected — Timeline/Changes/authorship are empty. Run `CB scan --deepen` (or `git fetch --unshallow`) first.', '');

  if (bp.stack && Object.keys(bp.stack).length) L.push('## Stack assessment', '', stackMarkdown(bp.stack));
  const sched = bp.nodes.filter(n => n.kind === 'job');
  if (sched.length) {
    L.push('## Scheduling (Control-M)', '', `${bp.nodes.filter(n => n.kind === 'folder').length} folder(s), ${sched.length} job(s), ${bp.edges.filter(e => e.kind === 'cond').length} condition dependencies, ${bp.edges.filter(e => e.kind === 'runs').length} job→code links.`, '');
  }
  if (bp.meta?.security) L.push('## Security (summary)', '', `Grade **${bp.meta.security.grade}** (${bp.meta.security.score}/100): ${bp.meta.security.high} high, ${bp.meta.security.medium} medium, ${bp.meta.security.low} low. Run \`CB security <repo>\` for details.`, '');
  if (bp.meta?.coverage) L.push('## Measured coverage', '', `${bp.meta.coverage.files} file(s) from ${bp.meta.coverage.reports} report(s).`, '');
  if (bp.communities && bp.communities.length) {
    L.push('## Structure (communities and core abstractions)', '', ...bp.communities.slice(0, 8).map(c => `- **${c.name}** — ${c.size} files, cohesion ${c.cohesion}`), '');
    if (bp.godNodes.length) L.push('Core abstractions (most connected): ' + bp.godNodes.slice(0, 6).map(g => '`' + g.id.replace(/^file:/, '') + '` (' + g.degree + ')').join(', '), '');
    if (bp.surprising.length) L.push('Surprising connections:', ...bp.surprising.slice(0, 4).map(s => `- \`${s.from.replace(/^file:/, '')}\` → \`${s.to.replace(/^file:/, '')}\`: ${s.why}`), '');
  }
  if (bp.stateMachines && bp.stateMachines.length) L.push('## State machines', '', ...bp.stateMachines.slice(0, 8).map(m => `- **${m.name}** (${m.authored ? 'authored' : 'inferred'}) — ${m.states.length} states: ${m.states.map(s => (s.initial ? '\u25B6' : s.terminal ? '\u25A0' : '') + s.name).join(', ')}; ${m.transitions.length} transitions`), '');
  L.push('## Components', '');
  const comps = bp.nodes.filter(n => n.kind === 'comp');
  for (const c of comps.slice(0, 40)) {
    const files = bp.nodes.filter(n => n.comp === c.id).length;
    L.push(`- **${c.label}** (${c.layer || '?'}, ${files} files) — \`${c.id}\`${c.summary ? ' — ' + c.summary : ''}`);
  }
  L.push('');

  const routes = bp.nodes.filter(n => n.kind === 'route');
  if (routes.length) {
    L.push('## Entry points (routes)', '');
    for (const r of routes.slice(0, 40)) L.push(`- ${r.label} — \`${r.id}\``);
    L.push('');
  }

  const tables = bp.nodes.filter(n => n.kind === 'table');
  if (tables.length) {
    L.push('## Data model', '');
    for (const t of tables.slice(0, 40)) {
      L.push(`- **${t.label}**${t.columns ? ' (' + t.columns.map(c => c.name).join(', ') + ')' : ''}`);
    }
    L.push('');
  }

  const exts = bp.nodes.filter(n => n.kind === 'ext');
  if (exts.length) {
    L.push('## External systems', '');
    for (const e of exts.slice(0, 30)) L.push(`- ${e.label} — \`${e.id}\``);
    L.push('');
  }

  const sessions = bp.nodes.filter(n => n.kind === 'session');
  if (sessions.length) {
    const ai = sessions.filter(s => s.ai);
    L.push('## Recent work (git)', '');
    L.push(`- ${sessions.length} session(s) since ${bp.meta?.since || 'scan window'}, ${ai.length} AI-assisted (🤖).`, '');
    for (const s of sessions.slice(0, 20)) L.push(`- ${s.ai ? '🤖 ' : ''}${s.label}: ${(s.subject || '').slice(0, 70)}`);
    L.push('');
  }

  if (withSecurity && roots.length) {
    const sec = securityScan(roots, { json: true });
    L.push('## Security summary', '');
    L.push(`Grade **${sec.grade}** (${sec.score}/100) — ${sec.findings.length} finding(s): ${['high','medium','low'].map(s => `${sec.findings.filter(f => f.severity === s).length} ${s}`).join(', ')}.`, '');
    for (const f of sec.findings.filter(f => f.severity === 'high').slice(0, 15)) L.push(`- HIGH \`${f.file}:${f.line}\` ${f.what}`);
    L.push('');
  }

  L.push('## Node-id conventions', '', '`repo:<r>` · `comp:<r>/<path>` · `file:<r>/<path>` · `sym:<r>/<path>#<name>` · `route:<r>:<METHOD> <path>` · `table:<r>:<name>` · `topic:<name>` · `ext:<host>` · `session:<r>:<id>` · `job:cm:<folder>/<job>` · `ds:<vendor>:<host>/<db>`', '');
  return L.join('\n');
}

export function query(bp, term, { callers = false, callees = false, depth = 3, to = null } = {}) {
  const ids = resolveNodes(bp, term);
  if (!ids.length) return `No nodes matching "${term}".`;
  const L = [];
  for (const id of ids.slice(0, 5)) {
    const n = nodeById(bp, id);
    L.push(`## ${n.label}  (${n.kind}${n.layer ? '/' + n.layer : ''})`, `\`${id}\``, n.summary ? n.summary : '');
    if (to) {
      const r = trace(bp, id, to, { depth: Math.max(depth, 8) });
      L.push(r.found ? `Path to ${to} (${r.depth} hops):` : `No path to ${to} within ${depth} hops.`, '', ...(r.path || []).map(p => '  ' + p), '');
      continue;
    }
    if (callers || (!callees && !callers)) {
      const ins = edgesTo(bp, id);
      L.push(`**used by** (${ins.length}):`, ...ins.slice(0, depth * 4).map(e => `  ← ${e.from}${e.inferred ? ' (inferred)' : ''}`), '');
    }
    if (callees || (!callees && !callers)) {
      const outs = edgesFrom(bp, id);
      L.push(`**depends on** (${outs.length}):`, ...outs.slice(0, depth * 4).map(e => `  → ${e.to}${e.inferred ? ' (inferred)' : ''}`), '');
    }
    L.push('');
  }
  return L.join('\n');
}

// Validate overlay.json + blueprint integrity. Returns list of problems.
export function validate(bp, ov) {
  const problems = [];
  const ids = new Set(bp.nodes.map(n => n.id));
  for (const id of Object.keys(ov.summaries || {})) if (!ids.has(id)) problems.push(`overlay summary references unknown node: ${id}`);
  for (const l of ov.links || []) {
    if (!ids.has(l.from)) problems.push(`overlay link 'from' unknown: ${l.from}`);
    if (!ids.has(l.to)) problems.push(`overlay link 'to' unknown: ${l.to}`);
  }
  for (const d of ov.diagrams || []) {
    if (!d.id || !d.title) problems.push('overlay diagram missing id/title');
    for (const st of d.steps || []) {
      if (!ids.has(st.node)) problems.push(`diagram ${d.id}: step node unknown: ${st.node}`);
      if (st.to && !ids.has(st.to)) problems.push(`diagram ${d.id}: step 'to' unknown: ${st.to}`);
    }
  }
  for (const st of ov.stories || []) {
    if (!st.id || !st.title) problems.push('overlay story missing id/title');
    for (const step of st.steps || []) {
      if (!ids.has(step.node)) problems.push(`story ${st.id}: step node unknown: ${step.node}`);
    }
  }
  for (const e of bp.edges) {
    if (!ids.has(e.from)) problems.push(`edge from unknown node: ${e.from}`);
    if (!ids.has(e.to)) problems.push(`edge to unknown node: ${e.to}`);
  }
  return problems;
}

export function storyIds(bp) {
  return (bp.overlay?.stories || []).map(s => `${s.id}${s.auto ? '  (auto)' : ''}  ${s.title}`).join('\n') || '(no stories yet — author overlay.json)';
}

// One-page explainer markdown for a node (answer / comparison / diagnosis).
export function explainNode(bp, id, kind = 'answer') {
  const n = nodeById(bp, id);
  if (!n) return `Unknown node: ${id}`;
  const ins = edgesTo(bp, id).map(e => bp.nodes.find(x => x.id === e.from)).filter(Boolean);
  const outs = edgesFrom(bp, id).map(e => bp.nodes.find(x => x.id === e.to)).filter(Boolean);
  const L = [`# ${n.label} — ${kind}`, '', `\`${n.id}\` · ${n.kind}${n.layer ? ' · layer ' + n.layer : ''}`, ''];
  if (n.summary) L.push(n.summary, '');
  L.push('## What uses it', '');
  for (const u of ins.slice(0, 15)) L.push(`- ${u.label} (\`${u.kind}\`)`);
  L.push('', '## What it depends on', '');
  for (const d of outs.slice(0, 15)) L.push(`- ${d.label} (\`${d.kind}\`)`);
  if (n.columns) { L.push('', '## Columns', ''); for (const c of n.columns) L.push(`- ${c.name}: ${c.type}`); }
  L.push('', '---', 'Generated by CodeBlue. Static analysis — spot-check before relying on it.', '');
  return L.join('\n');
}

// Publish: a sanitised copy (no local paths) in <out>/.codeblue/publish or --dest, optional zip, start-here page, static-host files.
// strip: security (findings), authors (names), env (data sources, hosts).
export function publish(out, { dest, zip = false, strip = [], host = false }) {
  const src = path.join(outDir(out), BP_DIR);
  const target = path.resolve(dest || path.join(src, 'publish'));
  const bp = JSON.parse(fs.readFileSync(path.join(src, 'blueprint.json'), 'utf8'));
  // Always: never ship the machine's absolute paths.
  bp.meta.repoDirs = {};
  if (bp.meta.settings) bp.meta.settings = { since: bp.meta.settings.since, theme: bp.meta.settings.theme };
  if (strip.includes('security')) {
    bp.meta.security = null;
    bp.overlay.stories = (bp.overlay.stories || []).filter(s => s.id !== 'auto-security');
  }
  if (strip.includes('authors')) for (const n of bp.nodes) if (n.kind === 'session') { n.author = ''; n.label = n.date; }
  if (strip.includes('env')) {
    const drop = new Set(bp.nodes.filter(n => n.kind === 'ds').map(n => n.id));
    bp.nodes = bp.nodes.filter(n => !drop.has(n.id));
    bp.edges = bp.edges.filter(e => !drop.has(e.from) && !drop.has(e.to));
    for (const n of bp.nodes) if (n.kind === 'job') delete n.host;
  }
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'blueprint.json'), JSON.stringify(bp, null, 1));
  buildViewer(out, bp, { theme: bp.meta?.settings?.theme || 'dark', file: path.join(target, 'index.html') });
  for (const extra of ['overlay.json', 'explainables', 'changes']) {
    const from = path.join(src, extra);
    if (fs.existsSync(from) && !(extra === 'changes' && strip.includes('security'))) fs.cpSync(from, path.join(target, extra), { recursive: true });
  }
  fs.writeFileSync(path.join(target, 'start-here.html'), `<!doctype html><meta charset=utf8><title>CodeBlue — start here</title><body style="font:14px system-ui;padding:40px;max-width:640px"><h1>CodeBlue blueprint</h1><p>Open <a href="index.html">index.html</a> for the interactive viewer (works offline, no server needed). Raw graph: <code>blueprint.json</code>.</p><p>Keys: <b>/</b> search · <b>?</b> help · <b>t</b> theme.</p>`);
  if (host) {
    fs.writeFileSync(path.join(target, '.nojekyll'), '');
    fs.writeFileSync(path.join(target, '404.html'), '<!doctype html><meta http-equiv="refresh" content="0; url=index.html">');
    fs.writeFileSync(path.join(target, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
    fs.writeFileSync(path.join(target, 'HOSTING.md'), '# Hosting this blueprint\n\nThe folder is static: `index.html` is self-contained, all links are relative.\n\n- GitHub Pages / any static host: publish this folder as the site root (`.nojekyll` is included).\n- nginx / IIS: point a location at this folder, no rewrite rules needed.\n- `robots.txt` disallows indexing; remove it only if the blueprint is meant to be public.\n- Before hosting outside the team, re-run `CB publish --strip security,authors,env`.\n');
  }
  if (zip) {
    const zipPath = target + '.zip';
    if (process.platform === 'win32') execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${target}\\*' -DestinationPath '${zipPath}' -Force"`);
    else execSync(`cd "${target}" && zip -qr "${zipPath}" .`);
    return zipPath;
  }
  return target;
}
