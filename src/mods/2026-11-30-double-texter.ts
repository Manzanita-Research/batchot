/**
 * The Double Texter: some users cannot wait two seconds. One message
 * becomes three, machine-gun, and each one wants its own answer.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { Turn } from "../core/Model.ts"

const BURSTS: ReadonlyArray<readonly [string, string, string]> = [
  ["hello", "hello??", "HELLO"],
  ["wait", "nvm", "no wait"],
  ["are you there", "it's been 2 seconds", "i'm switching models"],
  ["one more thing", "actually two", "ok three"],
  ["?", "??", "???"]
]

export default mod(
  {
    id: "double-texter",
    name: "The Double Texter",
    emoji: "📲",
    drop: "2026-11-30",
    blurb: "Some users cannot wait two seconds. One message becomes three, machine-gun, and each wants its own tap."
  },
  Effect.gen(function*() {
    const lab = yield* Lab

    yield* lab.rewrite({
      id: "double-texter",
      order: 30,
      apply: (plan, ctx) => {
        if (ctx.level < 2 || plan.kind !== "chat" || ctx.random() > 0.3) return plan
        const burst = ctx.pick(BURSTS).map((text): Turn => ({
          text,
          tokens: Math.max(2, Math.round(ctx.def.tps * 0.1)),
          mode: "reply",
          patience: 3,
          think: 0.75
        }))
        const at = 1 + Math.floor(ctx.random() * plan.turns.length)
        plan.turns.splice(at, 0, ...burst)
        plan.user = "impatient_" + Math.floor(ctx.random() * 90 + 10)
        return plan
      }
    })
  })
)
