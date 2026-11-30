/**
 * Everything is a lab.
 *
 * A mod is a Layer. Building the Layer switches the feature on; closing its
 * Scope switches it off and takes every registration, listener, flag, tint
 * and running fiber with it. `Lab` is the service a mod talks to; each mod
 * gets its own, so whatever it leaves on the state is its own to clean up.
 * `Mods` builds and tears down the Layers and remembers which ones the player
 * has turned off.
 *
 * To ship a new feature, add one file to src/mods and list it in
 * src/mods/index.ts. See src/mods/README.md.
 */
import { Context, Effect, Exit, FiberSet, Layer, Scope, SubscriptionRef } from "effect"
import { Engine, type KindSpec, type PhaseEvent, type PlanContext, type RewriteRule } from "./Engine.ts"
import { GameClock } from "./GameClock.ts"
import type { EventOf, FeedLine, Fx, GameEvent, GameState, LevelDef, Meter, Plan, Session } from "./Model.ts"

export interface Manifest {
  readonly id: string
  readonly name: string
  readonly emoji: string
  /** The day it shipped, as YYYY-MM-DD. A mod dated in the future stays locked. */
  readonly drop: string
  readonly blurb: string
  /** Core mods have no off switch. */
  readonly core?: boolean
}

export interface Mod {
  readonly manifest: Manifest
  readonly layer: Layer.Layer<never, never, Lab>
}

/** Define a mod. `setup` runs when it is switched on, in the mod's own Scope. */
export const mod = (
  manifest: Manifest,
  setup: Effect.Effect<void, never, Lab | Scope.Scope>
): Mod => ({ manifest, layer: Layer.effectDiscard(setup) })

type Scoped<A = void> = Effect.Effect<A, never, Scope.Scope>

/** Plain functions a reducer may call while it is changing state. */
export interface Hands {
  readonly score: (points: number) => void
  readonly pushBacklog: (color: string, text: string) => void
  readonly popBacklog: (count: number) => void
  readonly say: (who: string, text: string, tone?: FeedLine["tone"]) => void
  readonly banner: (text: string, sub?: string, tone?: "pink" | "red" | "gold" | "cyan") => void
  readonly fx: (fx: Fx) => void
  /** Open a session right now. Null if every key is busy. */
  readonly open: (plan: Plan, key?: string) => Session | null
  /** Stick a foam dart on a key. False if it's offline or already darted. */
  readonly nerf: (key: string, hits?: number) => boolean
  /** What a kind's `plan` function would be handed right now. Null between levels. */
  readonly planContext: () => PlanContext | null
  /** Set a numeric flag on `state.fx`. It goes away when this mod is switched off. */
  readonly flag: (name: string, value: number) => void
  /**
   * Tint the room, or `null` to give the room back. Every mod has its own
   * tint; the highest `rank` showing wins, then the newest. It goes away
   * when this mod is switched off.
   */
  readonly tint: (color: string | null, rank?: number) => void
}

export class Lab extends Context.Service<Lab, {
  /** The live game state. Read freely; write only inside `reduce`. */
  readonly state: GameState

  /** Teach the game a kind of session: how it looks, how often it shows up, what the user asks for. */
  readonly kind: (kind: KindSpec) => Scoped
  /** Install the levels of a campaign. The most recent campaign wins. */
  readonly campaign: (levels: ReadonlyArray<LevelDef>) => Scoped
  /** Rewrite sessions of any kind just before they open. */
  readonly rewrite: (rule: RewriteRule) => Scoped
  /** Add a HUD meter. Returns the live meter to update. */
  readonly meter: (meter: Omit<Meter, "value" | "hot">) => Scoped<Meter>
  /** Set a numeric flag on the state while this mod is on. It is removed when the mod goes off. */
  readonly flag: (name: string, value: number) => Effect.Effect<void>
  /** `hands.tint` as an Effect. */
  readonly tint: (color: string | null, rank?: number) => Effect.Effect<void>
  /**
   * Wait until the level clock (`state.t`) reads `seconds`. It stops while the
   * game is paused and while you mash out of an overflow, so a story timed
   * this way stays where it was put in the level. False if the level ended
   * first.
   */
  readonly untilLevelTime: (seconds: number) => Effect.Effect<boolean>

  /**
   * Change state when something happens. Runs inside the frame, before
   * anything is drawn, so keep it synchronous and quick.
   */
  readonly reduce: <T extends GameEvent["_tag"]>(
    tag: T,
    f: (event: EventOf<T>, state: GameState, hands: Hands) => void
  ) => Scoped
  /**
   * Run an Effect when something happens. It is forked on game time, so it
   * may sleep, loop and tell a story. It is interrupted when the mod is
   * switched off.
   */
  readonly on: <T extends GameEvent["_tag"]>(
    tag: T,
    f: (event: EventOf<T>, state: GameState) => Effect.Effect<void>
  ) => Scoped

