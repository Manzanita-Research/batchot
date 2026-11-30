/**
 * The one way this project opens a browser: the installed stable Chrome, driven
 * by `playwright-core` (which never downloads a browser), with Chrome's own
 * sandbox on. Every script that needs to look at the running game goes through
 * `open()`, so there is a single launch path to audit.
 *
 * It serves this checkout with Vite on a spare local port and shuts everything
 * down in `close()`. Only one browser runs at a time across the whole machine:
 * a second caller waits its turn.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core"
import { createServer } from "vite"

export interface Session {
  readonly page: Page
  readonly context: BrowserContext
  readonly browser: Browser
  /** Where the game is being served, ending in a slash. */
  readonly url: string
  readonly close: () => Promise<void>
}

export interface OpenOptions {
  /** A phone-sized touch screen instead of a desktop window. */
  readonly phone?: boolean
  readonly viewport?: { readonly width: number; readonly height: number }
  /** Extra context options, such as `reducedMotion: "reduce"`. */
  readonly context?: Parameters<Browser["newContext"]>[0]
  /** Load the game before returning. On by default. */
  readonly goto?: boolean
}

const LOCK = join(tmpdir(), "batchot-chrome.lock")
const STALE_MS = 6 * 60_000

const takeTurn = async () => {
  for (;;) {
    try {
      mkdirSync(LOCK)
      return
    } catch {
      let age = 0
      try {
        age = Date.now() - statSync(LOCK).mtimeMs
      } catch {
        continue
      }
      // Whoever held it crashed without cleaning up.
      if (age > STALE_MS) rmSync(LOCK, { recursive: true, force: true })
      else await new Promise((done) => setTimeout(done, 2000))
    }
  }
}

export const open = async (options: OpenOptions = {}): Promise<Session> => {
  await takeTurn()
  const release = () => rmSync(LOCK, { recursive: true, force: true })
  process.once("exit", release)
  try {
    const server = await createServer({
      root: resolve(import.meta.dirname, ".."),
      logLevel: "error",
      server: { host: "127.0.0.1", port: 5300 + Math.floor(Math.random() * 400) }
    })
    await server.listen()
    const url = server.resolvedUrls!.local[0]!

    const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true, headless: true })
    const close = async () => {
      await browser.close().catch(() => undefined)
      await server.close().catch(() => undefined)
      release()
    }
    // Look at what was actually launched, not at what was asked for.
    const launched = execFileSync("ps", ["-axwwo", "args"]).toString().split("\n")
      .filter((line) => line.includes("--remote-debugging-pipe") || line.includes("playwright_chromiumdev_profile"))
    if (launched.length === 0 || launched.some((line) => /--no-sandbox|--disable-setuid-sandbox/.test(line))) {
      await close()
      throw new Error("Could not confirm Chrome is running with its sandbox on. Stopping.")
    }
    console.log(`chrome ${browser.version()}, sandbox on`)

    const context = await browser.newContext({
      ...(options.phone
        ? { viewport: options.viewport ?? { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
        : { viewport: options.viewport ?? { width: 1440, height: 900 }, deviceScaleFactor: 1 }),
      ...options.context
    })
    const page = await context.newPage()
    page.on("pageerror", (error) => console.error("page error:", error.message))
    page.on("console", (message) => {
      if (message.type() === "error") console.error("console error:", message.text())
    })
    if (options.goto !== false) {
      await page.goto(url)
      await page.waitForFunction(() => (globalThis as { batchot?: unknown }).batchot !== undefined)
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
    }
    return { page, context, browser, url, close }
  } catch (error) {
    release()
    throw error
  }
}
