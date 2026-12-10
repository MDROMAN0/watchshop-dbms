<?php require 'config.php'; need_login();

// ---- KPI cards: one query with sub-queries ----
$k = one('/* Dashboard KPI cards (one query, many sub-queries) */
  SELECT
  (SELECT COALESCE(SUM(total_amount),0) FROM sale WHERE DATE(sale_date) = CURDATE())                         AS today,
  (SELECT COALESCE(SUM(total_amount),0) FROM sale WHERE YEAR(sale_date) = YEAR(CURDATE()) AND MONTH(sale_date) = MONTH(CURDATE())) AS month,
  (SELECT COUNT(*) FROM sale WHERE YEAR(sale_date) = YEAR(CURDATE()) AND MONTH(sale_date) = MONTH(CURDATE()))     AS month_n,
  (SELECT COALESCE(SUM(stock_qty * purchase_price),0) FROM watch)                                            AS stock_value,
  (SELECT COALESCE(SUM(stock_qty),0) FROM watch)                                                             AS units,
  (SELECT COALESCE(SUM(due),0) FROM v_sale_summary)                                                          AS dues,
  (SELECT COUNT(*) FROM v_low_stock)                                                                         AS low,
  (SELECT COUNT(*) FROM repair WHERE status <> "Delivered")                                                  AS repairs,
  (SELECT COUNT(*) FROM warranty WHERE status = "Active" AND end_date >= CURDATE())                          AS warranties,
  (SELECT COUNT(*) FROM customer)                                                                            AS customers');

$days = rows('/* Sales total per day — last 14 days (chart) */
  SELECT DATE(sale_date) AS d, SUM(total_amount) AS t FROM sale
  WHERE sale_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) GROUP BY DATE(sale_date)');
$map = array_column($days, 't', 'd');

$best = rows('/* Best sellers: units sold per watch (LEFT JOIN keeps unsold watches) */
  SELECT w.watch_id, w.image, w.model_name, b.brand_name, w.sale_price, COALESCE(SUM(si.quantity),0) AS sold
  FROM watch w JOIN brand b ON b.brand_id = w.brand_id
  LEFT JOIN sale_item si ON si.watch_id = w.watch_id
  GROUP BY w.watch_id ORDER BY sold DESC, w.sale_price DESC LIMIT 5');

$low = rows('/* Low-stock alert (view v_low_stock + photo from watch) */ SELECT v.*, w.image FROM v_low_stock v JOIN watch w ON w.watch_id = v.watch_id ORDER BY v.stock_qty');
$recent = rows('/* Recent sales (view v_sale_summary) */ SELECT * FROM v_sale_summary ORDER BY sale_date DESC LIMIT 6');

page_top(L('Dashboard', 'ড্যাশবোর্ড'));
$h = (int)date('G'); $greet = $h < 12 ? ['Good morning','শুভ সকাল'] : ($h < 17 ? ['Good afternoon','শুভ অপরাহ্ন'] : ['Good evening','শুভ সন্ধ্যা']);
$first = explode(' ', me()['full_name'])[1] ?? me()['full_name'];
?>
<section class="hero"><div><small><?= date('l, d F Y') ?></small>
  <h2><?= L($greet[0], $greet[1]) ?>, <em><?= e($first) ?></em></h2>
  <p><?= L('Here is how your watch store is doing today.','আজ আপনার ঘড়ির দোকানের অবস্থা।') ?></p>
  <div class="row"><a class="btn gold" href="sales.php?new=1"><?= icon('plus') ?> <?= L('New Sale','নতুন বিক্রয়') ?></a>
  <a class="btn glass" href="reports.php"><?= icon('chart') ?> <?= L('View reports','রিপোর্ট দেখুন') ?></a></div></div>
  <div class="hero-side"><div class="stat"><small><?= L('This month','এই মাসে') ?></small><b><?= tk($k['month']) ?></b>
  <span><?= $k['month_n'] ?> <?= L('sales','টি বিক্রয়') ?> · <?= L('today','আজ') ?> <?= tk($k['today']) ?></span></div>
  <div class="clock"><i class="h"></i><i class="m"></i><i class="s"></i></div></div></section>
<?php
$cards = [["Today's Sales",'আজকের বিক্রয়',tk($k['today']),'money','sales.php'],
          ['This Month','এই মাসে',tk($k['month']),'cal','reports.php',$k['month_n'] . ' sales'],
          ['Stock Value','স্টকের মূল্য',tk($k['stock_value']),'box','crud.php?t=watch',$k['units'] . ' units'],
          ['Outstanding Dues','বকেয়া',tk($k['dues']),'alert','sales.php?status=Due'],
          ['Low Stock Items','কম স্টক',$k['low'],'down','crud.php?t=watch'],
          ['Pending Repairs','চলমান মেরামত',$k['repairs'],'tool','warranty.php'],
          ['Active Warranties','সক্রিয় ওয়ারেন্টি',$k['warranties'],'shield','warranty.php'],
          ['Customers','কাস্টমার',$k['customers'],'users','crud.php?t=customer']];
?>
<div class="kpis"><?php foreach ($cards as $c): ?><a class="kpi" href="<?= $c[4] ?>"><i class="k-<?= $c[3] ?>"><?= icon($c[3]) ?></i><div><small><?= L($c[0], $c[1]) ?></small><b><?= $c[2] ?></b><?= isset($c[5]) ? '<small class="muted">' . e($c[5]) . '</small>' : '' ?></div></a><?php endforeach; ?></div>

<div class="card"><div class="row between"><h3><?= L('Best Sellers','সেরা বিক্রিত ঘড়ি') ?></h3><a class="btn ghost sm" href="crud.php?t=watch"><?= L('View all watches','সব ঘড়ি দেখুন') ?> <?= icon('arrow') ?></a></div><div class="strip">
<?php foreach ($best as $i => $w): ?>
  <div class="mini-card"><span class="rank">#<?= $i + 1 ?></span><img src="<?= e($w['image'] ?: 'assets/watches/placeholder.svg') ?>" alt="">
  <small><?= e($w['brand_name']) ?></small><b><?= e($w['model_name']) ?></b><div class="row between"><span><?= tk($w['sale_price']) ?></span><span class="badge g"><?= $w['sold'] ?> <?= L('sold','বিক্রি') ?></span></div></div>
<?php endforeach; ?></div></div>

<div class="grid2">
  <div class="card"><div class="row between"><h3><?= L('Sales — last 14 days','বিক্রয় — গত ১৪ দিন') ?></h3><span class="muted small"><?= L('Total','মোট') ?> <b><?= tk(array_sum($map)) ?></b></span></div>
  <?php $lb = $vs = $tp = [];
  for ($i = 13; $i >= 0; $i--) { $dd = date('Y-m-d', strtotime("-$i day")); $v = (float)($map[$dd] ?? 0);
    $lb[] = date('d', strtotime($dd)); $vs[] = $v; $tp[] = date('d M', strtotime($dd)) . ' · ' . tkp($v); }
  echo area_chart($lb, $vs, $tp); ?></div>
  <div class="card"><h3><?= L('Low Stock Alert','কম স্টক সতর্কতা') ?> <small class="muted">(<?= count($low) ?>)</small></h3>
  <div class="tablewrap"><table><thead><tr><?= th('Watch','ঘড়ি') . th('Stock','স্টক') . th('Reorder at','রিঅর্ডার লেভেল') ?></tr></thead><tbody>
  <?php foreach ($low as $w) echo '<tr class="warn"><td><div class="prod">' . thumb($w['image']) . '<div><small class="muted">' . e($w['brand_name']) . '</small><br><b>' . e($w['model_name']) . "</b></div></div></td><td><span class=\"badge r\">{$w['stock_qty']}</span></td><td>{$w['reorder_level']}</td></tr>";
  if (!$low) echo empty_row(3, 'All stock is above reorder level', 'সব স্টক রিঅর্ডার লেভেলের উপরে'); ?></tbody></table></div>
  <?php if (is_admin() && $low): ?><a class="btn ghost sm mt" href="purchases.php"><?= icon('plus') ?> <?= L('Create purchase order','ক্রয় অর্ডার তৈরি') ?></a><?php endif; ?></div>
</div>

<div class="card"><div class="row between"><h3><?= L('Recent Sales','সাম্প্রতিক বিক্রয়') ?></h3><a class="btn ghost sm" href="sales.php"><?= L('All sales','সব বিক্রয়') ?> <?= icon('arrow') ?></a></div>
<div class="tablewrap"><table class="sortable"><thead><tr><?= th('#') . th('Date','তারিখ') . th('Customer','কাস্টমার') . th('Total','মোট') . th('Due','বকেয়া') . th('Status','অবস্থা') ?></tr></thead><tbody>
<?php foreach ($recent as $s)
  echo "<tr class=\"click\" data-href=\"sale_view.php?id={$s['sale_id']}\"><td>#{$s['sale_id']}</td><td data-v=\"{$s['sale_date']}\">" . d($s['sale_date']) . '</td><td>' . avatar($s['customer_name']) . e($s['customer_name']) . '</td><td>' . tk($s['total_amount']) . '</td><td>' . tk($s['due']) . '</td><td>' . badge($s['payment_status']) . '</td></tr>';
if (!$recent) echo empty_row(6, 'No sales yet', 'এখনো কোনো বিক্রয় নেই'); ?>
</tbody></table></div></div>
<?php page_end();
