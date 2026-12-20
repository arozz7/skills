// Minimal Chrome DevTools Protocol driver (zero dependencies: spawn + built-in fetch/WebSocket, Node 22+).
// Used by `CB uitest` and the browser tests to drive the already-installed Chrome or Edge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const cdpAvailable = () => typeof WebSocket !== 'undefined' && typeof fetch !== 'undefined';

// fn receives { evaluate(expr), screenshot(file), send(method, params), waitFor(expr, ms) }.
export async function withPage(exe, url, fn, { headed = false, width = 1440, height = 900 } = {}) {
  if (!cdpAvailable()) throw new Error('Node 22+ is needed for browser tests (global WebSocket).');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-cdp-'));
  const port = 9300 + Math.floor(Math.random() * 600);
  const args = [...(headed ? [] : ['--headless=new']), '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--window-size=${width},${height}`,
    `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, url];
  const child = spawn(exe, args, { stdio: 'ignore' });
  let ws;
  try {
    let page;
    for (let i = 0; i < 60 && !page; i++) {
      try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { /* browser still starting */ }
      if (!page) await sleep(250);
    }
    if (!page) throw new Error('browser did not start');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('devtools connection failed')); });
    let id = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.error) throw new Error(r.error.message);
      if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || r.result.exceptionDetails.text);
      return r.result.result.value;
    };
    const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await evaluate(expr); if (v) return v; } catch { /* page not ready */ } await sleep(150); } throw new Error('timed out waiting for: ' + expr); };
    const screenshot = async file => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); return file; };
    return await fn({ evaluate, send, waitFor, screenshot, sleep });
  } finally {
    try { ws && ws.close(); } catch { /* closed */ }
    child.kill();
    await sleep(400);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* profile still locked: the OS temp cleaner removes it */ }
  }
}
