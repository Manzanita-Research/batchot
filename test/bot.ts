/**
 * A player made of numbers. It watches the wall the way a person would:
 * it notices a prompt after a reaction time (longer when a lot is going
 * on), holds the key until the reply is done, has only so many fingers,
 * sometimes blanks on a prompt entirely, and mashes at a finite speed.
 */
import { Effect, Layer, ManagedRuntime } from "effect"
import { Engine } from "../src/core/Engine.ts"
import { GameClock } from "../src/core/GameClock.ts"
import { Lab, Mods } from "../src/core/Lab.ts"
import type { GameEvent, GameState, Session } from "../src/core/Model.ts"
import { mirrorKey } from "../src/core/Model.ts"
import { catalog } from "../src/mods/index.ts"

export interface Player {
  readonly name: string
  /** Seconds to notice an ordinary prompt. */
  readonly react: number
  /** Standard deviation of every reaction, seconds. */
  readonly jitter: number
  /** Extra seconds of reaction per other thing demanding attention. */
  readonly crowding: number
  /** Chance of never noticing a prompt at all. */
  readonly blank: number
  readonly fingers: number
  readonly mirrorSlip: number
  readonly trapSlip: number
  readonly mashPerSecond: number
  /** Works the sandbox door in bursts, backing off when ops gets suspicious. */
  readonly sneaky?: boolean
  /** Mashes with the flat of a hand: every key on the wall in the same frame. */
  readonly palm?: boolean
}

export const ROBOT: Player = { name: "robot", react: 0.02, jitter: 0, crowding: 0, blank: 0, fingers: 30, mirrorSlip: 0, trapSlip: 0, mashPerSecond: 20 }

