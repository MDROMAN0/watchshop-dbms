WATCH BUSINESS DATA MANAGEMENT SYSTEM  —  CSE311L Group 08
Stack: PHP + MySQL (MariaDB) on XAMPP

HOW TO RUN
1. Copy the "watchshop" folder to  C:\xampp\htdocs\
2. Open XAMPP Control Panel -> Start "Apache" and "MySQL"
3. Open http://localhost/watchshop/install.php -> click "Install Database"
   (OR phpMyAdmin -> Import -> Group08_Watch_Business_Data_Management_System.sql). It creates database "watch_business_db"
   with tables, triggers, views and sample data.
4. Open http://localhost/watchshop

LOGIN
  Admin       : admin@watchshop.com / admin123
  Salesperson : sales@watchshop.com / sales123

FEATURES (same as proposal)
 1. Product & Inventory  - watches/brands/categories, live stock, low-stock alert
 2. Supplier & Purchase  - purchase orders; "Received" adds stock (trigger)
 3. Customer & Sales     - multi-item invoice, discount, Paid/Partial/Due,
                           payments (Cash/bKash/Nagad/Card), returns & refunds
 4. Warranty & Repair    - warranty auto-created on sale (trigger), repair status tracking
 5. Login & Roles        - Admin (everything) / Salesperson (sales, customers, repairs)
 7. Search & SQL       - global search (LIKE); "Database & SQL" page shows tables, keys,
                           triggers and a read-only SQL console; the "SQL" button on every
                           page shows the exact MySQL queries that page ran
 6. Reports & Analytics  - max sales day, top 5 watches, top 5 customers, profit,
                           sales by brand/category/salesperson/month/weekday,
                           payment methods, dues, slow-moving stock, most repaired brands

DATABASE OBJECTS
 Tables  : user, brand, category, watch, supplier, purchase_order, purchase_item,
           customer, sale, sale_item, payment, sale_return, warranty, repair
 Triggers: trg_sale_item_check (blocks overselling), trg_sale_item_after (stock -, warranty +),
           trg_po_received (stock +), trg_payment_after (payment status),
           trg_return_after (stock back, warranty void)
 Views   : v_sale_summary, v_low_stock

FILES
 config.php      DB connection, helpers, layout (sidebar, theme & language toggle)
 install.php     one-click database installer
 login.php       login / logout.php
 index.php       dashboard
 crud.php        add/edit/delete for watches, customers, suppliers, brands, categories, users
 sales.php       sales list + new sale form;  sale_view.php  invoice, payments, returns
 purchases.php   purchase orders
 warranty.php    warranties + repair requests
 reports.php     reports & analytics
 assets/         style.css, app.js

ALL QUERIES: queries.sql (feature by feature, can be pasted into phpMyAdmin -> SQL)
