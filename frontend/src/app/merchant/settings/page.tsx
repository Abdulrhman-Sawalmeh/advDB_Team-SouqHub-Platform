"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useEffect, useState, type FormEvent } from "react";

type Store = {
  id: number;
  name: string;
  description: string | null;
  logo_url: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
};

const statusLabels: Record<Store["status"], string> = {
  PENDING: "بانتظار الموافقة",
  APPROVED: "معتمد",
  REJECTED: "مرفوض",
  SUSPENDED: "موقوف",
};

function StoreSettingsForm({ initialStore }: { initialStore: Store }) {
  const [store, setStore] = useState(initialStore);
  const [name, setName] = useState(initialStore.name);
  const [description, setDescription] = useState(initialStore.description ?? "");
  const [logoUrl, setLogoUrl] = useState(initialStore.logo_url ?? "");
  const [contactEmail, setContactEmail] = useState(initialStore.contact_email ?? "");
  const [contactPhone, setContactPhone] = useState(initialStore.contact_phone ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");

  const canEdit = store.status === "APPROVED";

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || isSaving) return;

    setIsSaving(true);
    setMessage("");

    try {
      const response = await fetch(`/api/merchant/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, logoUrl: logoUrl.trim() || null, contactEmail: contactEmail.trim() || null, contactPhone: contactPhone.trim() || null }),
      });

      if (response.status === 401) {
        setMessage("انتهت الجلسة. سجّل دخولك مرة ثانية.");
        return;
      }

      if (response.status === 409) {
        setMessage("حالة المتجر تغيّرت. حدّث الصفحة قبل المحاولة مرة ثانية.");
        return;
      }

      if (response.status === 400) {
        setMessage("راجع اسم المتجر والوصف وحاول مرة ثانية.");
        return;
      }

      if (!response.ok) {
        throw new Error("Could not save the store.");
      }

      const data: { store: Store } = await response.json();
      setStore(data.store);
      setName(data.store.name);
      setDescription(data.store.description ?? "");
      setMessage("تم حفظ إعدادات المتجر.");
    } catch {
      setMessage("تعذّر حفظ إعدادات المتجر. حاول مرة ثانية.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="rounded border p-4">
      <h2 className="text-lg font-semibold">{store.name}</h2>
      <p className="mb-4">الحالة: {statusLabels[store.status]}</p>

      <fieldset disabled={!canEdit || isSaving} className="grid gap-4">
        <label className="grid gap-1">
          اسم المتجر
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={120}
            className="rounded border p-2"
          />
        </label>

        <label className="grid gap-1">
          وصف المتجر
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={2000}
            rows={4}
            className="rounded border p-2"
          />
        </label>

        <label className="grid gap-1">رابط شعار المتجر (HTTPS)<input value={logoUrl} onChange={e => setLogoUrl(e.target.value)} type="url" maxLength={2048} dir="ltr" className="rounded border p-2"/></label>
        <label className="grid gap-1">بريد التواصل<input value={contactEmail} onChange={e => setContactEmail(e.target.value)} type="email" maxLength={190} dir="ltr" className="rounded border p-2"/></label>
        <label className="grid gap-1">هاتف التواصل<input value={contactPhone} onChange={e => setContactPhone(e.target.value)} type="tel" maxLength={30} dir="ltr" className="rounded border p-2"/></label>
        {canEdit && (
          <button
            type="submit"
            className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            {isSaving ? "جارٍ الحفظ…" : "حفظ التعديلات"}
          </button>
        )}
      </fieldset>

      {!canEdit && <p className="mt-3">التعديل متاح للمتاجر المعتمدة.</p>}
      <p role="status" className="mt-3">{message}</p>
    </form>
  );
}

export default function MerchantSettingsPage() {
  const [stores, setStores] = useState<Store[] | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadStores() {
      try {
        const response = await fetch("/api/merchant/stores", {
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401) {
          setMessage("سجّل دخولك لعرض إعدادات المتجر.");
          return;
        }

        if (response.status === 403) {
          setMessage("إعدادات المتجر متاحة لحسابات التجار.");
          return;
        }

        if (!response.ok) {
          throw new Error("Could not load stores.");
        }

        const data: { stores: Store[] } = await response.json();
        setStores(data.stores);
      } catch {
        if (!controller.signal.aborted) {
          setMessage("تعذّر تحميل المتاجر. حدّث الصفحة وحاول مرة ثانية.");
        }
      }
    }

    void loadStores();
    return () => controller.abort();
  }, []);

  return (
    <main dir="rtl" className="mx-auto max-w-xl p-6">
      <h1 className="mb-4 text-2xl font-bold">إعدادات المتجر</h1>
      <nav className="flex flex-wrap gap-4">
        <Link className="underline" href="/merchant/orders">طلبات المتجر والمبيعات</Link>
        <SessionLinks variant="inline" />
      </nav>

      <div className="mt-6 grid gap-4">
        <p role="status">{message || (stores === null ? "جارٍ تحميل المتاجر…" : "")}</p>
        {stores?.length === 0 && <p>ما عندك متاجر مسجّلة.</p>}
        {stores?.map((store) => (
          <StoreSettingsForm key={store.id} initialStore={store} />
        ))}
      </div>
    </main>
  );
}