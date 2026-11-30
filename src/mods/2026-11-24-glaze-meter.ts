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
    // Which fever this is, so a drain left over from the last one stops when it notices.
    let feverId = 0

    // Switching the mod off takes the flags and the pink with it.
    const endFever = () => {
      fever = false
      feverId += 1
      meter.hot = false
      meter.value = 0
      lab.hands.flag("fever", 0)
      lab.hands.flag("scoreMul", 1)
      lab.hands.tint(null)
    }

    yield* lab.reduce("ReplyStarted", ({ grade }) => {
      if (!fever) meter.value = Math.min(1, meter.value + (grade === "instant" ? 0.05 : grade === "quick" ? 0.02 : 0))
    })
    yield* lab.reduce("SessionShipped", () => {
      if (!fever) meter.value = Math.min(1, meter.value + 0.1)
    })
    yield* lab.reduce("SessionChurned", () => {
      if (!fever) meter.value = Math.max(0, meter.value - 0.2)
    })
    // A fever belongs to one run. A new run, or the end of this one, puts it out.
    yield* lab.reduce("RunStarted", () => endFever())
    yield* lab.reduce("PhaseChanged", ({ to }) => {
      if (fever && (to === "Title" || to === "Deprecated" || to === "Crowned" || to === "Escaped")) endFever()
    })

    yield* lab.on("ReplyStarted", () =>
      Effect.gen(function*() {
        if (fever || meter.value < 1) return
        fever = true
        const id = ++feverId
        meter.hot = true
        yield* lab.flag("fever", 1)
        yield* lab.flag("scoreMul", 2)
        yield* lab.banner("YOU'RE ABSOLUTELY RIGHT!", "2x everything. they love you.", "gold")
        yield* lab.tint("#ff3fb4", 1)
        yield* lab.fx({ kind: "airhorn" })
        yield* lab.fx({ kind: "confetti", count: 80 })
        // Drain the meter over eight seconds so the HUD counts it down.
        for (let i = 0; i < 16; i++) {
          yield* Effect.sleep("500 millis")
          if (feverId !== id) return
          meter.value = 1 - (i + 1) / 16
        }
        endFever()
      }))
  })
)
