import { Suspense } from "react";
import { StoreDetail, Loading, Storefront } from "@/components/storefront/Catalogue";

export default function Page() {
  return <Suspense fallback={<Storefront><Loading /></Storefront>}><StoreDetail /></Suspense>;
}
