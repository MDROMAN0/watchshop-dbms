<?php require 'config.php'; need_login();
$q = trim($_GET['q'] ?? '');
$like = "%$q%";
$W = $C = $S = $SR = $SP = [];
if ($q !== '') {
    $W = rows('/* Search watches by model or brand (LIKE) */
      SELECT w.watch_id, w.image, w.model_name, b.brand_name, c.category_name, w.sale_price, w.stock_qty
      FROM watch w JOIN brand b ON b.brand_id = w.brand_id JOIN category c ON c.category_id = w.category_id
      WHERE w.model_name LIKE ? OR b.brand_name LIKE ? OR c.category_name LIKE ? ORDER BY b.brand_name LIMIT 20', [$like, $like, $like]);
    $C = rows('/* Search customers by name, phone or email */
      SELECT customer_id, customer_name, phone, email FROM customer
      WHERE customer_name LIKE ? OR phone LIKE ? OR email LIKE ? ORDER BY customer_name LIMIT 20', [$like, $like, $like]);
    $S = rows('/* Search invoices by number or customer name */
      SELECT * FROM v_sale_summary WHERE sale_id = ? OR customer_name LIKE ? ORDER BY sale_date DESC LIMIT 20', [ltrim($q, '#'), $like]);
    $SR = rows('/* Search sold watches by serial number */
      SELECT si.sale_id, si.serial_no, CONCAT(b.brand_name, " ", w.model_name) AS watch, w.image
      FROM sale_item si JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
      WHERE si.serial_no LIKE ? LIMIT 20', [$like]);
    $SP = rows('/* Search suppliers */ SELECT supplier_id, supplier_name, phone FROM supplier WHERE supplier_name LIKE ? OR phone LIKE ? LIMIT 20', [$like, $like]);
}
$total = count($W) + count($C) + count($S) + count($SR) + count($SP);
page_top(L('Search', 'খুঁজুন'));
?>
<form class="card bigsearch" method="get"><?= icon('search') ?><input name="q" value="<?= e($q) ?>" autofocus <?= ph('Search watches, customers, invoices, serial numbers…', 'ঘড়ি, কাস্টমার, ইনভয়েস, সিরিয়াল খুঁজুন…') ?>><button class="btn primary"><?= L('Search','খুঁজুন') ?></button></form>
<?php if ($q === ''): ?><div class="empty-state big"><?= icon('search') ?><?= L('Type something to search the whole database.','পুরো ডেটাবেসে খুঁজতে কিছু লিখুন।') ?></div>
<?php elseif (!$total): ?><div class="empty-state big"><?= icon('info') ?><?= L('Nothing found for','কিছু পাওয়া যায়নি:') ?> “<?= e($q) ?>”</div>
<?php else: ?>
<p class="muted small period"><?= $total ?> <?= L('results for','টি ফলাফল:') ?> “<b><?= e($q) ?></b>”</p>
<div class="grid2">
<?php if ($W): ?><div class="card span2"><h3><?= icon('watch') ?><?= L('Watches','ঘড়ি') ?> <small class="muted">(<?= count($W) ?>)</small></h3><div class="results">
  <?php foreach ($W as $w) echo '<a class="result" href="crud.php?t=watch&edit=' . $w['watch_id'] . '">' . thumb($w['image']) . '<div><small class="muted">' . e($w['brand_name']) . ' · ' . e($w['category_name']) . '</small><b>' . e($w['model_name']) . '</b><span>' . tk($w['sale_price']) . ' · ' . $w['stock_qty'] . ' in stock</span></div></a>'; ?></div></div><?php endif; ?>
<?php if ($S): ?><div class="card"><h3><?= icon('sale') ?><?= L('Invoices','ইনভয়েস') ?> <small class="muted">(<?= count($S) ?>)</small></h3><div class="tablewrap"><table><tbody>
  <?php foreach ($S as $s) echo "<tr class=\"click\" data-href=\"sale_view.php?id={$s['sale_id']}\"><td><b>#{$s['sale_id']}</b></td><td>" . e($s['customer_name']) . '</td><td>' . d($s['sale_date']) . '</td><td>' . tk($s['total_amount']) . '</td><td>' . badge($s['payment_status']) . '</td></tr>'; ?></tbody></table></div></div><?php endif; ?>
<?php if ($C): ?><div class="card"><h3><?= icon('users') ?><?= L('Customers','কাস্টমার') ?> <small class="muted">(<?= count($C) ?>)</small></h3><div class="tablewrap"><table><tbody>
  <?php foreach ($C as $c) echo "<tr class=\"click\" data-href=\"crud.php?t=customer&edit={$c['customer_id']}\"><td>" . person($c['customer_name']) . '</td><td>' . e($c['phone']) . '</td><td class="muted">' . e($c['email']) . '</td></tr>'; ?></tbody></table></div></div><?php endif; ?>
<?php if ($SR): ?><div class="card"><h3><?= icon('shield') ?><?= L('Serial numbers','সিরিয়াল নম্বর') ?> <small class="muted">(<?= count($SR) ?>)</small></h3><div class="tablewrap"><table><tbody>
  <?php foreach ($SR as $x) echo "<tr class=\"click\" data-href=\"sale_view.php?id={$x['sale_id']}\"><td><code>" . e($x['serial_no']) . '</code></td><td><div class="prod">' . thumb($x['image']) . e($x['watch']) . "</div></td><td>#{$x['sale_id']}</td></tr>"; ?></tbody></table></div></div><?php endif; ?>
<?php if ($SP): ?><div class="card"><h3><?= icon('truck') ?><?= L('Suppliers','সাপ্লায়ার') ?> <small class="muted">(<?= count($SP) ?>)</small></h3><div class="tablewrap"><table><tbody>
  <?php foreach ($SP as $x) echo '<tr><td>' . person($x['supplier_name']) . '</td><td>' . e($x['phone']) . '</td></tr>'; ?></tbody></table></div></div><?php endif; ?>
</div>
<?php endif; page_end();
