// Tiny glob + .gitignore matcher (zero dependency). Paths are repo-relative with "/".
import fs from 'node:fs';
import path from 'node:path';

// "**" = any depth, "*" = within a segment, "?" = one char.
export function globToRegex(glob) {
  let g = glob.trim().replace(/\\/g, '/');
  const anchored = g.startsWith('/');
  if (anchored) g = g.slice(1);
  const dirOnly = g.endsWith('/');
  if (dirOnly) g = g.slice(0, -1);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]]/g, '\\$&');
  }
  // Unanchored patterns without a slash match at any depth; a match also covers everything beneath it.
  const prefix = anchored || g.includes('/') ? '^' : '^(?:.*/)?';
  return new RegExp(prefix + re + '(?:/.*)?$', 'i');
}

// patterns: array of globs (comma lists already split). Returns (relPath) => boolean.
export function makeMatcher(patterns) {
  const res = patterns.map(p => p.trim()).filter(Boolean).map(globToRegex);
  return rel => res.some(r => r.test(rel));
}

export function splitList(values) {
  return values.flatMap(v => String(v).split(',')).map(s => s.trim()).filter(Boolean);
}

// .gitignore at the repo root (nested ignore files are not read). Negations ("!x") re-include.
export function gitignoreMatcher(repoDir) {
  let text = '';
  try { text = fs.readFileSync(path.join(repoDir, '.gitignore'), 'utf8'); } catch { return () => false; }
  const rules = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    .map(l => ({ neg: l.startsWith('!'), re: globToRegex(l.startsWith('!') ? l.slice(1) : l) }));
  return rel => {
    let ignored = false;
    for (const r of rules) if (r.re.test(rel)) ignored = !r.neg;
    return ignored;
  };
}
