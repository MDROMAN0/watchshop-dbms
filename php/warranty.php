<?php require 'config.php'; need_login();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        if (isset($_POST['new_repair'])) {
            $ACTION = 'Log a repair request';
            $w = one('/* Check the warranty before logging a repair */ SELECT status, end_date FROM warranty WHERE warranty_id = ?', [$_POST['warranty_id']]);
            if (!$w) throw new Exception('Warranty not found.');
            if ($w['status'] === 'Void') throw new Exception('This warranty is void (the watch was returned).');
            $free = $w['end_date'] >= date('Y-m-d');                 // free inside warranty, otherwise charge
            q('/* Log a repair (free if the warranty is still valid) */ INSERT INTO repair (warranty_id, received_date, issue, repair_cost, status) VALUES (?,CURDATE(),?,?,"Received")',
              [$_POST['warranty_id'], trim($_POST['issue']), $free ? 0 : max(0, (float)($_POST['cost'] ?? 0))]);
            flash($free ? 'Repair logged (free — under warranty).' : 'Repair logged (warranty expired — charged).');
        }
        if (isset($_POST['update'])) {
            $ACTION = 'Update repair #' . (int)$_POST['repair_id'];
            $st = in_array($_POST['status'], ['Received','In Repair','Ready','Delivered']) ? $_POST['status'] : 'Received';
            q('/* Update repair status; set the delivery date when Delivered */ UPDATE repair SET status = ?, repair_cost = ?, delivered_date = IF(? = "Delivered", COALESCE(delivered_date, CURDATE()), NULL) WHERE repair_id = ?',
              [$st, max(0, (float)$_POST['cost']), $st, $_POST['repair_id']]);
            flash('Repair #' . (int)$_POST['repair_id'] . " updated to $st.");
        }
    } catch (Throwable $ex) { flash(dberr($ex), 'err'); }
    go('warranty.php' . (!empty($_POST['back']) ? '?' . $_POST['back'] : ''));
}

