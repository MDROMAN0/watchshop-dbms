<?php
/* =====================================================================
   WatchShop — Watch Business Data Management System (CSE311L Group 08)
   PHP + MySQL (XAMPP).  Database: watch_business_db  (manage it in phpMyAdmin)
   Every query goes through q(), which also records it so the page can
   show the exact SQL it ran (the "SQL" button at the bottom-right).
   ===================================================================== */
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
session_start();
try {
    $db = new mysqli('localhost', 'root', '', 'watch_business_db');   // XAMPP default: root, no password
    $db->set_charset('utf8mb4');
} catch (mysqli_sql_exception $e) {
    header('Location: install.php'); exit;
}

// ---------- Query helpers (prepared statements) ----------
$QLOG = [];                                   // every SQL statement run on this request
function q($sql, $params = [], $note = '') {
    global $db, $QLOG;
    $t0 = microtime(true);
    $entry = ['sql' => $sql, 'p' => array_values($params), 'ms' => 0, 'n' => 0, 'note' => $note];
    try {
        $st = $db->prepare($sql);
        if ($params) $st->bind_param(str_repeat('s', count($params)), ...array_values($params));
        $st->execute();
        $entry['n'] = $st->affected_rows;
        $entry['ms'] = round((microtime(true) - $t0) * 1000, 2);
        $QLOG[] = $entry;
        return $st;
    } catch (mysqli_sql_exception $ex) {
        $entry['err'] = $ex->getMessage(); $entry['ms'] = round((microtime(true) - $t0) * 1000, 2);
        $QLOG[] = $entry; throw $ex;
    }
}
function rows($sql, $p = []) {                 // SELECT -> array of rows
    global $QLOG;
    $r = q($sql, $p)->get_result(); $out = $r ? $r->fetch_all(MYSQLI_ASSOC) : [];
    $QLOG[count($QLOG) - 1]['n'] = count($out);
    return $out;
}
function one($sql, $p = [])  { $r = rows($sql, $p); return $r[0] ?? null; }
function val($sql, $p = [])  { $r = one($sql, $p); return $r ? array_values($r)[0] : null; }
function tx_begin($label) { global $db, $QLOG; $db->begin_transaction(); $QLOG[] = ['sql' => "/* $label */ START TRANSACTION", 'p' => [], 'ms' => 0, 'n' => 0]; }
function tx_commit()  { global $db, $QLOG; $db->commit();   $QLOG[] = ['sql' => '/* Save everything */ COMMIT', 'p' => [], 'ms' => 0, 'n' => 0]; }
function tx_rollback(){ global $db, $QLOG; try { $db->rollback(); } catch (Throwable $e) {} $QLOG[] = ['sql' => '/* Error: undo everything */ ROLLBACK', 'p' => [], 'ms' => 0, 'n' => 0]; }

// Turn MySQL errors into messages a shop user understands
function dberr(Throwable $ex) {
    $m = $ex->getMessage();
    if (str_contains($m, 'Duplicate') && str_contains($m, 'serial_no')) return 'This serial number is already sold. Each watch needs a unique serial.';
    if (str_contains($m, 'Duplicate') && str_contains($m, 'phone')) return 'A customer with this phone number already exists.';
    if (str_contains($m, 'Duplicate') && str_contains($m, 'email')) return 'This email is already used.';
    if (str_contains($m, 'Duplicate') && str_contains($m, 'sale_item_id')) return 'This item is already returned.';
    if (str_contains($m, 'Duplicate')) return 'This value already exists.';
    if (str_contains($m, 'foreign key')) return 'Cannot delete: this record is used in other records (foreign key).';
    if (str_contains($m, 'CONSTRAINT') || str_contains($m, 'Check constraint')) return 'Invalid value (negative numbers are not allowed).';
    return $m;
}

