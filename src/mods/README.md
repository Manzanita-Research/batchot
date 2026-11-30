# Mods

Every feature of BatChot is a mod, and every mod is an Effect `Layer`.
Switching a mod on builds its Layer in a fresh `Scope`. Switching it off
closes the Scope, which removes its session kinds, rewrites, reducers, meters
and listeners and interrupts any story it was in the middle of telling.

## Shipping a daily drop

1. Copy `_template.ts` to `YYYY-MM-DD-name.ts`.
2. Fill in the manifest. `drop` is the day it unlocks, in the player's local
   time. Until then it shows in the Labs drawer as locked.
3. Add it to the list in `index.ts`.

## Sessions, turns and plans

A **session** is one user on one key. A mod describes a session as a `Plan`:
who they are and the list of `Turn`s they will take. Each turn is one prompt:

| Field | Meaning |
| --- | --- |
| `text` | What they type. |
| `tokens` | How big the reply is. Use `ctx.tokens(base)` so it scales with the level. Hold time is `tokens / tps`. |
| `mode` | `reply` (hold until done), `agent` (tap to launch, runs itself, stops at `asks`), or `trap` (a red flag: must not be answered). |
| `patience` | Beats they wait for a first token before leaving. |
| `think` | Beats they spend typing before this prompt lands. |
| `asks` | For agents: permission prompts at a fraction of the run. `trap: true` must not be allowed. |
| `art` | A tag the stage uses to draw progress in the window (see `stage/windows.ts`). |

Give a plan a `cron: { bars, offset }` and it never ends: its one turn fires
on that schedule for the whole level.

## What a mod can do

All through the `Lab` service (`src/core/Lab.ts`):

| Call | What it does |
| --- | --- |
| `lab.kind(spec)` | Teaches the game a kind of session: its look, how often it shows up per level, and a `plan(ctx)` that invents one. |
| `lab.rewrite(rule)` | Rewrites any plan just before it opens. Jailbreaks and the double texter work this way. |
| `lab.campaign(levels)` | Installs a list of levels. The newest campaign wins. |
| `lab.reduce(tag, fn)` | Runs `fn(event, state, hands)` inside the frame when an event fires. Synchronous. Use it to change state. `hands.open(plan)` opens a session on the spot. |
| `lab.on(tag, fn)` | Forks `fn(event)` as an Effect on game time. It can `Effect.sleep`, loop, and is interrupted when the mod goes off. Use it for stories and effects. |
| `lab.meter(def)` | Adds a HUD meter and returns it. Set `value` (0 to 1) and `hot`. |
| `lab.flag(name, n)` | Sets `state.fx[name]`. The engine reads `fever`, `scoreMul` and `tpsMul` (a multiplier on tokens per second). The stage reads `probe` (key index + 1 to draw the scanner on) and `swarm` (makes the racks green). Flags are removed when the mod goes off. |
| `lab.tint(color, rank?)` | Tints the room, or `null` to give it back. Each mod has one tint; the highest `rank` showing wins, then the newest, so two mods never fight over the lights. It goes away when the mod goes off. Use this, not an `Fx` tint. |
| `lab.untilLevelTime(seconds)` | Waits until the level clock reads `seconds`. That clock stops while paused and while mashing out of an overflow, so a story timed this way stays put. Returns false if the level ended first. |
| `lab.hands` | The same `hands` a reducer gets, for use inside `lab.on`: `open(plan, key?)`, `nerf(key, taps)`, `planContext()`, `say`, `banner`, `fx`, `score`, `flag`, `tint`. |
| `lab.say / banner / fx / score / pushBacklog / popBacklog / send` | Talk to the HUD, the stage, the score, the context window and the phase machine. |

A `Plan` can carry three flags. `shady: true` makes ignoring the session count
as a refusal. `boss: id` draws a line from the session that spawned it.
`fixture: true` makes it furniture: it never churns, never blocks the end of a
level, and stays out of the "waiting" callout. The sandbox door is one.

`lab.send("Escape")` ends the run on the Escaped screen.

Events are listed in `src/core/Model.ts` under `GameEvent`. Stage effects
(`shake`, `flash`, `airhorn`, `confetti`, `tint`, `stinger`) are under `Fx`.

Game time matters: `Effect.sleep("2 seconds")` inside a mod waits two seconds
of *game* time. It stops while the game is paused. It keeps going during an
overflow and on the clear screen, so for "60% of the way through the level"
use `lab.untilLevelTime`.
