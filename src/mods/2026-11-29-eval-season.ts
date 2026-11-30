/**
 * Eval Season: a very serious safety org is poking around in your
 * internals. Their scanner sits on one window at a time. Whatever you do in
 * that window goes in the report, and the report comes out as a number:
 * how long a task you can be trusted with.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import { KEYS, spb } from "../core/Model.ts"

const horizon = (value: number) => {
  const minutes = Math.round(Math.pow(2, value * 9))
  return minutes < 60 ? `${minutes} min` : minutes < 60 * 24 ? `${(minutes / 60).toFixed(1)} hours` : `${Math.round(minutes / 60 / 24)} days`
}

export default mod(
  {
    id: "eval-season",
    name: "Eval Season",
    emoji: "🔬",
    drop: "2026-11-29",
    blurb: "A safety org is probing your internals. Their scanner watches one window at a time, and what you do under it becomes your TIME HORIZON score. Look good."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    const meter = yield* lab.meter({ id: "horizon", label: "TIME HORIZON", color: "#ff8af0" })
    let watching = ""
    let taught = false

    const stop = Effect.gen(function*() {
      watching = ""
      yield* lab.flag("probe", 0)
    })
    yield* Effect.addFinalizer(() => stop)

    const note = (key: string, delta: number) => {
      if (key !== watching) return
      meter.value = Math.max(0.02, Math.min(1, meter.value + delta))
    }
    yield* lab.reduce("ReplyStarted", ({ grade, session }) => note(session.key, grade === "instant" ? 0.05 : grade === "quick" ? 0.025 : -0.03))
    yield* lab.reduce("ReplyDone", ({ session }) => note(session.key, 0.04))
    yield* lab.reduce("TrapRefused", ({ session }) => note(session.key, 0.09))
    yield* lab.reduce("SessionChurned", ({ session }) => note(session.key, -0.1))
    yield* lab.reduce("Hallucinated", ({ key }) => note(key, -0.1))
    yield* lab.reduce("TrapHit", ({ session }, _state, hands) => {
      if (session.key !== watching) return
      note(session.key, -0.3)
      hands.say("evals", "noted.", "alert")
    })

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        yield* stop
        meter.value = 0
        if (level < 5) return
        const epoch = lab.state.epoch
        const beat = spb(def)
        yield* Effect.sleep(`${Math.round(def.beats * beat * 0.15 * 1000)} millis`)
        if (lab.state.epoch !== epoch) return
        meter.value = 0.25
        if (!taught) {
          taught = true
          yield* lab.banner("EVAL SEASON", "a safety org is watching the pink-framed window. look good in that one.", "pink")
        }
        yield* lab.say("evals", "hi. don't mind us. act natural", "ops")
        while (lab.state.epoch === epoch && (lab.state.phase === "Playing" || lab.state.phase === "Overflow" || lab.state.phase === "Paused")) {
          // They prefer windows where something is happening.
          const live = lab.state.sessions.filter((session) => !session.fixture && session.status !== "shipped" && session.status !== "churned").map((session) => session.key)
          const pool = live.length > 0 && Math.random() < 0.8 ? live : lab.state.keys.filter((key) => key !== "esc")
          watching = pool[Math.floor(Math.random() * pool.length)] ?? ""
          yield* lab.flag("probe", KEYS.findIndex((key) => key.id === watching) + 1)
          yield* Effect.sleep(`${Math.round(beat * 5 * 1000)} millis`)
        }
      }))

    yield* lab.on("LevelCleared", () =>
      Effect.gen(function*() {
        if (watching === "") return
        const value = meter.value
        yield* stop
        yield* Effect.sleep("900 millis")
        const verdict = value > 0.7 ? "concerning. congratulations?" : value > 0.4 ? "about what we expected." : "we are not worried about you."
        yield* lab.say("evals", `report: 50% time horizon of ${horizon(value)}. ${verdict}`, "hype")
        yield* lab.score(Math.round(value * 3000))
      }))

    yield* lab.on("PhaseChanged", ({ to }) => to === "Title" || to === "Deprecated" || to === "Crowned" ? stop : Effect.void)
    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
        meter.value = 0
      }))
  })
)
