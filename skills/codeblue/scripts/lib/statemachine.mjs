// State machines: enums used as lifecycle states, with transitions inferred from the code (best effort, static).
// Adds nodes `fsm` (machine) and `state`, edges `defines` (machine -> state) and `transition` (state -> state).
// Authored machines come from overlay.stateMachines: [{ id, name, states:[..], initial?, terminal?, transitions:[{from,to,label}] }].

const CODE = /\.(rs|ts|tsx|js|jsx|mjs|py|java|kt|cs)$/i;
const NAMEY = /state|status|phase|stage|lifecycle|step/i;
const TERMINAL = /^(done|complete[d]?|finished|failed|failure|error|errored|cancel(?:l?ed)?|closed|terminated|aborted|stopped|success|dead|rejected|expired)$/i;
const INITIAL = /^(new|idle|init(?:ial)?|created|pending|queued|start(?:ed)?|ready|open|none|unknown|draft)$/i;
const SETTERS = '(?:set_state|set_status|set_phase|transition|transition_to|change_state|go_to|to_state|move_to|advance|update_status|update_state|setState|setStatus)';
const MAX_VARIANTS = 30, MAX_MACHINES = 40, MAX_FILES = 4000;

// ---- enum extraction (per language) ----
function splitTop(body) { // split on commas outside (), {}, <>
  const out = []; let d = 0, cur = '';
  for (const ch of body) {
    if ('({<'.includes(ch)) d++; else if (')}>'.includes(ch)) d--;
    if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(?:\/\/|#(?!\[)).*$/gm, '').replace(/\s\/\/.*$/gm, '');
const names = list => [...new Set(list.filter(Boolean))];

export function extractEnums(text, file) {
  const out = [], ext = (file.match(/\.(\w+)$/) || [])[1] || '';
  const add = (name, variants, lang) => { variants = names(variants); if (variants.length >= 2 && variants.length <= MAX_VARIANTS) out.push({ name, variants, lang }); };
  if (ext === 'rs') {
    for (const m of text.matchAll(/\benum\s+(\w+)\s*(?:<[^>{]*>)?\s*\{([\s\S]*?)\n\s*\}/g))
      add(m[1], splitTop(stripComments(m[2])).map(p => (p.replace(/#\[[^\]]*\]/g, '').trim().match(/^([A-Z]\w*)/) || [])[1]), 'rs');
  } else if (ext === 'py') {
    for (const m of text.matchAll(/^class\s+(\w+)\s*\([^)]*\b(?:Enum|IntEnum|StrEnum|Flag|IntFlag)\b[^)]*\)\s*:\s*\n((?:[ \t]+.*(?:\n|$)|[ \t]*\n)+)/gm))
      add(m[1], [...m[2].matchAll(/^[ \t]+([A-Za-z]\w*)\s*(?::[^=\n]+)?=/gm)].map(x => x[1]).filter(v => !v.startsWith('_')), 'py');
  } else if (['ts', 'tsx', 'js', 'jsx', 'mjs'].includes(ext)) {
    for (const m of text.matchAll(/\benum\s+(\w+)\s*\{([\s\S]*?)\}/g)) add(m[1], splitTop(stripComments(m[2])).map(p => (p.trim().match(/^([A-Za-z_]\w*)/) || [])[1]), 'ts');
  } else if (['java', 'kt', 'cs'].includes(ext)) {
    for (const m of text.matchAll(/\benum\s+(?:class\s+)?(\w+)[^{;]*\{([^}]*)\}/g)) add(m[1], splitTop(stripComments(m[2]).split(';')[0]).map(p => (p.trim().match(/^([A-Za-z_]\w*)/) || [])[1]), ext);
  }
  return out;
}

// ---- transition inference inside one file for one enum ----
const fnName = (lines, i) => { for (let k = i; k >= Math.max(0, i - 60); k--) { const m = lines[k].match(/\b(?:fn|def|function|func)\s+(\w+)/) || lines[k].match(/^\s*(?:public|private|protected|internal)?\s*(?:static\s+)?(?:async\s+)?[\w<>\[\]]+\s+(\w+)\s*\([^)]*\)\s*\{/); if (m) return m[1]; } return ''; };

export function findTransitions(text, en) {
  const self = en.lang === 'rs' ? '|Self' : '';
  const ref = `(?:${en.name}${self})(?:::|\\.)(${en.variants.join('|')})\\b`;
  const all = new RegExp(ref, 'g'), lines = text.split('\n'), found = [];
  const refsIn = s => [...s.matchAll(all)].map(m => ({ v: m[1], at: m.index }));
  const ctxOf = i => {
    if (/\b(?:fn|def|function|func)\s+\w+/.test(lines[i])) return null; // a one-line function has no earlier guard
    for (let k = i - 1; k >= Math.max(0, i - 14); k--) {
      if (/\b(?:fn|def|function|func)\s+\w+/.test(lines[k])) return null;
      let refs = refsIn(lines[k]); if (!refs.length) continue;
      const arrow = lines[k].indexOf('=>');
      if (arrow >= 0) refs = refs.filter(r => r.at < arrow); // right of => is a result, not a guard
      if (refs.length && /=>|^\s*case\b|\bif\b|matches!|==|\bis\b|\belif\b|\bwhen\b/.test(lines[k])) return refs[0].v;
    }
    return null;
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]; if (/^\s*(?:\/\/|#|\*|\/\*)/.test(ln)) continue;
    const refs = refsIn(ln); if (!refs.length) continue;
    let from = null, to = null;
    const arrow = ln.indexOf('=>');
    if (arrow > 0) { // match arm: A => B
      const before = refs.filter(r => r.at < arrow), after = refs.filter(r => r.at > arrow);
      if (before.length && after.length) { from = before[0].v; to = after[0].v; }
      else if (after.length) { from = ctxOf(i); to = after[0].v; }
    } else if (/^\s*\(?\s*[\w.:]+\s*[,)]?[^=]*:\s*\S/.test(ln) && !/[=]/.test(ln.split(':')[0])) { // table: A: [B, C]
      const colon = ln.search(/:(?!:)/); const before = refs.filter(r => r.at < colon), after = refs.filter(r => r.at > colon);
      if (before.length && after.length) { for (const a of after) found.push({ from: before[0].v, to: a.v, line: i + 1, fn: fnName(lines, i) }); continue; }
    }
    if (to == null) {
      // assignment or setter call: every state named to the right of it is a target (covers "if ok { A } else { B }")
      const op = /(?:[^=!<>]=(?!=|>)|:=|<-)/.exec(ln), call = new RegExp(`${SETTERS}\\s*\\(`).exec(ln);
      const start = op ? op.index + op[0].length : call ? call.index + call[0].length : -1;
      if (start >= 0) {
        const targets = refs.filter(r => r.at >= start);
        if (targets.length) { const g = ctxOf(i); for (const r of targets) found.push({ from: g || '*', to: r.v, line: i + 1, fn: fnName(lines, i) }); continue; }
      }
    }
    if (to) found.push({ from: from || '*', to, line: i + 1, fn: fnName(lines, i) });
  }
  return found;
}

// ---- assemble machines ----
function buildMachine(id, name, fileId, repo, variants, trans, authored, meta = {}) {
  const key = new Map();
  for (const t of trans) {
    if (!variants.includes(t.to) || (t.from !== '*' && !variants.includes(t.from))) continue;
    const k = t.from + '\u0001' + t.to, cur = key.get(k) || { from: t.from, to: t.to, count: 0, locs: [], fns: new Set() };
    cur.count++; if (cur.locs.length < 3 && t.file) cur.locs.push({ file: t.file, line: t.line }); if (t.fn) cur.fns.add(t.fn); if (t.label) cur.fns.add(t.label);
    key.set(k, cur);
  }
  const transitions = [...key.values()];
  const inn = Object.fromEntries(variants.map(v => [v, 0])), out = { ...inn };
  for (const t of transitions) { if (t.from !== '*') out[t.from]++; inn[t.to]++; }
  const entries = new Set(transitions.filter(t => t.from === '*').map(t => t.to));
  const explicitInit = meta.initial ? new Set([].concat(meta.initial)) : null, explicitTerm = meta.terminal ? new Set([].concat(meta.terminal)) : null;
  let initial = explicitInit || new Set(variants.filter(v => INITIAL.test(v) && !transitions.some(t => t.to === v && t.from !== '*' && t.from !== v)));
  if (!explicitInit && !initial.size) initial = new Set(variants.filter(v => inn[v] === 0 && out[v] > 0));
  if (!explicitInit && !initial.size) initial = new Set([variants[0]]);
  // Inferred machines may miss transitions, so "no outgoing arrow" alone does not make a state terminal (only its name does).
  const terminal = explicitTerm || new Set(variants.filter(v => TERMINAL.test(v) || (authored && out[v] === 0 && inn[v] > 0)));
  return {
    id, name, file: fileId, repo, authored: !!authored,
    states: variants.map(v => ({ name: v, initial: initial.has(v), terminal: terminal.has(v) && !initial.has(v), in: inn[v], out: out[v], entry: entries.has(v) })),
    transitions: transitions.map(t => ({ from: t.from, to: t.to, count: t.count, label: [...t.fns].slice(0, 2).join(', '), locs: t.locs })),
  };
}

export function detectStateMachines(bp, reader) {
  // idempotent: a rebuild starts from a saved blueprint that already holds the previous result
  bp.nodes = bp.nodes.filter(n => n.kind !== 'fsm' && n.kind !== 'state');
  bp.edges = bp.edges.filter(e => e.kind !== 'transition' && !String(e.from).startsWith('fsm:'));
  const files = bp.nodes.filter(n => n.kind === 'file' && CODE.test(n.id) && !(n.facts && n.facts.testStatus === 'test')).slice(0, MAX_FILES);
  const texts = new Map(), enums = [];
  for (const f of files) {
    const t = reader(f); if (!t) continue; texts.set(f, t);
    for (const en of extractEnums(t, f.id)) enums.push({ ...en, file: f });
  }
  const machines = [];
  for (const en of enums) {
    const trans = [];
    for (const [f, t] of texts) {
      if (!t.includes(en.name)) continue;
      if (f.id.split('/')[0] !== en.file.id.split('/')[0]) continue; // same repository only
      for (const x of findTransitions(t, en)) trans.push({ ...x, file: f.id });
    }
    if (!trans.length && !NAMEY.test(en.name)) continue;
    const repo = en.file.id.split('/')[0].replace('file:', '');
    const m = buildMachine('fsm:' + en.file.id.replace(/^file:/, '') + '#' + en.name, en.name, en.file.id, repo, en.variants, trans, false);
    m.known = m.transitions.filter(t => t.from !== '*' && t.from !== t.to).length; // transitions with a real source state
    if (NAMEY.test(en.name) || m.known >= 2) machines.push(m);
  }
  const rank = m => (NAMEY.test(m.name) ? 1000 : 0) + m.known * 10 + m.transitions.length;
  machines.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
  machines.forEach(m => delete m.known);
  const auth = ((bp.overlay && bp.overlay.stateMachines) || []).map(a => {
    const states = a.states || [...new Set((a.transitions || []).flatMap(t => [t.from, t.to]).filter(x => x && x !== '*'))];
    return buildMachine('fsm:authored/' + a.id, a.name || a.id, null, null, states, (a.transitions || []).map(t => ({ from: t.from || '*', to: t.to, label: t.label })), true, a);
  });
  bp.stateMachines = [...auth, ...machines.slice(0, MAX_MACHINES)];
  for (const m of bp.stateMachines) {
    bp.nodes.push({ id: m.id, kind: 'fsm', label: m.name, file: m.file || undefined, summary: m.states.length + ' states, ' + m.transitions.length + ' transitions' + (m.authored ? ' (authored)' : ' (inferred from code)') });
    for (const s of m.states) {
      const sid = m.id.replace(/^fsm:/, 'state:') + '/' + s.name;
      bp.nodes.push({ id: sid, kind: 'state', label: s.name, machine: m.id, initial: s.initial, terminal: s.terminal, summary: s.in + ' in / ' + s.out + ' out' + (s.entry ? ' \u00b7 set on entry' : '') });
      bp.edges.push({ from: m.id, to: sid, kind: 'defines' });
    }
    const sid = v => m.id.replace(/^fsm:/, 'state:') + '/' + v;
    for (const t of m.transitions) {
      if (t.from === '*') continue; // entry points are shown on the state (entry flag), not as an arrow from nowhere
      bp.edges.push({ from: sid(t.from), to: sid(t.to), kind: 'transition', count: t.count, label: t.label, locs: t.locs, inferred: !m.authored });
    }
  }
  return bp.stateMachines.length;
}