// ---------- Small UI helpers ----------
function e($s) { return htmlspecialchars((string)$s, ENT_QUOTES); }
function tk($n) { return '৳&nbsp;' . number_format((float)$n, 0); }   // &nbsp; keeps ৳ and the number together
function tkp($n) { return '৳ ' . number_format((float)$n, 0); }                  // plain text version (toasts, tooltips)
function d($s) { return $s ? date('d M Y', strtotime($s)) : ''; }
function L($en, $bn) { return '<span class="i18n" data-en="' . e($en) . '" data-bn="' . e($bn) . '">' . e($en) . '</span>'; }
function ph($en, $bn) { return 'placeholder="' . e($en) . '" data-ph-en="' . e($en) . '" data-ph-bn="' . e($bn) . '"'; }
function th($en, $bn = null, $cls = '') { return '<th' . ($cls ? " class=\"$cls\"" : '') . '>' . L($en, $bn ?? $en) . '</th>'; }
function empty_row($cols, $en, $bn) { return "<tr class=\"empty\"><td colspan=\"$cols\"><div class=\"empty-state\">" . icon('info') . L($en, $bn) . '</div></td></tr>'; }
function avatar($name) { return '<span class="av">' . e(mb_strtoupper(mb_substr(trim($name), 0, 1))) . '</span>'; }
function person($name, $sub = '') { return '<div class="person">' . avatar($name) . '<div><b>' . e($name) . '</b>' . ($sub !== '' ? '<small>' . e($sub) . '</small>' : '') . '</div></div>'; }
function flash($msg, $type = 'ok') { $_SESSION['flash'] = [$msg, $type]; }
function go($url) {                            // redirect; keep the SQL of this action to show on the next page
    global $QLOG, $ACTION;
    if ($_SERVER['REQUEST_METHOD'] === 'POST' && $QLOG) $_SESSION['qprev'] = ['title' => $ACTION ?? 'Form submitted', 'log' => $QLOG];
    header("Location: $url"); exit;
}
function me() { return $_SESSION['user'] ?? null; }
function is_admin() { return (me()['role'] ?? '') === 'Admin'; }
function need_login() { if (!me()) { header('Location: login.php'); exit; } }
function need_admin() { need_login(); if (!is_admin()) { flash('Only Admin can do this.', 'err'); go('index.php'); } }
function thumb($src, $cls = '') { return '<img class="thumb ' . $cls . '" src="' . e($src ?: 'assets/watches/placeholder.svg') . '" alt="" loading="lazy">'; }
function badge($s) {
    $c = ['Paid'=>'g','Active'=>'g','Received'=>'b','Delivered'=>'g','Ready'=>'g','Partial'=>'y','In Repair'=>'y','Pending'=>'y','Due'=>'r','Void'=>'r','Expired'=>'r','Cancelled'=>'r','Admin'=>'b','Salesperson'=>'g'][$s] ?? 'b';
    return "<span class=\"badge $c\">" . e($s) . "</span>";
}
function options($sql, $sel = null) {         // <option> list from an (id, label) query
    $o = '';
    foreach (rows($sql) as $r) { $v = array_values($r);
        $o .= '<option value="' . e($v[0]) . '"' . ($v[0] == $sel ? ' selected' : '') . '>' . e($v[1]) . '</option>'; }
    return $o;
}
function methods($sel = '') { $o = ''; foreach (['Cash','bKash','Nagad','Card'] as $m) $o .= '<option' . ($m === $sel ? ' selected' : '') . ">$m</option>"; return $o; }

// ---------- Inline SVG icons (work offline) ----------
function icon($n) {
    $p = [
      'dash'=>'<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
      'watch'=>'<circle cx="12" cy="12" r="6"/><path d="M12 9v3l1.5 1.5M9 3h6l1 3.5M9 21h6l1-3.5M8 6.5 9 3M8 17.5 9 21"/>',
      'sale'=>'<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
      'box'=>'<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
      'tool'=>'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
      'users'=>'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M17.5 14.5A5 5 0 0 1 22 19.5"/>',
      'truck'=>'<path d="M2 6h11v10H2zM13 10h4l4 4v2h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
      'tag'=>'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
      'grid'=>'<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
      'chart'=>'<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/>',
      'lock'=>'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
      'money'=>'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
      'cal'=>'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
      'alert'=>'<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
      'down'=>'<path d="M12 5v14M5 12l7 7 7-7"/>',
      'trophy'=>'<path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
      'up'=>'<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
      'undo'=>'<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
      'out'=>'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
      'plus'=>'<path d="M12 5v14M5 12h14"/>',
      'edit'=>'<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
      'trash'=>'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
      'eye'=>'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      'save'=>'<path d="M5 3h11l5 5v13H3V5a2 2 0 0 1 2-2z"/><path d="M7 3v6h8V3M7 21v-7h10v7"/>',
      'search'=>'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
      'x'=>'<path d="M6 6l12 12M18 6 6 18"/>',
      'check'=>'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
      'sun'=>'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
      'moon'=>'<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
      'play'=>'<path d="M7 4.5v15l12-7.5z"/>',
      'menu'=>'<path d="M4 7h16M4 12h16M4 17h10"/>',
      'shield'=>'<path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
      'arrow'=>'<path d="M5 12h14M13 6l6 6-6 6"/>',
      'db'=>'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
      'back'=>'<path d="M19 12H5M11 18l-6-6 6-6"/>',
      'user'=>'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
      'filter'=>'<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
      'ext'=>'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
      'phone'=>'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
      'info'=>'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
      'card'=>'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
      'print'=>'<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>',
    ][$n] ?? '';
    return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' . $p . '</svg>';
}

