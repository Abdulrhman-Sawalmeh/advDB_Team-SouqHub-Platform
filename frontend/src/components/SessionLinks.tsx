"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type SessionUser = { name: string; role: string };
type Session = { state: "loading" } | { state: "guest" } | { state: "user"; user: SessionUser };

const areaLinks: Record<string, { href: string; label: string }> = {
  MERCHANT: { href: "/merchant/orders", label: "متجري" },
  ADMIN: { href: "/admin", label: "لوحة الإدارة" },
};

/**
 * Sign-in links for guests; name, area link and sign-out for signed-in users.
 * "header" matches the storefront header buttons, "inline" the merchant pages' underlined links.
 * customerLink is shown only to signed-out users and customers.
 */
export function SessionLinks({ variant, actionClass = "", primaryClass = "", customerLink }: { variant: "header" | "inline"; actionClass?: string; primaryClass?: string; customerLink?: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<Session>({ state: "loading" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/me", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return setSession({ state: "guest" });
        const data: { user: SessionUser } = await response.json();
        setSession({ state: "user", user: data.user });
      })
      .catch(() => { if (!controller.signal.aborted) setSession({ state: "guest" }); });
    return () => controller.abort();
  }, []);

  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign-out failed.");
      setSession({ state: "guest" });
      router.push("/");
      router.refresh();
    } catch {
      window.alert("تعذّر تسجيل الخروج. حاول مرة ثانية.");
    } finally {
      setBusy(false);
    }
  }

  if (session.state === "loading") return null;

  if (session.state === "guest") {
    return variant === "header" ? (
      <>
        {customerLink}
        <Link href="/merchant/login" className={actionClass}>تسجيل الدخول</Link><Link href="/customer/register">إنشاء حساب</Link>
        <Link href="/merchant/register" className={primaryClass}>افتح متجرك</Link>
      </>
    ) : (
      <Link href="/merchant/login" className="underline">تسجيل الدخول</Link>
    );
  }

  const area = variant === "header" ? areaLinks[session.user.role] : undefined;
  return (
    <>
      {session.user.role === "CUSTOMER" && customerLink}
      <span className="text-slate-600">{session.user.name}</span>
      {area && <Link href={area.href} className={actionClass}>{area.label}</Link>}
      <button type="button" disabled={busy} onClick={signOut} className={variant === "header" ? actionClass : "underline disabled:opacity-60"}>
        {busy ? "جارٍ تسجيل الخروج…" : "تسجيل الخروج"}
      </button>
    </>
  );
}
