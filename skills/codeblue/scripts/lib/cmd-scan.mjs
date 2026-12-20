// scan / refresh / build pipeline. Settings are saved in blueprint.meta.settings so `refresh` repeats them.
import { detectCommunities } from './communities.mjs';
import { detectStateMachines } from './statemachine.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { scanRepo, walk } from './scanner.mjs';
import { loadBlueprint, saveBlueprint, loadOverlay, mergeOverlay, outDir, bpPath, ids } from './graph.mjs';
import { buildViewer } from './viewer.mjs';
import { securityScan } from './security.mjs';
import { sessionsFor, isShallow } from './history.mjs';
import { engramAvailable, runExtract, mergeEngram } from './engram.mjs';
import { enrichFacts, withComplexity, withMethodTests, withInlineTests } from './enrich.mjs';
import { arg, flags, argAll, positional } from './args.mjs';
import { makeMatcher } from './glob.mjs';
import { findCoverageReports, applyCoverage } from './coverage.mjs';
import { readControlM, applyControlM } from './controlm.mjs';
import { linkDatabase } from './dbscan.mjs';
import { assessStack } from './stack.mjs';
import { aggregateEdges } from './aggregate.mjs';
import { autoStories } from './stories.mjs';
import { publish } from './reports.mjs';

export const AUTO_LITE_FILES = 3000;

export function reposOf(paths) {
  // Explicit repos, or a parent dir -> auto-discover git repos one level down.
  const repos = [];
  for (const p of paths) {
    const abs = path.resolve(p);
    if (!fs.existsSync(abs)) throw new Error(`Not found: ${p}`);
    if (fs.statSync(abs).isFile()) { repos.push({ dir: path.dirname(abs), name: path.basename(abs) }); continue; }
    if (fs.existsSync(path.join(abs, '.git'))) { repos.push({ dir: abs, name: path.basename(abs) }); continue; }
    const before = repos.length;
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      if (ent.isDirectory() && fs.existsSync(path.join(abs, ent.name, '.git'))) repos.push({ dir: path.join(abs, ent.name), name: ent.name });
    }
    if (repos.length === before) repos.push({ dir: abs, name: path.basename(abs) });
  }
  return repos;
}

function settingsFromArgs(args, paths, saved = {}) {
  const abs = list => list.map(p => path.resolve(p));
  return {
    paths: paths.length ? abs(paths) : (saved.paths || []),
    exclude: argAll(args, 'exclude').length ? argAll(args, 'exclude') : (saved.exclude || []),
    since: arg(args, 'since', saved.since || '90d'),
    lite: flags(args, 'lite') || !!saved.lite,
    full: flags(args, 'full') || !!saved.full,
    engram: flags(args, 'engram') || !!saved.engram,
    noHistory: flags(args, 'no-history') || !!saved.noHistory,
    deepen: flags(args, 'deepen') || !!saved.deepen,
    coverage: argAll(args, 'coverage').length ? abs(argAll(args, 'coverage')) : (saved.coverage || []),
    controlm: argAll(args, 'controlm').length ? abs(argAll(args, 'controlm')) : (saved.controlm || []),
    theme: arg(args, 'theme', saved.theme || 'dark'),
  };
}

function countFiles(dir, skip) { let n = 0; walk(dir, () => { n++; }, skip); return n; }

// Fetch full history for shallow clones only. Never shortens a complete repository.
function deepen(repos) {
  for (const r of repos) {
    if (!fs.existsSync(path.join(r.dir, '.git'))) continue;
    if (!isShallow(r.dir)) { console.log(`  ${r.name}: history already complete`); continue; }
    try {
      execFileSync('git', ['fetch', '--unshallow'], { cwd: r.dir, stdio: 'ignore' });
      console.log(`  ${r.name}: history deepened`);
    } catch (e) { console.log(`⚠ ${r.name}: could not fetch full history (offline, or no remote?)`); }
  }
}

