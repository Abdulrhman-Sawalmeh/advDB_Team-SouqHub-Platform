"""Run only against the isolated synthetic benchmark stack.
pip install playwright; playwright install chromium (or set CHROMIUM_EXECUTABLE).
Requires the same synthetic merchant/admin environment as benchmark-fullscale-http.mjs.
Measures browser Network resource durations and checks real UI controls.
"""
import json
import os
import re
from urllib.parse import urlparse
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("TEST_API_URL", "http://127.0.0.1:3000")
assert re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):\d+", base)
assert re.fullmatch(r"souqhub_benchmark_test(?:_[A-Za-z0-9]+)*", os.environ["DB_NAME"])
results = []
errors=[]
def record(label,response,target):
    assert response.ok, (label,response.status)
    data=response.json()
    timing=response.request.timing
    assert timing["responseEnd"]>=0, timing
    ms=round(timing["responseEnd"],1)
    results.append(dict(label=label,ms=ms,target=target,passTarget=ms<target))
    print(f"NETWORK {label}: {ms} ms (target {target})", flush=True)
    return data
def response_for(page,path,method="GET"):
    return page.expect_response(lambda r: r.request.method==method and urlparse(r.url).path==path, timeout=20000)
def login(page,email):
    page.goto(base+"/merchant/login")
    page.locator('[name="email"]').fill(email)
    page.locator('[name="password"]').fill(os.environ["SCALE_PASSWORD"])
    with response_for(page,"/api/auth/login","POST") as res:
        page.locator('button[type="submit"]').click()
    assert res.value.ok
    expect(page.locator('body')).not_to_contain_text("تعذّر إكمال تسجيل الدخول")
with sync_playwright() as p:
    opts=dict(headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    if os.environ.get("CHROMIUM_EXECUTABLE"):
        opts["executable_path"]=os.environ["CHROMIUM_EXECUTABLE"]
    browser=p.chromium.launch(**opts)
    def newpage():
        page=browser.new_page(viewport={"width":1280,"height":900})
        page.on("pageerror",lambda e: errors.append(str(e)))
        return page
    page=newpage()
    with response_for(page,"/api/catalog/stores/1") as store, response_for(page,"/api/catalog/products") as products:
        page.goto(base+"/stores/detail?id=1")
    storedata=record("store details",store.value,1000)
    productdata=record("store products",products.value,1000)
    expect(page.get_by_role("heading",name=storedata["store"]["name"])).to_be_visible()
    product=next(x for x in productdata["items"] if x["stockQty"]>0)
    with response_for(page,"/api/catalog/search") as search:
        page.goto(base+"/products?q=Synthetic&search=1")
    data=record("Elasticsearch search",search.value,2000)
    assert data["items"]
    expect(page.get_by_text(data["items"][0]["title"],exact=True).first).to_be_visible()
    page.goto(base+"/customer/register")
    page.locator('[name="name"]').fill("Synthetic Browser Buyer")
    page.locator('[name="email"]').fill("browser-"+str(uuid4())+"@example.test")
    page.locator('[name="password"]').fill("Synthetic-"+str(uuid4()))
    page.get_by_role("button",name="إنشاء الحساب",exact=True).click()
    page.wait_for_url(base+"/",timeout=15000)
    assert page.request.get(base+"/api/auth/me").ok
    page.goto(base+"/products/detail?id="+product["id"])
    expect(page.get_by_role("button",name="أضف إلى السلة")).to_be_enabled(timeout=15000)
    page.get_by_role("button",name="أضف إلى السلة").click()
    expect(page.get_by_text("تمت إضافة المنتج إلى السلة.")).to_be_visible()
    page.get_by_role("link",name="عرض السلة",exact=True).click()
    expect(page.get_by_role("heading",name="سلة التسوق")).to_be_visible()
    expect(page.get_by_role("link",name=product["title"],exact=True)).to_be_visible()
    page.goto(base+"/customer/addresses")
    for name,value in {"recipientName":"Synthetic Buyer","phone":"0000000000","countryCode":"PS","city":"Example","addressLine":"Synthetic test address"}.items():
        page.locator('[name="'+name+'"]').fill(value)
    with response_for(page,"/api/auth/addresses","POST") as addr:
        page.get_by_role("button",name="إضافة العنوان",exact=True).click()
    assert addr.value.status==201
    page.goto(base+"/cart")
    page.get_by_role("link",name="إتمام الشراء",exact=True).click()
    expect(page.get_by_role("button",name="تأكيد الطلب")).to_be_enabled(timeout=15000)
    with response_for(page,"/api/orders/checkout","POST") as order:
        page.get_by_role("button",name="تأكيد الطلب").click()
    assert order.value.status==201
    orderdata=record("checkout",order.value,1000)
    page.wait_for_url("**/customer/orders/*",timeout=15000)
    expect(page.get_by_role("heading",name="تفاصيل الطلب")).to_be_visible()
    assert page.request.get(base+"/api/orders/"+orderdata["orderId"]).ok
    page.goto(base+"/customer/orders")
    expect(page.get_by_text("طلباتي",exact=False).first).to_be_visible()
    print("PASS real shopper UI registration, product, cart, address, checkout and order history", flush=True)
    merchant=newpage()
    login(merchant,os.environ["SCALE_MERCHANT_EMAIL"])
    merchant.goto(base+"/merchant/orders")
    expect(merchant.get_by_role("heading",name="تقرير المبيعات")).to_be_visible()
    merchant.locator('[name="start"]').fill("2026-06-01")
    merchant.locator('[name="end"]').fill("2026-06-30")
    with response_for(merchant,"/api/merchant/stores/1/sales") as sales:
        merchant.get_by_role("button",name="عرض التقرير").click()
    salesdata=record("merchant sales",sales.value,2000)
    assert salesdata["days"]
    expect(merchant.get_by_text("إجمالي الفترة حسب العملة")).to_be_visible()
    assert merchant.request.get(base+"/api/merchant/stores/2/sales?start=2026-06-01&end=2026-06-30").status==404
    print("PASS merchant dashboard and cross-tenant 404", flush=True)
    admin=newpage()
    with response_for(admin,"/api/admin/overview") as overview:
        login(admin,os.environ["SCALE_ADMIN_EMAIL"])
        admin.wait_for_url("**/admin",timeout=15000)
    admin_data=record("admin overview",overview.value,2000)
    assert sum(x["count"] for x in admin_data["orders"]["byStatus"])>=6000000
    expect(admin.get_by_role("heading",name="نظرة عامة على المنصة")).to_be_visible()
    assert not errors, errors
    print("PASS administrator live count and health dashboard; no uncaught JS errors", flush=True)
    print(json.dumps({"results":results,"allUnder":all(x["passTarget"] for x in results)},ensure_ascii=False))
    browser.close()
