/**
 * Keys, fingers and the stage in a real browser: the end-screen lockout, keys
 * let go on blur and on Cmd, browser shortcuts kept away from the game, right
 * clicks and reused pointers, a lost WebGL context, a change of pixel ratio,
 * reduced motion switched on mid-game, and touch on a phone.
 *   node --experimental-strip-types test/input.ts
 */
import type { Page } from "playwright-core"
import { open } from "./browser.ts"

let failed = 0
const assert = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`)
  if (!ok) failed += 1
}

const phase = (page: Page) => page.evaluate(() => (globalThis as any).batchot.state.phase as string)
/** The phase machine runs on its own, so wait for it to get there. */
const reach = (page: Page, to: string, timeout = 3000) =>
  page.waitForFunction((to) => (globalThis as any).batchot.state.phase === to, to, { timeout }).then(() => true, () => false)
const send = async (page: Page, event: string, to?: string) => {
  await page.evaluate((e) => (globalThis as any).batchot.phase.sendUnsafe(e), event)
  if (to) await reach(page, to)
}
const held = (page: Page) =>
  page.evaluate(() => Object.entries((globalThis as any).batchot.state.held as Record<string, unknown>).filter(([, v]) => v).map(([k]) => k))
/** Press a key and say whether the game kept it from the browser. */
const prevented = (page: Page, code: string) =>
  page.evaluate((code) => {
    let was = false
    const look = (event: KeyboardEvent) => (was = event.defaultPrevented)
    window.addEventListener("keydown", look, { once: true })
    const key = code === "Quote" ? "'" : code === "Slash" ? "/" : code === "Tab" ? "Tab" : code
    document.body.dispatchEvent(new KeyboardEvent("keydown", { code, key, bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new KeyboardEvent("keyup", { code, key, bubbles: true, cancelable: true }))
    return was
  }, code)
const pointer = (page: Page, type: string, x: number, y: number, button: number, pointerId: number) =>
  page.evaluate(({ type, x, y, button, pointerId }) => {
    const target = document.elementFromPoint(x, y) ?? document.body
    target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button, pointerId, bubbles: true, cancelable: true, isPrimary: true }))
  }, { type, x, y, button, pointerId })

// ------------------------------------------------------------- desktop
{
  const { page, url, close } = await open()
  try {
    // A lost overflow, and a player still mashing Space as the end screen arrives.
    await send(page, "Start", "Briefing")
    await send(page, "Go", "Playing")
    await send(page, "BacklogFull", "Overflow")
    await send(page, "OverflowFailed", "Deprecated")
    await page.keyboard.press("Space")
    await page.waitForTimeout(300)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(300)
    assert(await phase(page) === "Deprecated", "Space and Enter in the first second of the end screen don't start a new run")
    await page.waitForTimeout(600)
    await page.keyboard.press("Space")
    assert(await reach(page, "Briefing"), "after a second, Space starts a new run")

    assert(await prevented(page, "Quote"), "' in the briefing doesn't open quick find")
    assert(await prevented(page, "Slash"), "/ in the briefing doesn't open quick find")
    await send(page, "Go", "Playing")
    assert(await prevented(page, "Tab"), "Tab during play doesn't move the focus")
    await send(page, "Pause", "Paused")
    assert(await prevented(page, "Slash"), "/ on the pause screen doesn't open quick find")
    assert(!(await prevented(page, "Tab")), "Tab on the pause screen still moves through the buttons")
    await send(page, "Resume", "Playing")

    await page.keyboard.down("KeyD")
    const before = await held(page)
    await page.evaluate(() => window.dispatchEvent(new Event("blur")))
    assert(before.includes("d") && !(await held(page)).includes("d"), "the window losing focus lets go of held keys")
    await page.keyboard.up("KeyD")
    await page.keyboard.down("KeyF")
    await page.keyboard.down("Meta")
    assert(!(await held(page)).includes("f"), "Cmd going down lets go of held keys")
    await page.keyboard.up("Meta")
    await page.keyboard.up("KeyF")
    await page.keyboard.down("KeyF")
    assert((await held(page)).includes("f"), "and the key can be pressed again after")
    await page.keyboard.up("KeyF")

    // Find a spot on a window: a left click there holds a key.
    const size = page.viewportSize()!
    let spot: { x: number; y: number } | null = null
    for (let y = 0.2; y < 0.8 && !spot; y += 0.05) {
      for (let x = 0.2; x < 0.8 && !spot; x += 0.05) {
        await pointer(page, "pointerdown", x * size.width, y * size.height, 0, 1)
        const keys = await held(page)
        await pointer(page, "pointerup", x * size.width, y * size.height, 0, 1)
        if (keys.length > 0) spot = { x: x * size.width, y: y * size.height }
      }
    }
    assert(spot !== null, "a left click on a window holds its key")
    if (spot) {
      await pointer(page, "pointerdown", spot.x, spot.y, 2, 2)
      assert((await held(page)).length === 0, "a right click on a window doesn't")
      const menu = await page.evaluate(({ x, y }) => {
        const event = new MouseEvent("contextmenu", { clientX: x, clientY: y, bubbles: true, cancelable: true })
        document.elementFromPoint(x, y)!.dispatchEvent(event)
        return event.defaultPrevented
      }, spot)
      assert(menu, "and the context menu doesn't open over the game")
      await pointer(page, "pointerdown", spot.x, spot.y, 0, 7)
      await pointer(page, "pointerdown", spot.x, spot.y, 0, 7)
      await pointer(page, "pointerup", spot.x, spot.y, 0, 7)
      assert((await held(page)).length === 0, "a pointer id that comes back down without coming up doesn't leave a key stuck")
    }

    // Reduced motion, switched on while the page is open.
    const reduced = () => page.evaluate(async () => (await import("/src/stage/motion.ts" as string)).motion.reduced as boolean)
    /** The setting reaches the page a moment after it is changed, so look until it does. */
    const becomes = async (want: boolean) => {
      for (let i = 0; i < 20; i++) {
        if (await reduced() === want) return true
        await page.waitForTimeout(100)
      }
      return false
    }
    const was = await reduced()
    await page.emulateMedia({ reducedMotion: "reduce" })
    const now = await becomes(true)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    const back = await becomes(false)
    assert(!was && now && back, "the stage follows prefers-reduced-motion as it changes")

    // Key caps: a key that types something else on this keyboard says so.
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", key: "a", bubbles: true })))
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyQ", key: "a", bubbles: true })))
    const cap = await page.evaluate(async () => (await import("/src/stage/labels.ts" as string)).capLabel("q") as string)
    assert(cap === "A", `the Q window's cap reads what that key types (${cap})`)

    // The graphics card takes the picture away mid-level, then gives it back.
    const lose = (how: "loseContext" | "restoreContext") =>
      page.evaluate((how) => {
        const canvas = document.querySelector("canvas")!
        const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext
        ;(globalThis as any).loser ??= gl.getExtension("WEBGL_lose_context")
        ;(globalThis as any).loser[how]()
      }, how)
    await lose("loseContext")
    await page.waitForTimeout(400)
    assert(await reach(page, "Paused"), "losing the WebGL context pauses the game")
    assert(await page.locator("[role=status].no-webgl").count() === 1, "and says why")
    await send(page, "Resume")
    await page.waitForTimeout(200)
    assert(await phase(page) === "Paused", "and it stays paused while the picture is gone")
    await lose("restoreContext")
    await page.waitForTimeout(600)
    assert(await page.locator("[role=status].no-webgl").count() === 0, "the notice goes when the context comes back")
    await send(page, "Resume")
    assert(await reach(page, "Playing"), "and the game can carry on")

    // Moving the window to a sharper screen. (#pretty: no frame-rate tuning, so the ratio is the screen's.)
    await page.goto(`${url}#pretty`)
    await page.reload()
    await page.waitForFunction(() => (globalThis as any).batchot !== undefined)
    await page.waitForTimeout(500)
    const width = () => page.evaluate(() => document.querySelector("canvas")!.width)
    const narrow = await width()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: false })
    await page.waitForTimeout(500)
    const wide = await width()
    assert(wide === Math.round(narrow * 1.5), `a change of devicePixelRatio is picked up (canvas ${narrow} -> ${wide} pixels wide)`)
  } finally {
    await close()
  }
}

