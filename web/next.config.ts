import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const API_URL = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

/**
 * Content security policy for production builds.
 *
 * What it protects against: script, style, font, image and connection sources
 * other than this site (an injected <script src> from another origin, data
 * sent to another host, plugins, a rewritten <base>), forms posting elsewhere,
 * and the site being framed by another page.
 *
 * What it does not: an inline script injected into a page would still run.
 * Next's own inline scripts need 'unsafe-inline' unless each page carries a
 * per-request nonce, and a nonce makes every page render on request, which the
 * pages kept for five minutes (`revalidate`) cannot do. React's escaping of
 * what it renders is the defence there.
 *
 * Each source, from the code:
 * - script-src 'unsafe-inline': the inline scripts Next writes into every page.
 *   No 'unsafe-eval': nothing in a production build evaluates strings
 *   (three.js and @react-three/fiber included).
 * - style-src 'unsafe-inline': React style attributes, for example the chart
 *   and helix positions and motion's animations.
 * - img-src 'self': images and icons are files of this site and SVG drawn in
 *   the page; no data: or blob: image is created.
 * - font-src 'self': next/font/local serves the fonts from /_next/static.
 * - connect-src 'self': the browser reaches the API only through /api, which
 *   this site rewrites to it (see rewrites below).
 * - worker-src 'none': no worker is started. The CSV template and PDF
 *   downloads are blob: links, which no fetch directive governs.
 * - form-action 'self': the forms are handled in the browser, but one sent
 *   before the page has loaded goes to this site.
 *
 * Left out in development: `next dev` evaluates code for its hot reloading and
 * error overlay. The end-to-end tests run against a production build, so the
 * policy is tested in the form it ships. No upgrade-insecure-requests: those
 * tests serve plain http on localhost, and Vercel serves https only.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const PRODUCTION = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  // The outage end-to-end test builds a second copy of the site beside the one the other tests use.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  agentRules: false,
  reactStrictMode: true,
  async rewrites() {
    return {
      // A report link that names a scan is rendered on request; the plain report is pre-rendered.
      beforeFiles: [
        {
          source: "/:locale(en|bg)/report/:clientId",
          has: [{ type: "query" as const, key: "scan", value: "(?<scanId>[A-Za-z0-9_-]+)" }],
          destination: "/:locale/report/:clientId/scan/:scanId",
        },
      ],
      // The browser talks to the API through this same-origin path, so the API
      // address stays server-side and no CORS preflight is needed.
      afterFiles: [{ source: "/api/:path*", destination: `${API_URL}/:path*` }],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // No Strict-Transport-Security: Vercel sends it on every https answer.
          ...(PRODUCTION ? [{ key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY }] : []),
        ],
      },
    ];
  },
  experimental: {
    optimizePackageImports: ["radix-ui"],
  },
};

export default withNextIntl(nextConfig);
