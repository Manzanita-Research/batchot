/**
 * The Worker, run in Node against fake bindings: share pages and cards go to
 * their one canonical address, cards are kept under that address, misses get
 * the 404 page, every response carries the security headers, and `/e` takes
 * exactly the four beacon shapes and nothing else.
 *   node --experimental-strip-types test/worker.ts
 */
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"

// Cloudflare hands a Worker `.wasm` imports as compiled modules and `.bin` as
// bytes. Node does neither, so teach it before the Worker is imported.
registerHooks({
  load: (url, context, next) => {
    if (url.endsWith(".bin")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `import { readFileSync } from "node:fs"
const bytes = readFileSync(new URL(${JSON.stringify(url)}))
export default bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)`
      }
    }
    if (url.endsWith(".wasm")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `import { readFileSync } from "node:fs"
export default new WebAssembly.Module(readFileSync(new URL(${JSON.stringify(url)})))`
      }
    }
    return next(url, context)
  }
})

// The edge cache, as a Map from key to response.
const kept = new Map<string, Response>()
const keys: Array<{ op: "match" | "put"; url: string; method: string }> = []
;(globalThis as { caches?: unknown }).caches = {
  default: {
    match: async (request: Request) => {
      keys.push({ op: "match", url: request.url, method: request.method })
      return kept.get(request.url)?.clone()
    },
    put: async (request: Request, response: Response) => {
      keys.push({ op: "put", url: request.url, method: request.method })
      kept.set(request.url, response)
    }
  }
}

const { decodeRun, encodeRun } = await import("../src/core/Share.ts")
const { BASE, gameCsp, headersFile } = await import("../worker/headers.ts")
const { dataPoint, MAX_BODY } = await import("../worker/events.ts")
const { default: worker, cardKey } = await import("../worker/index.ts")

