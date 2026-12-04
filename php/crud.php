<?php require 'config.php'; need_login();
/* One page that does Create / Read / Update / Delete (CRUD) for the simple tables.
   Each table:  title, table name, primary key, form fields, list query, list columns.
   form field => [English label, Bangla label, input type, (options query | enum values), required?]  */
$T = [
 'watch' => ['Watches', 'ঘড়ি', 'watch', 'watch_id', [
    'model_name'      => ['Model name','মডেলের নাম','text', null, 1],
    'brand_id'        => ['Brand','ব্র্যান্ড','select','SELECT brand_id, brand_name FROM brand ORDER BY brand_name', 1],
    'category_id'     => ['Category','ক্যাটাগরি','select','SELECT category_id, category_name FROM category ORDER BY category_name', 1],
    'purchase_price'  => ['Purchase price (৳)','ক্রয় মূল্য (৳)','number', null, 1],
    'sale_price'      => ['Sale price (৳)','বিক্রয় মূল্য (৳)','number', null, 1],
    'stock_qty'       => ['Stock','স্টক','number', null, 1],
    'reorder_level'   => ['Reorder level','রিঅর্ডার লেভেল','number', null, 1],
    'warranty_months' => ['Warranty (months)','ওয়ারেন্টি (মাস)','number', null, 1],
    'image'           => ['Product photo','পণ্যের ছবি','file']],
    '/* List all watches with brand & category names (JOIN) */
     SELECT w.watch_id, w.image, w.model_name, b.brand_name, c.category_name, w.purchase_price, w.sale_price,
            w.stock_qty, w.reorder_level, w.warranty_months
     FROM watch w JOIN brand b ON b.brand_id = w.brand_id JOIN category c ON c.category_id = w.category_id
     ORDER BY b.brand_name, w.model_name'],
 'customer' => ['Customers', 'কাস্টমার', 'customer', 'customer_id', [
    'customer_name' => ['Name','নাম','text', null, 1], 'phone' => ['Phone','ফোন','text', null, 1],
    'email' => ['Email','ইমেইল','email'], 'address' => ['Address','ঠিকানা','text']],
    '/* List customers with number of orders and total spent (sub-queries) */
     SELECT c.*, (SELECT COUNT(*) FROM sale s WHERE s.customer_id = c.customer_id) AS orders,
            (SELECT COALESCE(SUM(s.total_amount),0) FROM sale s WHERE s.customer_id = c.customer_id) AS spent
     FROM customer c ORDER BY c.customer_name', 'open'],
 'supplier' => ['Suppliers', 'সাপ্লায়ার', 'supplier', 'supplier_id', [
    'supplier_name' => ['Name','নাম','text', null, 1], 'phone' => ['Phone','ফোন','text'],
    'email' => ['Email','ইমেইল','email'], 'address' => ['Address','ঠিকানা','text']],
    '/* List suppliers with number of purchase orders */
     SELECT s.*, (SELECT COUNT(*) FROM purchase_order po WHERE po.supplier_id = s.supplier_id) AS orders
     FROM supplier s ORDER BY s.supplier_name'],
 'brand' => ['Brands', 'ব্র্যান্ড', 'brand', 'brand_id', [
    'brand_name' => ['Brand name','ব্র্যান্ডের নাম','text', null, 1], 'country' => ['Country','দেশ','text']],
    '/* List brands with how many watch models each has */
     SELECT b.*, COUNT(w.watch_id) AS models, COALESCE(SUM(w.stock_qty),0) AS stock
     FROM brand b LEFT JOIN watch w ON w.brand_id = b.brand_id GROUP BY b.brand_id ORDER BY b.brand_name'],
 'category' => ['Categories', 'ক্যাটাগরি', 'category', 'category_id', [
    'category_name' => ['Category name','ক্যাটাগরির নাম','text', null, 1]],
    '/* List categories with how many watch models each has */
     SELECT c.*, COUNT(w.watch_id) AS models, COALESCE(SUM(w.stock_qty),0) AS stock
     FROM category c LEFT JOIN watch w ON w.category_id = c.category_id GROUP BY c.category_id ORDER BY c.category_name'],
 'user' => ['Users', 'ইউজার', '`user`', 'user_id', [
    'full_name' => ['Full name','পূর্ণ নাম','text', null, 1], 'email' => ['Email','ইমেইল','email', null, 1],
    'phone' => ['Phone','ফোন','text'], 'role' => ['Role','রোল','enum',['Admin','Salesperson'], 1],
    'password' => ['Password','পাসওয়ার্ড','password']],
    '/* List users (password hash is NOT selected) */
     SELECT user_id, full_name, email, phone, role,
            (SELECT COUNT(*) FROM sale s WHERE s.salesperson_id = u.user_id) AS sales
     FROM `user` u ORDER BY role, full_name'],
];
$t = $_GET['t'] ?? 'watch';
if (!isset($T[$t])) go('index.php');
[$en, $bn, $table, $pk, $F, $listSql] = $T[$t];
$open = $T[$t][6] ?? null;                   // customers: salespeople may add them at the counter
$canEdit = is_admin() || $open;
if ($t === 'user') need_admin();
$sing = ['watch'=>'watch','customer'=>'customer','supplier'=>'supplier','brand'=>'brand','category'=>'category','user'=>'user'][$t];

// ---------- Save (INSERT / UPDATE) or DELETE ----------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!$canEdit) { flash('Only Admin can change this.', 'err'); go("crud.php?t=$t"); }
    try {
        if (isset($_POST['delete'])) {
            $ACTION = "Delete $sing #" . (int)$_POST['delete'];
            if (!is_admin()) throw new Exception('Only Admin can delete.');
            if ($t === 'user' && (int)$_POST['delete'] === (int)me()['user_id']) throw new Exception('You cannot delete your own account.');
            q("/* Delete one $sing by primary key */ DELETE FROM $table WHERE $pk = ?", [$_POST['delete']]);
            flash(ucfirst($sing) . ' deleted.');
        } else {
            $cols = []; $vals = [];
            foreach ($F as $f => $dd) {
                $v = trim($_POST[$f] ?? '');
                if ($dd[2] === 'password') { if ($v === '') continue; if (strlen($v) < 6) throw new Exception('Password must be at least 6 characters.'); $v = password_hash($v, PASSWORD_DEFAULT); }
                if ($dd[2] === 'file') {                      // photo upload (jpg/png/webp, max 4 MB)
                    $up = $_FILES[$f] ?? null;
                    if (!$up || $up['error'] !== UPLOAD_ERR_OK) continue;
                    $ext = strtolower(pathinfo($up['name'], PATHINFO_EXTENSION));
                    if (!in_array($ext, ['jpg','jpeg','png','webp']) || $up['size'] > 4 * 1024 * 1024 || !getimagesize($up['tmp_name']))
                        throw new Exception('Photo must be a JPG/PNG/WEBP image under 4 MB.');
                    if (!is_dir(__DIR__ . '/uploads')) mkdir(__DIR__ . '/uploads', 0777, true);
                    $v = 'uploads/' . uniqid('w_') . '.' . $ext;
                    move_uploaded_file($up['tmp_name'], __DIR__ . '/' . $v);
                }
                if ($dd[2] === 'number' && $v !== '' && (float)$v < 0) throw new Exception($dd[0] . ' cannot be negative.');
                $cols[] = $f; $vals[] = $v === '' ? null : $v;
            }
            if (!empty($_POST['id'])) {
                $ACTION = "Update $sing #" . (int)$_POST['id'];
                q("/* Update one $sing */ UPDATE $table SET " . implode(', ', array_map(fn($c) => "$c = ?", $cols)) . " WHERE $pk = ?", [...$vals, $_POST['id']]);
                if ($t === 'user' && (int)$_POST['id'] === (int)me()['user_id'])     // keep my own session in sync
                    $_SESSION['user'] = one('SELECT user_id, full_name, email, phone, role FROM `user` WHERE user_id = ?', [$_POST['id']]);
                flash(ucfirst($sing) . ' updated.');
            } else {
                $ACTION = "Add new $sing";
                q("/* Add a new $sing */ INSERT INTO $table (" . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')', $vals);
                flash(ucfirst($sing) . ' added.');
            }
        }
    } catch (Throwable $ex) { flash(dberr($ex), 'err'); if (!empty($_POST['id'])) go("crud.php?t=$t&edit=" . (int)$_POST['id']); }
    go("crud.php?t=$t");
}

$edit = isset($_GET['edit']) ? one("/* Load the $sing to edit */ SELECT * FROM $table WHERE $pk = ?", [$_GET['edit']]) : null;
$list = rows($listSql);
page_top(L($en, $bn), '<a href="index.php">WatchShop</a> / ' . L($en, $bn));
?>
<div class="grid2">
<?php if ($canEdit): ?>
<form class="card form" method="post" enctype="multipart/form-data">
  <h3><?= $edit ? icon('edit') . L('Edit ' . $sing, 'এডিট করুন') . " <small class=\"muted\">#{$edit[$pk]}</small>" : icon('plus') . L('Add new ' . $sing, 'নতুন যোগ করুন') ?></h3>
  <input type="hidden" name="id" value="<?= e($edit[$pk] ?? '') ?>">
  <?php foreach ($F as $f => $dd): $v = $edit[$f] ?? ''; $req = !empty($dd[4]) ? 'required' : ''; ?>
    <label class="<?= $dd[2] === 'file' ? 'wide' : '' ?>"><span class="lt"><?= L($dd[0], $dd[1]) ?><?= $req ? '<i class="req">*</i>' : '' ?></span>
    <?php if ($dd[2] === 'select'): ?><select name="<?= $f ?>" required><option value=""><?= '— select —' ?></option><?= options($dd[3], $v) ?></select>
    <?php elseif ($dd[2] === 'enum'): ?><select name="<?= $f ?>"><?php foreach ($dd[3] as $o) echo '<option' . ($o == $v ? ' selected' : '') . ">$o</option>"; ?></select>
    <?php elseif ($dd[2] === 'file'): ?><div class="upload"><img id="imgPrev" src="<?= e($v ?: 'assets/watches/placeholder.svg') ?>" alt=""><input type="file" name="<?= $f ?>" accept="image/jpeg,image/png,image/webp" data-preview="#imgPrev"></div>
    <?php elseif ($dd[2] === 'password'): ?><input type="password" name="<?= $f ?>" minlength="6" <?= $edit ? ph('Leave blank to keep the current one', 'আগেরটা রাখতে খালি রাখুন') : 'required' ?>>
    <?php else: ?><input type="<?= $dd[2] ?>" name="<?= $f ?>" value="<?= e($v) ?>" <?= $dd[2] === 'number' ? 'step="any" min="0"' : '' ?> <?= $req ?>>
    <?php endif; ?></label>
  <?php endforeach; ?>
  <div class="row"><button class="btn primary"><?= icon('save') ?> <?= $edit ? L('Save changes','পরিবর্তন সেভ') : L('Save','সেভ') ?></button>
  <?php if ($edit): ?><a class="btn ghost" href="crud.php?t=<?= $t ?>"><?= L('Cancel','বাতিল') ?></a><?php endif; ?></div>
</form>
<?php endif; ?>
<div class="card <?= $canEdit ? '' : 'span2' ?>">
  <div class="row between"><h3><?= L("All $en", "সব $bn") ?> <small class="muted">(<span data-count-for="#tbl"><?= count($list) ?></span>)</small></h3>
  <input class="search" type="search" data-search="#tbl" <?= ph('Search…', 'খুঁজুন…') ?>></div>
<?php if ($t === 'watch'):
  $cats = array_unique(array_column($list, 'category_name')); sort($cats); ?>
  <div class="chips" data-filter-for="#tbl"><a class="chip on" data-filter="" href="#"><?= L('All','সব') ?></a>
  <?php foreach ($cats as $c) echo '<a class="chip" href="#" data-filter="' . e(strtolower($c)) . '">' . e($c) . '</a>'; ?>
  <a class="chip warnchip" href="#" data-filter="low"><?= L('Low stock','কম স্টক') ?></a></div>
  <div class="gallery" id="tbl"><div class="gwrap">
  <?php foreach ($list as $r): $lowS = $r['stock_qty'] <= $r['reorder_level']; $mg = $r['sale_price'] > 0 ? round(($r['sale_price'] - $r['purchase_price']) / $r['sale_price'] * 100) : 0; ?>
    <article class="pcard <?= $edit && $edit['watch_id'] == $r['watch_id'] ? 'editing' : '' ?>" data-tags="<?= e(strtolower($r['category_name'])) ?><?= $lowS ? ' low' : '' ?>">
      <div class="pimg"><img src="<?= e($r['image'] ?: 'assets/watches/placeholder.svg') ?>" alt="<?= e($r['model_name']) ?>" loading="lazy">
        <span class="badge <?= $lowS ? 'r' : 'g' ?> pstock"><?= $r['stock_qty'] ?> <?= L('in stock','স্টকে') ?></span>
        <span class="pcat"><?= e($r['category_name']) ?></span></div>
      <div class="pbody"><small><?= e($r['brand_name']) ?></small><h4><?= e($r['model_name']) ?></h4>
        <div class="pprice"><b><?= tk($r['sale_price']) ?></b><span class="muted small"><?= L('cost','ক্রয়') ?> <?= tk($r['purchase_price']) ?> · <?= $mg ?>% <?= L('margin','মার্জিন') ?></span></div>
        <div class="pmeta"><span><?= icon('shield') ?> <?= $r['warranty_months'] ?> <?= L('months','মাস') ?></span>
        <?php if ($canEdit): ?><span class="actions"><a class="btn sm" href="?t=watch&edit=<?= $r['watch_id'] ?>" title="Edit"><?= icon('edit') ?></a>
        <?php if (is_admin()): ?><form method="post"><button class="btn sm danger" name="delete" value="<?= $r['watch_id'] ?>" title="Delete" data-confirm="Delete <?= e($r['brand_name'] . ' ' . $r['model_name']) ?>? This cannot be undone."><?= icon('trash') ?></button></form><?php endif; ?></span><?php endif; ?></div>
      </div></article>
  <?php endforeach; ?></div><div class="nofound empty-state" hidden><?= icon('search') ?><?= L('No watch matches your search','কোনো ঘড়ি পাওয়া যায়নি') ?></div></div>
<?php else:
  // columns shown in the list:  [English, Bangla, function(row) => cell html, sort value]
  $C = [
   'customer' => [['Customer','কাস্টমার', fn($r) => person($r['customer_name'], $r['email'] ?? '')],
                  ['Phone','ফোন', fn($r) => e($r['phone'])], ['Address','ঠিকানা', fn($r) => e($r['address'])],
                  ['Orders','অর্ডার', fn($r) => $r['orders']], ['Spent','খরচ', fn($r) => tk($r['spent']), 'spent']],
   'supplier' => [['Supplier','সাপ্লায়ার', fn($r) => person($r['supplier_name'], $r['email'] ?? '')],
                  ['Phone','ফোন', fn($r) => e($r['phone'])], ['Address','ঠিকানা', fn($r) => e($r['address'])], ['Orders','অর্ডার', fn($r) => $r['orders']]],
   'brand'    => [['Brand','ব্র্যান্ড', fn($r) => '<b>' . e($r['brand_name']) . '</b>'], ['Country','দেশ', fn($r) => e($r['country'])],
                  ['Models','মডেল', fn($r) => $r['models']], ['In stock','স্টকে', fn($r) => $r['stock']]],
   'category' => [['Category','ক্যাটাগরি', fn($r) => '<b>' . e($r['category_name']) . '</b>'], ['Models','মডেল', fn($r) => $r['models']], ['In stock','স্টকে', fn($r) => $r['stock']]],
   'user'     => [['User','ইউজার', fn($r) => person($r['full_name'], $r['email'])],
                  ['Phone','ফোন', fn($r) => e($r['phone'])], ['Role','রোল', fn($r) => badge($r['role'])], ['Sales made','বিক্রয়', fn($r) => $r['sales']]],
  ][$t]; ?>
  <div class="tablewrap" id="tbl"><table class="sortable"><thead><tr><?= th('ID') ?><?php foreach ($C as $c) echo th($c[0], $c[1]); ?><?= $canEdit ? '<th class="nosort"></th>' : '' ?></tr></thead><tbody>
  <?php foreach ($list as $r): ?><tr class="<?= $edit && $edit[$pk] == $r[$pk] ? 'editing' : '' ?>"><td class="muted">#<?= $r[$pk] ?></td>
    <?php foreach ($C as $c) echo '<td' . (isset($c[3]) ? ' data-v="' . e($r[$c[3]]) . '"' : '') . '>' . $c[2]($r) . '</td>'; ?>
    <?php if ($canEdit): ?><td class="actions"><a class="btn sm" href="?t=<?= $t ?>&edit=<?= $r[$pk] ?>" title="Edit"><?= icon('edit') ?></a>
      <?php if (is_admin()): ?><form method="post"><button class="btn sm danger" name="delete" value="<?= $r[$pk] ?>" title="Delete" data-confirm="Delete this <?= $sing ?>? This cannot be undone."><?= icon('trash') ?></button></form><?php endif; ?></td><?php endif; ?>
  </tr><?php endforeach;
  if (!$list) echo empty_row(count($C) + 2, "No $en yet", "এখনো কিছু নেই"); ?>
  </tbody></table><div class="nofound empty-state" hidden><?= icon('search') ?><?= L('Nothing matches your search','কিছু পাওয়া যায়নি') ?></div></div>
<?php endif; ?>
</div></div>
<?php page_end();