export function scan(args, { saved = {}, drift = null } = {}) {
  const paths = positional(args);
  const st = settingsFromArgs(args, paths, saved);
  if (!st.paths.length) throw new Error('scan needs repo path(s) or a dir containing repos');
  const out = outDir(arg(args, 'out', paths[0] || st.paths[0]));
  const skip = st.exclude.length ? makeMatcher(st.exclude) : null;
  const all = reposOf(st.paths);
  const repos = all.filter(r => !(skip && skip(r.name)));

  if (st.deepen) deepen(repos);

  const bp = { meta: { scannedAt: new Date().toISOString(), repos: [], repoDirs: {}, since: st.since, lite: false, shallow: false, engram: false, settings: st }, nodes: [], edges: [] };
  const dbRefs = {};
  for (const r of repos) {
    const fileCount = countFiles(r.dir, skip);
    const lite = st.lite || (!st.full && fileCount > AUTO_LITE_FILES);
    if (lite && !st.lite) console.log(`  ${r.name}: ${fileCount} files > ${AUTO_LITE_FILES} — scanning in lite mode (no method nodes). Use --full to keep them.`);
    bp.meta.lite = bp.meta.lite || lite;
    const res = scanRepo(r.dir, { repoName: r.name, lite, exclude: st.exclude });
    bp.nodes.push(...res.nodes);
    bp.edges.push(...res.edges);
    Object.assign(dbRefs, res.dbRefs);
    bp.meta.repos.push(r.name);
    bp.meta.repoDirs[r.name] = r.dir;
    if (st.engram) engramPass(bp, r, out, st);
    if (!st.noHistory && fs.existsSync(path.join(r.dir, '.git'))) historyPass(bp, r, st);
  }
  const links = linkDatabase(bp, dbRefs);
  if (links) console.log(`  database links: ${links} (code/jobs -> tables, procedures, data sources)`);

  for (const input of st.controlm) {
    const cm = readControlM([input]);
    const r = applyControlM(bp, cm);
    console.log(`  Control-M: ${r.jobs} jobs in ${r.folders} folders; ${r.runs} linked to code, ${r.sqlLinks} SQL links`);
  }

  bp.stack = {};
  for (const r of repos) { try { bp.stack[r.name] = assessStack(r.dir, { repoName: r.name }); } catch (e) { console.log(`⚠ stack assessment failed for ${r.name}: ${e.message}`); } }
  securitySummary(bp);
  finalize(out, bp, { theme: st.theme, drift });
  saveBlueprint(out, bp);
  console.log(`Scanned ${bp.meta.repos.length} repo(s): ${bp.nodes.length} nodes, ${bp.edges.length} edges.`);
  console.log(`Blueprint: ${bpPath(out)}`);
  printStack(bp);
  if (bp.meta.shallow && !st.deepen) console.log('⚠ shallow clone — Timeline/Changes empty. Re-run with --deepen.');
  if (flags(args, 'open')) openViewer(out);
  return bp;
}

function engramPass(bp, r, out, st) {
  try {
    if (!engramAvailable(r.dir)) { console.log(`⚠ engram not available for ${r.name} (optional: npm i -g @sentropic/engram) — skipping AST enrichment`); return; }
    const frag = runExtract(r.dir, { exclude: st.exclude, workDir: path.join(out, '.codeblue', 'engram-work') });
    const { addedNodes, addedEdges } = mergeEngram(bp, frag, r.name);
    bp.meta.engram = true;
    console.log(`  engram AST: +${addedNodes} nodes, +${addedEdges} edges for ${r.name}`);
  } catch (e) { console.log(`⚠ engram extraction failed for ${r.name}: ${e.message}`); }
}

function historyPass(bp, r, st) {
  bp.meta.shallow = bp.meta.shallow || isShallow(r.dir);
  const have = new Set(bp.nodes.filter(n => n.kind === 'file').map(n => n.id));
  for (const s of sessionsFor(r.dir, r.name, { since: st.since })) {
    bp.nodes.push(s);
    for (const f of s.files.slice(0, 30)) {
      const fid = ids.file(r.name, f.split(path.sep).join('/'));
      if (have.has(fid)) bp.edges.push({ from: s.id, to: fid, kind: 'touched', inferred: false });
    }
  }
}

// Security grade is part of the blueprint (digest, auto-security story, refresh drift).
function securitySummary(bp) {
  try {
    const res = securityScan(Object.values(bp.meta.repoDirs), { json: true, history: false });
    const count = s => res.findings.filter(f => f.severity === s).length;
    const top = res.findings.filter(f => f.severity !== 'low').sort((a, b) => (b.severity === 'high') - (a.severity === 'high'))
      .slice(0, 30).map(f => ({ file: f.file, line: f.line, severity: f.severity, what: f.what, rule: f.rule }));
    bp.meta.security = { grade: res.grade, score: res.score, high: count('high'), medium: count('medium'), low: count('low'), top };
  } catch { bp.meta.security = null; }
}

// A recommendation is moot when the user already passed that flag.
function isUsed(flag, st = {}) {
  return (/^--engram/.test(flag) && st.engram) || (/^--no-history/.test(flag) && st.noHistory) || (/^--deepen/.test(flag) && st.deepen) || (/^--controlm/.test(flag) && (st.controlm || []).length > 0) || (/^--exclude/.test(flag) && (st.exclude || []).length > 0);
}

