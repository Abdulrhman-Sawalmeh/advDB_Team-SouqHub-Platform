"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loading, Storefront } from "@/components/storefront/Catalogue";
import { cartButton, cartResponseError, type CartView } from "@/components/storefront/CartControls";

async function loadCart(signal?: AbortSignal): Promise<CartView | null> {
  const response = await fetch("/api/cart", { cache: "no-store", signal });
  if (!response.ok) throw new Error((await cartResponseError(response)).message);
  const data: { cart: CartView | null } = await response.json();
  return data.cart;
}

export default function CartPage() {
  const [cart, setCart] = useState<CartView | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void loadCart(controller.signal).then((value) => {
      if (!controller.signal.aborted) setCart(value);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [attempt]);

  async function update(productId: string, quantity?: number) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cart/items/" + encodeURIComponent(productId), {
        method: quantity === undefined ? "DELETE" : "PATCH",
        headers: quantity === undefined ? undefined : { "Content-Type": "application/json" },
        body: quantity === undefined ? undefined : JSON.stringify({ quantity }),
      });
      if (!response.ok) throw new Error((await cartResponseError(response)).message);
      setCart(await loadCart());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "تعذّر تحديث السلة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Storefront>
      <h1 className="text-3xl font-bold">سلة التسوق</h1>
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-red-800">{error}</p>
          <button className="underline" disabled={busy} onClick={() => {
            setError("");
            setCart(undefined);
            setAttempt((value) => value + 1);
          }}>تحديث السلة</button>
        </div>
      )}
      {cart === undefined && !error && <Loading />}
      {cart === null && <p>سلتك فارغة. <Link className="text-teal-800 underline" href="/products">تصفّح المنتجات</Link></p>}
      {cart && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          {cart.store && <h2 className="text-xl font-semibold" dir="auto">{cart.store.name}</h2>}
          <ul className="divide-y divide-slate-200">
            {cart.items.map(({ productId, product, quantity, available }) => (
              <li key={productId} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div>
                  {product ? <Link className="font-semibold underline" href={"/products/detail?id=" + encodeURIComponent(productId)}>{product.title}</Link> : <span>منتج غير متاح</span>}
                  {product && <p><bdi dir="ltr">{product.price} {cart.store?.currency}</bdi></p>}
                  {!available && <p className="text-red-800">{product ? "الكمية المتاحة حاليًا: " + product.stockQty : "أزل المنتج لمتابعة التسوق."}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <button aria-label="تقليل الكمية" className={cartButton} disabled={busy || !product || product.stockQty < 1 || quantity <= 1}
                    onClick={() => product && void update(productId, Math.min(quantity - 1, product.stockQty))}>−</button>
                  <span aria-label="الكمية">{quantity}</span>
                  <button aria-label="زيادة الكمية" className={cartButton} disabled={busy || !product || quantity >= Math.min(99, product.stockQty)} onClick={() => void update(productId, quantity + 1)}>+</button>
                  <button className="px-2 text-sm text-red-800 underline" disabled={busy} onClick={() => void update(productId)}>إزالة</button>
                </div>
              </li>
            ))}
          </ul>
          <p className="font-semibold">{cart.subtotal === null ? "حدّث المنتجات غير المتاحة لحساب المجموع." : <>المجموع الفرعي <bdi dir="ltr">{cart.subtotal} {cart.store?.currency}</bdi></>}</p>
        </section>
      )}
    </Storefront>
  );
}
