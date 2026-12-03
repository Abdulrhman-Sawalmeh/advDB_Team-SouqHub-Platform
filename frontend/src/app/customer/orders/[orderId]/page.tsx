import { Suspense } from "react";
import Link from "next/link";
import { OrderDetails } from "@/components/orders/Orders";
import { Loading, Storefront } from "@/components/storefront/Catalogue";

async function Details({ params }: Pick<PageProps<"/customer/orders/[orderId]">, "params">) {
  const { orderId } = await params;
  return <OrderDetails endpoint={"/api/orders/" + encodeURIComponent(orderId)} />;
}

export default function CustomerOrderPage({ params }: PageProps<"/customer/orders/[orderId]">) {
  return <Suspense fallback={<Loading />}><Storefront>
    <h1 className="text-3xl font-bold">تفاصيل الطلب</h1>
    <Link className="underline" href="/customer/orders">العودة إلى طلباتي</Link>
    <Details params={params} />
  </Storefront></Suspense>;
}
