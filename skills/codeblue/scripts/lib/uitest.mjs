// `CB uitest`: drive the generated viewer in the installed Chrome/Edge over the DevTools protocol.
// No npm install needed. Exit codes: 0 all passed, 1 failures, 2 not run (no browser / old Node).
import fs from 'node:fs';
import path from 'node:path';
import { loadBlueprint, outDir } from './graph.mjs';
import { arg, flags } from './args.mjs';
import { cdpAvailable, withPage } from './cdp.mjs';
import { runUiChecks } from './uitest-checks.mjs';

const BROWSERS = {
  win32: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
};

export function findBrowser(explicit) {
  if (explicit && explicit !== true) return fs.existsSync(explicit) ? explicit : null;
  return (BROWSERS[process.platform] || []).find(p => fs.existsSync(p)) || null;
}

export async function uitest(args) {
  const out = outDir(arg(args, 'out'));
  const html = path.join(out, '.codeblue', 'index.html');
  if (!fs.existsSync(html)) throw new Error(`No viewer at ${html}. Run CB scan first.`);
  const exe = findBrowser(arg(args, 'browser'));
  if (!exe || !cdpAvailable()) {
    console.log(`UITEST NOT RUN — ${!exe ? 'no Chrome or Edge found (pass --browser <path>)' : 'Node 22+ is required for the DevTools connection'}. Exit code 2 = not run.`);
    process.exit(2);
  }
  const bp = loadBlueprint(out);
  const res = await withPage(exe, 'file:///' + html.replace(/\\/g, '/'), page => runUiChecks({ page, bp, out, sample: +(arg(args, 'sample', 6)), grep: arg(args, 'grep') }), { headed: flags(args, 'headed') });
  console.log(`UI checks: ${res.passed} passed, ${res.failed} failed, ${res.gaps.length} gap(s).`);
  for (const f of res.failures) console.log('✗ ' + f);
  console.log(`Gaps report: ${res.gapsFile}\nScreenshot: ${res.shot}`);
  if (res.failed) process.exit(1);
}
