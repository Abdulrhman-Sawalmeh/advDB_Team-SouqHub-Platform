"use client";

import Link from "next/link";
import { AddToCart } from "./CartControls";
import { SessionLinks } from "@/components/SessionLinks";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

type Store = { id: number; name: string; slug: string; description: string | null; logoUrl: string | null; contactEmail: string | null; contactPhone: string | null; currency: string };
type Product = { id: string; title: string; description: string | null; imageUrl: string | null; category: string; price: string; stockQty: number; storeId: number; store: Pick<Store, "id" | "name" | "slug" | "currency"> };
type Page<T> = { items: T[]; page: number; pageSize: number; hasMore: boolean };
type Result<T> = { key: string; data: T } | { key: string; error: string };

const panel = "sh-panel rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const action = "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:border-teal-600 hover:text-teal-800";
const primary = "sh-primary inline-flex items-center justify-center rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white hover:bg-teal-800";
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
          throw new Error(response.status === 404 ? "هذا العنصر غير متاح حاليًا." : response.status === 400 ? "الرابط أو خيارات التصفح غير صالحة." : response.status === 503 && path.startsWith("/search?") ? "محرك البحث غير متاح مؤقتًا. يمكنك إعادة المحاولة أو تصفّح الكتالوج العادي." : "تعذّر تحميل الكتالوج. حاول مرة أخرى.");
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
  return <div role="status" className={panel + " text-slate-600"}><span>جارٍ تحميل البيانات…</span><div aria-hidden="true" className={"sh-skeleton"}><i/><i/><i/></div></div>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={panel + " text-slate-600"}>{children}</p>;
}

function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className={panel + " space-y-3"}><p className="text-red-800">{message}</p><button className={action} onClick={retry}>إعادة المحاولة</button></div>;
}

const navigation = [{ href: "/", label: "الرئيسية" }, { href: "/products", label: "المنتجات" }, { href: "/stores", label: "المتاجر" }, { href: "/categories", label: "التصنيفات" }, { href: "/cart", label: "السلة" }, { href: "/customer/orders", label: "طلباتي" }];
// Shown in the header only to signed-out users and customers; merchants and admins get their own area link.
const ordersLink = navigation[navigation.length - 1];