// ---------------------------------------------------------------- labs
{
  const { page, close } = await open()
  try {
    const at = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "")
    const isOpen = () => page.evaluate(() => document.querySelector(".labs")!.classList.contains("open"))
    await page.locator(".labs-button").click()
    await page.waitForTimeout(500)
    assert(await isOpen() && (await at()).includes("labs-close"), "opening Labs with the mouse puts focus on its close button")
    await page.keyboard.press("Enter")
    await page.waitForTimeout(400)
    assert(!(await isOpen()) && await phase(page) === "Title", "Enter on the close button closes Labs and doesn't start a run")
    await page.locator(".labs-button").click()
    await page.waitForTimeout(500)
    await page.locator(".labs .switch").first().click()
    await page.waitForTimeout(200)
    assert(await page.evaluate(() => document.querySelector(".labs")!.contains(document.activeElement)), "a mouse click inside Labs keeps the focus inside Labs")
    await page.keyboard.press("Space")
    await page.waitForTimeout(300)
    assert(await isOpen() && await phase(page) === "Title", "Space with Labs open doesn't start a run behind it")
    await page.keyboard.press("Escape")
    await page.waitForTimeout(400)
    assert(!(await isOpen()) && await phase(page) === "Title", "Esc closes Labs")
  } finally {
    await close()
  }
}

// --------------------------------------------------------------- phone
{
  const { page, close } = await open({ phone: true })
  try {
    const touchAction = () => page.evaluate(() => [document.documentElement.style.touchAction, document.querySelector("canvas")!.style.touchAction])
    const [menu, canvas] = await touchAction()
    assert(menu === "" && canvas === "none", "on the title the page scrolls as usual, the picture doesn't")
    await send(page, "Start", "Briefing")
    await send(page, "Go", "Playing")
    const [play] = await touchAction()
    assert(play === "none", "during play the whole page ignores pinch and pan")
    const stopped = await page.evaluate(() => {
      const touch = new Touch({ identifier: 1, target: document.body, clientX: 100, clientY: 400 })
      const event = new TouchEvent("touchmove", { touches: [touch], changedTouches: [touch], bubbles: true, cancelable: true })
      document.body.dispatchEvent(event)
      return event.defaultPrevented
    })
    assert(stopped, "a finger moving during play is kept from the browser")
    await send(page, "Pause", "Paused")
    const [paused] = await touchAction()
    assert(paused === "", "on the pause screen the page scrolls again")
  } finally {
    await close()
  }
}

if (failed > 0) {
  console.log(`${failed} failed`)
  process.exit(1)
}
