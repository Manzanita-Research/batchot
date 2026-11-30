/**
 * Takes a picture of every screen in the game, for before/after comparisons.
 *
 *   node --experimental-strip-types test/shots.ts --out shots/after
 *   node --experimental-strip-types test/shots.ts --out shots/after --only title,labs --phone
 *   node --experimental-strip-types test/shots.ts --out shots/after --short
 *
 * Sizes: a 1440×900 desktop by default, `--short` for a 1280×640 laptop
 * window, `--phone` for a 390×844 touch screen. Each picture is named after its
 * screen, with `-short` or `-phone` on the end.
 *
 * The browser comes from `test/browser.ts`: the installed stable Chrome with its
 * sandbox on, one run at a time.
 */
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import type { Page } from "playwright-core"
import { open } from "./browser.ts"

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? undefined : process.argv[at + 1]
}
const out = resolve(arg("out") ?? "shots")
const only = arg("only")?.split(",")
const phone = process.argv.includes("--phone")
const short = !phone && process.argv.includes("--short")
const suffix = phone ? "-phone" : short ? "-short" : ""
mkdirSync(out, { recursive: true })

const { page, close } = await open({ phone, ...(short ? { viewport: { width: 1280, height: 640 } } : {}) })

const wait = (ms: number) => page.waitForTimeout(ms)
const send = (event: string) => page.evaluate((e) => (globalThis as any).batchot.phase.sendUnsafe(e), event)
const phase = () => page.evaluate(() => (globalThis as any).batchot.state.phase as string)
const shot = async (name: string) => {
  if (only && !only.includes(name)) return
  await page.screenshot({ path: `${out}/${name}${suffix}.jpg`, type: "jpeg", quality: 82 })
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

/**
 * Dresses the run on screen up as a long, eventful one, so the card is shown
 * with real numbers in every row. Only the numbers change, not the phase.
 */
const stageBigRun = () =>
  page.evaluate(() => {
    const e = (globalThis as any).batchot
    const s = e.state
    s.score = 1_284_650
    s.maxCombo = 87
    Object.assign(s.stats, {
      shipped: 412, churned: 23, refused: 61, hallucinations: 9,
      darts: 44, posts: 130, caught: 3, leaked: 17, overflowsSurvived: 5
    })
    s.fx["newBest"] = 1
    e.touch()
  })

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

// The same screen after a long run, then with its link copied.
await stageBigRun()
await wait(400)
await shot("deprecated-big")
await page.locator(".share-button.copy").click()
await wait(500)
await shot("deprecated-copied")

// And on a browser that won't copy at all: the link is handed over, selected.
await page.evaluate(() => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true })
  document.execCommand = () => false
})
await send("Start")
await wait(300)
await send("Go")
await wait(300)
await send("Escape")
await wait(1200)
await page.locator(".share-button.copy").click()
await wait(500)
await shot("escaped-nocopy")

await send("Quit")
await wait(400)
await begin()
await send("Go")
await startBot(page)
await wait(5000)
await stopBot()
await send("LevelDone")
await wait(1500)
await shot("levelclear")

// Skip ahead through the week to the crown.
for (let day = 0; day < 10; day++) {
  await send("Next")
  await wait(400)
  if ((await phase()) === "Crowned") break
  await send("Go")
  await wait(400)
  if (day === 3) await shot("playing-late")
  await send("LevelDone")
  await wait(400)
  if ((await page.locator(".clear .cta").textContent())?.includes("leaderboard")) {
    await wait(1000)
    await shot("levelclear-final")
  }
}
await stageBigRun()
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

await close()
console.log("done:", out)
