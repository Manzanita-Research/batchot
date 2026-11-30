/**
 * Turbo Mode: some users pay for the fast lane. Their session streams at
 * two and a half times the speed and every token bills double. They did
 * not pay to wait.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

export default mod(
  {
    id: "turbo-mode",
    name: "Turbo Mode",
    emoji: "⚡",
    drop: "2026-11-29",
    blurb: "Some sessions are on the fast lane: 2.5x the tokens per second, double the billing, about half the patience."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let taught = false

    yield* lab.rewrite({
      id: "turbo-mode",
      order: 40,
      apply: (plan, ctx) => {
        if (ctx.level < 2 || plan.cron || ctx.random() > 0.2) return plan
        plan.turbo = true
        return plan
      }
    })

    yield* lab.on("SessionOpened", ({ session }) =>
      Effect.gen(function*() {
        if (taught || !session.turbo) return
        taught = true
        yield* lab.banner("TURBO", "the ⚡ ones stream faster, pay double, and will not wait.", "gold")
      }))
    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
      }))
  })
)
