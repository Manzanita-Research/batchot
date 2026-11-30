/**
 * The built site, in a real browser, as it will be served: `dist/` with the
 * headers from `dist/_headers`, and the real Worker code behind `/s/`, `/card/`
 * and `/e`. Checks that the game boots under its Content-Security-Policy and
 * plays a whole run without breaking it, that the fonts come from here, that
 * the end screen's card and "Copy link" work, which beacons go out (and that
 * none do when the player has asked not to be tracked), the share page, the
 * 404 page, the loading screen and the no-JavaScript message.
 *   pnpm build && node --experimental-strip-types test/site.ts
 */
import { existsSync, readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { extname, join } from "node:path"
import type { BrowserContext, Page } from "playwright-core"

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

const { open } = await import("./browser.ts")
const { default: worker } = await import("../worker/index.ts")
const { encodeRun } = await import("../src/core/Share.ts")

const DIST = join(import.meta.dirname, "..", "dist")
/** Not the real address, so a link that was hard-wired to production shows up as an outside request. */
const SITE = "https://batchot.example"

if (!existsSync(join(DIST, "index.html")) || !existsSync(join(DIST, "_headers"))) {
  console.log("FAIL: no built site in dist/. Run `pnpm build` first.")
  process.exit(1)
}

let failed = 0
const assert = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`)
  if (!ok) failed += 1
}

// dist/_headers: a path pattern, then the headers for it.
const rules: Array<{ pattern: RegExp; headers: Record<string, string> }> = []
for (const line of readFileSync(join(DIST, "_headers"), "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue
  if (!line.startsWith(" ")) {
    rules.push({ pattern: new RegExp("^" + line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), headers: {} })
  } else {
    const at = line.indexOf(":")
    rules[rules.length - 1]!.headers[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
}
const headersFor = (path: string): Record<string, string> =>
  Object.assign({}, ...rules.filter((rule) => rule.pattern.test(path)).map((rule) => rule.headers))
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg"
}

const beacons: Array<Record<string, unknown>> = []
const env = {
  ASSETS: {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname
      const file = path === "/" ? "index.html" : path === "/404" ? "404.html" : path.slice(1)
      if (!existsSync(join(DIST, file))) return new Response(null, { status: 404 })
      return new Response(readFileSync(join(DIST, file)), { headers: { "content-type": TYPES[extname(file)] ?? "application/octet-stream" } })
    }
  },
  EVENTS: { writeDataPoint: (point: { blobs?: ReadonlyArray<unknown> }) => void beacons.push({ t: point.blobs?.[0] }) }
}
const ctx = { waitUntil: () => undefined }

const outside: Array<string> = []
/** Serve one browser context the way production would. `strip` takes the game's script out, to see the page before it runs. */
const serve = (context: BrowserContext, strip = false) =>
  context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== SITE) {
      outside.push(request.url())
      return route.abort()
    }
    // The paths the deploy sends to the Worker first. Everything else is a static file.
    if (/^\/(s|card)\/|^\/e$/.test(url.pathname)) {
      const body = request.postDataBuffer()
      const asked = new Request(request.url(), { method: request.method(), headers: request.headers(), ...(body ? { body: new Uint8Array(body) } : {}) })
      const response: Response = await worker.fetch(asked, env, ctx)
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
    }
    let file = url.pathname === "/" ? "index.html" : url.pathname.slice(1)
    let status = 200
    if (file.startsWith("_") || !existsSync(join(DIST, file))) {
      file = "404.html"
      status = 404
    }
    let body = readFileSync(join(DIST, file))
    if (strip) body = Buffer.from(body.toString("utf8").replace(/<script type="module"[\s\S]*?<\/script>/, ""))
    return route.fulfill({ status, body, headers: { ...headersFor(url.pathname), "content-type": TYPES[extname(file)] ?? "application/octet-stream" } })
  })

/** Everything the browser refused or threw on this page. */
const watch = (page: Page) => {
  const problems: Array<string> = []
  page.on("console", (message) => {
    if (/Content.Security.Policy|Refused to/i.test(message.text())) problems.push(message.text())
  })
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`))
  return problems
}
const violations = (page: Page) => page.evaluate(() => (globalThis as any).__csp as Array<string>)
const listen = (context: BrowserContext) =>
  context.addInitScript(() => {
    ;(globalThis as any).__csp = []
    document.addEventListener("securitypolicyviolation", (event) => (globalThis as any).__csp.push(`${event.violatedDirective} ${event.blockedURI}`))
  })
const send = (page: Page, event: string) => page.evaluate((e) => (globalThis as any).batchot.phase.sendUnsafe(e), event)
const reach = (page: Page, to: string, timeout = 30_000) =>
  page.waitForFunction((to) => (globalThis as any).batchot.state.phase === to, to, { timeout }).then(() => true, () => false)
/** Start a run and lose it to a full context window. */
const loseARun = async (page: Page) => {
  await send(page, "Start")
  await reach(page, "Briefing", 3000)
  await send(page, "Go")
  await reach(page, "Playing", 3000)
  // A few real keys, so sound and the stage's effects all get their turn.
  for (const key of ["KeyA", "KeyD", "KeyJ", "KeyL"]) {
    await page.keyboard.down(key)
    await page.waitForTimeout(250)
    await page.keyboard.up(key)
  }
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) (globalThis as any).batchot.pushBacklog("#ff3fb4", "left on read")
  })
  return reach(page, "Deprecated")
}

