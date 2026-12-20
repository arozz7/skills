// Table model: sortable, filterable list (used by the Tests view). Rows are { n, status, ... } and open the inspector on click.
let TSORT = { key: 'status', dir: 1 }, TFILTER = '';
const STATUS_ORDER = { untested: 0, indirect: 1, direct: 2 };
const STATUS_LABEL = { untested: '\u2717 untested', indirect: '! indirect', direct: '\u2713 tested' };
function tableValue(r, key) { return key === 'status' ? STATUS_ORDER[r.status] : key === 'n' ? r.n.label.toLowerCase() : r[key] == null ? -1 : r[key]; }
function drawTable(host) {
  host.style.display = 'block';
  const { rows, cnt, tableCols } = M, q = TFILTER.toLowerCase();
  let list = rows.filter(r => !q || r.status === q || r.n.id.toLowerCase().includes(q));
  list = list.slice().sort((a, b) => { const x = tableValue(a, TSORT.key), y = tableValue(b, TSORT.key); return (x < y ? -1 : x > y ? 1 : 0) * TSORT.dir || a.n.label.localeCompare(b.n.label); });
  const total = Math.max(1, rows.length), pct = k => Math.round(100 * cnt[k] / total);
  host.innerHTML = '<div class="tsum"><div class="tbar"><i class="t-direct" style="flex:' + cnt.direct + '"></i><i class="t-indirect" style="flex:' + cnt.indirect + '"></i><i class="t-untested" style="flex:' + cnt.untested + '"></i></div>' +
    '<span class="chipf" data-f="direct">\u2713 tested ' + cnt.direct + ' (' + pct('direct') + '%)</span><span class="chipf" data-f="indirect">! indirect ' + cnt.indirect + '</span><span class="chipf" data-f="untested">\u2717 untested ' + cnt.untested + ' (' + pct('untested') + '%)</span>' +
    '<input id="tq" placeholder="Filter files\u2026" value="' + esc(TFILTER) + '" aria-label="Filter files"><span class="tnote">' + list.length + ' of ' + rows.length + '</span></div>' +
    '<div class="twrap"><table class="dt"><thead><tr>' + tableCols.map(([k, l]) => '<th data-k="' + k + '" class="' + (TSORT.key === k ? 'sorted' : '') + '">' + l + (TSORT.key === k ? (TSORT.dir > 0 ? ' \u25b2' : ' \u25bc') : '') + '</th>').join('') + '</tr></thead><tbody>' +
    list.slice(0, 500).map(r => '<tr data-id="' + esc(r.n.id) + '" class="' + (S.sel === r.n.id ? 'sel' : '') + '" tabindex="0"><td><span class="st st-' + r.status + '">' + STATUS_LABEL[r.status] + '</span></td><td title="' + esc(r.n.id) + '">' + esc(short(relPath(r.n), 56)) + '</td><td>' + esc(r.comp) + '</td><td>' + r.lines + '</td><td>' + r.used + '</td><td>' + (r.cov == null ? '\u2013' : r.cov + '%') + '</td><td>' + (r.hot ? r.hot.toFixed(1) : '\u2013') + '</td></tr>').join('') +
    '</tbody></table>' + (list.length > 500 ? '<div class="tmore">Showing 500 of ' + list.length + '. Use the filter to narrow down.</div>' : '') + (!list.length ? '<div class="tmore">No file matches this filter.</div>' : '') + '</div>';
  host.querySelectorAll('th').forEach(th => th.onclick = () => { TSORT = { key: th.dataset.k, dir: TSORT.key === th.dataset.k ? -TSORT.dir : 1 }; drawTable(host); });
  host.querySelectorAll('tbody tr').forEach(tr => { const open = () => { const n = byId(tr.dataset.id); S.sel = n.id; openSide(n); location.hash = hashOf(); host.querySelectorAll('tr.sel').forEach(x => x.classList.remove('sel')); tr.classList.add('sel'); }; tr.onclick = open; tr.onkeydown = e => { if (e.key === 'Enter') open(); }; tr.ondblclick = () => drill(byId(tr.dataset.id)); });
  host.querySelectorAll('.chipf').forEach(c => c.onclick = () => { TFILTER = TFILTER === c.dataset.f ? '' : c.dataset.f; drawTable(host); });
  const tq = host.querySelector('#tq'); tq.oninput = () => { TFILTER = tq.value; drawTable(host); const t2 = host.querySelector('#tq'); t2.focus(); t2.setSelectionRange(TFILTER.length, TFILTER.length); };
}
