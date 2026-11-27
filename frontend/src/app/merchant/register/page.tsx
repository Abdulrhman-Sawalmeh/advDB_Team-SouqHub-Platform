"use client";

import { useState, type FormEvent } from "react";

export default function MerchantRegistrationPage() {
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));

    setIsSubmitting(true);
    setMessage("");

    try {
      const response = await fetch("/api/stores/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (response.status === 201) {
        form.reset();
        setMessage("تم تسجيل المتجر. طلبك بانتظار موافقة الإدارة.");
      } else if (response.status === 400) {
        setMessage("راجع الحقول وحاول مرة ثانية.");
      } else if (response.status === 409) {
        setMessage("البريد الإلكتروني مستخدم من قبل.");
      } else if (response.status === 501) {
        setMessage("البيانات وصلت للباك إند. حفظ الحساب لسه قيد التجهيز.");
      } else {
        setMessage("تعذّر تسجيل المتجر. حاول مرة ثانية.");
      }
    } catch {
      setMessage("تعذّر إرسال الطلب. تأكد إن السيرفر شغّال.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main dir="rtl" className="mx-auto max-w-lg p-6">
      <h1 className="mb-6 text-2xl font-bold">تسجيل متجر جديد</h1>

      <form onSubmit={handleSubmit} className="grid gap-4">
        <label className="grid gap-1">
          اسم التاجر
          <input
            name="ownerName"
            autoComplete="name"
            required
            className="rounded border p-2"
          />
        </label>

        <label className="grid gap-1">
          البريد الإلكتروني
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            className="rounded border p-2"
          />
        </label>

        <label className="grid gap-1">
          كلمة المرور
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required
            className="rounded border p-2"
          />
        </label>

        <label className="grid gap-1">
          اسم المتجر
          <input name="storeName" required className="rounded border p-2" />
        </label>

        <label className="grid gap-1">
          الدولة
          <select
            name="countryCode"
            defaultValue=""
            required
            className="rounded border p-2"
          >
            <option value="" disabled>اختر الدولة</option>
            <option value="PS">فلسطين</option>
            <option value="JO">الأردن</option>
          </select>
        </label>

        <label className="grid gap-1">
          وصف المتجر (اختياري)
          <textarea
            name="storeDescription"
            rows={3}
            className="rounded border p-2"
          />
        </label>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {isSubmitting ? "جارٍ الإرسال…" : "تسجيل المتجر"}
        </button>

        <p role="status">{message}</p>
      </form>
    </main>
  );
}