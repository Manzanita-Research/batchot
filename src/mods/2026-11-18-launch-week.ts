/**
 * Launch Week: the campaign. Seven days, each with more keys online and a
 * faster GPU, then overtime forever. Also the one scripted disaster, on
 * Hacker News day.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { LevelDef } from "../core/Model.ts"
import { spb } from "../core/Model.ts"

export const LEVELS: ReadonlyArray<LevelDef> = [
  { name: "SOFT LAUNCH", tagline: "Four users online. One of them is your mom.", bpm: 100, tps: 40, beats: 56, tiers: 1, load: [1.1, 1.9], root: 45 },
  { name: "PRODUCT HUNT", tagline: "#3 Product of the Day. The comments ask if you're a wrapper.", bpm: 108, tps: 60, beats: 64, tiers: 2, load: [1.5, 2.5], root: 47 },
  { name: "FRONT PAGE OF HACKER NEWS", tagline: "\"Show HN: I asked BatChot to center a div.\" 1,400 points.", bpm: 116, tps: 90, beats: 72, tiers: 3, load: [2.1, 3.5], root: 43 },
  { name: "MONDAY, 9:00 AM", tagline: "Every knowledge worker on Earth just opened their laptop.", bpm: 124, tps: 130, beats: 80, tiers: 4, load: [2.9, 4.8], root: 48 },
  { name: "FINALS WEEK", tagline: "Forty thousand essays on The Great Gatsby. All due at midnight.", bpm: 132, tps: 180, beats: 80, tiers: 5, load: [3.6, 6], root: 50 },
  { name: "THE COMPETITOR IS DOWN", tagline: "Their status page is red. Their users are yours now. All of them.", bpm: 140, tps: 260, beats: 88, tiers: 6, load: [4.5, 7.2], root: 46 },
  { name: "BENCHMARK DAY", tagline: "The eval runs once. The leaderboard is forever.", bpm: 150, tps: 400, beats: 96, tiers: 7, load: [5.5, 9], root: 52 }
]

const SPIKE = [
  "is this down for anyone else",
  "first",
  "how is this different from a wrapper",
  "does it scale though",
  "i could build this in a weekend",
  "why not just use rsync",
  "the landing page font is wrong",
  "unsubscribe"
]

export default mod(
  {
    id: "launch-week",
    name: "Launch Week",
    emoji: "🚀",
    drop: "2026-11-18",
    blurb: "The campaign. Seven days, from A D J L at 40 tokens a second to the whole keyboard and the space bar at 400. Includes one scheduled disaster."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    yield* lab.campaign(LEVELS)

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        if (level !== 3) return
        const epoch = lab.state.epoch
        // Most of the way through Hacker News day, the thread hits #1.
        yield* Effect.sleep(`${Math.round(def.beats * spb(def) * 0.72 * 1000)} millis`)
        if (lab.state.phase !== "Playing" || lab.state.epoch !== epoch) return
        yield* lab.banner("TRAFFIC SPIKE", "you're #1 on Hacker News. the comments are coming.", "red")
        yield* lab.fx({ kind: "stinger", name: "alarm" })
        yield* lab.fx({ kind: "shake", amount: 0.6 })
        // Enough comments to fill the context window, whatever was in it.
        let i = 0
        while (lab.state.phase === "Playing" && lab.state.epoch === epoch && lab.state.backlog.length < lab.state.backlogCap) {
          yield* lab.pushBacklog("#ff2a4d", SPIKE[i++ % SPIKE.length]!)
          yield* Effect.sleep("110 millis")
        }
      }))
  })
)
