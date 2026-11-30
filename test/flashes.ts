/**
 * Nothing on the stage blinks faster than twice a second (photosensitive
 * players can have seizures from three flashes a second), and with reduced
 * motion nothing pulses at all. Plays every window border, the beat and the
 * full-screen flash at 60 frames a second and counts the peaks:
 *   node --experimental-strip-types test/flashes.ts
 */
import { readFileSync } from "node:fs"
import { beatEvery, borderGlow, DIAL_HZ, FLASH_GAP, FLASH_PEAK, flashEnvelope, type Look, MAX_HZ, throb } from "../src/stage/pulse.ts"

let failed = 0
const assert = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`)
  if (!ok) failed += 1
}

const DT = 1 / 60
/** The most peaks in any one second of a brightness trace, ignoring wiggles smaller than `min`. */
const peaksPerSecond = (trace: ReadonlyArray<number>, min = 0.02) => {
  const peaks: Array<number> = []
  let rising = false
  let low = trace[0] ?? 0
  for (let i = 1; i < trace.length; i++) {
    const a = trace[i - 1]!
    const b = trace[i]!
    if (b > a) {
      if (!rising) low = a
      rising = true
    } else if (b < a && rising) {
      rising = false
      if (a - low >= min) peaks.push(i * DT)
    }
  }
  let most = 0
  for (let i = 0; i < peaks.length; i++) {
    let n = 0
    while (i + n < peaks.length && peaks[i + n]! - peaks[i]! < 1) n++
    most = Math.max(most, n)
  }
  return most
}

/** A border as the stage draws it: the throb's rate can change, so its phase is added up frame by frame. */
const border = (look: Look, seconds: number, reduced: boolean, left: (t: number) => number = () => 1) => {
  const trace: Array<number> = []
  let cycles = 0
  for (let t = 0; t < seconds; t += DT) {
    cycles += DT * throb(look, left(t))
    trace.push(borderGlow(look, left(t), (t / 3) % 1, cycles, reduced))
  }
  return trace
}

const LOOKS: ReadonlyArray<Look> = ["ghost", "idle", "overflow", "trap", "door", "waiting", "streaming", "running", "shipped", "churned", "typing", "sleeping"]
for (const look of LOOKS) {
  // Patience draining from full to nothing over eight seconds is the worst case for "waiting".
  const trace = border(look, 8, false, (t) => Math.max(0, 1 - t / 8))
  const most = peaksPerSecond(trace)
  assert(most <= MAX_HZ, `${look}: at most ${MAX_HZ} pulses a second (measured ${most}, throb ${throb(look, 0).toFixed(2)} Hz)`)
  // A sleeping cron's border fills like a clock and empties when it fires. That's a timer, not a pulse.
  if (look === "sleeping") continue
  const calm = border(look, 8, true, (t) => Math.max(0, 1 - t / 8))
  assert(peaksPerSecond(calm, 0.001) === 0, `${look}: steady with reduced motion`)
}

// The beat. Every level's tempo, from the first to the endless ones.
for (let bpm = 100; bpm <= 170; bpm += 1) {
  const rate = bpm / 60 / beatEvery(bpm)
  if (rate > MAX_HZ) assert(false, `${bpm} bpm pulses ${rate.toFixed(2)} times a second`)
}
assert(true, `the beat pulse stays at or under ${MAX_HZ} a second from 100 to 170 bpm (fastest ${Math.max(...Array.from({ length: 71 }, (_, i) => (100 + i) / 60 / beatEvery(100 + i))).toFixed(2)})`)

// The full-screen flash: a trap hit ten times a second still flashes twice a second, faintly.
{
  let flashAt = -Infinity
  const trace: Array<number> = []
  for (let t = 0; t < 5; t += DT) {
    if (Math.round(t / DT) % 6 === 0 && t - flashAt >= FLASH_GAP) flashAt = t
    trace.push(flashEnvelope(t - flashAt))
  }
  const most = peaksPerSecond(trace)
  assert(most <= MAX_HZ, `a burst of flashes comes out at most ${MAX_HZ} a second (measured ${most})`)
  assert(Math.max(...trace) <= FLASH_PEAK + 1e-9 && FLASH_PEAK <= 0.25, `a flash peaks at ${FLASH_PEAK}, down from 0.5`)
}

// Fixed rates elsewhere on the stage.
assert(DIAL_HZ <= MAX_HZ, `a firing cron dial throbs at ${DIAL_HZ} Hz`)
const shaders = readFileSync(new URL("../src/stage/shaders.ts", import.meta.url), "utf8")
const blink = /uTime \* \(([\d.]+) \+ h1 \* ([\d.]+)\)/.exec(shaders)
const fastest = blink ? Number(blink[1]) + Number(blink[2]) : Infinity
assert(fastest <= MAX_HZ + 1e-9, `rack lights blink at most ${fastest} times a second`)

if (failed > 0) {
  console.log(`${failed} failed`)
  process.exit(1)
}
