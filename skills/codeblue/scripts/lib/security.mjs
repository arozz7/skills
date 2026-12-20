// Security health check: secret/PII/injection scans with masked snippets.
// Rule catalogue + false-positive handling: references/security.md
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { severityRank, scoreOf, grade } from './graph.mjs';
import { SKIP_DIRS } from './scanner.mjs';
import { gitignoreMatcher } from './glob.mjs';

// Tool/agent folders hold prompts and rules, not shipped code.
const TOOL_DIRS = new Set(['.claude', '.agent', '.agents', '.cursor', '.codex', '.gemini', '.codeblue', '.engram']);
const LOCKFILES = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/;
const TEMPLATE_ENV = /\.(example|sample|template|dist|defaults?)$/i;
const PLACEHOLDER_VALUE = /^(?:your|xxx|changeme|change[-_]me|example|placeholder|dummy|sample|test|todo|none|null|undefined|redacted|<|\$\{|\{\{|%\(|\*+$)/i;
const PLACEHOLDER_EMAIL = /@(?:example\.(?:com|org|net)|test|localhost|users\.noreply\.github\.com|domain\.com|email\.com|your[-\w]*\.\w+)$/i;

// Security must also see dotfiles (.env, .npmrc…); it skips build dirs and tool folders.
function walkAll(dir, onFile, root = dir, ignored = () => false) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name) || TOOL_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (ignored(rel)) continue;
    if (ent.isDirectory()) walkAll(full, onFile, root, ignored);
    else if (ent.isFile()) onFile(full, rel);
  }
}

function gitTracked(root) {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    return new Set(out.split('\0').filter(Boolean));
  } catch { return null; }
}

