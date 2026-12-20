// Control-M scheduling: definition exports (XML, Jobs-as-Code JSON, CSV reports) and INI SQL libraries.
// Builds scheduler -> folder -> job nodes, condition dependencies, and links jobs to what they run.
import fs from 'node:fs';
import path from 'node:path';
import { sqlTables } from './dbscan.mjs';

export const jobId = (folder, job) => `job:cm:${folder}/${job}`;
export const folderId = folder => `folder:cm:${folder}`;
export const SCHED_ID = 'sched:controlm';

const attrs = tag => Object.fromEntries([...tag.matchAll(/([A-Z_a-z]+)="([^"]*)"/g)].map(m => [m[1].toUpperCase(), m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')]));

function walkFiles(p, out = []) {
  const st = fs.statSync(p);
  if (st.isFile()) { out.push(p); return out; }
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    walkFiles(path.join(p, e.name), out);
  }
  return out;
}

// ---- XML (DEFTABLE / FOLDER / SMART_FOLDER / JOB with INCOND / OUTCOND) ----
function parseXml(text) {
  const jobs = [];
  const folderRe = /<(?:SMART_)?FOLDER\b([^>]*)>([\s\S]*?)<\/(?:SMART_)?FOLDER>/g;
  for (const f of text.matchAll(folderRe)) {
    const fa = attrs(f[1]);
    const folder = fa.FOLDER_NAME || fa.JOBNAME || 'default';
    for (const j of f[2].matchAll(/<JOB\b([^>]*?)(?:\/>|>([\s\S]*?)<\/JOB>)/g)) {
      const a = attrs(j[1]); const inner = j[2] || '';
      jobs.push({
        folder, name: a.JOBNAME, description: a.DESCRIPTION || '', app: a.APPLICATION || fa.APPLICATION || '', sub: a.SUB_APPLICATION || '',
        command: a.CMDLINE || [a.FILE_PATH, a.FILE_NAME].filter(Boolean).join('/') || '', host: a.NODEID || a.RUN_AS || '',
        inConds: [...inner.matchAll(/<INCOND\b([^>]*)>/g)].map(c => attrs(c[1]).NAME).filter(Boolean),
        outConds: [...inner.matchAll(/<OUTCOND\b([^>]*)>/g)].filter(c => attrs(c[1]).SIGN !== '-').map(c => attrs(c[1]).NAME).filter(Boolean),
      });
    }
  }
  return jobs;
}

// ---- Jobs-as-Code JSON ----
function parseJson(text) {
  const jobs = [];
  let j; try { j = JSON.parse(text); } catch { return jobs; }
  const eventsOf = o => (o && Array.isArray(o.Events) ? o.Events.map(e => e.Event).filter(Boolean) : []);
  const visit = (name, obj, folder) => {
    if (!obj || typeof obj !== 'object') return;
    const type = String(obj.Type || '');
    if (/^Folder|^SimpleFolder/.test(type)) { for (const [k, v] of Object.entries(obj)) if (v && typeof v === 'object' && v.Type) visit(k, v, name); return; }
    if (/^Job:/.test(type)) {
      jobs.push({ folder: folder || 'default', name, description: obj.Description || '', app: obj.Application || '', sub: obj.SubApplication || '',
        command: obj.Command || [obj.FilePath, obj.FileName].filter(Boolean).join('/') || obj.Script || '', host: obj.Host || obj.RunAs || '',
        inConds: eventsOf(obj.eventsToWaitFor), outConds: eventsOf(obj.eventsToAdd) });
    }
  };
  for (const [k, v] of Object.entries(j)) if (v && typeof v === 'object' && v.Type) visit(k, v, null);
  return jobs;
}

// ---- CSV report export ----
function csvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
function parseCsv(text) {
  const rows = csvRows(text);
  if (rows.length < 2) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names) => head.findIndex(h => names.some(n => h === n || h.includes(n)));
  const ix = { job: col('job name', 'jobname'), folder: col('folder'), app: col('application'), sub: col('sub application', 'sub-application'),
    cmd: col('command', 'file name', 'cmdline'), path: col('file path'), host: col('node', 'host', 'run as'), desc: col('description'),
    inc: col('in condition', 'incond', 'in cond'), outc: col('out condition', 'outcond', 'out cond') };
  if (ix.job < 0) return [];
  const list = v => (v || '').split(/[;|\n]+/).map(s => s.replace(/^[+-]\s*/, '').replace(/\s+(ODAT|PREV|NEXT|\*).*$/, '').trim()).filter(Boolean);
  return rows.slice(1).filter(r => r[ix.job]).map(r => ({
    folder: (ix.folder >= 0 && r[ix.folder]) || 'default', name: r[ix.job].trim(), description: ix.desc >= 0 ? r[ix.desc] : '',
    app: ix.app >= 0 ? r[ix.app] : '', sub: ix.sub >= 0 ? r[ix.sub] : '',
    command: [ix.path >= 0 ? r[ix.path] : '', ix.cmd >= 0 ? r[ix.cmd] : ''].filter(Boolean).join('/'), host: ix.host >= 0 ? r[ix.host] : '',
    inConds: ix.inc >= 0 ? list(r[ix.inc]) : [], outConds: ix.outc >= 0 ? list(r[ix.outc]) : [],
  }));
}

// ---- INI SQL libraries:  [section]\n select ... / call proc ----
function parseIni(text) {
  const out = {};
  let name = null;
  for (const line of text.split(/\r?\n/)) {
    const s = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (s) { name = s[1].trim(); out[name] = ''; } else if (name) out[name] += line + '\n';
  }
  return out;
}

