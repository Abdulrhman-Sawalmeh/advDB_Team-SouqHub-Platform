"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useEffect, useState, type FormEvent } from "react";
import { Loading, Storefront } from "@/components/storefront/Catalogue";
import { cartButton } from "@/components/storefront/CartControls";
import { OrderDetails, OrderList, orderRequest } from "@/components/orders/Orders";

type Store = { id: number; name: string };
type SaleDay = { date: string; currency: string; orders: number; sales: string };

type SalesData = { days: SaleDay[]; totals: Omit<SaleDay, "date">[]; topProducts: { productId: string; title: string; quantity: string }[] };

function SalesReport({ endpoint }: { endpoint: string }) {
  const [report, setReport] = useState<SalesData>();
  const days = report?.days;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const query = new URLSearchParams({ start: String(fields.get("start")), end: String(fields.get("end")) });
    setBusy(true);
    setReport(undefined);
    setError("");
    try {
      setReport(await orderRequest<SalesData>(endpoint + "?" + query));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "تعذّر تحميل التقرير.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-xl font-semibold">تقرير المبيعات</h2>
    <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void load(event)}>
      <label className="grid gap-1">من<input type="date" name="start" className="rounded border p-2" required /></label>
      <label className="grid gap-1">إلى<input type="date" name="end" className="rounded border p-2" required /></label>
      <button className={cartButton} disabled={busy}>{busy ? "جارٍ التحميل…" : "عرض التقرير"}</button>
    </form>
    <p className="text-sm">عدد الطلبات يشمل كل الحالات. إيراد المبيعات يشمل الطلبات المدفوعة والمسلّمة.</p>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {report && report.totals.length > 0 && <div className="rounded border p-3"><h3 className="font-bold">إجمالي الفترة حسب العملة</h3>{report.totals.map(total => <p key={total.currency}><bdi>{total.sales} {total.currency}</bdi> · {total.orders} طلب</p>)}</div>}
    {report && <div><h3 className="font-bold">المنتجات الأكثر مبيعًا (حسب الكمية)</h3>{report.topProducts.length ? <ol className="list-decimal pr-5">{report.topProducts.map(product => <li key={product.productId}>{product.title} — {product.quantity}</li>)}</ol> : <p>لا توجد مبيعات مدفوعة أو مسلّمة.</p>}</div>}
    {days && (days.length === 0 ? <p>ما في طلبات ضمن هالفترة.</p> : (
      <table className="w-full text-right">
        <thead><tr><th scope="col">اليوم</th><th scope="col">الطلبات</th><th scope="col">المبيعات</th></tr></thead>
        <tbody>{days.map((day) => <tr className="border-t border-slate-200" key={day.date + day.currency}>
          <td className="py-2"><bdi>{day.date}</bdi></td><td>{day.orders}</td><td><bdi>{day.sales} {day.currency}</bdi></td>
        </tr>)}</tbody>
      </table>
    ))}
  </section>;
}

export default function MerchantOrdersPage() {
  const [stores, setStores] = useState<Store[]>();
  const [storeId, setStoreId] = useState<number>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void orderRequest<{ stores: Store[] }>("/api/merchant/stores", { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setStores(data.stores);
        setStoreId(data.stores[0]?.id);
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, []);

  const endpoint = "/api/merchant/stores/" + storeId;
  return (
    <Storefront>
      <h1 className="text-3xl font-bold">طلبات المتجر والمبيعات</h1>
      <div className="flex gap-4">
        <Link href="/merchant/settings" className="underline">إعدادات المتجر</Link>
        <SessionLinks variant="inline" />
      </div>
      {error && <p role="alert">{error}</p>}
      {!stores && !error && <Loading />}
      {stores?.length === 0 && <p>ما في متاجر مرتبطة بحسابك.</p>}
      {stores && storeId && (
        <>
          <label className="flex w-fit items-center gap-3">
            المتجر
            <select className="rounded border bg-white p-2" value={storeId} onChange={(event) => {
              setStoreId(Number(event.target.value)); setSelected(undefined);
            }}>
              {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
            </select>
          </label>
          {selected ? <div className="space-y-3">
            <button className="underline" onClick={() => setSelected(undefined)}>العودة لقائمة الطلبات</button>
            <OrderDetails key={selected} endpoint={endpoint + "/orders/" + encodeURIComponent(selected)} merchant />
          </div> : <OrderList key={storeId} endpoint={endpoint + "/orders"} onSelect={setSelected} />}
          <SalesReport key={storeId} endpoint={endpoint + "/sales"} />
        </>
      )}
    </Storefront>
  );
}
