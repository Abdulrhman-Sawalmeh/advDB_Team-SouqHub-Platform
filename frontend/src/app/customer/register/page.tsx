"use client";

import { useRouter } from "next/navigation";
import { SessionLinks } from "@/components/SessionLinks";
import { useState, type FormEvent } from "react";

const inputClass = "rounded border p-2";

export default function CustomerRegistrationPage() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;
    const fields = new FormData(form);

    setIsSubmitting(true);
    setMessage("");

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fields.get("name"),
          email: fields.get("email"),
          password: fields.get("password"),
        }),
      });

      switch (response.status) {
        case 201:
          if ((await response.json()).signedIn) { router.replace("/"); router.refresh(); break; }
          form.reset();
          setMessage("تم إنشاء حسابك. بتقدر تسجّل دخولك الآن.");
          break;
        case 400:
          setMessage("راجع الاسم والبريد. كلمة المرور لازم تكون 8 أحرف على الأقل.");
          break;
        case 409:
          setMessage("البريد الإلكتروني مستخدم من قبل.");
          break;
        default:
          setMessage("تعذّر إنشاء الحساب. حاول مرة ثانية.");
      }
    } catch {
      setMessage("تعذّر الاتصال بالسيرفر. حاول مرة ثانية.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main dir="rtl" className="mx-auto max-w-lg p-6">
      <h1 className="mb-6 text-2xl font-bold">إنشاء حساب عميل</h1>

      <form onSubmit={handleSubmit} className="grid gap-4">
        <label className="grid gap-1">
          الاسم
          <input
            name="name"
            autoComplete="name"
            maxLength={120}
            required
            className={inputClass}
          />
        </label>

        <label className="grid gap-1">
          البريد الإلكتروني
          <input
            name="email"
            type="email"
            autoComplete="email"
            dir="ltr"
            maxLength={190}
            required
            className={inputClass}
          />
        </label>

        <label className="grid gap-1">
          كلمة المرور
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            className={inputClass}
          />
        </label>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {isSubmitting ? "جارٍ إنشاء الحساب…" : "إنشاء الحساب"}
        </button>

        <p role="status">{message}</p>
      </form>

      <nav className="mt-4 flex flex-wrap gap-4">
        <SessionLinks variant="inline" />
      </nav>
    </main>
  );
}