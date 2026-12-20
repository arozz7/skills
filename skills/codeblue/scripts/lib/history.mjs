// Git history layer: sessions, authorship, AI-assisted detection, changes.
// `--no-history` skips this entirely; shallow clones warn (Timeline/Changes empty).
import fs from 'node:fs';
import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { ids } from './graph.mjs';

// Trailer values (Co-Authored-By: Claude …) and subjects marking AI-assisted work.
const AI_TRAILER = /claude|copilot|gpt|codex|anthropic|generated with|🤖/i;

export function git(repoDir, args) {
  try {
    return execSync(`git ${args}`, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 });
  } catch { return ''; }
}

// Argument-array form: no shell, so user input (--since) can't be interpreted by one.
export function gitArgs(repoDir, argv) {
  try {
    return execFileSync('git', argv, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch { return ''; }
}

// A shallow clone's boundary commit shows every file as "added" — it is not real work.
function shallowBoundary(repoDir) {
  try { return fs.readFileSync(path.join(repoDir, '.git', 'shallow'), 'utf8').split(/\s+/).filter(Boolean); } catch { return []; }
}

export function isShallow(repoDir) {
  return git(repoDir, 'rev-parse --is-shallow-repository').trim() === 'true';
}

// Collect sessions (commit grouped by day+author) since a date, with AI flag.
export function sessionsFor(repoDir, repo, { since = '90d', noHistory = false } = {}) {
  if (noHistory) return [];
  // git approxidate like "60d" is unreliable on some systems — normalize to "N days ago".
  const sinceArg = /^\d+d$/.test(since) ? `${since.slice(0, -1)} days ago` : since;
  // One record per commit (%x1e), header is a single line (trailers only, no %b
  // multiline bodies), then --name-only file lines. Avoids body-line pollution.
  // --no-merges: "Merge pull request" commits are not work sessions and would dilute AI%.
  const out = gitArgs(repoDir, ['log', '--no-merges', `--since=${sinceArg}`, '--date=short',
    '--pretty=format:%x1e%h%x1f%ad%x1f%an%x1f%s%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x20)', '--name-only']);
  if (!out.trim()) return [];
  const boundary = shallowBoundary(repoDir);
  const byKey = {};
  for (const record of out.split('\x1e')) {
    const lines = record.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim());
    if (!lines.length || !lines[0].includes('\x1f')) continue;
    const [sha, date, author, subject, trailers] = lines[0].split('\x1f');
    if (!sha || !date) continue;
    if (boundary.some(b => b.startsWith(sha))) continue;
    const key = `${date}|${author}`;
    const cur = byKey[key] || (byKey[key] = {
      id: ids.session(repo, sha.slice(0, 8)), kind: 'session',
      label: `${date} ${author}`, repo, date, author,
      commits: [], files: [], ai: false, subject,
    });
    cur.commits.push(sha);
    cur.ai = cur.ai || AI_TRAILER.test(trailers || '') || AI_TRAILER.test(subject || '');
    for (const f of lines.slice(1)) if (!cur.files.includes(f)) cur.files.push(f);
  }
  return Object.values(byKey);
}

// Uncommitted files (working tree) for the "uncommitted work" marker.
export function uncommitted(repoDir) {
  const out = git(repoDir, 'status --porcelain');
  return out.split('\n').filter(Boolean).map(l => l.slice(3));
}