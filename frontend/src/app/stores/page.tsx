import { Suspense } from "react";
import { StoresCatalogue, Loading, Storefront } from "@/components/storefront/Catalogue";

export default function Page() {
  return <Suspense fallback={<Storefront><Loading /></Storefront>}><StoresCatalogue /></Suspense>;
}
