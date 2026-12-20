"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { kibanaUrl } from "@/components/admin/AdminShell";
import {
  adminRequest, buttonStyle, cardStyle, formatDate, roleLabels, statusBadge,
  type StoreStatus, type UserRole, type UserStatus,
} from "@/components/admin/api";

type Probe = { status: "ok" | "unavailable"; version?: string };

type Overview = {
  generatedAt: string;
  alerts?: { code: string; severity: "critical" | "warning" }[];
  users: { role: UserRole; status: UserStatus; count: number }[];
  stores: { status: StoreStatus; count: number }[];
  orders: {
    byStatus: { status: string; count: number }[];
    days: { date: string; currency: string; orders: number; sales: string }[];
  };
  products: { total: number; visible: number };
  health: {
    database: Probe;
    redis: Probe;
    elasticsearch: Probe;
    searchSync: { pending: number; oldestChange: string | null };
    logShipping: { enabled: boolean; stream: string; pending: number; shipped: number; dropped: number; rejected: number; lastError: string | null };
  };
  recentActions: {
    id: string; action: string; targetType: string; targetId: string; createdAt: string;
    admin: { id: number; name: string };
  }[];
};

const orderStatusLabels: Record<string, string> = {
  pending: "قيد الانتظار", paid: "مدفوع", fulfilled: "قيد التجهيز", shipped: "تم الشحن",
  delivered: "تم التسليم", cancelled: "ملغي", refunded: "مسترد",
};

const actionLabels: Record<string, string> = {
  "store.approve": "اعتماد متجر", "store.reject": "رفض متجر", "store.suspend": "إيقاف متجر",
  "store.reinstate": "إعادة تفعيل متجر", "user.suspend": "إيقاف مستخدم", "user.reactivate": "إعادة تفعيل مستخدم",
  "category.create": "إضافة تصنيف", "category.update": "تعديل تصنيف", "category.delete": "حذف تصنيف",
};

const alertLabels: Record<string, string> = {
  DATABASE_DOWN: "قاعدة البيانات غير متاحة",
  REDIS_DOWN: "Redis غير متاح",
  SEARCH_DOWN: "محرك البحث غير متاح",
  SEARCH_SYNC_STALE: "تأخرت مزامنة البحث لأكثر من دقيقة",
  LOG_SHIPPING_DISABLED: "إرسال السجلات متوقف",
  LOG_SHIPPING_ERROR: "تعذّر إرسال بعض السجلات",
  LOGS_LOST: "تم فقد أو رفض بعض السجلات",
};

const number = new Intl.NumberFormat("ar");

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className={cardStyle}>
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold">{typeof value === "number" ? number.format(value) : value}</p>
      {hint && <p className="mt-1 text-sm text-slate-600">{hint}</p>}
    </div>
  );
}

function Health({ label, probe, detail }: { label: string; probe: Probe; detail?: string }) {
  const ok = probe.status === "ok";
  return (
    <li className="flex items-center justify-between gap-3">
      <span>{label}{detail && <span className="text-sm text-slate-600"> · {detail}</span>}</span>
      <span className={`rounded px-2 py-1 text-sm ${ok ? statusBadge.ACTIVE : statusBadge.SUSPENDED}`}>
        {ok ? "يعمل" : "غير متاح"}
      </span>
    </li>
  );
}

