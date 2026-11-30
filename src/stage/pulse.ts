/**
 * How things on the stage blink, throb and flash. Flashing more than three
 * times a second can set off seizures in photosensitive players, so nothing
 * here repeats faster than twice a second. With reduced motion asked for,
 * nothing repeats at all: every pulse holds still at a steady level.
 *
 * No three.js in here, so a plain Node script can measure it (test/flashes.ts).
 */

/** The fastest anything on the stage may repeat, in flashes a second. */
export const MAX_HZ = 2

/** A sine wave, one cycle per unit of `cycles`. */
export const wave = (cycles: number) => Math.sin(cycles * Math.PI * 2)

/** What a window's border is showing. */
export type Look =
  | "ghost"
  | "idle"
  | "overflow"
  | "trap"
  | "door"
  | "waiting"
  | "streaming"
  | "running"
  | "shipped"
  | "churned"
  | "typing"
  | "sleeping"

/** How many times a second a border throbs. `left` is how much patience the user has, 1 to 0. */
export const throb = (look: Look, left: number): number => {
  switch (look) {
    case "overflow":
      return 1.6
    case "trap":
      return 1.4
    case "door":
      return 0.35
    case "waiting":
      // Quicker as their patience drains, but never past the limit.
      return 0.9 + (1 - Math.max(0, Math.min(1, left))) * (MAX_HZ - 0.9)
    case "running":
      return 0.8
    default:
      return 0
  }
}

/**
 * How bright a border is. `cycles` is how far its throb has got: the stage
 * adds `throb() * dt` to it every frame, so the speed can change smoothly
 * without the wave jumping. `clock` is a sleeping cron's clock, 0 to 1.
 */
export const borderGlow = (look: Look, left: number, clock: number, cycles: number, reduced: boolean): number => {
  const w = reduced ? 0 : wave(cycles)
  switch (look) {
    case "ghost":
      return 0.05
    case "idle":
      return 0.16
    case "overflow":
      return 1.2 + w * 0.35
    case "trap":
      return 1.1 + w * 0.4
    case "door":
      // The door doesn't nag. It just stands there, open.
      return 0.55 + w * 0.15
    case "waiting":
      // Runs hotter as their patience drains.
      return 0.95 + (1 - left) * 0.75 + w * 0.25
    case "streaming":
      return 1.15
    case "running":
      return 1.1 + w * 0.25
    case "shipped":
      return 1.3
    case "churned":
      return 0.9
    case "typing":
      // Not yours yet: barely brighter than an empty window, and holding still.
      return 0.22
    case "sleeping":
      return 0.3 + clock * 0.5
  }
}

/** A cron dial about to fire. */
export const DIAL_HZ = 1.5

/** The floor and the racks pulse on the beat, but on every other beat once the beat is quicker than the limit. */
export const beatEvery = (bpm: number) => Math.max(1, Math.ceil(bpm / (60 * MAX_HZ) - 1e-9))

/**
 * A full-screen flash, `since` seconds after it was fired: a quick swell and
 * a slower fade, kept faint because it covers the whole picture. A new flash
 * is ignored until `FLASH_GAP` has passed since the last one.
 */
export const FLASH_PEAK = 0.2
export const FLASH_GAP = 1 / MAX_HZ
const RISE = 0.06
const FALL = 0.4
export const flashEnvelope = (since: number) =>
  since < 0 ? 0 : since < RISE ? FLASH_PEAK * (since / RISE) : FLASH_PEAK * Math.max(0, 1 - (since - RISE) / FALL)
