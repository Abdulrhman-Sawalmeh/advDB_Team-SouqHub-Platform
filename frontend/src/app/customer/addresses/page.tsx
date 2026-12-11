"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useEffect, useState, type FormEvent } from "react";

type Address = {
  id: number;
  recipientName: string;
  phone: string;
  countryCode: string;
  city: string;
  addressLine: string;
};

const addressesUrl = "/api/auth/addresses";
const inputClass = "rounded border p-2";
const buttonClass = "rounded border px-4 py-2 disabled:opacity-50";

function addressError(status: number): string {
  switch (status) {
    case 400:
      return "راجع حقول العنوان وحاول مرة ثانية.";
    case 401:
      return "سجّل دخولك بحساب عميل.";
    case 403:
      return "إدارة العناوين متاحة بحساب العميل.";
    case 404:
      return "العنوان غير موجود. حدّث الصفحة.";
    default:
      return "تعذّر إكمال العملية. حاول مرة ثانية.";
  }
}

export default function CustomerAddressesPage() {
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [editing, setEditing] = useState<Address | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadAddresses() {
      try {
        const response = await fetch(addressesUrl, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(addressError(response.status));
        }

        const data: { addresses: Address[] } = await response.json();
        if (!controller.signal.aborted) {
          setAddresses(data.addresses);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : addressError(500));
        }
      }
    }

    void loadAddresses();
    return () => controller.abort();
  }, []);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const addressId = editing?.id;
    const body = {
      recipientName: fields.get("recipientName"),
      phone: fields.get("phone"),
      countryCode: fields.get("countryCode"),
      city: fields.get("city"),
      addressLine: fields.get("addressLine"),
    };

    setIsBusy(true);
    setMessage("");

    try {
      const response = await fetch(
        addressId === undefined ? addressesUrl : `${addressesUrl}/${addressId}`,
        {
          method: addressId === undefined ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (!response.ok) {
        throw new Error(addressError(response.status));
      }

      const { address }: { address: Address } = await response.json();

      setAddresses((current) => {
        const list = current ?? [];

        return addressId === undefined
          ? [address, ...list]
          : list.map((item) => item.id === addressId ? address : item);
      });

      form.reset();
      setEditing(null);
      setMessage(addressId === undefined ? "تمت إضافة العنوان." : "تم تعديل العنوان.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : addressError(500));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDelete(addressId: number) {
    if (isBusy || !window.confirm("حذف هذا العنوان؟")) return;

    setIsBusy(true);
    setMessage("");

    try {
      const response = await fetch(`${addressesUrl}/${addressId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error(addressError(response.status));
      }

      setAddresses((current) => (current ?? []).filter((item) => item.id !== addressId));
      if (editing?.id === addressId) setEditing(null);
      setMessage("تم حذف العنوان.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : addressError(500));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <main dir="rtl" className="mx-auto grid max-w-xl gap-5 p-6">
      <h1 className="text-2xl font-bold">عناوين التوصيل</h1>

      <nav className="flex flex-wrap gap-4">
        <Link href="/customer/profile" className="underline">حسابي</Link>
        <SessionLinks variant="inline" />
      </nav>

      <p role="status">{message || (addresses === null ? "جارٍ تحميل العناوين…" : "")}</p>

      {addresses !== null && (
        <>
          <form key={editing?.id ?? "new"} onSubmit={handleSave}>
            <fieldset disabled={isBusy} className="grid gap-3 rounded border p-4">
              <legend className="px-2 font-semibold">
                {editing ? "تعديل العنوان" : "إضافة عنوان"}
              </legend>

              <label className="grid gap-1">
                اسم المستلم
                <input name="recipientName" defaultValue={editing?.recipientName}
                  maxLength={120} required className={inputClass} />
              </label>

              <label className="grid gap-1">
                رقم الهاتف
                <input name="phone" type="tel" dir="ltr" defaultValue={editing?.phone}
                  minLength={3} maxLength={30} required className={inputClass} />
              </label>

              <label className="grid gap-1">
                رمز الدولة، مثل PS
                <input name="countryCode" dir="ltr" defaultValue={editing?.countryCode}
                  pattern="[A-Za-z]{2}" maxLength={2} required className={inputClass} />
              </label>

              <label className="grid gap-1">
                المدينة
                <input name="city" defaultValue={editing?.city}
                  maxLength={80} required className={inputClass} />
              </label>

              <label className="grid gap-1">
                العنوان
                <textarea name="addressLine" defaultValue={editing?.addressLine}
                  rows={3} maxLength={255} required className={inputClass} />
              </label>

              <div className="flex flex-wrap gap-2">
                <button type="submit"
                  className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
                  {editing ? "حفظ التعديل" : "إضافة العنوان"}
                </button>
                {editing && (
                  <button type="button" className={buttonClass} onClick={() => setEditing(null)}>
                    إلغاء
                  </button>
                )}
              </div>
            </fieldset>
          </form>

          {addresses.length === 0 && <p>ما عندك عناوين محفوظة.</p>}

          {addresses.map((address) => (
            <article key={address.id} className="grid gap-2 rounded border p-4">
              <h2 className="font-semibold">{address.recipientName}</h2>
              <p>{address.addressLine}، {address.city}، <bdi>{address.countryCode}</bdi></p>
              <p><bdi>{address.phone}</bdi></p>

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={isBusy} className={buttonClass}
                  onClick={() => setEditing(address)}>
                  تعديل
                </button>
                <button type="button" disabled={isBusy} className={buttonClass}
                  onClick={() => void handleDelete(address.id)}>
                  حذف
                </button>
              </div>
            </article>
          ))}
        </>
      )}
    </main>
  );
}