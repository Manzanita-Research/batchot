/**
 * The only code BatChot runs on a server:
 *
 *   /s/<code>          a page for one run, with the tags that make its link unfurl
 *   /card/<code>.png   the picture those tags point at
 *   POST /e            the game's anonymous beacons (see worker/events.ts)
 *
 * Everything else is the game itself, served straight from static files
 * without this Worker ever waking up.
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm"
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm"
import { decodeRun, encodeRun, headline, type Run, summary } from "../src/core/Share.ts"
import { cardSvg } from "./card.ts"
import { type Beacon, dataPoint, MAX_BODY, parseBeacon } from "./events.ts"
import bowlbyOne from "./fonts/bowlby-one.bin"
import bungee from "./fonts/bungee.bin"
import comicNeue from "./fonts/comic-neue-bold.bin"
import { BARE_CSP, BASE, pageCsp } from "./headers.ts"

/** The Workers rate-limiting binding. */
interface RateLimit {
  limit: (options: { key: string }) => Promise<{ success: boolean }>
}

export interface Env {
  readonly ASSETS: { fetch: (request: Request) => Promise<Response> }
  /** Card renders per visitor. Optional, so the Worker still runs without it. */
  readonly CARD_LIMIT?: RateLimit
  /** Beacons per visitor. */
  readonly EVENT_LIMIT?: RateLimit
  /** The Analytics Engine dataset beacons are written to. Without it they go to the log. */
  readonly EVENTS?: { writeDataPoint: (point: ReturnType<typeof dataPoint>) => void }
}

interface Context {
  waitUntil: (promise: Promise<unknown>) => void
}

let ready: Promise<void> | undefined
const fonts = [bowlbyOne, bungee, comicNeue].map((font) => new Uint8Array(font))

export const renderPng = async (run: Run): Promise<Uint8Array> => {
  ready ??= initWasm(resvgWasm)
  await ready
  const resvg = new Resvg(cardSvg(run), {
    font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Comic Neue" },
    fitTo: { mode: "width", value: 1200 }
  })
  const image = resvg.render()
  const png = image.asPng()
  image.free()
  resvg.free()
  return png
}

/** The share page's only style. The CSP allows exactly this text, by its hash. */
const STYLE = `
  @font-face { font-family: "Bungee"; font-weight: 400; font-display: swap; src: url("/fonts/bungee.woff2") format("woff2"); }
  @font-face { font-family: "Comic Neue"; font-weight: 700; font-display: swap; src: url("/fonts/comic-neue-700.woff2") format("woff2"); }
  html, body { margin: 0; min-height: 100%; background: #0b0218; color: #fff; font-family: "Comic Neue", "Comic Sans MS", sans-serif; font-weight: 700; }
  main { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; padding: 24px; box-sizing: border-box; }
  img { width: min(1200px, 100%); height: auto; border-radius: 18px; box-shadow: 0 0 0 4px #ff3fb4, 0 24px 80px rgba(255, 63, 180, 0.35); }
  a.play { font-family: "Bungee", sans-serif; font-size: clamp(20px, 3.4vw, 34px); color: #fff; text-decoration: none; background: #ff3fb4; padding: 16px 40px; border-radius: 999px; border: 4px solid #fff; box-shadow: 0 8px 0 #5a2bd6; transform: rotate(-2deg); }
  a.play:hover, a.play:focus-visible { background: #ff66c4; outline: none; }
  p { margin: 0; font-size: 20px; opacity: 0.8; text-align: center; }
`

const sha256 = async (text: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))
  return btoa(String.fromCharCode(...digest))
}
let styleHash: Promise<string> | undefined

/**
 * The page a shared link opens: the card, and a way into the game. Every
 * address on it starts at `origin`, the address it was asked for on, so a
 * preview deploy links to itself and prod links to prod.
 */
