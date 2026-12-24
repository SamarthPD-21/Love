import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Addresses that older links and cached daily surprises still carry
  async redirects() {
    return [
      { source: "/memories/:id", destination: "/scrapbook/:id", permanent: false },
      { source: "/voice-notes", destination: "/letters?tab=voice-notes", permanent: false },
      {
        source: "/scrapbook",
        has: [{ type: "query", key: "id", value: "(?<memory>[a-f0-9]{24})" }],
        destination: "/scrapbook/:memory",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // public/sw.js on the other address asks this file whether this site is up
      { source: "/up.txt", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
};

export default nextConfig;
