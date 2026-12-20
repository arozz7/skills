// ===== story: guided walkthroughs, walk mode, path tool, exports, boot =====
let story = null, si = 0, autoTimer = null, trail = [];
const mdLite = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');

function playStory(id) {
  story = BP.overlay.stories.find(s => s.id === id); if (!story) return; si = 0;
  $('story').classList.add('on'); document.body.classList.add('storying'); showStep();
}
function endStory() { story = null; clearInterval(autoTimer); autoTimer = null; $('autoBtn').classList.remove('on'); $('story').classList.remove('on'); document.body.classList.remove('storying'); document.body.classList.remove('present'); if (document.fullscreenElement) document.exitFullscreen(); applySel(); }
function stepStory(d) { if (!story) return; si = Math.max(0, Math.min(story.steps.length - 1, si + d)); showStep(); }
function showStep() {
  const st = story.steps[si], n = byId(st.node);
  $('stTitle').textContent = story.title + '  \u00b7  ' + (si + 1) + ' / ' + story.steps.length;
  $('stText').innerHTML = mdLite(st.text || st.narration || '') + (n ? ' <small class="sid">' + esc(n.label) + '</small>' : '');
  $('stBar').style.width = (100 * (si + 1) / story.steps.length) + '%';
  if (!n) return;
  const nv = naturalView(n), same = S.view === nv.view && (S.scope === nv.scope || POS.has(n.id));
  if (!same) go({ ...nv, sel: n.id, to: null }, { noHist: true }); else { select(n); centerOn(n.id, Math.max(T.k, .8)); }
  if (st.to && byId(st.to) && POS.has(st.to)) { const p = bfsPath(st.node, st.to); if (p.length) showPath(p, true); }
}
$('prevBtn').onclick = () => stepStory(-1); $('nextBtn').onclick = () => stepStory(1); $('endBtn').onclick = endStory;
$('autoBtn').onclick = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; $('autoBtn').classList.remove('on'); } else { $('autoBtn').classList.add('on'); autoTimer = setInterval(() => { if (si >= story.steps.length - 1) { clearInterval(autoTimer); autoTimer = null; $('autoBtn').classList.remove('on'); } else stepStory(1); }, 6000); } };
$('storyBtn').onclick = e => { e.stopPropagation(); const st = BP.overlay.stories, mine = st.filter(s => !s.auto);
  openMenu($('storyBtn'), [{ label: '+ New story\u2026', desc: 'record steps from the diagram', run: () => startBuilder() }, { sep: 1 }]
    .concat(st.map(s => ({ label: s.title, desc: s.steps.length + ' steps' + (s.auto ? ' \u00b7 auto' : ''), run: () => playStory(s.id) })))
    .concat(mine.length ? [{ sep: 1 }].concat(mine.map(s => ({ label: 'Edit: ' + s.title, run: () => startBuilder(s) }))) : [])); };
$('presentBtn').onclick = () => { const st = BP.overlay.stories; if (!story) { const s = st.find(x => x.id === 'auto-tour') || st[0]; if (!s) { toast('No stories to present'); return; } playStory(s.id); } document.body.classList.add('present'); document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); setTimeout(() => fit(), 300); };

// ----- path tool -----
function startPath(from) { pathMode = true; pathFrom = from || null; $('pathBtn').classList.add('on'); toast(from ? 'Path: click the destination card' : 'Path: click the start card, then the destination'); }
$('pathBtn').onclick = () => { if (pathMode) { pathMode = false; pathFrom = null; $('pathBtn').classList.remove('on'); } else startPath(null); };
function showPath(p, quiet) {
  if (p.length < 2) { toast('No path found within 12 hops'); return; }
  const set = new Set(p); highlight(p[0], set);
  const missing = p.filter(id => !POS.has(id));
  if (!quiet) toast(p.length - 1 + ' hops: ' + p.map(id => short((byId(id) || { label: id }).label, 16)).join(' \u2192 '));
  if (missing.length) $('counts').textContent = (p.length - 1) + ' hops (some cards are outside this view): ' + p.map(id => (byId(id) || { label: id }).label).join(' \u2192 ');
}