export const sharePage = (code: string, run: Run, origin: string): string => {
  const title = `BatChot: ${headline(run)}`
  const about = summary(run)
  const image = `${origin}/card/${code}.png`
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${about}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0b0218">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BatChot">
<meta property="og:url" content="${origin}/s/${code}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title} ${about}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>💅</text></svg>">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${STYLE}</style>
</head>
<body>
<main>
  <img src="/card/${code}.png" width="1200" height="630" alt="${title} ${about}">
  <a class="play" href="/">Beat this score</a>
  <p>BatChot: you are the chatbot now. Free in your browser.</p>
</main>
</body>
</html>`
}

/**
 * The same response with the security headers on. `csp` only fills in a policy
 * the response doesn't already have; null leaves it to the static files' own.
 */
const harden = (response: Response, csp: string | null = BARE_CSP): Response => {
  const out = new Response(response.body, response)
  for (const [name, value] of Object.entries(BASE)) out.headers.set(name, value)
  if (csp !== null && !out.headers.has("content-security-policy")) out.headers.set("content-security-policy", csp)
  return out
}

const reply = (body: BodyInit | null, status: number, headers: Record<string, string> = {}, csp?: string) =>
  harden(new Response(body, { status, headers }), csp)

const text = (body: string, status: number, headers: Record<string, string> = {}) =>
  reply(body, status, { "content-type": "text/plain; charset=utf-8", ...headers })

const redirect = (location: string, status: 301 | 302, headers: Record<string, string> = {}) =>
  reply(null, status, { location, ...headers })

const headOnly = (response: Response): Response => new Response(null, response)

/** Who to count a request against. Used to count, never stored. */
const visitor = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown"

/** The policy for the 404 page: no script, its own inline style, first-party fonts. */
const NOT_FOUND_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/**
 * Anything the Worker was woken for but doesn't own goes to the static files.
 * Cloudflare answers a miss there with `404.html`; if it ever hands back an
 * empty 404 instead, fetch the page and send it with the 404 status.
 */
const fromAssets = async (request: Request, env: Env, url: URL): Promise<Response> => {
  const response = await env.ASSETS.fetch(request)
  // A real file keeps the policy _headers gives it. Only the game knows its own script hash.
  if (response.status !== 404) return harden(response, null)
  if (response.headers.get("content-type")?.includes("text/html")) return harden(response, NOT_FOUND_CSP)
  const page = await env.ASSETS.fetch(new Request(`${url.origin}/404`)).catch(() => undefined)
  if (!page?.ok) return harden(response, NOT_FOUND_CSP)
  return reply(request.method === "HEAD" ? null : page.body, 404, { "content-type": "text/html; charset=utf-8" }, NOT_FOUND_CSP)
}

const share = async (request: Request, url: URL, code: string, slash: boolean): Promise<Response> => {
  const run = decodeRun(code)
  // A link nobody could have made goes to the game instead of an error.
  if (!run) return redirect(`${url.origin}/`, 302)
  // Leading zeros and the like decode to the same run. Send them to the one true link.
  const canonical = encodeRun(run)
  if (code !== canonical || slash) return redirect(`${url.origin}/s/${canonical}`, 301)
  styleHash ??= sha256(STYLE)
  const response = reply(sharePage(canonical, run, url.origin), 200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=3600",
    "x-robots-tag": "noindex"
  }, pageCsp(await styleHash))
  return request.method === "HEAD" ? headOnly(response) : response
}

const CARD_HEADERS = {
  "content-type": "image/png",
  "cache-control": "public, max-age=31536000, immutable",
  "x-robots-tag": "noindex"
}

/** The key a card is kept under: its one canonical address, no query string. */
export const cardKey = (origin: string, code: string) => new Request(`${origin}/card/${code}.png`, { method: "GET" })

const card = async (request: Request, env: Env, context: Context, url: URL, code: string): Promise<Response> => {
  const run = decodeRun(code)
  if (!run) return text("No such card.", 404)
  const canonical = encodeRun(run)
  if (code !== canonical) return redirect(`${url.origin}/card/${canonical}.png`, 301)

  // A card never changes, so each one is drawn once and kept at the edge.
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default
  const key = cardKey(url.origin, canonical)
  // The cache is a nicety. If it is unavailable, draw the card anyway.
  const kept = await cache?.match(key).catch(() => undefined)
  if (kept) return request.method === "HEAD" ? headOnly(harden(kept)) : harden(kept)
  // Asking whether a card exists never costs a drawing.
  if (request.method === "HEAD") return reply(null, 200, CARD_HEADERS)

  // Drawing is the expensive part. Past the limit, a visitor gets the game's
  // own preview picture instead of a fresh card.
  const allowed = await env.CARD_LIMIT?.limit({ key: visitor(request) }).catch(() => ({ success: true }))
  if (allowed && !allowed.success) return redirect(`${url.origin}/og.jpg`, 302, { "cache-control": "no-store" })

  const png = await renderPng(run)
  const response = reply(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, 200, CARD_HEADERS)
  if (cache) context.waitUntil(cache.put(key, response.clone()).catch(() => undefined))
  return response
}

/** Reads at most `most` bytes of a body. Null if there is more. */
const readCapped = async (request: Request, most: number): Promise<string | null> => {
  if (!request.body) return ""
  const reader = request.body.getReader()
  const chunks: Array<Uint8Array> = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > most) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
}

/** Writes a beacon down. Analytics Engine when it's bound; the Workers log otherwise. Errors always reach the log. */
export const record = (beacon: Beacon, env: Env) => {
  if (env.EVENTS) env.EVENTS.writeDataPoint(dataPoint(beacon))
  if (!env.EVENTS || beacon.t === "error") console.log(JSON.stringify({ beacon }))
}

const beacon = async (request: Request, env: Env, url: URL): Promise<Response> => {
  if (request.method !== "POST") return text("POST only.", 405, { allow: "POST" })
  // Only the game itself, from this origin, gets to fill in the numbers.
  const origin = request.headers.get("origin")
  const site = request.headers.get("sec-fetch-site")
  if ((origin !== null && origin !== url.origin) || (site !== null && site !== "same-origin")) return text("Not from here.", 403)
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase()
  if (type !== "text/plain" && type !== "application/json") return text("JSON only.", 415)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return text("Too big.", 413)
  const allowed = await env.EVENT_LIMIT?.limit({ key: visitor(request) }).catch(() => ({ success: true }))
  if (allowed && !allowed.success) return text("Slow down.", 429)
  const body = await readCapped(request, MAX_BODY).catch(() => null)
  if (body === null) return text("Too big.", 413)
  const event = parseBeacon(body)
  if (!event) return text("Not a beacon.", 400)
  record(event, env)
  return reply(null, 204)
}

export default {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/e") return beacon(request, env, url)

    const page = /^\/s\/([^/]+)(\/?)$/.exec(url.pathname)
    const picture = /^\/card\/([^/]+)\.png$/.exec(url.pathname)
    if ((page || picture) && request.method !== "GET" && request.method !== "HEAD") {
      return text("GET or HEAD only.", 405, { allow: "GET, HEAD" })
    }
    if (page) return share(request, url, page[1]!, page[2] === "/")
    if (picture) return card(request, env, context, url, picture[1]!)

    return fromAssets(request, env, url)
  }
}