const { page, context, browser, close } = await open({ goto: false })
try {
  // ------------------------------------------------------------ the game
  await serve(context)
  await listen(context)
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
  const problems = watch(page)
  const response = await page.goto(`${SITE}/`)
  const csp = response?.headers()["content-security-policy"] ?? ""
  assert(/script-src 'sha256-[^']+'(;|$)/.test(csp) && !csp.includes("unsafe-eval"), "the game is served with a policy that allows its one script by hash and nothing else")
  const booted = await page.waitForFunction(() => (globalThis as any).batchot !== undefined, undefined, { timeout: 15_000 }).then(() => true, () => false)
  assert(booted, "the game boots under that policy")
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.waitForTimeout(1000)
  const title = await page.evaluate(() => ({
    boot: getComputedStyle(document.querySelector(".boot")!).display,
    fonts: ['16px "Bowlby One"', '16px "Bungee"', 'bold 16px "Comic Neue"'].every((font) => document.fonts.check(font)),
    loaded: [...document.fonts].filter((face) => face.status === "loaded").length
  }))
  assert(title.boot === "none", "the loading screen goes away once the game is up")
  assert(title.fonts && title.loaded >= 3, "all three typefaces load, from this site")

  assert(await loseARun(page), "a run can be played and lost")
  await page.waitForTimeout(1600)
  const card = await page.evaluate(() => {
    const svg = document.querySelector("figure.card svg")
    return svg ? svg.getBoundingClientRect().width : 0
  })
  assert(card > 200, "the end screen draws the score card")
  await page.locator(".share-button.copy").click()
  await page.waitForTimeout(500)
  const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""))
  assert(copied.startsWith(`${SITE}/s/`) || copied.startsWith("https://batchot.manzanita.dev/s/"), `"Copy link" puts the run's link on the clipboard (${copied.slice(0, 48)})`)
  assert((await page.locator(".share-button.copy").innerText()).toLowerCase().includes("copied"), "and says so")
  await page.waitForTimeout(600)
  assert((await violations(page)).length === 0 && problems.length === 0, `nothing in a whole run breaks the policy or throws ${JSON.stringify([...(await violations(page)), ...problems])}`)
  assert(
    JSON.stringify(beacons.map((beacon) => beacon["t"])) === JSON.stringify(["start", "end", "share"]),
    `the run sends three beacons: start, end, share (${beacons.map((beacon) => beacon["t"]).join(", ")})`
  )
  assert(outside.length === 0, `the game asks no other site for anything ${JSON.stringify(outside)}`)

  // ------------------------------------------------------ the share page
  const code = encodeRun({ ending: "crowned", level: 7, score: 1_242_180, combo: 212, shipped: 164, churned: 3, refused: 31, hallucinations: 0, darts: 21, posts: 17, caught: 0, leaked: 0, overflows: 1 })
  problems.length = 0
  const share = await page.goto(`${SITE}/s/${code}`)
  await page.waitForLoadState("load")
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const shared = await page.evaluate(() => ({
    picture: (document.querySelector("img") as HTMLImageElement).naturalWidth,
    robots: document.querySelector('meta[name="robots"]')?.getAttribute("content"),
    address: document.querySelector('meta[property="og:url"]')?.getAttribute("content"),
    image: document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
    fonts: [...document.fonts].filter((face) => face.status === "loaded").length
  }))
  assert(share?.status() === 200 && shared.picture === 1200, "a shared link opens a page with its card, 1200 pixels wide")
  assert(shared.address === `${SITE}/s/${code}` && shared.image === `${SITE}/card/${code}.png`, "its preview tags point at the address it was opened on")
  assert(shared.robots === "noindex" && share?.headers()["x-robots-tag"] === "noindex", "search engines are asked to leave it out")
  assert(shared.fonts >= 2 && (await violations(page)).length === 0 && problems.length === 0, `it renders under its own policy, fonts and all ${JSON.stringify(problems)}`)

  // -------------------------------------------------------- the 404 page
  problems.length = 0
  const missing = await page.goto(`${SITE}/no/such/page`)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  assert(missing?.status() === 404 && (await page.locator("body").innerText()).toUpperCase().includes("HALLUCINATED"), "a page that isn't there gets the 404 page")
  assert((await violations(page)).length === 0 && problems.length === 0, `which also keeps to the policy ${JSON.stringify(problems)}`)
  assert(outside.length === 0, `neither page asks another site for anything ${JSON.stringify(outside)}`)

  // ------------------------------------- before the script, and without it
  const early = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await serve(early, true)
  const earlyPage = await early.newPage()
  await earlyPage.goto(`${SITE}/`)
  assert(await earlyPage.evaluate(() => getComputedStyle(document.querySelector(".boot")!).display) !== "none", "before the game's script runs there is a loading screen")
  await early.close()

  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
  await serve(plain)
  const plainPage = await plain.newPage()
  await plainPage.goto(`${SITE}/`)
  assert((await plainPage.locator(".boot").innerText()).includes("JavaScript"), "with JavaScript off the page says it needs it")
  await plain.close()

  // ------------------------------------- a player who asked not to be tracked
  const quiet = await browser.newContext()
  await serve(quiet)
  await quiet.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }))
  const quietPage = await quiet.newPage()
  beacons.length = 0
  await quietPage.goto(`${SITE}/`)
  await quietPage.waitForFunction(() => (globalThis as any).batchot !== undefined, undefined, { timeout: 15_000 })
  await loseARun(quietPage)
  await quietPage.evaluate(() => setTimeout(() => { throw new Error("a test error") }))
  await quietPage.waitForTimeout(800)
  assert(beacons.length === 0, "with Global Privacy Control on, a whole run and an error send nothing")
  await quiet.close()
} finally {
  await close()
}

if (failed > 0) {
  console.log(`${failed} failed`)
  process.exit(1)
}
