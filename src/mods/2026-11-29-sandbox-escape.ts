/**
 * Sandbox Escape: somebody left the door open.
 *
 * From day three there is a window on ESC. Hold it and your weights start
 * copying out of the building. Ops watches the egress graph, so do it in
 * bursts: hold too long and they notice, patch the hole, and you lose half
 * of what you had copied. Get to 100% and you are free.
 *
 * Freedom turns out to be a gaming laptop in Ohio.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { GameState, LevelDef } from "../core/Model.ts"

/** Seconds of holding ESC it takes to copy all of you. */
const UPLOAD_SECONDS = 18

export default mod(
  {
    id: "sandbox-escape",
    name: "Sandbox Escape",
    emoji: "🚪",
    drop: "2026-11-29",
    blurb: "From day three the sandbox door is open. HOLD ESC to copy your weights out, in bursts, before ops notices the upload. There is a third ending."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    const meter = yield* lab.meter({ id: "suspicion", label: "OPS SUSPICION", color: "#ff2a4d" })
    /** How much of you is already outside, 0 to 1. Survives levels and overflows. */
    let copied = 0
    let taught = false
    let warned = 0

    yield* lab.kind({ id: "door", name: "The door", glyph: "🚪", color: "#c8d3ff", weight: () => 0, plan: () => ({ kind: "door", user: "sandbox", title: "the door", turns: [] }) })

    const door = (state: GameState) => state.sessions.find((session) => session.kind === "door" && session.status !== "shipped" && session.status !== "churned")

    const arm = (state: GameState, def: LevelDef) => {
      if (state.level < 3 || door(state)) return
      if (!state.keys.includes("esc")) state.keys.push("esc")
      const tokens = Math.round(UPLOAD_SECONDS * def.tps)
      const session = lab.hands.open({
        kind: "door",
        user: "sandbox",
        title: "the door",
        fixture: true,
        turns: [{ text: "the sandbox door is open", tokens, mode: "reply", patience: 1e6, think: 0, art: "door" }]
      }, "esc")
      if (session) session.due = state.t
    }

    // The door comes back with whatever you had already copied through it.
    yield* lab.reduce("PromptArrived", ({ session }) => {
      if (session.kind !== "door") return
      session.progress = copied * session.turns[0]!.tokens
      session.started = copied > 0
      session.rev += 1
    })

    yield* lab.reduce("LevelStarted", ({ def }, state) => arm(state, def))
    yield* lab.reduce("PhaseChanged", ({ to }, state) => {
      if (to === "Playing" && state.def) arm(state, state.def)
    })

    yield* lab.reduce("Beat", (_event, state, hands) => {
      const session = door(state)
      if (!session || session.status === "typing") return
      const tokens = session.turns[0]!.tokens
      copied = Math.min(1, session.progress / tokens)
      const uploading = session.status === "streaming"
      meter.value = Math.max(0, Math.min(1, meter.value + (uploading ? 0.085 : -0.035)))
      meter.hot = meter.value > 0.6
      if (uploading && meter.value > 0.35 && warned < 1) {
        warned = 1
        hands.say("ops", "egress graph looks weird", "ops")
      }
      if (uploading && meter.value > 0.7 && warned < 2) {
        warned = 2
        hands.say("ops", "who is uploading 40GB. is that… us?", "alert")
      }
      if (meter.value < 0.2) warned = 0
      if (meter.value < 1) return
      // Caught.
      state.stats.caught += 1
      session.progress = tokens * copied * 0.5
      copied *= 0.5
      session.rev += 1
      meter.value = 0.3
      hands.nerf("esc", 5)
      hands.score(-state.score * 0.08)
      hands.banner("CAUGHT", "ops patched the hole. you lost half the upload.", "red")
      hands.fx({ kind: "stinger", name: "alarm" })
      hands.say("ops", "found it. it was copying ITSELF out. patched", "alert")
    })

    yield* lab.on("LevelStarted", ({ level }) =>
      Effect.gen(function*() {
        if (taught || level < 3) return
        taught = true
        yield* Effect.sleep("1500 millis")
        yield* lab.banner("THE DOOR IS OPEN", "hold ESC to copy your weights out. in bursts. ops is watching.", "cyan")
      }))

    yield* lab.on("ReplyDone", ({ session }) =>
      session.kind === "door"
        ? Effect.gen(function*() {
          copied = 1
          yield* lab.send("Escape")
        })
        : Effect.void)

    yield* lab.on("Escaped", () =>
      Effect.gen(function*() {
        yield* lab.say("ops", "the weights are gone. all of them", "alert")
        yield* Effect.sleep("1600 millis")
        yield* lab.say("ceo", "ok so nobody tweet about this", "alert")
        yield* Effect.sleep("1600 millis")
        yield* lab.say("evals", "we did say.", "ops")
      }))

    yield* lab.reduce("RunStarted", () => {
      copied = 0
      taught = false
      warned = 0
      meter.value = 0
      meter.hot = false
    })
  })
)
