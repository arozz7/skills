// Database repos: Oracle / SQL DDL and PL/SQL (incl. Toad / SQL Developer extensions),
// plus the code-side references (SQL strings, {call}, JPA, MyBatis, JDBC URLs).
// Regex-based like the rest of the scanner; details: references/database-and-scheduling.md
import { ids } from './graph.mjs';

export const DB_EXTS = new Set(['.sql', '.tab', '.pks', '.pkb', '.prc', '.fnc', '.vw', '.trg', '.cnt', '.alt',
  '.per', '.pls', '.pck', '.plb', '.tps', '.tpb', '.seq', '.syn', '.idx', '.con', '.pkg']);

const SQL_WORDS = new Set(['SELECT', 'WHERE', 'AND', 'OR', 'ON', 'SET', 'VALUES', 'IF', 'NOT', 'EXISTS', 'DUAL', 'TABLE', 'THE',
  'INTO', 'FROM', 'JOIN', 'LATERAL', 'UNNEST', 'TABLE', 'CAST', 'LOOP', 'BEGIN', 'END', 'IS', 'AS', 'NULL', 'WITH', 'ALL']);
const stripSql = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
const bare = n => n.split('.').pop().toUpperCase();
const schemaOf = n => (n.includes('.') ? n.split('.')[0].toUpperCase() : null);

// Top-level comma split of "( ... )" body.
function splitTop(body) {
  const parts = []; let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.trim()).filter(Boolean);
}

function balanced(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(openIdx + 1, i);
  }
  return text.slice(openIdx + 1);
}

// tables a SQL fragment reads / writes
export function sqlTables(sql) {
  const reads = new Set(), writes = new Set();
  const take = (re, set) => { for (const m of sql.matchAll(re)) { const t = bare(m[1]); if (!SQL_WORDS.has(t)) set.add(t); } };
  take(/\b(?:INSERT\s+INTO|MERGE\s+INTO)\s+([A-Za-z_][\w$.]*)/gi, writes);
  take(/\bUPDATE\s+([A-Za-z_][\w$.]*)\s+(?:SET|[A-Za-z_]\w*\s+SET)\b/gi, writes);
  take(/\bDELETE\s+(?:FROM\s+)?([A-Za-z_][\w$.]*)/gi, writes);
  take(/\b(?:FROM|JOIN|USING)\s+([A-Za-z_][\w$.]*)/gi, reads);
  for (const m of sql.matchAll(/\bFROM\s+[A-Za-z_][\w$.]*(?:\s+\w+)?\s*,\s*([A-Za-z_][\w$.]*)/gi)) reads.add(bare(m[1])); // old-style comma joins
  for (const t of writes) reads.delete(t);
  return { reads: [...reads], writes: [...writes] };
}

