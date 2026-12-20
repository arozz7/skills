// Slide deck for `CB present`: one self-contained HTML file, a slide per story step, with a diagram per slide.
import { renderSvg } from './render.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');

function viewFor(bp, n) {
  const byId = new Map(bp.nodes.map(x => [x.id, x]));
  if (n.kind === 'repo') return { type: 'architecture' };
  if (n.kind === 'comp') return { type: 'module', scope: n.id };
  if (n.kind === 'file') return { type: 'module', scope: n.comp };
  if (n.kind === 'sym' || n.kind === 'route') { const f = byId.get(n.file); return { type: 'module', scope: f && f.comp }; }
  if (n.kind === 'table') return { type: 'erd' };
  if (n.kind === 'session') return { type: 'changes' };
  if (['job', 'folder', 'sched'].includes(n.kind)) return { type: 'schedule' };
  return { type: 'architecture' };
}

export function buildDeck(bp, story, { theme = 'dark' } = {}) {
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  const slides = [`<section><h1>${esc(story.title)}</h1><p class="sub">${esc((bp.meta.repos || []).join(', '))}</p>${
    Object.values(bp.stack || {}).map(s => `<p class="sub">${esc(s.repo)} — ${esc(s.shape)} · ${esc(s.languages.slice(0, 3).map(l => l.lang).join(', '))}</p>`).join('')}</section>`];
  story.steps.forEach((st, i) => {
    const n = byId.get(st.node) || { id: st.node, label: st.node, kind: '?' };
    const svg = n.kind === '?' ? '' : renderSvg(bp, viewFor(bp, n)).replace(/<svg /, '<svg preserveAspectRatio="xMidYMid meet" ');
    slides.push(`<section><div class="meta"><span class="k">${esc(n.kind)}</span> <span class="n">${i + 1} / ${story.steps.length}</span></div><h2>${esc(n.label)}</h2><div class="id">${esc(n.id)}</div><p class="text">${md(st.text || st.narration || n.summary || '')}</p><div class="fig">${svg}</div></section>`);
  });
  const light = theme === 'light';
  return `<!doctype html><meta charset="utf8"><title>${esc(story.title)} — CodeBlue</title><style>
:root{--bg:${light ? '#f6f7fb' : '#0e1116'};--fg:${light ? '#1a2030' : '#d7dde6'};--mut:${light ? '#5a6478' : '#8a93a6'};--acc:#7aa2f7}
body{margin:0;background:var(--bg);color:var(--fg);font:18px system-ui,sans-serif}section{display:none;min-height:100vh;box-sizing:border-box;padding:40px 56px}
section.on{display:block}h1{font-size:44px;margin:12vh 0 8px}h2{margin:8px 0 2px;font-size:32px}.sub,.id,.meta{color:var(--mut)}.id{font:13px ui-monospace,monospace}
.k{background:var(--acc);color:#0e1116;border-radius:4px;padding:1px 8px;font-size:12px;text-transform:uppercase}.text{max-width:900px;line-height:1.5}
.fig{overflow:auto;border:1px solid #39445a;border-radius:8px;margin-top:16px;max-height:52vh}.fig svg{max-width:100%;height:auto;display:block}code{background:#7aa2f722;padding:0 4px;border-radius:3px}
.nav{position:fixed;bottom:12px;right:20px;color:var(--mut);font-size:13px}@media print{section{display:block;page-break-after:always;min-height:auto}.nav{display:none}}
</style>${slides.join('')}<div class="nav">← → to move · F fullscreen · print for PDF</div><script>
const s=[...document.querySelectorAll('section')];let i=0;const go=n=>{i=Math.max(0,Math.min(s.length-1,n));s.forEach((x,j)=>x.classList.toggle('on',j===i));location.hash=i;};
addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown')go(i+1);else if(e.key==='ArrowLeft'||e.key==='PageUp')go(i-1);else if(e.key==='f')document.documentElement.requestFullscreen&&document.documentElement.requestFullscreen();});
go(+location.hash.slice(1)||0);</script>`;
}
