/**
 * Everything is a lab.
 *
 * A mod is a Layer. Building the Layer switches the feature on; closing its
 * Scope switches it off and takes every registration, listener and running
 * fiber with it. `Lab` is the service a mod talks to. `Mods` builds and
 * tears down the Layers and remembers which ones the player has turned off.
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
  /** Set a numeric flag on the state while this mod is on. */
  readonly flag: (name: string, value: number) => Effect.Effect<void>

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
  static readonly layer = Layer.effect(
    Lab,
    Effect.gen(function*() {
      const engine = yield* Engine
      const clock = yield* GameClock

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
        planContext: engine.planContext
      }

      return {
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
        flag: (name, value) =>
          Effect.sync(() => {
            engine.state.fx[name] = value
            engine.touch()
          }),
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
    })
  )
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
  /** Today, as YYYY-MM-DD. Mods dated later are locked. */
  readonly today: string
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
}>()("batchot/Mods") {
  static readonly layer = (catalog: ReadonlyArray<Mod>, options: ModsOptions) =>
    Layer.effect(
      Mods,
      Effect.gen(function*() {
        const lab = yield* Lab
        const managerScope = yield* Effect.scope
        const live = new Map<string, Scope.Closeable>()
        const disabled = new Set(options.load())
        let peeking = options.peek

        const locked = (m: Mod) => !peeking && m.manifest.drop > options.today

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
            fresh: m.manifest.drop === options.today
          }))

        const status = yield* SubscriptionRef.make(describe())
        const refresh = Effect.suspend(() => SubscriptionRef.set(status, describe()))

        const enable = (m: Mod) =>
          Effect.gen(function*() {
            if (live.has(m.manifest.id)) return
            const scope = yield* Scope.fork(managerScope)
            live.set(m.manifest.id, scope)
            yield* Layer.buildWithScope(m.layer, scope).pipe(Effect.provideService(Lab, lab))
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
          })
        }
      })
    )
}
