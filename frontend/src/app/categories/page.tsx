import { Suspense } from "react";
import { CategoriesCatalogue, Loading, Storefront } from "@/components/storefront/Catalogue";

export default function Page() {
  return <Suspense fallback={<Storefront><Loading /></Storefront>}><CategoriesCatalogue /></Suspense>;
}