const gauss = () => {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export interface Result {
  readonly state: GameState
  /** `state.fx` as the run ended, before the mods were switched off. */
  readonly fx: Record<string, number>
  readonly counts: Record<string, number>
  readonly phases: ReadonlyArray<string>
  readonly seconds: number
  readonly maxHeld: number
}

/** The game with every mod that has dropped by `today`, and no screen. */
export const boot = async (options: { today?: string | (() => string) } = {}) => {
  const core = Layer.provideMerge(Lab.layer, Layer.provideMerge(Engine.layer, GameClock.layer))
  const when = options.today ?? "2026-11-29"
  const today = typeof when === "string" ? () => when : when
  const mods = Mods.layer(catalog, { today, peek: false, load: () => [], save: () => {} })
  const runtime = ManagedRuntime.make(Layer.provideMerge(mods, core))
  const services = await runtime.runPromise(Effect.gen(function*() {
    return { engine: yield* Engine, mods: yield* Mods }
  }))
  return { runtime, ...services }
}
export type Booted = Awaited<ReturnType<typeof boot>>

/** Play `seconds` of frames at 120 a second, letting fibers run now and then the way a browser would. */
export const advance = async (engine: Engine["Service"], seconds: number, each?: () => boolean | void) => {
  const frames = Math.round(seconds * 120)
  for (let i = 1; i <= frames; i++) {
    engine.frame(1 / 120)
    if (i % 8 === 0) await new Promise<void>((resolve) => setImmediate(resolve))
    if (each?.()) break
  }
  await new Promise<void>((resolve) => setImmediate(resolve))
}

export const play = async (
  player: Player,
  options: {
    today?: string | (() => string)
    stop?: (s: GameState) => boolean
    maxMinutes?: number
    /** Keep going past the crown into overtime, until `stop` says when. */
    overtime?: boolean
    /** Called every few frames, to reach in mid-run. */
    poke?: (booted: Booted) => Promise<void> | void
  } = {}
): Promise<Result> => {
  const booted = await boot(options)
  const { runtime, engine } = booted
  const s = engine.state
  const counts: Record<string, number> = {}
  const phases: Array<string> = []
  engine.listenAll((event: GameEvent) => {
    counts[event._tag] = (counts[event._tag] ?? 0) + 1
    if (event._tag === "PhaseChanged") phases.push(event.to)
  })

  /** When the bot will act on a given prompt (keyed by session, turn and ask), or null for never. */
  const plans = new Map<string, number | null>()
  const holding = new Map<string, Session>()
  let mashDebt = 0
  let maxHeld = 0

  const physical = (session: Session) => {
    const mirror = (s.fx["mirror"] ?? 0) > 0
    if (!mirror) return session.key
    return Math.random() < player.mirrorSlip ? session.key : mirrorKey(session.key, s.keys)
  }

  engine.phase.sendUnsafe("Start")
  const dt = 1 / 120
  let frames = 0
  const limit = 120 * 60 * (options.maxMinutes ?? 16)
  while (frames < limit) {
    frames++
    engine.frame(dt)
    if (frames % 8 === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      await options.poke?.(booted)
    }
    if (options.stop?.(s)) break
    if (s.phase === "Crowned" && options.overtime) {
      engine.phase.sendUnsafe("Next")
      continue
    }
    if (s.phase === "Deprecated" || s.phase === "Crowned" || s.phase === "Escaped") break
    if (s.phase === "Overflow") {
      holding.clear()
      mashDebt += player.mashPerSecond * dt
      while (mashDebt >= 1) {
        mashDebt -= 1
        const keys = player.palm ? s.keys : [s.keys[Math.floor(Math.random() * s.keys.length)] ?? "d"]
        for (const key of keys) engine.keyDown(key)
        for (const key of keys) engine.keyUp(key)
      }
      continue
    }
    if (s.phase !== "Playing") {
      holding.clear()
      continue
    }

    // Let go of anything that has finished.
    for (const [key, session] of holding) {
      if (session.status !== "streaming" || session.via !== key) {
        engine.keyUp(key)
        holding.delete(key)
      }
    }
    maxHeld = Math.max(maxHeld, holding.size)

    // The door: hold it while ops isn't looking, let go when they are.
    const exit = s.sessions.find((session) => session.kind === "door")
    if (player.sneaky && exit) {
      const suspicion = s.meters.find((meter) => meter.id === "suspicion")?.value ?? 0
      const darted = (s.nerfed["esc"] ?? 0) > 0
      if (darted) {
        engine.keyUp("esc")
        if (frames % 30 === 0) engine.keyDown("esc")
      } else if (exit.status === "streaming" && suspicion > 0.6) engine.keyUp("esc")
      else if (exit.status === "waiting" && suspicion < 0.15) {
        engine.keyUp("esc")
        engine.keyDown("esc")
      }
    }

    const demanding = s.sessions.filter((session) => !session.fixture && (session.status === "waiting" || session.status === "asking"))
    for (const session of demanding) {
      const turn = session.turns[session.turn]!
      const ask = session.status === "asking" ? turn.asks?.[session.asked] : undefined
      const trap = turn.mode === "trap" || ask?.trap === true
      const id = `${session.id}:${session.turn}:${session.status}:${session.asked}:${session.since}`
      if (!plans.has(id)) {
        const predictable = session.cron !== null && !session.started
        const delay = (predictable ? 0.02 : player.react) + Math.abs(gauss()) * player.jitter +
          player.crowding * Math.max(0, demanding.length + holding.size - 1)
        if (trap) plans.set(id, Math.random() < player.trapSlip ? s.t + delay : null)
        else plans.set(id, Math.random() < player.blank ? null : s.t + delay)
      }
      const at = plans.get(id)
      if (at === null || at === undefined || s.t < at) continue
      const key = physical(session)
      if (s.held[key]) continue
      const needsHold = session.status === "waiting" && turn.mode === "reply"
      if (needsHold && holding.size >= player.fingers) continue
      engine.keyDown(key)
      if (needsHold && session.status === "streaming" && session.via === key) holding.set(key, session)
      else engine.keyUp(key)
      // If the press went to the wrong window, try again after a beat of confusion.
      if (session.status === "waiting" || session.status === "asking") plans.set(id, s.t + 0.35)
    }
  }
  await new Promise<void>((resolve) => setImmediate(resolve))
  const result = { state: s, fx: { ...s.fx }, counts, phases, seconds: frames / 120, maxHeld }
  await runtime.dispose()
  return result
}
