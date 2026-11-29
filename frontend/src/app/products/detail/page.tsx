import { Suspense } from "react";
import { ProductDetail, Loading, Storefront } from "@/components/storefront/Catalogue";

export default function Page() {
  return <Suspense fallback={<Storefront><Loading /></Storefront>}><ProductDetail /></Suspense>;
}
