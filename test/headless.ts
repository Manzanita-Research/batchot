/**
 * Plays the game with no screen. Run with `pnpm test`.
 */
import { SubscriptionRef } from "effect"
import type { Plan } from "../src/core/Model.ts"
import { advance, boot, play, type Player, ROBOT } from "./bot.ts"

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

// ------------------------------------------------------------ the fine print

/** Start a run and wait for day one to begin. */
const dayOne = async (options: Parameters<typeof boot>[0] = {}) => {
  const booted = await boot(options)
  booted.engine.phase.sendUnsafe("Start")
  await advance(booted.engine, 30, () => booted.engine.state.phase === "Playing")
  return booted
}

const reply = (tokens: number) => {
  const plan: Plan = { kind: "chat", user: "tester", title: "test", turns: [{ text: "test", tokens, mode: "reply", patience: 40, think: 0.1 }] }
  return plan
}

{
  const { runtime, engine } = await dayOne()
  const word = engine.open(reply(3))
  await advance(engine, 2, () => word?.status === "waiting")
  if (word) {
    // Down and up inside one frame.
    engine.keyDown(word.key)
    engine.keyUp(word.key)
    await advance(engine, 0.5)
  }
  assert(word?.status === "shipped", "a one-word answer tapped faster than a frame still ships")
  await runtime.dispose()
}

{
  // Someone who is here but hasn't asked yet.
  const { runtime, engine } = await dayOne()
  const s = engine.state
  const slow = engine.open({ kind: "chat", user: "tester", title: "test", turns: [{ text: "test", tokens: 3, mode: "reply", patience: 40, think: 8 }] })
  if (slow) engine.keyDown(slow.key)
  const early = s.judgement
  if (slow) engine.keyUp(slow.key)
  assert(slow?.status === "typing" && early?.word === "TOO SOON", `a key pressed while its user is still typing is told why (${early?.word}: ${early?.quip})`)
  assert(s.stats.hallucinations === 1, "and it still counts as answering a question nobody asked")
  const empty = s.keys.find((key) => !s.sessions.some((session) => session.key === key))
  if (empty) {
    engine.keyDown(empty)
    engine.keyUp(empty)
  }
  assert(s.judgement?.word === "HALLUCINATED", "a key with nobody on it is still a plain hallucination")
  await advance(engine, 8, () => slow?.status === "waiting")
  if (slow) {
    engine.keyDown(slow.key)
    engine.keyUp(slow.key)
    await advance(engine, 0.5)
  }
  assert(slow?.status === "shipped", "and once the message lands, the same key answers it")
  await runtime.dispose()
}

{
  const { runtime, engine } = await dayOne()
  const tps = engine.state.def!.tps
  const held = engine.open(reply(tps * 4))
  const mashed = engine.open(reply(tps * 4))
  const heard: Array<string> = []
  engine.listen("ReplyStarted", ({ session }) => heard.push(session.status))
  await advance(engine, 2, () => held?.status === "waiting" && mashed?.status === "waiting")
  if (held && mashed) {
    engine.keyDown(held.key)
    await advance(engine, 1)
    engine.keyUp(held.key)
    // Twenty presses in the same second, each held for a frame.
    for (let i = 0; i < 20; i++) {
      engine.keyDown(mashed.key)
      await advance(engine, 1 / 120)
      engine.keyUp(mashed.key)
      await advance(engine, 5 / 120)
    }
  }
  const h = held?.progress ?? 0
  const m = mashed?.progress ?? Infinity
  console.log(`one second of holding: ${h.toFixed(1)} tokens. one second of mashing: ${m.toFixed(1)} tokens`)
  assert(h > tps * 0.9 && m <= h, "mashing a long reply is never faster than holding it")
  assert(heard.length > 0 && heard.every((status) => status === "streaming"), "a reply is already streaming when it is heard to start, so its note can sustain")

  // Pausing with a key down lets go of it properly.
  const letGo: Array<string> = []
  engine.listen("KeyUp", ({ key }) => letGo.push(`up ${key}`))
  engine.listen("ReplyPaused", ({ session }) => letGo.push(`paused ${session.key}`))
  if (held) {
    engine.keyDown(held.key)
    engine.phase.sendUnsafe("Pause")
    await advance(engine, 0.1)
  }
  assert(engine.state.phase === "Paused" && held !== null && letGo.includes(`up ${held.key}`) && letGo.includes(`paused ${held.key}`) && !engine.state.held[held.key], "pausing mid-hold lets go of the key and pauses the reply")
  await runtime.dispose()
}

