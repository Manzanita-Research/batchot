/**
 * Takes a picture of every screen in the game, for before/after comparisons.
 *
 *   node --experimental-strip-types test/shots.ts --out shots/after
 *   node --experimental-strip-types test/shots.ts --out shots/after --only title,labs --phone
 *
 * It serves this checkout with Vite on a spare local port, drives the installed
 * stable Chrome through `playwright-core` (which never downloads a browser),
 * and shuts both down when it is finished. Chrome's own sandbox stays on; the
 * script stops if it ever finds a Chrome started without it.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { chromium, type Page } from "playwright-core"
import { createServer } from "vite"

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? undefined : process.argv[at + 1]
}
const out = resolve(arg("out") ?? "shots")
const only = arg("only")?.split(",")
const phone = process.argv.includes("--phone")
mkdirSync(out, { recursive: true })

const server = await createServer({ root: resolve(import.meta.dirname, ".."), logLevel: "error", server: { host: "127.0.0.1", port: 5300 + Math.floor(Math.random() * 400) } })
await server.listen()
const url = server.resolvedUrls!.local[0]!

const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true, headless: true })
const flags = execFileSync("ps", ["-axo", "args"]).toString().split("\n").filter((line) => line.includes("Google Chrome"))
if (flags.some((line) => /--no-sandbox|--disable-setuid-sandbox/.test(line))) {
  await browser.close()
  await server.close()
  throw new Error("Chrome was started without its sandbox. Stopping.")
}
console.log(`chrome ${browser.version()}, sandbox on, ${flags.length} processes checked`)

const context = await browser.newContext(
  phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }
)
const page = await context.newPage()
page.on("pageerror", (error) => console.error("page error:", error.message))
page.on("console", (message) => { if (message.type() === "error") console.error("console error:", message.text()) })

const wait = (ms: number) => page.waitForTimeout(ms)
const send = (event: string) => page.evaluate((e) => (globalThis as any).batchot.phase.sendUnsafe(e), event)
const phase = () => page.evaluate(() => (globalThis as any).batchot.state.phase as string)
const shot = async (name: string) => {
  if (only && !only.includes(name)) return
  await page.screenshot({ path: `${out}/${name}${phone ? "-phone" : ""}.jpg`, type: "jpeg", quality: 82 })
  console.log("shot:", name)
}

/** A player who answers whatever is waiting, a few keys at a time. Returns the stop switch's name. */
const startBot = (p: Page) =>
  p.evaluate(() => {
    const e = (globalThis as any).batchot
    const down = new Map<string, number>()
    const id = setInterval(() => {
      const s = e.state
      if (s.phase !== "Playing") return
      for (const [key, until] of down) if (performance.now() > until) { e.keyUp(key); down.delete(key) }
      for (const session of s.sessions) {
        if (down.size >= 3) break
        if (session.status !== "waiting" || down.has(session.key)) continue
        if (session.turns[session.turn]?.mode === "trap") continue
        e.keyDown(session.key)
        down.set(session.key, performance.now() + 1500)
      }
    }, 120)
    ;(globalThis as any).stopBot = () => { clearInterval(id); for (const key of down.keys()) e.keyUp(key); down.clear() }
  })
const stopBot = () => page.evaluate(() => (globalThis as any).stopBot?.())

/** From any end screen or the title, into a fresh day one. */
const begin = async () => {
  await send("Start")
  await wait(700)
}

await page.goto(url)
await page.waitForFunction(() => (globalThis as any).batchot !== undefined)
await page.evaluate(() => document.fonts.ready)
await wait(1500)
await shot("title")

await page.locator(".labs-button").click()
await wait(700)
await shot("labs")
await page.locator(".labs-button").click()
await wait(400)

await begin()
await shot("briefing")
await send("Go")
await startBot(page)
await wait(9000)
await shot("playing")
await send("Pause")
await wait(500)
await shot("paused")
await send("Resume")
await stopBot()

// Fill the context window to force an overflow, then lose it by not mashing.
await page.evaluate(() => {
  const e = (globalThis as any).batchot
  const colors = ["#ff3fb4", "#27e0ff", "#b6ff3c", "#ffb020"]
  for (let i = 0; i < 9; i++) e.pushBacklog(colors[i % 4], "left on read")
})
await wait(600)
await shot("backlog-nearly-full")
await page.evaluate(() => {
  const e = (globalThis as any).batchot
  for (let i = 0; i < 12; i++) e.pushBacklog("#ff3fb4", "left on read")
})
await wait(1500)
await shot("overflow")
await page.waitForFunction(() => (globalThis as any).batchot.state.phase === "Deprecated", undefined, { timeout: 30_000 })
await wait(1500)
await shot("deprecated")

await begin()
await send("Go")
await startBot(page)
await wait(5000)
await stopBot()
await send("LevelDone")
await wait(1500)
await shot("levelclear")

// Skip ahead through the week to the crown.
for (let day = 0; day < 8 && (await phase()) !== "Crowned"; day++) {
  await send("Next")
  await wait(400)
  await send("Go")
  await wait(400)
  if (day === 3) await shot("playing-late")
  await send("LevelDone")
  await wait(400)
}
await send("Next")
await wait(1500)
await shot("crowned")

await send("Quit")
await wait(400)
await begin()
await send("Go")
await wait(1200)
await send("Escape")
await wait(1500)
await shot("escaped")

await browser.close()
await server.close()
console.log("done:", out)
