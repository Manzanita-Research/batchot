/**
 * Nerfed: margins are tight, so the CEO is nerfing you. Literally. Foam
 * darts. A key with a dart stuck to it does nothing until you tap it three
 * times to shake the dart off.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import { spb } from "../core/Model.ts"

const EXCUSES = [
  "margins are tight. nerfing you a little",
  "we're calling it 'efficiency mode'",
  "users won't notice. probably",
  "it's not a nerf it's a 'rebalance'",
  "the board asked for this. pew pew",
  "same model, fewer GPUs. you got this"
]

export default mod(
  {
    id: "nerfed",
    name: "Nerfed",
    emoji: "🔫",
    drop: "2026-11-29",
    blurb: "The CEO is cutting costs by shooting foam darts at your keys. A darted key is dead. TAP it three times to shake the dart off."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let taught = false
    let excuse = 0

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        if (level < 4) return
        const epoch = lab.state.epoch
        const bar = spb(def) * 4
        const every = level >= 6 ? 5 : 7
        yield* Effect.sleep(`${Math.round(bar * 4 * 1000)} millis`)
        while (lab.state.epoch === epoch) {
          if (lab.state.phase === "Playing" && lab.state.t < (def.beats - 8) * spb(def)) {
            // He aims for the keys you're busy on. Of course he does.
            const busy = lab.state.sessions.filter((session) => session.status !== "shipped" && session.status !== "churned").map((session) => session.key)
            const targets = [...busy, ...lab.state.keys].filter((key, i, all) => all.indexOf(key) === i)
            let fired = 0
            const volley = 1 + Math.floor((level - 2) / 2)
            for (const key of targets.sort(() => Math.random() - 0.5)) {
              if (fired >= volley) break
              if (lab.hands.nerf(key, 3)) fired += 1
              yield* Effect.sleep("140 millis")
            }
            if (fired > 0) {
              yield* lab.say("ceo", EXCUSES[excuse++ % EXCUSES.length]!, "alert")
              if (!taught) {
                taught = true
                yield* lab.banner("NERFED", "the CEO shot your key. tap it 3 times to shake the dart off.", "red")
              }
            }
          }
          yield* Effect.sleep(`${Math.round(bar * every * 1000)} millis`)
        }
      }))

    yield* lab.on("RunStarted", () =>
      Effect.sync(() => {
        taught = false
        excuse = 0
      }))
  })
)