// ----- walk mode -----
function startWalk(id) { walkMode = true; $('walkBtn').classList.add('on'); trail = []; if (id) walkTo(id); else toast('Walk: click a card to start, then click connected cards to hop'); }
function stopWalk() { walkMode = false; $('walkBtn').classList.remove('on'); $('walk').classList.remove('on'); }
$('walkBtn').onclick = () => (walkMode ? stopWalk() : startWalk(S.sel));
function walkTo(id) {
  const n = byId(id); if (!n) return; trail.push(id); navigateTo(id);
  const hops = (list, pick, label) => { const seen = new Set(); return list.filter(e => !['in', 'inside', 'touched'].includes(e.kind) && byId(pick(e)) && !seen.has(pick(e)) && seen.add(pick(e))).slice(0, 14).map(e => '<div class="hop" data-w="' + esc(pick(e)) + '"><small>' + label + ' ' + esc(e.kind) + '</small> ' + esc(short(byId(pick(e)).label, 30)) + '</div>').join(''); };
  const w = $('walk'); w.classList.add('on');
  w.innerHTML = '<div class="shead"><b>Walk</b><button class="x" id="wx">\u00d7</button></div><div class="trail">' + trail.map((t, i) => '<a data-t="' + i + '">' + esc(short((byId(t) || { label: t }).label, 18)) + '</a>').join(' \u203A ') + '</div>' +
    '<div class="sect">DEPENDS ON</div>' + (hops(outE(id), e => e.to, '\u2192') || '<small>none</small>') + '<div class="sect">USED BY</div>' + (hops(inE(id), e => e.from, '\u2190') || '<small>none</small>') +
    '<div class="btnrow"><button id="wreplay">Replay as story</button><button id="wsave">Save as story</button></div>';
  w.querySelectorAll('[data-w]').forEach(a => a.onclick = () => walkTo(a.dataset.w)); w.querySelectorAll('[data-t]').forEach(a => a.onclick = () => { const i = +a.dataset.t; const target = trail[i]; trail = trail.slice(0, i); walkTo(target); });
  $('wx').onclick = stopWalk; $('wreplay').onclick = () => { stopWalk(); const s = trailStory(); BP.overlay.stories.push(s); buildNav(); playStory(s.id); };
  $('wsave').onclick = () => saveStory();
}
function trailStory() { return { id: 'walk-' + Date.now().toString(36), title: 'Walk: ' + (byId(trail[0]) || {}).label, steps: trail.map((id, i) => ({ node: id, text: i ? 'Then **' + (byId(id) || {}).label + '**.' : 'Start at **' + (byId(id) || {}).label + '**.' })) }; }
function saveStory(story) {
  const s = story || trailStory(), body = JSON.stringify(s, null, 1);
  if (location.protocol.startsWith('http')) fetch('/story', { method: 'POST', body }).then(r => r.ok ? toast('Saved to overlay.json') : toast('Save failed')).catch(() => toast('Save failed'));
  else { download('story-' + s.id + '.json', new Blob([body], { type: 'application/json' })); toast('Downloaded: paste it into overlay.json stories'); }
}

// ----- export -----
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function svgString() {
  const c = svg.cloneNode(true), L = M.layout, dark = !document.body.classList.contains('light');
  c.setAttribute('xmlns', NS); c.setAttribute('width', L.width); c.setAttribute('height', L.height); c.setAttribute('viewBox', '0 0 ' + L.width + ' ' + L.height);
  const vp = c.querySelector('#vp'); if (vp) vp.setAttribute('transform', '');
  c.querySelectorAll('marker').forEach(m => { m.setAttribute('markerWidth', 22); m.setAttribute('markerHeight', 22); }); // exported at 1:1
  c.removeAttribute('class'); const st = document.createElementNS(NS, 'style');
  st.textContent = 'text{font-family:system-ui,sans-serif;fill:' + (dark ? '#e4e6ea' : '#1c2230') + '}.link{fill:none}.band{fill:' + (dark ? '#ffffff08' : '#00000008') + '}.bandlabel{fill:#9a9fa8;font-weight:700}.sub,.seqlabel{fill:#9a9fa8}';
  c.insertBefore(st, c.firstChild); const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', dark ? '#1c1d20' : '#f6f7f9'); c.insertBefore(bg, st.nextSibling);
  c.querySelectorAll('.dim').forEach(e => e.classList.remove('dim'));
  return new XMLSerializer().serializeToString(c);
}
function exportSvg() { if (!M || !M.layout) return; download('codeblue-' + S.view + '.svg', new Blob([svgString()], { type: 'image/svg+xml' })); }
function exportPng() {
  if (!M || !M.layout) return; const L = M.layout, img = new Image(), url = URL.createObjectURL(new Blob([svgString()], { type: 'image/svg+xml' }));
  img.onload = () => { const c = document.createElement('canvas'), k = Math.min(2, 8000 / Math.max(L.width, L.height)); c.width = L.width * k; c.height = L.height * k; const x = c.getContext('2d'); x.scale(k, k); x.drawImage(img, 0, 0); URL.revokeObjectURL(url); c.toBlob(b => download('codeblue-' + S.view + '.png', b)); };
  img.src = url;
}
function exportJson() { if (!M || !M.layout) return; download('codeblue-' + S.view + '.json', new Blob([JSON.stringify({ view: S.view, scope: S.scope, nodes: M.layout.items.map(i => i.n), edges: M.edges }, null, 1)], { type: 'application/json' })); }