let failed = 0
const assert = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`)
  if (!ok) failed += 1
}

const ORIGIN = "https://batchot-preview.someone.workers.dev"
const NOT_FOUND_PAGE = "<!DOCTYPE html><title>404: Hallucinated</title>"

const points: Array<unknown> = []
let cardLimit = true
let eventLimit = true
const assetRequests: Array<string> = []
const env = {
  ASSETS: {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname
      assetRequests.push(path)
      if (path === "/") return new Response("<!DOCTYPE html><title>BatChot</title>", { headers: { "content-type": "text/html" } })
      if (path === "/404") return new Response(NOT_FOUND_PAGE, { headers: { "content-type": "text/html" } })
      return new Response(null, { status: 404 })
    }
  },
  CARD_LIMIT: { limit: async () => ({ success: cardLimit }) },
  EVENT_LIMIT: { limit: async () => ({ success: eventLimit }) },
  EVENTS: { writeDataPoint: (point: unknown) => void points.push(point) }
}

const pending: Array<Promise<unknown>> = []
const context = { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) }

const call = async (path: string, init: RequestInit = {}, bindings: object = env) => {
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), bindings as typeof env, context)
  await Promise.all(pending.splice(0))
  return response
}

const hardened = (response: Response) =>
  Object.entries(BASE).every(([name, value]) => response.headers.get(name) === value) &&
  /frame-ancestors 'none'/.test(response.headers.get("content-security-policy") ?? "")

const sha256 = async (text: string) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("base64")

const RUN = { ending: "deprecated", level: 6, score: 668239, combo: 77, shipped: 89, churned: 14, refused: 19, hallucinations: 3, darts: 12, posts: 9, caught: 2, leaked: 4, overflows: 5 } as const
const CODE = encodeRun(RUN)
// The same run with a leading zero on the day. It decodes, but it isn't the link the game makes.
const parts = CODE.split("-")
const PADDED = [parts[0], `0${parts[1]}`, ...parts.slice(2)].join("-")
assert(PADDED !== CODE && JSON.stringify(decodeRun(PADDED)) === JSON.stringify(decodeRun(CODE)), "a padded code decodes to the same run")

// ---------------------------------------------------------------------------
// Share pages

{
  const response = await call(`/s/${CODE}`)
  const body = await response.text()
  assert(response.status === 200 && /^text\/html/.test(response.headers.get("content-type") ?? ""), "a share page is served")
  assert(hardened(response), "the share page has the security headers")
  assert(body.includes(`<meta name="robots" content="noindex">`), "the share page says noindex in a robots meta tag")
  assert(response.headers.get("x-robots-tag") === "noindex", "the share page says noindex in a header too")
  assert(body.includes(`<meta property="og:url" content="${ORIGIN}/s/${CODE}">`), "og:url is on the address the page was asked for")
  assert(body.includes(`<meta property="og:image" content="${ORIGIN}/card/${CODE}.png">`), "og:image is on the address the page was asked for")
  assert(body.includes(`<meta name="twitter:image" content="${ORIGIN}/card/${CODE}.png">`), "twitter:image is on the address the page was asked for")
  assert(!body.includes("batchot.manzanita.dev"), "the share page never names the production site")
  assert(!/googleapis|gstatic|https?:\/\/(?!batchot-preview)/.test(body.replaceAll("http://www.w3.org/2000/svg", "")), "the share page loads nothing from anywhere else")
  const style = /<style>([\s\S]*?)<\/style>/.exec(body)?.[1] ?? ""
  const csp = response.headers.get("content-security-policy") ?? ""
  assert(csp.includes(`'sha256-${await sha256(style)}'`), "the share page's CSP allows its own style by hash")
  assert(/default-src 'none'/.test(csp) && !/script-src/.test(csp), "the share page's CSP allows no script at all")
}
{
  const response = await call(`/s/${PADDED}`)
  assert(response.status === 301 && response.headers.get("location") === `${ORIGIN}/s/${CODE}`, "a padded share link moves to the canonical one")
  assert(hardened(response), "a redirect has the security headers")
  const slash = await call(`/s/${CODE}/`)
  assert(slash.status === 301 && slash.headers.get("location") === `${ORIGIN}/s/${CODE}`, "a trailing slash moves to the canonical link")
  const junk = await call("/s/not-a-run")
  assert(junk.status === 302 && junk.headers.get("location") === `${ORIGIN}/`, "a junk share link goes to the game")
  const head = await call(`/s/${CODE}`, { method: "HEAD" })
  assert(head.status === 200 && (await head.arrayBuffer()).byteLength === 0 && /^text\/html/.test(head.headers.get("content-type") ?? ""), "HEAD on a share page has its headers and no body")
  const post = await call(`/s/${CODE}`, { method: "POST", body: "x" })
  assert(post.status === 405 && post.headers.get("allow") === "GET, HEAD" && hardened(post), "POST on a share page is refused")
}

// ---------------------------------------------------------------------------
// Cards

{
  const head = await call(`/card/${CODE}.png`, { method: "HEAD" })
  assert(head.status === 200 && head.headers.get("content-type") === "image/png" && (await head.arrayBuffer()).byteLength === 0, "HEAD on a card answers without a body")
  assert(!keys.some((key) => key.op === "put"), "HEAD never draws or stores a card")

  keys.length = 0
  const response = await call(`/card/${CODE}.png?utm_source=somewhere&v=2`)
  const png = new Uint8Array(await response.arrayBuffer())
  assert(response.status === 200 && response.headers.get("content-type") === "image/png", "a card is drawn")
  assert(png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47, "the card is a PNG")
  assert(hardened(response) && response.headers.get("x-robots-tag") === "noindex", "the card has the security headers and noindex")
  const key = `${ORIGIN}/card/${CODE}.png`
  assert(cardKey(ORIGIN, CODE).url === key, "the cache key is the canonical address")
  assert(keys.length === 2 && keys.every((entry) => entry.url === key && entry.method === "GET"), "the card is looked up and kept under its canonical address, without the query")

  keys.length = 0
  cardLimit = false
  const again = await call(`/card/${CODE}.png?another=query`)
  assert(again.status === 200 && (await again.arrayBuffer()).byteLength === png.byteLength && hardened(again), "a kept card is served from the cache, even past the drawing limit")
  assert(keys.length === 1 && keys[0]!.op === "match", "a kept card is not drawn again")
  const headKept = await call(`/card/${CODE}.png`, { method: "HEAD" })
  assert(headKept.status === 200 && (await headKept.arrayBuffer()).byteLength === 0, "HEAD on a kept card has no body")

  const other = encodeRun({ ...RUN, score: 1 })
  keys.length = 0
  const limited = await call(`/card/${other}.png`)
  assert(limited.status === 302 && limited.headers.get("location") === `${ORIGIN}/og.jpg` && limited.headers.get("cache-control") === "no-store", "past the limit, a new card is the game's preview picture instead")
  assert(!keys.some((entry) => entry.op === "put"), "a refused drawing stores nothing")
  cardLimit = true

  const padded = await call(`/card/${PADDED}.png`)
  assert(padded.status === 301 && padded.headers.get("location") === `${ORIGIN}/card/${CODE}.png`, "a padded card address moves to the canonical one")
  const junk = await call("/card/hello.png")
  assert(junk.status === 404 && hardened(junk), "a junk card is a 404")
  const put = await call(`/card/${CODE}.png`, { method: "PUT", body: "x" })
  assert(put.status === 405 && put.headers.get("allow") === "GET, HEAD", "PUT on a card is refused")
}

// ---------------------------------------------------------------------------
// Everything else: the static files

{
  const home = await call("/")
  assert(home.status === 200 && Object.entries(BASE).every(([name, value]) => home.headers.get(name) === value), "a static file passed through has the security headers")
  assert(!home.headers.has("content-security-policy"), "a static file passed through keeps the CSP from _headers, not the 404 page's")
  assetRequests.length = 0
  const missing = await call("/no/such/thing.js")
  assert(missing.status === 404 && (await missing.text()) === NOT_FOUND_PAGE, "a miss gets the 404 page, with a 404")
  assert(hardened(missing) && /^text\/html/.test(missing.headers.get("content-type") ?? ""), "the 404 page has the security headers")
  assert(assetRequests.join() === "/no/such/thing.js,/404", "the 404 page comes from the static files")
}

// ---------------------------------------------------------------------------
// Beacons

const beacon = (body: string, headers: Record<string, string> = {}, bindings: object = env) =>
  call("/e", { method: "POST", body, headers: { "content-type": "text/plain;charset=UTF-8", origin: ORIGIN, "sec-fetch-site": "same-origin", ...headers } }, bindings)

{
  const good = [
    { t: "start" },
    { t: "end", ending: "escaped", day: 3, score: 74395 },
    { t: "share" },
    { t: "error", message: "boom", source: "/", line: 12, stack: "Error: boom\n    at /:12:3" }
  ]
  for (const event of good) {
    points.length = 0
    const response = await beacon(JSON.stringify(event))
    assert(response.status === 204 && hardened(response), `a ${event.t} beacon is taken`)
    assert(JSON.stringify(points) === JSON.stringify([dataPoint(event as never)]), `a ${event.t} beacon is written to Analytics Engine as is`)
  }
  assert(
    JSON.stringify(dataPoint({ t: "end", ending: "crowned", day: 7, score: 9 })) ===
      JSON.stringify({ indexes: ["end"], blobs: ["end", "crowned", "", "", ""], doubles: [7, 9, 0] }),
    "a data point holds the beacon and nothing else"
  )

  points.length = 0
  const bad: Array<[string, unknown]> = [
    ["an extra key", { t: "start", id: "abc" }],
    ["an unknown type", { t: "visit" }],
    ["a made-up ending", { t: "end", ending: "won", day: 1, score: 1 }],
    ["day zero", { t: "end", ending: "escaped", day: 0, score: 1 }],
    ["a fractional score", { t: "end", ending: "escaped", day: 1, score: 1.5 }],
    ["a negative score", { t: "end", ending: "escaped", day: 1, score: -1 }],
    ["a score as a string", { t: "end", ending: "escaped", day: 1, score: "1" }],
    ["a missing key", { t: "end", ending: "escaped", day: 1 }],
    ["a long message", { t: "error", message: "x".repeat(301), source: "/", line: 1, stack: "" }],
    ["a long stack", { t: "error", message: "x", source: "/", line: 1, stack: "x".repeat(2001) }],
    ["an array", [{ t: "start" }]],
    ["null", null]
  ]
  for (const [what, event] of bad) {
    const response = await beacon(JSON.stringify(event))
    assert(response.status === 400, `a beacon with ${what} is turned away`)
  }
  assert((await beacon("{not json")).status === 400, "a body that isn't JSON is turned away")
  assert(points.length === 0, "nothing turned away is written")

  const get = await call("/e")
  assert(get.status === 405 && get.headers.get("allow") === "POST", "GET /e is refused")
  assert((await beacon(`{"t":"start"}`, { origin: "https://elsewhere.example" })).status === 403, "a beacon from another origin is refused")
  assert((await beacon(`{"t":"start"}`, { "sec-fetch-site": "cross-site" })).status === 403, "a cross-site beacon is refused")
  assert((await beacon(`{"t":"start"}`, { "content-type": "application/x-www-form-urlencoded" })).status === 415, "a form post is refused")
  assert((await beacon("x".repeat(MAX_BODY + 1))).status === 413, "a body past the cap is refused")
  const streamed = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 3; i++) controller.enqueue(new TextEncoder().encode("x".repeat(MAX_BODY)))
      controller.close()
    }
  })
  const unsized = await call("/e", { method: "POST", body: streamed, duplex: "half", headers: { "content-type": "text/plain" } } as RequestInit)
  assert(unsized.status === 413, "a body past the cap with no length is refused while reading")
  eventLimit = false
  assert((await beacon(`{"t":"start"}`)).status === 429, "past the beacon limit, beacons are refused")
  eventLimit = true
  assert(points.length === 0, "nothing refused is written")

  // Without Analytics Engine bound, beacons go to the log.
  const logged: Array<string> = []
  const log = console.log
  console.log = (line: string) => void logged.push(line)
  const { EVENTS: _, ...unbound } = env
  const response = await beacon(`{"t":"share"}`, {}, unbound)
  console.log = log
  assert(response.status === 204 && logged.join() === JSON.stringify({ beacon: { t: "share" } }), "without Analytics Engine, a beacon is logged instead")
}

// ---------------------------------------------------------------------------
// The static site's _headers

{
  const file = headersFile(["abc="])
  assert(file.includes("Content-Security-Policy: ") && file.includes("script-src 'sha256-abc='"), "_headers carries a CSP that allows the game's script by hash")
  assert(Object.entries(BASE).every(([name, value]) => file.includes(`  ${name}: ${value}\n`)), "_headers carries every base header")
  assert(!/unsafe-eval|script-src[^;]*unsafe-inline/.test(gameCsp(["abc="])), "the game's CSP allows no eval and no stray inline script")
  assert(/script-src 'none'/.test(gameCsp([])), "with no script, no script is allowed")
}

if (failed > 0) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log("\nworker: all good")
