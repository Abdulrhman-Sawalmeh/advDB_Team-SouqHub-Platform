import { Suspense } from "react";
import { ProductsCatalogue, Loading, Storefront } from "@/components/storefront/Catalogue";

export default function Page() {
  return <Suspense fallback={<Storefront><Loading /></Storefront>}><ProductsCatalogue /></Suspense>;
}
