// Read-side commands: digest, query, validate, render, present, stories, explain, publish, serve, recent, security.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { loadBlueprint, loadOverlay, outDir } from './graph.mjs';
import { renderSvg, renderSequence } from './render.mjs';
import { digest, query, validate, storyIds, explainNode, publish } from './reports.mjs';
import { securityScan } from './security.mjs';
import { sessionsFor, uncommitted } from './history.mjs';
import { arg, flags, argAll, positional } from './args.mjs';
import { buildDeck } from './deck.mjs';

export function cmdDigest(args) {
  const bp = loadBlueprint(outDir(arg(args, 'out')));
  const text = digest(bp, { withSecurity: flags(args, 'security'), roots: Object.values(bp.meta?.repoDirs || {}) });
  const f = arg(args, 'file');
  if (f && f !== true) fs.writeFileSync(path.resolve(f), text);
  console.log(text);
}

export function cmdQuery(args) {
  const bp = loadBlueprint(outDir(arg(args, 'out')));
  const term = positional(args)[0];
  if (!term) throw new Error('query needs a term');
  console.log(query(bp, term, { callers: flags(args, 'callers'), callees: flags(args, 'callees'), depth: +(arg(args, 'depth', 3)), to: arg(args, 'to') }));
}

export function cmdValidate(args) {
  const out = outDir(arg(args, 'out'));
  const problems = validate(loadBlueprint(out), loadOverlay(out));
  if (!problems.length) console.log('OK — overlay and blueprint are consistent.');
  else { problems.slice(0, 40).forEach(p => console.log('✗ ' + p)); if (problems.length > 40) console.log(`… and ${problems.length - 40} more`); process.exit(1); }
}

// The view can come from --view '{json}', --view-file <path> (safe on Windows PowerShell 5.1) or --type/--scope.
export function viewFromArgs(args) {
  let view = {};
  const vf = arg(args, 'view-file');
  if (vf && vf !== true) view = JSON.parse(fs.readFileSync(path.resolve(vf), 'utf8'));
  else if (arg(args, 'view')) {
    try { view = JSON.parse(arg(args, 'view')); }
    catch { throw new Error('--view must be JSON. In Windows PowerShell 5.1 quotes get stripped: use --type <t> --scope <id>, or --view-file <path>.'); }
  }
  const t = arg(args, 'type'), s = arg(args, 'scope');
  if (t && t !== true) view.type = t;
  if (s && s !== true) view.scope = s;
  const d = arg(args, 'depth');
  if (d && d !== true) view.depth = +d;
  view.to = arg(args, 'to', view.to);
  if (view.to === true) view.to = undefined;
  return view;
}

export function cmdRender(args) {
  const out = outDir(arg(args, 'out'));
  const bp = loadBlueprint(out);
  const view = viewFromArgs(args);
  if (!view.type) throw new Error('render needs --type <architecture|module|sequence|…> (or --view / --view-file)');
  const svg = view.type === 'sequence' ? renderSequence(bp, view) : renderSvg(bp, view);
  const f = arg(args, 'file', path.join(out, '.codeblue', `diagram-${view.type}.svg`));
  fs.writeFileSync(path.resolve(f), svg);
  console.log(`Wrote ${path.resolve(f)}`);
}

export function cmdPresent(args) {
  const out = outDir(arg(args, 'out'));
  const bp = loadBlueprint(out);
  const stories = bp.overlay?.stories || [];
  const sid = arg(args, 'story');
  const st = sid && sid !== true ? stories.find(s => s.id === sid) : (stories.find(s => s.id === 'auto-tour') || stories[0]);
  if (!st) throw new Error(sid && sid !== true ? `No story '${sid}'. CB stories lists ids.` : 'No stories. Run CB scan/build first, or author overlay.json stories.');
  const file = path.resolve(arg(args, 'file', path.join(out, '.codeblue', `deck-${st.id}.html`)));
  fs.writeFileSync(file, buildDeck(bp, st, { theme: arg(args, 'theme', 'dark') }));
  console.log(`# ${st.title}\n`);
  st.steps.forEach((s, i) => console.log(`${i + 1}. ${(s.text || s.narration || '').replace(/\s+/g, ' ')}  [${s.node}${s.to ? ' → ' + s.to : ''}]`));
  console.log(`\nSlide deck: ${file}`);
}

