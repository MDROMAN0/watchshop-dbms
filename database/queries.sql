-- =====================================================================
--  CSE311L Group 08 — Watch Business Data Management System
--  ALL SQL QUERIES USED BY THE APPLICATION, grouped by feature.
--  Database: watch_business_db (MySQL / MariaDB, XAMPP)
--
--  How to try them: phpMyAdmin -> watch_business_db -> SQL tab -> paste a
--  query -> Go.  In the app, "?" placeholders are filled by prepared
--  statements; here they are replaced with example values.
--  The app also shows the exact SQL of every page (the "SQL" button).
-- =====================================================================
USE watch_business_db;

-- ---------------------------------------------------------------------
-- 1. LOGIN
-- ---------------------------------------------------------------------
-- Find the user by email. PHP then checks the password with password_verify()
-- against the bcrypt hash stored in `password` (plain passwords are never stored).
SELECT * FROM `user` WHERE email = 'admin@watchshop.com';


-- ---------------------------------------------------------------------
-- 2. DASHBOARD
-- ---------------------------------------------------------------------
-- KPI cards: one query, many scalar sub-queries.
SELECT
  (SELECT COALESCE(SUM(total_amount),0) FROM sale WHERE DATE(sale_date) = CURDATE())                         AS today,
  (SELECT COALESCE(SUM(total_amount),0) FROM sale
     WHERE YEAR(sale_date) = YEAR(CURDATE()) AND MONTH(sale_date) = MONTH(CURDATE()))                         AS this_month,
  (SELECT COALESCE(SUM(stock_qty * purchase_price),0) FROM watch)                                            AS stock_value,
  (SELECT COALESCE(SUM(due),0) FROM v_sale_summary)                                                          AS outstanding_dues,
  (SELECT COUNT(*) FROM v_low_stock)                                                                         AS low_stock_items,
  (SELECT COUNT(*) FROM repair WHERE status <> 'Delivered')                                                  AS pending_repairs,
  (SELECT COUNT(*) FROM warranty WHERE status = 'Active' AND end_date >= CURDATE())                          AS active_warranties,
  (SELECT COUNT(*) FROM customer)                                                                            AS customers;

-- Sales per day for the last 14 days (chart).
SELECT DATE(sale_date) AS day, SUM(total_amount) AS total
FROM sale
WHERE sale_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
GROUP BY DATE(sale_date);

-- Best sellers. LEFT JOIN keeps watches that were never sold (sold = 0).
SELECT w.model_name, b.brand_name, w.sale_price, COALESCE(SUM(si.quantity),0) AS sold
FROM watch w
JOIN brand b ON b.brand_id = w.brand_id
LEFT JOIN sale_item si ON si.watch_id = w.watch_id
GROUP BY w.watch_id
ORDER BY sold DESC, w.sale_price DESC
LIMIT 5;

-- Low-stock alert (view) and recent sales (view).
SELECT * FROM v_low_stock ORDER BY stock_qty;
SELECT * FROM v_sale_summary ORDER BY sale_date DESC LIMIT 6;


-- ---------------------------------------------------------------------
-- 3. INVENTORY — WATCHES, BRANDS, CATEGORIES, SUPPLIERS, CUSTOMERS, USERS (CRUD)
-- ---------------------------------------------------------------------
-- READ: watches with brand and category names (JOIN).
SELECT w.watch_id, w.model_name, b.brand_name, c.category_name, w.purchase_price, w.sale_price,
       w.stock_qty, w.reorder_level, w.warranty_months
FROM watch w
JOIN brand b    ON b.brand_id = w.brand_id
JOIN category c ON c.category_id = w.category_id
ORDER BY b.brand_name, w.model_name;

-- CREATE / UPDATE / DELETE (example: watch)
INSERT INTO watch (model_name, brand_id, category_id, purchase_price, sale_price, stock_qty, reorder_level, warranty_months)
VALUES ('Duro MDV-106', 1, 5, 4500, 6200, 5, 2, 12);
SET @wid = LAST_INSERT_ID();
UPDATE watch SET sale_price = 6500 WHERE watch_id = @wid;
DELETE FROM watch WHERE watch_id = @wid;
-- Deleting a brand that still has watches FAILS because of the FOREIGN KEY:
-- DELETE FROM brand WHERE brand_id = 1;   -- error 1451 (row is referenced)

