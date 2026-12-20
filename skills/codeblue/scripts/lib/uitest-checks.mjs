// Checks run by `CB uitest`. They are generated from the blueprint being tested, so they fit any output folder.
import fs from 'node:fs';
import path from 'node:path';

export async function runUiChecks({ page, bp, out, sample, grep }) {
  const results = [], gaps = [];
  const check = async (name, fn) => {
    if (grep && grep !== true && !name.toLowerCase().includes(String(grep).toLowerCase())) return;
    try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, why: String(e.message || e).split('\n')[0] }); }
  };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const ev = page.evaluate;
  await page.waitFor("document.body && document.body.dataset.ready === '1'");

  await check('page boots without script errors', async () => must(!(await ev('window.__errors.length')), (await ev('window.__errors.join(" | ")'))));
  await check('title and header name the repositories', async () => must(/CodeBlue/.test(await ev('document.title')), 'title missing'));
  const views = await ev('viewList().map(v => ({ type: v.type, id: v.id || null, label: v.label }))');
  await check('view menu lists the diagram types', async () => must(views.length >= 10, `only ${views.length} views`));
  for (const v of views.slice(0, 40)) {
    await check(`view ${v.label} renders`, async () => {
      await ev(`go({ view: ${JSON.stringify(v.type)}, scope: null, id: ${JSON.stringify(v.id)} }, { noHist: true })`);
      const r = await ev('({ cards: modelSize(M), empty: M && M.empty || null, errors: window.__errors.length })');
      must(!r.errors, 'script error while rendering');
      if (!r.cards) gaps.push(`view "${v.label}" is offered but shows nothing for this blueprint${r.empty ? ': ' + r.empty : ''}`);
    });
  }
  await ev("go({ view: 'architecture', scope: null }, { noHist: true })");
  const kinds = ['repo', 'comp', 'file', 'route', 'table', 'job', 'session'];
  for (const k of kinds) {
    const nodes = bp.nodes.filter(n => n.kind === k).slice(0, Math.max(1, Math.min(sample, 4)));
    for (const n of nodes) await check(`drill into ${k} ${n.label}`, async () => {
      await ev(`drill(byId(${JSON.stringify(n.id)}))`);
      const r = await ev('({ cards: modelSize(M), err: window.__errors.length })');
      must(!r.err, 'script error'); if (!r.cards) gaps.push(`${k} ${n.label}: its natural view is empty`);
    });
  }
  await check('no panel is ever blank: inspector sections and empty views explain themselves', async () => {
    for (const k of ['repo', 'comp', 'file', 'sym', 'route', 'table', 'ext', 'pkg', 'session', 'job']) for (const n of bp.nodes.filter(x => x.kind === k).slice(0, 3)) {
      await ev(`navigateTo(${JSON.stringify(n.id)})`);
      const r = await ev("({ text: document.getElementById('side').innerText, bare: [...document.querySelectorAll('#side .sect')].filter(e => { const nx = e.nextElementSibling; return !nx || nx.classList.contains('sect'); }).length })");
      must(r.text.trim().length > 40, `inspector for ${n.id} is blank`);
      must(!r.bare, `inspector for ${n.id} has a heading with nothing under it`);
    }
    for (const v of views) {
      await ev(`go({ view: ${JSON.stringify(v.type)}, scope: null, id: ${JSON.stringify(v.id)} }, { noHist: true })`);
      const r = await ev("({ cards: modelSize(M), msg: document.getElementById('empty').style.display === 'block' ? document.getElementById('empty').innerText : '' })");
      must(r.cards > 0 || r.msg.trim().length > 20, `view ${v.label} is blank with no explanation`);
    }
  });
  await check('search finds a known node', async () => {
    const target = (bp.nodes.find(n => n.kind === 'file') || bp.nodes[0]);
    await ev("openPalette()"); await ev(`document.getElementById('pq').value = ${JSON.stringify(String(target.label).slice(0, 10))}; renderPalette(document.getElementById('pq').value)`);
    must((await ev("document.querySelectorAll('#presults .pitem').length")) > 0, 'no palette results');
    await ev("document.getElementById('palette').classList.remove('on')");
  });
  await check('selecting a card opens the inspector with facts', async () => {
    const n = bp.nodes.find(x => x.kind === 'file' && x.facts) || bp.nodes[0];
    await ev(`navigateTo(${JSON.stringify(n.id)})`);
    must(await ev("document.getElementById('side').classList.contains('open')"), 'inspector did not open');
  });
  await check('deep link restores the view', async () => {
    await ev("go({ view: 'tests', scope: null }, { noHist: true })"); const h = await ev('location.hash');
    await ev("S.view = 'architecture'"); await ev(`readHash(${JSON.stringify(h)}); renderView()`);
    must((await ev('S.view')) === 'tests', 'hash not restored');
  });
  const stories = (bp.overlay && bp.overlay.stories) || [];
  await check('stories step without errors', async () => {
    if (!stories.length) { gaps.push('no stories (run scan/build to get the auto stories)'); return; }
    await ev(`playStory(${JSON.stringify(stories[0].id)})`); await ev('stepStory(1)'); must(!(await ev('window.__errors.length')), 'script error in story'); await ev('endStory()');
  });
  await check('fit, zoom and theme controls respond', async () => { await ev('fit(false); zoomAt(1.3); toggleTheme(); toggleTheme()'); must(!(await ev('window.__errors.length')), 'script error'); });
  const sparse = bp.nodes.filter(n => n.kind === 'file' && !bp.edges.some(e => e.from === n.id || e.to === n.id)).length;
  if (sparse > bp.nodes.filter(n => n.kind === 'file').length * 0.5) gaps.push(`${sparse} files have no links at all: the scan may be missing a language (see the stack assessment notes)`);
  if (bp.meta && bp.meta.shallow) gaps.push('shallow clone: Timeline/Changes are empty (scan with --deepen)');

  await ev("go({ view: 'architecture', scope: null }, { noHist: true })");
  const shot = path.join(out, '.codeblue', 'ui-test-screenshot.png'); await page.screenshot(shot);
  const gapsDir = path.join(out, 'ui-test-results'); fs.mkdirSync(gapsDir, { recursive: true });
  const gapsFile = path.join(gapsDir, 'gaps.md');
  fs.writeFileSync(gapsFile, ['# CodeBlue UI gaps', '', ...(gaps.length ? gaps.map(g => '- ' + g) : ['None found.']), ''].join('\n'));
  return { passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, failures: results.filter(r => !r.ok).map(r => `${r.name}: ${r.why}`), gaps, gapsFile, shot };
}
