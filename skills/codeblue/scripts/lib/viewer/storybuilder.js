// ===== story builder: author or edit a story in the viewer (add steps from the selected card, reorder, preview, save) =====
let BUILD = null;  // { story, edit } while building, else null
const slugify = s => String(s || 'story').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'story';

function startBuilder(existing, first) {
  if (story) endStory();
  BUILD = existing ? { story: JSON.parse(JSON.stringify(existing)), edit: true } : { story: { id: '', title: 'My story', steps: [] }, edit: false };
  document.body.classList.add('building'); drawBuilder();
  if (first) addBuilderStep(first); else toast(existing ? 'Editing story' : 'Select a card, then press "Add step"');
}
function stopBuilder() { BUILD = null; document.body.classList.remove('building'); $('builder').classList.remove('on'); }

function addBuilderStep(card) {
  const n = card || (S.sel && byId(S.sel)); if (!n) { toast('Select a card first'); return; }
  BUILD.story.steps.push({ node: n.id, text: n.summary || 'About **' + n.label + '**.' }); drawBuilder(); toast('Step ' + BUILD.story.steps.length + ' added');
}
function setPathEnd(n) { const s = BUILD.story.steps[BUILD.story.steps.length - 1]; if (!s || s.node === n.id) { toast('Pick a different card as the path end'); return; } s.to = n.id; drawBuilder(); toast('Path end set'); }
function moveStep(i, d) { const s = BUILD.story.steps, j = i + d; if (j < 0 || j >= s.length) return; [s[i], s[j]] = [s[j], s[i]]; drawBuilder(); }

function drawBuilder() {
  const b = $('builder'), st = BUILD.story; b.classList.add('on');
  b.innerHTML = '<div class="shead"><b>' + (BUILD.edit ? 'Edit story' : 'New story') + '</b><button class="x" id="bx" title="Cancel">\u00d7</button></div>' +
    '<input id="bTitle" value="' + esc(st.title) + '" aria-label="Story title">' +
    '<div class="btnrow"><button id="bAdd">+ Add step (selected card)</button></div>' +
    (st.steps.length ? '' : '<small>No steps yet. Click a card in the diagram, then add it.</small>') +
    st.steps.map((s, i) => { const n = byId(s.node); return '<div class="bstep" data-i="' + i + '"><div class="bhead"><b>' + (i + 1) + '</b> <span>' + esc(n ? short(n.label, 26) : s.node + ' (missing)') + '</span>' +
      '<span class="bctl"><button data-m="-1" title="Move up">\u2191</button><button data-m="1" title="Move down">\u2193</button><button data-to title="Draw the path from this step to the selected card">\u2192 path</button><button data-del title="Remove step">\u00d7</button></span></div>' +
      (s.to ? '<small>path to ' + esc((byId(s.to) || { label: s.to }).label) + ' <a data-clr>clear</a></small>' : '') +
      '<textarea rows="3" aria-label="Step ' + (i + 1) + ' text">' + esc(s.text || '') + '</textarea></div>'; }).join('') +
    '<div class="btnrow"><button id="bPrev">Preview</button><button id="bSave" class="primary">Save</button><button id="bCancel">Cancel</button></div>' +
    '<small>Text supports **bold** and `code`. Saved to overlay.json under <code>CB serve</code>, otherwise downloaded.</small>';
  $('bx').onclick = $('bCancel').onclick = stopBuilder; $('bAdd').onclick = () => addBuilderStep();
  $('bTitle').oninput = e => { st.title = e.target.value; };
  b.querySelectorAll('.bstep').forEach(row => {
    const i = +row.dataset.i, s = st.steps[i];
    row.querySelector('textarea').oninput = e => { s.text = e.target.value; };
    row.querySelectorAll('[data-m]').forEach(x => x.onclick = () => moveStep(i, +x.dataset.m));
    row.querySelector('[data-del]').onclick = () => { st.steps.splice(i, 1); drawBuilder(); };
    row.querySelector('[data-to]').onclick = () => { if (!S.sel || S.sel === s.node) { toast('Select a different card as the path end'); return; } s.to = S.sel; drawBuilder(); };
    const c = row.querySelector('[data-clr]'); if (c) c.onclick = () => { delete s.to; drawBuilder(); };
  });
  $('bPrev').onclick = previewBuilder; $('bSave').onclick = saveBuilder;
}

function builtStory() {
  const st = BUILD.story; if (!st.id) st.id = 'story-' + slugify(st.title) + '-' + Date.now().toString(36).slice(-4);
  return { id: st.id, title: st.title.trim() || 'Untitled story', steps: st.steps.filter(s => byId(s.node)).map(s => ({ node: s.node, ...(s.to ? { to: s.to } : {}), text: s.text || '' })) };
}
function previewBuilder() {
  if (!BUILD.story.steps.length) { toast('Add a step first'); return; }
  const s = builtStory(); BP.overlay.stories = BP.overlay.stories.filter(x => x.id !== s.id).concat(s); playStory(s.id);
}
function saveBuilder() {
  if (!BUILD.story.steps.length) { toast('Add at least one step'); return; }
  const s = builtStory(); BP.overlay.stories = BP.overlay.stories.filter(x => x.id !== s.id).concat(s); buildNav();
  saveStory(s); stopBuilder();
}
document.body.classList.toggle('noanim', !S.anim); // saved "Animate links" choice
