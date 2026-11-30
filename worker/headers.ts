/**
 * The security headers, in one place. The build writes them into
 * `dist/_headers` for the static files (see `vite.config.ts`), and the Worker
 * puts them on every response it makes itself, because Cloudflare does not
 * apply `_headers` to those.
 */

/** Sent with everything: the game, the 404 page, share pages, cards. */
export const BASE: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // Nobody gets to put BatChot in a frame. frame-ancestors in the CSP says the
  // same thing to browsers that read it.
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "Cross-Origin-Opener-Policy": "same-origin"
}

const LOCKED = ["object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]

/**
 * The game is one file with everything inlined, so its only script is the
 * inline module, allowed by its hash. Fonts and images are inlined as data
 * URLs. Styles are allowed inline because the HUD sets style attributes.
 * The 404 page shares this policy: it has no script at all.
 */
export const gameCsp = (scriptHashes: ReadonlyArray<string>): string =>
  [
    "default-src 'self'",
    `script-src ${scriptHashes.map((hash) => `'sha256-${hash}'`).join(" ") || "'none'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'none'",
    ...LOCKED
  ].join("; ")

/** A share page: no script, one style block allowed by its hash, first-party fonts and images. */
export const pageCsp = (styleHash: string): string =>
  ["default-src 'none'", `style-src 'sha256-${styleHash}'`, "img-src 'self' data:", "font-src 'self'", ...LOCKED].join("; ")

/** Cards, redirects, errors and beacon replies: nothing in them should ever load anything. */
export const BARE_CSP = ["default-src 'none'", ...LOCKED].join("; ")

/** The `_headers` file for the static site. */
export const headersFile = (scriptHashes: ReadonlyArray<string>): string => {
  const all = { ...BASE, "Content-Security-Policy": gameCsp(scriptHashes) }
  return [
    "# Written by `pnpm build` from worker/headers.ts. Edit that, not this.",
    "/*",
    ...Object.entries(all).map(([name, value]) => `  ${name}: ${value}`),
    "/fonts/*",
    "  Cache-Control: public, max-age=604800",
    ""
  ].join("\n")
}
