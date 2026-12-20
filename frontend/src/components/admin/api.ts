// Shared types, labels and request helper for the admin pages (UC-16 to UC-19).

export type StoreStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
export type UserRole = "CUSTOMER" | "MERCHANT" | "ADMIN";
export type UserStatus = "ACTIVE" | "SUSPENDED";

export type Page<T> = { items: T[]; page: number; pageSize: number; hasMore: boolean };

export const storeStatusLabels: Record<StoreStatus, string> = {
  PENDING: "بانتظار الموافقة",
  APPROVED: "معتمد",
  REJECTED: "مرفوض",
  SUSPENDED: "موقوف",
};

export const roleLabels: Record<UserRole, string> = {
  CUSTOMER: "زبون",
  MERCHANT: "تاجر",
  ADMIN: "مدير",
};

export const userStatusLabels: Record<UserStatus, string> = {
  ACTIVE: "نشط",
  SUSPENDED: "موقوف",
};

export const statusBadge: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-900",
  APPROVED: "bg-emerald-100 text-emerald-900",
  ACTIVE: "bg-emerald-100 text-emerald-900",
  REJECTED: "bg-slate-200 text-slate-800",
  SUSPENDED: "bg-red-100 text-red-900",
};

export const buttonStyle = "rounded border px-3 py-2 disabled:opacity-50";
export const primaryButtonStyle =
  "rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
export const dangerButtonStyle =
  "rounded bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-50";
export const inputStyle = "rounded border p-2";
export const cardStyle = "rounded-xl border border-slate-200 bg-white p-4";

const codeMessages: Record<string, string> = {
  SIGN_IN_REQUIRED: "انتهت الجلسة. سجّل دخولك مرة ثانية.",
  ACCOUNT_SUSPENDED: "هذا الحساب موقوف.",
  ROLE_REQUIRED: "هذه الصفحة متاحة لمدير المنصة فقط.",
  INVALID_INPUT: "راجع الحقول وحاول مرة ثانية.",
  INVALID_TRANSITION: "حالة المتجر تغيّرت. حدّث القائمة وحاول مرة ثانية.",
  STORE_NOT_FOUND: "المتجر غير موجود.",
  USER_NOT_FOUND: "المستخدم غير موجود.",
  SELF_CHANGE: "لا يمكنك تغيير حالة حسابك.",
  ADMIN_TARGET: "لا يمكن إيقاف حسابات المدراء من هنا.",
  CATEGORY_EXISTS: "يوجد تصنيف بهذا الاسم.",
  CATEGORY_NOT_FOUND: "التصنيف غير موجود.",
};

export type AdminError = { status: number; code?: string; message: string };
export type AdminResult<T> = { ok: true; data: T } | ({ ok: false } & AdminError);

export async function adminRequest<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<AdminResult<T>> {
  try {
    const response = await fetch(path, {
      method: init?.method ?? "GET",
      cache: "no-store",
      signal: init?.signal,
      headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (response.ok) return { ok: true, data: data as T };
    const code: string | undefined = data?.code;
    return {
      ok: false,
      status: response.status,
      code,
      message: (code && codeMessages[code]) || "تعذّر إكمال الطلب. حاول مرة ثانية.",
    };
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    return { ok: false, status: 0, message: "تعذّر الاتصال بالخادم. حاول مرة ثانية." };
  }
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" });
}
