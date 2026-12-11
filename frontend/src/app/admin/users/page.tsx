"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog, type ConfirmRequest } from "@/components/admin/ConfirmDialog";
import {
  adminRequest, buttonStyle, cardStyle, dangerButtonStyle, formatDate, inputStyle, primaryButtonStyle,
  roleLabels, statusBadge, userStatusLabels, type Page, type UserRole, type UserStatus,
} from "@/components/admin/api";

type AdminUser = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  tenantId: number | null;
  createdAt: string;
};

export default function AdminUsersPage() {
  const [filters, setFilters] = useState<{ q: string; role: UserRole | ""; status: UserStatus | "" }>({ q: "", role: "", status: "" });
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<Page<AdminUser> | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (filters.q) params.set("q", filters.q);
    if (filters.role) params.set("role", filters.role);
    if (filters.status) params.set("status", filters.status);
    adminRequest<Page<AdminUser>>("/api/admin/users?" + params, { signal: controller.signal })
      .then((result) => {
        if (result.ok) {
          setListing(result.data);
          setError("");
        } else setError(result.message);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [filters, page, revision]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setFilters({
      q: String(fields.get("q")).trim(),
      role: String(fields.get("role")) as UserRole | "",
      status: String(fields.get("status")) as UserStatus | "",
    });
    setPage(1);
    setListing(null);
  }

  function ask(user: AdminUser) {
    const suspending = user.status === "ACTIVE";
    setMessage("");
    setConfirm({
      title: suspending ? `إيقاف حساب «${user.name}»؟` : `إعادة تفعيل حساب «${user.name}»؟`,
      message: suspending
        ? "سيُسجَّل خروج المستخدم فورًا ولن يستطيع الدخول حتى تعيد تفعيل الحساب." +
          (user.role === "MERCHANT" ? " لن يتغير وضع متجره؛ أوقف المتجر من صفحة المتاجر إذا لزم." : "")
        : "سيستطيع المستخدم تسجيل الدخول من جديد.",
      confirmLabel: suspending ? "إيقاف الحساب" : "إعادة التفعيل",
      danger: suspending,
      onConfirm: async () => {
        setBusy(true);
        const result = await adminRequest<{ userId: number; status: UserStatus }>(
          `/api/admin/users/${user.id}/status`,
          { method: "PATCH", body: { status: suspending ? "SUSPENDED" : "ACTIVE" } });
        setBusy(false);
        setConfirm(null);
        setMessage(result.ok ? (suspending ? "تم إيقاف الحساب." : "تمت إعادة تفعيل الحساب.") : result.message);
        setRevision((r) => r + 1);
      },
    });
  }

  return (
    <main className="grid gap-5">
      <h1 className="text-2xl font-bold">إدارة المستخدمين</h1>

      <form onSubmit={applyFilters} className={`${cardStyle} flex flex-wrap items-end gap-3`}>
        <label className="grid flex-1 gap-1">
          الاسم أو البريد الإلكتروني
          <input name="q" defaultValue={filters.q} maxLength={120} className={inputStyle} placeholder="ابحث" />
        </label>
        <label className="grid gap-1">
          الدور
          <select name="role" defaultValue={filters.role} className={inputStyle}>
            <option value="">الكل</option>
            {(Object.keys(roleLabels) as UserRole[]).map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          الحالة
          <select name="status" defaultValue={filters.status} className={inputStyle}>
            <option value="">الكل</option>
            {(Object.keys(userStatusLabels) as UserStatus[]).map((s) => <option key={s} value={s}>{userStatusLabels[s]}</option>)}
          </select>
        </label>
        <button type="submit" className={primaryButtonStyle}>بحث</button>
      </form>

      <p role="status">{message}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!listing && !error && <p>جارٍ تحميل المستخدمين…</p>}
      {listing?.items.length === 0 && <p>لا يوجد مستخدمون مطابقون.</p>}

      <ul className="grid gap-3">
        {listing?.items.map((user) => (
          <li key={user.id} className={`${cardStyle} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="font-semibold">{user.name} <span className="text-sm text-slate-600">#{user.id}</span></p>
              <p className="text-sm text-slate-600"><bdi>{user.email}</bdi> · {roleLabels[user.role]} · منذ {formatDate(user.createdAt)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-2 py-1 text-sm ${statusBadge[user.status]}`}>{userStatusLabels[user.status]}</span>
              {user.role === "ADMIN" ? (
                <span className="text-sm text-slate-600">حسابات المدراء تُدار من قاعدة البيانات</span>
              ) : (
                <button type="button" onClick={() => ask(user)}
                  className={user.status === "ACTIVE" ? dangerButtonStyle : primaryButtonStyle}>
                  {user.status === "ACTIVE" ? "إيقاف" : "إعادة التفعيل"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {listing && (listing.page > 1 || listing.hasMore) && (
        <div className="flex items-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={buttonStyle}>السابق</button>
          <span>صفحة {listing.page}</span>
          <button type="button" disabled={!listing.hasMore} onClick={() => setPage((p) => p + 1)} className={buttonStyle}>التالي</button>
        </div>
      )}

      <ConfirmDialog request={confirm} busy={busy} onClose={() => setConfirm(null)} />
    </main>
  );
}
