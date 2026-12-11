"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog, type ConfirmRequest } from "@/components/admin/ConfirmDialog";
import {
  adminRequest, buttonStyle, cardStyle, dangerButtonStyle, formatDate, inputStyle, primaryButtonStyle,
  statusBadge, storeStatusLabels, type Page, type StoreStatus,
} from "@/components/admin/api";

type AdminStore = {
  id: number;
  name: string;
  description: string | null;
  status: StoreStatus;
  currency: string;
  createdAt: string;
  countryCode: string;
  owner: { id: number; name: string; email: string; status: string } | null;
  productCount: number;
  orderCount: number;
};

type Action = "approve" | "reject" | "suspend" | "reinstate";

const actions: Record<Action, { label: string; done: string; danger: boolean; explain: string }> = {
  approve: { label: "اعتماد", done: "تم اعتماد المتجر.", danger: false,
    explain: "سيظهر المتجر ومنتجاته في الواجهة والبحث، ويستطيع التاجر إدارة منتجاته." },
  reject: { label: "رفض", done: "تم رفض طلب المتجر.", danger: true,
    explain: "لن يظهر المتجر في الواجهة ولن يستطيع التاجر البيع. لا يمكن التراجع عن الرفض من هذه الصفحة." },
  suspend: { label: "إيقاف", done: "تم إيقاف المتجر.", danger: true,
    explain: "ستختفي منتجات المتجر من الواجهة والبحث فورًا، ولن يُقبل أي طلب جديد منه حتى إعادة تفعيله." },
  reinstate: { label: "إعادة التفعيل", done: "تمت إعادة تفعيل المتجر.", danger: false,
    explain: "سيعود المتجر ومنتجاته للظهور في الواجهة والبحث." },
};

const actionsFor: Record<StoreStatus, Action[]> = {
  PENDING: ["approve", "reject"],
  APPROVED: ["suspend"],
  SUSPENDED: ["reinstate"],
  REJECTED: [],
};

export default function AdminStoresPage() {
  const [status, setStatus] = useState<StoreStatus | "">("PENDING");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<Page<AdminStore> | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set("status", status);
    if (query) params.set("q", query);
    adminRequest<Page<AdminStore>>("/api/admin/stores?" + params, { signal: controller.signal })
      .then((result) => {
        if (result.ok) {
          setListing(result.data);
          setError("");
        } else setError(result.message);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [status, query, page, revision]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setStatus(String(fields.get("status")) as StoreStatus | "");
    setQuery(String(fields.get("q")).trim());
    setPage(1);
    setListing(null);
  }

  function ask(store: AdminStore, action: Action) {
    const info = actions[action];
    setMessage("");
    setConfirm({
      title: `${info.label} متجر «${store.name}»؟`,
      message: info.explain,
      confirmLabel: info.label,
      danger: info.danger,
      onConfirm: async () => {
        setBusy(true);
        const result = await adminRequest<{ storeId: number; status: StoreStatus }>(
          `/api/admin/stores/${store.id}/${action}`, { method: "PATCH" });
        setBusy(false);
        setConfirm(null);
        setMessage(result.ok ? info.done : result.message);
        setRevision((r) => r + 1);
      },
    });
  }

  return (
    <main className="grid gap-5">
      <h1 className="text-2xl font-bold">إدارة المتاجر</h1>

      <form onSubmit={applyFilters} className={`${cardStyle} flex flex-wrap items-end gap-3`}>
        <label className="grid gap-1">
          الحالة
          <select name="status" defaultValue={status} className={inputStyle}>
            <option value="">كل المتاجر</option>
            {(Object.keys(storeStatusLabels) as StoreStatus[]).map((value) => (
              <option key={value} value={value}>{storeStatusLabels[value]}</option>
            ))}
          </select>
        </label>
        <label className="grid flex-1 gap-1">
          اسم المتجر
          <input name="q" defaultValue={query} maxLength={120} className={inputStyle} placeholder="ابحث بالاسم" />
        </label>
        <button type="submit" className={primaryButtonStyle}>عرض</button>
      </form>

      <p role="status">{message}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!listing && !error && <p>جارٍ تحميل المتاجر…</p>}
      {listing?.items.length === 0 && (
        <p>{status === "PENDING" && !query ? "لا توجد طلبات متاجر بانتظار الموافقة." : "لا توجد متاجر مطابقة."}</p>
      )}

      <ul className="grid gap-3">
        {listing?.items.map((store) => (
          <li key={store.id} className={`${cardStyle} grid gap-3`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{store.name} <span className="text-sm text-slate-600">#{store.id}</span></h2>
                <p className="text-sm text-slate-600">
                  {store.owner ? <>{store.owner.name} · <bdi>{store.owner.email}</bdi></> : "بدون حساب تاجر"} · {store.countryCode} · {formatDate(store.createdAt)}
                </p>
              </div>
              <span className={`rounded px-2 py-1 text-sm ${statusBadge[store.status]}`}>{storeStatusLabels[store.status]}</span>
            </div>
            {store.description && <p className="text-slate-700">{store.description}</p>}
            <p className="text-sm">المنتجات: {store.productCount} · الطلبات: {store.orderCount} · العملة: {store.currency}</p>
            {actionsFor[store.status].length > 0 && (
              <div className="flex flex-wrap gap-2">
                {actionsFor[store.status].map((action) => (
                  <button key={action} type="button" onClick={() => ask(store, action)}
                    className={actions[action].danger ? dangerButtonStyle : primaryButtonStyle}>
                    {actions[action].label}
                  </button>
                ))}
              </div>
            )}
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
