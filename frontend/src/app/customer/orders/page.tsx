import { SessionLinks } from "@/components/SessionLinks";
import { OrderList } from "@/components/orders/Orders";
import { Storefront } from "@/components/storefront/Catalogue";

export default function CustomerOrdersPage() {
  return <Storefront>
    <h1 className="text-3xl font-bold">طلباتي</h1>
    <nav className="flex flex-wrap gap-4"><SessionLinks variant="inline" /></nav>
    <OrderList endpoint="/api/orders" />
  </Storefront>;
}
