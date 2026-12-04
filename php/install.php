<?php
// One-click installer: creates the `watch_business_db` database from database.sql (handles DELIMITER for triggers)
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$msg = ''; $ok = false;
if (isset($_POST['go'])) {
    try {
        $db = new mysqli('localhost', 'root', '');
        $delim = ';'; $buf = ''; $n = 0;
        foreach (file(__DIR__ . '/Group08_Watch_Business_Data_Management_System.sql') as $line) {
            $t = trim($line);
            if ($t === '' || str_starts_with($t, '--')) continue;
            if (preg_match('/^DELIMITER\s+(\S+)/i', $t, $m)) { $delim = $m[1]; continue; }
            $buf .= $line;
            if (str_ends_with($t, $delim)) {
                $db->query(substr(rtrim($buf), 0, -strlen($delim))); $buf = ''; $n++;
            }
        }
        $ok = true; $msg = "Done! $n SQL statements executed. Database 'watch_business_db' is ready.";
    } catch (Throwable $e) { $msg = 'Error: ' . $e->getMessage() . ' — Is MySQL started in XAMPP?'; }
}
?><!doctype html><html><head><meta charset="utf-8"><title>Install · WatchShop</title><link rel="stylesheet" href="assets/style.css"></head>
<body><div class="install"><div class="card login"><div class="logo big"><b>Watch</b>Shop</div>
<p class="muted">Database installer</p>
<?php if ($msg): ?><div class="flash <?= $ok ? 'ok' : 'err' ?>"><?= htmlspecialchars($msg) ?></div><?php endif; ?>
<?php if ($ok): ?><a class="btn primary full" href="login.php">Go to Login &rarr;</a>
<?php else: ?><form method="post"><p class="small muted">This will (re)create the <b>watch_business_db</b> database with tables, triggers, views and sample data. Existing data in it will be erased.</p>
<button class="btn primary full" name="go" value="1">Install Database</button></form><?php endif; ?>
</div></div></body></html>
