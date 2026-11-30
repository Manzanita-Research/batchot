/**
 * The Ratchet Pack: airhorns, rhinestone confetti, and an announcer with
 * no chill. Purely cosmetic. Absolutely essential.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

const SHOUTS: ReadonlyArray<readonly [string, string]> = [
  ["PERIODT.", "20 in a row"],
  ["ATE THAT", "left no crumbs"],
  ["SLAYYY", "the users are obsessed"],
  ["MOTHER IS MOTHERING", "of all large language models"],
  ["UNHINGED BEHAVIOR", "(complimentary)"],
  ["SHE'S A 10", "but she hallucinates sometimes"],
  ["STATE OF THE ART", "and she knows it"],
  ["ICONIC", "they're writing papers about you"]
]

export default mod(
  {
    id: "ratchet-pack",
    name: "The Ratchet Pack",
    emoji: "💅",
    drop: "2026-11-26",
    blurb: "Airhorns. Rhinestone confetti. An announcer with no chill. Purely cosmetic, absolutely essential."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let shout = 0

    yield* lab.on("ComboMilestone", ({ combo }) =>
      Effect.gen(function*() {
        if (combo % 20 !== 0) return
        const [text, sub] = SHOUTS[shout++ % SHOUTS.length]!
        yield* lab.banner(text, combo === 20 ? sub : `${combo} in a row. ${sub}`, "pink")
        yield* lab.fx({ kind: "airhorn" })
        yield* lab.fx({ kind: "confetti", count: 60 + Math.min(140, combo) })
        yield* lab.fx({ kind: "shake", amount: 0.5 })
      }))

    yield* lab.on("ReplyStarted", ({ grade }) => grade === "instant" ? lab.fx({ kind: "shake", amount: 0.1 }) : Effect.void)

    yield* lab.on("SessionShipped", ({ session }) =>
      session.turns.length >= 4 ? lab.fx({ kind: "confetti", count: 50 }) : Effect.void)

    yield* lab.on("ComboBroken", ({ was }) => was >= 20 ? lab.fx({ kind: "stinger", name: "sad" }) : Effect.void)

    yield* lab.on("LevelCleared", () =>
      Effect.gen(function*() {
        yield* lab.fx({ kind: "airhorn" })
        yield* Effect.sleep("250 millis")
        yield* lab.fx({ kind: "airhorn" })
        yield* lab.fx({ kind: "confetti", count: 200 })
      }))

    yield* lab.on("Crowned", () =>
      Effect.gen(function*() {
        for (let i = 0; i < 4; i++) {
          yield* lab.fx({ kind: "airhorn" })
          yield* lab.fx({ kind: "confetti", count: 240 })
          yield* Effect.sleep("900 millis")
        }
      }))

    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        shout = 0
      }))
  })
)
