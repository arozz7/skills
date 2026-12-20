// Command-line helpers. Every flag the CLI understands is read through arg/flags/argAll
// so the doc-contract test (tests/contract.test.mjs) can verify it is really wired.

// Flags that take a value (everything else is boolean). Keep in sync with HELP.
export const VALUE_FLAGS = new Set([
  'out', 'exclude', 'since', 'theme', 'view', 'view-file', 'type', 'scope', 'to', 'file', 'dest', 'strip',
  'port', 'story', 'node', 'kind', 'spec', 'coverage', 'controlm', 'browser', 'grep', 'sample', 'model',
  'fail-on', 'depth', 'days', 'format',
]);

export function arg(list, name, def = null) {
  const i = list.indexOf('--' + name);
  if (i === -1) return def;
  const v = list[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

export function flags(list, name) { return list.includes('--' + name); }

// Repeatable flag; comma lists are split ("--exclude a,b --exclude c" -> [a,b,c]).
export function argAll(list, name) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '--' + name && list[i + 1] && !list[i + 1].startsWith('--')) {
      out.push(...list[i + 1].split(',').map(s => s.trim()).filter(Boolean));
    }
  }
  return out;
}

export function positional(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) { if (VALUE_FLAGS.has(list[i].slice(2))) i++; continue; }
    out.push(list[i]);
  }
  return out;
}
