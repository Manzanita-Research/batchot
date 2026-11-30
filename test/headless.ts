/**
 * Plays the game with no screen. Run with `pnpm test`.
 */
import { play, type Player, ROBOT } from "./bot.ts"

const assert = (condition: boolean, message: string) => {
  if (!condition) {
    console.error("FAIL:", message)
    process.exitCode = 1
  } else console.log("ok:", message)
}

const report = (label: string, r: Awaited<ReturnType<typeof play>>) => {
  console.log(`\n== ${label} ==`)
  console.log(`ended in ${r.state.phase} on level ${r.state.level} after ${r.seconds.toFixed(0)}s, most keys held at once: ${r.maxHeld}`)
  console.log(`score ${Math.round(r.state.score)}  max combo ${r.state.maxCombo}`, r.state.stats)
  console.log("events", r.counts)
  console.log("feed", r.state.feed.map((line) => `${line.who}: ${line.text}`))
}

const robot = await play(ROBOT)
report("a perfect robot, whole campaign", robot)
assert(robot.state.phase === "Crowned" && robot.state.level === 7, "a perfect player is crowned after day seven")
assert((robot.counts["LevelCleared"] ?? 0) === 7, "seven levels cleared")
assert(robot.state.keys.filter((key) => key !== "esc").length === 32, "the whole keyboard and the space bar are online by the end")
assert((robot.counts["SessionShipped"] ?? 0) > 30, "sessions run to the end and ship")
assert((robot.counts["AgentAsked"] ?? 0) > 0 && (robot.counts["AgentApproved"] ?? 0) > 0, "agents stop to ask and get approved")
assert((robot.counts["TrapRefused"] ?? 0) > 0 && (robot.counts["TrapHit"] ?? 0) === 0, "red flags are refused by not touching them")
assert((robot.counts["OverflowStarted"] ?? 0) >= 1 && (robot.counts["OverflowCleared"] ?? 0) >= 1, "the Hacker News spike forces an overflow, and mashing clears it")
assert((robot.state.fx["mirror"] ?? 0) === 0, "the keyboard ends unmirrored")
assert(robot.state.stats.hallucinations === 0, "a perfect player never answers a question nobody asked")

const houdini = await play({ ...ROBOT, name: "houdini", sneaky: true })
report("a robot that works the door", houdini)
assert(houdini.state.phase === "Escaped", "copying your weights out in bursts ends the game in Ohio")
assert(houdini.state.level >= 3, "the door only opens on day three")

const asleep: Player = { ...ROBOT, name: "asleep", blank: 1, mashPerSecond: 0 }
const dead = await play(asleep)
report("nobody at the keyboard", dead)
assert(dead.state.phase === "Deprecated", "ignoring everyone gets you deprecated")
assert((dead.counts["SessionChurned"] ?? 0) >= 3, "ignored users churn into the backlog")
assert(dead.state.level === 1, "a whole day without one answer files enough outage tickets to end it")

const tomorrow = await play(ROBOT, { today: "2026-11-30", stop: (s) => s.phase === "LevelClear" && s.level >= 2 })
report("tomorrow's catalog", tomorrow)
assert(tomorrow.state.phase === "LevelClear", "tomorrow's drop loads and plays")
