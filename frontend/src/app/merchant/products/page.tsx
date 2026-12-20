"use client";

import Link from "next/link";
import { SessionLinks } from "@/components/SessionLinks";
import { useEffect, useState, type FormEvent } from "react";

type Store = {
  id: number;
  name: string;
  status: string;
};

type Product = {
  id: string;
  sku: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  category: string;
  price: string;
  stockQty: number;
  isActive: boolean;
};

type ProductPage = {
  products: Product[];
  page: number;
  hasMore: boolean;
};

const inputStyle = "rounded border p-2";
const buttonStyle = "rounded border px-3 py-2 disabled:opacity-50";
const primaryButtonStyle =
  "rounded bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50";

function requestError(status: number): string {
  switch (status) {
    case 400:
      return "راجع حقول المنتج. اختر تصنيفًا من القائمة، والسعر يقبل منزلتين عشريتين والكمية عدد صحيح.";
    case 401:
      return "انتهت الجلسة. سجّل دخولك مرة ثانية.";
    case 403:
      return "إدارة المنتجات متاحة لحسابات التجار.";
    case 404:
      return "المتجر أو المنتج غير متاح لحسابك.";
    case 409:
      return "تعذّر تنفيذ العملية. تأكد من اعتماد المتجر ومن أن رمز SKU فريد.";
    default:
      return "تعذّر الاتصال بخدمة المنتجات. حاول مرة ثانية.";
  }
}