function printStack(bp) {
  for (const s of Object.values(bp.stack || {})) {
    console.log(`  ${s.repo}: ${s.shape} — ${s.languages.slice(0, 3).map(l => `${l.lang} ${l.pct}%`).join(', ')}${s.frameworks.length ? ' · ' + s.frameworks.slice(0, 5).map(f => f.name).join(', ') : ''}${s.databases.length ? ' · data: ' + s.databases.join(', ') : ''}`);
    for (const r of s.recommend.filter(x => x.flag !== '(no flag)' && !/automatic/.test(x.flag) && !isUsed(x.flag, bp.meta.settings))) console.log(`    → ${r.flag}   (${r.why})`);
  }
  if (bp.meta.security) console.log(`  security: grade ${bp.meta.security.grade} (${bp.meta.security.score}/100) — ${bp.meta.security.high} high, ${bp.meta.security.medium} medium, ${bp.meta.security.low} low`);
}

// ---------- shared by scan and build ----------
export function enrichBlueprint(bp) {
  const reader = f => {
    const repo = f.id.split('/')[0].replace('file:', '');
    const dir = bp.meta.repoDirs && bp.meta.repoDirs[repo];
    if (!dir) return null;
    try { return fs.readFileSync(path.join(dir, f.id.split('/').slice(1).join('/')), 'utf8'); } catch { return null; }
  };
  enrichFacts(bp);
  const nc = detectCommunities(bp); if (nc) console.log(`  communities: ${nc} detected, ${bp.godNodes.length} core abstractions, ${bp.surprising.length} surprising connection(s)`);
  withComplexity(bp, reader);
  const nsm = detectStateMachines(bp, reader); if (nsm) console.log(`  state machines: ${nsm} found (${bp.stateMachines.reduce((a, m) => a + m.transitions.length, 0)} transitions)`);
  const mm = withMethodTests(bp, reader);
  const inline = withInlineTests(bp, reader);
  if (mm.total) console.log(`  method coverage: ${mm.covered}/${mm.total} symbols referenced in their test sources`);
  if (inline) console.log(`  inline tests: ${inline} Rust file(s) carry #[cfg(test)] / #[test]`);
  // measured coverage (explicit --coverage paths, else reports found in the repos)
  const st = (bp.meta && bp.meta.settings) || {};
  let reports = [];
  for (const p of st.coverage || []) reports.push(...(fs.existsSync(p) && fs.statSync(p).isDirectory() ? findCoverageReports(p) : [p]));
  if (!reports.length) for (const dir of Object.values(bp.meta.repoDirs || {})) reports.push(...findCoverageReports(dir));
  if (reports.length) {
    const r = applyCoverage(bp, reports);
    bp.meta.coverage = { reports: reports.length, files: r.files };
    console.log(`  measured coverage: ${r.files} file(s) from ${r.reports} report(s)`);
  } else bp.meta.coverage = null;
  Object.assign(bp, aggregateEdges(bp));
}

function finalize(out, bp, { theme = 'dark', drift = null } = {}) {
  const ov = loadOverlay(out);
  mergeOverlay(bp, ov);
  if (drift) bp.meta.drift = drift;
  enrichBlueprint(bp);
  bp.overlay.stories = [...autoStories(bp, { drift: bp.meta.drift }), ...(ov.stories || []).filter(s => !String(s.id).startsWith('auto-'))];
  console.log(`Viewer: ${buildViewer(out, bp, { theme })}`);
}

export function build(args) {
  const out = outDir(arg(args, 'out'));
  const bp = loadBlueprint(out);
  finalize(out, bp, { theme: arg(args, 'theme', (bp.meta.settings && bp.meta.settings.theme) || 'dark') });
  saveBlueprint(out, bp);
}

