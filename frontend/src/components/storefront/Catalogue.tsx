"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type Store = { id: number; name: string; slug: string; description: string | null; currency: string };
type Product = { id: string; title: string; category: string; price: string; stockQty: number; storeId: number; store: Omit<Store, "description"> };
type Page<T> = { items: T[]; page: number; pageSize: number; hasMore: boolean };
type Result<T> = { key: string; data: T } | { key: string; error: string };

const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const action = "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:border-teal-600 hover:text-teal-800";
const primary = "inline-flex items-center justify-center rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white hover:bg-teal-800";
const heading = "text-2xl font-bold tracking-tight text-slate-900";

function useCatalog<T>(path: string) {
  const [result, setResult] = useState<Result<T> | null>(null);
  const [revision, setRevision] = useState(0);
  const key = path + "|" + revision;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/catalog" + path, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "هذا العنصر غير متاح حاليًا." : response.status === 400 ? "الرابط أو خيارات التصفح غير صالحة." : "تعذّر تحميل الكتالوج. حاول مرة أخرى.");
        }
        const data: T = await response.json();
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "تعذّر الاتصال بالخادم." });
      }
    }
    void load();
    return () => controller.abort();
  }, [path, key]);
  return { result: result?.key === key ? result : null, retry: () => setRevision(n => n + 1) };
}

export function Loading() {
  return <p role="status" className={panel + " text-slate-600"}>جارٍ تحميل البيانات…</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={panel + " text-slate-600"}>{children}</p>;
}

function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className={panel + " space-y-3"}><p className="text-red-800">{message}</p><button className={action} onClick={retry}>إعادة المحاولة</button></div>;
}

export function Storefront({ children }: { children: ReactNode }) {
  return (
    <div dir="rtl" lang="ar" className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <Link href="/" className="text-2xl font-extrabold text-teal-800" dir="ltr">SouqHub</Link>
          <nav aria-label="التنقل الرئيسي" className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-semibold">
            <Link href="/">الرئيسية</Link><Link href="/products">المنتجات</Link><Link href="/stores">المتاجر</Link><Link href="/categories">التصنيفات</Link>
            <Link href="/merchant/login" className={action}>تسجيل الدخول</Link><Link href="/customer/register">إنشاء حساب</Link>
            <Link href="/merchant/register" className={primary}>افتح متجرك</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-9 px-5 py-9">{children}</main>
      <footer className="mx-auto mt-8 max-w-6xl border-t border-slate-200 px-5 py-7 text-sm text-slate-600">SouqHub · منصة التسوق متعددة المتاجر</footer>
    </div>
  );
}

