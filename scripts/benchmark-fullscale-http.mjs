// Only run after loading a dedicated synthetic benchmark DB and creating test accounts.
// Measures real HTTP requests, not browser paint/interaction time.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

const base=process.env.TEST_API_URL || "http://127.0.0.1:3000";
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.match(process.env.DB_NAME||"",/^souqhub_benchmark_test(_[a-zA-Z0-9]+)*$/);
assert.ok(process.env.SCALE_MERCHANT_EMAIL && process.env.SCALE_ADMIN_EMAIL && process.env.SCALE_PASSWORD);
class Actor {
  cookies=new Map();
  async request(method,path,wanted,body) {
    const start=performance.now();
    const response=await fetch(base+path,{method,headers:{
      ...(this.cookies.size?{Cookie:[...this.cookies].map(([n,v])=>n+"="+v).join("; ")}:{}),
      ...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30_000)});
    const raw=await response.text();
    const time=performance.now()-start;
    assert.equal(response.status,wanted,method+" "+path+": "+raw.slice(0,300));
    for(const header of response.headers.getSetCookie()){
      const [part]=header.split(";"),eq=part.indexOf("="); const n=part.slice(0,eq),v=part.slice(eq+1);
      if(v)this.cookies.set(n,v); else this.cookies.delete(n);
    }
    return {data:raw?JSON.parse(raw):null,ms:time};
  }
}
const guest=new Actor(),merchant=new Actor(),admin=new Actor(),buyer=new Actor();
const login=(actor,email)=>actor.request("POST","/api/auth/login",200,{email,password:process.env.SCALE_PASSWORD});
await login(merchant,process.env.SCALE_MERCHANT_EMAIL);
await login(admin,process.env.SCALE_ADMIN_EMAIL);
const registration=await buyer.request("POST","/api/auth/register",201,{name:"Scale benchmark buyer",email:"bench-"+randomUUID()+"@example.test",password:"Bench-"+randomUUID()});
assert.equal(registration.data.signedIn,true);
const address=(await buyer.request("POST","/api/auth/addresses",201,{recipientName:"Synthetic Buyer",phone:"0000000000",countryCode:"PS",city:"Test",addressLine:"Synthetic test address"})).data.address;
const results=[];
async function repeat(label,actor,path,threshold,check){
  const times=[];
  for(let i=0;i<3;i++){
    const r=await actor.request("GET",path,200);
    assert.ok(check(r.data),label);
    times.push(r.ms);
  }
  const median=[...times].sort((a,b)=>a-b)[1];
  results.push({label,threshold,ms:times.map(t=>+t.toFixed(1)),median:+median.toFixed(1),allUnder:times.every(t=>t<threshold)});
}
await repeat("Store detail",guest,"/api/catalog/stores/1",1000,d=>d.store.id===1);
await repeat("Store product page",guest,"/api/catalog/products?storeId=1",1000,d=>d.items.length>0);
await repeat("Product search",guest,"/api/catalog/search?q=Synthetic",2000,d=>d.items.length>0);
await repeat("Large merchant sales",merchant,"/api/merchant/stores/1/sales?start=2026-06-01&end=2026-06-30",2000,d=>d.days.length>0 && d.topProducts.length>0);
await repeat("Admin dashboard",admin,"/api/admin/overview",2000,d=>d.orders.byStatus.length>0);
await merchant.request("GET","/api/merchant/stores/2/sales?start=2026-06-01&end=2026-06-30",404);
const checkoutTimes=[];
for(let i=0;i<3;i++){
  await buyer.request("POST","/api/cart/items",204,{storeId:1,productId:"1",quantity:1});
  const cart=(await buyer.request("GET","/api/cart",200)).data.cart;
  const placed=await buyer.request("POST","/api/orders/checkout",201,{addressId:address.id,revision:cart.revision,total:cart.subtotal,currency:cart.store.currency});
  checkoutTimes.push(placed.ms);
  assert.ok(placed.data.orderId);
  assert.equal((await buyer.request("GET","/api/orders/"+placed.data.orderId,200)).data.order.id,placed.data.orderId);
}
results.push({label:"Checkout",threshold:1000,ms:checkoutTimes.map(t=>+t.toFixed(1)),median:+[...checkoutTimes].sort((a,b)=>a-b)[1].toFixed(1),allUnder:checkoutTimes.every(t=>t<1000)});
const history=await buyer.request("GET","/api/orders",200);
assert.ok(history.data.orders.length>=3);
console.log(JSON.stringify({test:"three real HTTP requests per workload, full synthetic DB",tenantIsolation:"404",orderHistory:history.data.orders.length,results},null,2));
