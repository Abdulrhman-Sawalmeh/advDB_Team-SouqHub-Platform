# Stage 2: storefront

The public Next.js pages consume the MySQL catalogue and Elasticsearch-backed search API through same-origin rewrites. No new frontend dependencies or fake product images are added. The backend requires the search synchronization migration.

- / : storefront home with category, product and store previews
- /products : all products, with optional category, storeId and page query parameters; search form supports q, category, storeId, currency, minPrice, maxPrice, sort and page
- /stores : approved store list
- /categories : public product categories
- /stores/detail?id=201 : approved store details and paginated products
- /products/detail?id=12019 : product details, current price, stock and store link

Product IDs remain strings, including in links. The store currency is displayed alongside the original decimal price string. Requests are read-only and no-store. Loading, empty, unavailable and retry states are explicit. Product descriptions/images are not in the shared schema. Checkout and cart actions are intentionally deferred until Stage 3; full-text Elasticsearch search, price filters and sorting are available; see [search setup](elasticsearch.md).

## Local verification

With the backend and frontend dependencies installed, start MySQL and Redis, start the backend, and from the repository root run npm.cmd run dev --prefix frontend. Open http://localhost:3000.

Verify the home, stores, categories, product browsing, category links, store details and product details with published test products. Try pagination and missing product/store IDs. Hide a product, refresh its public detail and confirm it is unavailable. Restore the product afterward. Check that existing merchant and customer pages still work.

Stop the frontend development server before running npm.cmd run build --prefix frontend from the root. Check the build output before merging.

## Interaction polish

Product and store cards link directly to full detail pages, without modal previews. Styles are scoped with the sh- prefix in the already loaded global stylesheet; critical hero colors, product placeholders and layout also have Tailwind utility fallbacks. Page entry and result cards have short fade/slide animations, with reduced-motion support. Verify that the hero text is readable, links open full pages, navigation and browser Back work, card hover and page entry animations are visible, and mobile layout works. No external animation packages were added.
