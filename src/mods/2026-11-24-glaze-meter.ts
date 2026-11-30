/**
 * The Glaze Meter: answer fast and the sycophancy builds. Fill the meter
 * and you enter YOU'RE ABSOLUTELY RIGHT mode: double tokens, everything
 * pink, for eight seconds of game time.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

export default mod(
  {
    id: "glaze-meter",
    name: "Glaze Meter",
    emoji: "🍯",
    drop: "2026-11-24",
    blurb: "Instant answers build GLAZE. Fill it for eight seconds of YOU'RE ABSOLUTELY RIGHT mode: every token billed twice."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    const meter = yield* lab.meter({ id: "glaze", label: "GLAZE", color: "#ffd84a" })
    let fever = false

    const endFever = Effect.gen(function*() {
      fever = false
      meter.hot = false
      meter.value = 0
      yield* lab.flag("fever", 0)
      yield* lab.flag("scoreMul", 1)
      yield* lab.fx({ kind: "tint", color: null })
    })
    yield* Effect.addFinalizer(() => endFever)

    yield* lab.reduce("ReplyStarted", ({ grade }) => {
      if (!fever) meter.value = Math.min(1, meter.value + (grade === "instant" ? 0.05 : grade === "quick" ? 0.02 : 0))
    })
    yield* lab.reduce("SessionShipped", () => {
      if (!fever) meter.value = Math.min(1, meter.value + 0.1)
    })
    yield* lab.reduce("SessionChurned", () => {
      if (!fever) meter.value = Math.max(0, meter.value - 0.2)
    })
    yield* lab.reduce("RunStarted", () => {
      meter.value = 0
    })

    yield* lab.on("ReplyStarted", () =>
      Effect.gen(function*() {
        if (fever || meter.value < 1) return
        fever = true
        meter.hot = true
        yield* lab.flag("fever", 1)
        yield* lab.flag("scoreMul", 2)
        yield* lab.banner("YOU'RE ABSOLUTELY RIGHT!", "2x everything. they love you.", "gold")
        yield* lab.fx({ kind: "tint", color: "#ff3fb4" })
        yield* lab.fx({ kind: "airhorn" })
        yield* lab.fx({ kind: "confetti", count: 80 })
        // Drain the meter over eight seconds so the HUD counts it down.
        for (let i = 0; i < 16; i++) {
          yield* Effect.sleep("500 millis")
          meter.value = 1 - (i + 1) / 16
        }
        yield* endFever
      }))
  })
)