// ---------- refresh ----------
export function refresh(args) {
  const out = outDir(arg(args, 'out'));
  const old = loadBlueprint(out);
  const saved = old.meta.settings || { paths: Object.values(old.meta.repoDirs || {}) };
  const st = settingsFromArgs(args, positional(args), saved);
  if (flags(args, 'pull')) {
    for (const r of reposOf(st.paths)) {
      if (!fs.existsSync(path.join(r.dir, '.git'))) continue;
      try { execFileSync('git', ['pull', '--ff-only'], { cwd: r.dir, stdio: 'ignore' }); console.log(`  ${r.name}: pulled`); }
      catch { console.log(`⚠ ${r.name}: git pull --ff-only failed (local changes, diverged branch or no remote) — scanning what is on disk`); }
    }
  }
  const oldSec = old.meta.security;
  const bp = scan(args, { saved: { ...saved, ...st } });
  const report = driftReport(old, bp, oldSec, loadOverlay(out));
  bp.meta.drift = { at: new Date().toISOString(), steps: report.steps };
  const ov = loadOverlay(out);
  bp.overlay.stories = [...autoStories(bp, { drift: bp.meta.drift }), ...(ov.stories || []).filter(s => !String(s.id).startsWith('auto-'))];
  saveBlueprint(out, bp);
  buildViewer(out, bp, { theme: st.theme });
  const dir = path.join(out, '.codeblue', 'changes');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-changes.md`);
  fs.writeFileSync(f, report.markdown);
  console.log(`Drift report: ${f}`);
  if (flags(args, 'publish')) console.log(`Published: ${publish(out, { strip: argAll(args, 'strip'), host: flags(args, 'host'), zip: flags(args, 'zip') })}`);
}

function driftReport(old, now, oldSec, overlay) {
  const oldIds = new Set(old.nodes.map(n => n.id)), nowIds = new Set(now.nodes.map(n => n.id));
  const added = now.nodes.filter(n => !oldIds.has(n.id) && n.kind !== 'session');
  const removed = old.nodes.filter(n => !nowIds.has(n.id) && n.kind !== 'session');
  const by = (list, k) => list.filter(n => n.kind === k);
  const L = [`# Changes since last scan (${new Date().toISOString().slice(0, 10)})`, ''];
  L.push(`Nodes: +${added.length} / -${removed.length} (files +${by(added, 'file').length}/-${by(removed, 'file').length}, symbols +${by(added, 'sym').length}/-${by(removed, 'sym').length})`, '');
  const sect = (title, list) => { if (list.length) { L.push(`## ${title} (${list.length})`, '', ...list.slice(0, 40).map(n => `- \`${n.id}\``), ''); } };
  sect('New endpoints', by(added, 'route')); sect('Removed endpoints', by(removed, 'route'));
  sect('New external systems / data sources', [...by(added, 'ext'), ...by(added, 'ds')]); sect('Removed external systems / data sources', [...by(removed, 'ext'), ...by(removed, 'ds')]);
  sect('New tables', by(added, 'table')); sect('Removed tables', by(removed, 'table'));
  sect('New scheduled jobs', by(added, 'job')); sect('Removed scheduled jobs', by(removed, 'job'));
  sect('New files', by(added, 'file')); sect('Removed files', by(removed, 'file'));
  const a = now.meta.security, b = oldSec;
  if (a) {
    L.push('## Security', '', b ? `Grade ${b.grade} (${b.score}) → **${a.grade} (${a.score})**; high ${b.high}→${a.high}, medium ${b.medium}→${a.medium}, low ${b.low}→${a.low}.` : `Grade **${a.grade}** (${a.score}); high ${a.high}, medium ${a.medium}, low ${a.low}.`, '');
  }
  const stale = [];
  for (const id of Object.keys(overlay.summaries || {})) if (!nowIds.has(id)) stale.push(`summary → \`${id}\``);
  for (const l of overlay.links || []) for (const x of [l.from, l.to]) if (!nowIds.has(x)) stale.push(`link ${l.kind || ''} → \`${x}\``);
  for (const d of overlay.diagrams || []) for (const s of d.steps || []) if (!nowIds.has(s.node)) stale.push(`diagram ${d.id} → \`${s.node}\``);
  for (const s of overlay.stories || []) for (const step of s.steps || []) if (!nowIds.has(step.node)) stale.push(`story ${s.id} → \`${step.node}\``);
  if (stale.length) L.push(`## Overlay entries to review (${stale.length})`, '', 'These point at nodes that no longer exist:', '', ...[...new Set(stale)].slice(0, 40).map(x => '- ' + x), '');
  const steps = [
    ...by(added, 'route').slice(0, 5).map(n => ({ node: n.id, text: `New endpoint \`${n.label}\`.` })),
    ...by(added, 'table').slice(0, 3).map(n => ({ node: n.id, text: `New table \`${n.label}\`.` })),
    ...by(added, 'job').slice(0, 3).map(n => ({ node: n.id, text: `New scheduled job \`${n.label}\`.` })),
    ...by(added, 'file').slice(0, 6).map(n => ({ node: n.id, text: `New file \`${n.id.split('/').slice(1).join('/')}\`.` })),
  ];
  return { markdown: L.join('\n'), steps };
}

function openViewer(out) {
  const v = path.join(out, '.codeblue', 'index.html');
  try { execSync(`start "" "${v}"`, { shell: 'cmd.exe' }); } catch { console.log('Open manually:', v); }
}