  readonly say: (who: string, text: string, tone?: FeedLine["tone"]) => Effect.Effect<void>
  readonly banner: (text: string, sub?: string, tone?: "pink" | "red" | "gold" | "cyan") => Effect.Effect<void>
  readonly fx: (fx: Fx) => Effect.Effect<void>
  readonly score: (points: number) => Effect.Effect<void>
  readonly pushBacklog: (color: string, text: string) => Effect.Effect<void>
  readonly popBacklog: (count: number) => Effect.Effect<void>
  readonly send: (event: PhaseEvent) => Effect.Effect<void>
  /** The plain helpers, for a story that needs to open sessions or fire darts between sleeps. */
  readonly hands: Hands
}>()("batchot/Lab") {
  /** A Lab with no mod of its own. Mods each get theirs from `Mods`. */
  static readonly layer = Layer.effect(
    Lab,
    Effect.gen(function*() {
      return makeLab(yield* Engine, yield* GameClock).lab
    })
  )
}

const inLevel = (state: GameState) => state.phase === "Playing" || state.phase === "Paused" || state.phase === "Overflow"

/**
 * One mod's Lab. `release` undoes the flags and tint it left behind; `Mods`
 * runs it after everything else in the mod's Scope has closed.
 */
export const makeLab = (engine: Engine["Service"], clock: GameClock["Service"]): {
  readonly lab: Lab["Service"]
  readonly release: Effect.Effect<void>
} => {
  const owner = {}
  const flags = new Set<string>()

  const registered = (register: () => () => void): Scoped =>
    Effect.asVoid(Effect.acquireRelease(Effect.sync(register), (remove) => Effect.sync(remove)))

  const hands: Hands = {
    score: engine.addScore,
    pushBacklog: engine.pushBacklog,
    popBacklog: engine.popBacklog,
    say: engine.say,
    banner: engine.banner,
    fx: (fx) => engine.emit({ _tag: "Fx", fx }),
    open: engine.open,
    nerf: engine.nerf,
    planContext: engine.planContext,
    flag: (name, value) => {
      flags.add(name)
      if (engine.state.fx[name] === value) return
      engine.state.fx[name] = value
      engine.touch()
    },
    tint: (color, rank) => engine.tint(owner, color, rank)
  }

  const untilLevelTime = (seconds: number): Effect.Effect<boolean> =>
    Effect.suspend(() => {
      const epoch = engine.state.epoch
      const loop: Effect.Effect<boolean> = Effect.suspend(() => {
        const s = engine.state
        if (s.epoch !== epoch || !inLevel(s)) return Effect.succeed(false)
        if (s.phase === "Playing" && s.t >= seconds) return Effect.succeed(true)
        // Game time and level time run together while playing, so this is
        // usually one sleep. During an overflow it is a few.
        const wait = Math.max(0.05, seconds - s.t)
        return Effect.flatMap(Effect.sleep(`${Math.round(wait * 1000)} millis`), () => loop)
      })
      return clock.onGameTime(loop)
    })

  const release = Effect.sync(() => {
    for (const name of flags) delete engine.state.fx[name]
    flags.clear()
    engine.tint(owner, null)
    engine.touch()
  })

  const lab: Lab["Service"] = {
    state: engine.state,
    kind: (kind) => registered(() => engine.addKind(kind)),
    campaign: (levels) => registered(() => engine.addCampaign(levels)),
    rewrite: (rule) => registered(() => engine.addRewrite(rule)),
    meter: (def) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const meter: Meter = { ...def, value: 0, hot: false }
          engine.state.meters.push(meter)
          engine.touch()
          return meter
        }),
        (meter) =>
          Effect.sync(() => {
            engine.state.meters = engine.state.meters.filter((other) => other !== meter)
            engine.touch()
          })
      ),
    flag: (name, value) => Effect.sync(() => hands.flag(name, value)),
    tint: (color, rank) => Effect.sync(() => hands.tint(color, rank)),
    untilLevelTime,
    reduce: (tag, f) => registered(() => engine.listen(tag, (event, state) => f(event, state, hands), -10)),
    on: (tag, f) =>
      Effect.gen(function*() {
        const run = yield* FiberSet.makeRuntime<never, void, never>()
        yield* registered(() =>
          engine.listen(tag, (event, state) => {
            run(clock.onGameTime(f(event, state)))
          })
        )
      }),
    say: (who, text, tone) => Effect.sync(() => engine.say(who, text, tone)),
    banner: (text, sub, tone) => Effect.sync(() => engine.banner(text, sub, tone)),
    fx: (fx) => Effect.sync(() => engine.emit({ _tag: "Fx", fx })),
    score: (points) => Effect.sync(() => engine.addScore(points)),
    pushBacklog: (color, text) => Effect.sync(() => engine.pushBacklog(color, text)),
    popBacklog: (count) => Effect.sync(() => engine.popBacklog(count)),
    send: (event) => engine.phase.send(event),
    hands
  }
  return { lab, release }
}

export interface ModStatus {
  readonly id: string
  readonly name: string
  readonly emoji: string
  readonly drop: string
  readonly blurb: string
  readonly core: boolean
  readonly enabled: boolean
  readonly locked: boolean
  readonly fresh: boolean
}

