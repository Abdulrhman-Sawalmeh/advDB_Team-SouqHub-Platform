"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  adminRequest, buttonStyle, cardStyle, inputStyle, primaryButtonStyle, statusBadge,
} from "@/components/admin/api";

type Category = { id: number; name: string; isActive: boolean; productCount: number };

type RowNotice = { categoryId: number; kind: "error" | "warning"; text: string };

const number = new Intl.NumberFormat("ar");

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<RowNotice | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | "new" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    adminRequest<{ categories: Category[] }>("/api/admin/categories", { signal: controller.signal })
      .then((result) => {
        if (result.ok) {
          setCategories(result.data.categories);
          setError("");
        } else setError(result.message);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [revision]);

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    setMessage("");
    setNotice(null);
    setBusyId("new");
    const result = await adminRequest<{ category: Category }>("/api/admin/categories", { method: "POST", body: { name } });
    setBusyId(null);
    if (result.ok) {
      form.reset();
      setMessage(`تمت إضافة التصنيف «${result.data.category.name}».`);
      setRevision((r) => r + 1);
    } else setMessage(result.message);
  }

  async function update(category: Category, change: { name?: string; isActive?: boolean }) {
    setMessage("");
    setNotice(null);
    setBusyId(category.id);
    const result = await adminRequest<{ category: Category }>(`/api/admin/categories/${category.id}`, { method: "PATCH", body: change });
    setBusyId(null);
    if (result.ok) {
      const updated = result.data.category;
      setEditingId(null);
      setMessage(
        change.name !== undefined
          ? `تمت إعادة التسمية إلى «${updated.name}»` + (updated.productCount ? ` وتحديث ${number.format(updated.productCount)} منتج.` : ".")
          : updated.isActive ? `تم تفعيل «${updated.name}».` : `تم إيقاف «${updated.name}». لن يتمكن التجار من اختياره.`,
      );
      setRevision((r) => r + 1);
      return;
    }
    if (result.code === "CATEGORY_IN_USE") {
      // The server re-checks under a lock, so its answer wins over the listed count.
      setNotice({
        categoryId: category.id,
        kind: "warning",
        text: `لا يمكن إيقاف «${category.name}» لأن منتجات ما زالت تستخدمه` +
          (category.productCount ? ` (${number.format(category.productCount)} منتج)` : "") +
          ". انقل هذه المنتجات إلى تصنيف آخر أولًا، أو أعد تسمية التصنيف بدل إيقافه.",
      });
      setRevision((r) => r + 1);
      return;
    }
    setNotice({ categoryId: category.id, kind: "error", text: result.message });
  }

  function rename(event: FormEvent<HTMLFormElement>, category: Category) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (name === category.name) {
      setEditingId(null);
      return;
    }
    void update(category, { name });
  }

  return (
    <main className="grid gap-5">
      <h1 className="text-2xl font-bold">إدارة التصنيفات</h1>
      <p className="text-slate-700">
        يختار التجار تصنيفات منتجاتهم من التصنيفات النشطة فقط. إعادة التسمية تحدّث كل المنتجات التي تستخدم التصنيف.
      </p>

      <form onSubmit={addCategory} className={`${cardStyle} flex flex-wrap items-end gap-3`}>
        <label className="grid flex-1 gap-1">
          تصنيف جديد
          <input name="name" required maxLength={60} className={inputStyle} placeholder="مثال: Stationery" />
        </label>
        <button type="submit" disabled={busyId === "new"} className={primaryButtonStyle}>
          {busyId === "new" ? "جارٍ الإضافة…" : "إضافة"}
        </button>
      </form>

      <p role="status">{message}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!categories && !error && <p>جارٍ تحميل التصنيفات…</p>}
      {categories?.length === 0 && <p>لا توجد تصنيفات بعد.</p>}

      <ul className="grid gap-3">
        {categories?.map((category) => (
          <li key={category.id} className={`${cardStyle} grid gap-3`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {editingId === category.id ? (
                <form onSubmit={(event) => rename(event, category)} className="flex flex-1 flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`name-${category.id}`}>الاسم الجديد</label>
                  <input id={`name-${category.id}`} name="name" defaultValue={category.name} required maxLength={60}
                    autoFocus className={`${inputStyle} flex-1`} />
                  <button type="submit" disabled={busyId === category.id} className={primaryButtonStyle}>حفظ</button>
                  <button type="button" onClick={() => setEditingId(null)} className={buttonStyle}>إلغاء</button>
                </form>
              ) : (
                <div>
                  <p className="font-semibold"><bdi>{category.name}</bdi></p>
                  <p className="text-sm text-slate-600">{number.format(category.productCount)} منتج</p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-1 text-sm ${category.isActive ? statusBadge.ACTIVE : statusBadge.SUSPENDED}`}>
                  {category.isActive ? "نشط" : "موقوف"}
                </span>
                {editingId !== category.id && (
                  <button type="button" onClick={() => { setNotice(null); setEditingId(category.id); }} className={buttonStyle}>
                    إعادة تسمية
                  </button>
                )}
                <button type="button" disabled={busyId === category.id}
                  onClick={() => void update(category, { isActive: !category.isActive })} className={buttonStyle}>
                  {category.isActive ? "إيقاف" : "تفعيل"}
                </button>
              </div>
            </div>
            {notice?.categoryId === category.id && (
              <p role="alert" className={`rounded border p-3 ${notice.kind === "warning"
                ? "border-amber-300 bg-amber-50 text-amber-900" : "border-red-300 bg-red-50 text-red-900"}`}>
                {notice.text}
              </p>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
