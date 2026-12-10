/* =====================================================================
   WatchShop — GitHub Pages edition of our PHP + MySQL project.
   GitHub Pages cannot run PHP or MySQL, so the same database (same tables,
   keys, triggers and views — see schema.sql) runs in the browser with
   SQLite (sql.js / WebAssembly).  Every page shows the exact SQL it runs
   (the "SQL" button).  The MySQL version of every query: database/queries.sql
   ===================================================================== */
const store = UI.store;
const DBKEY = 'watchshop_db_v1';
let SQL, db, flashMsg = null, QLOG = [], QPREV = null;

/* ---------------- database helpers (every query is logged) ---------------- */
function logq(sql, p, t0, n, extra = {}) { QLOG.push({ sql, p: [...(p || [])], ms: performance.now() - t0, n, ...extra }); }
function rows(sql, p = []) {
  const t0 = performance.now();
  try { const st = db.prepare(sql); st.bind(p); const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); logq(sql, p, t0, out.length); return out; }
  catch (x) { logq(sql, p, t0, 0, { err: x.message }); throw x; }
}
const one = (s, p) => rows(s, p)[0] || null;
const val = (s, p) => { const r = one(s, p); return r ? Object.values(r)[0] : null; };
function run(sql, p = [], note = '') {
  const t0 = performance.now();
  try { db.run(sql, p); logq(sql, p, t0, db.getRowsModified(), { note }); return db.exec('SELECT last_insert_rowid()')[0].values[0][0]; }
  catch (x) { logq(sql, p, t0, 0, { err: x.message, note }); throw x; }
}
function tx(label, fn) {                                   // transaction: all or nothing
  db.exec('BEGIN'); QLOG.push({ sql: `/* ${label} */ BEGIN TRANSACTION`, p: [], ms: 0, n: 0 });
  try { const r = fn(); db.exec('COMMIT'); QLOG.push({ sql: '/* Save everything */ COMMIT', p: [], ms: 0, n: 0 }); save(); return r; }
  catch (x) { db.exec('ROLLBACK'); QLOG.push({ sql: '/* Error: undo everything */ ROLLBACK', p: [], ms: 0, n: 0 }); throw x; }
}
function save() {
  const bytes = db.export(); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  if (!store.set(DBKEY, btoa(bin))) UI.toast('Browser storage is full — changes will be lost on reload.', 'err');
  db.exec('PRAGMA foreign_keys = ON');
}
async function freshDB() { db = new SQL.Database(); db.exec(await (await fetch('schema.sql')).text()); save(); }
function dberr(x) {
  const m = String(x.message || x);
  if (m.includes('UNIQUE') && m.includes('serial_no')) return 'This serial number is already sold. Each watch needs a unique serial.';
  if (m.includes('UNIQUE') && m.includes('customer.phone')) return 'A customer with this phone number already exists.';
  if (m.includes('UNIQUE') && m.includes('email')) return 'This email is already used.';
  if (m.includes('UNIQUE') && m.includes('sale_return')) return 'This item is already returned.';
  if (m.includes('UNIQUE')) return 'This value already exists.';
  if (m.includes('FOREIGN KEY')) return 'Cannot delete: this record is used in other records (foreign key).';
  if (m.includes('CHECK')) return 'Invalid value (negative numbers are not allowed).';
  return m;
}
/* an action (form submit / button) keeps its SQL so the next page can show it under "Last action" */
function act(title, fn) {
  QLOG = [];
  try { fn(); } catch (x) { flash(dberr(x), 'err'); }
  QPREV = { title, log: QLOG };
}

