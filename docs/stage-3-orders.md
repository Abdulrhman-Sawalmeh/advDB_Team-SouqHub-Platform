# Stage 3 checkout and orders

## Setup

Follow the root README. Apply the Stage 3 migration after the earlier SQL migrations and then run Prisma generate. Use a local MySQL database and a Redis instance. The backend uses REDIS_URL from backend/.env for sessions and carts.

| Role | Page | API |
| --- | --- | --- |
| Guest or customer | /cart | GET /api/cart, POST /api/cart/merge, and cart item operations |
| Customer | /checkout | POST /api/orders/checkout |
| Customer | /customer/orders | GET /api/orders and GET /api/orders/:orderId |
| Customer | /customer/orders/:orderId | POST /api/orders/:orderId/cancel |
| Merchant | /merchant/orders | GET /api/merchant/stores/:storeId/orders and GET or PATCH /api/merchant/stores/:storeId/orders/:orderId |
| Merchant | /merchant/orders | GET /api/merchant/stores/:storeId/sales?start=YYYY-MM-DD&end=YYYY-MM-DD |

Order and product IDs are decimal strings. Lists return up to 20 results per page with hasMore. Customer endpoints use the signed-in account's order links. Merchant endpoints scope to both store ID and tenant ID.

## Checkout and status

Select an address saved to your customer account. The checkout request sends addressId, revision, total, and currency. The server checks the customer, address, current cart, approved store, visible products, price, and available stock. It writes the order, lines, shipping snapshot, and stock decrement in one database transaction. Checkout uses cash on delivery, with zero shipping fee and discount in this release. The checkout detail row identifies these orders as cash on delivery, so there is no captured payment before delivery.

A repeated request for the same account and cart revision returns the existing order ID. A successful commit clears that Redis revision, preserving any newer cart changes. If checkout returns a price or stock conflict, return to the cart and review the updated figures.

New checkout orders use pending → fulfilled → shipped → delivered. The merchant or buyer can cancel while pending. Cancellation restores stock in the same transaction and repeated cancellation cannot restore stock twice. Existing orders from the course dataset are visible to their merchant. Their checkout and inventory history is unavailable, so Stage 3 keeps those orders read-only.

## Sales report

The date range is inclusive, grouped by order creation day and currency. The report counts all orders, including cancelled orders, in daily order totals. Revenue sums order totals for paid and delivered orders. Currency rows stay separate. The API accepts up to 366 calendar days per request and uses parameterized SQL.

## Verification

From backend, run the repository test suites:

    node --import tsx --test test/*.test.ts

For integration verification, configure an isolated database named souqhub_stage3_test or souqhub_stage3_test_<suffix>, and set REDIS_URL to a local Redis URL with an explicit database number (for example redis://127.0.0.1:6379/15). Apply the course schema and migrations and start the API with the same environment. The integration suite seeds its own stores and accounts in that disposable database:

    node --env-file=.env --import tsx --test test/checkout.integration.ts

Then open the storefront and complete a customer order from product detail through checkout. Use a merchant account to move it through fulfillment, shipping, and delivery, then open the order again as the buyer.
