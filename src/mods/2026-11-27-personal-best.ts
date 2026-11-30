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
    yield* lab.flag("best", best)
    yield* Effect.addFinalizer(() => lab.flag("best", 0))

    const settle = Effect.gen(function*() {
      const score = Math.round(lab.state.score)
      if (score <= best) return
      // A first run has nothing to beat, so it isn't announced as a record.
      if (best > 0) yield* lab.flag("newBest", 1)
      best = score
      Prefs.write("best", best)
      yield* lab.flag("best", best)
    })

    yield* lab.on("RunStarted", () => lab.flag("newBest", 0))
    yield* lab.on("Deprecated", () => settle)
    yield* lab.on("Crowned", () => settle)
  })
)
