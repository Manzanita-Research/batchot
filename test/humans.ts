/**
 * Difficulty check without hands. A few simulated players each play the
 * whole campaign many times. Run with `pnpm sim`.
 */
import { play, type Player } from "./bot.ts"

const PLAYERS: ReadonlyArray<Player> = [
  // Calibrated on the one real data point there is: a first-time player who "sucks at video games".
  { name: "newbie", react: 1.7, jitter: 0.8, crowding: 0.7, blank: 0.22, fingers: 1, mirrorSlip: 0.6, trapSlip: 0.3, mashPerSecond: 3.8 },
  // The same newbie, but in an overflow they slap the whole keyboard with both hands.
  { name: "palm", react: 1.7, jitter: 0.8, crowding: 0.7, blank: 0.22, fingers: 1, mirrorSlip: 0.6, trapSlip: 0.3, mashPerSecond: 3.8, palm: true },
  { name: "casual", react: 0.75, jitter: 0.3, crowding: 0.35, blank: 0.06, fingers: 2, mirrorSlip: 0.45, trapSlip: 0.14, mashPerSecond: 6 },
  { name: "average", react: 0.5, jitter: 0.2, crowding: 0.22, blank: 0.03, fingers: 3, mirrorSlip: 0.28, trapSlip: 0.07, mashPerSecond: 8 },
  { name: "skilled", react: 0.32, jitter: 0.1, crowding: 0.12, blank: 0.01, fingers: 5, mirrorSlip: 0.1, trapSlip: 0.02, mashPerSecond: 11 }
]

const RUNS = Number(process.argv[2] ?? 12)
for (const player of PLAYERS) {
  const results: Array<Awaited<ReturnType<typeof play>>> = []
  for (let i = 0; i < RUNS; i++) results.push(await play(player))
  const died = [1, 2, 3, 4, 5, 6, 7].map((level) => results.filter((r) => r.state.level === level && r.state.phase !== "Crowned").length)
  const crowned = results.filter((r) => r.state.phase === "Crowned").length
  const scores = results.map((r) => Math.round(r.state.score)).sort((a, b) => a - b)
  const overflows = results.reduce((a, r) => a + (r.counts["OverflowStarted"] ?? 0), 0) / RUNS
  console.log(
    `${player.name.padEnd(8)} died on day [${died.join(" ")}]  finished ${crowned}/${RUNS}  median score ${
      scores[Math.floor(scores.length / 2)]!.toLocaleString()
    }  overflows/run ${overflows.toFixed(1)}`
  )
}