export function cmdStories(args) { console.log(storyIds(loadBlueprint(outDir(arg(args, 'out'))))); }

export function cmdExplain(args) {
  const bp = loadBlueprint(outDir(arg(args, 'out')));
  const node = arg(args, 'node');
  if (!node || node === true) throw new Error('explain needs --node <id>');
  const md = explainNode(bp, node, arg(args, 'kind', 'answer'));
  const f = arg(args, 'file');
  if (f && f !== true) { fs.writeFileSync(path.resolve(f), md); console.log(`Wrote ${path.resolve(f)}`); } else console.log(md);
}

export function cmdPublish(args) {
  const result = publish(arg(args, 'out'), { dest: arg(args, 'dest'), zip: flags(args, 'zip'), strip: argAll(args, 'strip'), host: flags(args, 'host') });
  console.log(`Published: ${result}`);
}

export function cmdServe(args) {
  const out = outDir(arg(args, 'out'));
  const port = +(arg(args, 'port', 8765));
  const dir = path.join(out, '.codeblue');
  const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.md': 'text/markdown' };
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/story') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        try {
          const ovPath = path.join(dir, 'overlay.json');
          const ov = fs.existsSync(ovPath) ? JSON.parse(fs.readFileSync(ovPath, 'utf8')) : { summaries: {}, diagrams: [], stories: [], links: [] };
          const story = JSON.parse(body);
          if (!story.id || String(story.id).startsWith('auto-')) throw new Error('story id required and may not start with auto-');
          ov.stories = (ov.stories || []).filter(s => s.id !== story.id);
          ov.stories.push(story);
          fs.writeFileSync(ovPath, JSON.stringify(ov, null, 1));
          res.writeHead(200); res.end('saved');
          console.log(`Story saved: ${story.id}`);
        } catch (e) { res.writeHead(400); res.end(String(e.message)); }
      });
      return;
    }
    const file = path.resolve(dir, '.' + (req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0])));
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  server.listen(port, '127.0.0.1', () => console.log(`CodeBlue serve: http://localhost:${port} (stories POST to /story -> overlay.json)`));
}

export function cmdRecent(args) {
  const repo = positional(args)[0];
  if (!repo) throw new Error('recent needs a repo path');
  const name = path.basename(path.resolve(repo));
  const since = arg(args, 'since', '14d');
  const sessions = sessionsFor(path.resolve(repo), name, { since });
  if (!sessions.length) { console.log(`No commits in the last ${since} (or not a git repo / shallow clone).`); return; }
  const un = uncommitted(path.resolve(repo));
  const L = [`# Recent work — ${name} (since ${since})`, ''];
  sessions.forEach((s, i) => {
    L.push(`## ${s.ai ? '🤖 ' : ''}${s.label} — ${s.commits.length} commit(s)`, `Subject: ${s.subject || ''}`);
    if (s.files.length) L.push(`Files: ${s.files.slice(0, 10).join(', ')}${s.files.length > 10 ? ` (+${s.files.length - 10} more)` : ''}`);
    if (un.length && i === 0) L.push(`Uncommitted: ${un.slice(0, 10).join(', ')}`);
    L.push('');
  });
  console.log(L.join('\n'));
}

export function cmdSecurity(args) {
  const paths = positional(args);
  if (!paths.length) throw new Error('security needs path(s)');
  const asJson = flags(args, 'json');
  const res = securityScan(paths.map(p => path.resolve(p)), { failOn: arg(args, 'fail-on', 'high'), json: asJson, history: !flags(args, 'no-history') });
  if (asJson) { console.log(JSON.stringify(res, null, 1)); if (res.fail) process.exit(1); return; }
  console.log(res.text);
  if (res.failed) process.exit(1);
}