/* ---------------- small UI helpers ---------------- */
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tk = n => '৳\u00a0' + Math.round(+n || 0).toLocaleString('en-US');
const tkp = n => '৳ ' + Math.round(+n || 0).toLocaleString('en-US');
const L = (en, bn) => `<span class="i18n" data-en="${e(en)}" data-bn="${e(bn)}">${e(store.get('lang') === 'bn' ? bn : en)}</span>`;
const ph = (en, bn) => `placeholder="${e(store.get('lang') === 'bn' ? bn : en)}" data-ph-en="${e(en)}" data-ph-bn="${e(bn)}"`;
const th = (en, bn = en, cls = '') => `<th${cls ? ` class="${cls}"` : ''}>${L(en, bn)}</th>`;
const emptyRow = (cols, en, bn) => `<tr class="empty"><td colspan="${cols}"><div class="empty-state">${icon('info')}${L(en, bn)}</div></td></tr>`;
const avatar = n => `<span class="av">${e(String(n || '?').trim()[0]?.toUpperCase())}</span>`;
const person = (n, sub = '') => `<div class="person">${avatar(n)}<div><b>${e(n)}</b>${sub ? `<small>${e(sub)}</small>` : ''}</div></div>`;
const iso = d => d ? String(d).replace(' ', 'T') : '';
const fmtD = d => d ? new Date(iso(d)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fmtDT = d => d ? new Date(iso(d)).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const me = () => { try { return JSON.parse(store.get('ws_user')) } catch (x) { return null } };
const isAdmin = () => me()?.role === 'Admin';
const flash = (m, t = 'ok') => { flashMsg = [m, t]; };
const go = h => { if (location.hash === h) route(); else location.hash = h; };
const PH = 'assets/watches/placeholder.svg';
const thumb = src => `<img class="thumb" src="${e(src || PH)}" alt="" loading="lazy">`;
function badge(s) {
  const c = { Paid: 'g', Active: 'g', Received: 'b', Delivered: 'g', Ready: 'g', Partial: 'y', 'In Repair': 'y', Pending: 'y', Due: 'r', Void: 'r', Expired: 'r', Cancelled: 'r', Admin: 'b', Salesperson: 'g' }[s] || 'b';
  return `<span class="badge ${c}">${e(s)}</span>`;
}
const opts = (sql, sel) => rows(sql).map(r => { const v = Object.values(r); return `<option value="${e(v[0])}"${v[0] == sel ? ' selected' : ''}>${e(v[1])}</option>`; }).join('');
const methods = () => ['Cash', 'bKash', 'Nagad', 'Card'].map(m => `<option>${m}</option>`).join('');
const formData = f => Object.fromEntries(new FormData(f).entries());
const req = '<i class="req">*</i>';
const lt = (en, bn, r) => `<span class="lt">${L(en, bn)}${r ? req : ''}</span>`;

const ICONS = {
  dash: "<rect x=\"3\" y=\"3\" width=\"7\" height=\"9\" rx=\"1.5\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"5\" rx=\"1.5\"/><rect x=\"14\" y=\"12\" width=\"7\" height=\"9\" rx=\"1.5\"/><rect x=\"3\" y=\"16\" width=\"7\" height=\"5\" rx=\"1.5\"/>",
  watch: "<circle cx=\"12\" cy=\"12\" r=\"6\"/><path d=\"M12 9v3l1.5 1.5M9 3h6l1 3.5M9 21h6l1-3.5M8 6.5 9 3M8 17.5 9 21\"/>",
  sale: "<path d=\"M6 2h12v20l-3-2-3 2-3-2-3 2z\"/><path d=\"M9 7h6M9 11h6M9 15h4\"/>",
  box: "<path d=\"M21 8 12 3 3 8v8l9 5 9-5z\"/><path d=\"m3 8 9 5 9-5M12 13v8\"/>",
  tool: "<path d=\"M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z\"/>",
  users: "<circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.5 20a6.5 6.5 0 0 1 13 0\"/><circle cx=\"17\" cy=\"9\" r=\"2.5\"/><path d=\"M17.5 14.5A5 5 0 0 1 22 19.5\"/>",
  truck: "<path d=\"M2 6h11v10H2zM13 10h4l4 4v2h-8z\"/><circle cx=\"6\" cy=\"18\" r=\"2\"/><circle cx=\"17\" cy=\"18\" r=\"2\"/>",
  tag: "<path d=\"M3 3h8l10 10-8 8L3 11z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\"1.5\"/>",
  grid: "<path d=\"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z\"/>",
  chart: "<path d=\"M3 3v18h18\"/><path d=\"M7 15l4-5 3 3 5-7\"/>",
  lock: "<rect x=\"4\" y=\"10\" width=\"16\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\"/>",
  money: "<rect x=\"2\" y=\"6\" width=\"20\" height=\"12\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M6 12h.01M18 12h.01\"/>",
  cal: "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>",
  alert: "<path d=\"M12 3 2 20h20z\"/><path d=\"M12 10v4M12 17h.01\"/>",
  down: "<path d=\"M12 5v14M5 12l7 7 7-7\"/>",
  trophy: "<path d=\"M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0z\"/><path d=\"M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3\"/>",
  up: "<path d=\"M3 17l6-6 4 4 8-8\"/><path d=\"M14 7h7v7\"/>",
  undo: "<path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h11a5 5 0 0 1 0 10h-3\"/>",
  out: "<path d=\"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9\"/>",
  plus: "<path d=\"M12 5v14M5 12h14\"/>",
  edit: "<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><path d=\"m13.5 6.5 4 4\"/>",
  trash: "<path d=\"M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3\"/>",
  eye: "<path d=\"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  save: "<path d=\"M5 3h11l5 5v13H3V5a2 2 0 0 1 2-2z\"/><path d=\"M7 3v6h8V3M7 21v-7h10v7\"/>",
  search: "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>",
  x: "<path d=\"M6 6l12 12M18 6 6 18\"/>",
  check: "<path d=\"m5 12.5 4.5 4.5L19 7.5\"/>",
  sun: "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4\"/>",
  moon: "<path d=\"M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z\"/>",
  play: "<path d=\"M7 4.5v15l12-7.5z\"/>",
  menu: "<path d=\"M4 7h16M4 12h16M4 17h10\"/>",
  shield: "<path d=\"M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z\"/><path d=\"m9 12 2 2 4-4\"/>",
  arrow: "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
  db: "<ellipse cx=\"12\" cy=\"5\" rx=\"8\" ry=\"3\"/><path d=\"M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3\"/>",
  back: "<path d=\"M19 12H5M11 18l-6-6 6-6\"/>",
  user: "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/>",
  filter: "<path d=\"M3 5h18l-7 8v6l-4 2v-8z\"/>",
  ext: "<path d=\"M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5\"/>",
  phone: "<path d=\"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z\"/>",
  info: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5M12 8h.01\"/>",
  card: "<rect x=\"2\" y=\"5\" width=\"20\" height=\"14\" rx=\"2\"/><path d=\"M2 10h20\"/>",
  print: "<path d=\"M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2\"/><path d=\"M6 14h12v8H6z\"/>",
  reset: "<path d=\"M3 12a9 9 0 1 0 3-6.7L3 8\"/><path d=\"M3 3v5h5\"/>"
};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

/* smooth area chart (inline SVG, no library) */
function areaChart(labels, values, tips) {
  const n = values.length, W = 560, H = 220, l = 8, r = 8, t = 26, b = 26, max = Math.max(1, ...values), f = x => Math.round(x * 10) / 10;
  const pts = values.map((v, i) => [f(l + (W - l - r) * i / Math.max(1, n - 1)), f(t + (H - t - b) * (1 - v / max))]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < n; i++) { const mx = f((pts[i - 1][0] + pts[i][0]) / 2); d += ` C${mx} ${pts[i - 1][1]} ${mx} ${pts[i][1]} ${pts[i][0]} ${pts[i][1]}`; }
  const base = H - b, pk = values.indexOf(Math.max(...values));
  let s = `<svg class="area" viewBox="0 0 ${W} ${H}" role="img"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--gold);stop-opacity:.32"/><stop offset="1" style="stop-color:var(--gold);stop-opacity:0"/></linearGradient></defs>`;
  [0, .5, 1].forEach(g => { const y = t + (H - t - b) * g; s += `<line class="gl" x1="${l}" x2="${W - r}" y1="${y}" y2="${y}"/>`; });
  s += `<path class="fl" fill="url(#ag)" d="${d} L${pts[n - 1][0]} ${base} L${pts[0][0]} ${base} Z"/><path class="ln" pathLength="1" d="${d}"/>`;
  pts.forEach((p, i) => { s += `<circle${values[i] ? '' : ' class="z"'} cx="${p[0]}" cy="${p[1]}" r="${values[i] ? 3.5 : 2}"><title>${e(tips[i])}</title></circle>`;
    if (i % 2 === (n - 1) % 2) s += `<text x="${p[0]}" y="${H - 6}" text-anchor="middle">${e(labels[i])}</text>`; });
  if (values[pk] > 0) { const p = pts[pk]; s += `<text class="pk" x="${p[0]}" y="${p[1] - 10}" text-anchor="${pk < 2 ? 'start' : pk > n - 3 ? 'end' : 'middle'}">${tkp(values[pk])}</text>`; }
  return s + '</svg>';
}

/* ---------------- layout ---------------- */
function page(title, html, crumb = 'WatchShop') {
  const u = me(), h = location.hash || '#/';
  const nav = [['Main', 'মূল'], ['#/', 'dash', 'Dashboard', 'ড্যাশবোর্ড'], ['#/sales', 'sale', 'Sales', 'বিক্রয়'],
    ['#/warranty', 'tool', 'Warranty & Repair', 'ওয়ারেন্টি ও মেরামত'], ['#/reports', 'chart', 'Reports & Analytics', 'রিপোর্ট ও অ্যানালিটিক্স'],
    ['Inventory', 'ইনভেন্টরি'], ['#/crud/watch', 'watch', 'Watches', 'ঘড়ি'], ['#/purchases', 'box', 'Purchase Orders', 'ক্রয় অর্ডার'],
    ['#/crud/brand', 'tag', 'Brands', 'ব্র্যান্ড'], ['#/crud/category', 'grid', 'Categories', 'ক্যাটাগরি'],
    ['People', 'মানুষ'], ['#/crud/customer', 'users', 'Customers', 'কাস্টমার'], ['#/crud/supplier', 'truck', 'Suppliers', 'সাপ্লায়ার']];
  if (isAdmin()) nav.push(['#/crud/user', 'lock', 'Users', 'ইউজার']);
  nav.push(['Database', 'ডেটাবেস'], ['#/sql', 'db', 'Database & SQL', 'ডেটাবেস ও SQL']);
  const active = k => (k === '#/' ? (h === '#/' || h === '#') : k === '#/sales' ? (h.startsWith('#/sales') || h.startsWith('#/sale/')) : h === k || h.startsWith(k + '/')) ? ' on' : '';
  const plain = title.replace(/<[^>]+>/g, '');
  document.title = plain + ' · WatchShop';
  const scroll = document.querySelector('.side')?.scrollTop || 0;
  document.getElementById('app').innerHTML = `
  <aside class="side"><a class="logo" href="#/"><span class="mark">${icon('watch')}</span><div><b>Watch</b>Shop<small>Business Manager</small></div></a><nav>
  ${nav.map(n => n.length === 2 ? `<div class="navhead">${L(n[0], n[1])}</div>` : `<a class="nav${active(n[0])}" href="${n[0]}">${icon(n[1])}${L(n[2], n[3])}</a>`).join('')}
  </nav><div class="demo-note">${icon('db')}<div><b>${L('Live SQL demo', 'লাইভ SQL ডেমো')}</b>${L('Same database as our MySQL app, running in your browser.', 'আমাদের MySQL অ্যাপের একই ডেটাবেস, আপনার ব্রাউজারে চলছে।')}
  <button class="btn sm ghost" data-act="reset">${icon('reset')} ${L('Reset data', 'ডেটা রিসেট')}</button></div></div></aside>
  <div class="scrim" data-menu></div>
  <main><header class="top"><button class="btn ghost icon-btn menu-btn" data-menu aria-label="Menu">${icon('menu')}</button>
  <div class="ttl"><div class="crumb">${crumb}</div><h1>${title}</h1></div>
  <form class="topsearch" data-act="search" role="search">${icon('search')}<input id="topSearch" name="q" ${ph('Search watches, customers, serials…', 'ঘড়ি, কাস্টমার, সিরিয়াল খুঁজুন…')}><kbd>/</kbd></form>
  <div class="tools"><button class="btn ghost" id="langBtn">বাংলা</button><button class="btn ghost icon-btn" id="themeBtn" aria-label="Theme">${icon('moon')}</button>
  <div class="who"><span class="avatar">${e(u.full_name[0])}</span><div>${e(u.full_name)}<small>${e(u.role)}</small></div></div>
  <a class="btn ghost icon-btn" href="#/logout" title="Logout" aria-label="Logout">${icon('out')}</a></div></header>
  <div class="content">${html}</div>
  <nav class="tabbar">
    <a href="#/" class="${active('#/')}">${icon('dash')}<span>${L('Home', 'হোম')}</span></a>
    <a href="#/sales" class="${h !== '#/sales/new' && !h.startsWith('#/sales/new/') ? active('#/sales') : ''}">${icon('sale')}<span>${L('Sales', 'বিক্রয়')}</span></a>
    <a href="#/sales/new" class="fab" aria-label="New sale">${icon('plus')}</a>
    <a href="#/crud/watch" class="${active('#/crud/watch')}">${icon('watch')}<span>${L('Watches', 'ঘড়ি')}</span></a>
    <a href="#/reports" class="${active('#/reports')}">${icon('chart')}<span>${L('Reports', 'রিপোর্ট')}</span></a>
  </nav></main>`;
  document.querySelector('.side').scrollTop = scroll;
  document.body.classList.remove('nav-open', 'sql-open');
  UI.init();
  if (flashMsg) { UI.toast(flashMsg[0], flashMsg[1]); flashMsg = null; }
  UI.renderSql(QLOG, QPREV, { engine: 'SQLite in your browser (same schema as our MySQL database) · MySQL version: database/queries.sql' });
  QPREV = null; window.scrollTo(0, 0);
}

/* ======================= PAGES ======================= */
function loginPage(err) {
  document.title = 'Login · WatchShop';
  document.getElementById('sqlfab')?.remove(); document.getElementById('sqlpanel')?.remove();
  document.getElementById('app').innerHTML = `<div class="login-bg">
  <section class="login-art"><div class="logo"><span class="mark">${icon('watch')}</span><div><b>Watch</b>Shop<small>Business Manager</small></div></div><div class="clock big"><i class="h"></i><i class="m"></i><i class="s"></i></div>
  <div><h2>${L('Every second of your', 'আপনার ঘড়ির ব্যবসার')} <em>${L('watch business,', 'প্রতিটি মুহূর্ত,')}</em> ${L('in one place.', 'এক জায়গায়।')}</h2>
  <p>${L('Inventory, sales, warranty, repairs and analytics on a real SQL database — this demo runs the same database right in your browser.', 'ইনভেন্টরি, বিক্রয়, ওয়ারেন্টি, মেরামত ও অ্যানালিটিক্স — আসল SQL ডেটাবেস, এই ডেমোতে সরাসরি আপনার ব্রাউজারে।')}</p></div>
  <div class="feats"><span>${icon('box')} Inventory</span><span>${icon('sale')} Sales</span><span>${icon('tool')} Warranty</span><span>${icon('chart')} Analytics</span></div></section>
  <section class="login-side"><div class="tools fixed"><button class="btn ghost" id="langBtn">বাংলা</button><button class="btn ghost icon-btn" id="themeBtn" aria-label="Theme">${icon('moon')}</button></div>
  <form class="login" data-act="login"><h1>${L('Welcome back', 'স্বাগতম')}</h1><p class="sub">${L('Sign in to manage your store.', 'আপনার স্টোর ম্যানেজ করতে লগইন করুন।')}</p>
  ${err ? `<div class="flash err">${e(err)}</div>` : ''}
  <label>${L('Email', 'ইমেইল')}<input name="email" type="email" required value="admin@watchshop.com" autocomplete="username"></label>
  <label>${L('Password', 'পাসওয়ার্ড')}<input name="password" type="password" required value="admin123" autocomplete="current-password"></label>
  <button class="btn primary full">${L('Sign in', 'লগইন')} ${icon('arrow')}</button>
  <div class="hint"><b>Demo accounts</b><br>Admin — admin@watchshop.com / admin123<br>Salesperson — sales@watchshop.com / sales123</div>
  <p class="small muted" style="margin-top:14px">CSE311L · Group 08 · North South University</p></form></section></div>`;
  UI.init();
}

function dashboard() {
  const k = one(`/* Dashboard KPI cards (one query, many sub-queries) */
    SELECT
    (SELECT COALESCE(SUM(total_amount),0) FROM sale WHERE date(sale_date) = date('now','localtime')) AS today,
    (SELECT COALESCE(SUM(total_amount),0) FROM sale WHERE strftime('%Y-%m', sale_date) = strftime('%Y-%m','now','localtime')) AS month,
    (SELECT COUNT(*) FROM sale WHERE strftime('%Y-%m', sale_date) = strftime('%Y-%m','now','localtime')) AS month_n,
    (SELECT COALESCE(SUM(stock_qty * purchase_price),0) FROM watch) AS stock_value,
    (SELECT COALESCE(SUM(stock_qty),0) FROM watch) AS units,
    (SELECT COALESCE(SUM(due),0) FROM v_sale_summary) AS dues,
    (SELECT COUNT(*) FROM v_low_stock) AS low,
    (SELECT COUNT(*) FROM repair WHERE status <> 'Delivered') AS repairs,
    (SELECT COUNT(*) FROM warranty WHERE status = 'Active' AND end_date >= date('now','localtime')) AS warranties,
    (SELECT COUNT(*) FROM customer) AS customers`);
  const map = Object.fromEntries(rows(`/* Sales total per day — last 14 days (chart) */
    SELECT date(sale_date) AS d, SUM(total_amount) AS t FROM sale
    WHERE date(sale_date) >= date('now','localtime','-13 day') GROUP BY date(sale_date)`).map(r => [r.d, r.t]));
  const best = rows(`/* Best sellers: units sold per watch (LEFT JOIN keeps unsold watches) */
    SELECT w.watch_id, w.image, w.model_name, b.brand_name, w.sale_price, COALESCE(SUM(si.quantity),0) AS sold
    FROM watch w JOIN brand b ON b.brand_id = w.brand_id
    LEFT JOIN sale_item si ON si.watch_id = w.watch_id
    GROUP BY w.watch_id ORDER BY sold DESC, w.sale_price DESC LIMIT 5`);
  const low = rows('/* Low-stock alert (view v_low_stock + photo from watch) */ SELECT v.*, w.image FROM v_low_stock v JOIN watch w ON w.watch_id = v.watch_id ORDER BY v.stock_qty');
  const recent = rows('/* Recent sales (view v_sale_summary) */ SELECT * FROM v_sale_summary ORDER BY sale_date DESC LIMIT 6');
  const days = [...Array(14)].map((_, i) => daysAgo(13 - i));
  const hr = new Date().getHours(), greet = hr < 12 ? ['Good morning', 'শুভ সকাল'] : hr < 17 ? ['Good afternoon', 'শুভ অপরাহ্ন'] : ['Good evening', 'শুভ সন্ধ্যা'];
  const first = me().full_name.split(' ')[1] || me().full_name;
  const cards = [["Today's Sales", 'আজকের বিক্রয়', tk(k.today), 'money', '#/sales'], ['This Month', 'এই মাসে', tk(k.month), 'cal', '#/reports', k.month_n + ' sales'],
    ['Stock Value', 'স্টকের মূল্য', tk(k.stock_value), 'box', '#/crud/watch', k.units + ' units'], ['Outstanding Dues', 'বকেয়া', tk(k.dues), 'alert', '#/sales/Due'],
    ['Low Stock Items', 'কম স্টক', k.low, 'down', '#/crud/watch'], ['Pending Repairs', 'চলমান মেরামত', k.repairs, 'tool', '#/warranty'],
    ['Active Warranties', 'সক্রিয় ওয়ারেন্টি', k.warranties, 'shield', '#/warranty'], ['Customers', 'কাস্টমার', k.customers, 'users', '#/crud/customer']];
  page(L('Dashboard', 'ড্যাশবোর্ড'), `
  <section class="hero"><div><small>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</small>
    <h2>${L(greet[0], greet[1])}, <em>${e(first)}</em></h2><p>${L('Here is how your watch store is doing today.', 'আজ আপনার ঘড়ির দোকানের অবস্থা।')}</p>
    <div class="row"><a class="btn gold" href="#/sales/new">${icon('plus')} ${L('New Sale', 'নতুন বিক্রয়')}</a><a class="btn glass" href="#/reports">${icon('chart')} ${L('View reports', 'রিপোর্ট দেখুন')}</a></div></div>
    <div class="hero-side"><div class="stat"><small>${L('This month', 'এই মাসে')}</small><b>${tk(k.month)}</b><span>${k.month_n} ${L('sales', 'টি বিক্রয়')} · ${L('today', 'আজ')} ${tk(k.today)}</span></div><div class="clock"><i class="h"></i><i class="m"></i><i class="s"></i></div></div></section>
  <div class="kpis">${cards.map(c => `<a class="kpi" href="${c[4]}"><i class="k-${c[3]}">${icon(c[3])}</i><div><small>${L(c[0], c[1])}</small><b>${c[2]}</b>${c[5] ? `<small class="muted">${e(c[5])}</small>` : ''}</div></a>`).join('')}</div>
  <div class="card"><div class="row between"><h3>${L('Best Sellers', 'সেরা বিক্রিত ঘড়ি')}</h3><a class="btn ghost sm" href="#/crud/watch">${L('View all watches', 'সব ঘড়ি দেখুন')} ${icon('arrow')}</a></div><div class="strip">
  ${best.map((w, i) => `<div class="mini-card"><span class="rank">#${i + 1}</span><img src="${e(w.image || PH)}" alt=""><small>${e(w.brand_name)}</small><b>${e(w.model_name)}</b>
    <div class="row between"><span>${tk(w.sale_price)}</span><span class="badge g">${w.sold} ${L('sold', 'বিক্রি')}</span></div></div>`).join('')}</div></div>
  <div class="grid2"><div class="card"><div class="row between"><h3>${L('Sales — last 14 days', 'বিক্রয় — গত ১৪ দিন')}</h3><span class="muted small">${L('Total', 'মোট')} <b>${tk(Object.values(map).reduce((a, b) => a + b, 0))}</b></span></div>
  ${areaChart(days.map(d => d.slice(8)), days.map(d => map[d] || 0), days.map(d => fmtD(d) + ' · ' + tkp(map[d] || 0)))}</div>
  <div class="card"><h3>${L('Low Stock Alert', 'কম স্টক সতর্কতা')} <small class="muted">(${low.length})</small></h3><div class="tablewrap"><table><thead><tr>${th('Watch', 'ঘড়ি')}${th('Stock', 'স্টক')}${th('Reorder at', 'রিঅর্ডার লেভেল')}</tr></thead><tbody>
  ${low.map(w => `<tr class="warn"><td><div class="prod">${thumb(w.image)}<div><small class="muted">${e(w.brand_name)}</small><br><b>${e(w.model_name)}</b></div></div></td><td><span class="badge r">${w.stock_qty}</span></td><td>${w.reorder_level}</td></tr>`).join('') || emptyRow(3, 'All stock is above reorder level', 'সব স্টক রিঅর্ডার লেভেলের উপরে')}
  </tbody></table></div>${isAdmin() && low.length ? `<a class="btn ghost sm mt" href="#/purchases">${icon('plus')} ${L('Create purchase order', 'ক্রয় অর্ডার তৈরি')}</a>` : ''}</div></div>
  <div class="card"><div class="row between"><h3>${L('Recent Sales', 'সাম্প্রতিক বিক্রয়')}</h3><a class="btn ghost sm" href="#/sales">${L('All sales', 'সব বিক্রয়')} ${icon('arrow')}</a></div>
  <div class="tablewrap"><table class="sortable"><thead><tr>${th('#')}${th('Date', 'তারিখ')}${th('Customer', 'কাস্টমার')}${th('Total', 'মোট')}${th('Due', 'বকেয়া')}${th('Status', 'অবস্থা')}</tr></thead><tbody>
  ${recent.map(s => `<tr class="click" data-href="#/sale/${s.sale_id}"><td>#${s.sale_id}</td><td data-v="${s.sale_date}">${fmtD(s.sale_date)}</td><td>${avatar(s.customer_name)}${e(s.customer_name)}</td><td>${tk(s.total_amount)}</td><td>${tk(s.due)}</td><td>${badge(s.payment_status)}</td></tr>`).join('') || emptyRow(6, 'No sales yet', 'এখনো কোনো বিক্রয় নেই')}
  </tbody></table></div></div>`);
}

/* ---------- generic CRUD (watch, customer, supplier, brand, category, user) ---------- */
// form field => [English, Bangla, input type, options query | enum values, required]
const T = {
  watch: ['Watches', 'ঘড়ি', 'watch', 'watch_id', {
    model_name: ['Model name', 'মডেলের নাম', 'text', null, 1], brand_id: ['Brand', 'ব্র্যান্ড', 'select', 'SELECT brand_id, brand_name FROM brand ORDER BY brand_name', 1],
    category_id: ['Category', 'ক্যাটাগরি', 'select', 'SELECT category_id, category_name FROM category ORDER BY category_name', 1],
    purchase_price: ['Purchase price (৳)', 'ক্রয় মূল্য (৳)', 'number', null, 1], sale_price: ['Sale price (৳)', 'বিক্রয় মূল্য (৳)', 'number', null, 1], stock_qty: ['Stock', 'স্টক', 'number', null, 1],
    reorder_level: ['Reorder level', 'রিঅর্ডার লেভেল', 'number', null, 1], warranty_months: ['Warranty (months)', 'ওয়ারেন্টি (মাস)', 'number', null, 1], image: ['Product photo', 'পণ্যের ছবি', 'file']
  }, `/* List all watches with brand & category names (JOIN) */
    SELECT w.watch_id, w.image, w.model_name, b.brand_name, c.category_name, w.purchase_price, w.sale_price,
           w.stock_qty, w.reorder_level, w.warranty_months
    FROM watch w JOIN brand b ON b.brand_id = w.brand_id JOIN category c ON c.category_id = w.category_id
    ORDER BY b.brand_name, w.model_name`],
  customer: ['Customers', 'কাস্টমার', 'customer', 'customer_id', { customer_name: ['Name', 'নাম', 'text', null, 1], phone: ['Phone', 'ফোন', 'text', null, 1], email: ['Email', 'ইমেইল', 'email'], address: ['Address', 'ঠিকানা', 'text'] },
    `/* List customers with number of orders and total spent (sub-queries) */
    SELECT c.*, (SELECT COUNT(*) FROM sale s WHERE s.customer_id = c.customer_id) AS orders,
           (SELECT COALESCE(SUM(s.total_amount),0) FROM sale s WHERE s.customer_id = c.customer_id) AS spent
    FROM customer c ORDER BY c.customer_name`, true],
  supplier: ['Suppliers', 'সাপ্লায়ার', 'supplier', 'supplier_id', { supplier_name: ['Name', 'নাম', 'text', null, 1], phone: ['Phone', 'ফোন', 'text'], email: ['Email', 'ইমেইল', 'email'], address: ['Address', 'ঠিকানা', 'text'] },
    `/* List suppliers with number of purchase orders */
    SELECT s.*, (SELECT COUNT(*) FROM purchase_order po WHERE po.supplier_id = s.supplier_id) AS orders
    FROM supplier s ORDER BY s.supplier_name`],
  brand: ['Brands', 'ব্র্যান্ড', 'brand', 'brand_id', { brand_name: ['Brand name', 'ব্র্যান্ডের নাম', 'text', null, 1], country: ['Country', 'দেশ', 'text'] },
    `/* List brands with how many watch models each has */
    SELECT b.*, COUNT(w.watch_id) AS models, COALESCE(SUM(w.stock_qty),0) AS stock
    FROM brand b LEFT JOIN watch w ON w.brand_id = b.brand_id GROUP BY b.brand_id ORDER BY b.brand_name`],
  category: ['Categories', 'ক্যাটাগরি', 'category', 'category_id', { category_name: ['Category name', 'ক্যাটাগরির নাম', 'text', null, 1] },
    `/* List categories with how many watch models each has */
    SELECT c.*, COUNT(w.watch_id) AS models, COALESCE(SUM(w.stock_qty),0) AS stock
    FROM category c LEFT JOIN watch w ON w.category_id = c.category_id GROUP BY c.category_id ORDER BY c.category_name`],
  user: ['Users', 'ইউজার', 'user', 'user_id', { full_name: ['Full name', 'পূর্ণ নাম', 'text', null, 1], email: ['Email', 'ইমেইল', 'email', null, 1], phone: ['Phone', 'ফোন', 'text'], role: ['Role', 'রোল', 'enum', ['Admin', 'Salesperson'], 1], password: ['Password', 'পাসওয়ার্ড', 'password'] },
    `/* List users (password hash is NOT selected) */
    SELECT user_id, full_name, email, phone, role, (SELECT COUNT(*) FROM sale s WHERE s.salesperson_id = u.user_id) AS sales
    FROM user u ORDER BY role, full_name`]
};
const COLS = {   // list columns: [English, Bangla, row => cell html, sort value field]
  customer: [['Customer', 'কাস্টমার', r => person(r.customer_name, r.email)], ['Phone', 'ফোন', r => e(r.phone)], ['Address', 'ঠিকানা', r => e(r.address)], ['Orders', 'অর্ডার', r => r.orders], ['Spent', 'খরচ', r => tk(r.spent), 'spent']],
  supplier: [['Supplier', 'সাপ্লায়ার', r => person(r.supplier_name, r.email)], ['Phone', 'ফোন', r => e(r.phone)], ['Address', 'ঠিকানা', r => e(r.address)], ['Orders', 'অর্ডার', r => r.orders]],
  brand: [['Brand', 'ব্র্যান্ড', r => `<b>${e(r.brand_name)}</b>`], ['Country', 'দেশ', r => e(r.country)], ['Models', 'মডেল', r => r.models], ['In stock', 'স্টকে', r => r.stock]],
  category: [['Category', 'ক্যাটাগরি', r => `<b>${e(r.category_name)}</b>`], ['Models', 'মডেল', r => r.models], ['In stock', 'স্টকে', r => r.stock]],
  user: [['User', 'ইউজার', r => person(r.full_name, r.email)], ['Phone', 'ফোন', r => e(r.phone)], ['Role', 'রোল', r => badge(r.role)], ['Sales made', 'বিক্রয়', r => r.sales]]
};
function crudPage(t, editId) {
  if (!T[t]) return go('#/');
  if (t === 'user' && !isAdmin()) { flash('Only Admin can do this.', 'err'); return go('#/'); }
  const [en, bn, table, pk, F, listSql, open] = T[t], sing = t;
  const canEdit = isAdmin() || open;
  const ed = editId ? one(`/* Load the ${sing} to edit */ SELECT * FROM ${table} WHERE ${pk} = ?`, [editId]) : null;
  const list = rows(listSql);
  const form = !canEdit ? '' : `<form class="card form" data-act="crud" data-t="${t}"><h3>${ed ? icon('edit') + L('Edit ' + sing, 'এডিট করুন') + ` <small class="muted">#${ed[pk]}</small>` : icon('plus') + L('Add new ' + sing, 'নতুন যোগ করুন')}</h3>
   <input type="hidden" name="id" value="${e(ed?.[pk] || '')}">
   ${Object.entries(F).map(([f, d]) => { const v = ed?.[f] ?? '', r = d[4] ? 'required' : ''; let inp;
     if (d[2] === 'select') inp = `<select name="${f}" required><option value="">— select —</option>${opts(d[3], v)}</select>`;
     else if (d[2] === 'enum') inp = `<select name="${f}">${d[3].map(o => `<option${o == v ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
     else if (d[2] === 'file') inp = `<div class="upload"><img id="imgPrev" src="${e(v || PH)}" alt=""><input type="file" name="${f}" accept="image/jpeg,image/png,image/webp" data-preview="#imgPrev"></div>`;
     else if (d[2] === 'password') inp = `<input type="password" name="${f}" minlength="6" ${ed ? ph('Leave blank to keep the current one', 'আগেরটা রাখতে খালি রাখুন') : 'required'}>`;
     else inp = `<input type="${d[2]}" name="${f}" value="${e(v)}" ${d[2] === 'number' ? 'step="any" min="0"' : ''} ${r}>`;
     return `<label>${lt(d[0], d[1], d[4])}${inp}</label>`; }).join('')}
   <div class="row"><button class="btn primary">${icon('save')} ${ed ? L('Save changes', 'পরিবর্তন সেভ') : L('Save', 'সেভ')}</button>${ed ? `<a class="btn ghost" href="#/crud/${t}">${L('Cancel', 'বাতিল')}</a>` : ''}</div></form>`;
  let body;
  if (t === 'watch') {
    const cats = [...new Set(list.map(r => r.category_name))].sort();
    body = `<div class="chips" data-filter-for="#tbl"><a class="chip on" data-filter="" href="#">${L('All', 'সব')}</a>${cats.map(c => `<a class="chip" href="#" data-filter="${e(c.toLowerCase())}">${e(c)}</a>`).join('')}<a class="chip warnchip" href="#" data-filter="low">${L('Low stock', 'কম স্টক')}</a></div>
    <div class="gallery" id="tbl"><div class="gwrap">${list.map(r => { const lowS = r.stock_qty <= r.reorder_level, mg = r.sale_price > 0 ? Math.round((r.sale_price - r.purchase_price) / r.sale_price * 100) : 0;
      return `<article class="pcard${ed && ed.watch_id == r.watch_id ? ' editing' : ''}" data-tags="${e(r.category_name.toLowerCase())}${lowS ? ' low' : ''}"><div class="pimg"><img src="${e(r.image || PH)}" alt="${e(r.model_name)}" loading="lazy"><span class="badge ${lowS ? 'r' : 'g'} pstock">${r.stock_qty} ${L('in stock', 'স্টকে')}</span><span class="pcat">${e(r.category_name)}</span></div>
      <div class="pbody"><small>${e(r.brand_name)}</small><h4>${e(r.model_name)}</h4><div class="pprice"><b>${tk(r.sale_price)}</b><span class="muted small">${L('cost', 'ক্রয়')} ${tk(r.purchase_price)} · ${mg}% ${L('margin', 'মার্জিন')}</span></div>
      <div class="pmeta"><span>${icon('shield')} ${r.warranty_months} ${L('months', 'মাস')}</span>${canEdit ? `<span class="actions"><a class="btn sm" href="#/crud/watch/${r.watch_id}" title="Edit">${icon('edit')}</a>${isAdmin() ? `<button class="btn sm danger" data-act="del" data-t="watch" data-id="${r.watch_id}" title="Delete" data-confirm="Delete ${e(r.brand_name + ' ' + r.model_name)}? This cannot be undone.">${icon('trash')}</button>` : ''}</span>` : ''}</div></div></article>`; }).join('')}</div>
      <div class="nofound empty-state" hidden>${icon('search')}${L('No watch matches your search', 'কোনো ঘড়ি পাওয়া যায়নি')}</div></div>`;
  } else {
    const C = COLS[t];
    body = `<div class="tablewrap" id="tbl"><table class="sortable"><thead><tr>${th('ID')}${C.map(c => th(c[0], c[1])).join('')}${canEdit ? '<th class="nosort"></th>' : ''}</tr></thead><tbody>
    ${list.map(r => `<tr class="${ed && ed[pk] == r[pk] ? 'editing' : ''}"><td class="muted">#${r[pk]}</td>${C.map(c => `<td${c[3] ? ` data-v="${e(r[c[3]])}"` : ''}>${c[2](r)}</td>`).join('')}
      ${canEdit ? `<td class="actions"><a class="btn sm" href="#/crud/${t}/${r[pk]}" title="Edit">${icon('edit')}</a>${isAdmin() ? `<button class="btn sm danger" data-act="del" data-t="${t}" data-id="${r[pk]}" title="Delete" data-confirm="Delete this ${sing}? This cannot be undone.">${icon('trash')}</button>` : ''}</td>` : ''}</tr>`).join('') || emptyRow(C.length + 2, 'No ' + en + ' yet', 'এখনো কিছু নেই')}</tbody></table>
    <div class="nofound empty-state" hidden>${icon('search')}${L('Nothing matches your search', 'কিছু পাওয়া যায়নি')}</div></div>`;
  }
  page(L(en, bn), `<div class="grid2">${form}<div class="card ${canEdit ? '' : 'span2'}"><div class="row between"><h3>${L('All ' + en, 'সব ' + bn)} <small class="muted">(<span data-count-for="#tbl">${list.length}</span>)</small></h3>
  <input class="search" type="search" data-search="#tbl" ${ph('Search…', 'খুঁজুন…')}></div>${body}</div></div>`, `<a href="#/">WatchShop</a> / ${L(en, bn)}`);
}
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
function shrink(file) {                                   // resize photo to ~420px so it fits in browser storage
  return new Promise((res, rej) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) return rej(new Error('Photo must be a JPG/PNG/WEBP image under 8 MB.'));
    const img = new Image(); img.onload = () => { const s = Math.min(1, 420 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = img.width * s; c.height = img.height * s; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .82)); };
    img.onerror = () => rej(new Error('Could not read this image.')); img.src = URL.createObjectURL(file);
  });
}
async function saveCrud(f) {
  const t = f.dataset.t, [, , table, pk, F, , open] = T[t], d = formData(f), cols = [], vals = [];
  if (!(isAdmin() || open)) throw new Error('Only Admin can change this.');
  for (const [k, def] of Object.entries(F)) {
    let v = typeof d[k] === 'string' ? d[k].trim() : d[k];
    if (def[2] === 'password') { if (!v) continue; if (v.length < 6) throw new Error('Password must be at least 6 characters.'); v = await sha(v); }
    if (def[2] === 'file') { const file = f.querySelector(`[name=${k}]`).files[0]; if (!file) continue; v = await shrink(file); }
    if (def[2] === 'number' && v !== '' && +v < 0) throw new Error(def[0] + ' cannot be negative.');
    cols.push(k); vals.push(v === '' ? null : v);
  }
  act(d.id ? `Update ${t} #${d.id}` : `Add new ${t}`, () => {
    if (d.id) run(`/* Update one ${t} */ UPDATE ${table} SET ${cols.map(c => c + ' = ?').join(', ')} WHERE ${pk} = ?`, [...vals, d.id]);
    else run(`/* Add a new ${t} */ INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
    save();
    if (t === 'user' && +d.id === me().user_id) store.set('ws_user', JSON.stringify(one('SELECT user_id, full_name, email, role FROM user WHERE user_id = ?', [d.id])));
    flash(t[0].toUpperCase() + t.slice(1) + (d.id ? ' updated.' : ' added.'));
  });
  go(flashMsg?.[1] === 'err' && d.id ? `#/crud/${t}/${d.id}` : '#/crud/' + t);
}

/* ---------- sales ---------- */
function salesPage(status = '') {
  if (!['Paid', 'Partial', 'Due'].includes(status)) status = '';
  const W = status ? ' WHERE payment_status = ?' : '', P = status ? [status] : [];
  const s0 = one('/* Totals for the list */ SELECT COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS total, COALESCE(SUM(paid),0) AS paid, COALESCE(SUM(due),0) AS due FROM v_sale_summary' + W, P);
  const list = rows(`/* All sales (view v_sale_summary)${status ? ', only ' + status : ''} */ SELECT * FROM v_sale_summary${W} ORDER BY sale_date DESC`, P);
  page(L('Sales', 'বিক্রয়'), `<div class="statrow"><div><small>${L('Invoices', 'ইনভয়েস')}</small><b>${s0.n}</b></div><div><small>${L('Total sold', 'মোট বিক্রি')}</small><b>${tk(s0.total)}</b></div>
  <div><small>${L('Received', 'পাওয়া গেছে')}</small><b class="g">${tk(s0.paid)}</b></div><div><small>${L('Due', 'বকেয়া')}</small><b class="r">${tk(s0.due)}</b></div></div>
  <div class="card"><div class="row between"><div class="chips">${[['', 'All', 'সব'], ['Paid', 'Paid', 'পরিশোধিত'], ['Partial', 'Partial', 'আংশিক'], ['Due', 'Due', 'বকেয়া']].map(([k, a, b]) => `<a class="chip${status === k ? ' on' : ''}" href="#/sales${k ? '/' + k : ''}">${L(a, b)}</a>`).join('')}</div>
  <div class="row"><input class="search" type="search" data-search="#tbl" ${ph('Search customer, invoice…', 'কাস্টমার, ইনভয়েস খুঁজুন…')}><a class="btn primary" href="#/sales/new">${icon('plus')} ${L('New Sale', 'নতুন বিক্রয়')}</a></div></div>
  <div class="tablewrap" id="tbl"><table class="sortable"><thead><tr>${th('Invoice', 'ইনভয়েস')}${th('Date', 'তারিখ')}${th('Customer', 'কাস্টমার')}${th('Salesperson', 'বিক্রেতা')}${th('Total', 'মোট')}${th('Paid', 'পরিশোধ')}${th('Due', 'বকেয়া')}${th('Status', 'অবস্থা')}</tr></thead><tbody>
  ${list.map(s => `<tr class="click" data-href="#/sale/${s.sale_id}"><td><b>#${s.sale_id}</b></td><td data-v="${s.sale_date}">${fmtD(s.sale_date)}</td><td>${avatar(s.customer_name)}${e(s.customer_name)}</td><td>${e(s.salesperson)}</td><td>${tk(s.total_amount)}</td><td>${tk(s.paid)}</td><td>${s.due > 0 ? `<b class="r">${tk(s.due)}</b>` : tk(0)}</td><td>${badge(s.payment_status)}</td></tr>`).join('') || emptyRow(8, 'No sales found', 'কোনো বিক্রয় পাওয়া যায়নি')}
  </tbody></table><div class="nofound empty-state" hidden>${icon('search')}${L('Nothing matches your search', 'কিছু পাওয়া যায়নি')}</div></div></div>`);
}
function newSalePage(custId) {
  const ws = rows(`/* Watches that can be sold (in stock) + last serial used, for the next serial number */
    SELECT w.watch_id, b.brand_name, w.model_name, w.stock_qty, w.sale_price, MAX(si.serial_no) AS last_serial
    FROM watch w JOIN brand b ON b.brand_id = w.brand_id
    LEFT JOIN sale_item si ON si.watch_id = w.watch_id
    WHERE w.stock_qty > 0
    GROUP BY w.watch_id ORDER BY b.brand_name, w.model_name`);
  const wopt = '<option value="">— select watch —</option>' + ws.map(w => {
    const m = /^(.*)-(\d+)$/.exec(w.last_serial || ''), pre = m ? m[1] : (w.brand_name.replace(/[^a-z]/gi, '').slice(0, 3) + '-' + w.model_name.replace(/[^a-z0-9]/gi, '').slice(0, 4)).toUpperCase(), nx = m ? +m[2] + 1 : 1;
    return `<option value="${w.watch_id}" data-price="${w.sale_price}" data-prefix="${e(pre)}" data-next="${nx}">${e(w.brand_name + ' ' + w.model_name)} · ${w.stock_qty} in stock</option>`; }).join('');
  const custs = opts("/* Customers for the drop-down */ SELECT customer_id, customer_name || ' — ' || phone FROM customer ORDER BY customer_name", custId);
  page(L('New Sale', 'নতুন বিক্রয়'), `<form class="sale-grid" data-act="sale" data-calc>
  <div class="card"><h3>${icon('sale')}${L('Invoice details', 'ইনভয়েসের তথ্য')}</h3>
    <div class="grid3"><label>${lt('Customer', 'কাস্টমার', 1)}<div class="inline-add"><select name="customer_id" required><option value="">— select customer —</option>${custs}</select>
      <button type="button" class="btn ghost" data-modal-open="#custModal" title="New customer">${icon('plus')}</button></div></label>
      <label>${L('Salesperson', 'বিক্রেতা')}<input value="${e(me().full_name)}" disabled></label><label>${L('Date', 'তারিখ')}<input value="${fmtD(today())}" disabled></label></div>
    <h4 class="sub-h">${L('Items', 'আইটেম')}</h4>
    <div class="tablewrap"><table class="items"><thead><tr>${th('Watch', 'ঘড়ি')}${th('Serial no', 'সিরিয়াল নং')}${th('Qty', 'পরিমাণ')}${th('Unit price', 'দাম')}${th('Amount', 'মোট', 'right')}<th></th></tr></thead>
    <tbody id="rows" data-serials><tr><td><select name="watch_id" data-autoprice required>${wopt}</select></td><td><input name="serial" data-serial required ${ph('auto', 'অটো')}></td>
    <td><input class="qty" name="qty" type="number" min="1" value="1" data-def="1" required></td><td><input class="price" name="price" type="number" step="any" min="0" required></td><td class="right line">${tk(0)}</td>
    <td><button type="button" class="btn sm ghost del-row" title="Remove">${icon('x')}</button></td></tr></tbody></table></div>
    <button type="button" class="btn ghost" data-add-row="#rows">${icon('plus')} ${L('Add another watch', 'আরেকটি ঘড়ি যোগ')}</button>
    <p class="hint-line">${icon('info')} ${L('Serial numbers are filled in automatically from the last one sold — you can change them.', 'সিরিয়াল নম্বর শেষ বিক্রিত সিরিয়াল থেকে অটো বসে — চাইলে বদলাতে পারবেন।')}</p></div>
  <aside class="card sumcard"><h3>${L('Summary', 'সারাংশ')}</h3>
    <div class="sumline"><span>${L('Items', 'আইটেম')}</span><b id="count">0</b></div><div class="sumline"><span>${L('Subtotal', 'সাবটোটাল')}</span><b id="subtotal">${tk(0)}</b></div>
    <label>${L('Discount (৳)', 'ডিসকাউন্ট (৳)')}<input name="discount" type="number" step="any" min="0" value="0"></label>
    <div class="sumline big"><span>${L('Total', 'মোট')}</span><b id="total">${tk(0)}</b></div>
    <label>${L('Paid now (৳)', 'এখন পরিশোধ (৳)')}<div class="inline-add"><input name="paid" type="number" step="any" min="0" value="0"><button type="button" class="btn ghost" data-fill-paid>${L('Full', 'পুরো')}</button></div></label>
    <label>${L('Payment method', 'পেমেন্ট মাধ্যম')}<select name="method">${methods()}</select></label>
    <div class="sumline due"><span>${L('Due after this', 'বাকি থাকবে')}</span><b id="due">${tk(0)}</b></div>
    <button class="btn primary full">${icon('check')} ${L('Save sale', 'বিক্রয় সেভ')}</button></aside></form>
  <dialog class="modal" id="custModal"><form data-act="newcust"><h3>${icon('user')}${L('New customer', 'নতুন কাস্টমার')}</h3>
    <label>${lt('Name', 'নাম', 1)}<input name="customer_name" required></label><label>${lt('Phone', 'ফোন', 1)}<input name="phone" required pattern="\\+?[0-9]{6,15}"></label>
    <label>${L('Email', 'ইমেইল')}<input name="email" type="email"></label><label>${L('Address', 'ঠিকানা')}<input name="address"></label>
    <div class="row end"><button type="button" class="btn ghost" data-modal-close>${L('Cancel', 'বাতিল')}</button><button class="btn primary">${L('Add customer', 'কাস্টমার যোগ')}</button></div></form></dialog>`,
  `<a href="#/sales">${L('Sales', 'বিক্রয়')}</a> / ${L('New', 'নতুন')}`);
}
function saveSale(f) {
  const items = [], seen = {};
  for (const r of f.querySelectorAll('#rows tr')) {
    const w = r.querySelector('[name=watch_id]').value; if (!w) continue;
    const serial = r.querySelector('[name=serial]').value.trim().toUpperCase(), q = +r.querySelector('[name=qty]').value, p = +r.querySelector('[name=price]').value;
    if (!serial || q < 1 || p < 0) throw new Error('Every item needs a serial number, a quantity of at least 1 and a price.');
    if (seen[serial]) throw new Error(`Serial ${serial} is used twice in this sale.`);
    seen[serial] = 1; items.push([w, serial, q, p]);
  }
  if (!items.length) throw new Error('Add at least one watch.');
  const d = formData(f), sub = items.reduce((a, x) => a + x[2] * x[3], 0), disc = Math.min(Math.max(+d.discount || 0, 0), sub), total = sub - disc, pay = Math.min(Math.max(+d.paid || 0, 0), total);
  let sid;
  act('Save new sale', () => {
    sid = tx('Start: a sale is saved completely or not at all', () => {
      const id = run("/* 1. Create the sale (invoice header) */ INSERT INTO sale (customer_id, salesperson_id, sale_date, discount, total_amount) VALUES (?,?,datetime('now','localtime'),?,?)", [d.customer_id, me().user_id, disc, total]);
      items.forEach(([w, s, q, p]) => run('/* 2. Add one watch to the sale */ INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price) VALUES (?,?,?,?,?)', [id, w, s, q, p],
        'Triggers: trg_sale_item_check blocks the sale if stock is short; trg_sale_item_after reduces stock and creates the warranty.'));
      if (pay > 0) run('/* 3. Record the payment received now */ INSERT INTO payment (sale_id, amount, method) VALUES (?,?,?)', [id, pay, d.method], 'Trigger trg_payment_after sets the sale to Paid / Partial.');
      return id;
    });
    flash(`Sale #${sid} saved. Stock reduced and warranty created by triggers.`);
  });
  go(sid ? '#/sale/' + sid : '#/sales/new');
}
function saleView(id) {
  const s = one(`/* Invoice header: sale + customer (view v_sale_summary gives paid & due) */
    SELECT v.*, s.discount, c.phone, c.email, c.address
    FROM v_sale_summary v JOIN sale s ON s.sale_id = v.sale_id JOIN customer c ON c.customer_id = s.customer_id
    WHERE v.sale_id = ?`, [id]);
  if (!s) { flash('Invoice not found.', 'err'); return go('#/sales'); }
  const items = rows(`/* Items on this invoice with warranty and return info (LEFT JOIN = may not exist) */
    SELECT si.*, b.brand_name, w.model_name, w.image, wa.end_date, wa.status AS w_status,
           r.return_id, r.return_date, r.refund_amount, r.reason
    FROM sale_item si
    JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
    LEFT JOIN warranty wa ON wa.sale_item_id = si.sale_item_id
    LEFT JOIN sale_return r ON r.sale_item_id = si.sale_item_id
    WHERE si.sale_id = ?`, [id]);
  const pays = rows('/* Payment history of this invoice */ SELECT * FROM payment WHERE sale_id = ? ORDER BY paid_at', [id]);
  const sub = items.reduce((a, i) => a + i.unit_price * i.quantity, 0);
  page(L('Invoice #' + id, 'ইনভয়েস #' + id), `<div class="row between noprint"><a class="btn ghost" href="#/sales">${icon('back')} ${L('All sales', 'সব বিক্রয়')}</a>
  <div class="row"><button class="btn ghost" onclick="print()">${icon('print')} ${L('Print invoice', 'ইনভয়েস প্রিন্ট')}</button><a class="btn primary" href="#/sales/new">${icon('plus')} ${L('New Sale', 'নতুন বিক্রয়')}</a></div></div>
  <div class="card invoice"><div class="row between"><div><h2><span class="mark">${icon('watch')}</span> WatchShop</h2><p class="muted">${L('Sales Invoice', 'বিক্রয় ইনভয়েস')} #${id} · ${fmtDT(s.sale_date)}</p></div>
  <div class="right"><small class="muted">${L('Billed to', 'গ্রাহক')}</small><br><b>${e(s.customer_name)}</b><br>${e(s.phone)}<br><span class="muted">${e(s.address)}</span></div></div>
  <div class="tablewrap"><table><thead><tr>${th('Watch', 'ঘড়ি')}${th('Serial', 'সিরিয়াল')}${th('Qty', 'পরিমাণ')}${th('Price', 'দাম')}${th('Amount', 'মোট')}${th('Warranty till', 'ওয়ারেন্টি পর্যন্ত')}<th class="noprint"></th></tr></thead><tbody>
  ${items.map(it => `<tr class="${it.return_id ? 'returned' : ''}"><td><div class="prod">${thumb(it.image)}<div><small class="muted">${e(it.brand_name)}</small><br><b>${e(it.model_name)}</b></div></div></td><td><code>${e(it.serial_no)}</code></td><td>${it.quantity}</td>
   <td>${tk(it.unit_price)}</td><td>${tk(it.unit_price * it.quantity)}</td><td>${it.return_id ? badge('Void') : fmtD(it.end_date)}</td><td class="noprint">
   ${it.return_id ? `<span class="badge r" title="${e(it.reason)}">${L('Returned', 'রিটার্ন')} ${fmtD(it.return_date)} · ${tk(it.refund_amount)}</span>` : `<button class="btn sm" data-modal-open="#ret${it.sale_item_id}">${icon('undo')} ${L('Return', 'রিটার্ন')}</button>
   <dialog class="modal" id="ret${it.sale_item_id}"><form data-act="return" data-sale="${id}"><h3>${icon('undo')}${L('Return this watch', 'ঘড়িটি রিটার্ন')}</h3><p class="muted">${e(it.brand_name + ' ' + it.model_name)} · <code>${e(it.serial_no)}</code></p>
   <input type="hidden" name="sale_item_id" value="${it.sale_item_id}"><label>${lt('Reason', 'কারণ', 1)}<input name="reason" required ${ph('e.g. strap size problem', 'যেমন: বেল্টের মাপ সমস্যা')}></label>
   <label>${L('Refund amount (৳)', 'রিফান্ড (৳)')}<input name="refund" type="number" step="any" min="0" max="${it.unit_price * it.quantity}" value="${it.unit_price * it.quantity}"></label>
   <p class="hint-line">${icon('info')} ${L('Stock goes back up and the warranty becomes Void (database trigger).', 'স্টক বাড়বে আর ওয়ারেন্টি Void হবে (ডেটাবেস ট্রিগার)।')}</p>
   <div class="row end"><button type="button" class="btn ghost" data-modal-close>${L('Cancel', 'বাতিল')}</button><button class="btn dangerfill">${L('Confirm return', 'রিটার্ন নিশ্চিত')}</button></div></form></dialog>`}</td></tr>`).join('')}</tbody></table></div>
  <div class="inv-totals"><div><span>${L('Subtotal', 'সাবটোটাল')}</span><b>${tk(sub)}</b></div><div><span>${L('Discount', 'ডিসকাউন্ট')}</span><b>− ${tk(s.discount)}</b></div>
  <div class="big"><span>${L('Total', 'মোট')}</span><b>${tk(s.total_amount)}</b></div><div><span>${L('Paid', 'পরিশোধ')}</span><b>${tk(s.paid)}</b></div>
  <div class="due"><span>${L('Due', 'বকেয়া')} ${badge(s.payment_status)}</span><b>${tk(s.due)}</b></div></div>
  <p class="muted small">${L('Salesperson', 'বিক্রেতা')}: ${e(s.salesperson)} · ${L('Thank you for shopping with us.', 'আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ।')}</p></div>
  <div class="grid2 noprint"><div class="card"><h3>${icon('money')}${L('Payment history', 'পেমেন্ট হিস্ট্রি')}</h3><div class="tablewrap"><table><thead><tr>${th('Date', 'তারিখ')}${th('Method', 'মাধ্যম')}${th('Amount', 'পরিমাণ')}</tr></thead><tbody>
  ${pays.map(p => `<tr><td>${fmtDT(p.paid_at)}</td><td>${e(p.method)}</td><td><b>${tk(p.amount)}</b></td></tr>`).join('') || emptyRow(3, 'No payment yet', 'এখনো কোনো পেমেন্ট নেই')}</tbody></table></div></div>
  ${s.due > 0 ? `<form class="card form" data-act="pay" data-sale="${id}"><h3>${icon('plus')}${L('Receive payment', 'পেমেন্ট নিন')}</h3><label>${L('Amount (৳)', 'পরিমাণ (৳)')}<input name="amount" type="number" step="any" min="1" max="${s.due}" value="${s.due}" required></label>
  <label>${L('Method', 'মাধ্যম')}<select name="method">${methods()}</select></label><button class="btn primary">${icon('check')} ${L('Receive payment', 'পেমেন্ট নিন')}</button></form>`
  : `<div class="card paidcard">${icon('check')}<div><b>${L('Fully paid', 'সম্পূর্ণ পরিশোধিত')}</b><span class="muted">${L('Nothing is due on this invoice.', 'এই ইনভয়েসে কোনো বকেয়া নেই।')}</span></div></div>`}</div>`,
  `<a href="#/sales">${L('Sales', 'বিক্রয়')}</a> / #${id}`);
}

/* ---------- purchases ---------- */
function purchasesPage(view) {
  const pos = rows(`/* All purchase orders with supplier, creator and total units (sub-query) */
    SELECT po.*, s.supplier_name, u.full_name,
           (SELECT SUM(pi.quantity) FROM purchase_item pi WHERE pi.po_id = po.po_id) AS units
    FROM purchase_order po JOIN supplier s ON s.supplier_id = po.supplier_id JOIN user u ON u.user_id = po.created_by
    ORDER BY po.po_id DESC`);
  const lines = view ? rows(`/* Items of the selected purchase order */
    SELECT b.brand_name, w.model_name, w.image, pi.quantity, pi.unit_cost
    FROM purchase_item pi JOIN watch w ON w.watch_id = pi.watch_id JOIN brand b ON b.brand_id = w.brand_id
    WHERE pi.po_id = ?`, [view]) : [];
  let form = '';
  if (isAdmin()) {
    const wopt = '<option value="">— select watch —</option>' + rows("/* Watches for the order form (with cost price & stock) */ SELECT w.watch_id, b.brand_name || ' ' || w.model_name AS n, w.purchase_price, w.stock_qty FROM watch w JOIN brand b ON b.brand_id = w.brand_id ORDER BY n")
      .map(w => `<option value="${w.watch_id}" data-price="${w.purchase_price}">${e(w.n)} · ${w.stock_qty} in stock</option>`).join('');
    form = `<form class="card form po-form" data-act="po" data-calc><h3>${icon('box')}${L('New purchase order', 'নতুন ক্রয় অর্ডার')}</h3>
    <label>${lt('Supplier', 'সাপ্লায়ার', 1)}<select name="supplier_id" required><option value="">— select supplier —</option>${opts('SELECT supplier_id, supplier_name FROM supplier ORDER BY supplier_name')}</select></label>
    <div class="tablewrap"><table class="items"><thead><tr>${th('Watch', 'ঘড়ি')}${th('Qty', 'পরিমাণ')}${th('Unit cost', 'একক দাম')}<th></th></tr></thead><tbody id="porows"><tr><td><select name="watch_id" data-autoprice required>${wopt}</select></td>
    <td><input class="qty" name="qty" type="number" min="1" value="1" data-def="1" required></td><td><input class="price" name="price" type="number" step="any" min="0" required></td><td><button type="button" class="btn sm ghost del-row" title="Remove">${icon('x')}</button></td></tr></tbody></table></div>
    <button type="button" class="btn ghost" data-add-row="#porows">${icon('plus')} ${L('Add item', 'আইটেম যোগ')}</button>
    <div class="row between mt"><div class="total">${L('Total', 'মোট')} <b id="total">${tk(0)}</b></div><button class="btn primary">${icon('check')} ${L('Create order', 'অর্ডার তৈরি')}</button></div>
    <p class="hint-line">${icon('info')} ${L('Stock increases only when you mark the order as Received.', 'অর্ডার Received করলেই স্টক বাড়বে।')}</p></form>`;
  }
  page(L('Purchase Orders', 'ক্রয় অর্ডার'), `<div class="grid2">${form}<div class="card ${isAdmin() ? '' : 'span2'}"><div class="row between"><h3>${L('All purchase orders', 'সব ক্রয় অর্ডার')} <small class="muted">(${pos.length})</small></h3></div>
  <div class="tablewrap"><table class="sortable"><thead><tr>${th('Order', 'অর্ডার')}${th('Date', 'তারিখ')}${th('Supplier', 'সাপ্লায়ার')}${th('Units', 'ইউনিট')}${th('Total cost', 'মোট খরচ')}${th('Status', 'অবস্থা')}<th class="nosort"></th></tr></thead><tbody>
  ${pos.map(p => `<tr class="${view == p.po_id ? 'editing' : ''}"><td><b>#${p.po_id}</b></td><td data-v="${p.order_date}">${fmtD(p.order_date)}</td><td>${e(p.supplier_name)}</td><td>${p.units || 0}</td><td>${tk(p.total_cost)}</td><td>${badge(p.status)}</td>
   <td class="actions"><a class="btn sm" href="#/purchases${view == p.po_id ? '' : '/' + p.po_id}" title="Items">${icon('eye')}</a>${isAdmin() && p.status === 'Pending' ? `<button class="btn sm okfill" data-act="postatus" data-id="${p.po_id}" data-s="Received" title="Mark received" data-confirm="Mark order #${p.po_id} as Received? Its items will be added to stock.">${icon('check')}</button><button class="btn sm danger" data-act="postatus" data-id="${p.po_id}" data-s="Cancelled" title="Cancel order" data-confirm="Cancel order #${p.po_id}?">${icon('x')}</button>` : ''}</td></tr>
   ${view == p.po_id ? `<tr class="sub"><td colspan="7"><div class="po-lines">${lines.map(i => `<div class="prod">${thumb(i.image)}<div><b>${e(i.brand_name + ' ' + i.model_name)}</b><br><small class="muted">${i.quantity} × ${tk(i.unit_cost)} = ${tk(i.quantity * i.unit_cost)}</small></div></div>`).join('')}</div><small class="muted">${L('Created by', 'তৈরি করেছেন')} ${e(p.full_name)}</small></td></tr>` : ''}`).join('') || emptyRow(7, 'No purchase orders yet', 'এখনো কোনো ক্রয় অর্ডার নেই')}
  </tbody></table></div></div></div>`);
}
function savePO(f) {
  const items = [...f.querySelectorAll('#porows tr')].map(r => [r.querySelector('[name=watch_id]').value, +r.querySelector('[name=qty]').value, Math.max(0, +r.querySelector('[name=price]').value)]).filter(x => x[0] && x[1] > 0);
  if (!items.length) throw new Error('Add at least one watch.');
  act('Create purchase order', () => {
    const po = tx('Start: the order and its items are saved together', () => {
      const id = run("/* 1. Create the purchase order (status Pending) */ INSERT INTO purchase_order (supplier_id, created_by, order_date, status, total_cost) VALUES (?,?,date('now','localtime'),'Pending',?)",
        [formData(f).supplier_id, me().user_id, items.reduce((a, x) => a + x[1] * x[2], 0)]);
      items.forEach(([w, q, c]) => run('/* 2. Add one watch to the order */ INSERT INTO purchase_item (po_id, watch_id, quantity, unit_cost) VALUES (?,?,?,?)', [id, w, q, c]));
      return id; });
    flash(`Purchase order #${po} created (Pending).`);
  });
  go('#/purchases');
}

/* ---------- warranty & repair ---------- */
function warrantyPage(find = '', exp = false) {
  const w = [], p = [];
  if (find) { w.push('(si.serial_no LIKE ? OR c.customer_name LIKE ? OR c.phone LIKE ?)'); p.push(`%${find}%`, `%${find}%`, `%${find}%`); }
  if (exp) w.push("wa.status = 'Active' AND wa.end_date BETWEEN date('now','localtime') AND date('now','localtime','+90 day')");
  const war = rows(`/* Warranties with customer & watch; state is calculated (Void / Expired / Active) */
    SELECT wa.*, si.serial_no, w.image, b.brand_name || ' ' || w.model_name AS watch, c.customer_name, c.phone,
           CASE WHEN wa.status = 'Void' THEN 'Void' WHEN wa.end_date < date('now','localtime') THEN 'Expired' ELSE 'Active' END AS state
    FROM warranty wa
    JOIN sale_item si ON si.sale_item_id = wa.sale_item_id JOIN sale s ON s.sale_id = si.sale_id
    JOIN customer c ON c.customer_id = s.customer_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY wa.end_date`, p);
  const reps = rows(`/* Repair requests, open ones first */
    SELECT r.*, si.serial_no, w.image, b.brand_name || ' ' || w.model_name AS watch, c.customer_name
    FROM repair r
    JOIN warranty wa ON wa.warranty_id = r.warranty_id JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
    JOIN sale s ON s.sale_id = si.sale_id JOIN customer c ON c.customer_id = s.customer_id
    JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
    ORDER BY CASE r.status WHEN 'Received' THEN 1 WHEN 'In Repair' THEN 2 WHEN 'Ready' THEN 3 ELSE 4 END, r.received_date DESC`);
  const cnt = war.reduce((a, x) => (a[x.state] = (a[x.state] || 0) + 1, a), {});
  page(L('Warranty & Repair', 'ওয়ারেন্টি ও মেরামত'), `<div class="statrow"><div><small>${L('Active warranties', 'সক্রিয় ওয়ারেন্টি')}</small><b class="g">${cnt.Active || 0}</b></div>
  <div><small>${L('Expired', 'মেয়াদোত্তীর্ণ')}</small><b>${cnt.Expired || 0}</b></div><div><small>${L('Void (returned)', 'বাতিল (রিটার্ন)')}</small><b class="r">${cnt.Void || 0}</b></div>
  <div><small>${L('Open repairs', 'চলমান মেরামত')}</small><b class="y">${reps.filter(r => r.status !== 'Delivered').length}</b></div></div>
  <div class="card"><div class="row between"><h3>${icon('tool')}${L('Repair requests', 'মেরামতের অনুরোধ')} <small class="muted">(${reps.length})</small></h3></div>
  <div class="tablewrap"><table class="sortable"><thead><tr>${th('#')}${th('Received', 'গ্রহণ')}${th('Customer', 'কাস্টমার')}${th('Watch / serial', 'ঘড়ি / সিরিয়াল')}${th('Issue', 'সমস্যা')}<th class="nosort">${L('Status · cost', 'অবস্থা · খরচ')}</th>${th('Delivered', 'ডেলিভারি')}</tr></thead><tbody>
  ${reps.map(r => `<tr><td>#${r.repair_id}</td><td data-v="${r.received_date}">${fmtD(r.received_date)}</td><td>${e(r.customer_name)}</td><td><div class="prod">${thumb(r.image)}<div>${e(r.watch)}<br><code class="small">${e(r.serial_no)}</code></div></div></td><td>${e(r.issue)}</td>
   <td><form class="mini" data-act="repupd"><input type="hidden" name="repair_id" value="${r.repair_id}"><select name="status">${['Received', 'In Repair', 'Ready', 'Delivered'].map(o => `<option${o === r.status ? ' selected' : ''}>${o}</option>`).join('')}</select>
   <input name="cost" type="number" step="any" min="0" value="${r.repair_cost}" class="w-cost" title="Cost (৳)"><button class="btn sm" title="Save">${icon('save')}</button></form></td><td>${r.delivered_date ? fmtD(r.delivered_date) : badge(r.status)}</td></tr>`).join('') || emptyRow(7, 'No repair requests', 'কোনো মেরামতের অনুরোধ নেই')}</tbody></table></div></div>
  <div class="card"><form class="row between" data-act="wfind"><h3>${icon('shield')}${L('Warranties', 'ওয়ারেন্টি')} <small class="muted">(${war.length})</small></h3><div class="row"><input class="search" type="search" name="find" value="${e(find)}" ${ph('Serial, customer or phone', 'সিরিয়াল, কাস্টমার বা ফোন')}>
  <label class="chk"><input type="checkbox" name="exp" ${exp ? 'checked' : ''} data-autosubmit> ${L('Expiring in 90 days', '৯০ দিনে মেয়াদ শেষ')}</label><button class="btn ghost" title="Search">${icon('search')} ${L('Search', 'খুঁজুন')}</button>
  ${find || exp ? `<a class="btn ghost" href="#/warranty">${L('Clear', 'মুছুন')}</a>` : ''}</div></form>
  <div class="tablewrap"><table class="sortable"><thead><tr>${th('#')}${th('Customer', 'কাস্টমার')}${th('Watch / serial', 'ঘড়ি / সিরিয়াল')}${th('Start', 'শুরু')}${th('End', 'শেষ')}${th('Status', 'অবস্থা')}<th class="nosort"></th></tr></thead><tbody>
  ${war.map(x => `<tr><td>#${x.warranty_id}</td><td>${person(x.customer_name, x.phone)}</td><td><div class="prod">${thumb(x.image)}<div>${e(x.watch)}<br><code class="small">${e(x.serial_no)}</code></div></div></td>
   <td data-v="${x.start_date}">${fmtD(x.start_date)}</td><td data-v="${x.end_date}">${fmtD(x.end_date)}</td><td>${badge(x.state)}</td><td>${x.state !== 'Void' ? `<button class="btn sm" data-modal-open="#rep${x.warranty_id}">${icon('plus')} ${L('Repair', 'মেরামত')}</button>
   <dialog class="modal" id="rep${x.warranty_id}"><form data-act="repnew"><h3>${icon('tool')}${L('New repair request', 'নতুন মেরামত')}</h3><p class="muted">${e(x.watch)} · <code>${e(x.serial_no)}</code> · ${e(x.customer_name)}</p>
   <input type="hidden" name="warranty_id" value="${x.warranty_id}"><label>${lt('Problem', 'সমস্যা', 1)}<input name="issue" required ${ph('e.g. battery drains fast', 'যেমন: ব্যাটারি দ্রুত শেষ হয়')}></label>
   ${x.state === 'Expired' ? `<label>${L('Repair cost (৳) — warranty expired', 'মেরামত খরচ (৳) — ওয়ারেন্টি শেষ')}<input name="cost" type="number" step="any" min="0" value="0"></label>` : `<p class="hint-line ok">${icon('shield')} ${L('Under warranty — this repair is free.', 'ওয়ারেন্টি আছে — মেরামত ফ্রি।')}</p>`}
   <div class="row end"><button type="button" class="btn ghost" data-modal-close>${L('Cancel', 'বাতিল')}</button><button class="btn primary">${L('Log repair', 'মেরামত যোগ')}</button></div></form></dialog>` : ''}</td></tr>`).join('') || emptyRow(7, 'No warranty found', 'কোনো ওয়ারেন্টি পাওয়া যায়নি')}
  </tbody></table></div></div>`);
}

/* ---------- reports ---------- */
function hbars(data, money = true) {
  if (!data.length) return `<div class="empty-state">${icon('info')}${L('No data in this period', 'এই সময়ে কোনো ডেটা নেই')}</div>`;
  const m = Math.max(...data.map(d => d.v)) || 1;
  return '<div class="hbars">' + data.map(d => `<div class="hb"><span>${e(d.label)}</span><div><i style="width:${Math.round(d.v / m * 100)}%"></i></div><b>${money ? tk(d.v) : d.v}</b></div>`).join('') + '</div>';
}
function reportsPage(from, to) {
  const okd = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
  from = okd(from) ? from : daysAgo(90); to = okd(to) ? to : today(); if (from > to) [from, to] = [to, from];
  const R = [from, to], IN = 'date(s.sale_date) BETWEEN ? AND ?', NR = 'NOT EXISTS (SELECT 1 FROM sale_return r WHERE r.sale_item_id = si.sale_item_id)';
  const sum = one(`/* Summary: number of sales, revenue, gross profit, units (returned items excluded) */
    SELECT COUNT(DISTINCT s.sale_id) AS n, COALESCE(SUM(si.unit_price * si.quantity),0) AS gross,
           COALESCE(SUM((si.unit_price - w.purchase_price) * si.quantity),0) AS gp, COALESCE(SUM(si.quantity),0) AS units
    FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id
    WHERE ${IN} AND ${NR}`, R);
  const disc = val(`/* Total discount given */ SELECT COALESCE(SUM(discount),0) FROM sale s WHERE ${IN}`, R);
  const refund = val('/* Total refunds paid */ SELECT COALESCE(SUM(refund_amount),0) FROM sale_return WHERE return_date BETWEEN ? AND ?', R);
  const maxDay = one(`/* Max sales day: group by date, highest total first */
    SELECT date(s.sale_date) AS d, SUM(s.total_amount) AS t, COUNT(*) AS n FROM sale s WHERE ${IN}
    GROUP BY date(s.sale_date) ORDER BY t DESC LIMIT 1`, R);
  const top = (lab, ord) => rows(`/* ${lab} */
    SELECT b.brand_name || ' ' || w.model_name AS watch, w.image, SUM(si.quantity) AS qty, SUM(si.unit_price * si.quantity) AS rev
    FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
    WHERE ${IN} AND ${NR} GROUP BY w.watch_id ORDER BY ${ord} LIMIT 5`, R);
  const topQty = top('Top 5 best-selling watches by quantity', 'qty DESC, rev DESC'), topRev = top('Top 5 watches by revenue', 'rev DESC');
  const topCust = rows(`/* Top 5 customers by money spent */
    SELECT c.customer_name, c.phone, COUNT(*) AS orders, SUM(s.total_amount) AS spent
    FROM sale s JOIN customer c ON c.customer_id = s.customer_id WHERE ${IN}
    GROUP BY c.customer_id ORDER BY spent DESC LIMIT 5`, R);
  const grp = (lab, col, join, g) => rows(`/* ${lab} */
    SELECT ${col} AS label, SUM(si.unit_price * si.quantity) AS v
    FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id ${join}
    WHERE ${IN} AND ${NR} GROUP BY ${g} ORDER BY v DESC`, R);
  const byBrand = grp('Revenue by brand', 'b.brand_name', 'JOIN brand b ON b.brand_id = w.brand_id', 'b.brand_id');
  const byCat = grp('Revenue by category', 'c.category_name', 'JOIN category c ON c.category_id = w.category_id', 'c.category_id');
  const bySp = rows(`/* Sales by salesperson */
    SELECT u.full_name AS label, SUM(s.total_amount) AS v FROM sale s JOIN user u ON u.user_id = s.salesperson_id
    WHERE ${IN} GROUP BY u.user_id ORDER BY v DESC`, R);
  const byMonth = rows(`/* Monthly sales */ SELECT strftime('%Y-%m', s.sale_date) AS label, SUM(s.total_amount) AS v FROM sale s WHERE ${IN} GROUP BY label ORDER BY label`, R)
    .map(r => ({ ...r, label: new Date(r.label + '-01').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) }));
  const byMethod = rows('/* Payments by method (Cash, bKash, Nagad, Card) */ SELECT method AS label, SUM(amount) AS v FROM payment WHERE date(paid_at) BETWEEN ? AND ? GROUP BY method ORDER BY v DESC', R);
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const byWd = rows(`/* Sales by day of the week */ SELECT strftime('%w', s.sale_date) AS label, SUM(s.total_amount) AS v FROM sale s WHERE ${IN} GROUP BY label ORDER BY label`, R).map(r => ({ ...r, label: WD[+r.label] }));
  const dues = rows('/* Customers who still owe money (view v_sale_summary) */ SELECT * FROM v_sale_summary WHERE due > 0 ORDER BY due DESC');
  const dead = rows(`/* Slow-moving stock: in stock but no sale in the last 30 days (NOT IN sub-query) */
    SELECT b.brand_name || ' ' || w.model_name AS watch, w.image, w.stock_qty, w.stock_qty * w.purchase_price AS val,
           (SELECT MAX(s.sale_date) FROM sale_item si JOIN sale s ON s.sale_id = si.sale_id WHERE si.watch_id = w.watch_id) AS last_sold
    FROM watch w JOIN brand b ON b.brand_id = w.brand_id
    WHERE w.stock_qty > 0 AND w.watch_id NOT IN
          (SELECT si.watch_id FROM sale_item si JOIN sale s ON s.sale_id = si.sale_id WHERE s.sale_date >= date('now','localtime','-30 day'))
    ORDER BY val DESC`);
  const repBrand = rows(`/* Which brands come back for repair most */
    SELECT b.brand_name AS label, COUNT(*) AS v
    FROM repair r JOIN warranty wa ON wa.warranty_id = r.warranty_id JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
    JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
    GROUP BY b.brand_id ORDER BY v DESC`);
  const topTbl = l => `<div class="tablewrap"><table><thead><tr>${th('#')}${th('Watch', 'ঘড়ি')}${th('Qty', 'পরিমাণ')}${th('Revenue', 'আয়')}</tr></thead><tbody>${l.map((r, i) => `<tr><td><span class="rk">${i + 1}</span></td><td><div class="prod">${thumb(r.image)}${e(r.watch)}</div></td><td>${r.qty}</td><td><b>${tk(r.rev)}</b></td></tr>`).join('') || emptyRow(4, 'No sales in this period', 'এই সময়ে কোনো বিক্রয় নেই')}</tbody></table></div>`;
  const quick = [[7, '7 days', '৭ দিন'], [30, '30 days', '৩০ দিন'], [90, '90 days', '৯০ দিন'], [365, '1 year', '১ বছর']], td = today();
  page(L('Reports & Analytics', 'রিপোর্ট ও অ্যানালিটিক্স'), `<form class="card row filterbar" data-act="rep"><label class="inline">${L('From', 'থেকে')} <input type="date" name="from" value="${from}" max="${td}"></label>
  <label class="inline">${L('To', 'পর্যন্ত')} <input type="date" name="to" value="${to}" max="${td}"></label><button class="btn primary">${icon('filter')} ${L('Apply', 'দেখুন')}</button>
  <div class="chips">${quick.map(([d, a, b]) => { const f = daysAgo(d); return `<a class="chip${from === f && to === td ? ' on' : ''}" href="#/reports/${f}/${td}">${L(a, b)}</a>`; }).join('')}</div>
  <button type="button" class="btn ghost" onclick="print()" title="Print">${icon('print')}</button></form>
  <p class="muted small period">${L('Showing', 'দেখানো হচ্ছে')} <b>${fmtD(from)}</b> → <b>${fmtD(to)}</b></p>
  <div class="kpis five"><div class="kpi"><i>${icon('sale')}</i><div><small>${L('Sales', 'বিক্রয়')}</small><b>${sum.n}</b><small class="muted">${sum.units} ${L('watches sold', 'ঘড়ি বিক্রি')}</small></div></div>
  <div class="kpi"><i class="k-money">${icon('money')}</i><div><small>${L('Net revenue', 'নিট আয়')}</small><b>${tk(sum.gross - disc)}</b><small class="muted">${L('after discount, excl. returns', 'ডিসকাউন্ট বাদে, রিটার্ন ছাড়া')}</small></div></div>
  <div class="kpi"><i class="k-up">${icon('up')}</i><div><small>${L('Profit', 'লাভ')}</small><b>${tk(sum.gp - disc)}</b><small class="muted">${L('sale − purchase − discount', 'বিক্রয় − ক্রয় − ডিসকাউন্ট')}</small></div></div>
  <div class="kpi"><i class="k-alert">${icon('undo')}</i><div><small>${L('Refunds', 'রিফান্ড')}</small><b>${tk(refund)}</b></div></div>
  <div class="kpi hl"><i>${icon('trophy')}</i><div><small>${L('Max sales day', 'সর্বোচ্চ বিক্রয়ের দিন')}</small><b>${maxDay ? fmtD(maxDay.d) : '—'}</b><small class="muted">${maxDay ? tkp(maxDay.t) + ' · ' + maxDay.n + ' sales' : ''}</small></div></div></div>
  <div class="grid2"><div class="card"><h3>${icon('trophy')}${L('Top 5 best-selling watches (by quantity)', 'সেরা ৫ ঘড়ি (পরিমাণে)')}</h3>${topTbl(topQty)}</div>
  <div class="card"><h3>${icon('money')}${L('Top 5 watches (by revenue)', 'সেরা ৫ ঘড়ি (আয়ে)')}</h3>${topTbl(topRev)}</div>
  <div class="card"><h3>${icon('users')}${L('Top 5 customers', 'সেরা ৫ কাস্টমার')}</h3><div class="tablewrap"><table><thead><tr>${th('#')}${th('Customer', 'কাস্টমার')}${th('Orders', 'অর্ডার')}${th('Spent', 'খরচ')}</tr></thead><tbody>
  ${topCust.map((r, i) => `<tr><td><span class="rk">${i + 1}</span></td><td>${person(r.customer_name, r.phone)}</td><td>${r.orders}</td><td><b>${tk(r.spent)}</b></td></tr>`).join('') || emptyRow(4, 'No sales in this period', 'এই সময়ে কোনো বিক্রয় নেই')}</tbody></table></div></div>
  <div class="card"><h3>${icon('cal')}${L('Monthly sales', 'মাসিক বিক্রয়')}</h3>${hbars(byMonth)}</div><div class="card"><h3>${icon('tag')}${L('Sales by brand', 'ব্র্যান্ড অনুযায়ী')}</h3>${hbars(byBrand)}</div>
  <div class="card"><h3>${icon('grid')}${L('Sales by category', 'ক্যাটাগরি অনুযায়ী')}</h3>${hbars(byCat)}</div><div class="card"><h3>${icon('user')}${L('Sales by salesperson', 'বিক্রেতা অনুযায়ী')}</h3>${hbars(bySp)}</div>
  <div class="card"><h3>${icon('card')}${L('Payments by method', 'পেমেন্ট মাধ্যম')}</h3>${hbars(byMethod)}</div><div class="card"><h3>${icon('cal')}${L('Sales by day of week', 'সপ্তাহের দিন অনুযায়ী')}</h3>${hbars(byWd)}</div>
  <div class="card"><h3>${icon('tool')}${L('Most repaired brands', 'সবচেয়ে বেশি মেরামত')}</h3>${hbars(repBrand, false)}</div></div>
  <div class="grid2"><div class="card"><h3>${icon('alert')}${L('Outstanding dues', 'বকেয়া')} <small class="muted">(${tk(dues.reduce((a, d) => a + d.due, 0))})</small></h3><div class="tablewrap"><table class="sortable"><thead><tr>${th('Invoice', 'ইনভয়েস')}${th('Customer', 'কাস্টমার')}${th('Total', 'মোট')}${th('Due', 'বকেয়া')}</tr></thead><tbody>
  ${dues.map(d => `<tr class="click" data-href="#/sale/${d.sale_id}"><td>#${d.sale_id}</td><td>${e(d.customer_name)}</td><td>${tk(d.total_amount)}</td><td><b class="r">${tk(d.due)}</b></td></tr>`).join('') || emptyRow(4, 'No dues — everyone has paid', 'কোনো বকেয়া নেই')}</tbody></table></div></div>
  <div class="card"><h3>${icon('down')}${L('Slow-moving stock (no sale in 30 days)', 'ধীর গতির স্টক (৩০ দিনে বিক্রি নেই)')}</h3><div class="tablewrap"><table class="sortable"><thead><tr>${th('Watch', 'ঘড়ি')}${th('Stock', 'স্টক')}${th('Value', 'মূল্য')}${th('Last sold', 'শেষ বিক্রি')}</tr></thead><tbody>
  ${dead.map(d => `<tr><td><div class="prod">${thumb(d.image)}${e(d.watch)}</div></td><td>${d.stock_qty}</td><td>${tk(d.val)}</td><td data-v="${e(d.last_sold || '')}">${d.last_sold ? fmtD(d.last_sold) : L('Never', 'কখনো না')}</td></tr>`).join('') || emptyRow(4, 'Every watch sold in the last 30 days', 'গত ৩০ দিনে সব ঘড়ি বিক্রি হয়েছে')}</tbody></table></div></div></div>`);
}

/* ---------- global search ---------- */
function searchPage(q = '') {
  q = q.trim(); const like = `%${q}%`;
  let W = [], C = [], S = [], SR = [], SP = [];
  if (q) {
    W = rows(`/* Search watches by model or brand (LIKE) */
      SELECT w.watch_id, w.image, w.model_name, b.brand_name, c.category_name, w.sale_price, w.stock_qty
      FROM watch w JOIN brand b ON b.brand_id = w.brand_id JOIN category c ON c.category_id = w.category_id
      WHERE w.model_name LIKE ? OR b.brand_name LIKE ? OR c.category_name LIKE ? ORDER BY b.brand_name LIMIT 20`, [like, like, like]);
    C = rows(`/* Search customers by name, phone or email */
      SELECT customer_id, customer_name, phone, email FROM customer
      WHERE customer_name LIKE ? OR phone LIKE ? OR email LIKE ? ORDER BY customer_name LIMIT 20`, [like, like, like]);
    S = rows('/* Search invoices by number or customer name */ SELECT * FROM v_sale_summary WHERE sale_id = ? OR customer_name LIKE ? ORDER BY sale_date DESC LIMIT 20', [q.replace(/^#/, ''), like]);
    SR = rows(`/* Search sold watches by serial number */
      SELECT si.sale_id, si.serial_no, b.brand_name || ' ' || w.model_name AS watch, w.image
      FROM sale_item si JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
      WHERE si.serial_no LIKE ? LIMIT 20`, [like]);
    SP = rows('/* Search suppliers */ SELECT supplier_id, supplier_name, phone FROM supplier WHERE supplier_name LIKE ? OR phone LIKE ? LIMIT 20', [like, like]);
  }
  const total = W.length + C.length + S.length + SR.length + SP.length;
  page(L('Search', 'খুঁজুন'), `<form class="card bigsearch" data-act="search">${icon('search')}<input name="q" value="${e(q)}" autofocus ${ph('Search watches, customers, invoices, serial numbers…', 'ঘড়ি, কাস্টমার, ইনভয়েস, সিরিয়াল খুঁজুন…')}><button class="btn primary">${L('Search', 'খুঁজুন')}</button></form>
  ${!q ? `<div class="empty-state big">${icon('search')}${L('Type something to search the whole database.', 'পুরো ডেটাবেসে খুঁজতে কিছু লিখুন।')}</div>`
  : !total ? `<div class="empty-state big">${icon('info')}${L('Nothing found for', 'কিছু পাওয়া যায়নি:')} “${e(q)}”</div>`
  : `<p class="muted small period">${total} ${L('results for', 'টি ফলাফল:')} “<b>${e(q)}</b>”</p><div class="grid2">
  ${W.length ? `<div class="card span2"><h3>${icon('watch')}${L('Watches', 'ঘড়ি')} <small class="muted">(${W.length})</small></h3><div class="results">${W.map(w => `<a class="result" href="#/crud/watch/${w.watch_id}">${thumb(w.image)}<div><small class="muted">${e(w.brand_name)} · ${e(w.category_name)}</small><b>${e(w.model_name)}</b><span>${tk(w.sale_price)} · ${w.stock_qty} in stock</span></div></a>`).join('')}</div></div>` : ''}
  ${S.length ? `<div class="card"><h3>${icon('sale')}${L('Invoices', 'ইনভয়েস')} <small class="muted">(${S.length})</small></h3><div class="tablewrap"><table><tbody>${S.map(s => `<tr class="click" data-href="#/sale/${s.sale_id}"><td><b>#${s.sale_id}</b></td><td>${e(s.customer_name)}</td><td>${fmtD(s.sale_date)}</td><td>${tk(s.total_amount)}</td><td>${badge(s.payment_status)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${C.length ? `<div class="card"><h3>${icon('users')}${L('Customers', 'কাস্টমার')} <small class="muted">(${C.length})</small></h3><div class="tablewrap"><table><tbody>${C.map(c => `<tr class="click" data-href="#/crud/customer/${c.customer_id}"><td>${person(c.customer_name)}</td><td>${e(c.phone)}</td><td class="muted">${e(c.email)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${SR.length ? `<div class="card"><h3>${icon('shield')}${L('Serial numbers', 'সিরিয়াল নম্বর')} <small class="muted">(${SR.length})</small></h3><div class="tablewrap"><table><tbody>${SR.map(x => `<tr class="click" data-href="#/sale/${x.sale_id}"><td><code>${e(x.serial_no)}</code></td><td><div class="prod">${thumb(x.image)}${e(x.watch)}</div></td><td>#${x.sale_id}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${SP.length ? `<div class="card"><h3>${icon('truck')}${L('Suppliers', 'সাপ্লায়ার')} <small class="muted">(${SP.length})</small></h3><div class="tablewrap"><table><tbody>${SP.map(x => `<tr><td>${person(x.supplier_name)}</td><td>${e(x.phone)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}</div>`}`);
}

/* ---------- Database & SQL console ---------- */
const SAMPLES = [
  ['Top 5 customers', 'SELECT c.customer_name, COUNT(*) AS orders, SUM(s.total_amount) AS spent\nFROM sale s JOIN customer c ON c.customer_id = s.customer_id\nGROUP BY c.customer_id\nORDER BY spent DESC\nLIMIT 5;'],
  ['Max sales day', 'SELECT date(sale_date) AS day, SUM(total_amount) AS total\nFROM sale\nGROUP BY date(sale_date)\nORDER BY total DESC\nLIMIT 1;'],
  ['Top 5 watches', 'SELECT b.brand_name, w.model_name, SUM(si.quantity) AS sold\nFROM sale_item si\nJOIN watch w ON w.watch_id = si.watch_id\nJOIN brand b ON b.brand_id = w.brand_id\nGROUP BY w.watch_id\nORDER BY sold DESC\nLIMIT 5;'],
  ['Low stock (view)', 'SELECT * FROM v_low_stock;'],
  ['Dues (view)', 'SELECT sale_id, customer_name, total_amount, paid, due\nFROM v_sale_summary\nWHERE due > 0;'],
  ['Stock value by brand', 'SELECT b.brand_name, SUM(w.stock_qty) AS units, SUM(w.stock_qty * w.purchase_price) AS value\nFROM watch w JOIN brand b ON b.brand_id = w.brand_id\nGROUP BY b.brand_id\nORDER BY value DESC;'],
  ['Table structure', "SELECT * FROM pragma_table_info('sale_item');"],
  ['Foreign keys of sale_item', "SELECT * FROM pragma_foreign_key_list('sale_item');"]
];
function sqlPage(q, table) {
  const objs = rows("/* All tables, views and triggers (SQLite catalog) */ SELECT name, type, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','view','trigger') ORDER BY type, name");
  const base = objs.filter(o => o.type === 'table');
  const counts = base.length ? Object.fromEntries(rows('/* Exact number of rows in every table (UNION ALL) */ ' + base.map(t => `SELECT '${t.name}' AS t, COUNT(*) AS n FROM "${t.name}"`).join(' UNION ALL ')).map(r => [r.t, r.n])) : {};
  const fks = base.flatMap(t => db.exec(`SELECT * FROM pragma_foreign_key_list('${t.name}')`)[0]?.values.map(v => [t.name, v[3], v[2], v[4]]) || []);
  if (table) q = `SELECT * FROM ${table.replace(/\W/g, '')} LIMIT 100;`;
  q = q ?? SAMPLES[0][1];
  let out = '';
  if (q && (table || sessionStorage.getItem('ws_sql_ran') || /^\s*(select|pragma|with)/i.test(q))) {
    const t0 = performance.now();
    try {
      const res = db.exec(q), ms = performance.now() - t0, changed = db.getRowsModified();
      const write = !/^\s*(select|pragma|with|explain)/i.test(q.replace(/^\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/)*/, ''));
      if (write) save();
      QLOG.push({ sql: '/* Your query (SQL console) */ ' + q, p: [], ms, n: res[0]?.values.length ?? changed });
      out = res.length ? res.map(r => `<p class="muted small mt">${r.values.length} ${L('row(s)', 'সারি')} · ${ms.toFixed(2)} ms</p><div class="tablewrap result-table"><table class="sortable"><thead><tr>${r.columns.map(c => `<th>${e(c)}</th>`).join('')}</tr></thead><tbody>
        ${r.values.slice(0, 500).map(v => `<tr>${v.map(x => `<td>${x === null ? '<i class="muted">NULL</i>' : typeof x === 'string' && x.startsWith('data:') ? '[image]' : e(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')
        : `<div class="flash ok mt">Query OK · ${changed} ${L('row(s) changed', 'সারি পরিবর্তন')} · ${ms.toFixed(2)} ms</div>`;
    } catch (x) { QLOG.push({ sql: '/* Your query (SQL console) */ ' + q, p: [], ms: 0, n: 0, err: x.message }); out = `<div class="flash err mt">${e(x.message)}</div>`; }
  }
  sessionStorage.removeItem('ws_sql_ran');
  page(L('Database & SQL', 'ডেটাবেস ও SQL'), `<div class="db-grid"><div class="card"><div class="row between"><h3>${icon('db')}${L('SQL console', 'SQL কনসোল')}</h3></div>
  <div class="chips">${SAMPLES.map((s, i) => `<button type="button" class="chip" data-act="sample" data-i="${i}">${e(s[0])}</button>`).join('')}</div>
  <form data-act="sql"><textarea name="q" class="sqlbox" spellcheck="false" id="sqlbox">${e(q)}</textarea><div class="row between mt"><span class="muted small">${L('SQLite engine in the browser — same tables, keys, triggers and views as our MySQL database.', 'ব্রাউজারে SQLite — আমাদের MySQL ডেটাবেসের একই টেবিল, কি, ট্রিগার ও ভিউ।')} · Ctrl+Enter</span>
  <button class="btn primary">${icon('play')} ${L('Run query', 'কোয়েরি চালান')}</button></div></form>${out}</div>
  <aside class="card schema"><h3>${icon('grid')}${L('Tables', 'টেবিল')} <small class="muted">(${base.length})</small></h3>
  <div class="tlist">${base.map(t => `<a href="#/sql/${t.name}"><span>${e(t.name)}</span><b>${counts[t.name] ?? 0}</b></a>`).join('')}</div>
  <h3 class="mt">${icon('eye')}${L('Views', 'ভিউ')}</h3><div class="tlist">${objs.filter(o => o.type === 'view').map(t => `<a href="#/sql/${t.name}"><span>${e(t.name)}</span><i>VIEW</i></a>`).join('')}</div>
  <h3 class="mt">${icon('alert')}${L('Triggers', 'ট্রিগার')} <small class="muted">(${objs.filter(o => o.type === 'trigger').length})</small></h3><div class="tlist">${objs.filter(o => o.type === 'trigger').map(t => `<div><span>${e(t.name)}</span><i>ON ${e(t.tbl_name)}</i></div>`).join('')}</div>
  <h3 class="mt">${icon('arrow')}${L('Foreign keys', 'ফরেন কি')} <small class="muted">(${fks.length})</small></h3><div class="tlist fk">${fks.map(f => `<div><span>${e(f[0])}.${e(f[1])}</span><i>→ ${e(f[2])}.${e(f[3])}</i></div>`).join('')}</div></aside></div>`);
}

/* ======================= ROUTER ======================= */
function route() {
  const parts = (location.hash || '#/').slice(2).split('/').map(decodeURIComponent);
  if (parts[0] === 'logout') { store.set('ws_user', ''); location.hash = '#/login'; return; }
  if (!me()) return loginPage();
  if (parts[0] === 'login') return go('#/');
  QLOG = [];                                   // each page shows only its own queries (an action's queries are kept in QPREV)
  try {
    switch (parts[0]) {
      case '': return dashboard();
      case 'crud': return crudPage(parts[1], parts[2]);
      case 'sales': return parts[1] === 'new' ? newSalePage(parts[2]) : salesPage(parts[1] || '');
      case 'sale': return saleView(+parts[1]);
      case 'purchases': return purchasesPage(+parts[1] || 0);
      case 'warranty': return warrantyPage(parts[1] || '', parts[2] === '1');
      case 'reports': return reportsPage(parts[1], parts[2]);
      case 'search': return searchPage(parts[1] || '');
      case 'sql': return sqlPage(sessionStorage.getItem('ws_sql'), parts[1]);
      default: return go('#/');
    }
  } catch (x) { console.error(x); flash(dberr(x), 'err'); if (parts[0]) go('#/'); }
}
window.addEventListener('hashchange', route);

/* ======================= EVENTS ======================= */
document.addEventListener('submit', async ev => {
  const f = ev.target, a = f.dataset.act; if (!a) return; ev.preventDefault();
  try {
    if (a === 'login') {
      const d = formData(f); QLOG = [];
      const u = one('/* Login: find the user by email (password is checked against its SHA-256 hash) */ SELECT user_id, full_name, email, role, password FROM user WHERE email = ?', [d.email.trim()]);
      if (!u || u.password !== await sha(d.password)) return loginPage('Wrong email or password');
      delete u.password; store.set('ws_user', JSON.stringify(u)); return go('#/');
    }
    if (a === 'crud') return await saveCrud(f);
    if (a === 'sale') return saveSale(f);
    if (a === 'po') return savePO(f);
    if (a === 'search') { const q = formData(f).q.trim(); return go('#/search/' + encodeURIComponent(q)); }
    if (a === 'newcust') { const d = formData(f); let id;
      act('Add new customer (from the sale screen)', () => { id = run('/* Add a new customer */ INSERT INTO customer (customer_name, phone, email, address) VALUES (?,?,?,?)', [d.customer_name.trim(), d.phone.trim(), d.email.trim() || null, d.address.trim() || null]); save(); flash('Customer added.'); });
      return go('#/sales/new' + (flashMsg?.[1] === 'err' ? '' : '/' + id)); }
    if (a === 'pay') { const id = +f.dataset.sale, d = formData(f);
      act(`Receive payment for invoice #${id}`, () => {
        const due = val('/* How much is still due */ SELECT due FROM v_sale_summary WHERE sale_id = ?', [id]), amt = Math.min(+d.amount, due);
        if (amt <= 0) throw new Error('Nothing is due on this invoice.');
        tx('Record a payment', () => run('/* Record a payment */ INSERT INTO payment (sale_id, amount, method) VALUES (?,?,?)', [id, amt, d.method], 'Trigger trg_payment_after recalculates the sale status (Paid / Partial).'));
        flash(`Payment of ${tkp(amt)} received.`); });
      return go('#/sale/' + id); }
    if (a === 'return') { const d = formData(f), id = f.dataset.sale;
      act(`Return an item from invoice #${id}`, () => {
        const it = one('/* The sold item being returned */ SELECT unit_price * quantity AS amount FROM sale_item WHERE sale_item_id = ? AND sale_id = ?', [d.sale_item_id, id]);
        const refund = +d.refund || 0; if (!it) throw new Error('Item not found.');
        if (refund < 0 || refund > it.amount) throw new Error(`Refund must be between 0 and ${tkp(it.amount)}.`);
        tx('Save the return', () => run("/* Save the return */ INSERT INTO sale_return (sale_item_id, return_date, reason, refund_amount) VALUES (?,date('now','localtime'),?,?)", [d.sale_item_id, d.reason.trim(), refund],
          'Trigger trg_return_after puts the watch back in stock and marks its warranty Void.'));
        flash('Return saved. Stock updated and warranty voided.'); });
      return go('#/sale/' + id); }
    if (a === 'repnew') { const d = formData(f);
      act('Log a repair request', () => {
        const w = one('/* Check the warranty before logging a repair */ SELECT status, end_date FROM warranty WHERE warranty_id = ?', [d.warranty_id]);
        if (w.status === 'Void') throw new Error('This warranty is void (the watch was returned).');
        const free = w.end_date >= today();
        tx('Log a repair', () => run("/* Log a repair (free if the warranty is still valid) */ INSERT INTO repair (warranty_id, received_date, issue, repair_cost, status) VALUES (?,date('now','localtime'),?,?,'Received')", [d.warranty_id, d.issue.trim(), free ? 0 : Math.max(0, +d.cost || 0)]));
        flash(free ? 'Repair logged (free — under warranty).' : 'Repair logged (warranty expired — charged).'); });
      return route(); }
    if (a === 'repupd') { const d = formData(f);
      act(`Update repair #${d.repair_id}`, () => {
        tx('Update repair', () => run("/* Update repair status; set the delivery date when Delivered */ UPDATE repair SET status = ?, repair_cost = ?, delivered_date = CASE WHEN ? = 'Delivered' THEN COALESCE(delivered_date, date('now','localtime')) ELSE NULL END WHERE repair_id = ?", [d.status, Math.max(0, +d.cost || 0), d.status, d.repair_id]));
        flash(`Repair #${d.repair_id} updated to ${d.status}.`); });
      return route(); }
    if (a === 'wfind') { const d = formData(f); return go(`#/warranty/${encodeURIComponent(d.find || '')}/${d.exp ? 1 : 0}`); }
    if (a === 'rep') { const d = formData(f); return go(`#/reports/${d.from}/${d.to}`); }
    if (a === 'sql') { const q = formData(f).q; sessionStorage.setItem('ws_sql', q); sessionStorage.setItem('ws_sql_ran', '1'); return location.hash === '#/sql' ? route() : go('#/sql'); }
  } catch (x) { console.error(x); UI.toast(dberr(x), 'err'); }
});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]');
  if (!b || b.tagName === 'FORM') return;
  const a = b.dataset.act;
  if (a === 'del') { const [, , table, pk] = T[b.dataset.t];
    if (b.dataset.t === 'user' && +b.dataset.id === me().user_id) return UI.toast('You cannot delete your own account.', 'err');
    act(`Delete ${b.dataset.t} #${b.dataset.id}`, () => { run(`/* Delete one ${b.dataset.t} by primary key */ DELETE FROM ${table} WHERE ${pk} = ?`, [b.dataset.id]); save(); flash(b.dataset.t[0].toUpperCase() + b.dataset.t.slice(1) + ' deleted.'); });
    return go('#/crud/' + b.dataset.t); }
  if (a === 'postatus') { const st = b.dataset.s;
    act(`Mark purchase order #${b.dataset.id} as ${st}`, () => {
      tx('Change order status', () => run("/* Change order status (only a Pending order can change) */ UPDATE purchase_order SET status = ? WHERE po_id = ? AND status = 'Pending'", [st, b.dataset.id],
        st === 'Received' ? 'Trigger trg_po_received adds every item of this order to watch stock.' : ''));
      flash(st === 'Received' ? 'Order received. Stock increased by the trigger.' : 'Order cancelled.'); });
    return route(); }
  if (a === 'sample') { const q = SAMPLES[+b.dataset.i][1]; sessionStorage.setItem('ws_sql', q); sessionStorage.setItem('ws_sql_ran', '1'); return location.hash === '#/sql' ? route() : go('#/sql'); }
  if (a === 'reset') { if (!(await UI.confirm('Reset all data to the original sample data? Your changes in this browser will be lost.'))) return;
    await freshDB(); flash('Demo data reset.'); route(); }
});
document.addEventListener('keydown', ev => { if (ev.target.id === 'sqlbox' && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) ev.target.form.requestSubmit(); });

/* ======================= BOOT ======================= */
(async function boot() {
  try {
    SQL = await initSqlJs({ locateFile: f => 'vendor/' + f });
    const saved = store.get(DBKEY);
    if (saved) { const bin = atob(saved), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); db = new SQL.Database(u8); }
    else await freshDB();
    db.exec('PRAGMA foreign_keys = ON');
    route();
  } catch (x) {
    console.error(x);
    document.getElementById('app').innerHTML = `<div class="install"><div class="card login"><h2>Could not start the database</h2><p class="muted">${e(x.message)}</p>
      <button class="btn primary" onclick="localStorage.clear();location.reload()">Reset & reload</button></div></div>`;
  }
})();