-- Customers with number of orders and money spent (correlated sub-queries).
SELECT c.*,
       (SELECT COUNT(*) FROM sale s WHERE s.customer_id = c.customer_id)                     AS orders,
       (SELECT COALESCE(SUM(s.total_amount),0) FROM sale s WHERE s.customer_id = c.customer_id) AS spent
FROM customer c ORDER BY c.customer_name;

-- Brands / categories with model count (LEFT JOIN + GROUP BY).
SELECT b.*, COUNT(w.watch_id) AS models, COALESCE(SUM(w.stock_qty),0) AS stock
FROM brand b LEFT JOIN watch w ON w.brand_id = b.brand_id
GROUP BY b.brand_id ORDER BY b.brand_name;

-- Suppliers with number of purchase orders.
SELECT s.*, (SELECT COUNT(*) FROM purchase_order po WHERE po.supplier_id = s.supplier_id) AS orders
FROM supplier s ORDER BY s.supplier_name;

-- Users (the password hash is never selected for the list).
SELECT user_id, full_name, email, phone, role,
       (SELECT COUNT(*) FROM sale s WHERE s.salesperson_id = u.user_id) AS sales
FROM `user` u ORDER BY role, full_name;


-- ---------------------------------------------------------------------
-- 4. NEW SALE (INVOICE) — one TRANSACTION, triggers do the rest
-- ---------------------------------------------------------------------
-- Watches that can be sold + the last serial used (to suggest the next serial).
SELECT w.watch_id, b.brand_name, w.model_name, w.stock_qty, w.sale_price, MAX(si.serial_no) AS last_serial
FROM watch w
JOIN brand b ON b.brand_id = w.brand_id
LEFT JOIN sale_item si ON si.watch_id = w.watch_id
WHERE w.stock_qty > 0
GROUP BY w.watch_id
ORDER BY b.brand_name, w.model_name;

START TRANSACTION;
  -- 1. invoice header
  INSERT INTO sale (customer_id, salesperson_id, sale_date, discount, total_amount)
  VALUES (1, 1, NOW(), 0, 12900);
  SET @sid = LAST_INSERT_ID();          -- remember the new sale_id
  -- 2. one row per watch sold
  --    trg_sale_item_check  (BEFORE INSERT) -> blocks the sale if stock is not enough
  --    trg_sale_item_after  (AFTER INSERT)  -> stock_qty - 1 and creates the warranty row
  INSERT INTO sale_item (sale_id, watch_id, serial_no, quantity, unit_price)
  VALUES (@sid, 1, 'CAS-GA21-9001', 1, 12900);
  -- 3. payment received now  -> trg_payment_after sets payment_status (Paid / Partial)
  INSERT INTO payment (sale_id, amount, method)
  VALUES (@sid, 5000, 'bKash');
ROLLBACK;     -- (in the app this is COMMIT; ROLLBACK here so the demo data stays the same)

-- A second sale of the same serial fails: serial_no is UNIQUE.


-- ---------------------------------------------------------------------
-- 5. SALES LIST, INVOICE, PAYMENT, RETURN / REFUND
-- ---------------------------------------------------------------------
-- Sales list with paid and due (view v_sale_summary). Filter by status.
SELECT * FROM v_sale_summary WHERE payment_status = 'Due' ORDER BY sale_date DESC;
SELECT COUNT(*) AS invoices, SUM(total_amount) AS total, SUM(paid) AS paid, SUM(due) AS due FROM v_sale_summary;

-- Invoice header.
SELECT v.*, s.discount, c.phone, c.address
FROM v_sale_summary v
JOIN sale s     ON s.sale_id = v.sale_id
JOIN customer c ON c.customer_id = s.customer_id
WHERE v.sale_id = 1;

-- Invoice items with warranty and return (LEFT JOIN: they may not exist).
SELECT si.*, b.brand_name, w.model_name, wa.end_date, r.return_date, r.refund_amount
FROM sale_item si
JOIN watch w ON w.watch_id = si.watch_id
JOIN brand b ON b.brand_id = w.brand_id
LEFT JOIN warranty wa   ON wa.sale_item_id = si.sale_item_id
LEFT JOIN sale_return r ON r.sale_item_id = si.sale_item_id
WHERE si.sale_id = 1;

-- Payment history; receive a payment (trigger updates the status).
SELECT * FROM payment WHERE sale_id = 3 ORDER BY paid_at;
-- INSERT INTO payment (sale_id, amount, method) VALUES (10, 20000, 'Cash');

