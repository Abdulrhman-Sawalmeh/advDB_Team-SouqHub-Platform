#!/usr/bin/env bash
# Disposable synthetic 200-store workload: 6M orders + 44M events by default.
# Never point at the team's shared or production instance. No DROP or TRUNCATE.
set -euo pipefail
: "${DB_HOST:=127.0.0.1}" "${DB_PORT:=3306}" "${DB_USER:?set DB_USER}" "${DB_NAME:?set DB_NAME}"
[[ "$DB_HOST" == 127.0.0.1 || "$DB_HOST" == localhost ]] || { echo "Local-only benchmark required"; exit 1; }
[[ "$DB_NAME" =~ ^souqhub_benchmark_test(_[a-zA-Z0-9]+)*$ ]] || { echo "Use an isolated souqhub_benchmark_test database"; exit 1; }
: "${ORDER_ROWS:=6000000}" "${EVENT_ROWS:=44000000}" "${BATCH_SIZE:=250000}" "${MYSQL_BIN:=mysql}"
[[ "$ORDER_ROWS" =~ ^[1-9][0-9]*$ && "$EVENT_ROWS" =~ ^[1-9][0-9]*$ && "$BATCH_SIZE" =~ ^[1-9][0-9]*$ ]] || exit 1
(( ORDER_ROWS <= EVENT_ROWS && BATCH_SIZE <= 1000000 && ORDER_ROWS <= 50000000 && EVENT_ROWS <= 50000000 )) || exit 1
# Use MYSQL_PWD or a protected option file for the disposable account.
sql(){ "$MYSQL_BIN" --protocol=TCP -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" "$@"; }
[[ "$(sql -Nse 'SELECT (SELECT COUNT(*) FROM tenants)+(SELECT COUNT(*) FROM stores)+(SELECT COUNT(*) FROM orders)+(SELECT COUNT(*) FROM events)+(SELECT COUNT(*) FROM products)+(SELECT COUNT(*) FROM customers)+(SELECT COUNT(*) FROM order_items)')" == 0 ]] || { echo "Refusing a nonempty benchmark database"; exit 1; }
# No organization/customer data; all values below are artificial.
sql <<SQL
CREATE TABLE bench_digits (n INT PRIMARY KEY);
INSERT INTO bench_digits VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9);
CREATE TABLE bench_numbers (n INT NOT NULL PRIMARY KEY);
INSERT INTO bench_numbers
SELECT a.n+10*b.n+100*c.n+1000*d.n+10000*e.n+100000*f.n
FROM bench_digits a CROSS JOIN bench_digits b CROSS JOIN bench_digits c CROSS JOIN bench_digits d CROSS JOIN bench_digits e CROSS JOIN bench_digits f
WHERE a.n+10*b.n+100*c.n+1000*d.n+10000*e.n+100000*f.n < GREATEST($BATCH_SIZE,2000);
INSERT INTO tenants(id,name,country_code,created_at) SELECT n+1,CONCAT('Synthetic tenant ',n),'PS','2024-01-01' FROM bench_numbers WHERE n<200;
INSERT INTO stores(id,tenant_id,name,slug,currency,created_at,status) SELECT n+1,n+1,CONCAT('Synthetic store ',n),CONCAT('synthetic-',n),'USD','2024-01-01','APPROVED' FROM bench_numbers WHERE n<200;
INSERT INTO customers(id,tenant_id,store_id,email,first_name,last_name,country_code,created_at)
SELECT n+1,n+1,n+1,CONCAT('customer-',n,'@example.test'),'Synthetic','Buyer','PS','2024-01-01' FROM bench_numbers WHERE n<200;
INSERT INTO products(id,tenant_id,store_id,sku,title,category,price,stock_qty,created_at)
SELECT n+1,MOD(n,200)+1,MOD(n,200)+1,CONCAT('S-',n),CONCAT('Synthetic product ',n),'Synthetic',12.50,100,'2024-01-01' FROM bench_numbers WHERE n<2000;
SQL
# 80% of rows spread across 10 larger stores, 20% across the other 190.
store='CASE WHEN MOD(n,10)<8 THEN MOD(FLOOR(n/10),10)+1 ELSE MOD(FLOOR(n/10),190)+11 END'
for ((offset=0;offset<ORDER_ROWS;offset+=BATCH_SIZE)); do
  count=$((ORDER_ROWS-offset < BATCH_SIZE ? ORDER_ROWS-offset : BATCH_SIZE))
  sql <<SQL
INSERT INTO orders(id,tenant_id,store_id,customer_id,order_number,status,channel,currency,subtotal,total,item_count,shipping_country,created_at,updated_at)
SELECT n+1,s,s,s,CONCAT('B-',n),ELT(MOD(FLOOR(n/100),5)+1,'paid','delivered','cancelled','pending','shipped'),'web','USD',12.50,12.50,1,'PS',
 DATE_ADD('2025-01-01',INTERVAL MOD(FLOOR(n/1000),730) DAY),DATE_ADD('2025-01-01',INTERVAL MOD(FLOOR(n/1000),730) DAY)
FROM (SELECT n, $store AS s FROM (SELECT n+$offset AS n FROM bench_numbers WHERE n<$count) seq) rows_to_insert;
INSERT INTO order_items(id,tenant_id,order_id,product_id,quantity,unit_price,line_total)
SELECT n+1,s,n+1,s+200*MOD(FLOOR(n/100),10),1,12.50,12.50
FROM (SELECT n,$store AS s FROM (SELECT n+$offset AS n FROM bench_numbers WHERE n<$count) seq) rows_to_insert;
SQL
  echo "Orders and items: $((offset+count)) / $ORDER_ROWS"
done
for ((offset=0;offset<EVENT_ROWS;offset+=BATCH_SIZE)); do
  count=$((EVENT_ROWS-offset < BATCH_SIZE ? EVENT_ROWS-offset : BATCH_SIZE))
  sql <<SQL
INSERT INTO events(id,tenant_id,store_id,customer_id,session_id,event_type,product_id,order_id,device,country_code,occurred_at)
SELECT n+1,s,s,s,LPAD(HEX((FLOOR(n/1000)*200)+s),32,'0'),
 IF(n<$ORDER_ROWS,'order_placed',ELT(MOD(n,6)+1,'page_view','product_view','search','add_to_cart','remove_from_cart','checkout_started')),
 s+200*MOD(FLOOR(n/100),10),IF(n<$ORDER_ROWS,n+1,NULL),ELT(MOD(n,4)+1,'desktop','mobile','tablet','app'),'PS',
 DATE_ADD('2025-01-01',INTERVAL MOD(FLOOR(n/1000),730) DAY)
FROM (SELECT n,$store AS s FROM (SELECT n+$offset AS n FROM bench_numbers WHERE n<$count) seq) rows_to_insert;
SQL
  echo "Events: $((offset+count)) / $EVENT_ROWS"
done
sql <<'SQL'
SELECT COUNT(*) AS stores FROM stores;
SELECT COUNT(*) AS orders FROM orders;
SELECT COUNT(*) AS events FROM events;
SELECT COUNT(*) AS order_items FROM order_items;
SELECT COUNT(*) AS large_merchant_orders FROM orders WHERE store_id BETWEEN 1 AND 10;
ANALYZE TABLE orders,order_items,products,events;
SQL
