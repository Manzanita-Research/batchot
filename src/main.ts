/**
 * The entry module. It defines nothing; it only stacks Layers:
 *
 *   GameClock -> Engine -> Lab -> Mods (one Layer per mod, built on demand)
 *                  |
 *                  +-> Theater (frame loop, 3D stage, sound) -> Controls
 *                  +-> the Effect UI HUD, mounted into #app
 *
 * Launching the stack starts the game. Interrupting it tears everything down.
 */
import * as Telemetry from "./core/Telemetry.ts"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { Engine } from "./core/Engine.ts"
import { GameClock } from "./core/GameClock.ts"
import { Lab, Mods } from "./core/Lab.ts"
import * as Prefs from "./core/Prefs.ts"
import { catalog } from "./mods/index.ts"
import * as Controls from "./stage/Controls.ts"
import { Theater } from "./stage/Theater.ts"
import { App } from "./ui/App.ts"
import "./ui/styles.css"
import "./ui/screens.css"

/** Today in the player's own time zone, so drops unlock at their midnight. */
const today = () => {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const Game = Mods.layer(catalog, {
  today,
  peek: false,
  load: () => {
    const saved = Prefs.read<unknown>("labs.off", [])
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []
  },
  save: (disabled) => Prefs.write("labs.off", disabled)
}).pipe(
  Layer.provideMerge(Lab.layer),
  Layer.provideMerge(Engine.layer),
  Layer.provideMerge(GameClock.layer)
)

const Stage = Controls.layer.pipe(Layer.provideMerge(Theater.layer))

/** `batchot` in the console is the live Engine. Poke it. */
const Console = Layer.effectDiscard(Effect.gen(function*() {
  ;(globalThis as { batchot?: unknown }).batchot = yield* Engine
}))

const Main = Layer.suspend(() => BrowserHost.mount(App, {}, document.getElementById("app")!)).pipe(
  Layer.provideMerge(Stage),
  Layer.provideMerge(Console),
  Layer.provideMerge(Telemetry.layer),
  Layer.provide(Game)
)

Layer.launch(Main).pipe(Effect.runFork)
