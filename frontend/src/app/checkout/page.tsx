"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Loading, Storefront } from "@/components/storefront/Catalogue";
import { cartButton, type CartView } from "@/components/storefront/CartControls";
import { orderRequest } from "@/components/orders/Orders";

type Address = { id: number; recipientName: string; city: string; addressLine: string };
type CheckoutData = { cart: CartView | null; addresses: Address[] };

export default function CheckoutPage() {
  const router = useRouter();
  const [data, setData] = useState<CheckoutData>();
  const [addressId, setAddressId] = useState("");
  const [loadingError, setLoadingError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      orderRequest<{ cart: CartView | null }>("/api/cart", { signal }),
      orderRequest<{ addresses: Address[] }>("/api/auth/addresses", { signal }),
    ]).then(([cart, addresses]) => {
      if (signal.aborted) return;
      setData({ cart: cart.cart, addresses: addresses.addresses });
      setAddressId(String(addresses.addresses[0]?.id ?? ""));
    }).catch((failure: Error) => {
      if (!signal.aborted) setLoadingError(failure.message);
    });
    return () => controller.abort();
  }, []);

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cart = data?.cart;
    if (busy || !cart?.subtotal || !cart.store || !addressId) return;
    setBusy(true);
    setError("");
    try {
      const result = await orderRequest<{ orderId: string }>("/api/orders/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addressId: Number(addressId), revision: cart.revision, total: cart.subtotal, currency: cart.store.currency }),
      });
      router.replace("/customer/orders/" + encodeURIComponent(result.orderId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "تعذّر إرسال الطلب.");
      setBusy(false);
    }
  }

  const cart = data?.cart;
  return (
    <Storefront>
      <h1 className="text-3xl font-bold">إتمام الشراء</h1>
      <Link className="underline" href="/cart">العودة إلى السلة</Link>
      {loadingError && <p role="alert">{loadingError} <SessionLinks variant="inline" /></p>}
      {!data && !loadingError && <Loading />}
      {data && (!cart || cart.subtotal === null) && <p>راجع سلة التسوق قبل إرسال الطلب.</p>}
      {data && data.addresses.length === 0 && <p>أضف عنوانًا أولًا من <Link className="underline" href="/customer/addresses">صفحة العناوين</Link>.</p>}
      {cart?.store && cart.subtotal !== null && data && data.addresses.length > 0 && (
        <form onSubmit={(event) => void placeOrder(event)} className="max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold" dir="auto">{cart.store.name}</h2>
          <label className="grid gap-2">
            عنوان التوصيل
            <select required value={addressId} onChange={(event) => setAddressId(event.target.value)} disabled={busy} className="rounded border p-2">
              {data.addresses.map((address) => (
                <option key={address.id} value={address.id}>{address.recipientName} · {address.city} · {address.addressLine}</option>
              ))}
            </select>
          </label>
          <Link href="/customer/addresses" className="underline">إدارة العناوين</Link>
          <p>طريقة الدفع عند الاستلام</p>
          <p className="font-semibold">المبلغ الإجمالي <bdi dir="ltr">{cart.subtotal} {cart.store.currency}</bdi></p>
          <button className={cartButton} disabled={busy || !addressId}>{busy ? "جارٍ إرسال الطلب…" : "تأكيد الطلب"}</button>
          {error && <p role="alert" className="text-red-800">{error}</p>}
        </form>
      )}
    </Storefront>
  );
}
