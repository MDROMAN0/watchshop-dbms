<?php require 'config.php'; need_login();
$id = (int)($_GET['id'] ?? 0);
$s = one('/* Invoice header: sale + customer (view v_sale_summary gives paid & due) */
  SELECT v.*, s.discount, c.phone, c.email, c.address
  FROM v_sale_summary v JOIN sale s ON s.sale_id = v.sale_id JOIN customer c ON c.customer_id = s.customer_id
  WHERE v.sale_id = ?', [$id]);
if (!$s) { flash('Invoice not found.', 'err'); go('sales.php'); }

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        if (isset($_POST['pay'])) {
            $ACTION = "Receive payment for invoice #$id";
            $amt = min((float)$_POST['amount'], (float)$s['due']);
            if ($amt <= 0) throw new Exception('Nothing is due on this invoice.');
            q('/* Record a payment */ INSERT INTO payment (sale_id, amount, method) VALUES (?,?,?)', [$id, $amt, $_POST['method']],
              'Trigger trg_payment_after recalculates the sale status (Paid / Partial).');
            flash('Payment of ' . tkp($amt) . ' received.');
        }
        if (isset($_POST['return'])) {
            $ACTION = "Return an item from invoice #$id";
            $it = one('/* The sold item being returned */ SELECT unit_price * quantity AS amount FROM sale_item WHERE sale_item_id = ? AND sale_id = ?', [$_POST['sale_item_id'], $id]);
            if (!$it) throw new Exception('Item not found.');
            $refund = (float)$_POST['refund'];
            if ($refund < 0 || $refund > $it['amount']) throw new Exception('Refund must be between 0 and ' . tkp($it['amount']) . '.');
            q('/* Save the return */ INSERT INTO sale_return (sale_item_id, return_date, reason, refund_amount) VALUES (?,CURDATE(),?,?)',
              [$_POST['sale_item_id'], trim($_POST['reason']), $refund],
              'Trigger trg_return_after puts the watch back in stock and marks its warranty Void.');
            flash('Return saved. Stock updated and warranty voided.');
        }
    } catch (Throwable $ex) { flash(dberr($ex), 'err'); }
    go("sale_view.php?id=$id");
}