export default function AdminOverviewPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    adminRequest<Overview>("/api/admin/overview", { signal: controller.signal })
      .then((result) => {
        if (result.ok) {
          setOverview(result.data);
          setError("");
        } else setError(result.message);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [revision]);

  if (!overview) {
    return <p role="status">{error || "جارٍ تحميل إحصائيات المنصة…"}</p>;
  }

  const usersByRole = (role: UserRole) => overview.users.filter((u) => u.role === role).reduce((n, u) => n + u.count, 0);
  const suspendedUsers = overview.users.filter((u) => u.status === "SUSPENDED").reduce((n, u) => n + u.count, 0);
  const stores = (status: StoreStatus) => overview.stores.find((s) => s.status === status)?.count ?? 0;
  const totalOrders = overview.orders.byStatus.reduce((n, s) => n + s.count, 0);
  const { health } = overview;

  return (
    <main className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">نظرة عامة على المنصة</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRevision((r) => r + 1)} className={buttonStyle}>تحديث</button>
          <a href={kibanaUrl} target="_blank" rel="noopener noreferrer"
            className="rounded bg-emerald-700 px-4 py-2 font-semibold text-white">
            فتح Kibana ↗
          </a>
        </div>
      </div>
      <p className="text-sm text-slate-600">آخر تحديث: {formatDate(overview.generatedAt)}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}

      <section aria-labelledby="stats" className="grid gap-3">
        <h2 id="stats" className="text-lg font-semibold">الأرقام الرئيسية</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="متاجر بانتظار الموافقة" value={stores("PENDING")}
            hint={stores("PENDING") ? "راجعها من صفحة المتاجر" : undefined} />
          <Stat label="متاجر معتمدة" value={stores("APPROVED")} hint={`موقوفة: ${number.format(stores("SUSPENDED"))}`} />
          <Stat label="المنتجات الظاهرة" value={overview.products.visible} hint={`من أصل ${number.format(overview.products.total)}`} />
          <Stat label="إجمالي الطلبات" value={totalOrders} />
          <Stat label={roleLabels.CUSTOMER + " (حسابات)"} value={usersByRole("CUSTOMER")} />
          <Stat label={roleLabels.MERCHANT + " (حسابات)"} value={usersByRole("MERCHANT")} />
          <Stat label={roleLabels.ADMIN + " (حسابات)"} value={usersByRole("ADMIN")} />
          <Stat label="حسابات موقوفة" value={suspendedUsers} />
        </div>
        {stores("PENDING") > 0 && (
          <Link href="/admin/stores" className="w-fit underline">مراجعة طلبات المتاجر</Link>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="health" className={cardStyle}>
          <h2 id="health" className="mb-3 text-lg font-semibold">حالة الخدمات</h2>
          <ul className="grid gap-2">
            <Health label="قاعدة البيانات MySQL" probe={health.database} />
            <Health label="Redis (الجلسات والسلال)" probe={health.redis} />
            <Health label="Elasticsearch" probe={health.elasticsearch} detail={health.elasticsearch.version} />
            <li className="flex items-center justify-between gap-3">
              <span>تحديثات البحث المعلّقة</span>
              <span className={`rounded px-2 py-1 text-sm ${health.searchSync.pending ? statusBadge.PENDING : statusBadge.ACTIVE}`}>
                {number.format(health.searchSync.pending)}
              </span>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span>إرسال السجلات إلى Kibana</span>
              <span className={`rounded px-2 py-1 text-sm ${!health.logShipping.enabled || health.logShipping.lastError ? statusBadge.PENDING : statusBadge.ACTIVE}`}>
                {!health.logShipping.enabled ? "متوقف" : `بالانتظار ${number.format(health.logShipping.pending)} · مفقود ${number.format(health.logShipping.dropped)}`}
              </span>
            </li>
          </ul>
          {!!overview.alerts?.length && (
            <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-slate-900" role="alert">
              <h3 className="font-semibold">تنبيهات التشغيل</h3>
              <ul className="mt-2 grid gap-2">
                {overview.alerts.map(alert => <li key={alert.code} className={alert.severity === "critical" ? "font-semibold text-red-800" : "text-amber-900"}>{alertLabels[alert.code] ?? alert.code}</li>)}
              </ul>
            </div>
          )}
        </section>

        <section aria-labelledby="orders" className={cardStyle}>
          <h2 id="orders" className="mb-3 text-lg font-semibold">الطلبات حسب الحالة</h2>
          {overview.orders.byStatus.length === 0 ? <p>لا توجد طلبات بعد.</p> : (
            <ul className="grid gap-2">
              {overview.orders.byStatus.map((row) => (
                <li key={row.status} className="flex justify-between gap-3">
                  <span>{orderStatusLabels[row.status] ?? row.status}</span>
                  <span className="font-semibold">{number.format(row.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="sales" className={cardStyle}>
        <h2 id="sales" className="mb-3 text-lg font-semibold">آخر 30 يومًا</h2>
        {overview.orders.days.length === 0 ? <p>لا توجد طلبات في آخر 30 يومًا.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-200"><th className="p-2">اليوم</th><th className="p-2">العملة</th><th className="p-2">الطلبات</th><th className="p-2">المبيعات المكتملة</th></tr>
              </thead>
              <tbody>
                {overview.orders.days.slice().reverse().map((day) => (
                  <tr key={day.date + day.currency} className="border-b border-slate-100">
                    <td className="p-2"><bdi>{day.date}</bdi></td>
                    <td className="p-2">{day.currency}</td>
                    <td className="p-2">{number.format(day.orders)}</td>
                    <td className="p-2"><bdi>{day.sales}</bdi></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="actions" className={cardStyle}>
        <h2 id="actions" className="mb-3 text-lg font-semibold">آخر إجراءات الإدارة</h2>
        {overview.recentActions.length === 0 ? <p>لا توجد إجراءات بعد.</p> : (
          <ul className="grid gap-2">
            {overview.recentActions.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2">
                <span>{actionLabels[entry.action] ?? entry.action} · <bdi>{entry.targetType} #{entry.targetId}</bdi></span>
                <span className="text-sm text-slate-600">{entry.admin.name} · {formatDate(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
