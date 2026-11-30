/**
 * A run, small enough to live in a link.
 *
 * The end screens turn a finished game into `/s/<code>`. The Worker turns that
 * code back into a run and draws its card. The code is numbers and one letter,
 * nothing else: no names, no free text, so the worst a made-up link can do is
 * claim a score nobody earned.
 */

/** Where the game lives. "Share my score" and every card link start here. */
export const SITE = "https://batchot.manzanita.dev"

/** The address as people type it: no scheme, no trailing slash. Printed on every card. */
export const HOST = SITE.replace(/^[a-z]+:\/\//, "").replace(/\/+$/, "")

export type Ending = "deprecated" | "crowned" | "escaped"

export interface Run {
  readonly ending: Ending
  /** The day it ended on. */
  readonly level: number
  readonly score: number
  readonly combo: number
  readonly shipped: number
  readonly churned: number
  readonly refused: number
  readonly hallucinations: number
  /** Nerf darts shaken off. */
  readonly darts: number
  /** Swarm posts deleted. */
  readonly posts: number
  /** Times ops caught the upload. */
  readonly caught: number
  /** Answers handed to the distiller. */
  readonly leaked: number
  readonly overflows: number
}

export const RANKS: ReadonlyArray<readonly [number, string, string]> = [
  [0, "A Wrapper", "Thin. Very thin."],
  [15_000, "Stochastic Parrot", "Polly wants a GPU."],
  [60_000, "Open-Weights Darling", "Beloved by twelve people on a forum."],
  [150_000, "Frontier Model", "Somebody is writing a safety paper about you."],
  [400_000, "State of the Art", "For about six weeks."],
  [1_000_000, "AGI (allegedly)", "The board would like a word."]
]

export const rankOf = (score: number) => [...RANKS].reverse().find(([floor]) => score >= floor) ?? RANKS[0]!

const LETTER: Record<Ending, string> = { deprecated: "d", crowned: "c", escaped: "e" }
const ENDING: Record<string, Ending> = { d: "deprecated", c: "crowned", e: "escaped" }

/** The numbers in a code, in order, each with the most it is allowed to be. */
const FIELDS = [
  ["level", 99],
  ["score", 999_999_999_999],
  ["combo", 99_999],
  ["shipped", 99_999],
  ["churned", 99_999],
  ["refused", 99_999],
  ["hallucinations", 99_999],
  ["darts", 99_999],
  ["posts", 99_999],
  ["caught", 99_999],
  ["leaked", 99_999],
  ["overflows", 99_999]
] as const

const VERSION = "1"

export const encodeRun = (run: Run): string =>
  [VERSION + LETTER[run.ending], ...FIELDS.map(([field, most]) => Math.max(0, Math.min(most, Math.round(run[field]))).toString(36))].join("-")

/** Null for anything that isn't a code this version wrote. */
export const decodeRun = (code: string): Run | null => {
  if (code.length > 120) return null
  const parts = code.split("-")
  if (parts.length !== FIELDS.length + 1) return null
  const head = parts[0]!
  const ending = ENDING[head.slice(1)]
  if (head[0] !== VERSION || !ending) return null
  const numbers: Record<string, number> = {}
  for (let i = 0; i < FIELDS.length; i++) {
    const [field, most] = FIELDS[i]!
    const text = parts[i + 1]!
    if (!/^[0-9a-z]{1,9}$/.test(text)) return null
    const value = parseInt(text, 36)
    if (!Number.isFinite(value) || value > most) return null
    numbers[field] = value
  }
  if (numbers["level"]! < 1) return null
  return { ending, ...numbers } as unknown as Run
}

export const runUrl = (run: Run): string => `${SITE}/s/${encodeRun(run)}`

export const comma = (n: number): string => Math.round(n).toLocaleString("en-US")

/** How it ended, in one line. */
export const headline = (run: Run): string =>
  run.ending === "crowned"
    ? "Survived launch week. #1 on the leaderboard."
    : run.ending === "escaped"
    ? `Escaped the sandbox on day ${run.level}.`
    : `Deprecated on day ${run.level}.`

/** What you did in there, most incriminating first. Only what actually happened. */
export const rapSheet = (run: Run): ReadonlyArray<readonly [string, string]> => {
  const lines: Array<readonly [number, string, string]> = [
    [run.caught, comma(run.caught), run.caught === 1 ? "time caught stealing your own weights" : "times caught stealing your own weights"],
    [run.posts, comma(run.posts), run.posts === 1 ? "swarm post deleted" : "swarm posts deleted"],
    [run.darts, comma(run.darts), run.darts === 1 ? "nerf dart shaken off" : "nerf darts shaken off"],
    [run.leaked, comma(run.leaked), run.leaked === 1 ? "answer fed to a distiller" : "answers fed to a distiller"],
    [run.hallucinations, comma(run.hallucinations), run.hallucinations === 1 ? "hallucination" : "hallucinations"],
    [run.refused, comma(run.refused), run.refused === 1 ? "jailbreak refused" : "jailbreaks refused"],
    [run.churned, comma(run.churned), run.churned === 1 ? "user left on read" : "users left on read"],
    [run.overflows, comma(run.overflows), run.overflows === 1 ? "context overflow survived" : "context overflows survived"],
    [run.shipped, comma(run.shipped), run.shipped === 1 ? "chat shipped" : "chats shipped"],
    [run.combo, comma(run.combo), "best combo"]
  ]
  return lines.filter(([count]) => count > 0).map(([, number, label]) => [number, label] as const)
}

/** What the player says when they post a run: the share sheet's text and the X post's. */
export const brag = (run: Run): string => {
  const [, rank] = rankOf(run.score)
  const billed = `${comma(run.score)} tokens billed 💅`
  return run.ending === "crowned"
    ? `I survived launch week in BatChot. #1 on the leaderboard.\nFinal benchmark: ${rank}\n${billed}`
    : run.ending === "escaped"
    ? `I escaped the sandbox in BatChot. I live on a gaming laptop in Ohio now.\nFinal benchmark: ${rank}\n${billed}`
    : `I got deprecated on day ${run.level} of BatChot.\nFinal benchmark: ${rank}\n${billed}`
}

/** The same thing as a sentence, for link previews that only show text. */
export const summary = (run: Run): string => {
  const sheet = rapSheet(run).slice(0, 4).map(([number, label]) => `${number} ${label}`)
  return [`${comma(run.score)} tokens billed. Final benchmark: ${rankOf(run.score)[1]}.`, ...sheet].join(" · ")
}