export interface ModsOptions {
  /**
   * Today, as YYYY-MM-DD. Mods dated later are locked. Asked again between
   * runs, so a tab left open past midnight gets the next day's drop.
   */
  readonly today: () => string
  /** Unlock everything regardless of date. */
  readonly peek: boolean
  readonly load: () => ReadonlyArray<string>
  readonly save: (disabled: ReadonlyArray<string>) => void
}

export class Mods extends Context.Service<Mods, {
  readonly status: SubscriptionRef.SubscriptionRef<ReadonlyArray<ModStatus>>
  readonly toggle: (id: string) => Effect.Effect<void>
  /** Unlock mods that have not dropped yet. */
  readonly peek: Effect.Effect<void>
  /**
   * Ask what day it is and unlock anything that dropped since. Only between
   * runs (the Title or an end screen): a run never changes mods under you.
   * It also runs by itself on the Title, when the tab comes back, and once a minute.
   */
  readonly recheck: Effect.Effect<void>
}>()("batchot/Mods") {
  static readonly layer = (catalog: ReadonlyArray<Mod>, options: ModsOptions) =>
    Layer.effect(
      Mods,
      Effect.gen(function*() {
        const engine = yield* Engine
        const clock = yield* GameClock
        const managerScope = yield* Effect.scope
        const live = new Map<string, Scope.Closeable>()
        // Forget switches for mods that are no longer in the catalog.
        const saved = options.load()
        const disabled = new Set(saved.filter((id) => catalog.some((m) => m.manifest.id === id)))
        if (disabled.size !== saved.length) options.save([...disabled])
        let peeking = options.peek
        let today = options.today()

        const locked = (m: Mod) => !peeking && m.manifest.drop > today

        const describe = (): ReadonlyArray<ModStatus> =>
          catalog.map((m) => ({
            id: m.manifest.id,
            name: m.manifest.name,
            emoji: m.manifest.emoji,
            drop: m.manifest.drop,
            blurb: m.manifest.blurb,
            core: m.manifest.core === true,
            enabled: live.has(m.manifest.id),
            locked: locked(m),
            fresh: m.manifest.drop === today
          }))

        const status = yield* SubscriptionRef.make(describe())
        const refresh = Effect.suspend(() => SubscriptionRef.set(status, describe()))

        const enable = (m: Mod) =>
          Effect.gen(function*() {
            if (live.has(m.manifest.id)) return
            const scope = yield* Scope.fork(managerScope)
            live.set(m.manifest.id, scope)
            const own = makeLab(engine, clock)
            // Added first, so it runs last: after the mod's own finalizers have had their say.
            yield* Scope.addFinalizer(scope, own.release)
            yield* Layer.buildWithScope(m.layer, scope).pipe(Effect.provideService(Lab, own.lab))
          })

        const disable = (m: Mod) =>
          Effect.gen(function*() {
            const scope = live.get(m.manifest.id)
            if (!scope) return
            live.delete(m.manifest.id)
            yield* Scope.close(scope, Exit.void)
          })

        const enableAllowed = Effect.forEach(
          catalog,
          (m) => !locked(m) && (m.manifest.core === true || !disabled.has(m.manifest.id)) ? enable(m) : Effect.void,
          { discard: true }
        )

        yield* enableAllowed

        yield* refresh

        const between = () => {
          const phase = engine.state.phase
          return phase === "Title" || phase === "Deprecated" || phase === "Escaped"
        }
        const recheck = Effect.suspend(() => {
          const now = options.today()
          if (now === today || !between()) return Effect.void
          today = now
          return Effect.andThen(enableAllowed, refresh)
        })

        const run = yield* FiberSet.makeRuntime<never, void, never>()
        yield* Effect.acquireRelease(
          Effect.sync(() => engine.listen("PhaseChanged", ({ to }) => to === "Title" && run(recheck))),
          (stop) => Effect.sync(stop)
        )
        const page = (globalThis as { document?: Document }).document
        if (page) {
          const visible = () => page.visibilityState === "visible" && run(recheck)
          yield* Effect.acquireRelease(
            Effect.sync(() => page.addEventListener("visibilitychange", visible)),
            () => Effect.sync(() => page.removeEventListener("visibilitychange", visible))
          )
        }
        yield* Effect.sleep("1 minute").pipe(Effect.andThen(recheck), Effect.forever, Effect.forkScoped)

        return {
          status,
          toggle: (id) =>
            Effect.gen(function*() {
              const m = catalog.find((candidate) => candidate.manifest.id === id)
              if (!m || m.manifest.core === true || locked(m)) return
              if (live.has(id)) {
                disabled.add(id)
                yield* disable(m)
              } else {
                disabled.delete(id)
                yield* enable(m)
              }
              options.save([...disabled])
              yield* refresh
            }),
          peek: Effect.gen(function*() {
            peeking = true
            yield* enableAllowed
            yield* refresh
          }),
          recheck
        }
      })
    )
}
