/**
 * Personal Best: your highest score, kept in this browser. Beat it and the
 * end screen says so.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import * as Prefs from "../core/Prefs.ts"

export default mod(
  {
    id: "personal-best",
    name: "Personal Best",
    emoji: "🏆",
    drop: "2026-11-27",
    blurb: "Remembers your highest score in this browser."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    const saved = Prefs.read<unknown>("best", 0)
    let best = typeof saved === "number" && Number.isFinite(saved) ? saved : 0
    // The record this run is trying to beat. Overtime can settle more than once.
    let toBeat = best
    // Switching the mod off takes both flags with it.
    yield* lab.flag("best", best)

    const settle = () => {
      const score = Math.round(lab.state.score)
      if (score <= best) return
      // A first run has nothing to beat, so it isn't announced as a record.
      if (toBeat > 0) lab.hands.flag("newBest", 1)
      best = score
      Prefs.write("best", best)
      lab.hands.flag("best", best)
    }

    yield* lab.reduce("RunStarted", () => {
      toBeat = best
      lab.hands.flag("newBest", 0)
    })
    yield* lab.reduce("Deprecated", settle)
    yield* lab.reduce("Crowned", settle)
    yield* lab.reduce("Escaped", settle)
    // Quitting from overtime keeps what you scored after the crown.
    yield* lab.reduce("PhaseChanged", ({ to }, state) => {
      if (to === "Title" && state.won) settle()
    })
  })
)
