"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

export const kibanaUrl = "http://localhost:5601";

const links = [
  { href: "/admin", label: "نظرة عامة" },
  { href: "/admin/stores", label: "المتاجر" },
  { href: "/admin/users", label: "المستخدمون" },
  { href: "/admin/categories", label: "التصنيفات" },
];

type SessionUser = { name: string; role: string };

// Client-side guard: the admin API enforces the ADMIN role on every request;
// this only keeps non-admins away from the admin screens.
export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [admin, setAdmin] = useState<SessionUser | null>(null);
  const [message, setMessage] = useState("جارٍ التحقق من الصلاحيات…");

  useEffect(() => {
    const controller = new AbortController();

    async function check() {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          setMessage("سجّل دخولك بحساب المدير…");
          router.replace("/merchant/login");
          return;
        }
        if (!response.ok) throw new Error("Session check failed.");
        const { user }: { user: SessionUser } = await response.json();
        if (user.role !== "ADMIN") {
          setMessage("هذه الصفحة متاحة لمدير المنصة فقط.");
          router.replace("/");
          return;
        }
        setAdmin(user);
      } catch {
        if (!controller.signal.aborted) setMessage("تعذّر فحص جلسة الدخول. حدّث الصفحة.");
      }
    }

    void check();
    return () => controller.abort();
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/merchant/login");
  }

  if (!admin) {
    return (
      <main dir="rtl" className="mx-auto max-w-5xl p-6">
        <p role="status">{message}</p>
      </main>
    );
  }

  return (
    <div dir="rtl" className="mx-auto w-full max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-sm text-slate-600">لوحة إدارة سوق هب</p>
          <p className="font-semibold">أهلًا {admin.name}</p>
        </div>
        <nav aria-label="إدارة المنصة" className="flex flex-wrap items-center gap-2">
          {links.map((link) => {
            const active = link.href === "/admin" ? pathname === "/admin" : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={active ? "rounded bg-emerald-700 px-3 py-2 font-semibold text-white" : "rounded border px-3 py-2"}
              >
                {link.label}
              </Link>
            );
          })}
          <a href={kibanaUrl} target="_blank" rel="noopener noreferrer" className="rounded border px-3 py-2 underline">
            Kibana ↗
          </a>
          <button type="button" onClick={() => void logout()} className="rounded border px-3 py-2">
            تسجيل الخروج
          </button>
        </nav>
      </header>
      {children}
    </div>
  );
}
