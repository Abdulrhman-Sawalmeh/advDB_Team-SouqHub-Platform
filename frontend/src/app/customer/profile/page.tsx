"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useEffect, useState, type FormEvent } from "react";

type Account = {
  id: number;
  name: string;
  email: string;
  role: string;
};

export default function CustomerProfilePage() {
  const [account, setAccount] = useState<Account | null>(null);
  const [name, setName] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadProfile() {
      try {
        const response = await fetch("/api/auth/me", {
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401) {
          setMessage("سجّل دخولك بحساب عميل لعرض ملفك الشخصي.");
          return;
        }

        if (!response.ok) {
          throw new Error("Could not load profile.");
        }

        const { user }: { user: Account } = await response.json();

        if (controller.signal.aborted) return;

        if (user.role !== "CUSTOMER") {
          setMessage("افتح الصفحة بحساب عميل. إذا كنت داخل بحساب التاجر، سجّل خروج أولًا.");
          return;
        }

        setAccount(user);
        setName(user.name);
      } catch {
        if (!controller.signal.aborted) {
          setMessage("تعذّر تحميل حسابك. حدّث الصفحة وحاول مرة ثانية.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadProfile();
    return () => controller.abort();
  }, []);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedName = name.trim();

    if (!account || isSaving || !trimmedName || trimmedName === account.name) {
      return;
    }

    setIsSaving(true);
    setMessage("");

    try {
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmedName }),
      });

      if (response.status === 401 || response.status === 403) {
        setAccount(null);
        setMessage("سجّل دخولك مرة ثانية بحساب العميل.");
        return;
      }

      if (response.status === 400) {
        setMessage("اكتب اسمًا من حرف واحد إلى 120 حرفًا.");
        return;
      }

      if (!response.ok) {
        throw new Error("Could not save profile.");
      }

      const { user }: { user: Account } = await response.json();
      setAccount(user);
      setName(user.name);
      setMessage("تم حفظ الاسم.");
    } catch {
      setMessage("تعذّر حفظ الاسم. حاول مرة ثانية.");
    } finally {
      setIsSaving(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.get("newPassword") !== fields.get("confirmPassword")) {
      setMessage("تأكيد كلمة المرور غير مطابق.");
      return;
    }
    setIsSaving(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: fields.get("currentPassword"), newPassword: fields.get("newPassword") }),
      });
      if (response.ok) {
        form.reset();
        setAccount(null);
        setMessage("تم تغيير كلمة المرور وإنهاء الجلسات. سجّل دخولك بكلمة المرور الجديدة.");
      } else if (response.status === 401 || response.status === 403) {
        setAccount(null);
        setMessage("سجّل دخولك مرة ثانية.");
      } else setMessage("تعذّر تغيير كلمة المرور. راجع كلمة المرور الحالية والجديدة.");
    } catch { setMessage("تعذّر الاتصال. حاول مرة ثانية."); }
    finally { setIsSaving(false); }
  }

  return (
    <main dir="rtl" className="mx-auto grid max-w-lg gap-5 p-6">
      <h1 className="text-2xl font-bold">حسابي</h1>

      <nav className="flex flex-wrap gap-4">
        <SessionLinks variant="inline" />
      </nav>

      {isLoading && <p>جارٍ تحميل الحساب…</p>}

      {account && <Link className="w-fit underline" href="/customer/orders">طلباتي</Link>}

      {account && (
        <form onSubmit={handleSave} className="grid gap-4 rounded border p-4">
          <div>
            <p>البريد الإلكتروني</p>
            <bdi dir="ltr" className="break-all">{account.email}</bdi>
          </div>

          <label className="grid gap-1">
            الاسم
            <input
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              maxLength={120}
              required
              disabled={isSaving}
              className="rounded border p-2"
            />
          </label>

          <button
            type="submit"
            disabled={
              isSaving || !name.trim() || name.trim() === account.name
            }
            className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            {isSaving ? "جارٍ الحفظ…" : "حفظ الاسم"}
          </button>
        </form>
      )}

      {account && <form onSubmit={changePassword} className="grid gap-3 rounded border p-4">
        <h2 className="font-bold">تغيير كلمة المرور</h2>
        <label className="grid gap-1">كلمة المرور الحالية<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} className="rounded border p-2"/></label>
        <label className="grid gap-1">كلمة المرور الجديدة<input name="newPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} className="rounded border p-2"/></label>
        <label className="grid gap-1">تأكيد كلمة المرور الجديدة<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} className="rounded border p-2"/></label>
        <button disabled={isSaving} className="rounded bg-emerald-700 p-2 text-white">تغيير كلمة المرور</button>
      </form>}
      <p role="status">{message}</p>
    </main>
  );
}