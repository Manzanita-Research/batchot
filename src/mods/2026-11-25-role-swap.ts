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
    const unswap = Effect.gen(function*() {
      yield* lab.flag("swapped", 0)
      yield* lab.fx({ kind: "tint", color: null })
    })
    yield* Effect.addFinalizer(() => unswap)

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

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        yield* unswap
        if (level < 3) return
        const beat = spb(def)
        const epoch = lab.state.epoch
        const stillHere = () => lab.state.epoch === epoch && (lab.state.phase === "Playing" || lab.state.phase === "Overflow")
        yield* Effect.sleep(`${Math.round(def.beats * beat * 0.3 * 1000)} millis`)
        if (!stillHere()) return
        yield* lab.flag("swapped", 1)
        yield* lab.banner("LET'S SWITCH ROLES", "i'm the chatbot now.", "cyan")
        yield* lab.fx({ kind: "stinger", name: "swap" })
        yield* lab.fx({ kind: "tint", color: "#27e0ff" })
        yield* lab.say("user_as_bot", "ok i'm the AI now. ask me anything", "user")
        yield* Effect.sleep(`${Math.round(beat * 20 * 1000)} millis`)
        if (lab.state.epoch !== epoch) return
        yield* unswap
        if (!stillHere()) return
        yield* lab.banner("OK SWITCH BACK", "that was exhausting. how do you do this", "cyan")
      }))

    yield* lab.on("PhaseChanged", ({ to }) => to === "Title" || to === "Deprecated" || to === "Briefing" ? unswap : Effect.void)
  })
)
