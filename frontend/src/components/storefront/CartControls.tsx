"use client";

import Link from "next/link";
import { useState } from "react";

export type CartProduct = {
  id: string;
  title: string;
  price: string;
  stockQty: number;
  storeId: number;
};

export type CartView = {
  revision: string;
  store: { name: string; currency: string } | null;
  items: { productId: string; quantity: number; product: CartProduct | null; available: boolean }[];
  subtotal: string | null;
};

export const cartButton = "rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50";

const cartErrors: Record<string, string> = {
  CART_CHANGED: "تغيّرت السلة. أعد المحاولة.",
  QUANTITY_UNAVAILABLE: "الكمية المطلوبة غير متوفرة.",
  CART_FULL: "السلة ممتلئة.",
  PRODUCT_NOT_FOUND: "المنتج غير متاح حاليًا.",
  ITEM_NOT_FOUND: "العنصر لم يعد موجودًا في السلة.",
  CUSTOMER_REQUIRED: "استخدم حساب عميل للوصول إلى السلة.",
};

export async function cartResponseError(response: Response) {
  const body = await response.json().catch(() => null);
  return {
    code: typeof body?.code === "string" ? body.code : "",
    revision: typeof body?.revision === "string" ? body.revision : undefined,
    message: (typeof body?.code === "string" ? cartErrors[body.code] : undefined) ?? "تعذّر الوصول إلى السلة. أعد المحاولة.",
  };
}

export function AddToCart({ product }: { product: CartProduct }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState<string | null>(null);

  async function add(replaceRevision?: string) {
    setBusy(true);
    setMessage("");
    setConflict(null);
    try {
      const response = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: product.storeId, productId: product.id, quantity: 1, replaceRevision }),
      });
      if (!response.ok) {
        const error = await cartResponseError(response);
        if (error.code === "DIFFERENT_STORE" && error.revision) {
          setConflict(error.revision);
          return;
        }
        throw new Error(error.message);
      }
      setMessage("تمت إضافة المنتج إلى السلة.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذّرت إضافة المنتج.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className={cartButton} disabled={busy || product.stockQty < 1 || Boolean(conflict)} onClick={() => void add()}>
          أضف إلى السلة
        </button>
        <Link className="text-sm font-semibold text-teal-800 underline" href="/cart">عرض السلة</Link>
      </div>
      {conflict && (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <p role="alert">سلتك فيها منتجات من متجر آخر. هل تريد استبدالها؟</p>
          <div className="flex flex-wrap gap-3">
            <button className={cartButton} onClick={() => void add(conflict)}>استبدال السلة</button>
            <button className="px-3 text-sm underline" onClick={() => setConflict(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