-- Return an item: trg_return_after puts the watch back in stock and sets the warranty to 'Void'.
-- sale_item_id is UNIQUE in sale_return, so an item cannot be returned twice.
-- INSERT INTO sale_return (sale_item_id, return_date, reason, refund_amount) VALUES (5, CURDATE(), 'Strap problem', 11800);


-- ---------------------------------------------------------------------
-- 6. PURCHASE ORDERS (stock in)
-- ---------------------------------------------------------------------
SELECT po.*, s.supplier_name, u.full_name AS created_by_name,
       (SELECT SUM(pi.quantity) FROM purchase_item pi WHERE pi.po_id = po.po_id) AS units
FROM purchase_order po
JOIN supplier s ON s.supplier_id = po.supplier_id
JOIN `user` u   ON u.user_id = po.created_by
ORDER BY po.po_id DESC;

-- Items of one order.
SELECT b.brand_name, w.model_name, pi.quantity, pi.unit_cost
FROM purchase_item pi
JOIN watch w ON w.watch_id = pi.watch_id
JOIN brand b ON b.brand_id = w.brand_id
WHERE pi.po_id = 4;

-- Mark received: trg_po_received adds every item's quantity to watch.stock_qty.
-- Only a Pending order can change status.
-- UPDATE purchase_order SET status = 'Received' WHERE po_id = 4 AND status = 'Pending';


-- ---------------------------------------------------------------------
-- 7. WARRANTY & REPAIR
-- ---------------------------------------------------------------------
-- Warranty list; state is calculated: Void (returned) / Expired / Active.
SELECT wa.warranty_id, si.serial_no, CONCAT(b.brand_name, ' ', w.model_name) AS watch, c.customer_name, c.phone,
       wa.start_date, wa.end_date,
       IF(wa.status = 'Void', 'Void', IF(wa.end_date < CURDATE(), 'Expired', 'Active')) AS state
FROM warranty wa
JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
JOIN sale s       ON s.sale_id = si.sale_id
JOIN customer c   ON c.customer_id = s.customer_id
JOIN watch w      ON w.watch_id = si.watch_id
JOIN brand b      ON b.brand_id = w.brand_id
WHERE si.serial_no LIKE '%GA21%' OR c.customer_name LIKE '%GA21%' OR c.phone LIKE '%GA21%'
ORDER BY wa.end_date;

-- Warranties expiring in the next 90 days.
SELECT * FROM warranty
WHERE status = 'Active' AND end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 90 DAY);

-- Repairs, open ones first (FIELD gives a custom order).
SELECT r.*, si.serial_no FROM repair r
JOIN warranty wa  ON wa.warranty_id = r.warranty_id
JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
ORDER BY FIELD(r.status, 'Received', 'In Repair', 'Ready', 'Delivered'), r.received_date DESC;

-- Log a repair (free inside warranty) and update its status.
-- INSERT INTO repair (warranty_id, received_date, issue, repair_cost, status) VALUES (2, CURDATE(), 'Glass cracked', 0, 'Received');
-- UPDATE repair SET status = 'Delivered', delivered_date = CURDATE() WHERE repair_id = 2;


-- ---------------------------------------------------------------------
-- 8. REPORTS & ANALYTICS  (date range example: last 90 days)
-- ---------------------------------------------------------------------
SET @from = DATE_SUB(CURDATE(), INTERVAL 90 DAY), @to = CURDATE();

-- Summary: sales, revenue, gross profit (returned items excluded with NOT EXISTS).
SELECT COUNT(DISTINCT s.sale_id) AS sales, SUM(si.unit_price * si.quantity) AS revenue,
       SUM((si.unit_price - w.purchase_price) * si.quantity) AS gross_profit, SUM(si.quantity) AS units
FROM sale s
JOIN sale_item si ON si.sale_id = s.sale_id
JOIN watch w      ON w.watch_id = si.watch_id
WHERE DATE(s.sale_date) BETWEEN @from AND @to
  AND NOT EXISTS (SELECT 1 FROM sale_return r WHERE r.sale_item_id = si.sale_item_id);

-- Max sales day.
SELECT DATE(sale_date) AS day, SUM(total_amount) AS total, COUNT(*) AS sales
FROM sale WHERE DATE(sale_date) BETWEEN @from AND @to
GROUP BY DATE(sale_date) ORDER BY total DESC LIMIT 1;

