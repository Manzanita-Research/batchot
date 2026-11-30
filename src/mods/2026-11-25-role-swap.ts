/**
 * Role Swap: "let's switch roles. i'm the chatbot now."
 *
 * Once a level, the users decide to be the chatbot for a few bars, and what
 * they send turns into what a person says when they're doing your job
 * badly. It changes the words and nothing else: your keys stay put.
 *
 * (It used to mirror the keyboard too. That was annoying, so it doesn't.
 * The engine still honours `state.fx.mirror` if a braver mod wants it.)
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import { spb } from "../core/Model.ts"

const AS_BOT = [
  "Great question! No.",
  "As a human, I can't help with that",
  "have you tried turning yourself off",
  "Certainly! Here's nothing:",
  "that's outside my training (i was at lunch)",
  "my safety team (my mom) says no",
  "I'm sorry, I got bored halfway through",
  "idk google it",
  "Let me think… ok i forgot the question",
  "You're absolutely wrong!",
  "per my last message,",
  "new chat who dis"
]

export default mod(
  {
    id: "role-swap",
    name: "Role Swap",
    emoji: "🔁",
    drop: "2026-11-25",
    blurb: "\"let's switch roles. i'm the chatbot now.\" Once a level, for a few bars, the users do your job. Badly."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    // Switching the mod off takes the flag and the cyan with it.
    const unswap = () => {
      lab.hands.flag("swapped", 0)
      lab.hands.tint(null)
    }

    yield* lab.rewrite({
      id: "role-swap",
      order: 90,
      apply: (plan, ctx) => {
        if ((ctx.state.fx["swapped"] ?? 0) === 0 || (plan.kind !== "chat" && plan.kind !== "search")) return plan
        plan.user = "user_as_bot"
        plan.turns = plan.turns.map((turn) => turn.mode === "reply" ? { ...turn, text: ctx.pick(AS_BOT) } : turn)
        return plan
      }
    })

    yield* lab.reduce("LevelStarted", () => unswap())

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        if (level < 3) return
        const beat = spb(def)
        const at = def.beats * beat * 0.3
        // Level time, so an overflow on the way does not move it.
        if (!(yield* lab.untilLevelTime(at))) return
        yield* lab.flag("swapped", 1)
        yield* lab.banner("LET'S SWITCH ROLES", "i'm the chatbot now.", "cyan")
        yield* lab.fx({ kind: "stinger", name: "swap" })
        yield* lab.tint("#27e0ff")
        yield* lab.say("user_as_bot", "ok i'm the AI now. ask me anything", "user")
        if (!(yield* lab.untilLevelTime(at + beat * 20))) return
        unswap()
        yield* lab.banner("OK SWITCH BACK", "that was exhausting. how do you do this", "cyan")
      }))

    yield* lab.reduce("PhaseChanged", ({ to }) => {
      if (to !== "Playing" && to !== "Paused" && to !== "Overflow") unswap()
    })
  })
)