// ----- video: record a story as WebM (MP4 where the browser's MediaRecorder supports it) -----
function recorderMime() { if (typeof MediaRecorder === 'undefined') return null; return ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || null; }
async function recordStory(st, { stepMs = 2500, fps = 8 } = {}) {
  const mime = recorderMime(); if (!mime) throw new Error('This browser cannot record video (no MediaRecorder).');
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d');
  const rec = new MediaRecorder(c.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 2500000 }), chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => { rec.onstop = r; });
  const wasStory = story, wasIndex = si; story = st; si = 0; $('story').classList.add('on');
  rec.start(250);
  for (let i = 0; i < st.steps.length; i++) {
    si = i; showStep(); await new Promise(r => setTimeout(r, 350));
    const img = new Image(); const url = URL.createObjectURL(new Blob([svgString()], { type: 'image/svg+xml' }));
    await new Promise(r => { img.onload = r; img.onerror = r; img.src = url; });
    const text = (st.steps[i].text || '').replace(/[*`]/g, '');
    const t0 = Date.now();
    while (Date.now() - t0 < stepMs) {
      x.fillStyle = document.body.classList.contains('light') ? '#f6f7f9' : '#1c1d20'; x.fillRect(0, 0, 1280, 720);
      const k = Math.min(1240 / M.layout.width, 560 / M.layout.height, 1.2); x.drawImage(img, 20, 20, M.layout.width * k, M.layout.height * k);
      x.fillStyle = '#25272b'; x.fillRect(0, 600, 1280, 120); x.fillStyle = '#e0af68'; x.fillRect(0, 600, 1280 * (i + 1) / st.steps.length, 4);
      x.fillStyle = '#e4e6ea'; x.font = '600 20px system-ui'; x.fillText(st.title + '  \u00b7  ' + (i + 1) + '/' + st.steps.length, 24, 636);
      x.font = '17px system-ui'; text.match(/.{1,110}(\s|$)/g)?.slice(0, 3).forEach((ln, j) => x.fillText(ln.trim(), 24, 664 + j * 24));
      await new Promise(r => setTimeout(r, 1000 / fps));
    }
    URL.revokeObjectURL(url);
  }
  rec.stop(); await done; story = wasStory; si = wasIndex; if (!wasStory) $('story').classList.remove('on');
  return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
async function exportVideo() {
  const st = story || BP.overlay.stories.find(x => x.id === 'auto-tour') || BP.overlay.stories[0]; if (!st) { toast('No story to record'); return; }
  toast('Recording "' + st.title + '" \u2026 keep this tab visible'); try { const r = await recordStory(st); download('codeblue-' + st.id + '.' + r.ext, r.blob); toast('Saved .' + r.ext); } catch (e) { toast(e.message); }
}

// ----- boot -----
window.__errors = [];
addEventListener('error', e => { window.__errors.push(String(e.message)); document.body.dataset.errors = window.__errors.join(' | '); });
BP.meta = BP.meta || {}; BP.overlay = BP.overlay || {}; BP.overlay.stories = BP.overlay.stories || []; BP.overlay.diagrams = BP.overlay.diagrams || [];
$('repos').textContent = (BP.meta.repos || []).join(' + '); document.title = 'CodeBlue \u2014 ' + (BP.meta.repos || []).join(', ');
(function initTheme() { let t = '__THEME__'; try { t = localStorage.getItem('cb-theme') || t; } catch (e) { /* storage blocked */ } if (!t && matchMedia('(prefers-color-scheme: light)').matches) t = 'light'; if (t === 'light') document.body.classList.add('light'); })();
addEventListener('hashchange', () => { if (location.hash !== hashOf() && readHash(location.hash)) { renderView(); if (S.sel && byId(S.sel)) { openSide(byId(S.sel)); centerOn(S.sel, .8); } } });
if (!readHash(location.hash)) { Object.assign(S, { view: BP.nodes.some(n => n.kind === 'comp') ? 'architecture' : 'module' }); }
buildNav(); renderView(); if (S.sel && byId(S.sel)) { openSide(byId(S.sel)); centerOn(S.sel, .8); }
// ?selftest renders every view (and a scoped variant per node kind) and reports counts, so tests need one page load.
if (/selftest/.test(location.search)) {
  const res = {}, keep = { ...S };
  const run = (key, spec) => { try { Object.assign(S, { scope: null, to: null, id: null, sel: null }, spec); M = viewModel(); draw(); res[key] = M && M.layout ? modelSize(M) : (M && M.empty ? 'empty' : 0); } catch (e) { res[key] = 'ERROR ' + e.message; } };
  for (const v of viewList()) run(v.type + (v.id ? ':' + v.id : ''), { view: v.type, id: v.id });
  for (const k of ['repo', 'comp', 'file', 'sym', 'route', 'table', 'session', 'job']) { const n = BP.nodes.find(x => x.kind === k); if (n) { const nv = naturalView(n); run('scoped:' + k, { view: nv.view, scope: nv.scope }); } }
  Object.assign(S, keep); document.body.dataset.selftest = JSON.stringify(res); renderView();
}
if (/recordtest/.test(location.search)) {
  const st = { id: 'rt', title: 'record test', steps: BP.overlay.stories[0].steps.slice(0, 2) };
  recordStory(st, { stepMs: 600, fps: 6 }).then(r => { document.body.dataset.record = r.ext + ':' + r.blob.size; }).catch(e => { document.body.dataset.record = 'ERROR ' + e.message; });
}
document.body.dataset.ready = '1'; document.body.dataset.cards = String(modelSize(M)); document.body.dataset.view = S.view;
