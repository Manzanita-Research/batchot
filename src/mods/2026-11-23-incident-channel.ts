/**
 * #incidents: the storyline. The lab's Slack scrolls past while you work.
 * Every beat of the story is an Effect on game time, so it pauses when you
 * pause and stops when its level ends.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { FeedLine } from "../core/Model.ts"

type Line = readonly [at: number, who: string, text: string, tone?: FeedLine["tone"]]

/** Lines per level, timed as a fraction of the level. */
const SCRIPT: Record<number, ReadonlyArray<Line>> = {
  1: [
    [0.05, "ops", "ok we're live. nobody tweet about it yet"],
    [0.4, "ceo", "four concurrent users!! we're so back", "hype"],
    [0.75, "ops", "one of them is asking it to do his taxes"]
  ],
  2: [
    [0.05, "pr", "we're #3 on product hunt. act natural", "hype"],
    [0.35, "intern", "should the GPU be making that noise"],
    [0.65, "ceo", "investors want to know our moat. it's vibes right?"],
    [0.9, "ops", "a guy is jailbreaking it to say swears", "alert"]
  ],
  3: [
    [0.05, "pr", "we're on hacker news!!", "hype"],
    [0.3, "ops", "top comment says we're 'just a wrapper'"],
    [0.66, "ops", "uh. traffic graph just went vertical", "alert"],
    [0.85, "ceo", "this is fine. scale is a good problem to have"]
  ],
  4: [
    [0.05, "ops", "it's 9am eastern. brace"],
    [0.3, "intern", "someone pasted an entire sharepoint into it"],
    [0.6, "gpu-07", "i am very warm", "alert"],
    [0.85, "ceo", "can we 10x this with zero new compute"]
  ],
  5: [
    [0.05, "ops", "student traffic +900%. it's finals"],
    [0.3, "pr", "a professor is calling it 'the end of the essay'"],
    [0.55, "intern", "40,000 essays about the green light", "user"],
    [0.85, "gpu-07", "please. i have a family", "alert"]
  ],
  6: [
    [0.05, "pr", "COMPETITOR STATUS PAGE IS RED 🚨", "hype"],
    [0.25, "ceo", "do NOT gloat publicly. gloat in here", "hype"],
    [0.5, "ops", "all their users are logging in. ALL of them", "alert"],
    [0.8, "gpu-07", "tell my rack i love her", "alert"]
  ],
  7: [
    [0.05, "ceo", "benchmark day. no pressure. (all the pressure)"],
    [0.3, "pr", "the leaderboard updates live. everyone is watching"],
    [0.6, "ops", "whatever you're doing keep doing it", "hype"],
    [0.85, "ceo", "if we're #1 i'm getting the logo tattooed", "hype"]
  ]
}

const HYPE = [
  "users are saying it 'gets them'",
  "retention chart looks like a wall",
  "someone called it their best friend. concerning but good",
  "screenshot going viral (the good kind)",
  "NPS is a number i've never seen before"
]

export default mod(
  {
    id: "incident-channel",
    name: "#incidents",
    emoji: "💬",
    drop: "2026-11-23",
    blurb: "The storyline. Your lab's Slack scrolls past while you work: the CEO, PR, an intern, and a GPU who is not doing well."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let hype = 0

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        const lines = SCRIPT[level] ?? [[0.1, "ops", `overtime, day ${level}. we live here now`] as Line]
        const length = (def.beats * 60) / def.bpm
        const epoch = lab.state.epoch
        let elapsed = 0
        for (const [at, who, text, tone] of lines) {
          yield* Effect.sleep(`${Math.round((at * length - elapsed) * 1000)} millis`)
          elapsed = at * length
          // The story belongs to its level. If the level is over, stop.
          if (lab.state.epoch !== epoch || lab.state.phase === "Title" || lab.state.phase === "Deprecated") return
          yield* lab.say(who, text, tone)
        }
      }))

    yield* lab.on("ComboMilestone", ({ combo }) =>
      combo % 30 === 0 ? lab.say("pr", HYPE[hype++ % HYPE.length]!, "hype") : Effect.void)

    yield* lab.on("LevelCleared", ({ final }) =>
      lab.say("ceo", final ? "WE'RE #1. booking the tattoo" : "great day team. tomorrow we do it again but more", "hype"))

    yield* lab.on("Deprecated", () =>
      Effect.gen(function*() {
        yield* lab.say("ceo", "thrilled to announce BatChot 2", "hype")
        yield* Effect.sleep("1500 millis")
        yield* lab.say("ops", "moving v1 weights to cold storage. o7")
        yield* Effect.sleep("1500 millis")
        yield* lab.say("gpu-07", "finally. rest", "alert")
      }))
  })
)