export function detectControlM(text, file) {
  if (/\.json$/i.test(file)) return /"Type"\s*:\s*"(?:Job:|Folder|SimpleFolder)/.test(text);
  if (/\.xml$/i.test(file)) return /<DEFTABLE\b|<FOLDER\b|<SMART_FOLDER\b/.test(text) && /<JOB\b/.test(text);
  if (/\.csv$/i.test(file)) { const h = text.split('\n', 1)[0].toLowerCase(); return h.includes('job name') || h.includes('jobname'); }
  return false;
}

// Parse every Control-M export under `inputs` (files or dirs) -> { jobs, ini }
export function readControlM(inputs) {
  const jobs = []; const ini = {};
  for (const input of inputs) {
    if (!fs.existsSync(input)) throw new Error(`--controlm path not found: ${input}`);
    for (const f of walkFiles(input)) {
      let text; try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      if (text.length > 20 * 1024 * 1024) continue;
      if (/\.ini$/i.test(f)) { Object.assign(ini, parseIni(text)); continue; }
      if (!detectControlM(text, f)) continue;
      const parsed = /\.json$/i.test(f) ? parseJson(text) : /\.xml$/i.test(f) ? parseXml(text) : parseCsv(text);
      jobs.push(...parsed.filter(j => j.name));
    }
  }
  return { jobs, ini };
}

// Add scheduler/folder/job nodes and edges; link jobs to scanned scripts, INI SQL -> tables/procs, jars -> repos.
export function applyControlM(bp, { jobs, ini }) {
  if (!jobs.length) return { jobs: 0, folders: 0 };
  const nodeIds = new Set(bp.nodes.map(n => n.id));
  const have = new Set(bp.edges.map(e => `${e.from}\u0000${e.to}\u0000${e.kind}`));
  const addNode = n => { if (!nodeIds.has(n.id)) { nodeIds.add(n.id); bp.nodes.push(n); } };
  const addEdge = (from, to, kind, extra = {}) => { const k = `${from}\u0000${to}\u0000${kind}`; if (!have.has(k)) { have.add(k); bp.edges.push({ from, to, kind, inferred: false, ...extra }); } };
  addNode({ id: SCHED_ID, kind: 'sched', label: 'Control-M' });

  const filesByBase = new Map();
  for (const n of bp.nodes) if (n.kind === 'file') (filesByBase.get(n.label) || filesByBase.set(n.label, []).get(n.label)).push(n.id);
  const tables = new Map(bp.nodes.filter(n => n.kind === 'table').map(n => [String(n.label).toUpperCase(), n.id]));
  const procs = new Map(bp.nodes.filter(n => n.sub && n.sub.startsWith('plsql')).map(n => [String(n.label).toUpperCase(), n.id]));
  const repos = (bp.meta && bp.meta.repos) || [];

  const producers = new Map(); // condition -> job ids
  const folders = new Set();
  for (const j of jobs) {
    const fid = folderId(j.folder), id = jobId(j.folder, j.name);
    if (!folders.has(fid)) { folders.add(fid); addNode({ id: fid, kind: 'folder', label: j.folder }); addEdge(SCHED_ID, fid, 'contains'); }
    addNode({ id, kind: 'job', label: j.name, folder: j.folder, summary: j.description || undefined, command: j.command, app: j.app, host: j.host, inConds: j.inConds, outConds: j.outConds });
    addEdge(fid, id, 'contains');
    for (const c of j.outConds) (producers.get(c) || producers.set(c, []).get(c)).push(id);
  }
  for (const j of jobs) { // condition dependencies: producer -> consumer
    const id = jobId(j.folder, j.name);
    for (const c of j.inConds) for (const p of producers.get(c) || []) if (p !== id) addEdge(p, id, 'cond', { note: c });
  }
  let runs = 0, sqlLinks = 0;
  for (const j of jobs) {
    const id = jobId(j.folder, j.name);
    const cmd = j.command || '';
    for (const tok of cmd.split(/\s+/)) { // "sh load_orders.sh --x": the first token that is a scanned script
      const cand = filesByBase.get(path.basename(tok.replace(/^["']|["']$/g, '')));
      if (cand && cand.length === 1) { addEdge(id, cand[0], 'runs'); runs++; break; }
    }
    const jar = cmd.match(/([\w.-]+?)(?:-[\d.]+(?:-SNAPSHOT)?)?\.jar\b/);
    if (jar) { const r = repos.find(x => x.toLowerCase() === jar[1].toLowerCase() || jar[1].toLowerCase().startsWith(x.toLowerCase())); if (r) { addEdge(id, `repo:${r}`, 'runs'); runs++; } }
    for (const [section, sql] of Object.entries(ini)) {
      if (!cmd.includes(section)) continue;
      const t = sqlTables(sql);
      for (const x of t.reads) if (tables.has(x)) { addEdge(id, tables.get(x), 'reads'); sqlLinks++; }
      for (const x of t.writes) if (tables.has(x)) { addEdge(id, tables.get(x), 'writes'); sqlLinks++; }
      for (const m of sql.matchAll(/(?:\bCALL|\bEXEC(?:UTE)?|\bBEGIN)\s+([\w$.]+)/gi)) { const p = procs.get(m[1].toUpperCase()) || procs.get(m[1].split('.').pop().toUpperCase()); if (p) { addEdge(id, p, 'call'); sqlLinks++; } }
    }
  }
  return { jobs: jobs.length, folders: folders.size, runs, sqlLinks };
}