{
  // Every mod off and back on in the middle of day six, with the swarm up.
  let tint: string | null = null
  let done = false
  const leftovers: Array<string> = []
  const toggled = await play(ROBOT, {
    poke: async ({ engine, mods, runtime }) => {
      const s = engine.state
      if (done || s.level !== 6 || s.phase !== "Playing" || (s.fx["swarm"] ?? 0) === 0) return
      done = true
      engine.listen("Fx", ({ fx }) => {
        if (fx.kind === "tint") tint = fx.color
      })
      const on = (await runtime.runPromise(SubscriptionRef.get(mods.status))).filter((m) => m.enabled && !m.core)
      for (const m of on) {
        await runtime.runPromise(mods.toggle(m.id))
        const fx = Object.keys(s.fx)
        if (m.id === "the-swarm" && (fx.includes("swarm") || fx.includes("tpsMul") || tint === "#0c5a2c")) leftovers.push("the swarm")
        await runtime.runPromise(mods.toggle(m.id))
      }
      for (const m of on) await runtime.runPromise(mods.toggle(m.id))
      const core = (await runtime.runPromise(SubscriptionRef.get(mods.status))).filter((m) => m.enabled).map((m) => m.id)
      console.log("still on, because the game needs them:", core)
      for (const [name, value] of Object.entries(s.fx)) leftovers.push(`fx.${name} = ${value}`)
      for (const meter of s.meters) leftovers.push(`meter ${meter.id}`)
      if (tint !== null) leftovers.push(`tint ${tint}`)
      for (const m of on) await runtime.runPromise(mods.toggle(m.id))
    }
  })
  report("every mod off and on again on day six", toggled)
  assert(done, "the swarm showed up on day six to be switched off")
  assert(leftovers.length === 0, `switching mods off leaves nothing behind${leftovers.length ? ` (left: ${leftovers.join(", ")})` : ""}`)
  assert(toggled.state.phase === "Crowned", "and the run plays on to the crown")
}

assert(houdini.fx["best"] === Math.round(houdini.state.score) && houdini.fx["best"]! > 0, "escaping sets a personal best")

{
  let day = "2026-11-29"
  const { runtime, engine, mods } = await dayOne({ today: () => day })
  const texter = async () => (await runtime.runPromise(SubscriptionRef.get(mods.status))).find((m) => m.id === "double-texter")
  assert((await texter())?.locked === true, "tomorrow's drop is locked today")
  day = "2026-11-30"
  await runtime.runPromise(mods.recheck)
  await advance(engine, 1)
  assert((await texter())?.enabled === false, "midnight in the middle of a run changes nothing")
  engine.phase.sendUnsafe("Pause")
  await advance(engine, 0.1)
  engine.phase.sendUnsafe("Quit")
  await advance(engine, 0.5)
  const after = await texter()
  assert(engine.state.phase === "Title" && after?.locked === false && after.enabled, "back on the title, the new drop is there")
  await runtime.dispose()
}

{
  let quitAt = 0
  let crowned = 0
  let bad = ""
  const overtime = await play(ROBOT, {
    overtime: true,
    maxMinutes: 30,
    stop: (s) => {
      if (s.phase === "Crowned" && crowned === 0) crowned = s.score
      const numbers = [s.score, s.t, s.mult, ...s.sessions.map((session) => session.progress), ...s.meters.map((meter) => meter.value)]
      if (numbers.some((n) => !Number.isFinite(n))) bad ||= `a number went bad on level ${s.level}`
      if (s.overflow && s.overflow.need > 90) bad ||= `an overflow needed ${s.overflow.need}`
      if (s.sessions.length > 40) bad ||= `${s.sessions.length} sessions on level ${s.level}`
      return s.phase === "Title" && quitAt > 0
    },
    poke: ({ engine }) => {
      const s = engine.state
      if (s.level >= 10 && s.phase === "Playing" && s.t > 10) {
        quitAt = s.score
        engine.phase.sendUnsafe("Pause")
      }
      if (s.phase === "Paused") engine.phase.sendUnsafe("Quit")
    }
  })
  report("overtime, then quitting from the pause menu", overtime)
  assert(bad === "" && overtime.state.level === 0 && quitAt > 0, `three overtime days play out and stay sane${bad ? ` (${bad})` : ""}`)
  assert(crowned > 0 && overtime.fx["best"] === Math.round(overtime.state.score) && overtime.state.score > crowned, "quitting from overtime keeps the overtime score as the best")
}
