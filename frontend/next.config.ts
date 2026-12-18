import type { NextConfig } from "next";

const backendUrl = process.env.BACKEND_URL ?? "http://localhost:4000";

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
        destination: backendUrl + "/api/orders/:path*",
      },
      {
        source: "/api/cart/:path*",
        destination: backendUrl + "/api/cart/:path*",
      },
      {
        source: "/api/catalog/:path*",
        destination: backendUrl + "/api/catalog/:path*",
      },
      {
        source: "/api/stores/register",
        destination: backendUrl + "/api/stores/register",
      },
      {
        source: "/api/auth/:path*",
        destination: backendUrl + "/api/auth/:path*",
      },
      {
        source: "/api/merchant/stores/:path*",
        destination: backendUrl + "/api/merchant/stores/:path*",
      },
      {
        source: "/api/admin/:path*",
        destination: backendUrl + "/api/admin/:path*",
      },
      {
        source: "/api/categories",
        destination: backendUrl + "/api/categories",
      },
    ];
  },
};

export default nextConfig;