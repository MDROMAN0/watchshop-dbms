<?php require 'config.php'; need_login();
$from = preg_match('/^\d{4}-\d\d-\d\d$/', $_GET['from'] ?? '') ? $_GET['from'] : date('Y-m-d', strtotime('-90 days'));
$to   = preg_match('/^\d{4}-\d\d-\d\d$/', $_GET['to'] ?? '')   ? $_GET['to']   : date('Y-m-d');
if ($from > $to) [$from, $to] = [$to, $from];
$R  = [$from, $to];
$IN = 'DATE(s.sale_date) BETWEEN ? AND ?';                                              // date-range filter
$NR = 'NOT EXISTS (SELECT 1 FROM sale_return r WHERE r.sale_item_id = si.sale_item_id)'; // skip returned items

$sum = one("/* Summary: number of sales, revenue, gross profit, units (returned items excluded) */
  SELECT COUNT(DISTINCT s.sale_id) AS n, COALESCE(SUM(si.unit_price * si.quantity),0) AS gross,
         COALESCE(SUM((si.unit_price - w.purchase_price) * si.quantity),0) AS gp, COALESCE(SUM(si.quantity),0) AS units
  FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id
  WHERE $IN AND $NR", $R);
$disc   = val("/* Total discount given */ SELECT COALESCE(SUM(discount),0) FROM sale s WHERE $IN", $R);
$refund = val('/* Total refunds paid */ SELECT COALESCE(SUM(refund_amount),0) FROM sale_return WHERE return_date BETWEEN ? AND ?', $R);
$maxDay = one("/* Max sales day: group by date, highest total first */
  SELECT DATE(s.sale_date) AS d, SUM(s.total_amount) AS t, COUNT(*) AS n FROM sale s WHERE $IN
  GROUP BY DATE(s.sale_date) ORDER BY t DESC LIMIT 1", $R);
$topQty = rows("/* Top 5 best-selling watches by quantity */
  SELECT CONCAT(b.brand_name, ' ', w.model_name) AS watch, w.image, SUM(si.quantity) AS qty, SUM(si.unit_price * si.quantity) AS rev
  FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  WHERE $IN AND $NR GROUP BY w.watch_id ORDER BY qty DESC, rev DESC LIMIT 5", $R);
$topRev = rows("/* Top 5 watches by revenue */
  SELECT CONCAT(b.brand_name, ' ', w.model_name) AS watch, w.image, SUM(si.quantity) AS qty, SUM(si.unit_price * si.quantity) AS rev
  FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  WHERE $IN AND $NR GROUP BY w.watch_id ORDER BY rev DESC LIMIT 5", $R);
$topCust = rows("/* Top 5 customers by money spent */
  SELECT c.customer_name, c.phone, COUNT(*) AS orders, SUM(s.total_amount) AS spent
  FROM sale s JOIN customer c ON c.customer_id = s.customer_id WHERE $IN
  GROUP BY c.customer_id ORDER BY spent DESC LIMIT 5", $R);
$byBrand = rows("/* Revenue by brand */
  SELECT b.brand_name AS label, SUM(si.unit_price * si.quantity) AS v
  FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  WHERE $IN AND $NR GROUP BY b.brand_id ORDER BY v DESC", $R);
$byCat = rows("/* Revenue by category */
  SELECT c.category_name AS label, SUM(si.unit_price * si.quantity) AS v
  FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN category c ON c.category_id = w.category_id
  WHERE $IN AND $NR GROUP BY c.category_id ORDER BY v DESC", $R);
$bySp = rows("/* Sales by salesperson */
  SELECT u.full_name AS label, SUM(s.total_amount) AS v FROM sale s JOIN `user` u ON u.user_id = s.salesperson_id
  WHERE $IN GROUP BY u.user_id ORDER BY v DESC", $R);
$byMonth = rows("/* Monthly sales */
  SELECT DATE_FORMAT(s.sale_date, '%b %Y') AS label, SUM(s.total_amount) AS v FROM sale s WHERE $IN
  GROUP BY DATE_FORMAT(s.sale_date, '%Y-%m'), label ORDER BY MIN(s.sale_date)", $R);
$byMethod = rows('/* Payments by method (Cash, bKash, Nagad, Card) */
  SELECT method AS label, SUM(amount) AS v FROM payment WHERE DATE(paid_at) BETWEEN ? AND ? GROUP BY method ORDER BY v DESC', $R);
$byWeekday = rows("/* Sales by day of the week */
  SELECT DAYNAME(s.sale_date) AS label, SUM(s.total_amount) AS v FROM sale s WHERE $IN
  GROUP BY label, DAYOFWEEK(s.sale_date) ORDER BY DAYOFWEEK(s.sale_date)", $R);
$dues = rows('/* Customers who still owe money (view v_sale_summary) */ SELECT * FROM v_sale_summary WHERE due > 0 ORDER BY due DESC');
$dead = rows('/* Slow-moving stock: in stock but no sale in the last 30 days (NOT IN sub-query) */
  SELECT CONCAT(b.brand_name, " ", w.model_name) AS watch, w.image, w.stock_qty, w.stock_qty * w.purchase_price AS val,
         (SELECT MAX(s.sale_date) FROM sale_item si JOIN sale s ON s.sale_id = si.sale_id WHERE si.watch_id = w.watch_id) AS last_sold
  FROM watch w JOIN brand b ON b.brand_id = w.brand_id
  WHERE w.stock_qty > 0 AND w.watch_id NOT IN
        (SELECT si.watch_id FROM sale_item si JOIN sale s ON s.sale_id = si.sale_id WHERE s.sale_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY))
  ORDER BY val DESC');
$repBrand = rows('/* Which brands come back for repair most */
  SELECT b.brand_name AS label, COUNT(*) AS v
  FROM repair r JOIN warranty wa ON wa.warranty_id = r.warranty_id JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
  JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  GROUP BY b.brand_id ORDER BY v DESC');

function hbars($data, $money = true) {
    if (!$data) return '<div class="empty-state">' . icon('info') . L('No data in this period', 'এই সময়ে কোনো ডেটা নেই') . '</div>';
    $m = max(array_column($data, 'v')) ?: 1; $o = '<div class="hbars">';
    foreach ($data as $x) $o .= '<div class="hb"><span>' . e($x['label']) . '</span><div><i style="width:' . round($x['v'] / $m * 100) . '%"></i></div><b>' . ($money ? tk($x['v']) : $x['v']) . '</b></div>';
    return $o . '</div>';
}
function top_table($l) {
    $o = '<div class="tablewrap"><table><thead><tr>' . th('#') . th('Watch','ঘড়ি') . th('Qty','পরিমাণ') . th('Revenue','আয়') . '</tr></thead><tbody>';
    foreach ($l as $i => $r) $o .= '<tr><td><span class="rk">' . ($i + 1) . '</span></td><td><div class="prod">' . thumb($r['image']) . e($r['watch']) . "</div></td><td>{$r['qty']}</td><td><b>" . tk($r['rev']) . '</b></td></tr>';
    if (!$l) $o .= empty_row(4, 'No sales in this period', 'এই সময়ে কোনো বিক্রয় নেই');
    return $o . '</tbody></table></div>';
}
page_top(L('Reports & Analytics', 'রিপোর্ট ও অ্যানালিটিক্স'));
$today = date('Y-m-d');
?>
<form class="card row filterbar" method="get">
  <label class="inline"><?= L('From','থেকে') ?> <input type="date" name="from" value="<?= e($from) ?>" max="<?= $today ?>"></label>
  <label class="inline"><?= L('To','পর্যন্ত') ?> <input type="date" name="to" value="<?= e($to) ?>" max="<?= $today ?>"></label>
  <button class="btn primary"><?= icon('filter') ?> <?= L('Apply','দেখুন') ?></button>
  <div class="chips"><?php foreach ([7 => ['7 days','৭ দিন'], 30 => ['30 days','৩০ দিন'], 90 => ['90 days','৯০ দিন'], 365 => ['1 year','১ বছর']] as $dd => $l) {
      $f = date('Y-m-d', strtotime("-$dd days"));
      echo '<a class="chip' . ($from === $f && $to === $today ? ' on' : '') . '" href="?from=' . $f . '&to=' . $today . '">' . L($l[0], $l[1]) . '</a>'; } ?></div>
  <button type="button" class="btn ghost" onclick="print()" title="Print"><?= icon('print') ?></button>
</form>
<p class="muted small period"><?= L('Showing','দেখানো হচ্ছে') ?> <b><?= d($from) ?></b> → <b><?= d($to) ?></b></p>

<div class="kpis five">
  <div class="kpi"><i><?= icon('sale') ?></i><div><small><?= L('Sales','বিক্রয়') ?></small><b><?= $sum['n'] ?></b><small class="muted"><?= $sum['units'] ?> <?= L('watches sold','ঘড়ি বিক্রি') ?></small></div></div>
  <div class="kpi"><i class="k-money"><?= icon('money') ?></i><div><small><?= L('Net revenue','নিট আয়') ?></small><b><?= tk($sum['gross'] - $disc) ?></b><small class="muted"><?= L('after discount, excl. returns','ডিসকাউন্ট বাদে, রিটার্ন ছাড়া') ?></small></div></div>
  <div class="kpi"><i class="k-up"><?= icon('up') ?></i><div><small><?= L('Profit','লাভ') ?></small><b><?= tk($sum['gp'] - $disc) ?></b><small class="muted"><?= L('sale − purchase − discount','বিক্রয় − ক্রয় − ডিসকাউন্ট') ?></small></div></div>
  <div class="kpi"><i class="k-alert"><?= icon('undo') ?></i><div><small><?= L('Refunds','রিফান্ড') ?></small><b><?= tk($refund) ?></b></div></div>
  <div class="kpi hl"><i><?= icon('trophy') ?></i><div><small><?= L('Max sales day','সর্বোচ্চ বিক্রয়ের দিন') ?></small>
    <b><?= $maxDay ? d($maxDay['d']) : '—' ?></b><small class="muted"><?= $maxDay ? tk($maxDay['t']) . ' · ' . $maxDay['n'] . ' sales' : '' ?></small></div></div>
</div>

<div class="grid2">
  <div class="card"><h3><?= icon('trophy') ?><?= L('Top 5 best-selling watches (by quantity)','সেরা ৫ ঘড়ি (পরিমাণে)') ?></h3><?= top_table($topQty) ?></div>
  <div class="card"><h3><?= icon('money') ?><?= L('Top 5 watches (by revenue)','সেরা ৫ ঘড়ি (আয়ে)') ?></h3><?= top_table($topRev) ?></div>
  <div class="card"><h3><?= icon('users') ?><?= L('Top 5 customers','সেরা ৫ কাস্টমার') ?></h3>
    <div class="tablewrap"><table><thead><tr><?= th('#') . th('Customer','কাস্টমার') . th('Orders','অর্ডার') . th('Spent','খরচ') ?></tr></thead><tbody>
    <?php foreach ($topCust as $i => $r) echo '<tr><td><span class="rk">' . ($i + 1) . '</span></td><td>' . person($r['customer_name'], $r['phone']) . "</td><td>{$r['orders']}</td><td><b>" . tk($r['spent']) . '</b></td></tr>';
    if (!$topCust) echo empty_row(4, 'No sales in this period', 'এই সময়ে কোনো বিক্রয় নেই'); ?></tbody></table></div></div>
  <div class="card"><h3><?= icon('cal') ?><?= L('Monthly sales','মাসিক বিক্রয়') ?></h3><?= hbars($byMonth) ?></div>
  <div class="card"><h3><?= icon('tag') ?><?= L('Sales by brand','ব্র্যান্ড অনুযায়ী') ?></h3><?= hbars($byBrand) ?></div>
  <div class="card"><h3><?= icon('grid') ?><?= L('Sales by category','ক্যাটাগরি অনুযায়ী') ?></h3><?= hbars($byCat) ?></div>
  <div class="card"><h3><?= icon('user') ?><?= L('Sales by salesperson','বিক্রেতা অনুযায়ী') ?></h3><?= hbars($bySp) ?></div>
  <div class="card"><h3><?= icon('card') ?><?= L('Payments by method','পেমেন্ট মাধ্যম') ?></h3><?= hbars($byMethod) ?></div>
  <div class="card"><h3><?= icon('cal') ?><?= L('Sales by day of week','সপ্তাহের দিন অনুযায়ী') ?></h3><?= hbars($byWeekday) ?></div>
  <div class="card"><h3><?= icon('tool') ?><?= L('Most repaired brands','সবচেয়ে বেশি মেরামত') ?></h3><?= hbars($repBrand, false) ?></div>
</div>
<div class="grid2">
  <div class="card"><h3><?= icon('alert') ?><?= L('Outstanding dues','বকেয়া') ?> <small class="muted">(<?= tk(array_sum(array_column($dues, 'due'))) ?>)</small></h3>
    <div class="tablewrap"><table class="sortable"><thead><tr><?= th('Invoice','ইনভয়েস') . th('Customer','কাস্টমার') . th('Total','মোট') . th('Due','বকেয়া') ?></tr></thead><tbody>
    <?php foreach ($dues as $x) echo "<tr class=\"click\" data-href=\"sale_view.php?id={$x['sale_id']}\"><td>#{$x['sale_id']}</td><td>" . e($x['customer_name']) . '</td><td>' . tk($x['total_amount']) . '</td><td><b class="r">' . tk($x['due']) . '</b></td></tr>';
    if (!$dues) echo empty_row(4, 'No dues — everyone has paid', 'কোনো বকেয়া নেই'); ?></tbody></table></div></div>
  <div class="card"><h3><?= icon('down') ?><?= L('Slow-moving stock (no sale in 30 days)','ধীর গতির স্টক (৩০ দিনে বিক্রি নেই)') ?></h3>
    <div class="tablewrap"><table class="sortable"><thead><tr><?= th('Watch','ঘড়ি') . th('Stock','স্টক') . th('Value','মূল্য') . th('Last sold','শেষ বিক্রি') ?></tr></thead><tbody>
    <?php foreach ($dead as $x) echo '<tr><td><div class="prod">' . thumb($x['image']) . e($x['watch']) . "</div></td><td>{$x['stock_qty']}</td><td>" . tk($x['val']) . '</td><td data-v="' . e($x['last_sold']) . '">' . ($x['last_sold'] ? d($x['last_sold']) : L('Never','কখনো না')) . '</td></tr>';
    if (!$dead) echo empty_row(4, 'Every watch sold in the last 30 days', 'গত ৩০ দিনে সব ঘড়ি বিক্রি হয়েছে'); ?></tbody></table></div></div>
</div>
<?php page_end();
