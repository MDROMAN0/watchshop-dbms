-- =====================================================================
--  CSE311L Group 08 - WatchShop
--  LIVE CRUD DEMO IN phpMyAdmin
--
--  phpMyAdmin -> watch_business_db -> SQL tab.
--  Run ONE step at a time: paste the step, press Go, show the result.
--  Steps 6a-6e are meant to FAIL - they show the database rules.
--  When finished, run RESET_Demo_Data.bat to get the original data back.
-- =====================================================================
USE watch_business_db;

-- ---------------------------------------------------------------------
-- STEP 1 - READ: all products with brand and category names (JOIN)
-- ---------------------------------------------------------------------
SELECT w.watch_id, b.brand_name, c.category_name, w.model_name, w.sale_price, w.stock_qty
FROM watch w
JOIN brand b    ON b.brand_id = w.brand_id
JOIN category c ON c.category_id = w.category_id
ORDER BY w.watch_id;

-- ---------------------------------------------------------------------
-- STEP 2 - CREATE: add a new product
-- ---------------------------------------------------------------------
INSERT INTO watch (model_name, brand_id, category_id, purchase_price, sale_price, stock_qty, reorder_level, warranty_months)
VALUES ('Demo Watch X1', 1, 1, 3000, 4500, 5, 2, 12);

SELECT * FROM watch WHERE model_name = 'Demo Watch X1';

-- ---------------------------------------------------------------------
-- STEP 3 - UPDATE: change its price and stock
-- (the app uses WHERE watch_id = ?; the name is used here so you don't
--  have to look up the new id)
-- ---------------------------------------------------------------------
UPDATE watch SET sale_price = 4800, stock_qty = 6
WHERE model_name = 'Demo Watch X1';

SELECT model_name, sale_price, stock_qty FROM watch WHERE model_name = 'Demo Watch X1';

-- ---------------------------------------------------------------------
-- STEP 4 - SELL IT: one TRANSACTION, then the triggers run by themselves
--   trg_sale_item_check : stock is checked before the row goes in
--   trg_sale_item_after : stock - 1 and a warranty row is created
-- ---------------------------------------------------------------------
SET @watch = (SELECT watch_id FROM watch WHERE model_name = 'Demo Watch X1');
START TRANSACTION;
INSERT INTO sale (customer_id, salesperson_id, sale_date, discount, total_amount)
VALUES (1, 1, NOW(), 0, 4800);
SET @sale = LAST_INSERT_ID();
INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price)
VALUES (@sale, @watch, 'DEMO-X1-0001', 1, 4800);
COMMIT;

-- stock went 6 -> 5 and the warranty exists, although we never wrote to watch or warranty
SELECT w.model_name, w.stock_qty AS stock_now, wa.start_date, wa.end_date, wa.status AS warranty
FROM sale_item si
JOIN watch w     ON w.watch_id = si.watch_id
JOIN warranty wa ON wa.sale_item_id = si.sale_item_id
WHERE si.serial_no = 'DEMO-X1-0001';

-- ---------------------------------------------------------------------
-- STEP 5 - PAYMENT: trigger trg_payment_after sets Paid / Partial / Due
-- ---------------------------------------------------------------------
INSERT INTO payment (sale_id, amount, method)
SELECT sale_id, 2000, 'bKash' FROM sale_item WHERE serial_no = 'DEMO-X1-0001';

SELECT sale_id, customer_name, total_amount, paid, due, payment_status
FROM v_sale_summary
WHERE sale_id = (SELECT sale_id FROM sale_item WHERE serial_no = 'DEMO-X1-0001');

-- ---------------------------------------------------------------------
-- STEP 6 - THE DATABASE PROTECTS ITSELF (run each line alone; each one fails)
-- ---------------------------------------------------------------------
-- 6a  UNIQUE: the same serial number cannot be sold twice      -> #1062 Duplicate entry
INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price)
VALUES (1, 1, 'DEMO-X1-0001', 1, 4800);

-- 6b  TRIGGER: cannot sell more than the stock                -> #1644 Not enough stock for this watch
INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price)
VALUES (1, 1, 'DEMO-X1-0099', 99, 12900);

-- 6c  FOREIGN KEY: a watch that was sold cannot be deleted     -> #1451 a foreign key constraint fails
DELETE FROM watch WHERE model_name = 'Demo Watch X1';

-- 6d  CHECK: stock cannot be negative                          -> #4025 CONSTRAINT failed
UPDATE watch SET stock_qty = -1 WHERE model_name = 'Demo Watch X1';

-- 6e  UNIQUE: two customers cannot have the same phone         -> #1062 Duplicate entry
INSERT INTO customer (customer_name, phone) VALUES ('Copy Customer', '01911000001');

-- ---------------------------------------------------------------------
-- STEP 7 - RETURN: trigger trg_return_after puts it back in stock and voids the warranty
-- ---------------------------------------------------------------------
INSERT INTO sale_return (sale_item_id, return_date, reason, refund_amount)
SELECT sale_item_id, CURDATE(), 'Demo return', 2000 FROM sale_item WHERE serial_no = 'DEMO-X1-0001';

SELECT w.stock_qty AS stock_now, wa.status AS warranty, r.refund_amount
FROM sale_item si
JOIN watch w        ON w.watch_id = si.watch_id
JOIN warranty wa    ON wa.sale_item_id = si.sale_item_id
JOIN sale_return r  ON r.sale_item_id = si.sale_item_id
WHERE si.serial_no = 'DEMO-X1-0001';

-- ---------------------------------------------------------------------
-- STEP 8 - DELETE: a product that was never sold can be deleted
-- ---------------------------------------------------------------------
INSERT INTO watch (model_name, brand_id, category_id, purchase_price, sale_price, stock_qty, reorder_level, warranty_months)
VALUES ('Demo Watch Y2', 2, 2, 2000, 3000, 3, 1, 6);
SELECT watch_id, model_name FROM watch WHERE model_name = 'Demo Watch Y2';

DELETE FROM watch WHERE model_name = 'Demo Watch Y2';
SELECT COUNT(*) AS rows_left FROM watch WHERE model_name = 'Demo Watch Y2';   -- 0

-- ---------------------------------------------------------------------
-- STEP 9 - REPORT: top 5 watches by units sold (JOIN + GROUP BY + SUM)
-- ---------------------------------------------------------------------
SELECT CONCAT(b.brand_name, ' ', w.model_name) AS watch, SUM(si.quantity) AS qty,
       SUM(si.unit_price * si.quantity) AS revenue
FROM sale_item si
JOIN watch w ON w.watch_id = si.watch_id
JOIN brand b ON b.brand_id = w.brand_id
WHERE NOT EXISTS (SELECT 1 FROM sale_return r WHERE r.sale_item_id = si.sale_item_id)
GROUP BY w.watch_id
ORDER BY qty DESC
LIMIT 5;

-- Done. Run RESET_Demo_Data.bat to put the sample data back.
