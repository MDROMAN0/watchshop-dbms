<?php require 'config.php';
$err = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $u = one('/* Login: find the user by email (password is checked with password_verify) */ SELECT * FROM `user` WHERE email = ?', [trim($_POST['email'])]);
    if ($u && password_verify($_POST['password'], $u['password'])) {
        unset($u['password']); $_SESSION['user'] = $u; go('index.php');
    }
    $err = 'Wrong email or password';
}
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Login · WatchShop</title><link rel="stylesheet" href="assets/style.css">
<script>try{document.documentElement.dataset.theme=localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){}</script></head>
<body class="login-bg">
<section class="login-art">
  <div class="logo"><span class="mark"><?= icon('watch') ?></span><div><b>Watch</b>Shop<small>Business Manager</small></div></div>
  <div class="clock big"><i class="h"></i><i class="m"></i><i class="s"></i></div>
  <div>
    <h2><?= L('Every second of your','আপনার ঘড়ির ব্যবসার') ?> <em><?= L('watch business,','প্রতিটি মুহূর্ত,') ?></em> <?= L('in one place.','এক জায়গায়।') ?></h2>
    <p><?= L('Inventory, sales, warranty, repairs and analytics, powered by a MySQL database (watch_business_db).','ইনভেন্টরি, বিক্রয়, ওয়ারেন্টি, মেরামত ও অ্যানালিটিক্স — MySQL ডেটাবেসে।') ?></p>
  </div>
  <div class="feats"><span><?= icon('box') ?> Inventory</span><span><?= icon('sale') ?> Sales</span><span><?= icon('tool') ?> Warranty</span><span><?= icon('chart') ?> Analytics</span></div>
</section>
<section class="login-side">
  <div class="tools fixed"><button class="btn ghost" id="langBtn">বাংলা</button><button class="btn ghost icon-btn" id="themeBtn" aria-label="Theme"><?= icon('moon') ?></button></div>
  <form class="login" method="post">
    <h1><?= L('Welcome back','স্বাগতম') ?></h1>
    <p class="sub"><?= L('Sign in to manage your store.','আপনার স্টোর ম্যানেজ করতে লগইন করুন।') ?></p>
    <?php if ($err): ?><div class="flash err"><?= e($err) ?></div><?php endif; ?>
    <label><?= L('Email','ইমেইল') ?><input name="email" type="email" required value="admin@watchshop.com"></label>
    <label><?= L('Password','পাসওয়ার্ড') ?><input name="password" type="password" required placeholder="••••••••"></label>
    <button class="btn primary full"><?= L('Sign in','লগইন') ?> <?= icon('arrow') ?></button>
    <div class="hint"><b>Demo accounts</b><br>Admin — admin@watchshop.com / admin123<br>Salesperson — sales@watchshop.com / sales123</div>
  </form>
</section>
<script src="assets/ui.js"></script><script>UI.init()</script></body></html>
