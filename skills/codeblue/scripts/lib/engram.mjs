// Engram (graphify) adapter: run `engram extract` and merge its tree-sitter AST
// graph (nodes/edges with imports/contains/calls/inherits/method relations)
// into the CodeBlue blueprint. Engram is optional — CodeBlue stays zero-dep.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ids } from './graph.mjs';

// relation → blueprint edge kind
const REL = {
  imports: 'import', imports_from: 'import', contains: 'in', inherits: 'extends',
  method: 'in', calls: 'call', references: 'references', uses: 'uses',
  rationale_for: 'documents',
};

export function engramAvailable(cwd) {
  try {
    execSync('engram --version', { cwd, stdio: 'ignore' });
    return true;
  } catch {
    try { execSync('npx --no-install engram --version', { cwd, stdio: 'ignore' }); return true; }
    catch { return false; }
  }
}

// Runs engram extract into <repo>/.engram and returns the fragment path.
export function runExtract(repoDir, { exclude = [], workDir } = {}) {
  const out = workDir || path.join(repoDir, '.engram');
  fs.mkdirSync(out, { recursive: true });
  const args = ['engram', 'extract', JSON.stringify(repoDir), '--out', JSON.stringify(out), '--no-cluster'];
  for (const x of exclude) args.push('--exclude', JSON.stringify(x));
  try {
    execSync(args.join(' '), { cwd: repoDir, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
  } catch {
    // engram exits non-zero when non-code files need semantic extraction, but the
    // AST fragment is still written — use it if present.
  }
  const frag = findFragment(out) || findFragment(path.join(repoDir, '.engram'));
  if (!frag) throw new Error('engram produced no AST fragment');
  return frag;
}

// engram writes .graphify_ast.json either in --out or in --out/.engram (nested).
function findFragment(dir) {
  if (!fs.existsSync(dir)) return null;
  const direct = path.join(dir, '.graphify_ast.json');
  if (fs.existsSync(direct)) return direct;
  const nested = path.join(dir, '.engram', '.graphify_ast.json');
  return fs.existsSync(nested) ? nested : null;
}

// Merge an engram fragment into the blueprint. Engram ids are per-corpus; we
// key nodes by source_file so they join the regex-scanned file nodes.
export function mergeEngram(bp, fragPath, repoName) {
  const frag = JSON.parse(fs.readFileSync(fragPath, 'utf8'));
  let addedNodes = 0, addedEdges = 0;
  const known = new Set(bp.nodes.map(n => n.id));
  const fileById = new Map(bp.nodes.filter(n => n.kind === 'file').map(n => [n.id, n]));
  const fragById = new Map((frag.nodes || []).map(n => [n.id, n]));

  // 1) nodes: code symbols get joined to their file. Rationale/docstring nodes
  //    (file_type !== 'code') are skipped, so edges touching them are dropped below.
  for (const n of frag.nodes || []) {
    if (n.file_type !== 'code') continue;
    const id = engramNodeId(n, repoName);
    if (!id || known.has(id)) continue;
    const relF = (n.source_file || '').split(path.sep).join('/');
    const file = fileById.get(ids.file(repoName, relF));
    bp.nodes.push({
      id, kind: 'sym', label: n.label, repo: repoName,
      file: file ? file.id : (relF ? ids.file(repoName, relF) : null),
      source: 'engram',
      ...(n.label.match(/^[A-Z]/) && n.source_location === 'L1' ? { class: true } : {}),
    });
    known.add(id);
    addedNodes++;
    if (file) bp.edges.push({ from: id, to: file.id, kind: 'in', source: 'engram' });
  }

  // 2) edges: only when BOTH endpoints exist in the final node set (keeps `validate` green).
  const have = new Set(bp.edges.map(x => `${x.from}\u0000${x.to}\u0000${x.kind}`));
  for (const e of frag.edges || []) {
    const src = fragById.get(e.source);
    const tgt = fragById.get(e.target);
    if (!src || !tgt) continue;
    const kind = REL[e.relation] || 'references';
    const fromId = engramNodeId(src, repoName);
    const toId = engramNodeId(tgt, repoName);
    if (!fromId || !toId || fromId === toId || !known.has(fromId) || !known.has(toId)) continue;
    const key = `${fromId}\u0000${toId}\u0000${kind}`;
    if (have.has(key)) continue;
    have.add(key);
    bp.edges.push({ from: fromId, to: toId, kind, inferred: e.confidence !== 'EXTRACTED', source: 'engram', relation: e.relation });
    addedEdges++;
  }
  return { addedNodes, addedEdges };
}

function engramNodeId(n, repoName) {
  if (!n.source_file) return null;
  const relF = n.source_file.split(path.sep).join('/');
  // symbol-level nodes (label != file name) → sym id matching our convention
  if (n.source_location && n.label !== path.basename(relF)) {
    const id = `sym:${repoName}/${relF}#${n.label}`;
    return id;
  }
  return ids.file(repoName, relF);
}