// Shared test helpers: run the CLI, build throw-away fixture repos (nothing here comes from a real project).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

export const CLI = path.join(import.meta.dirname, '..', 'scripts', 'codeblue.mjs');

export function cb(cwd, ...args) {
  try { return execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { if (e.stdout !== undefined) return e.stdout + (e.stderr || ''); throw e; }
}
export const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cb-t-'));
export const write = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
export const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
export function gitRepo(dir, files, commits = 1) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  for (let i = 0; i < commits; i++) {
    for (const [rel, text] of Object.entries(files)) write(dir, rel, i ? text + `\n// rev ${i}` : text);
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', `commit ${i}`);
  }
  return dir;
}
export const readBp = out => JSON.parse(fs.readFileSync(path.join(out, '.codeblue', 'blueprint.json'), 'utf8'));
