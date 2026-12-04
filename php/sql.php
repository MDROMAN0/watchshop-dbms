<?php require 'config.php'; need_login();
/* "Database & SQL" page: shows the structure of watch_business_db (tables, keys, triggers, views)
   and lets you run read-only queries.  Changing data is done through the app or phpMyAdmin. */
$tables = rows('/* All tables and views in this database (information_schema) */
  SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_TYPE, TABLE_NAME');
$base = array_values(array_filter($tables, fn($t) => $t['type'] === 'BASE TABLE'));
$counts = $base ? array_column(rows('/* Exact number of rows in every table (UNION ALL) */ '
  . implode(' UNION ALL ', array_map(fn($t) => "SELECT '{$t['name']}' AS t, COUNT(*) AS n FROM `{$t['name']}`", $base))), 'n', 't') : [];
$fks = rows('/* Foreign keys: which column points to which table */
  SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, REFERENCED_TABLE_NAME AS ref_tbl, REFERENCED_COLUMN_NAME AS ref_col
  FROM information_schema.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME');
$trg = rows('/* Triggers */
  SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event, EVENT_OBJECT_TABLE AS tbl
  FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY EVENT_OBJECT_TABLE');

$SAMPLES = [
  'Top 5 customers' => "SELECT c.customer_name, COUNT(*) AS orders, SUM(s.total_amount) AS spent\nFROM sale s JOIN customer c ON c.customer_id = s.customer_id\nGROUP BY c.customer_id\nORDER BY spent DESC\nLIMIT 5;",
  'Max sales day'   => "SELECT DATE(sale_date) AS day, SUM(total_amount) AS total\nFROM sale\nGROUP BY DATE(sale_date)\nORDER BY total DESC\nLIMIT 1;",
  'Top 5 watches'   => "SELECT b.brand_name, w.model_name, SUM(si.quantity) AS sold\nFROM sale_item si\nJOIN watch w ON w.watch_id = si.watch_id\nJOIN brand b ON b.brand_id = w.brand_id\nGROUP BY w.watch_id\nORDER BY sold DESC\nLIMIT 5;",
  'Low stock (view)'=> "SELECT * FROM v_low_stock;",
  'Dues (view)'     => "SELECT sale_id, customer_name, total_amount, paid, due\nFROM v_sale_summary\nWHERE due > 0;",
  'Stock value by brand' => "SELECT b.brand_name, SUM(w.stock_qty) AS units, SUM(w.stock_qty * w.purchase_price) AS value\nFROM watch w JOIN brand b ON b.brand_id = w.brand_id\nGROUP BY b.brand_id\nORDER BY value DESC;",
  'Table structure' => "DESCRIBE sale_item;",
  'Triggers'        => "SHOW TRIGGERS;",
];
$sql = '';
if (isset($_GET['table'])) $sql = 'SELECT * FROM `' . preg_replace('/\W/', '', $_GET['table']) . '` LIMIT 100;';
if (isset($_POST['sql'])) $sql = trim($_POST['sql']);
if ($sql === '') $sql = reset($SAMPLES);
$res = null; $err = ''; $ms = 0;
if (isset($_POST['sql']) || isset($_GET['table'])) {
    $clean = preg_replace('/^\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/)*/', '', $sql);
    if (!preg_match('/^\s*(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN|WITH)\b/i', $clean) || preg_match('/;\s*\S/', rtrim($clean, "; \n\r\t"))) {
        $err = 'This console is read-only: one SELECT / SHOW / DESCRIBE / EXPLAIN query at a time. Use the app (or phpMyAdmin) to change data.';
    } else {
        try {
            $db->query('START TRANSACTION READ ONLY');            // extra safety: the database itself refuses writes here
            $t0 = microtime(true); $r = $db->query(rtrim($clean, "; \n\r\t")); $ms = round((microtime(true) - $t0) * 1000, 2);
            $res = ['cols' => array_map(fn($f) => $f->name, $r->fetch_fields()), 'rows' => $r->fetch_all(MYSQLI_NUM)]; $db->rollback();
            $QLOG[] = ['sql' => "/* Your query (SQL console) */ $clean", 'p' => [], 'ms' => $ms, 'n' => count($res['rows'])];
        } catch (Throwable $ex) { try { $db->rollback(); } catch (Throwable $x) {} $err = $ex->getMessage(); $QLOG[] = ['sql' => "/* Your query (SQL console) */ $clean", 'p' => [], 'ms' => 0, 'n' => 0, 'err' => $err]; }
    }
}
page_top(L('Database & SQL', 'ডেটাবেস ও SQL'));
?>
<div class="db-grid">
<div class="card">
  <div class="row between"><h3><?= icon('db') ?><?= L('SQL console','SQL কনসোল') ?> <small class="muted">(<?= L('read-only','শুধু পড়া') ?>)</small></h3>
  <a class="btn sm ghost" href="http://localhost/phpmyadmin/index.php?route=/database/structure&db=watch_business_db" target="_blank" rel="noopener"><?= icon('ext') ?> phpMyAdmin</a></div>
  <div class="chips"><?php foreach ($SAMPLES as $k => $v) echo '<button type="button" class="chip" data-sample="' . e($v) . '">' . e($k) . '</button>'; ?></div>
  <form method="post"><textarea name="sql" class="sqlbox" spellcheck="false" id="sqlbox"><?= e($sql) ?></textarea>
  <div class="row between mt"><span class="muted small"><?= L('MySQL / MariaDB · database','MySQL / MariaDB · ডেটাবেস') ?> <code>watch_business_db</code> · Ctrl+Enter</span>
  <button class="btn primary"><?= icon('play') ?> <?= L('Run query','কোয়েরি চালান') ?></button></div></form>
  <?php if ($err): ?><div class="flash err mt"><?= e($err) ?></div><?php endif; ?>
  <?php if ($res): ?><p class="muted small mt"><?= count($res['rows']) ?> <?= L('row(s)','সারি') ?> · <?= $ms ?> ms</p>
  <div class="tablewrap result-table"><table class="sortable"><thead><tr><?php foreach ($res['cols'] as $c) echo '<th>' . e($c) . '</th>'; ?></tr></thead><tbody>
  <?php foreach (array_slice($res['rows'], 0, 500) as $r) { echo '<tr>'; foreach ($r as $v) echo '<td>' . ($v === null ? '<i class="muted">NULL</i>' : e($v)) . '</td>'; echo '</tr>'; }
  if (!$res['rows']) echo empty_row(max(1, count($res['cols'])), 'No rows', 'কোনো সারি নেই'); ?></tbody></table></div><?php endif; ?>
</div>
<aside class="card schema">
  <h3><?= icon('grid') ?><?= L('Tables','টেবিল') ?> <small class="muted">(<?= count($base) ?>)</small></h3>
  <div class="tlist"><?php foreach ($base as $t) echo '<a href="?table=' . e($t['name']) . '"><span>' . e($t['name']) . '</span><b>' . ($counts[$t['name']] ?? 0) . '</b></a>'; ?></div>
  <h3 class="mt"><?= icon('eye') ?><?= L('Views','ভিউ') ?></h3>
  <div class="tlist"><?php foreach ($tables as $t) if ($t['type'] === 'VIEW') echo '<a href="?table=' . e($t['name']) . '"><span>' . e($t['name']) . '</span><i>VIEW</i></a>'; ?></div>
  <h3 class="mt"><?= icon('alert') ?><?= L('Triggers','ট্রিগার') ?> <small class="muted">(<?= count($trg) ?>)</small></h3>
  <div class="tlist"><?php foreach ($trg as $t) echo '<div><span>' . e($t['name']) . '</span><i>' . e($t['timing'] . ' ' . $t['event'] . ' ON ' . $t['tbl']) . '</i></div>'; ?></div>
  <h3 class="mt"><?= icon('arrow') ?><?= L('Foreign keys','ফরেন কি') ?> <small class="muted">(<?= count($fks) ?>)</small></h3>
  <div class="tlist fk"><?php foreach ($fks as $f) echo '<div><span>' . e($f['tbl']) . '.' . e($f['col']) . '</span><i>→ ' . e($f['ref_tbl']) . '.' . e($f['ref_col']) . '</i></div>'; ?></div>
</aside>
</div>
<script>
document.addEventListener('click', e => { const b = e.target.closest('[data-sample]'); if (b) { const t = document.getElementById('sqlbox'); t.value = b.dataset.sample; t.form.requestSubmit(); } });
document.getElementById('sqlbox').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.target.form.requestSubmit(); });
</script>
<?php page_end();
