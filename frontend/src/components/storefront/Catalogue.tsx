"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./Catalogue.module.css";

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
  return <div role="status" className={panel + " text-slate-600"}><span>جارٍ تحميل البيانات…</span><div aria-hidden="true" className={styles.skeleton}><i/><i/><i/></div></div>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={panel + " text-slate-600"}>{children}</p>;
}

function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className={panel + " space-y-3"}><p className="text-red-800">{message}</p><button className={action} onClick={retry}>إعادة المحاولة</button></div>;
}

const navigation = [{ href: "/", label: "الرئيسية" }, { href: "/products", label: "المنتجات" }, { href: "/stores", label: "المتاجر" }, { href: "/categories", label: "التصنيفات" }];

export function Storefront({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div dir="rtl" lang="ar" className={styles.shell + " min-h-screen bg-slate-50 text-slate-900"}>
      <header className={styles.header + " border-b border-slate-200 bg-white"}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <Link href="/" className="text-2xl font-extrabold text-teal-800" dir="ltr">SouqHub</Link>
          <nav aria-label="التنقل الرئيسي" className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-semibold">
            {navigation.map(({ href, label }) => { const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"); return <Link key={href} href={href} aria-current={active ? (pathname === href ? "page" : "location") : undefined} className={styles.navLink}>{label}</Link>; })}
            <Link href="/merchant/login" className={action}>تسجيل الدخول</Link><Link href="/customer/register">إنشاء حساب</Link>
            <Link href="/merchant/register" className={primary}>افتح متجرك</Link>
          </nav>
        </div>
      </header>
      <main key={pathname} className={styles.enter + " mx-auto max-w-6xl space-y-9 px-5 py-9"}>{children}</main>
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

function PreviewDialog({ label, title, children }: { label: string; title: string; children: (close: () => void) => ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  function close() { dialog.current?.close(); }
  function show() {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    setOpen(true);
  }
  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" className={primary + " w-full"} onClick={show}>{label} <span aria-hidden="true" className="mr-2">←</span></button>
    <dialog ref={dialog} aria-labelledby={titleId} className={styles.dialog}
      onClose={() => { setOpen(false); trigger.current?.focus(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="space-y-5 p-5 sm:p-7">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <h2 id={titleId} className={heading}>{title}</h2>
          <button type="button" onClick={close} className={action} aria-label="إغلاق المعاينة">✕</button>
        </div>
        {open && children(close)}
      </div>
    </dialog>
  </>;
}

function ProductPreview({ id, close }: { id: string; close: () => void }) {
  const { result, retry } = useCatalog<{ product: Product }>("/products/" + encodeURIComponent(id));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  const product = result.data.product;
  return <div className="grid gap-5 sm:grid-cols-[1fr_1.4fr]">
    <div className={styles.productArt + " min-h-44"} aria-hidden="true"><span>◇</span></div>
    <div className="space-y-4">
      <p className="text-sm font-semibold text-teal-700" dir="auto">{product.category}</p>
      <h3 className="break-words text-2xl font-bold" dir="auto">{product.title}</h3>
      <p dir="auto" className="text-slate-600">{product.store.name}</p>
      <p dir="ltr" className="text-right text-2xl font-bold tabular-nums">{product.price} {product.store.currency}</p>
      <Stock qty={product.stockQty} />
      <div className="flex flex-wrap gap-2">
        <Link className={primary} href={url("/products/detail", { id: product.id })} onClick={close}>صفحة المنتج الكاملة</Link>
        <button type="button" className={action} onClick={close}>متابعة التسوق</button>
      </div>
    </div>
  </div>;
}

function StorePreview({ id, close }: { id: number; close: () => void }) {
  const { result, retry } = useCatalog<{ store: Store }>("/stores/" + id);
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  const store = result.data.store;
  return <div className="space-y-4">
    <div className={styles.storeArt} aria-hidden="true">{store.name.slice(0, 1)}</div>
    <h3 dir="auto" className="break-words text-2xl font-bold">{store.name}</h3>
    <p dir="auto" className="whitespace-pre-wrap break-words text-slate-600">{store.description || "لا يوجد وصف للمتجر."}</p>
    <p>عملة المتجر: {store.currency}</p>
    <Link className={primary} href={url("/stores/detail", { id: store.id })} onClick={close}>زيارة المتجر وتصفح منتجاته ←</Link>
  </div>;
}

function ProductCard({ product }: { product: Product }) {
  return <article className={panel + " " + styles.card + " flex min-w-0 flex-col gap-3"}>
    <div aria-hidden="true" className={styles.productArt}><span>◇</span></div>
    <span className="text-xs font-semibold text-teal-700" dir="auto">{product.category}</span>
    <Link href={url("/products/detail", { id: product.id })} className="break-words text-lg font-bold hover:text-teal-700" dir="auto">{product.title}</Link>
    <Link href={url("/stores/detail", { id: product.storeId })} className="break-words text-sm text-slate-600 hover:underline" dir="auto">{product.store.name}</Link>
    <p dir="ltr" className="text-right text-xl font-bold tabular-nums">{product.price} {product.store.currency}</p>
    <div><Stock qty={product.stockQty} /></div>
    <div className="mt-auto"><PreviewDialog label="تفاصيل المنتج" title="معاينة المنتج">{close => <ProductPreview id={product.id} close={close} />}</PreviewDialog></div>
  </article>;
}

function StoreCard({ store }: { store: Store }) {
  return <article className={panel + " " + styles.card + " flex min-w-0 flex-col gap-3"}>
    <div aria-hidden="true" className={styles.storeArt}>{store.name.slice(0, 1)}</div>
    <h3 dir="auto" className="break-words text-lg font-bold">{store.name}</h3>
    {store.description && <p dir="auto" className="line-clamp-3 break-words text-sm text-slate-600">{store.description}</p>}
    <div className="mt-auto"><PreviewDialog label="استكشف المتجر" title="معاينة المتجر">{close => <StorePreview id={store.id} close={close} />}</PreviewDialog></div>
  </article>;
}

function ProductList({ storeId, category, page = 1, preview = false, pagePath = "/products" }: { storeId?: string; category?: string; page?: number; preview?: boolean; pagePath?: string }) {
  const { result, retry } = useCatalog<Page<Product>>(url("/products", { storeId, category, page, pageSize: preview ? 8 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  const data = result.data;
  const pageHref = (next: number) => pagePath === "/stores/detail" ? url(pagePath, { id: storeId, page: next, category }) : url(pagePath, { storeId, category, page: next });
  return <div className="space-y-5">
    {data.items.length ? <div className={styles.grid + " grid gap-5 sm:grid-cols-2 lg:grid-cols-3"}>{data.items.map(product => <ProductCard key={product.id} product={product} />)}</div> : <Empty>لا توجد منتجات متاحة ضمن هذه الخيارات.</Empty>}
    {!preview && <Pager page={page} hasMore={data.hasMore} href={pageHref} />}
  </div>;
}

function StoreList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<Store>>(url("/stores", { page, pageSize: preview ? 4 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className={styles.grid + " grid gap-5 sm:grid-cols-2 lg:grid-cols-3"}>{result.data.items.map(store => <StoreCard key={store.id} store={store} />)}</div> : <Empty>لا توجد متاجر معتمدة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/stores", { page: next })} />}
  </div>;
}

function CategoryList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<string>>(url("/categories", { page, pageSize: preview ? 12 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className={styles.grid + " grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}>{result.data.items.map(category => <Link key={category} href={url("/products", { category })} className={styles.category}><span aria-hidden="true" className={styles.categoryIcon}>▦</span><span dir="auto" className="min-w-0 flex-1 break-words font-semibold">{category}</span><span aria-hidden="true">←</span></Link>)}</div> : <Empty>لا توجد تصنيفات متاحة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/categories", { page: next })} />}
  </div>;
}

export function HomeCatalogue() {
  return <Storefront>
    <section className={styles.hero + " rounded-3xl px-7 py-10 text-white sm:px-12 sm:py-14"}><div className="relative z-10">
      <p className="mb-3 text-sm font-semibold text-teal-200">تسوّق من متاجر متعددة في مكان واحد</p>
      <h1 className="max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">اكتشف ما تبحث عنه في SouqHub</h1>
      <p className="my-6 max-w-lg text-teal-100">تصفّح المنتجات والتصنيفات والمتاجر المعتمدة، وتعرّف على الأسعار وتوفر المخزون.</p>
      <div className="flex flex-wrap gap-3"><Link className={primary} href="/products">تصفّح المنتجات ←</Link><Link className={action} href="/stores">استكشف المتاجر</Link></div></div>
      <div className={styles.heroArt} aria-hidden="true"><div className={styles.orbit}/><div className={styles.heroTile}><svg viewBox="0 0 100 100" width="104" height="104" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 36h60l7 48H13z"/><path d="M37 42V29a13 13 0 0 1 26 0v13"/><path d="m39 63 8 8 15-17"/></svg><span>SouqHub</span></div><span className={styles.heroChipTop}>متاجر معتمدة</span><span className={styles.heroChipBottom}>تسوّق بسهولة</span></div>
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
      <section className={panel + " " + styles.enter + " space-y-3"}><h1 className={heading} dir="auto">{result.data.store.name}</h1>{result.data.store.description && <p dir="auto" className="whitespace-pre-wrap break-words text-slate-600">{result.data.store.description}</p>}<p>عملة المتجر: {result.data.store.currency}</p></section>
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
    {!id ? <Empty>لم يتم تحديد منتج.</Empty> : !result ? <Loading /> : "error" in result ? <ErrorState message={result.error} retry={retry} /> : product && <article className={panel + " " + styles.enter + " grid gap-7 md:grid-cols-2"}>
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
