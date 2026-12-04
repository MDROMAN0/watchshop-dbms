<?php require 'config.php'; need_login();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    need_admin();
    try {
        if (isset($_POST['create'])) {
            $ACTION = 'Create purchase order';
            $items = [];
            foreach ($_POST['watch_id'] ?? [] as $i => $w)
                if ($w && (int)$_POST['qty'][$i] > 0) $items[] = [$w, (int)$_POST['qty'][$i], max(0, (float)$_POST['price'][$i])];
            if (!$items) throw new Exception('Add at least one watch.');
            $inTx = true; tx_begin('Start: the order and its items are saved together');
            q('/* 1. Create the purchase order (status Pending) */ INSERT INTO purchase_order (supplier_id, created_by, order_date, status, total_cost) VALUES (?,?,CURDATE(),"Pending",?)',
              [$_POST['supplier_id'], me()['user_id'], array_sum(array_map(fn($x) => $x[1] * $x[2], $items))]);
            $po = $db->insert_id;
            foreach ($items as [$w, $qty, $cost])
                q('/* 2. Add one watch to the order */ INSERT INTO purchase_item (po_id, watch_id, quantity, unit_cost) VALUES (?,?,?,?)', [$po, $w, $qty, $cost]);
            tx_commit(); flash("Purchase order #$po created (Pending).");
        }
        if (isset($_POST['status'])) {
            $st = $_POST['status'] === 'Received' ? 'Received' : 'Cancelled';
            $ACTION = "Mark purchase order #" . (int)$_POST['po_id'] . " as $st";
            q('/* Change order status (only a Pending order can change) */ UPDATE purchase_order SET status = ? WHERE po_id = ? AND status = "Pending"', [$st, $_POST['po_id']],
              $st === 'Received' ? 'Trigger trg_po_received adds every item of this order to watch stock.' : '');
            flash($st === 'Received' ? 'Order received. Stock increased by the trigger.' : 'Order cancelled.');
        }
    } catch (Throwable $ex) { if (!empty($inTx)) tx_rollback(); flash(dberr($ex), 'err'); }
    go('purchases.php');
}

