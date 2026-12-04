/* =====================================================================
   WatchShop — shared UI helpers (used by the PHP/MySQL app and the
   GitHub Pages demo).  No libraries.  Everything uses event delegation,
   so it keeps working after a page is re-rendered.
   ===================================================================== */
(function () {
  const store = { get: k => { try { return localStorage.getItem(k) } catch (e) { return null } },
                  set: (k, v) => { try { localStorage.setItem(k, v); return true } catch (e) { return false } } };
  const root = document.documentElement, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SVG = p => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', err: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5h.01"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
  };
  const lang = () => store.get('lang') || 'en';
  const T = (en, bn) => lang() === 'bn' ? bn : en;

  /* ---------- theme & language ---------- */
  function applyTheme(t) { root.dataset.theme = t; $$('#themeBtn').forEach(b => b.innerHTML = SVG(t === 'dark' ? IC.sun : IC.moon)); }
  function applyLang() {
    const l = lang(); root.lang = l;
    $$('.i18n').forEach(s => { if (s.dataset[l] != null) s.textContent = s.dataset[l]; });
    $$('[data-ph-en]').forEach(i => i.placeholder = i.dataset['ph' + (l === 'bn' ? 'Bn' : 'En')]);
    $$('#langBtn').forEach(b => b.textContent = l === 'bn' ? 'English' : 'বাংলা');
  }

  /* ---------- toasts ---------- */
  function toastBox() { let b = $('#toasts'); if (!b) { b = document.createElement('div'); b.id = 'toasts'; document.body.appendChild(b); } return b; }
  function toast(msg, type = 'ok') {
    const t = document.createElement('div'); t.className = 'toast ' + type;
    t.innerHTML = `<span class="ti">${SVG(type === 'err' ? IC.err : IC.ok)}</span><span>${esc(msg)}</span><button aria-label="Close">${SVG(IC.x)}</button>`;
    toastBox().appendChild(t);
    const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 260); };
    t.querySelector('button').onclick = kill; setTimeout(kill, type === 'err' ? 7000 : 4200);
  }

  /* ---------- modal & confirm (native <dialog>) ---------- */
  function confirmBox(msg, { ok = T('Yes, continue', 'হ্যাঁ, চালিয়ে যান'), danger = true } = {}) {
    return new Promise(res => {
      const d = document.createElement('dialog'); d.className = 'modal sm';
      d.innerHTML = `<form method="dialog"><h3>${esc(T('Are you sure?', 'আপনি কি নিশ্চিত?'))}</h3><p class="muted">${esc(msg)}</p>
        <div class="row end"><button class="btn ghost" value="no">${esc(T('Cancel', 'বাতিল'))}</button><button class="btn ${danger ? 'dangerfill' : 'primary'}" value="yes">${esc(ok)}</button></div></form>`;
      document.body.appendChild(d); d.showModal();
      d.addEventListener('close', () => { res(d.returnValue === 'yes'); d.remove(); });
    });
  }
  function openModal(sel) { const d = $(sel); if (d && !d.open) { d.showModal(); setTimeout(() => d.querySelector('input:not([type=hidden]),select')?.focus(), 30); } }

  /* ---------- SQL formatter + highlighter (for the "SQL" panel) ---------- */
  const KW = 'SELECT|FROM|WHERE|AND|OR|NOT|IN|EXISTS|JOIN|LEFT|RIGHT|INNER|ON|USING|GROUP|BY|ORDER|HAVING|LIMIT|AS|DISTINCT|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CASE|WHEN|THEN|ELSE|END|IS|NULL|LIKE|BETWEEN|DESC|ASC|UNION|ALL|INTERVAL|DAY|MONTH|SHOW|DESCRIBE|EXPLAIN|IF|WITH|BEGIN|COMMIT|ROLLBACK|TRANSACTION|CREATE|TABLE|VIEW|TRIGGER|PRAGMA';
  const FN = 'COUNT|SUM|MAX|MIN|AVG|COALESCE|CONCAT|DATE|DATE_SUB|DATE_ADD|DATE_FORMAT|CURDATE|NOW|DAYNAME|DAYOFWEEK|ROUND|FIELD|YEAR|MONTH|IFNULL|STRFTIME|DATETIME|UPPER|LOWER|LAST_INSERT_ID|LAST_INSERT_ROWID';
  const BREAK = /^(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|SET|LEFT JOIN|JOIN|UNION)\b/i;
  function fmtSql(sql) {
    sql = String(sql).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
    let out = '', depth = 0, q = null;
    for (let i = 0; i < sql.length; i++) {
      const c = sql[i];
      if (q) { out += c; if (c === q) q = null; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; out += c; continue; }
      if (c === '(') depth++; if (c === ')') depth--;
      if (depth === 0 && c === ' ' && BREAK.test(sql.slice(i + 1)) && !/LEFT$/i.test(out)) { out += '\n'; continue; }
      if (depth === 0 && c === ' ' && /^(AND|OR)\b/i.test(sql.slice(i + 1)) && /\n(WHERE|HAVING)[^\n]*$/i.test(out) && !/BETWEEN\s+\S+$/i.test(out)) { out += '\n  '; continue; }
      out += c;
    }
    return out;
  }
  function hlSql(sql) {
    const re = new RegExp(`('(?:[^'\\\\]|\\\\.)*'|"[^"]*"|\`[^\`]*\`)|\\b(${KW})\\b|\\b(${FN})(?=\\s*\\()|\\b(\\d+(?:\\.\\d+)?)\\b`, 'gi');
    let out = '', last = 0, m;
    while ((m = re.exec(sql))) {
      out += esc(sql.slice(last, m.index));
      out += m[1] ? `<i class="s">${esc(m[1])}</i>` : m[2] ? `<i class="k">${esc(m[2].toUpperCase())}</i>` : m[3] ? `<i class="f">${esc(m[3].toUpperCase())}</i>` : `<i class="n">${esc(m[4])}</i>`;
      last = re.lastIndex;
    }
    return out + esc(sql.slice(last));
  }
  // put the real parameter values into the "?" placeholders so the query can be read (and pasted into phpMyAdmin)
  function inline(sql, p = []) {
    let i = 0, q = null, out = '';
    for (const c of sql) {
      if (q) { out += c; if (c === q) q = null; continue; }
      if (c === "'" || c === '"') { q = c; out += c; continue; }
      if (c === '?' && i < p.length) { const v = p[i++]; out += v === null || v === undefined ? 'NULL' : (typeof v === 'number' ? v : `'${String(v).replace(/'/g, "''").slice(0, 120)}'`); continue; }
      out += c;
    }
    return out;
  }
  function label(sql) { const m = String(sql).match(/\/\*\s*([\s\S]*?)\s*\*\//); return m ? m[1] : (String(sql).trim().split(/\s+/)[0] || 'SQL').toUpperCase() + ' query'; }
  function qItem(x) {
    const full = fmtSql(inline(x.sql, x.p || [])), kind = (full.match(/^\w+/) || ['SQL'])[0].toUpperCase();
    const info = x.err ? `<span class="qerr">${esc(x.err)}</span>` : (kind === 'SELECT' || kind === 'SHOW' || kind === 'WITH' ? `${x.n ?? 0} ${T('row(s)', 'সারি')}` : `${x.n ?? 0} ${T('row(s) affected', 'সারি পরিবর্তন')}`);
    return `<div class="qitem ${x.err ? 'bad' : ''}"><div class="qhead"><span class="qk ${kind.toLowerCase()}">${kind}</span><b>${esc(label(x.sql))}</b><span class="qm">${info} · ${(+x.ms || 0).toFixed(2)} ms</span>
      <button class="qcopy" title="Copy" data-copy="${esc(full)}">${SVG(IC.copy)}</button></div><pre class="sql">${hlSql(full)}</pre>${x.note ? `<div class="qnote">⚡ ${esc(x.note)}</div>` : ''}</div>`;
  }
  function renderSql(log = [], prev = null, opt = {}) {
    let fab = $('#sqlfab'), pn = $('#sqlpanel');
    if (!fab) {
      fab = document.createElement('button'); fab.id = 'sqlfab'; fab.className = 'sqlfab'; fab.setAttribute('data-sqlpanel', '');
      pn = document.createElement('aside'); pn.id = 'sqlpanel'; pn.className = 'sqlpanel';
      document.body.append(fab, pn);
    }
    const n = log.length + (prev ? prev.log.length : 0);
    fab.innerHTML = `${SVG(IC.db)}<span>SQL</span><b>${n}</b>`;
    fab.classList.toggle('pulse', !!prev);
    pn.innerHTML = `<div class="sqlhead"><div><b>${esc(T('SQL queries behind this page', 'এই পেজের পেছনের SQL কোয়েরি'))}</b><small>${esc(opt.engine || '')}</small></div>
      <button class="btn ghost icon-btn" data-sqlpanel aria-label="Close">${SVG(IC.x)}</button></div><div class="sqlbody">
      ${opt.pma ? `<a class="btn sm pma" href="${esc(opt.pma)}" target="_blank" rel="noopener">${SVG(IC.ext)} ${esc(T('Open database in phpMyAdmin', 'phpMyAdmin-এ ডেটাবেস খুলুন'))}</a>` : ''}
      ${prev && prev.log.length ? `<div class="qgroup"><h5>${esc(T('Last action', 'শেষ অ্যাকশন'))}: ${esc(prev.title || '')}</h5>${prev.log.map(qItem).join('')}</div>` : ''}
      <div class="qgroup"><h5>${esc(T('Loading this page', 'এই পেজ লোড'))} · ${log.length} ${esc(T('queries', 'টি কোয়েরি'))}</h5>${log.map(qItem).join('') || '<p class="muted small">—</p>'}</div></div>`;
  }

  /* ---------- live totals on sale / purchase forms ---------- */
  const money = n => '৳ ' + Math.round(n).toLocaleString('en-US');
  function calc() {
    $$('form[data-calc]').forEach(f => {
      let sum = 0, cnt = 0;
      $$('tbody tr', f).forEach(r => {
        const p = +($('.price', r)?.value || 0), q = +($('.qty', r)?.value || 0), line = p * q; sum += line; if ($('select', r)?.value) cnt += q;
        const lt = $('.line', r); if (lt) lt.textContent = money(line);
      });
      const disc = Math.min(+($('[name=discount]', f)?.value || 0), sum), total = Math.max(sum - disc, 0), paidEl = $('[name=paid]', f), paid = Math.min(+(paidEl?.value || 0), total);
      const set = (id, v) => { const el = $('#' + id, f); if (el) el.textContent = v; };
      set('subtotal', money(sum)); set('disc', '− ' + money(disc)); set('total', money(total)); set('due', money(total - paid)); set('count', cnt);
      if (paidEl) paidEl.max = total || '';
      const fb = $('[data-fill-paid]', f); if (fb) fb.dataset.v = total;
    });
  }
  function serialFor(sel) {
    const o = sel.selectedOptions[0]; if (!o || !o.dataset.prefix) return '';
    const tb = sel.closest('tbody'), same = $$('select', tb).filter(s => s.value === sel.value), k = same.indexOf(sel);
    return o.dataset.prefix + '-' + String(+o.dataset.next + k).padStart(4, '0');
  }
  function refreshSerials(tb) {
    $$('tr', tb).forEach(r => { const s = $('select', r), inp = $('[data-serial]', r); if (s && inp && (inp.dataset.auto === '1' || !inp.value)) { inp.value = serialFor(s); inp.dataset.auto = '1'; } });
  }

  /* ---------- table sort / search / chip filter ---------- */
  function cellVal(td) {
    if (!td) return '';
    if (td.dataset.v != null) { const v = td.dataset.v; return /^-?\d+(\.\d+)?$/.test(v) ? +v : v.toLowerCase(); }
    const t = td.textContent.trim(), c = t.replace(/[৳,#\s]/g, '');
    return /^-?\d+(\.\d+)?$/.test(c) ? +c : t.toLowerCase();
  }
  function sortBy(th) {
    const table = th.closest('table'), idx = [...th.parentNode.children].indexOf(th), tb = table.tBodies[0];
    const dir = th.classList.contains('asc') ? -1 : 1;
    $$('th', th.parentNode).forEach(x => x.classList.remove('asc', 'desc')); th.classList.add(dir === 1 ? 'asc' : 'desc');
    const rows = [...tb.rows].filter(r => !r.classList.contains('empty'));
    rows.sort((a, b) => { const x = cellVal(a.cells[idx]), y = cellVal(b.cells[idx]); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
    rows.forEach(r => { tb.appendChild(r); const sub = r.nextSub; if (sub) tb.appendChild(sub); });
  }
  function applyFilter(scope) {
    const box = scope ? $(scope) : null; if (!box) return;
    const s = ($(`[data-search="${scope}"]`)?.value || '').toLowerCase().trim();
    const chip = $(`[data-filter-for="${scope}"] .chip.on`), f = chip ? chip.dataset.filter : '';
    let shown = 0;
    $$('tbody tr:not(.empty):not(.sub), .pcard', box).forEach(r => {
      const ok = (!s || r.textContent.toLowerCase().includes(s)) && (!f || (' ' + (r.dataset.tags || '') + ' ').includes(' ' + f + ' '));
      r.style.display = ok ? '' : 'none'; if (ok) shown++;
    });
    const nf = $('.nofound', box); if (nf) nf.hidden = shown > 0;
    const cnt = $(`[data-count-for="${scope}"]`); if (cnt) cnt.textContent = shown;
  }

  /* ---------- clocks ---------- */
  function setClocks() {
    const n = new Date(), sec = n.getHours() % 12 * 3600 + n.getMinutes() * 60 + n.getSeconds();
    $$('.clock').forEach(c => { c.querySelector('.h').style.animationDelay = -sec + 's'; c.querySelector('.m').style.animationDelay = -(sec % 3600) + 's'; c.querySelector('.s').style.animationDelay = -(sec % 60) + 's'; });
  }

  /* ---------- one place for all events ---------- */
  document.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('#themeBtn')) { const v = root.dataset.theme === 'dark' ? 'light' : 'dark'; store.set('theme', v); applyTheme(v); return; }
    if (t.closest('#langBtn')) { store.set('lang', lang() === 'bn' ? 'en' : 'bn'); applyLang(); return; }
    if (t.closest('[data-menu]')) { document.body.classList.toggle('nav-open'); return; }
    if (t.closest('[data-sqlpanel]')) { document.body.classList.toggle('sql-open'); return; }
    const cp = t.closest('[data-copy]'); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => toast(T('Query copied', 'কোয়েরি কপি হয়েছে'))); return; }
    const mo = t.closest('[data-modal-open]'); if (mo) { ev.preventDefault(); openModal(mo.dataset.modalOpen); return; }
    const mc = t.closest('[data-modal-close]'); if (mc) { mc.closest('dialog')?.close(); return; }
    if (t.tagName === 'DIALOG' && t.classList.contains('modal')) { t.close(); return; }      // click on backdrop
    const cf = t.closest('[data-confirm]');
    if (cf && !cf.dataset.ok) { ev.preventDefault(); ev.stopImmediatePropagation();
      if (await confirmBox(cf.dataset.confirm)) { cf.dataset.ok = '1'; cf.click(); delete cf.dataset.ok; } return; }
    const th = t.closest('table.sortable thead th:not(.nosort)'); if (th) { sortBy(th); return; }
    const ch = t.closest('[data-filter-for] .chip'); if (ch) { ev.preventDefault(); $$('.chip', ch.parentNode).forEach(c => c.classList.toggle('on', c === ch)); applyFilter(ch.parentNode.dataset.filterFor); return; }
    const add = t.closest('[data-add-row]');
    if (add) { const tb = $(add.dataset.addRow), r = tb.rows[0].cloneNode(true);
      $$('input', r).forEach(i => { i.value = i.dataset.def || ''; delete i.dataset.auto; }); $$('select', r).forEach(s => s.value = '');
      const lt = $('.line', r); if (lt) lt.textContent = money(0); tb.appendChild(r); $('select', r)?.focus(); calc(); return; }
    const del = t.closest('.del-row'); if (del) { const tb = del.closest('tbody'); if (tb.rows.length > 1) { del.closest('tr').remove(); refreshSerials(tb); } calc(); return; }
    const fp = t.closest('[data-fill-paid]'); if (fp) { const i = fp.closest('form').querySelector('[name=paid]'); i.value = fp.dataset.v || 0; calc(); return; }
    const tr = t.closest('tr[data-href]'); if (tr && !t.closest('a,button,input,select,form,summary,details')) { location.href = tr.dataset.href; return; }
  }, true);
  document.addEventListener('change', ev => {
    const s = ev.target;
    if (s.matches('select[data-autoprice]')) { const r = s.closest('tr'), p = $('.price', r); p.value = s.selectedOptions[0]?.dataset.price || '';
      if ($('[data-serial]', r)) refreshSerials(s.closest('tbody')); }
    if (s.matches('input[type=file][data-preview]') && s.files[0]) { const im = $(s.dataset.preview); if (im) im.src = URL.createObjectURL(s.files[0]); }
    if (s.matches('[data-autosubmit]')) s.form.requestSubmit();
    calc();
  });
  document.addEventListener('input', ev => {
    const i = ev.target;
    if (i.matches('[data-serial]')) i.dataset.auto = '';
    if (i.dataset.search) applyFilter(i.dataset.search);
    calc();
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') document.body.classList.remove('nav-open', 'sql-open');
    if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { const s = $('#topSearch'); if (s) { ev.preventDefault(); s.focus(); } }
  });

  /* ---------- run after every page render ---------- */
  function init() {
    applyTheme(root.dataset.theme || store.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
    applyLang(); setClocks(); calc();
    $$('tbody[data-serials]').forEach(refreshSerials);
    $$('[data-flash]').forEach(f => { toast(f.dataset.flash, f.dataset.type || 'ok'); f.remove(); });
    $$('table.sortable tbody tr.sub').forEach(s => { if (s.previousElementSibling) s.previousElementSibling.nextSub = s; });
  }
  window.UI = { init, toast, confirm: confirmBox, openModal, renderSql, fmtSql, hlSql, inline, applyLang, applyTheme, applyFilter, store, T };
})();
