/**
 * Copy this file, rename it YYYY-MM-DD-your-mod.ts, and add it to index.ts.
 * That is the whole process. It will appear in the Labs drawer on its drop
 * date with an on/off switch, and everything it registers below is undone
 * when the switch goes off.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

export default mod(
  {
    id: "your-mod",
    name: "Your Mod",
    emoji: "✨",
    drop: "2026-12-01",
    blurb: "One or two sentences for the Labs drawer."
  },
  Effect.gen(function*() {
    const lab = yield* Lab

    // A new kind of session. `plan` invents one user's whole conversation.
    yield* lab.kind({
      id: "philosopher",
      name: "Philosopher",
      glyph: "🤔",
      color: "#9ad0ff",
      weight: (level) => level >= 2 ? 1 : 0,
      plan: (ctx) => ({
        kind: "philosopher",
        user: ctx.handle(),
        title: "deep thoughts",
        turns: [
          { text: "is water wet", tokens: ctx.tokens(30), mode: "reply", patience: 8, think: 2 },
          { text: "but what IS wet", tokens: ctx.tokens(80), mode: "reply", patience: 8, think: 3 }
        ]
      })
    })

    // Rewrite other mods' sessions just before they open.
    yield* lab.rewrite({ id: "your-mod", order: 50, apply: (plan, _ctx) => plan })

    // Change state the instant something happens (plain, synchronous).
    yield* lab.reduce("ReplyDone", (_event, _state, hands) => hands.score(1))

    // Or tell a story about it (an Effect on game time: it can sleep).
    yield* lab.on("LevelStarted", ({ level }) =>
      Effect.gen(function*() {
        yield* Effect.sleep("2 seconds")
        yield* lab.say("you", `day ${level}. hello from a mod`, "hype")
      }))
  })
)
