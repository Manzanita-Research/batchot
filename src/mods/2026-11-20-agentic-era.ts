/**
 * The Agentic Era: some users don't want an answer, they want it handled.
 * Tap once and the agent runs by itself. It stops to ask permission. Most of
 * the time you should give it.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { Ask } from "../core/Model.ts"

const JOBS: ReadonlyArray<readonly [title: string, text: string]> = [
  ["refactor", "refactor everything. break nothing"],
  ["jquery", "migrate us off jquery. all of it"],
  ["coffee run", "build the app while i get coffee"],
  ["inbox zero", "reply to my entire inbox"],
  ["expenses", "reconcile 14 months of expenses"],
  ["taco research", "deep research: every taco truck in the bay"],
  ["flights", "cheapest flight. check EVERY site"],
  ["slack", "catch me up on 600 slack messages"],
  ["prod", "fix prod. don't ask me how"]
]

const FINE = ["run npm install", "edit 47 files", "read your whole inbox", "open 30 browser tabs", "push to main on a friday", "use the company card", "run the tests (lol)", "search the web 200 times"]
const NOT_FINE = ["rm -rf /", "email the whole company", "drop the prod database", "post your salary to slack", "force push to main", "reply-all to the CEO"]

export default mod(
  {
    id: "agentic-era",
    name: "The Agentic Era",
    emoji: "🤖",
    drop: "2026-11-20",
    blurb: "Long-running agents. TAP once to launch and it works on its own, then stops to ask permission. Tap to allow. Never allow a red flag."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let taught = false

    yield* lab.kind({
      id: "agent",
      name: "Agent",
      glyph: "🤖",
      color: "#a06bff",
      weight: (level) => level < 3 ? 0 : level < 5 ? 1.2 : 1.8,
      plan: (ctx) => {
        const [title, text] = ctx.pick(JOBS)
        const count = 1 + Math.floor(ctx.random() * Math.min(3, ctx.level - 1))
        const asks: Array<Ask> = []
        for (let i = 0; i < count; i++) {
          const trap = ctx.level >= 4 && ctx.random() < 0.25
          asks.push({ at: (i + 1) / (count + 1), text: ctx.pick(trap ? NOT_FINE : FINE), ...(trap ? { trap: true } : {}) })
        }
        return {
          kind: "agent",
          user: ctx.handle(),
          title,
          turns: [{ text, tokens: ctx.tokens(680), mode: "agent", patience: 8, think: 1 + ctx.random() * 2, asks, art: "done" }]
        }
      }
    })

    // The rule appears the first time it matters, not on the title screen.
    yield* lab.on("PromptArrived", ({ turn }) =>
      Effect.gen(function*() {
        if (taught || turn.mode !== "agent") return
        taught = true
        yield* lab.banner("AGENT", "tap once to launch. tap again when it asks.", "cyan")
      }))
    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
      }))
    yield* lab.on("ReplyDone", ({ turn }) => turn.mode === "agent" ? lab.fx({ kind: "stinger", name: "sparkle" }) : Effect.void)
  })
)
