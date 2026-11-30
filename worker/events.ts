/**
 * What the game is allowed to tell the server, and nothing else.
 *
 * `src/core/Telemetry.ts` sends these to `POST /e`. A beacon is one of four
 * shapes with exactly these keys. Anything else, an extra key included, is
 * turned away whole rather than trimmed, so nothing can ride along.
 */

export type Beacon =
  | { readonly t: "start" }
  | { readonly t: "end"; readonly ending: "deprecated" | "crowned" | "escaped"; readonly day: number; readonly score: number }
  | { readonly t: "share" }
  | { readonly t: "error"; readonly message: string; readonly source: string; readonly line: number; readonly stack: string }

/** The biggest body `/e` will read. A full error beacon is well under this. */
export const MAX_BODY = 4096

/** How long each piece of an error may be. The game truncates to these before sending. */
export const LIMITS = { message: 300, source: 200, stack: 2000 } as const

const ENDINGS = new Set(["deprecated", "crowned", "escaped"])

const keysAre = (value: Record<string, unknown>, keys: ReadonlyArray<string>) => {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

const count = (value: unknown, most: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= most

const text = (value: unknown, most: number): value is string => typeof value === "string" && value.length <= most

/** A beacon, or null for anything that isn't exactly one. */
export const parseBeacon = (body: string): Beacon | null => {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  switch (v["t"]) {
    case "start":
    case "share":
      return keysAre(v, ["t"]) ? { t: v["t"] } : null
    case "end":
      return keysAre(v, ["t", "ending", "day", "score"]) && typeof v["ending"] === "string" && ENDINGS.has(v["ending"]) &&
          count(v["day"], 999) && v["day"] >= 1 && count(v["score"], 999_999_999_999)
        ? { t: "end", ending: v["ending"] as "deprecated" | "crowned" | "escaped", day: v["day"], score: v["score"] }
        : null
    case "error":
      return keysAre(v, ["t", "message", "source", "line", "stack"]) && text(v["message"], LIMITS.message) &&
          text(v["source"], LIMITS.source) && count(v["line"], 10_000_000) && text(v["stack"], LIMITS.stack)
        ? { t: "error", message: v["message"], source: v["source"], line: v["line"], stack: v["stack"] }
        : null
    default:
      return null
  }
}

/**
 * One Analytics Engine row per beacon. `index1` is the kind of event.
 *
 *   blob1 kind   blob2 ending   blob3 message   blob4 source   blob5 stack
 *   double1 day  double2 score  double3 line
 */
export const dataPoint = (beacon: Beacon) => ({
  indexes: [beacon.t],
  blobs: [
    beacon.t,
    beacon.t === "end" ? beacon.ending : "",
    beacon.t === "error" ? beacon.message : "",
    beacon.t === "error" ? beacon.source : "",
    beacon.t === "error" ? beacon.stack : ""
  ],
  doubles: [beacon.t === "end" ? beacon.day : 0, beacon.t === "end" ? beacon.score : 0, beacon.t === "error" ? beacon.line : 0]
})
