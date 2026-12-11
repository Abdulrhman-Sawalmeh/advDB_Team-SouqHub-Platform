import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  async rewrites() {
    return [
      {
        source: "/api/orders/:path*",
        destination: "http://localhost:4000/api/orders/:path*",
      },
      {
        source: "/api/cart/:path*",
        destination: "http://localhost:4000/api/cart/:path*",
      },
      {
        source: "/api/catalog/:path*",
        destination: "http://localhost:4000/api/catalog/:path*",
      },
      {
        source: "/api/stores/register",
        destination: "http://localhost:4000/api/stores/register",
      },
      {
        source: "/api/auth/:path*",
        destination: "http://localhost:4000/api/auth/:path*",
      },
      {
        source: "/api/merchant/stores/:path*",
        destination: "http://localhost:4000/api/merchant/stores/:path*",
      },
      {
        source: "/api/admin/:path*",
        destination: "http://localhost:4000/api/admin/:path*",
      },
      {
        source: "/api/categories",
        destination: "http://localhost:4000/api/categories",
      },
    ];
  },
};

export default nextConfig;