// ---------- Smooth area chart (inline SVG, no library) ----------
function area_chart($labels, $values, $tips) {
    $n = count($values); $W = 560; $H = 220; $l = 8; $r = 8; $t = 26; $b = 26;
    $max = max(1, max($values)); $pts = [];
    foreach ($values as $i => $v) $pts[] = [round($l + ($W - $l - $r) * $i / max(1, $n - 1), 1), round($t + ($H - $t - $b) * (1 - $v / $max), 1)];
    $d = 'M' . $pts[0][0] . ' ' . $pts[0][1];
    for ($i = 1; $i < $n; $i++) { $mx = round(($pts[$i - 1][0] + $pts[$i][0]) / 2, 1);
        $d .= " C$mx {$pts[$i - 1][1]} $mx {$pts[$i][1]} {$pts[$i][0]} {$pts[$i][1]}"; }
    $base = $H - $b; $pk = array_search(max($values), $values);
    $s = '<svg class="area" viewBox="0 0 ' . $W . ' ' . $H . '" role="img"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--gold);stop-opacity:.32"/><stop offset="1" style="stop-color:var(--gold);stop-opacity:0"/></linearGradient></defs>';
    foreach ([0, .5, 1] as $g) { $y = $t + ($H - $t - $b) * $g; $s .= "<line class=\"gl\" x1=\"$l\" x2=\"" . ($W - $r) . "\" y1=\"$y\" y2=\"$y\"/>"; }
    $s .= "<path class=\"fl\" fill=\"url(#ag)\" d=\"$d L{$pts[$n - 1][0]} $base L{$pts[0][0]} $base Z\"/><path class=\"ln\" pathLength=\"1\" d=\"$d\"/>";
    foreach ($pts as $i => $p) {
        $s .= '<circle' . ($values[$i] ? '' : ' class="z"') . " cx=\"$p[0]\" cy=\"$p[1]\" r=\"" . ($values[$i] ? 3.5 : 2) . '"><title>' . e($tips[$i]) . '</title></circle>';
        if ($i % 2 == ($n - 1) % 2) $s .= "<text x=\"$p[0]\" y=\"" . ($H - 6) . '" text-anchor="middle">' . e($labels[$i]) . '</text>';
    }
    if (max($values) > 0) { $p = $pts[$pk]; $a = $pk < 2 ? 'start' : ($pk > $n - 3 ? 'end' : 'middle');
        $s .= "<text class=\"pk\" x=\"$p[0]\" y=\"" . ($p[1] - 10) . "\" text-anchor=\"$a\">" . e(tkp($values[$pk])) . '</text>'; }
    return $s . '</svg>';
}