function Section({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  return <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className={heading}>{title}</h2>{href && <Link href={href} className={action}>عرض الكل</Link>}</div>{children}</section>;
}

function url(path: string, values: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString();
  return suffix ? path + "?" + suffix : path;
}

function parsePage(raw: string | null) {
  if (!raw || !/^[1-9]\d{0,3}$|^10000$/.test(raw)) return 1;
  return Number(raw);
}

function Pager({ page, hasMore, href }: { page: number; hasMore: boolean; href: (page: number) => string }) {
  return <nav aria-label="صفحات النتائج" className="flex flex-wrap items-center justify-center gap-4">
    {page > 1 && <Link className={action} href={href(page - 1)}>السابق</Link>}
    <span>صفحة {page}</span>
    {hasMore && page < 10000 && <Link className={action} href={href(page + 1)}>التالي</Link>}
  </nav>;
}

function Stock({ qty }: { qty: number }) {
  return <span className={"inline-block rounded-full px-3 py-1 text-xs font-semibold " + (qty > 0 ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-700")}>{qty > 0 ? "متوفر · " + qty : "نفد المخزون"}</span>;
}

function ProductCard({ product }: { product: Product }) {
  return <article className={panel + " flex min-w-0 flex-col gap-3"}>
    <div aria-hidden="true" className="grid h-28 place-items-center rounded-xl bg-teal-50 text-3xl font-bold text-teal-700">◇</div>
    <span className="text-xs font-semibold text-teal-700" dir="auto">{product.category}</span>
    <Link href={url("/products/detail", { id: product.id })} className="break-words text-lg font-bold hover:text-teal-700" dir="auto">{product.title}</Link>
    <Link href={url("/stores/detail", { id: product.storeId })} className="break-words text-sm text-slate-600 hover:underline" dir="auto">{product.store.name}</Link>
    <p dir="ltr" className="text-right text-xl font-bold tabular-nums">{product.price} {product.store.currency}</p>
    <div><Stock qty={product.stockQty} /></div>
    <Link href={url("/products/detail", { id: product.id })} className={action + " mt-auto"}>تفاصيل المنتج</Link>
  </article>;
}

function StoreCard({ store }: { store: Store }) {
  return <article className={panel + " flex flex-col gap-3"}>
    <div aria-hidden="true" className="grid h-16 w-16 place-items-center rounded-2xl bg-teal-100 text-2xl font-bold text-teal-800">{store.name.slice(0, 1)}</div>
    <h3 dir="auto" className="break-words text-lg font-bold">{store.name}</h3>
    {store.description && <p dir="auto" className="line-clamp-3 break-words text-sm text-slate-600">{store.description}</p>}
    <Link href={url("/stores/detail", { id: store.id })} className={action + " mt-auto"}>زيارة المتجر</Link>
  </article>;
}

function ProductList({ storeId, category, page = 1, preview = false, pagePath = "/products" }: { storeId?: string; category?: string; page?: number; preview?: boolean; pagePath?: string }) {
  const { result, retry } = useCatalog<Page<Product>>(url("/products", { storeId, category, page, pageSize: preview ? 8 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  const data = result.data;
  const pageHref = (next: number) => pagePath === "/stores/detail" ? url(pagePath, { id: storeId, page: next, category }) : url(pagePath, { storeId, category, page: next });
  return <div className="space-y-5">
    {data.items.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{data.items.map(product => <ProductCard key={product.id} product={product} />)}</div> : <Empty>لا توجد منتجات متاحة ضمن هذه الخيارات.</Empty>}
    {!preview && <Pager page={page} hasMore={data.hasMore} href={pageHref} />}
  </div>;
}

function StoreList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<Store>>(url("/stores", { page, pageSize: preview ? 4 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{result.data.items.map(store => <StoreCard key={store.id} store={store} />)}</div> : <Empty>لا توجد متاجر معتمدة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/stores", { page: next })} />}
  </div>;
}

function CategoryList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<string>>(url("/categories", { page, pageSize: preview ? 12 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className="flex flex-wrap gap-3">{result.data.items.map(category => <Link key={category} href={url("/products", { category })} className={action} dir="auto">{category}</Link>)}</div> : <Empty>لا توجد تصنيفات متاحة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/categories", { page: next })} />}
  </div>;
}

export function HomeCatalogue() {
  return <Storefront>
    <section className="rounded-3xl bg-teal-950 px-7 py-12 text-white sm:px-12 sm:py-16">
      <p className="mb-3 text-sm font-semibold text-teal-200">تسوّق من متاجر متعددة في مكان واحد</p>
      <h1 className="max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">اكتشف ما تبحث عنه في SouqHub</h1>
      <p className="my-6 max-w-lg text-teal-100">تصفّح المنتجات والتصنيفات والمتاجر المعتمدة، وتعرّف على الأسعار وتوفر المخزون.</p>
      <div className="flex flex-wrap gap-3"><Link className={primary} href="/products">تصفّح المنتجات</Link><Link className={action} href="/stores">استكشف المتاجر</Link></div>
    </section>
    <Section title="التصنيفات" href="/categories"><CategoryList preview /></Section>
    <Section title="منتجات من الكتالوج" href="/products"><ProductList preview /></Section>
    <Section title="المتاجر المعتمدة" href="/stores"><StoreList preview /></Section>
  </Storefront>;
}

export function ProductsCatalogue() {
  const params = useSearchParams();
  const page = parsePage(params.get("page"));
  const category = params.get("category") || undefined;
  const storeId = params.get("storeId") || undefined;
  return <Storefront>
    <h1 className={heading}>المنتجات</h1>
    <div className={panel + " flex flex-wrap items-center gap-3"}>
      <span className="font-semibold">التصفح حسب:</span><Link className={action} href="/categories">التصنيف</Link><Link className={action} href="/stores">المتجر</Link>
      {category && <span className="rounded-lg bg-teal-50 p-2 text-sm" dir="auto">{category}</span>}
      {storeId && <span className="rounded-lg bg-teal-50 p-2 text-sm">المتجر رقم {storeId}</span>}
      {(category || storeId) && <Link className={action} href="/products">إزالة الفلاتر</Link>}
    </div>
    <ProductList storeId={storeId} category={category} page={page} />
  </Storefront>;
}

export function StoresCatalogue() {
  const params = useSearchParams();
  return <Storefront><h1 className={heading}>المتاجر المعتمدة</h1><StoreList page={parsePage(params.get("page"))} /></Storefront>;
}

export function CategoriesCatalogue() {
  const params = useSearchParams();
  return <Storefront><h1 className={heading}>التصنيفات</h1><CategoryList page={parsePage(params.get("page"))} /></Storefront>;
}

export function StoreDetail() {
  const params = useSearchParams();
  const id = params.get("id");
  const { result, retry } = useCatalog<{ store: Store }>(id ? "/stores/" + encodeURIComponent(id) : "");
  return <Storefront>
    <Link className={action} href="/stores">العودة إلى المتاجر</Link>
    {!id ? <Empty>لم يتم تحديد متجر.</Empty> : !result ? <Loading /> : "error" in result ? <ErrorState message={result.error} retry={retry} /> : <>
      <section className={panel + " space-y-3"}><h1 className={heading} dir="auto">{result.data.store.name}</h1>{result.data.store.description && <p dir="auto" className="whitespace-pre-wrap break-words text-slate-600">{result.data.store.description}</p>}<p>عملة المتجر: {result.data.store.currency}</p></section>
      <Section title="منتجات المتجر"><ProductList storeId={String(result.data.store.id)} page={parsePage(params.get("page"))} pagePath="/stores/detail" /></Section>
    </>}
  </Storefront>;
}

export function ProductDetail() {
  const params = useSearchParams();
  const id = params.get("id");
  const { result, retry } = useCatalog<{ product: Product }>(id ? "/products/" + encodeURIComponent(id) : "");
  const product = result && "data" in result ? result.data.product : null;
  return <Storefront>
    <Link className={action} href="/products">العودة إلى المنتجات</Link>
    {!id ? <Empty>لم يتم تحديد منتج.</Empty> : !result ? <Loading /> : "error" in result ? <ErrorState message={result.error} retry={retry} /> : product && <article className={panel + " grid gap-7 md:grid-cols-2"}>
      <div className="grid min-h-60 place-items-center rounded-2xl bg-teal-50 text-center text-teal-800"><div><div className="mb-3 text-5xl" aria-hidden="true">◇</div><p className="text-sm">لا تتوفر صورة للمنتج</p></div></div>
      <div className="space-y-5">
        <Link href={url("/products", { category: product.category })} className="text-sm font-semibold text-teal-700" dir="auto">{product.category}</Link>
        <h1 className="break-words text-3xl font-bold" dir="auto">{product.title}</h1>
        <p>المتجر: <Link href={url("/stores/detail", { id: product.storeId })} className="font-semibold text-teal-800 underline" dir="auto">{product.store.name}</Link></p>
        <p dir="ltr" className="text-right text-3xl font-bold tabular-nums">{product.price} {product.store.currency}</p>
        <Stock qty={product.stockQty} />
        <p className="text-sm text-slate-600">إضافة المنتجات إلى السلة ستتوفر عند اكتمال مرحلة السلة والشراء.</p>
        <Link className={action} href={url("/stores/detail", { id: product.storeId })}>تصفّح منتجات المتجر</Link>
      </div>
    </article>}
  </Storefront>;
}