$items = rows('/* Items on this invoice with warranty and return info (LEFT JOIN = may not exist) */
  SELECT si.*, b.brand_name, w.model_name, w.image, wa.end_date, wa.status AS w_status,
         r.return_id, r.return_date, r.refund_amount, r.reason
  FROM sale_item si
  JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
  LEFT JOIN warranty wa ON wa.sale_item_id = si.sale_item_id
  LEFT JOIN sale_return r ON r.sale_item_id = si.sale_item_id
  WHERE si.sale_id = ?', [$id]);
$pays = rows('/* Payment history of this invoice */ SELECT * FROM payment WHERE sale_id = ? ORDER BY paid_at', [$id]);
$sub = array_sum(array_map(fn($i) => $i['unit_price'] * $i['quantity'], $items));
page_top(L("Invoice #$id", "ইনভয়েস #$id"), '<a href="sales.php">' . L('Sales', 'বিক্রয়') . '</a> / #' . $id);
?>
<div class="row between noprint"><a class="btn ghost" href="sales.php"><?= icon('back') ?> <?= L('All sales','সব বিক্রয়') ?></a>
  <div class="row"><button class="btn ghost" onclick="print()"><?= icon('print') ?> <?= L('Print invoice','ইনভয়েস প্রিন্ট') ?></button>
  <a class="btn primary" href="sales.php?new=1"><?= icon('plus') ?> <?= L('New Sale','নতুন বিক্রয়') ?></a></div></div>
<div class="card invoice">
  <div class="row between"><div><h2><span class="mark"><?= icon('watch') ?></span> WatchShop</h2><p class="muted"><?= L('Sales Invoice','বিক্রয় ইনভয়েস') ?> #<?= $id ?> · <?= date('d M Y, h:i A', strtotime($s['sale_date'])) ?></p></div>
  <div class="right"><small class="muted"><?= L('Billed to','গ্রাহক') ?></small><br><b><?= e($s['customer_name']) ?></b><br><?= e($s['phone']) ?><br><span class="muted"><?= e($s['address']) ?></span></div></div>
  <div class="tablewrap"><table><thead><tr><?= th('Watch','ঘড়ি') . th('Serial','সিরিয়াল') . th('Qty','পরিমাণ') . th('Price','দাম') . th('Amount','মোট') . th('Warranty till','ওয়ারেন্টি পর্যন্ত') ?><th class="noprint"></th></tr></thead><tbody>
  <?php foreach ($items as $it): ?><tr class="<?= $it['return_id'] ? 'returned' : '' ?>">
    <td><div class="prod"><?= thumb($it['image']) ?><div><small class="muted"><?= e($it['brand_name']) ?></small><br><b><?= e($it['model_name']) ?></b></div></div></td>
    <td><code><?= e($it['serial_no']) ?></code></td><td><?= $it['quantity'] ?></td>
    <td><?= tk($it['unit_price']) ?></td><td><?= tk($it['unit_price'] * $it['quantity']) ?></td>
    <td><?= $it['return_id'] ? badge('Void') : d($it['end_date']) ?></td>
    <td class="noprint"><?php if ($it['return_id']): ?><span class="badge r" title="<?= e($it['reason']) ?>"><?= L('Returned','রিটার্ন') ?> <?= d($it['return_date']) ?> · <?= tk($it['refund_amount']) ?></span>
    <?php else: ?><button class="btn sm" data-modal-open="#ret<?= $it['sale_item_id'] ?>"><?= icon('undo') ?> <?= L('Return','রিটার্ন') ?></button>
      <dialog class="modal" id="ret<?= $it['sale_item_id'] ?>"><form method="post"><h3><?= icon('undo') ?><?= L('Return this watch','ঘড়িটি রিটার্ন') ?></h3>
        <p class="muted"><?= e($it['brand_name'] . ' ' . $it['model_name']) ?> · <code><?= e($it['serial_no']) ?></code></p>
        <input type="hidden" name="sale_item_id" value="<?= $it['sale_item_id'] ?>">
        <label><span class="lt"><?= L('Reason','কারণ') ?><i class="req">*</i></span><input name="reason" required <?= ph('e.g. strap size problem', 'যেমন: বেল্টের মাপ সমস্যা') ?>></label>
        <label><?= L('Refund amount (৳)','রিফান্ড (৳)') ?><input name="refund" type="number" step="any" min="0" max="<?= $it['unit_price'] * $it['quantity'] ?>" value="<?= $it['unit_price'] * $it['quantity'] ?>"></label>
        <p class="hint-line"><?= icon('info') ?> <?= L('Stock goes back up and the warranty becomes Void (database trigger).','স্টক বাড়বে আর ওয়ারেন্টি Void হবে (ডেটাবেস ট্রিগার)।') ?></p>
        <div class="row end"><button type="button" class="btn ghost" data-modal-close><?= L('Cancel','বাতিল') ?></button><button class="btn dangerfill" name="return" value="1"><?= L('Confirm return','রিটার্ন নিশ্চিত') ?></button></div>
      </form></dialog><?php endif; ?></td></tr>
  <?php endforeach; ?></tbody></table></div>
  <div class="inv-totals">
    <div><span><?= L('Subtotal','সাবটোটাল') ?></span><b><?= tk($sub) ?></b></div>
    <div><span><?= L('Discount','ডিসকাউন্ট') ?></span><b>− <?= tk($s['discount']) ?></b></div>
    <div class="big"><span><?= L('Total','মোট') ?></span><b><?= tk($s['total_amount']) ?></b></div>
    <div><span><?= L('Paid','পরিশোধ') ?></span><b><?= tk($s['paid']) ?></b></div>
    <div class="due"><span><?= L('Due','বকেয়া') ?> <?= badge($s['payment_status']) ?></span><b><?= tk($s['due']) ?></b></div>
  </div>
  <p class="muted small"><?= L('Salesperson','বিক্রেতা') ?>: <?= e($s['salesperson']) ?> · <?= L('Thank you for shopping with us.','আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ।') ?></p>
</div>
<div class="grid2 noprint">
  <div class="card"><h3><?= icon('money') ?><?= L('Payment history','পেমেন্ট হিস্ট্রি') ?></h3>
    <div class="tablewrap"><table><thead><tr><?= th('Date','তারিখ') . th('Method','মাধ্যম') . th('Amount','পরিমাণ') ?></tr></thead><tbody>
    <?php foreach ($pays as $p) echo '<tr><td>' . date('d M Y, h:i A', strtotime($p['paid_at'])) . '</td><td>' . e($p['method']) . '</td><td><b>' . tk($p['amount']) . '</b></td></tr>';
    if (!$pays) echo empty_row(3, 'No payment yet', 'এখনো কোনো পেমেন্ট নেই'); ?></tbody></table></div></div>
  <?php if ($s['due'] > 0): ?>
  <form class="card form" method="post"><h3><?= icon('plus') ?><?= L('Receive payment','পেমেন্ট নিন') ?></h3>
    <label><?= L('Amount (৳)','পরিমাণ (৳)') ?><input name="amount" type="number" step="any" min="1" max="<?= $s['due'] ?>" value="<?= $s['due'] ?>" required></label>
    <label><?= L('Method','মাধ্যম') ?><select name="method"><?= methods() ?></select></label>
    <button class="btn primary" name="pay" value="1"><?= icon('check') ?> <?= L('Receive payment','পেমেন্ট নিন') ?></button></form>
  <?php else: ?><div class="card paidcard"><?= icon('check') ?><div><b><?= L('Fully paid','সম্পূর্ণ পরিশোধিত') ?></b><span class="muted"><?= L('Nothing is due on this invoice.','এই ইনভয়েসে কোনো বকেয়া নেই।') ?></span></div></div><?php endif; ?>
</div>
<?php page_end();