$find = trim($_GET['find'] ?? '');
$exp = isset($_GET['expiring']);
$where = []; $p = [];
if ($find) { $where[] = '(si.serial_no LIKE ? OR c.customer_name LIKE ? OR c.phone LIKE ?)'; array_push($p, "%$find%", "%$find%", "%$find%"); }
if ($exp) $where[] = 'wa.status = "Active" AND wa.end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 90 DAY)';
$war = rows('/* Warranties with customer & watch; state is calculated (Void / Expired / Active) */
  SELECT wa.*, si.serial_no, w.image, CONCAT(b.brand_name, " ", w.model_name) AS watch, c.customer_name, c.phone,
         IF(wa.status = "Void", "Void", IF(wa.end_date < CURDATE(), "Expired", "Active")) AS state
  FROM warranty wa
  JOIN sale_item si ON si.sale_item_id = wa.sale_item_id JOIN sale s ON s.sale_id = si.sale_id
  JOIN customer c ON c.customer_id = s.customer_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id'
  . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY wa.end_date', $p);
$reps = rows('/* Repair requests, open ones first */
  SELECT r.*, si.serial_no, w.image, CONCAT(b.brand_name, " ", w.model_name) AS watch, c.customer_name
  FROM repair r
  JOIN warranty wa ON wa.warranty_id = r.warranty_id JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
  JOIN sale s ON s.sale_id = si.sale_id JOIN customer c ON c.customer_id = s.customer_id
  JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  ORDER BY FIELD(r.status, "Received", "In Repair", "Ready", "Delivered"), r.received_date DESC');
$cnt = array_count_values(array_column($war, 'state'));
$back = http_build_query(array_filter(['find' => $find, 'expiring' => $exp ? 1 : null]));
page_top(L('Warranty & Repair', 'ওয়ারেন্টি ও মেরামত'));
?>
<div class="statrow">
  <div><small><?= L('Active warranties','সক্রিয় ওয়ারেন্টি') ?></small><b class="g"><?= $cnt['Active'] ?? 0 ?></b></div>
  <div><small><?= L('Expired','মেয়াদোত্তীর্ণ') ?></small><b><?= $cnt['Expired'] ?? 0 ?></b></div>
  <div><small><?= L('Void (returned)','বাতিল (রিটার্ন)') ?></small><b class="r"><?= $cnt['Void'] ?? 0 ?></b></div>
  <div><small><?= L('Open repairs','চলমান মেরামত') ?></small><b class="y"><?= count(array_filter($reps, fn($r) => $r['status'] !== 'Delivered')) ?></b></div>
</div>
<div class="card">
  <div class="row between"><h3><?= icon('tool') ?><?= L('Repair requests','মেরামতের অনুরোধ') ?> <small class="muted">(<?= count($reps) ?>)</small></h3></div>
  <div class="tablewrap"><table class="sortable"><thead><tr><?= th('#') . th('Received','গ্রহণ') . th('Customer','কাস্টমার') . th('Watch / serial','ঘড়ি / সিরিয়াল') . th('Issue','সমস্যা') ?><th class="nosort"><?= L('Status · cost','অবস্থা · খরচ') ?></th><?= th('Delivered','ডেলিভারি') ?></tr></thead><tbody>
  <?php foreach ($reps as $r): ?><tr>
    <td>#<?= $r['repair_id'] ?></td><td data-v="<?= $r['received_date'] ?>"><?= d($r['received_date']) ?></td><td><?= e($r['customer_name']) ?></td>
    <td><div class="prod"><?= thumb($r['image']) ?><div><?= e($r['watch']) ?><br><code class="small"><?= e($r['serial_no']) ?></code></div></div></td><td><?= e($r['issue']) ?></td>
    <td><form method="post" class="mini"><input type="hidden" name="repair_id" value="<?= $r['repair_id'] ?>"><input type="hidden" name="back" value="<?= e($back) ?>">
      <select name="status"><?php foreach (['Received','In Repair','Ready','Delivered'] as $o) echo '<option' . ($o == $r['status'] ? ' selected' : '') . ">$o</option>"; ?></select>
      <input name="cost" type="number" step="any" min="0" value="<?= (float)$r['repair_cost'] ?>" class="w-cost" title="Cost (৳)">
      <button class="btn sm" name="update" value="1" title="Save"><?= icon('save') ?></button></form></td>
    <td><?= $r['delivered_date'] ? d($r['delivered_date']) : badge($r['status']) ?></td></tr>
  <?php endforeach; if (!$reps) echo empty_row(7, 'No repair requests', 'কোনো মেরামতের অনুরোধ নেই'); ?></tbody></table></div>
</div>
<div class="card">
  <form class="row between" method="get"><h3><?= icon('shield') ?><?= L('Warranties','ওয়ারেন্টি') ?> <small class="muted">(<?= count($war) ?>)</small></h3>
    <div class="row"><input class="search" type="search" name="find" value="<?= e($find) ?>" <?= ph('Serial, customer or phone', 'সিরিয়াল, কাস্টমার বা ফোন') ?>>
    <label class="chk"><input type="checkbox" name="expiring" <?= $exp ? 'checked' : '' ?> data-autosubmit> <?= L('Expiring in 90 days','৯০ দিনে মেয়াদ শেষ') ?></label>
    <button class="btn ghost" title="Search"><?= icon('search') ?> <?= L('Search','খুঁজুন') ?></button>
    <?php if ($find || $exp): ?><a class="btn ghost" href="warranty.php"><?= L('Clear','মুছুন') ?></a><?php endif; ?></div></form>
  <div class="tablewrap"><table class="sortable"><thead><tr><?= th('#') . th('Customer','কাস্টমার') . th('Watch / serial','ঘড়ি / সিরিয়াল') . th('Start','শুরু') . th('End','শেষ') . th('Status','অবস্থা') ?><th class="nosort"></th></tr></thead><tbody>
  <?php foreach ($war as $w): ?><tr>
    <td>#<?= $w['warranty_id'] ?></td><td><?= person($w['customer_name'], $w['phone']) ?></td>
    <td><div class="prod"><?= thumb($w['image']) ?><div><?= e($w['watch']) ?><br><code class="small"><?= e($w['serial_no']) ?></code></div></div></td>
    <td data-v="<?= $w['start_date'] ?>"><?= d($w['start_date']) ?></td><td data-v="<?= $w['end_date'] ?>"><?= d($w['end_date']) ?></td><td><?= badge($w['state']) ?></td>
    <td><?php if ($w['state'] !== 'Void'): ?><button class="btn sm" data-modal-open="#rep<?= $w['warranty_id'] ?>"><?= icon('plus') ?> <?= L('Repair','মেরামত') ?></button>
      <dialog class="modal" id="rep<?= $w['warranty_id'] ?>"><form method="post"><h3><?= icon('tool') ?><?= L('New repair request','নতুন মেরামত') ?></h3>
        <p class="muted"><?= e($w['watch']) ?> · <code><?= e($w['serial_no']) ?></code> · <?= e($w['customer_name']) ?></p>
        <input type="hidden" name="warranty_id" value="<?= $w['warranty_id'] ?>"><input type="hidden" name="back" value="<?= e($back) ?>">
        <label><span class="lt"><?= L('Problem','সমস্যা') ?><i class="req">*</i></span><input name="issue" required <?= ph('e.g. battery drains fast', 'যেমন: ব্যাটারি দ্রুত শেষ হয়') ?>></label>
        <?php if ($w['state'] === 'Expired'): ?><label><?= L('Repair cost (৳) — warranty expired','মেরামত খরচ (৳) — ওয়ারেন্টি শেষ') ?><input name="cost" type="number" step="any" min="0" value="0"></label>
        <?php else: ?><p class="hint-line ok"><?= icon('shield') ?> <?= L('Under warranty — this repair is free.','ওয়ারেন্টি আছে — মেরামত ফ্রি।') ?></p><?php endif; ?>
        <div class="row end"><button type="button" class="btn ghost" data-modal-close><?= L('Cancel','বাতিল') ?></button><button class="btn primary" name="new_repair" value="1"><?= L('Log repair','মেরামত যোগ') ?></button></div>
      </form></dialog><?php endif; ?></td></tr>
  <?php endforeach; if (!$war) echo empty_row(7, 'No warranty found', 'কোনো ওয়ারেন্টি পাওয়া যায়নি'); ?></tbody></table></div>
</div>
<?php page_end();
