/**
 * A Clock the game owns.
 *
 * Mods and storylines write plain `Effect.sleep("2 seconds")`. Those sleeps
 * run on this clock, so they stop when the game is paused and never fire
 * while the tab is hidden. The engine advances it once a frame.
 */
import { Clock, Context, Duration, Effect, Layer } from "effect"

interface Sleeper {
  readonly at: number
  readonly wake: () => void
}

export class GameClock extends Context.Service<GameClock, {
  /** Provide this as `Clock.Clock` to put an Effect on game time. */
  readonly clock: Clock.Clock
  /** Move game time forward and wake every sleeper that is due. */
  readonly advance: (seconds: number) => void
  readonly now: () => number
  /** Put an Effect on game time. */
  readonly onGameTime: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
}>()("batchot/GameClock") {
  static readonly layer = Layer.sync(GameClock, () => {
    let nowMs = 0
    let sleepers: Array<Sleeper> = []

    const clock: Clock.Clock = {
      currentTimeMillisUnsafe: () => Math.floor(nowMs),
      currentTimeMillis: Effect.sync(() => Math.floor(nowMs)),
      currentTimeNanosUnsafe: () => BigInt(Math.floor(nowMs * 1_000_000)),
      currentTimeNanos: Effect.sync(() => BigInt(Math.floor(nowMs * 1_000_000))),
      monotonicTimeNanosUnsafe: () => BigInt(Math.floor(nowMs * 1_000_000)),
      monotonicTimeNanos: Effect.sync(() => BigInt(Math.floor(nowMs * 1_000_000))),
      sleep: (duration) =>
        Effect.callback<void>((resume) => {
          const sleeper: Sleeper = {
            at: nowMs + Duration.toMillis(duration),
            wake: () => resume(Effect.void)
          }
          sleepers.push(sleeper)
          return Effect.sync(() => {
            sleepers = sleepers.filter((other) => other !== sleeper)
          })
        })
    }

    return {
      clock,
      now: () => nowMs / 1000,
      advance: (seconds) => {
        nowMs += seconds * 1000
        if (sleepers.length === 0) return
        const due = sleepers.filter((sleeper) => sleeper.at <= nowMs)
        if (due.length === 0) return
        sleepers = sleepers.filter((sleeper) => sleeper.at > nowMs)
        for (const sleeper of due) sleeper.wake()
      },
      onGameTime: (effect) => Effect.provideService(effect, Clock.Clock, clock)
    }
  })
}
