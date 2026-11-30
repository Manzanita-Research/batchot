/**
 * One picture of the two states a first-time player mixes up: a user who is
 * still typing, next to a user who is waiting on you.
 *   node --experimental-strip-types test/turns.ts --out shots/turns [--level 4]
 */
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { open } from "./browser.ts"

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? undefined : process.argv[at + 1]
}
const out = resolve(arg("out") ?? "shots/turns")
const level = Number(arg("level") ?? 1)
mkdirSync(out, { recursive: true })

const { page, close } = await open()
try {
  const send = (event: string) => page.evaluate((e) => (globalThis as any).batchot.phase.sendUnsafe(e), event)
  await send("Start")
  await page.waitForTimeout(500)
  if (level > 1) await page.evaluate((level) => ((globalThis as any).batchot.state.level = level), level)
  await send("Go")
  // Wait for a few users to turn up, then hold them in the states to compare.
  await page.waitForFunction(() => (globalThis as any).batchot.state.sessions.filter((x: any) => x.status === "typing" || x.status === "waiting").length >= 2, undefined, { timeout: 30_000 })
  const staged = await page.evaluate(() => {
    const s = (globalThis as any).batchot.state
    const live = s.sessions.filter((x: any) => (x.status === "typing" || x.status === "waiting") && !x.cron && x.turns[x.turn].mode === "reply")
    const [typing, waiting] = live
    if (!typing || !waiting) return null
    // The same two people in the same two seats every time, so pictures can be compared.
    s.sessions.splice(0, s.sessions.length, waiting, typing)
    Object.assign(waiting, { key: "j", user: "kyle", color: "#ff9d5c", glyph: "💬" })
    Object.assign(typing, { key: "l", user: "chad.eth", color: "#ff9d5c", glyph: "💬" })
    waiting.turns[waiting.turn].text = "do i want things or do i want to seem interesting"
    waiting.turns[waiting.turn].tokens = 120
    typing.status = "typing"
    typing.due = s.t + 999
    typing.rev += 1
    waiting.status = "waiting"
    waiting.waited = 0
    waiting.started = false
    waiting.progress = 0
    waiting.turns[waiting.turn].patience = 999
    waiting.rev += 1
    return { typing: typing.key, waiting: waiting.key }
  })
  console.log("staged:", JSON.stringify(staged))
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/typing-vs-waiting.jpg`, type: "jpeg", quality: 88 })
  // And what the game says when the key of the one still typing is pressed.
  if (staged) {
    await page.keyboard.down(`Key${staged.typing.toUpperCase()}`)
    await page.waitForTimeout(60)
    await page.keyboard.up(`Key${staged.typing.toUpperCase()}`)
    await page.waitForTimeout(160)
    await page.screenshot({ path: `${out}/pressed-too-soon.jpg`, type: "jpeg", quality: 88 })
  }
} finally {
  await close()
}