-- Top 5 best-selling watches (by quantity).
SELECT CONCAT(b.brand_name, ' ', w.model_name) AS watch, SUM(si.quantity) AS qty, SUM(si.unit_price * si.quantity) AS revenue
FROM sale s
JOIN sale_item si ON si.sale_id = s.sale_id
JOIN watch w      ON w.watch_id = si.watch_id
JOIN brand b      ON b.brand_id = w.brand_id
WHERE DATE(s.sale_date) BETWEEN @from AND @to
  AND NOT EXISTS (SELECT 1 FROM sale_return r WHERE r.sale_item_id = si.sale_item_id)
GROUP BY w.watch_id ORDER BY qty DESC, revenue DESC LIMIT 5;

-- Top 5 customers.
SELECT c.customer_name, COUNT(*) AS orders, SUM(s.total_amount) AS spent
FROM sale s JOIN customer c ON c.customer_id = s.customer_id
WHERE DATE(s.sale_date) BETWEEN @from AND @to
GROUP BY c.customer_id ORDER BY spent DESC LIMIT 5;

-- Revenue by brand / category / salesperson / month / payment method / weekday.
SELECT b.brand_name, SUM(si.unit_price * si.quantity) AS revenue
FROM sale s JOIN sale_item si ON si.sale_id = s.sale_id JOIN watch w ON w.watch_id = si.watch_id JOIN brand b ON b.brand_id = w.brand_id
WHERE DATE(s.sale_date) BETWEEN @from AND @to GROUP BY b.brand_id ORDER BY revenue DESC;

SELECT u.full_name, SUM(s.total_amount) AS total FROM sale s JOIN `user` u ON u.user_id = s.salesperson_id
WHERE DATE(s.sale_date) BETWEEN @from AND @to GROUP BY u.user_id ORDER BY total DESC;

SELECT DATE_FORMAT(sale_date, '%b %Y') AS month, SUM(total_amount) AS total FROM sale
WHERE DATE(sale_date) BETWEEN @from AND @to GROUP BY DATE_FORMAT(sale_date, '%Y-%m'), month ORDER BY MIN(sale_date);

SELECT method, SUM(amount) AS total FROM payment WHERE DATE(paid_at) BETWEEN @from AND @to GROUP BY method ORDER BY total DESC;

SELECT DAYNAME(sale_date) AS weekday, SUM(total_amount) AS total FROM sale
WHERE DATE(sale_date) BETWEEN @from AND @to GROUP BY weekday, DAYOFWEEK(sale_date) ORDER BY DAYOFWEEK(sale_date);

-- Outstanding dues.
SELECT sale_id, customer_name, total_amount, paid, due FROM v_sale_summary WHERE due > 0 ORDER BY due DESC;

-- Slow-moving stock: in stock but not sold in the last 30 days (NOT IN sub-query).
SELECT CONCAT(b.brand_name, ' ', w.model_name) AS watch, w.stock_qty, w.stock_qty * w.purchase_price AS value
FROM watch w JOIN brand b ON b.brand_id = w.brand_id
WHERE w.stock_qty > 0 AND w.watch_id NOT IN
      (SELECT si.watch_id FROM sale_item si JOIN sale s ON s.sale_id = si.sale_id
       WHERE s.sale_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY))
ORDER BY value DESC;

-- Most repaired brands.
SELECT b.brand_name, COUNT(*) AS repairs
FROM repair r
JOIN warranty wa  ON wa.warranty_id = r.warranty_id
JOIN sale_item si ON si.sale_item_id = wa.sale_item_id
JOIN watch w      ON w.watch_id = si.watch_id
JOIN brand b      ON b.brand_id = w.brand_id
GROUP BY b.brand_id ORDER BY repairs DESC;


-- ---------------------------------------------------------------------
-- 9. GLOBAL SEARCH (LIKE)
-- ---------------------------------------------------------------------
SELECT w.model_name, b.brand_name FROM watch w JOIN brand b ON b.brand_id = w.brand_id
WHERE w.model_name LIKE '%casio%' OR b.brand_name LIKE '%casio%';
SELECT customer_name, phone FROM customer WHERE customer_name LIKE '%rakib%' OR phone LIKE '%rakib%';
SELECT sale_id, serial_no FROM sale_item WHERE serial_no LIKE '%GA21%';


-- ---------------------------------------------------------------------
-- 10. DATABASE STRUCTURE (Database & SQL page, from information_schema)
-- ---------------------------------------------------------------------
SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
FROM information_schema.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL;
SELECT TRIGGER_NAME, ACTION_TIMING, EVENT_MANIPULATION, EVENT_OBJECT_TABLE
FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE();
