/**
 * A state machine where every state owns a Scope.
 *
 * Entering a state runs its `enter` Effect inside a fresh Scope. Leaving the
 * state closes that Scope, which interrupts every fiber the state started
 * and runs its finalizers. A state can therefore fork timers and loops
 * freely, and nothing outlives the state it belongs to.
 *
 * Events go through a queue and one fiber applies them in order, so a
 * state's own fiber can send the event that ends that state.
 */
import { Effect, Exit, Queue, Scope } from "effect"

export interface Machine<State, Event> {
  /** The current state, readable from plain code. */
  readonly current: () => State
  /** Send an event from an Effect. */
  readonly send: (event: Event) => Effect.Effect<void>
  /** Send an event from plain code, such as a frame callback. */
  readonly sendUnsafe: (event: Event) => void
}

export const make = <State extends { readonly _tag: string }, Event, R>(options: {
  readonly initial: State
  /** Pure. Return `undefined` to ignore the event in this state. */
  readonly transition: (state: State, event: Event) => State | undefined
  /** Runs once per visit, scoped to the visit. */
  readonly enter: (state: State, from: State | undefined) => Effect.Effect<void, never, R | Scope.Scope>
}): Effect.Effect<Machine<State, Event>, never, R | Scope.Scope> =>
  Effect.gen(function*() {
    const machineScope = yield* Effect.scope
    const queue = yield* Queue.unbounded<Event>()
    let state = options.initial
    let stateScope = yield* Scope.fork(machineScope)

    const enter = (next: State, from: State | undefined) =>
      options.enter(next, from).pipe(Scope.provide(stateScope))

    yield* enter(state, undefined)

    const apply = (event: Event) =>
      Effect.gen(function*() {
        const next = options.transition(state, event)
        if (next === undefined) return
        const from = state
        yield* Scope.close(stateScope, Exit.void)
        stateScope = yield* Scope.fork(machineScope)
        state = next
        yield* enter(next, from)
      })

    yield* Queue.take(queue).pipe(
      Effect.flatMap(apply),
      Effect.forever,
      Effect.forkScoped
    )

    return {
      current: () => state,
      send: (event) => Effect.asVoid(Queue.offer(queue, event)),
      sendUnsafe: (event) => {
        Queue.offerUnsafe(queue, event)
      }
    }
  })
