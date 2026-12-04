<?php require 'config.php'; need_login();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // ---------- Quick-add a customer from the sale screen ----------
    if (isset($_POST['new_customer'])) {
        $ACTION = 'Add new customer (from the sale screen)';
        try {
            q('/* Add a new customer */ INSERT INTO customer (customer_name, phone, email, address) VALUES (?,?,?,?)',
              [trim($_POST['customer_name']), trim($_POST['phone']), trim($_POST['email']) ?: null, trim($_POST['address']) ?: null]);
            $cid = $db->insert_id;
            flash('Customer added.'); go("sales.php?new=1&cust=$cid");
        } catch (Throwable $ex) { flash(dberr($ex), 'err'); go('sales.php?new=1'); }
    }

    // ---------- Save a new sale (invoice) — all inside ONE transaction ----------
    $ACTION = 'Save new sale';
    $items = []; $seen = [];
    foreach ($_POST['watch_id'] ?? [] as $i => $w) {
        if (!$w) continue;
        $serial = strtoupper(trim($_POST['serial'][$i] ?? '')); $qty = (int)($_POST['qty'][$i] ?? 0); $price = (float)($_POST['price'][$i] ?? 0);
        if ($serial === '' || $qty < 1 || $price < 0) { flash('Every item needs a serial number, a quantity of at least 1 and a price.', 'err'); go('sales.php?new=1'); }
        if (isset($seen[$serial])) { flash("Serial $serial is used twice in this sale.", 'err'); go('sales.php?new=1'); }
        $seen[$serial] = 1; $items[] = [$w, $serial, $qty, $price];
    }
    if (!$items) { flash('Add at least one watch.', 'err'); go('sales.php?new=1'); }
    $sub = array_sum(array_map(fn($x) => $x[2] * $x[3], $items));
    $disc = min(max((float)($_POST['discount'] ?: 0), 0), $sub);
    $total = $sub - $disc;
    $pay = min(max((float)($_POST['paid'] ?: 0), 0), $total);
    tx_begin('Start: a sale is saved completely or not at all');
    try {
        q('/* 1. Create the sale (invoice header) */ INSERT INTO sale (customer_id, salesperson_id, sale_date, discount, total_amount) VALUES (?,?,NOW(),?,?)',
          [$_POST['customer_id'], me()['user_id'], $disc, $total]);
        $sid = $db->insert_id;
        foreach ($items as [$w, $serial, $qty, $price])
            q('/* 2. Add one watch to the sale */ INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price) VALUES (?,?,?,?,?)',
              [$sid, $w, $serial, $qty, $price],
              'Triggers: trg_sale_item_check blocks the sale if stock is short; trg_sale_item_after reduces stock and creates the warranty.');
        if ($pay > 0) q('/* 3. Record the payment received now */ INSERT INTO payment (sale_id, amount, method) VALUES (?,?,?)', [$sid, $pay, $_POST['method']],
              'Trigger trg_payment_after sets the sale to Paid / Partial.');
        tx_commit();
        flash("Sale #$sid saved. Stock reduced and warranty created by triggers."); go("sale_view.php?id=$sid");
    } catch (Throwable $ex) {
        tx_rollback(); flash(dberr($ex), 'err'); go('sales.php?new=1');
    }
}

