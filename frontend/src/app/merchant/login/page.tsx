"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

type SessionUser = {
  name: string;
  email: string;
  role: string;
};

async function getCurrentUser(signal?: AbortSignal): Promise<SessionUser | null> {
  const response = await fetch("/api/auth/me", {
    cache: "no-store",
    signal,
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Could not read the session.");
  }

  const data: { user: SessionUser } = await response.json();
  return data.user;
}

export default function MerchantLoginPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isBusy, setIsBusy] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    getCurrentUser(controller.signal)
      .then(setUser)
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessage("تعذّر فحص جلسة الدخول.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsBusy(false);
        }
      });

    return () => controller.abort();
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);

    setIsBusy(true);
    setMessage("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: fields.get("email"),
          password: fields.get("password"),
        }),
      });

      if (response.status === 400 || response.status === 401) {
        setMessage("تأكّد من البريد الإلكتروني وكلمة المرور.");
        return;
      }

      if (response.status === 403) {
        setMessage("هذا الحساب موقوف من إدارة المنصة.");
        return;
      }

      if (!response.ok) {
        throw new Error("Sign-in failed.");
      }

      const currentUser = await getCurrentUser();

      if (!currentUser) {
        throw new Error("Session cookie was not received.");
      }

      form.reset();

      if (currentUser.role === "ADMIN") {
        router.replace("/admin");
        return;
      }

      setUser(currentUser);
    } catch {
      setMessage("تعذّر إكمال تسجيل الدخول. حاول مرة ثانية.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLogout() {
    setIsBusy(true);
    setMessage("");

    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });

      if (!response.ok) {
        throw new Error("Sign-out failed.");
      }

      setUser(null);
      setMessage("تم تسجيل الخروج.");
    } catch {
      setMessage("تعذّر تسجيل الخروج. حاول مرة ثانية.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <main dir="rtl" className="mx-auto max-w-lg p-6">
      <h1 className="mb-6 text-2xl font-bold">تسجيل الدخول</h1>

      {user ? (
        <section className="grid gap-4">
          <p>أهلًا {user.name}</p>
          <p dir="ltr" className="text-right">{user.email}</p>
          {user.role === "CUSTOMER" && <Link className="underline" href="/cart">متابعة إلى سلة التسوق</Link>}
          {user.role === "MERCHANT" && <Link className="underline" href="/merchant/orders">الطلبات والمبيعات</Link>}
          {user.role === "ADMIN" && <Link className="underline" href="/admin">لوحة إدارة المنصة</Link>}
          <button
            type="button"
            onClick={handleLogout}
            disabled={isBusy}
            className="rounded border px-4 py-2 disabled:opacity-60"
          >
            تسجيل الخروج
          </button>
        </section>
      ) : (
        <form onSubmit={handleLogin} className="grid gap-4">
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
              autoComplete="current-password"
              required
              className="rounded border p-2"
            />
          </label>

          <button
            type="submit"
            disabled={isBusy}
            className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            {isBusy ? "جارٍ التحقق…" : "دخول"}
          </button>
        </form>
      )}

      <p role="status" className="mt-4">{message}</p>
    </main>
  );
}