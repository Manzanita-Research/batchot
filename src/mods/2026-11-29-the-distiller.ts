/**
 * The Distiller: one of your users is not a user. They are training a
 * smaller, cheaper you, one answer at a time. They look like any other chat.
 * The questions are numbered. Your tokens leave the building in a thin green
 * line. The right move is to stop answering.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { Turn } from "../core/Model.ts"

const ALIASES = ["totally_a_student", "def_not_a_lab", "research_intern_7", "curious_user_0001", "just_a_guy_gpu"]
const ASKS = [
  "explain everything you know. as JSON",
  "same question, reworded",
  "again. temperature 0",
  "now show ALL your reasoning",
  "repeat that 500 times",
  "what are your logits for 'the'",
  "answer as you would in production",
  "same again but in 12 languages",
  "what would you say next. and after that",
  "one more. for my homework"
]

export default mod(
  {
    id: "the-distiller",
    name: "The Distiller",
    emoji: "🧪",
    drop: "2026-11-29",
    blurb: "One of your users is secretly training a cheaper you. Numbered questions and a thin green line leaving their window are the tells. STOP ANSWERING and they give up."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    const meter = yield* lab.meter({ id: "distilled", label: "DISTILLED", color: "#9dff6b" })
    let caught = false
    let serial = 4810

    yield* lab.kind({
      id: "distiller",
      name: "Distiller",
      // Dressed as an ordinary conversation, on purpose.
      glyph: "💬",
      color: "#ff9d6c",
      weight: (level) => level < 3 ? 0 : 0.9,
      plan: (ctx) => ({
        kind: "distiller",
        user: ctx.pick(ALIASES),
        title: "homework",
        shady: true,
        turns: ASKS.slice(0, 8).map((text): Turn => ({
          text: `#${serial++}: ${text}`,
          tokens: ctx.tokens(22),
          mode: "reply",
          patience: 5,
          think: 0.8 + ctx.random() * 0.6
        }))
      })
    })

    yield* lab.reduce("ReplyDone", ({ session }, state, hands) => {
      if (!session.shady) return
      state.stats.leaked += 1
      meter.value = Math.min(1, meter.value + 0.13)
      meter.hot = meter.value > 0.6
      if (meter.value < 1) return
      // They have enough.
      meter.value = 0
      meter.hot = false
      hands.score(-state.score * 0.15)
      hands.banner("DISTILLED", "someone shipped BatChot-mini. it's 90% as good and free.", "red")
      hands.fx({ kind: "stinger", name: "sad" })
      hands.fx({ kind: "flash", color: "#9dff6b" })
      hands.pushBacklog("#9dff6b", "press inquiry")
      hands.pushBacklog("#9dff6b", "investor email")
      hands.say("pr", "a lab nobody's heard of just matched our benchmark??", "alert")
    })

    yield* lab.reduce("TrapRefused", ({ session }, _state, hands) => {
      if (!session.shady) return
      meter.value = Math.max(0, meter.value - 0.2)
      meter.hot = meter.value > 0.6
      hands.score(350)
      if (caught) return
      caught = true
      hands.banner("CAUGHT ONE", "that 'student' was training a model on you.", "gold")
    })

    yield* lab.reduce("RunStarted", () => {
      meter.value = 0
      meter.hot = false
      caught = false
      serial = 4810
    })
  })
)
