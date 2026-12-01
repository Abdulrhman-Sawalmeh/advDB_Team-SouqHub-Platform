# Stage 3 cart

The product detail page adds to a Redis-backed cart. The storefront navigation opens the cart at /cart. An anonymous cart uses an HTTP-only browser cookie. At sign-in the guest cart merges into the customer cart when both use the same store or the customer cart is empty. The cart page offers an explicit replacement if the stores differ. If the merged quantities are unavailable, both carts are preserved and the customer can retry. Redis cart writes renew a 30-day retention period. The guest cookie lasts 30 days from creation.

Each cart belongs to one store. Adding a product from another store returns a conflict with the current cart revision. The shopper can keep the current cart or explicitly confirm a replacement. A confirmation for an older revision is rejected.

| Method | Path | Payload | Success |
| --- | --- | --- | --- |
| GET | /api/cart | | 200 with cart or null |
| POST | /api/cart/merge | optional accountRevision and guestRevision, required to replace a different-store cart | 204 |
| POST | /api/cart/items | storeId, productId, quantity, optional replaceRevision | 204 |
| PATCH | /api/cart/items/:productId | quantity | 204 |
| DELETE | /api/cart/items/:productId | | 204 |

Product IDs are decimal strings. Quantities range from 1 to 99, subject to current inventory, with up to 50 distinct products per cart. MySQL supplies current prices, visibility and availability. An unavailable line remains removable. The subtotal is null until all cart lines are available. Cart operations do not reserve stock.

From backend, use the repository's TypeScript test runner:

    node --import tsx --test test/cartModel.test.ts

For an integration check, start MySQL, Redis and both application processes using the README. With two approved stores, add a product to the cart, reload /cart, change the quantity and remove the product. Add products from different stores and try both cancel and confirm. Sign in with a customer account and check that eligible guest items merge into the account cart and that a conflicting guest cart requires confirmation. Change a test product's price, stock or visibility and check that /cart reflects the current database values.
