# Stage 2: storefront

The public Next.js pages consume the existing MySQL catalogue API through same-origin rewrites. No new dependencies, schema migrations or fake product images are added.

- / : storefront home with category, product and store previews
- /products : all products, with optional category, storeId and page query parameters
- /stores : approved store list
- /categories : public product categories
- /stores/detail?id=201 : approved store details and paginated products
- /products/detail?id=12019 : product details, current price, stock and store link

Product IDs remain strings, including in links. The store currency is displayed alongside the original decimal price string. Requests are read-only and no-store. Loading, empty, unavailable and retry states are explicit. Product descriptions/images are not in the shared schema. Checkout and cart actions are intentionally deferred until Stage 3; full-text Elasticsearch search and its price filters/sorting are next Stage 2 work.

## Local verification

With the backend and frontend dependencies installed, start MySQL and Redis, start the backend, and from the repository root run npm.cmd run dev --prefix frontend. Open http://localhost:3000.

Verify the home, stores, categories, product browsing, category links, store details and product details with published test products. Try pagination and missing product/store IDs. Hide a product, refresh its public detail and confirm it is unavailable. Restore the product afterward. Check that existing merchant and customer pages still work.

Stop the frontend development server before running npm.cmd run build --prefix frontend from the root. Check the build output before merging.

## Interaction polish

Product and store cards now open a native modal quick preview, fetching fresh detail data when opened. Full detail links remain available. Close with the close button, Escape, or backdrop click; keyboard focus returns to the trigger. Test keyboard Tab navigation, Escape, mobile layout, and reduced-motion settings. Confirm hidden products/suspended stores return an unavailable message if a stale card is opened. Page entry, card hover, category links and loading states use scoped CSS animations with reduced-motion support. No external animation packages or product images were added.