$pos = rows('/* All purchase orders with supplier, creator and total units (sub-query) */
  SELECT po.*, s.supplier_name, u.full_name,
         (SELECT SUM(pi.quantity) FROM purchase_item pi WHERE pi.po_id = po.po_id) AS units
  FROM purchase_order po JOIN supplier s ON s.supplier_id = po.supplier_id JOIN `user` u ON u.user_id = po.created_by
  ORDER BY po.po_id DESC');
$open = (int)($_GET['view'] ?? 0);
$lines = $open ? rows('/* Items of the selected purchase order */
  SELECT b.brand_name, w.model_name, w.image, pi.quantity, pi.unit_cost
  FROM purchase_item pi JOIN watch w ON w.watch_id = pi.watch_id JOIN brand b ON b.brand_id = w.brand_id
  WHERE pi.po_id = ?', [$open]) : [];
page_top(L('Purchase Orders', 'ক্রয় অর্ডার'));
?>
<div class="grid2">
<?php if (is_admin()):
    $wopt = '<option value="">— select watch —</option>';
    foreach (rows('/* Watches for the order form (with cost price & stock) */ SELECT w.watch_id, CONCAT(b.brand_name, " ", w.model_name) AS n, w.purchase_price, w.stock_qty FROM watch w JOIN brand b ON b.brand_id = w.brand_id ORDER BY n') as $w)
        $wopt .= '<option value="' . $w['watch_id'] . '" data-price="' . (float)$w['purchase_price'] . '">' . e($w['n']) . ' · ' . $w['stock_qty'] . ' in stock</option>'; ?>
<form class="card form po-form" method="post" data-calc>
  <h3><?= icon('box') ?><?= L('New purchase order','নতুন ক্রয় অর্ডার') ?></h3>
  <label><span class="lt"><?= L('Supplier','সাপ্লায়ার') ?><i class="req">*</i></span><select name="supplier_id" required><option value="">— select supplier —</option><?= options('SELECT supplier_id, supplier_name FROM supplier ORDER BY supplier_name') ?></select></label>
  <div class="tablewrap"><table class="items"><thead><tr><?= th('Watch','ঘড়ি') . th('Qty','পরিমাণ') . th('Unit cost','একক দাম') ?><th></th></tr></thead><tbody id="porows"><tr>
    <td><select name="watch_id[]" data-autoprice required><?= $wopt ?></select></td>
    <td><input class="qty" name="qty[]" type="number" min="1" value="1" data-def="1" required></td>
    <td><input class="price" name="price[]" type="number" step="any" min="0" required></td>
    <td><button type="button" class="btn sm ghost del-row" title="Remove"><?= icon('x') ?></button></td></tr></tbody></table></div>
  <button type="button" class="btn ghost" data-add-row="#porows"><?= icon('plus') ?> <?= L('Add item','আইটেম যোগ') ?></button>
  <div class="row between mt"><div class="total"><?= L('Total','মোট') ?> <b id="total">৳ 0</b></div>
  <button class="btn primary" name="create" value="1"><?= icon('check') ?> <?= L('Create order','অর্ডার তৈরি') ?></button></div>
  <p class="hint-line"><?= icon('info') ?> <?= L('Stock increases only when you mark the order as Received.','অর্ডার Received করলেই স্টক বাড়বে।') ?></p>
</form>
<?php endif; ?>
<div class="card <?= is_admin() ? '' : 'span2' ?>"><div class="row between"><h3><?= L('All purchase orders','সব ক্রয় অর্ডার') ?> <small class="muted">(<?= count($pos) ?>)</small></h3></div>
<div class="tablewrap"><table class="sortable"><thead><tr><?= th('Order','অর্ডার') . th('Date','তারিখ') . th('Supplier','সাপ্লায়ার') . th('Units','ইউনিট') . th('Total cost','মোট খরচ') . th('Status','অবস্থা') ?><th class="nosort"></th></tr></thead><tbody>
<?php foreach ($pos as $p): ?><tr class="<?= $open == $p['po_id'] ? 'editing' : '' ?>">
  <td><b>#<?= $p['po_id'] ?></b></td><td data-v="<?= $p['order_date'] ?>"><?= d($p['order_date']) ?></td><td><?= e($p['supplier_name']) ?></td>
  <td><?= (int)$p['units'] ?></td><td><?= tk($p['total_cost']) ?></td><td><?= badge($p['status']) ?></td>
  <td class="actions"><a class="btn sm" href="?view=<?= $open == $p['po_id'] ? 0 : $p['po_id'] ?>" title="Items"><?= icon('eye') ?></a>
  <?php if (is_admin() && $p['status'] === 'Pending'): ?><form method="post"><input type="hidden" name="po_id" value="<?= $p['po_id'] ?>">
    <button class="btn sm okfill" name="status" value="Received" title="Mark received" data-confirm="Mark order #<?= $p['po_id'] ?> as Received? Its items will be added to stock."><?= icon('check') ?></button>
    <button class="btn sm danger" name="status" value="Cancelled" title="Cancel order" data-confirm="Cancel order #<?= $p['po_id'] ?>?"><?= icon('x') ?></button></form><?php endif; ?></td></tr>
  <?php if ($open == $p['po_id']): ?><tr class="sub"><td colspan="7"><div class="po-lines">
    <?php foreach ($lines as $i) echo '<div class="prod">' . thumb($i['image']) . '<div><b>' . e($i['brand_name'] . ' ' . $i['model_name']) . '</b><br><small class="muted">' . $i['quantity'] . ' × ' . tk($i['unit_cost']) . ' = ' . tk($i['quantity'] * $i['unit_cost']) . '</small></div></div>'; ?>
    </div><small class="muted"><?= L('Created by','তৈরি করেছেন') ?> <?= e($p['full_name']) ?></small></td></tr><?php endif; ?>
<?php endforeach; if (!$pos) echo empty_row(7, 'No purchase orders yet', 'এখনো কোনো ক্রয় অর্ডার নেই'); ?></tbody></table></div></div></div>
<?php page_end();