export function Storefront({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const navLink = ({ href, label }: { href: string; label: string }) => { const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"); return <Link key={href} href={href} aria-current={active ? (pathname === href ? "page" : "location") : undefined} className={"sh-navLink"}>{label}</Link>; };
  return (
    <div dir="rtl" lang="ar" className={"sh-shell" + " min-h-screen bg-slate-50 text-slate-900"}>
      <header className={"sh-header" + " sticky top-0 z-20 border-b border-slate-200 bg-white"}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <Link href="/" className="sh-brand text-2xl font-extrabold text-teal-800" dir="ltr"><span className="sh-brandMark" aria-hidden="true"><BagIcon/></span>SouqHub<span className="sh-brandDot">.</span></Link>
          <nav aria-label="التنقل الرئيسي" className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-semibold">
            {navigation.filter(item => item !== ordersLink).map(navLink)}
            <SessionLinks variant="header" actionClass={action} primaryClass={primary} customerLink={navLink(ordersLink)} />
          </nav>
        </div>
      </header>
      <main key={pathname} className={"sh-enter" + " mx-auto max-w-6xl space-y-9 px-5 py-9"}>{children}</main>
      <footer className="sh-footer mx-auto mt-8 max-w-6xl border-t border-slate-200 px-5 py-7 text-sm text-slate-600"><div><strong dir="ltr">SouqHub</strong><p>منصة التسوق متعددة المتاجر</p></div><nav aria-label="روابط التذييل">{navigation.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}</nav></footer>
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

function BagIcon() {
  return <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 17h28l4 25H6z"/><path d="M17 20v-8a7 7 0 0 1 14 0v8"/></svg>;
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>;
}

function ProductArt({ category }: { category: string }) {
  const name = category.toLowerCase();
  const electronic = /electronics|إلكترون|الكترون/.test(name);
  const accessory = /accessor|اكسسوار|إكسسوار/.test(name);
  return <div className={"sh-productArt " + (electronic ? "sh-artTech" : accessory ? "sh-artAccessory" : "sh-artDefault")} aria-hidden="true">
    <span className="sh-artSymbol">{electronic ? <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="32" height="24" rx="3"/><path d="M24 32v8M16 40h16"/></svg> : accessory ? <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="15" width="30" height="27" rx="5"/><path d="M17 15v-4a7 7 0 0 1 14 0v4M9 25h30"/></svg> : <BagIcon/>}</span>
    <small>صورة غير متوفرة</small>
  </div>;
}

function Media({ src, alt, fallback, className }: { src: string; alt: string; fallback: ReactNode; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  // Merchant URLs are validated on the API; remote files are fetched by the browser only.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} onError={() => setFailed(true)} referrerPolicy="no-referrer" loading="lazy" className={className}/>;
}

function ProductPhoto({ product }: { product: Product }) {
  const fallback = <ProductArt category={product.category}/>;
  return product.imageUrl ? <Media key={product.imageUrl} src={product.imageUrl} alt={product.title} fallback={fallback} className="h-52 w-full rounded-xl object-contain"/> : fallback;
}

function ProductCard({ product }: { product: Product }) {
  return <article className={panel + " " + "sh-card" + " flex min-w-0 flex-col gap-3"}>
    <ProductPhoto product={product}/>
    <span className="sh-categoryTag" dir="auto">{product.category}</span>
    <Link href={url("/products/detail", { id: product.id })} className="break-words text-lg font-bold hover:text-teal-700" dir="auto">{product.title}</Link>
    <Link href={url("/stores/detail", { id: product.storeId })} className="break-words text-sm text-slate-600 hover:underline" dir="auto">{product.store.name}</Link>
    <div className="sh-priceRow"><p dir="ltr" className="text-right text-xl font-bold tabular-nums">{product.price} <small>{product.store.currency}</small></p><Stock qty={product.stockQty}/></div>
    <Link href={url("/products/detail", { id: product.id })} className={primary + " mt-auto w-full"}>تفاصيل المنتج <span aria-hidden="true" className="mr-2">←</span></Link>
  </article>;
}

function StoreCard({ store }: { store: Store }) {
  return <article className={panel + " " + "sh-card" + " flex min-w-0 flex-col gap-3"}>
    <div aria-hidden="true" className={"sh-storeArt" + " grid h-16 w-16 place-items-center rounded-xl bg-teal-100 text-2xl font-bold text-teal-800"}>{store.name.slice(0, 1)}</div>
    <h3 dir="auto" className="break-words text-lg font-bold">{store.name}</h3>
    {store.description && <p dir="auto" className="line-clamp-3 break-words text-sm text-slate-600">{store.description}</p>}
    <Link href={url("/stores/detail", { id: store.id })} className={primary + " mt-auto w-full"}>زيارة المتجر <span aria-hidden="true" className="mr-2">←</span></Link>
  </article>;
}

function ProductList({ storeId, category, page = 1, preview = false, pagePath = "/products" }: { storeId?: string; category?: string; page?: number; preview?: boolean; pagePath?: string }) {
  const { result, retry } = useCatalog<Page<Product>>(url("/products", { storeId, category, page, pageSize: preview ? 8 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  const data = result.data;
  const pageHref = (next: number) => pagePath === "/stores/detail" ? url(pagePath, { id: storeId, page: next, category }) : url(pagePath, { storeId, category, page: next });
  return <div className="space-y-5">
    {data.items.length ? <div className={"sh-grid" + " grid gap-5 sm:grid-cols-2 lg:grid-cols-3"}>{data.items.map(product => <ProductCard key={product.id} product={product} />)}</div> : <Empty>لا توجد منتجات متاحة ضمن هذه الخيارات.</Empty>}
    {!preview && <Pager page={page} hasMore={data.hasMore} href={pageHref} />}
  </div>;
}

function StoreList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<Store>>(url("/stores", { page, pageSize: preview ? 4 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className={"sh-grid" + " grid gap-5 sm:grid-cols-2 lg:grid-cols-3"}>{result.data.items.map(store => <StoreCard key={store.id} store={store} />)}</div> : <Empty>لا توجد متاجر معتمدة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/stores", { page: next })} />}
  </div>;
}

function CategoryList({ page = 1, preview = false }: { page?: number; preview?: boolean }) {
  const { result, retry } = useCatalog<Page<string>>(url("/categories", { page, pageSize: preview ? 12 : 24 }));
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorState message={result.error} retry={retry} />;
  return <div className="space-y-5">
    {result.data.items.length ? <div className={"sh-grid" + " grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}>{result.data.items.map(category => <Link key={category} href={url("/products", { category })} className={"sh-category" + " flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4"}><span aria-hidden="true" className={"sh-categoryIcon"}>▦</span><span dir="auto" className="min-w-0 flex-1 break-words font-semibold">{category}</span><span aria-hidden="true">←</span></Link>)}</div> : <Empty>لا توجد تصنيفات متاحة حاليًا.</Empty>}
    {!preview && <Pager page={page} hasMore={result.data.hasMore} href={next => url("/categories", { page: next })} />}
  </div>;
}

export function HomeCatalogue() {
  return <Storefront>
    <section className={"sh-hero" + " relative grid items-center gap-6 overflow-hidden rounded-3xl bg-teal-950 px-7 py-10 text-white md:grid-cols-[1.35fr_1fr] sm:px-12 sm:py-14"}><div className="relative z-10">
      <p className="mb-3 text-sm font-semibold text-teal-200">تسوّق من متاجر متعددة في مكان واحد</p>
      <h1 className="max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">اكتشف ما تبحث عنه في SouqHub</h1>
      <p className="my-6 max-w-lg text-teal-100">تصفّح المنتجات والتصنيفات والمتاجر المعتمدة، وتعرّف على الأسعار وتوفر المخزون.</p>
      <form action="/products" className="sh-homeSearch"><label className="sr-only" htmlFor="sh-home-query">ابحث عن منتج</label><SearchIcon/><input id="sh-home-query" name="q" type="search" maxLength={200} placeholder="ابحث عن منتج أو متجر..." dir="auto"/><button type="submit" className={primary}>بحث</button></form>
      <div className="flex flex-wrap gap-3"><Link className={primary} href="/products">تصفّح المنتجات ←</Link><Link className={action} href="/stores">استكشف المتاجر</Link></div></div>
      <div className={"sh-heroArt" + " relative grid min-h-60 place-items-center"} aria-hidden="true"><div className={"sh-orbit"}/><div className={"sh-heroTile"}><svg viewBox="0 0 100 100" width="104" height="104" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 36h60l7 48H13z"/><path d="M37 42V29a13 13 0 0 1 26 0v13"/><path d="m39 63 8 8 15-17"/></svg><span>SouqHub</span></div><span className={"sh-heroChipTop"}>متاجر معتمدة</span><span className={"sh-heroChipBottom"}>تسوّق بسهولة</span></div>
    </section>
    <Section title="التصنيفات" href="/categories"><CategoryList preview /></Section>
    <Section title="منتجات من الكتالوج" href="/products"><ProductList preview /></Section>
    <Section title="المتاجر المعتمدة" href="/stores"><StoreList preview /></Section>
  </Storefront>;
}

type SearchFilters = { q?: string; category?: string; storeId?: string; currency?: string; minPrice?: string; maxPrice?: string; sort?: string };
const searchFields = ["q", "category", "storeId", "currency", "minPrice", "maxPrice", "sort"] as const;
const searchPageSize = 24;
const maxSearchPage = Math.floor(9999 / searchPageSize);
const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-teal-700";

function SearchForm({ filters }: { filters: SearchFilters }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [category, setCategory] = useState(filters.category ?? "");
  const [storeId, setStoreId] = useState(filters.storeId ?? "");
  const [advanced, setAdvanced] = useState(Boolean(filters.currency || filters.minPrice || filters.maxPrice));
  const categories = useCatalog<Page<string>>("/categories?page=1&pageSize=100");
  const stores = useCatalog<Page<Store>>("/stores?page=1&pageSize=100");
  const categoryItems = categories.result && "data" in categories.result ? categories.result.data.items : [];
  const storeItems = stores.result && "data" in stores.result ? stores.result.data.items : [];
  const completeCategories = categories.result && "data" in categories.result && !categories.result.data.hasMore;
  const completeStores = stores.result && "data" in stores.result && !stores.result.data.hasMore;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next: SearchFilters = {};
    for (const name of searchFields) {
      const value = String(form.get(name) ?? "").trim();
      if (value) next[name] = name === "currency" ? value.toUpperCase() : value;
    }
    if (next.minPrice !== undefined && next.maxPrice !== undefined && Number(next.minPrice) > Number(next.maxPrice)) {
      setAdvanced(true);
      setError("الحد الأدنى للسعر يجب ألا يتجاوز الحد الأعلى.");
      return;
    }
    setError("");
    router.push(url("/products", { ...next, search: 1 }));
  }
  return <form onSubmit={submit} className={panel + " sh-searchPanel"} aria-label="البحث وتصفية المنتجات">
    <div className="sh-searchTop"><label className="sh-searchInput"><span className="sr-only">كلمات البحث</span><SearchIcon/><input name="q" type="search" maxLength={200} defaultValue={filters.q ?? ""} placeholder="اسم المنتج أو التصنيف أو المتجر" dir="auto"/></label><button type="submit" className={primary}>بحث وتطبيق الفلاتر</button></div>
    <div className="sh-filterRow">
      <label className="sh-field">التصنيف
        {completeCategories ? <select className={fieldClass} name="category" value={category} onChange={e=>setCategory(e.target.value)}><option value="">كل التصنيفات</option>{category && !categoryItems.includes(category) && <option value={category}>{category}</option>}{categoryItems.map(item=><option key={item} value={item}>{item}</option>)}</select> :
          <><input className={fieldClass} name="category" list="sh-search-categories" maxLength={60} value={category} onChange={e=>setCategory(e.target.value)} placeholder="كل التصنيفات" dir="auto"/><datalist id="sh-search-categories">{categoryItems.map(item=><option key={item} value={item}/>)}</datalist></>}
      </label>
      <label className="sh-field">المتجر
        {completeStores ? <select className={fieldClass} name="storeId" value={storeId} onChange={e=>setStoreId(e.target.value)}><option value="">كل المتاجر</option>{storeId && !storeItems.some(item=>String(item.id)===storeId) && <option value={storeId}>المتجر رقم {storeId}</option>}{storeItems.map(item=><option key={item.id} value={String(item.id)}>{item.name}</option>)}</select> :
          <><input className={fieldClass} name="storeId" list="sh-search-stores" inputMode="numeric" pattern="[1-9][0-9]{0,9}" value={storeId} onChange={e=>setStoreId(e.target.value)} placeholder="رقم المتجر أو المقترحات" dir="ltr"/><datalist id="sh-search-stores">{storeItems.map(item=><option key={item.id} value={String(item.id)} label={item.name}/>)}</datalist></>}
      </label>
      <label className="sh-field">الترتيب
        <select className={fieldClass} name="sort" defaultValue={filters.sort ?? "relevance"}><option value="relevance">الأكثر صلة</option><option value="price_asc">السعر: الأقل أولًا</option><option value="price_desc">السعر: الأعلى أولًا</option><option value="title_asc">اسم المنتج</option></select>
      </label>
    </div>
    <div className="sh-filterActions"><button type="button" className={action} aria-expanded={advanced} aria-controls="sh-advanced" onClick={()=>setAdvanced(v=>!v)}>{advanced ? "− إخفاء الفلاتر المتقدمة" : "+ السعر والعملة"}</button><Link className="sh-reset" href="/products">مسح البحث والفلاتر</Link></div>
    <div id="sh-advanced" hidden={!advanced} className="sh-advanced" onInvalid={()=>setAdvanced(true)}>
      <div className="sh-filterRow">
        <label className="sh-field">العملة<input className={fieldClass + " uppercase"} name="currency" pattern="[A-Za-z]{3}" maxLength={3} defaultValue={filters.currency ?? ""} placeholder="USD / ILS / JOD" dir="ltr"/></label>
        <label className="sh-field">السعر من<input className={fieldClass} name="minPrice" inputMode="decimal" pattern="(?:0|[1-9][0-9]{0,7})(?:[.][0-9]{1,2})?" defaultValue={filters.minPrice ?? ""} placeholder="0.00" dir="ltr"/></label>
        <label className="sh-field">السعر إلى<input className={fieldClass} name="maxPrice" inputMode="decimal" pattern="(?:0|[1-9][0-9]{0,7})(?:[.][0-9]{1,2})?" defaultValue={filters.maxPrice ?? ""} placeholder="100.00" dir="ltr"/></label>
      </div>
      <p className="text-xs text-slate-600">حدد العملة لمقارنة الأسعار. دون تحديدها تتم المقارنة بالأرقام دون تحويل العملات.</p>
    </div>
    {(!completeCategories || !completeStores) && <p className="text-xs text-slate-600">تصفّح <Link className="underline" href="/categories">كل التصنيفات</Link> و<Link className="underline" href="/stores">كل المتاجر</Link> أو أدخل القيمة يدويًا إذا لم تظهر في المقترحات.</p>}
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </form>;
}

function SearchResults({ filters, page }: { filters: SearchFilters; page: number }) {
  const { result, retry } = useCatalog<Page<Product>>(url("/search", { ...filters, page, pageSize: searchPageSize }));
  if (!result) return <Loading/>;
  if ("error" in result) return <><ErrorState message={result.error} retry={retry}/><Link className={action} href="/products">التصفح العادي</Link></>;
  const data = result.data;
  return <section className="space-y-5" aria-label="نتائج البحث">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className={heading}>نتائج البحث</h2><p role="status" className="text-sm text-slate-600">{data.items.length} منتج في هذه الصفحة</p></div>
    {data.items.length ? <div className="sh-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.items.map(product => <ProductCard key={product.id} product={product}/>)}</div> : <Empty>لا توجد نتائج متاحة في هذه الصفحة. جرّب تغيير البحث أو الفلاتر.</Empty>}
    <Pager page={page} hasMore={data.hasMore && page < maxSearchPage} href={next => url("/products", { ...filters, search: 1, page: next })}/>
    {page === maxSearchPage && data.hasMore && <p className="text-sm text-slate-600">تم بلوغ حد نتائج البحث. ضيّق الفلاتر لرؤية نتائج أدق.</p>}
  </section>;
}

export function ProductsCatalogue() {
  const params = useSearchParams();
  const page = parsePage(params.get("page"));
  const filters: SearchFilters = {};
  for (const name of searchFields) {
    const value = params.get(name);
    if (value) filters[name] = value;
  }
  const searching = params.get("search") === "1" || Boolean(filters.q || filters.currency || filters.minPrice || filters.maxPrice || filters.sort);
  return <Storefront>
    <div className="sh-pageHeading"><p>الكتالوج / المنتجات</p><h1 className={heading}>اكتشف المنتجات</h1><span>ابحث وقارن بين المنتجات من المتاجر المعتمدة.</span></div>
    <SearchForm key={url("", filters)} filters={filters}/>
    {searching ? <SearchResults filters={filters} page={page}/> : <ProductList storeId={filters.storeId} category={filters.category} page={page}/>}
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
      <section className={panel + " " + "sh-enter" + " space-y-3"}>{result.data.store.logoUrl && <Media key={result.data.store.logoUrl} src={result.data.store.logoUrl} alt={result.data.store.name} fallback={null} className="h-24 w-24 rounded-xl object-contain"/>}<h1 className={heading} dir="auto">{result.data.store.name}</h1>{result.data.store.description && <p dir="auto" className="whitespace-pre-wrap break-words text-slate-600">{result.data.store.description}</p>}<p>عملة المتجر: {result.data.store.currency}</p>{result.data.store.contactEmail && <p>بريد التواصل: <bdi>{result.data.store.contactEmail}</bdi></p>}{result.data.store.contactPhone && <p>هاتف التواصل: <bdi>{result.data.store.contactPhone}</bdi></p>}</section>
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
    {!id ? <Empty>لم يتم تحديد منتج.</Empty> : !result ? <Loading /> : "error" in result ? <ErrorState message={result.error} retry={retry} /> : product && <article className={panel + " " + "sh-enter" + " " + "sh-detail" + " grid gap-8 p-6 md:grid-cols-2 md:p-10"}>
      <div className="sh-detailArt"><ProductPhoto product={product}/></div>
      <div className="flex flex-col justify-center gap-6">
        <Link href={url("/products", { category: product.category })} className="text-sm font-semibold text-teal-700" dir="auto">{product.category}</Link>
        <h1 className="break-words text-3xl font-bold" dir="auto">{product.title}</h1>
        {product.description && <p dir="auto" className="whitespace-pre-wrap break-words">{product.description}</p>}
        <p>المتجر: <Link href={url("/stores/detail", { id: product.storeId })} className="font-semibold text-teal-800 underline" dir="auto">{product.store.name}</Link></p>
        <p dir="ltr" className="text-right text-3xl font-bold tabular-nums">{product.price} {product.store.currency}</p>
        <Stock qty={product.stockQty} />
        <AddToCart key={product.id} product={product} />
        <Link className={primary} href={url("/stores/detail", { id: product.storeId })}>تصفّح منتجات المتجر ←</Link>
      </div>
    </article>}
  </Storefront>;
}
