/**
 * The site may live under a folder of a shared host, such as http://host/jobfair-ai.
 * Next adds this prefix to its own links and redirects; plain fetch() calls, image
 * sources and full-page navigations need it added by hand through withBase().
 * Set NEXT_PUBLIC_BASE_PATH at build time (for example "/jobfair-ai"); empty means the root.
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

/** Prefixes a site-relative path ("/api/...", "/careers/x.jpg"). Other values pass through. */
export function withBase(path: string): string;
export function withBase(path: string | null | undefined): string | undefined;
export function withBase(path: string | null | undefined) {
  if (!path) return undefined;
  return path.startsWith("/") && !path.startsWith("//") ? `${BASE_PATH}${path}` : path;
}

/** Cookies stay inside this site's folder so other apps on the same host never receive them. */
export const COOKIE_PATH = BASE_PATH || "/";
