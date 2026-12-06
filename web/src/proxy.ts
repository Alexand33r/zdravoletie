import createMiddleware from "next-intl/middleware";

import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Everything except the API rewrite, Next internals, the crawler files and files with an extension.
  matcher: ["/((?!api|_next|_vercel|robots\\.txt|sitemap\\.xml|.*\\..*).*)"],
};