const maskValue = m => m[0].replace(/(['"])[^'"]{8,}\1/, '$1***$1');
const maskUrl = m => m[0].replace(/:\/\/([^:\s/'"]+):[^@\s/'"]+@/, '://$1:***@');
const maskPrefix = m => m[0].slice(0, 4) + '***';

export const RULES = [
  { id: 'aws-key', severity: 'high', secret: true, re: /AKIA[0-9A-Z]{16}/g, what: 'AWS access key id', mask: maskPrefix },
  { id: 'private-key', severity: 'high', secret: true, re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g, what: 'private key block', mask: m => m[0] },
  { id: 'hardcoded-secret', severity: 'high', secret: true, re: /\b(?:[\w-]*[_-])?(?:api[_-]?key|secret|token|password|passwd|pwd)\b\s*[:=]\s*['"][^'"]{8,}['"]/gi, what: 'hard-coded credential', mask: maskValue,
    accept: m => { const v = (m[0].match(/['"]([^'"]+)['"]/) || [])[1] || ''; return !PLACEHOLDER_VALUE.test(v) && !/^(.)\1+$/.test(v) && !/\s{2,}/.test(v); } },
  { id: 'cred-in-url', severity: 'high', secret: true, re: /(?:mysql|postgres|postgresql|mongodb|redis|amqp|jdbc:[a-z0-9]+):\/\/[^:\s/'"]+:[^@\s/'"]+@/gi, what: 'credentials in connection URL', mask: maskUrl,
    accept: m => !/:(?:password|pass|changeme|\*\*\*|x+|\$\{)/i.test(m[0].split('://')[1] || '') },
  { id: 'ssn', severity: 'high', secret: true, re: /\b\d{3}-\d{2}-\d{4}\b/g, what: 'possible SSN', mask: () => '***-**-****' },
  { id: 'iban', severity: 'medium', secret: true, re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,28}\b/g, what: 'possible IBAN', mask: maskPrefix },
  { id: 'committed-env', severity: 'high', file: /(^|\/)\.env(\.[\w.-]+)?$/, fileNot: TEMPLATE_ENV, what: 'committed .env file' },
  { id: 'eval', severity: 'high', re: /(?<![.\w$])eval\s*\(/g, what: 'eval() sink' },
  { id: 'sql-concat', severity: 'high', re: /(?:SELECT|INSERT|UPDATE|DELETE)[^'"`]*['"]\s*\+\s*\w+|\$\{[^}]+\}[^'"]*FROM\b/gi, what: 'SQL string concatenation' },
  { id: 'shell-inject', severity: 'high', re: /(?:exec|spawn|system|popen)\s*\(\s*[`"'][^`"']*\$\{/g, what: 'shell string interpolation' },
  { id: 'xss', severity: 'medium', re: /(?:dangerouslySetInnerHTML|innerHTML\s*=|\|\s*safe\b)/g, what: 'XSS sink' },
  { id: 'unsafe-deser', severity: 'high', re: /(?:pickle\.loads|yaml\.load|ObjectInputStream|unserialize)\s*\(/g, what: 'unsafe deserialization' },
  { id: 'path-traversal', severity: 'medium', re: /(?:readFile|createReadStream|open)\s*\(\s*(?:req\.|request\.)\w+/g, what: 'request data used as file path' },
  { id: 'ssrf', severity: 'medium', re: /(?:fetch|axios|http\.get|urllib)\s*\(\s*(?:req\.|request\.)\w+/g, what: 'request data used as outbound URL' },
  { id: 'weak-crypto', severity: 'medium', re: /\b(?:MD5|SHA-?1|3?DES|RC4|AES\/ECB|ECB)\b/g, what: 'weak crypto' },
  { id: 'tls-disabled', severity: 'high', re: /(?:rejectUnauthorized|TRUST_ALL_CERTIFICATES|InsecureSkipVerify)\s*[:=]\s*(?:false|true)/g, what: 'TLS verification disabled' },
  { id: 'jwt-none', severity: 'high', re: /algorithm\s*[:=]\s*['"]none['"]/gi, what: 'JWT alg=none' },
  { id: 'cors-wild', severity: 'medium', re: /(?:Access-Control-Allow-Origin|cors)\D{0,20}['"]\*['"]/g, what: 'CORS wildcard' },
  { id: 'pii-email', severity: 'low', re: /\b[\w.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, what: 'personal email (PII)', accept: m => !PLACEHOLDER_EMAIL.test(m[0]) },
  { id: 'debug-mode', severity: 'low', re: /(?:debug\s*[:=]\s*(?:True|true|1)|FLASK_DEBUG|APP_DEBUG)/g, what: 'debug mode enabled' },
];

const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|spec|fixtures?|testdata)\/|\.(?:test|spec)\.\w+$|(?:^|\/)test_\w+\.py$/i;
const DOC_FILE = /\.(?:md|mdx|rst|txt|adoc)$|(?:^|\/)docs?\//i;
const TEMPLATE_FILE = /\.(?:example|sample|template|dist)(?:\.\w+)?$/i;
const IGNORE_MARK = 'codeblue-ignore';
const LEVELS = ['low', 'medium', 'high'];
const lower = (sev, n) => LEVELS[Math.max(0, LEVELS.indexOf(sev) - n)];

export function securityScan(roots, { failOn = 'high', json = false, history = true } = {}) {
  const findings = [];
  for (const root of roots) {
    const stat = fs.statSync(root);
    const base = stat.isDirectory() ? root : path.dirname(root);
    const tracked = stat.isDirectory() ? gitTracked(root) : null;
    const ignoredByGit = stat.isDirectory() ? gitignoreMatcher(root) : () => false;
    const files = [];
    if (stat.isDirectory()) walkAll(root, (f, rel) => files.push([f, rel]), root, rel => !(tracked && tracked.has(rel)) && ignoredByGit(rel));
    else files.push([root, path.basename(root)]);
    for (const [file, relPath] of files) {
      if (LOCKFILES.test(relPath)) continue;
      scanFile(file, relPath, findings, tracked && !tracked.has(relPath) ? 'untracked and not in .gitignore: git add -A would commit it' : '');
    }
    if (history && stat.isDirectory() && tracked) scanHistory(root, tracked, findings);
  }
  const score = scoreOf(findings);
  const g = grade(findings);
  const failed = findings.some(f => severityRank(f.severity) >= severityRank(failOn));
  if (json) return { grade: g, score, findings, fail: failed };
  const lines = [`# Security health check — grade ${g} (score ${score}/100)`, ''];
  for (const sev of ['high', 'medium', 'low']) {
    const list = findings.filter(f => f.severity === sev);
    if (!list.length) continue;
    lines.push(`## ${sev.toUpperCase()} (${list.length})`, '');
    for (const f of list.slice(0, 50)) lines.push(`- \`${f.file}:${f.line}\` ${f.what} — \`${f.snippet}\`${f.note ? ` _(${f.note})_` : ''}`);
    lines.push('');
  }
  if (!findings.length) lines.push('No findings. Snippets are masked; suppress a line with `codeblue-ignore`.');
  return { text: lines.join('\n'), failed, grade: g, score };
}

function scanFile(file, relPath, findings, extraNote = '') {
  let src; try { src = fs.readFileSync(file, 'utf8'); } catch { return; }
  if (src.length > 2 * 1024 * 1024 || src.includes('\0')) return;
  const isTest = TEST_FILE.test(relPath);
  const isDoc = DOC_FILE.test(relPath);
  const isTemplate = TEMPLATE_FILE.test(relPath);
  const note = [isTest ? 'test file, downgraded' : isDoc ? 'docs, downgraded' : isTemplate ? 'template, downgraded' : '', extraNote].filter(Boolean).join('; ');
  const drop = isTest || isTemplate ? 1 : isDoc ? 2 : 0;
  const lines = src.split('\n');
  for (const rule of RULES) {
    if (rule.file) {
      if (rule.file.test(relPath) && !(rule.fileNot && rule.fileNot.test(relPath)))
        findings.push(mk(rule, relPath, 0, path.basename(relPath), drop, note));
      continue;
    }
    lines.forEach((line, i) => {
      if (line.includes(IGNORE_MARK) || line.length > 2000) return;
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line))) {
        if (!rule.accept || rule.accept(m)) {
          const snippet = rule.secret ? (rule.mask || maskPrefix)(m) : m[0].slice(0, 60);
          findings.push(mk(rule, relPath, i + 1, snippet, drop, note));
        }
        if (m.index === rule.re.lastIndex) rule.re.lastIndex++;
      }
    });
  }
}

// Secrets that were committed once are still readable in history even if removed later.
function scanHistory(root, tracked, findings) {
  let log;
  try {
    log = execFileSync('git', ['-C', root, 'log', '--all', '-n', '300', '-p', '-U0', '--no-color', '--diff-filter=AM', '--format=@@%h'],
      { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return; }
  const secretRules = RULES.filter(r => r.secret && r.re && !['ssn', 'iban'].includes(r.id));
  const seen = new Set();
  let sha = '', file = '';
  for (const line of log.split('\n')) {
    if (line.startsWith('@@')) { sha = line.slice(2); continue; }
    if (line.startsWith('+++ b/')) { file = line.slice(6); continue; }
    if (!line.startsWith('+') || line.startsWith('+++') || line.length > 2000 || line.includes(IGNORE_MARK)) continue;
    if (TEST_FILE.test(file) || DOC_FILE.test(file) || TEMPLATE_FILE.test(file) || LOCKFILES.test(file)) continue;
    for (const rule of secretRules) {
      rule.re.lastIndex = 0;
      const m = rule.re.exec(line);
      if (!m || (rule.accept && !rule.accept(m))) continue;
      const key = `${rule.id}|${file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const gone = !tracked.has(file);
      findings.push({ rule: 'secret-in-history', severity: 'medium', what: `${rule.what} in git history`, file, line: 0,
        snippet: (rule.mask || maskPrefix)(m), note: `commit ${sha}${gone ? ', file since removed' : ''} — rotate it`, testFile: false });
    }
  }
}

function mk(rule, file, line, snippet, drop, note) {
  return { rule: rule.id, severity: lower(rule.severity, drop), what: rule.what, file, line, snippet, note, testFile: /test file/.test(note) };
}
