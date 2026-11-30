/**
 * The Backlog: every user who gives up on you leaves their prompt behind.
 * Let twelve pile up in your context window and you have about six seconds
 * to mash your way out.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

export default mod(
  {
    id: "the-backlog",
    name: "The Backlog",
    emoji: "📚",
    drop: "2026-11-19",
    blurb: "Every user you leave on read piles up in your context window. Fill it and you get six seconds to MASH EVERYTHING or be deprecated."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let warned = false

    yield* lab.reduce("SessionChurned", ({ session, text }, state, hands) => {
      if (state.phase === "Playing") hands.pushBacklog(session.color, text)
    })
    yield* lab.reduce("TrapHit", (_event, _state, hands) => {
      hands.pushBacklog("#ff2a4d", "incident review")
      hands.pushBacklog("#ff2a4d", "apology blog post")
    })
    // A whole day without one answer is not a quiet day. It is an outage, and
    // every ticket from it lands at once at closing time.
    let answered = false
    yield* lab.reduce("LevelStarted", () => {
      answered = false
    })
    yield* lab.reduce("ReplyStarted", ({ session }) => {
      if (!session.fixture) answered = true
    })
    yield* lab.reduce("Beat", ({ beat }, state, hands) => {
      if (answered || state.phase !== "Playing" || !state.def || beat !== state.def.beats) return
      answered = true
      hands.say("pagerduty", "nobody has answered anyone all day. filing it all at once", "alert")
      while (state.phase === "Playing" && state.backlog.length < state.backlogCap) hands.pushBacklog("#ff2a4d", "outage ticket")
    })

    // Ten clean answers in a row buys one back. So does seeing a session through.
    yield* lab.reduce("ComboMilestone", (_event, _state, hands) => hands.popBacklog(1))
    yield* lab.reduce("SessionShipped", ({ session }, _state, hands) => {
      if (!session.cron) hands.popBacklog(1)
    })

    yield* lab.on("BacklogChanged", ({ size }) =>
      Effect.gen(function*() {
        const danger = size >= lab.state.backlogCap - 3
        if (danger && !warned && lab.state.phase === "Playing") {
          warned = true
          yield* lab.say("pagerduty", `queue depth ${size}/${lab.state.backlogCap}. somebody do something`, "alert")
          yield* lab.fx({ kind: "stinger", name: "alarm" })
        }
        if (!danger) warned = false
      }))

    yield* lab.on("OverflowStarted", () =>
      Effect.gen(function*() {
        yield* lab.fx({ kind: "shake", amount: 1 })
        yield* lab.fx({ kind: "flash", color: "#ff2a4d" })
        yield* lab.say("pagerduty", "CONTEXT WINDOW FULL. MASH. MASH. MASH.", "alert")
      }))

    yield* lab.on("OverflowCleared", () =>
      Effect.gen(function*() {
        yield* lab.banner("QUEUE CLEARED", "+1,500. nobody will ever know.", "gold")
        yield* lab.fx({ kind: "confetti", count: 120 })
        yield* lab.fx({ kind: "stinger", name: "fanfare" })
      }))
  })
)