if (isset($_GET['new'])):
    // ---------- New sale form ----------
    $ws = rows('/* Watches that can be sold (in stock) + last serial used, for the next serial number */
      SELECT w.watch_id, b.brand_name, w.model_name, w.stock_qty, w.sale_price, MAX(si.serial_no) AS last_serial
      FROM watch w JOIN brand b ON b.brand_id = w.brand_id
      LEFT JOIN sale_item si ON si.watch_id = w.watch_id
      WHERE w.stock_qty > 0
      GROUP BY w.watch_id ORDER BY b.brand_name, w.model_name');
    $wopt = '<option value="">— ' . 'select watch' . ' —</option>';
    foreach ($ws as $w) {
        if ($w['last_serial'] && preg_match('/^(.*)-(\d+)$/', $w['last_serial'], $m)) { $pre = $m[1]; $nx = (int)$m[2] + 1; }
        else { $pre = strtoupper(substr(preg_replace('/[^a-z]/i', '', $w['brand_name']), 0, 3)) . '-' . strtoupper(substr(preg_replace('/[^a-z0-9]/i', '', $w['model_name']), 0, 4)); $nx = 1; }
        $wopt .= '<option value="' . $w['watch_id'] . '" data-price="' . (float)$w['sale_price'] . '" data-prefix="' . e($pre) . '" data-next="' . $nx . '">'
               . e($w['brand_name'] . ' ' . $w['model_name']) . ' · ' . $w['stock_qty'] . ' in stock</option>';
    }
    $custs = options('/* Customers for the drop-down */ SELECT customer_id, CONCAT(customer_name, " — ", phone) FROM customer ORDER BY customer_name', $_GET['cust'] ?? null);
    page_top(L('New Sale', 'নতুন বিক্রয়'), '<a href="sales.php">' . L('Sales', 'বিক্রয়') . '</a> / ' . L('New', 'নতুন'));
?>
<form class="sale-grid" method="post" data-calc>
  <div class="card">
    <h3><?= icon('sale') ?><?= L('Invoice details', 'ইনভয়েসের তথ্য') ?></h3>
    <div class="grid3">
      <label><span class="lt"><?= L('Customer','কাস্টমার') ?><i class="req">*</i></span>
        <div class="inline-add"><select name="customer_id" required><option value="">— select customer —</option><?= $custs ?></select>
        <button type="button" class="btn ghost" data-modal-open="#custModal" title="New customer"><?= icon('plus') ?></button></div></label>
      <label><?= L('Salesperson','বিক্রেতা') ?><input value="<?= e(me()['full_name']) ?>" disabled></label>
      <label><?= L('Date','তারিখ') ?><input value="<?= date('d M Y') ?>" disabled></label>
    </div>
    <h4 class="sub-h"><?= L('Items','আইটেম') ?></h4>
    <div class="tablewrap"><table class="items"><thead><tr><?= th('Watch','ঘড়ি') . th('Serial no','সিরিয়াল নং') . th('Qty','পরিমাণ') . th('Unit price','দাম') . th('Amount','মোট', 'right') ?><th></th></tr></thead>
    <tbody id="rows" data-serials><tr>
      <td><select name="watch_id[]" data-autoprice required><?= $wopt ?></select></td>
      <td><input name="serial[]" data-serial required <?= ph('auto', 'অটো') ?>></td>
      <td><input class="qty" name="qty[]" type="number" min="1" value="1" data-def="1" required></td>
      <td><input class="price" name="price[]" type="number" step="any" min="0" required></td>
      <td class="right line">৳ 0</td>
      <td><button type="button" class="btn sm ghost del-row" title="Remove"><?= icon('x') ?></button></td></tr></tbody></table></div>
    <button type="button" class="btn ghost" data-add-row="#rows"><?= icon('plus') ?> <?= L('Add another watch','আরেকটি ঘড়ি যোগ') ?></button>
    <p class="hint-line"><?= icon('info') ?> <?= L('Serial numbers are filled in automatically from the last one sold — you can change them.', 'সিরিয়াল নম্বর শেষ বিক্রিত সিরিয়াল থেকে অটো বসে — চাইলে বদলাতে পারবেন।') ?></p>
  </div>
  <aside class="card sumcard">
    <h3><?= L('Summary','সারাংশ') ?></h3>
    <div class="sumline"><span><?= L('Items','আইটেম') ?></span><b id="count">0</b></div>
    <div class="sumline"><span><?= L('Subtotal','সাবটোটাল') ?></span><b id="subtotal">৳ 0</b></div>
    <label><?= L('Discount (৳)','ডিসকাউন্ট (৳)') ?><input name="discount" type="number" step="any" min="0" value="0"></label>
    <div class="sumline big"><span><?= L('Total','মোট') ?></span><b id="total">৳ 0</b></div>
    <label><?= L('Paid now (৳)','এখন পরিশোধ (৳)') ?><div class="inline-add"><input name="paid" type="number" step="any" min="0" value="0"><button type="button" class="btn ghost" data-fill-paid><?= L('Full','পুরো') ?></button></div></label>
    <label><?= L('Payment method','পেমেন্ট মাধ্যম') ?><select name="method"><?= methods() ?></select></label>
    <div class="sumline due"><span><?= L('Due after this','বাকি থাকবে') ?></span><b id="due">৳ 0</b></div>
    <button class="btn primary full"><?= icon('check') ?> <?= L('Save sale','বিক্রয় সেভ') ?></button>
  </aside>
</form>

<dialog class="modal" id="custModal"><form method="post"><h3><?= icon('user') ?><?= L('New customer','নতুন কাস্টমার') ?></h3>
  <label><span class="lt"><?= L('Name','নাম') ?><i class="req">*</i></span><input name="customer_name" required></label>
  <label><span class="lt"><?= L('Phone','ফোন') ?><i class="req">*</i></span><input name="phone" required pattern="\+?[0-9]{6,15}"></label>
  <label><?= L('Email','ইমেইল') ?><input name="email" type="email"></label>
  <label><?= L('Address','ঠিকানা') ?><input name="address"></label>
  <div class="row end"><button type="button" class="btn ghost" data-modal-close><?= L('Cancel','বাতিল') ?></button><button class="btn primary" name="new_customer" value="1"><?= L('Add customer','কাস্টমার যোগ') ?></button></div>
</form></dialog>
<?php else:
    // ---------- Sales list ----------
    $f = in_array($_GET['status'] ?? '', ['Paid','Partial','Due']) ? $_GET['status'] : '';
    $where = $f ? ' WHERE payment_status = ?' : '';
    $sum = one('/* Totals for the list */ SELECT COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS total, COALESCE(SUM(paid),0) AS paid, COALESCE(SUM(due),0) AS due FROM v_sale_summary' . $where, $f ? [$f] : []);
    $list = rows('/* All sales (view v_sale_summary)' . ($f ? ", only $f" : '') . ' */ SELECT * FROM v_sale_summary' . $where . ' ORDER BY sale_date DESC', $f ? [$f] : []);
    page_top(L('Sales', 'বিক্রয়'));
?>
<div class="statrow">
  <div><small><?= L('Invoices','ইনভয়েস') ?></small><b><?= $sum['n'] ?></b></div>
  <div><small><?= L('Total sold','মোট বিক্রি') ?></small><b><?= tk($sum['total']) ?></b></div>
  <div><small><?= L('Received','পাওয়া গেছে') ?></small><b class="g"><?= tk($sum['paid']) ?></b></div>
  <div><small><?= L('Due','বকেয়া') ?></small><b class="r"><?= tk($sum['due']) ?></b></div>
</div>
<div class="card">
  <div class="row between"><div class="chips">
    <?php foreach (['' => ['All','সব'], 'Paid' => ['Paid','পরিশোধিত'], 'Partial' => ['Partial','আংশিক'], 'Due' => ['Due','বকেয়া']] as $k => $v)
        echo '<a class="chip' . ($f === $k ? ' on' : '') . '" href="?status=' . $k . '">' . L($v[0], $v[1]) . '</a>'; ?>
  </div><div class="row"><input class="search" type="search" data-search="#tbl" <?= ph('Search customer, invoice…', 'কাস্টমার, ইনভয়েস খুঁজুন…') ?>>
  <a class="btn primary" href="?new=1"><?= icon('plus') ?> <?= L('New Sale','নতুন বিক্রয়') ?></a></div></div>
  <div class="tablewrap" id="tbl"><table class="sortable"><thead><tr><?= th('Invoice','ইনভয়েস') . th('Date','তারিখ') . th('Customer','কাস্টমার') . th('Salesperson','বিক্রেতা') . th('Total','মোট') . th('Paid','পরিশোধ') . th('Due','বকেয়া') . th('Status','অবস্থা') ?></tr></thead><tbody>
  <?php foreach ($list as $s): ?><tr class="click" data-href="sale_view.php?id=<?= $s['sale_id'] ?>">
    <td><b>#<?= $s['sale_id'] ?></b></td><td data-v="<?= $s['sale_date'] ?>"><?= d($s['sale_date']) ?></td><td><?= avatar($s['customer_name']) . e($s['customer_name']) ?></td>
    <td><?= e($s['salesperson']) ?></td><td><?= tk($s['total_amount']) ?></td><td><?= tk($s['paid']) ?></td><td><?= $s['due'] > 0 ? '<b class="r">' . tk($s['due']) . '</b>' : tk(0) ?></td>
    <td><?= badge($s['payment_status']) ?></td></tr>
  <?php endforeach; if (!$list) echo empty_row(8, 'No sales found', 'কোনো বিক্রয় পাওয়া যায়নি'); ?></tbody></table>
  <div class="nofound empty-state" hidden><?= icon('search') ?><?= L('Nothing matches your search','কিছু পাওয়া যায়নি') ?></div></div>
</div>
<?php endif; page_end();