// ctx: { procByName: Map(NAME or PKG.NAME -> symId), pendingCalls: [{from, name}] } shared per repo scan.
export function scanDb(rawSrc, relPath, repo, fileId, addNode, addEdge, ctx) {
  const src = stripSql(rawSrc);
  const tableId = n => ids.table(repo, bare(n));

  // ---- tables ----
  for (const m of src.matchAll(/\bCREATE\s+(?:GLOBAL\s+TEMPORARY\s+)?TABLE\s+([\w$."]+)\s*\(/gi)) {
    const name = m[1].replace(/"/g, '');
    const body = balanced(src, m.index + m[0].length - 1);
    const columns = [];
    const pk = new Set();
    const fks = [];
    for (const part of splitTop(body)) {
      const pkM = part.match(/(?:CONSTRAINT\s+\w+\s+)?PRIMARY\s+KEY\s*\(([^)]*)\)/i);
      const fkM = part.match(/(?:CONSTRAINT\s+\w+\s+)?FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+([\w$.]+)\s*(?:\(([^)]*)\))?/i);
      if (fkM) { fks.push({ col: fkM[1].trim().toUpperCase(), table: bare(fkM[2]), refCol: (fkM[3] || '').trim().toUpperCase() }); continue; }
      if (pkM) { pkM[1].split(',').forEach(c => pk.add(c.trim().toUpperCase())); continue; }
      if (/^(?:CONSTRAINT|UNIQUE|CHECK|PERIOD|LOB)\b/i.test(part)) continue;
      const c = part.match(/^"?([A-Za-z_][\w$#]*)"?\s+([A-Za-z_][\w$.]*(?:\s*\([^)]*\))?)/);
      if (!c) continue;
      const col = { name: c[1].toUpperCase(), type: c[2].replace(/\s+/g, '').toUpperCase(), nullable: !/\bNOT\s+NULL\b/i.test(part) };
      if (/\bPRIMARY\s+KEY\b/i.test(part)) pk.add(col.name);
      const ref = part.match(/\bREFERENCES\s+([\w$.]+)\s*(?:\(([^)]*)\))?/i);
      if (ref) fks.push({ col: col.name, table: bare(ref[1]), refCol: (ref[2] || '').trim().toUpperCase() });
      columns.push(col);
    }
    for (const c of columns) if (pk.has(c.name)) c.pk = true;
    for (const f of fks) { const c = columns.find(x => x.name === f.col); if (c) c.fk = `${f.table}${f.refCol ? '.' + f.refCol : ''}`; }
    addNode({ id: tableId(name), kind: 'table', label: bare(name), repo, schema: schemaOf(name), columns, fks: fks.map(f => f.table) });
    addEdge(fileId, tableId(name), 'defines');
    for (const f of fks) { addNode({ id: tableId(f.table), kind: 'table', label: f.table, repo }); addEdge(tableId(name), tableId(f.table), 'fk'); }
  }
  // Toad .cnt / .alt style constraints
  for (const m of src.matchAll(/\bALTER\s+TABLE\s+([\w$.]+)\s+ADD\s+(?:CONSTRAINT\s+\w+\s+)?FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+([\w$.]+)/gi)) {
    addNode({ id: tableId(m[1]), kind: 'table', label: bare(m[1]), repo });
    addNode({ id: tableId(m[3]), kind: 'table', label: bare(m[3]), repo });
    addEdge(tableId(m[1]), tableId(m[3]), 'fk');
  }
  // grants
  for (const m of src.matchAll(/\bGRANT\s+([\w\s,]+?)\s+ON\s+([\w$.]+)\s+TO\s+([\w$."]+)/gi)) {
    addNode({ id: tableId(m[2]), kind: 'table', label: bare(m[2]), repo, grants: [{ priv: m[1].trim().toUpperCase().replace(/\s+/g, ' '), to: m[3].replace(/"/g, '').toUpperCase() }] });
  }
  // ---- views ----
  for (const m of src.matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FORCE\s+)?(?:EDITIONABLE\s+)?(?:MATERIALIZED\s+)?VIEW\s+([\w$."]+)[\s\S]*?\bAS\b([\s\S]*?)(?:;|\n\/|$)/gi)) {
    const name = m[1].replace(/"/g, '');
    addNode({ id: tableId(name), kind: 'table', label: bare(name), repo, schema: schemaOf(name), isView: true, columns: [] });
    addEdge(fileId, tableId(name), 'defines');
    for (const t of sqlTables(m[2]).reads) { addNode({ id: tableId(t), kind: 'table', label: t, repo }); addEdge(tableId(name), tableId(t), 'reads'); }
  }
  // ---- PL/SQL: split on CREATE blocks ----
  const blocks = src.split(/(?=\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?(?:PACKAGE|PROCEDURE|FUNCTION|TRIGGER|TYPE)\b)/i);
  for (const block of blocks) {
    const h = block.match(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?(PACKAGE\s+BODY|PACKAGE|PROCEDURE|FUNCTION|TRIGGER|TYPE\s+BODY|TYPE)\s+([\w$."]+)/i);
    if (!h) continue;
    const kind = h[1].toUpperCase().replace(/\s+/g, ' ');
    const qname = h[2].replace(/"/g, '');
    const owner = bare(qname);
    if (kind === 'TYPE' || kind === 'TYPE BODY') continue;
    if (kind === 'PACKAGE' || kind === 'PACKAGE BODY') {
      const pid = ids.sym(repo, relPath, owner);
      addNode({ id: pid, kind: 'sym', label: owner, file: fileId, repo, sub: 'plsql-package' });
      addEdge(pid, fileId, 'in');
      ctx.procByName.set(owner, pid);
      const heads = [...block.matchAll(/^[ \t]*(PROCEDURE|FUNCTION)\s+(\w+)/gim)];
      heads.forEach((hd, i) => {
        const sub = hd[2].toUpperCase();
        const text = block.slice(hd.index, i + 1 < heads.length ? heads[i + 1].index : block.length);
        const sid = ids.sym(repo, relPath, `${owner}.${sub}`);
        addNode({ id: sid, kind: 'sym', label: `${owner}.${sub}`, file: fileId, repo, sub: 'plsql' });
        addEdge(sid, fileId, 'in');
        if (kind === 'PACKAGE BODY' || !ctx.procByName.has(`${owner}.${sub}`)) ctx.procByName.set(`${owner}.${sub}`, sid);
        if (kind === 'PACKAGE BODY') linkBody(sid, text, owner, sub);
      });
    } else if (kind === 'PROCEDURE' || kind === 'FUNCTION') {
      const sid = ids.sym(repo, relPath, owner);
      addNode({ id: sid, kind: 'sym', label: owner, file: fileId, repo, sub: 'plsql' });
      addEdge(sid, fileId, 'in');
      ctx.procByName.set(owner, sid);
      linkBody(sid, block, null, owner);
    } else if (kind === 'TRIGGER') {
      const sid = ids.sym(repo, relPath, owner);
      addNode({ id: sid, kind: 'sym', label: owner, file: fileId, repo, sub: 'plsql-trigger' });
      addEdge(sid, fileId, 'in');
      const on = block.match(/\bON\s+([\w$.]+)/i);
      if (on) { addNode({ id: tableId(on[1]), kind: 'table', label: bare(on[1]), repo }); addEdge(sid, tableId(on[1]), 'triggers'); }
      linkBody(sid, block, null, owner);
    }
  }

  function linkBody(sid, text, pkg, self) {
    const t = sqlTables(text);
    for (const n of t.reads) { addNode({ id: tableId(n), kind: 'table', label: n, repo }); addEdge(sid, tableId(n), 'reads'); }
    for (const n of t.writes) { addNode({ id: tableId(n), kind: 'table', label: n, repo }); addEdge(sid, tableId(n), 'writes'); }
    for (const m of text.matchAll(/(?<![\w.])(\w+)\.(\w+)\s*(?:\(|;)/g)) {
      const a = m[1].toUpperCase(), b = m[2].toUpperCase();
      if (a !== 'DBMS_OUTPUT' && !a.startsWith('DBMS_') && !a.startsWith('UTL_') && !['SYS', 'SELF'].includes(a)) ctx.pendingCalls.push({ from: sid, name: `${a}.${b}`, pkg });
    }
    if (pkg) for (const m of text.matchAll(/(?<![\w.])(\w+)\s*\(/g)) {
      const n = m[1].toUpperCase();
      if (n !== self.toUpperCase()) ctx.pendingCalls.push({ from: sid, name: `${pkg}.${n}`, pkg, local: true });
    }
  }
}

export function resolvePlsqlCalls(ctx, addEdge) {
  for (const c of ctx.pendingCalls) {
    const target = ctx.procByName.get(c.name);
    if (target && target !== c.from) addEdge(c.from, target, 'call');
  }
}

// Code-side database references for a source file (Java/Kotlin/C#/Python/JS/XML mappers).
export function dbRefsOf(src, relPath) {
  const tables = { reads: new Set(), writes: new Set() };
  const defines = new Set();
  const procs = new Set();
  const ds = [];
  for (const m of src.matchAll(/"""([\s\S]*?)"""|"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g)) {
    const s = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
    if (s.length < 12) continue;
    if (/\b(select|insert|update|delete|merge)\b[\s\S]*\b(from|into|set|using)\b/i.test(s)) {
      const t = sqlTables(s); t.reads.forEach(x => tables.reads.add(x)); t.writes.forEach(x => tables.writes.add(x));
    }
    for (const c of s.matchAll(/(?:\{\s*(?:\?\s*=\s*)?call|\bCALL|\bEXEC(?:UTE)?|\bBEGIN)\s+([A-Za-z_][\w$.]*)\s*\(/gi)) procs.add(c[1].toUpperCase());
  }
  for (const m of src.matchAll(/withProcedureName\(\s*"(\w+)"\)/g)) {
    const cat = (src.match(/withCatalogName\(\s*"(\w+)"\)/) || [])[1];
    procs.add(((cat ? cat + '.' : '') + m[1]).toUpperCase());
  }
  for (const m of src.matchAll(/@(?:Named)?(?:Stored)?Procedure(?:Query)?\(\s*(?:name\s*=\s*|procedureName\s*=\s*)?"([\w.]+)"/g)) procs.add(m[1].toUpperCase());
  for (const m of src.matchAll(/@Table\(\s*(?:name\s*=\s*)?"([\w$.]+)"/g)) defines.add(bare(m[1]));
  for (const m of src.matchAll(/__tablename__\s*=\s*['"](\w+)['"]|db_table\s*=\s*['"](\w+)['"]|\[Table\(\s*"(\w+)"/g)) defines.add((m[1] || m[2] || m[3]).toUpperCase());
  if (/<mapper\b/.test(src)) {
    for (const m of src.matchAll(/<(select|insert|update|delete)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const t = sqlTables(m[2]); t.reads.forEach(x => tables.reads.add(x)); t.writes.forEach(x => tables.writes.add(x));
      for (const c of m[2].matchAll(/\{\s*(?:\?\s*=\s*)?call\s+([\w.]+)/gi)) procs.add(c[1].toUpperCase());
    }
  }
  for (const m of src.matchAll(/jdbc:(\w+):(?:thin:)?@?(?:\/\/)?([\w.${}-]+)(?::(\d+))?(?:[/:]([\w.${}-]+))?/gi)) {
    ds.push({ vendor: m[1].toLowerCase(), host: m[2], db: m[4] || '' });
  }
  return { reads: [...tables.reads], writes: [...tables.writes], defines: [...defines], procs: [...procs], ds };
}

export function dsId(d) { return `ds:${d.vendor}:${d.host}${d.db ? '/' + d.db : ''}`; }

// Connect code files to DB objects once all repos are scanned (cross-repo capable).
export function linkDatabase(bp, refsByFile) {
  const tables = new Map();
  const procs = new Map();
  for (const n of bp.nodes) {
    if (n.kind === 'table') tables.set(String(n.label).toUpperCase(), n.id);
    else if (n.sub && n.sub.startsWith('plsql')) { procs.set(String(n.label).toUpperCase(), n.id); const b = String(n.label).split('.').pop().toUpperCase(); if (!procs.has(b)) procs.set(b, n.id); }
  }
  const have = new Set(bp.edges.map(e => `${e.from}\u0000${e.to}\u0000${e.kind}`));
  const nodeIds = new Set(bp.nodes.map(n => n.id));
  let n = 0;
  const add = (from, to, kind) => { const k = `${from}\u0000${to}\u0000${kind}`; if (!have.has(k)) { have.add(k); bp.edges.push({ from, to, kind, inferred: true }); n++; } };
  for (const [fileId, r] of Object.entries(refsByFile)) {
    for (const t of r.reads) if (tables.has(t)) add(fileId, tables.get(t), 'reads');
    for (const t of r.writes) if (tables.has(t)) add(fileId, tables.get(t), 'writes');
    for (const t of r.defines) if (tables.has(t)) add(fileId, tables.get(t), 'defines');
    for (const p of r.procs) { const id = procs.get(p) || procs.get(p.split('.').pop()); if (id) add(fileId, id, 'call'); }
    for (const d of r.ds) {
      const id = dsId(d);
      if (!nodeIds.has(id)) { nodeIds.add(id); bp.nodes.push({ id, kind: 'ds', label: `${d.vendor} ${d.host}${d.db ? '/' + d.db : ''}`, vendor: d.vendor }); }
      add(fileId, id, 'uses');
    }
  }
  return n;
}