// ---------- Layout ----------
function page_top($title, $crumb = null) {
    need_login();
    $u = me(); $cur = basename($_SERVER['PHP_SELF']); $t = $_GET['t'] ?? '';
    $nav = [
        ['Main','মূল'],
        ['index.php','',       'dash', 'Dashboard','ড্যাশবোর্ড'],
        ['sales.php','',       'sale', 'Sales','বিক্রয়'],
        ['warranty.php','',    'tool', 'Warranty & Repair','ওয়ারেন্টি ও মেরামত'],
        ['reports.php','',     'chart','Reports & Analytics','রিপোর্ট ও অ্যানালিটিক্স'],
        ['Inventory','ইনভেন্টরি'],
        ['crud.php','watch',   'watch','Watches','ঘড়ি'],
        ['purchases.php','',   'box',  'Purchase Orders','ক্রয় অর্ডার'],
        ['crud.php','brand',   'tag',  'Brands','ব্র্যান্ড'],
        ['crud.php','category','grid', 'Categories','ক্যাটাগরি'],
        ['People','মানুষ'],
        ['crud.php','customer','users','Customers','কাস্টমার'],
        ['crud.php','supplier','truck','Suppliers','সাপ্লায়ার'],
    ];
    if (is_admin()) $nav[] = ['crud.php','user','lock','Users','ইউজার'];
    array_push($nav, ['Database','ডেটাবেস'], ['sql.php','','db','Database & SQL','ডেটাবেস ও SQL']);
    $plain = strip_tags($title);
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>' . e($plain) . ' · WatchShop</title><link rel="icon" href="assets/watches/1.svg"><link rel="stylesheet" href="assets/style.css">
<script>try{document.documentElement.dataset.theme=localStorage.getItem("theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}</script></head><body>
<aside class="side"><a class="logo" href="index.php"><span class="mark">' . icon('watch') . '</span><div><b>Watch</b>Shop<small>Business Manager</small></div></a><nav>';
    foreach ($nav as $n) {
        if (count($n) == 2) { echo '<div class="navhead">' . L($n[0], $n[1]) . '</div>'; continue; }
        [$f, $tt, $ic, $en, $bn] = $n;
        $on = ($cur == $f && $tt == $t) || ($f == 'sales.php' && $cur == 'sale_view.php') ? ' on' : '';
        echo "<a class=\"nav$on\" href=\"" . $f . ($tt ? "?t=$tt" : '') . '">' . icon($ic) . L($en, $bn) . '</a>';
    }
    echo '</nav><div class="sidefoot"><b>' . icon('db') . ' MySQL · watch_business_db</b><a href="http://localhost/phpmyadmin/index.php?route=/database/structure&db=watch_business_db" target="_blank" rel="noopener">' . L('Open in phpMyAdmin', 'phpMyAdmin-এ খুলুন') . ' ' . icon('ext') . '</a></div></aside>
<div class="scrim" data-menu></div>
<main><header class="top"><button class="btn ghost icon-btn menu-btn" data-menu aria-label="Menu">' . icon('menu') . '</button>
<div class="ttl"><div class="crumb">' . ($crumb ?? 'WatchShop') . '</div><h1>' . $title . '</h1></div>
<form class="topsearch" action="search.php" method="get" role="search">' . icon('search') . '<input id="topSearch" name="q" value="' . e($_GET['q'] ?? '') . '" ' . ph('Search watches, customers, serials…', 'ঘড়ি, কাস্টমার, সিরিয়াল খুঁজুন…') . '><kbd>/</kbd></form>
<div class="tools"><button class="btn ghost" id="langBtn">বাংলা</button><button class="btn ghost icon-btn" id="themeBtn" title="Theme" aria-label="Theme">' . icon('moon') . '</button>
<div class="who"><span class="avatar">' . e(mb_substr($u['full_name'], 0, 1)) . '</span><div>' . e($u['full_name']) . '<small>' . e($u['role']) . '</small></div></div>
<a class="btn ghost icon-btn" href="logout.php" title="Logout" aria-label="Logout">' . icon('out') . '</a></div></header><div class="content">';
    if (!empty($_SESSION['flash'])) { [$m, $ty] = $_SESSION['flash']; unset($_SESSION['flash']);
        echo '<div data-flash="' . e($m) . '" data-type="' . $ty . '" hidden></div>'; }
}
function page_end() {
    global $QLOG;
    $cur = basename($_SERVER['PHP_SELF']); $t = $_GET['t'] ?? '';
    $on = fn($c) => $c ? ' class="on"' : '';
    $prev = $_SESSION['qprev'] ?? null; unset($_SESSION['qprev']);
    echo '</div><nav class="tabbar">
<a href="index.php"' . $on($cur == 'index.php') . '>' . icon('dash') . '<span>' . L('Home', 'হোম') . '</span></a>
<a href="sales.php"' . $on(in_array($cur, ['sales.php', 'sale_view.php']) && !isset($_GET['new'])) . '>' . icon('sale') . '<span>' . L('Sales', 'বিক্রয়') . '</span></a>
<a href="sales.php?new=1" class="fab" aria-label="New sale">' . icon('plus') . '</a>
<a href="crud.php?t=watch"' . $on($cur == 'crud.php' && $t == 'watch') . '>' . icon('watch') . '<span>' . L('Watches', 'ঘড়ি') . '</span></a>
<a href="reports.php"' . $on($cur == 'reports.php') . '>' . icon('chart') . '<span>' . L('Reports', 'রিপোর্ট') . '</span></a></nav></main>
<script src="assets/ui.js"></script><script>UI.init();UI.renderSql(' . json_encode($QLOG, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . ',' . json_encode($prev, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . ',{engine:"MySQL / MariaDB · database watch_business_db",pma:"http://localhost/phpmyadmin/index.php?route=/database/structure&db=watch_business_db"});</script></body></html>';
}
