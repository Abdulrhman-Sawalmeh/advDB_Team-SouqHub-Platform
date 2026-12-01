"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cartButton } from "@/components/storefront/CartControls";
import { Loading } from "@/components/storefront/Catalogue";

type Status = "pending" | "paid" | "fulfilled" | "shipped" | "delivered" | "cancelled" | "refunded";
export type OrderSummary = {
  id: string; number: string; status: Status; total: string; currency: string;
  itemCount: number; createdAt: string; updatedAt: string; storeName: string;
};
type OrderDetail = OrderSummary & {
  paymentMethod: "cod" | null;
  shipping: { recipientName: string; phone: string; addressLine: string; city: string | null; country: string } | null;
  items: { productId: string; title: string; quantity: number; unitPrice: string; lineTotal: string }[];
};
const statuses: Record<Status, string> = {
  pending: "بانتظار التجهيز",
  paid: "مدفوع",
  fulfilled: "تم التجهيز",
  shipped: "تم الشحن",
  delivered: "تم التسليم",
  cancelled: "ملغى",
  refunded: "تم رد المبلغ",
};
const transitions = {
  pending: ["fulfilled", "cancelled"],
  fulfilled: ["shipped"],
  shipped: ["delivered"],
} as const;

const messages: Record<string, string> = {
  SIGN_IN_REQUIRED: "سجّل الدخول أولًا.",
  ROLE_REQUIRED: "استخدم الحساب المناسب لهذه الصفحة.",
  ORDER_NOT_FOUND: "الطلب غير موجود.",
  STORE_NOT_FOUND: "المتجر غير موجود.",
  CART_CHANGED: "تغيّرت السلة. ارجع للسلة وراجعها.",
  PRICE_CHANGED: "تغيّر المبلغ. ارجع للسلة وراجعه قبل التأكيد.",
  ADDRESS_NOT_FOUND: "العنوان لم يعد متاحًا. اختر عنوانًا آخر.",
  STORE_UNAVAILABLE: "المتجر غير متاح حاليًا.",
  QUANTITY_UNAVAILABLE: "إحدى الكميات المطلوبة غير متوفرة. راجع السلة.",
  ORDER_CHANGED: "تغيّرت حالة الطلب. حدّث الصفحة.",
  INVALID_TRANSITION: "هذا الإجراء غير متاح لحالة الطلب الحالية.",
  INVALID_INPUT: "راجع البيانات المدخلة وحاول مرة أخرى.",
};

export async function orderRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...options });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const fallback = response.status === 401 ? messages.SIGN_IN_REQUIRED :
      response.status === 403 ? messages.ROLE_REQUIRED : "تعذّر إكمال العملية. حاول مرة أخرى.";
    throw new Error(messages[data?.code] ?? fallback);
  }
  return response.status === 204 ? undefined as T : response.json();
}

function displayDate(value: string) {
  return new Date(value).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" });
}

export function OrderList({ endpoint, onSelect }: { endpoint: string; onSelect?: (orderId: string) => void }) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ page: number; orders: OrderSummary[]; hasMore: boolean }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void orderRequest<{ page: number; orders: OrderSummary[]; hasMore: boolean }>(endpoint + "?page=" + page, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [endpoint, page, attempt]);

  if (error) return <div className="space-y-2">
    <p role="alert">{error}</p>
    <button className="underline" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>إعادة المحاولة</button>
  </div>;
  if (result?.page !== page) return <Loading />;
  return (
    <div className="space-y-4">
      {result.orders.length === 0 && <p>ما في طلبات في هالصفحة.</p>}
      <ul className="grid gap-3">
        {result.orders.map((order) => (
          <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <p className="font-semibold"><bdi>{order.number}</bdi></p>
              <p>{order.storeName} · {displayDate(order.createdAt)}</p>
            </div>
            <div>
              <p>{statuses[order.status]}</p>
              <bdi dir="ltr">{order.total} {order.currency}</bdi>
            </div>
            {onSelect
              ? <button className={cartButton} onClick={() => onSelect(order.id)}>تفاصيل الطلب</button>
              : <Link className={cartButton} href={"/customer/orders/" + encodeURIComponent(order.id)}>تفاصيل الطلب</Link>}
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        {page > 1 && <button className={cartButton} onClick={() => setPage(page - 1)}>السابق</button>}
        {result.hasMore && <button className={cartButton} onClick={() => setPage(page + 1)}>التالي</button>}
      </div>
    </div>
  );
}

export function OrderDetails({ endpoint, merchant = false }: { endpoint: string; merchant?: boolean }) {
  const [order, setOrder] = useState<OrderDetail>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void orderRequest<{ order: OrderDetail }>(endpoint, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOrder(data.order); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [endpoint, attempt]);

  async function update(status: Status) {
    if (status === "cancelled" && !window.confirm("تأكيد إلغاء الطلب وإرجاع الكمية للمخزون؟")) return;
    setBusy(true);
    setError("");
    try {
      await orderRequest(merchant ? endpoint : endpoint + "/cancel", merchant ? {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      } : { method: "POST" });
      setOrder((await orderRequest<{ order: OrderDetail }>(endpoint)).order);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "تعذّر تحديث الطلب.");
    } finally {
      setBusy(false);
    }
  }

  const actions: readonly Status[] = !order?.shipping ? [] : merchant
    ? transitions[order.status as keyof typeof transitions] ?? []
    : order.status === "pending" ? ["cancelled"] : [];
  const labels: Partial<Record<Status, string>> = {
    fulfilled: "تأكيد التجهيز", shipped: "تأكيد الشحن", delivered: "تأكيد التسليم", cancelled: "إلغاء الطلب",
  };

  return (
    <div className="space-y-4">
      {error && <div role="alert" className="space-y-2 text-red-800">
        <p>{error}</p>
        <button className="underline" onClick={() => {
          setError(""); setOrder(undefined); setAttempt((value) => value + 1);
        }}>تحديث الطلب</button>
      </div>}
      {!order && !error && <Loading />}
      {order && (
        <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-xl font-semibold">الطلب <bdi>{order.number}</bdi></h2>
          <p>{order.storeName} · {statuses[order.status]}</p>
          <p>آخر تحديث {displayDate(order.updatedAt)}</p>
          {order.paymentMethod === "cod" && <p>الدفع عند الاستلام</p>}
          {order.shipping && <address className="not-italic">
            {order.shipping.recipientName} · <bdi>{order.shipping.phone}</bdi><br />
            {order.shipping.city} · {order.shipping.country} · {order.shipping.addressLine}
          </address>}
          <ul className="divide-y divide-slate-200">
            {order.items.map((item, index) => (
              <li key={item.productId + ":" + index} className="flex flex-wrap justify-between gap-2 py-3">
                <span>{item.title} × {item.quantity}</span>
                <bdi dir="ltr">{item.lineTotal} {order.currency}</bdi>
              </li>
            ))}
          </ul>
          <p className="font-semibold">الإجمالي <bdi dir="ltr">{order.total} {order.currency}</bdi></p>
          {actions.length > 0 && <div className="flex flex-wrap gap-3">
            {actions.map((status) => (
              <button key={status} className={cartButton} disabled={busy || Boolean(error)} onClick={() => void update(status)}>
                {labels[status]}
              </button>
            ))}
          </div>}
        </article>
      )}
    </div>
  );
}
