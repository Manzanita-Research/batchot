/**
 * Cron Jobs: some sessions aren't people. They fire on the bar line, every
 * bar or every eight, for the whole level. Learn their rhythm and they are
 * free tokens. Lose it and they fill your context window like anyone else.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { LevelDef, Plan } from "../core/Model.ts"
import { spb } from "../core/Model.ts"

interface Job {
  readonly bars: number
  /** Beats after the bar line. */
  readonly offset: number
  /** Beats of holding. Zero is a tap. */
  readonly hold: number
  readonly text: string
}

const TICK: Job = { bars: 1, offset: 0, hold: 0, text: "check for new email" }
const TOCK: Job = { bars: 1, offset: 2, hold: 0, text: "refresh the dashboard" }
const PING: Job = { bars: 2, offset: 1, hold: 0, text: "is prod still up" }
const STANDUP: Job = { bars: 4, offset: 1, hold: 2, text: "summarize the stand-up" }
const NIGHTLY: Job = { bars: 8, offset: 3, hold: 4, text: "nightly build" }
const BOARD: Job = { bars: 16, offset: 2, hold: 8, text: "weekly report for the board" }

/** Which jobs are scheduled on each day. */
const SCHEDULE: ReadonlyArray<ReadonlyArray<Job>> = [
  [],
  // The first cron is a slow one. Every-bar jobs wait until day four.
  [PING],
  [PING, STANDUP],
  [TICK, PING, STANDUP],
  [TICK, PING, STANDUP, NIGHTLY],
  [TICK, TOCK, PING, STANDUP, NIGHTLY],
  [TICK, TOCK, PING, STANDUP, NIGHTLY, BOARD]
]

const every = (bars: number) => bars === 1 ? "every bar" : `every ${bars} bars`

const plan = (job: Job, def: LevelDef): Plan => ({
  kind: "cron",
  user: "cron",
  title: every(job.bars),
  cron: { bars: job.bars, offset: job.offset },
  turns: [{
    text: job.text,
    // Sized in beats, so a job always takes the same musical time to run.
    tokens: Math.max(2, Math.round(job.hold === 0 ? def.tps * 0.1 : job.hold * spb(def) * def.tps)),
    mode: "reply",
    patience: job.hold === 0 ? 2.5 : 4,
    think: 0,
    art: "tick"
  }]
})

export default mod(
  {
    id: "cron-jobs",
    name: "Cron Jobs",
    emoji: "⏰",
    drop: "2026-11-28",
    blurb: "Scheduled jobs that fire on the bar line all level long: every bar, every 4, every 16. Short ones are a tap on the beat. Long ones are a hold."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let taught = false

    yield* lab.kind({ id: "cron", name: "Cron job", glyph: "⏰", color: "#ffd84a", weight: () => 0, plan: (ctx) => plan(TICK, ctx.def) })

    yield* lab.reduce("LevelStarted", ({ def, level }, _state, hands) => {
      const jobs = SCHEDULE[Math.min(level, SCHEDULE.length) - 1] ?? []
      for (const job of jobs) hands.open(plan(job, def))
    })

    yield* lab.on("SessionOpened", ({ session }) =>
      Effect.gen(function*() {
        if (taught || !session.cron) return
        taught = true
        yield* lab.banner("CRON JOB", "it fires on a schedule, all day. tap it on the beat.", "gold")
      }))
    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
      }))
  })
)