function ProductForm({
  product,
  categories,
  disabled,
  onSave,
  onCancel,
}: {
  product?: Product;
  categories: string[] | null;
  disabled: boolean;
  onSave: (
    event: FormEvent<HTMLFormElement>,
    product?: Product,
  ) => Promise<void>;
  onCancel?: () => void;
}) {
  return (
    <form onSubmit={(event) => void onSave(event, product)}>
      <fieldset disabled={disabled} className="grid gap-3 rounded border p-4">
        <legend className="px-2 font-semibold">
          {product ? `تعديل ${product.title}` : "إضافة منتج"}
        </legend>

        <label className="grid gap-1">
          رمز المنتج (SKU)
          <input name="sku" defaultValue={product?.sku} maxLength={40}
            required className={inputStyle} />
        </label>

        <label className="grid gap-1">
          اسم المنتج
          <input name="title" defaultValue={product?.title} maxLength={200}
            required className={inputStyle} />
        </label>

        <label className="grid gap-1">وصف المنتج
          <textarea name="description" maxLength={4000} rows={3} defaultValue={product?.description ?? ""} className={inputStyle}/>
        </label>
        <label className="grid gap-1">رابط صورة المنتج (HTTPS)
          <input name="imageUrl" type="url" maxLength={2048} defaultValue={product?.imageUrl ?? ""} className={inputStyle} dir="ltr"/>
        </label>
        <label className="grid gap-1">
          التصنيف
          {/* Only active categories are accepted by the API (managed by the admin). */}
          {/* Remounts when the list arrives so defaultValue can select an option. */}
          <select key={categories ? "loaded" : "loading"} name="category"
            defaultValue={product?.category ?? ""}
            required disabled={!categories} className={inputStyle}>
            <option value="" disabled>
              {categories ? "اختر التصنيف" : "جارٍ تحميل التصنيفات…"}
            </option>
            {product && categories && !categories.includes(product.category) && (
              <option value={product.category}>{product.category}</option>
            )}
            {categories?.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>

        <label className="grid gap-1">
          السعر
          <input name="price" inputMode="decimal" dir="ltr"
            defaultValue={product?.price}
            pattern="(0|[1-9][0-9]{0,7})([.][0-9]{1,2})?"
            required className={inputStyle} />
        </label>

        <label className="grid gap-1">
          الكمية بالمخزون
          <input name="stockQty" type="number" min={0} max={2147483647}
            step={1} defaultValue={product?.stockQty ?? 0}
            required className={inputStyle} />
        </label>

        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryButtonStyle}>
            {disabled ? "جارٍ الحفظ…" : product ? "حفظ التعديل" : "إضافة المنتج"}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} className={buttonStyle}>
              إلغاء
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

function StoreProducts({ storeId }: { storeId: number }) {
  const [page, setPage] = useState(1);
  const [listing, setListing] = useState<ProductPage | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Product | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");

  const [categories, setCategories] = useState<string[] | null>(null);
  const [categoryError, setCategoryError] = useState("");

  const productsUrl = `/api/merchant/stores/${storeId}/products`;

  useEffect(() => {
    const controller = new AbortController();

    async function loadCategories() {
      try {
        const response = await fetch("/api/categories", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load categories.");
        const data: { categories: string[] } = await response.json();
        setCategories(data.categories);
      } catch {
        if (!controller.signal.aborted) {
          setCategoryError("تعذّر تحميل قائمة التصنيفات. حدّث الصفحة وحاول مرة ثانية.");
        }
      }
    }

    void loadCategories();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadProducts() {
      try {
        const response = await fetch(`${productsUrl}?page=${page}`, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(requestError(response.status));
        }

        const data: ProductPage = await response.json();
        if (!controller.signal.aborted) {
          setListing(data);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : requestError(500));
        }
      }
    }

    void loadProducts();
    return () => controller.abort();
  }, [productsUrl, page, revision]);

  function reload(nextPage = page) {
    setListing(null);
    setLoadError("");
    setPage(nextPage);
    setRevision((value) => value + 1);
  }

  async function saveProduct(
    changes: Partial<Omit<Product, "id">>,
    productId?: string,
  ) {
    setIsSaving(true);
    setMessage("");

    try {
      const response = await fetch(
        productId ? `${productsUrl}/${productId}` : productsUrl,
        {
          method: productId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(changes),
        },
      );

      if (!response.ok) {
        throw new Error(requestError(response.status));
      }

      setMessage(productId ? "تم حفظ تغييرات المنتج." : "تمت إضافة المنتج.");
      reload();
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : requestError(500));
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSave(
    event: FormEvent<HTMLFormElement>,
    product?: Product,
  ) {
    event.preventDefault();

    const form = event.currentTarget;
    const fields = new FormData(form);
    const values = {
      sku: String(fields.get("sku")).trim(),
      title: String(fields.get("title")).trim(),
      description: String(fields.get("description")).trim() || null,
      imageUrl: String(fields.get("imageUrl")).trim() || null,
      category: String(fields.get("category")).trim(),
      price: String(fields.get("price")).trim(),
      stockQty: Number(fields.get("stockQty")),
    };

    const changes = product
      ? Object.fromEntries(
          Object.entries(values).filter(
            ([field, value]) => product[field as keyof typeof values] !== value,
          ),
        )
      : values;

    if (Object.keys(changes).length === 0) {
      setMessage("ما في تغييرات للحفظ.");
      return;
    }

    if (await saveProduct(changes, product?.id)) {
      form.reset();
      setEditing(null);
    }
  }

  return (
    <div className="grid gap-5">
      {categoryError && <p role="alert">{categoryError}</p>}
      <ProductForm categories={categories} disabled={isSaving} onSave={handleSave} />

      {editing && (
        <ProductForm key={editing.id} product={editing} categories={categories}
          disabled={isSaving} onSave={handleSave}
          onCancel={() => setEditing(null)} />
      )}

      <p role="status">{message || loadError}</p>

      {!listing && !loadError && <p>جارٍ تحميل المنتجات…</p>}
      {loadError && (
        <button type="button" onClick={() => reload()} className={buttonStyle}>
          إعادة المحاولة
        </button>
      )}
      {listing?.products.length === 0 && <p>ما في منتجات بهاي الصفحة.</p>}

      {listing?.products.map((product) => (
        <article key={product.id} className="grid gap-2 rounded border p-4">
          <h2 className="font-semibold">{product.title}</h2>
          <p>رمز المنتج <bdi>{product.sku}</bdi> · {product.category}</p>
          <p>السعر {product.price} · المخزون {product.stockQty}</p>
          <p>{product.isActive ? "ظاهر في الكتالوج" : "مخفي من الكتالوج"}</p>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonStyle} disabled={isSaving}
              onClick={() => setEditing(product)}>
              تعديل المنتج
            </button>
            <button type="button" className={buttonStyle} disabled={isSaving}
              onClick={() => {
                void saveProduct({ isActive: !product.isActive }, product.id);
              }}>
              {product.isActive ? "إخفاء المنتج" : "إظهار المنتج"}
            </button>
          </div>
        </article>
      ))}

      {listing && (page > 1 || listing.hasMore) && (
        <nav aria-label="صفحات المنتجات" className="flex items-center gap-3">
          <button type="button" className={buttonStyle}
            disabled={page === 1 || isSaving} onClick={() => reload(page - 1)}>
            السابقة
          </button>
          <span>صفحة {page}</span>
          <button type="button" className={buttonStyle}
            disabled={!listing.hasMore || page === 10000 || isSaving}
            onClick={() => reload(page + 1)}>
            التالية
          </button>
        </nav>
      )}
    </div>
  );
}

export default function MerchantProductsPage() {
  const [stores, setStores] = useState<Store[] | null>(null);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadStores() {
      try {
        const response = await fetch("/api/merchant/stores", {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(requestError(response.status));
        }

        const data: { stores: Store[] } = await response.json();
        const approvedStores = data.stores.filter(
          (store) => store.status === "APPROVED",
        );

        if (!controller.signal.aborted) {
          setStores(approvedStores);
          setStoreId(approvedStores[0]?.id ?? null);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : requestError(500));
        }
      }
    }

    void loadStores();
    return () => controller.abort();
  }, []);

  return (
    <main dir="rtl" className="mx-auto grid max-w-2xl gap-5 p-6">
      <h1 className="text-2xl font-bold">إدارة المنتجات والمخزون</h1>

      <nav className="flex flex-wrap gap-4">
        <Link href="/merchant/settings" className="underline">إعدادات المتجر</Link>
        <SessionLinks variant="inline" />
      </nav>

      {message && <p role="status">{message}</p>}
      {!stores && !message && <p>جارٍ تحميل المتاجر…</p>}
      {stores?.length === 0 && <p>إدارة المنتجات متاحة بعد اعتماد متجرك.</p>}

      {stores && storeId !== null && (
        <>
          <label className="grid gap-1">
            المتجر
            <select value={storeId} className={inputStyle}
              onChange={(event) => setStoreId(Number(event.target.value))}>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>{store.name}</option>
              ))}
            </select>
          </label>
          <StoreProducts key={storeId} storeId={storeId} />
        </>
      )}
    </main>
  );
}