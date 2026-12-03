import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // PDF page rendering (WebAssembly) and image resizing run as plain Node packages, not bundled
  serverExternalPackages: ["mupdf", "sharp"],
  // HDFC's own RTGS / NEFT form, filled by the RTGS route: shipped with the server code
  outputFileTracingIncludes: { "/api/payments/rtgs/pdf": ["./assets/hdfc-rtgs-neft.pdf"] },
  partialPrefetching: true,
  // the site may not be shown inside another site (clickjacking), and browsers must not guess file types or leak the full address to other sites
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=()" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      ],
    }];
  },
  // the Digital Brain used to live at /ask: old links and bookmarks keep working
  async redirects() {
    return [
      { source: "/ask", destination: "/digital-brain", permanent: true },
      { source: "/ask/:path*", destination: "/digital-brain/:path*", permanent: true },
      // Plates and Stock check used to live under /stock: old links, bookmarks and links saved in past chats keep working
      { source: "/mill-mail", destination: "/mail/dispatch", permanent: true },
      { source: "/stock/check", destination: "/stock-check", permanent: true },
      { source: "/stock", destination: "/plates", permanent: true },
      { source: "/stock/:path*", destination: "/plates/:path*", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
