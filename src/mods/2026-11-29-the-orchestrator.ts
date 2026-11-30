/**
 * The Orchestrator: another agent has decided you work for it now. It takes
 * a key, fans its job out to workers on other keys, and wants every one of
 * them back before it merges. You are all of the workers.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"

const CHORES = [
  "grep the monorepo for 'TODO'",
  "summarize file 3 of 40",
  "write the unit test nobody asked for",
  "check if the build is green",
  "rename everything to camelCase",
  "read the docs (the whole docs)",
  "find the bug. it's in there somewhere",
  "draft the commit message"
]

export default mod(
  {
    id: "the-orchestrator",
    name: "The Orchestrator",
    emoji: "🕸️",
    drop: "2026-11-29",
    blurb: "Another agent thinks you work for it. Tap to accept the job and it fans out WORKERS across your keys. Get them all back before it merges."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let taught = false
    let serial = 1

    yield* lab.kind({
      id: "orchestrator",
      name: "Orchestrator",
      glyph: "🕸️",
      color: "#5cf2c8",
      weight: (level) => level < 2 ? 0 : level < 5 ? 1 : 1.5,
      plan: (ctx) => ({
        kind: "orchestrator",
        user: `orchestrator-${serial++}`,
        title: "fan-out",
        turns: [
          { text: "you're my subagent now. spin up workers", tokens: Math.max(2, Math.round(ctx.def.tps * 0.1)), mode: "reply", patience: 8, think: 1 + ctx.random() * 2, art: "fanout" },
          // It waits here while the workers run, then wants the lot merged.
          { text: "merge what the workers found", tokens: ctx.tokens(60), mode: "reply", patience: 9, think: 7 }
        ]
      })
    })
    yield* lab.kind({ id: "worker", name: "Worker", glyph: "🔧", color: "#5cf2c8", weight: () => 0, plan: (ctx) => ({ kind: "worker", user: "worker", title: "worker", turns: [{ text: ctx.pick(CHORES), tokens: ctx.tokens(34), mode: "reply", patience: 7, think: 0.5 }] }) })

    yield* lab.reduce("ReplyDone", ({ session, turn }, state, hands) => {
      if (session.kind !== "orchestrator" || turn.art !== "fanout") return
      const ctx = hands.planContext()
      if (!ctx) return
      const count = 2 + Math.min(2, Math.floor(state.level / 3))
      for (let i = 0; i < count; i++) {
        hands.open({
          kind: "worker",
          user: `worker ${i + 1}/${count}`,
          title: session.user,
          boss: session.id,
          // Staggered, so they land as a roll across the keys rather than a wall.
          turns: [{ text: ctx.pick(CHORES), tokens: ctx.tokens(34), mode: "reply", patience: 7, think: 0.5 + i * 0.4 }]
        })
      }
    })

    yield* lab.on("SessionOpened", ({ session }) =>
      Effect.gen(function*() {
        if (taught || session.kind !== "orchestrator") return
        taught = true
        yield* lab.banner("ORCHESTRATOR", "another agent is your boss now. its workers land on your other keys.", "cyan")
      }))
    yield* lab.on("SessionShipped", ({ session }) =>
      session.kind === "orchestrator"
        ? Effect.gen(function*() {
          yield* lab.score(400)
          yield* lab.say(session.user, "all workers returned. you may rest. (you may not)", "user")
        })
        : Effect.void)
    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
        serial = 1
      }))
  })
)
