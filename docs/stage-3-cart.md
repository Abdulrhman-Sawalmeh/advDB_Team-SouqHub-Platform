# Stage 3 cart

The product detail page adds to a Redis-backed cart. The storefront navigation opens the cart at /cart. An anonymous cart uses an HTTP-only browser cookie. A signed-in customer sees a separate account cart and can return to the guest cart after signing out. Redis cart writes renew a 30-day retention period. The guest cookie lasts 30 days from creation.

Each cart belongs to one store. Adding a product from another store returns a conflict with the current cart revision. The shopper can keep the current cart or explicitly confirm a replacement. A confirmation for an older revision is rejected.

| Method | Path | Payload | Success |
| --- | --- | --- | --- |
| GET | /api/cart | | 200 with cart or null |
| POST | /api/cart/items | storeId, productId, quantity, optional replaceRevision | 204 |
| PATCH | /api/cart/items/:productId | quantity | 204 |
| DELETE | /api/cart/items/:productId | | 204 |

Product IDs are decimal strings. Quantities range from 1 to 99, subject to current inventory, with up to 50 distinct products per cart. MySQL supplies current prices, visibility and availability. An unavailable line remains removable. The subtotal is null until all cart lines are available. Cart operations do not reserve stock.

From backend, use the repository's TypeScript test runner:

    node --import tsx --test test/cartModel.test.ts

For an integration check, start MySQL, Redis and both application processes using the README. With two approved stores, add a product to the cart, reload /cart, change the quantity and remove the product. Add products from different stores and try both cancel and confirm. Sign in with a customer account and check that the account cart and guest cart are separate. Change a test product's price, stock or visibility and check that /cart reflects the current database values.
