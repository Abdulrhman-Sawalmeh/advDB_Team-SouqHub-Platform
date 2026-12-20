-- Small reproducible data for the isolated lab, real course schema.
INSERT INTO tenants(id,name,country_code,created_at) VALUES
  (1,'Lab tenant one','PS','2025-01-01'),(2,'Lab tenant two','PS','2025-01-01'),(3,'Lab tenant three','PS','2025-01-01'),(4,'Lab tenant four','PS','2025-01-01');
INSERT INTO stores(id,tenant_id,name,slug,currency,created_at,status)
SELECT id,id,CONCAT('Lab store ',id),CONCAT('lab-',id),'USD','2025-01-01','APPROVED' FROM tenants;
INSERT INTO products(id,tenant_id,store_id,sku,title,category,price,stock_qty,created_at)
SELECT id,id,id,CONCAT('LAB-',id),CONCAT('Lab product ',id),'Lab','12.50',100,'2025-01-01' FROM tenants;
CREATE TABLE lab_digits(n INT PRIMARY KEY);
INSERT INTO lab_digits VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9);
INSERT INTO events(tenant_id,store_id,session_id,event_type,product_id,device,country_code,occurred_at)
SELECT MOD(n,4)+1,MOD(n,4)+1,LPAD(HEX(n+1),32,'0'),
  ELT(MOD(FLOOR(n/4),4)+1,'page_view','product_view','search','order_placed'),
  MOD(n,4)+1,'desktop','PS',DATE_ADD('2025-12-15',INTERVAL MOD(FLOOR(n/16),45) DAY)
FROM (SELECT a.n+10*b.n+100*c.n+1000*d.n+10000*e.n AS n FROM lab_digits a CROSS JOIN lab_digits b CROSS JOIN lab_digits c CROSS JOIN lab_digits d CROSS JOIN lab_digits e) nums;
DROP TABLE lab_digits;
