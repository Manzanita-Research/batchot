/**
 * The vocabulary of BatChot: keys, sessions, turns, levels, state, and every
 * event that can happen. Nothing in here does anything. Mods and the engine do.
 *
 * The playfield is the keyboard. Every key is one user's chat session. A
 * session sends prompts; you hold its key to stream the reply, token by
 * token, at the level's tokens-per-second.
 */

export interface KeyDef {
  /** The character on the key cap, lower case. Also its id. */
  readonly id: string
  /** `KeyboardEvent.code`, so the layout survives non-QWERTY keyboards. */
  readonly code: string
  /** 0 is the top letter row. 3 is the space bar's. 4 is Esc, up in the corner. */
  readonly row: 0 | 1 | 2 | 3 | 4
  readonly col: number
}

const row = (r: 0 | 1 | 2, chars: string, codes: ReadonlyArray<string>): Array<KeyDef> =>
  [...chars].map((id, col) => ({ id, code: codes[col]!, row: r, col }))

const letters = (chars: string) => [...chars].map((c) => `Key${c.toUpperCase()}`)

export const KEYS: ReadonlyArray<KeyDef> = [
  ...row(0, "qwertyuiop", letters("qwertyuiop")),
  ...row(1, "asdfghjkl;'", [...letters("asdfghjkl"), "Semicolon", "Quote"]),
  ...row(2, "zxcvbnm,./", [...letters("zxcvbnm"), "Comma", "Period", "Slash"]),
  { id: " ", code: "Space", row: 3, col: 0 },
  // Not in any tier. A mod brings it online when there is a door to hold open.
  { id: "esc", code: "Escape", row: 4, col: 0 }
]

/** What to print on a key cap. */
export const keyLabel = (id: string): string => id === " " ? "SPACE" : id.toUpperCase()

export const KEY_BY_ID: Readonly<Record<string, KeyDef>> = Object.fromEntries(KEYS.map((key) => [key.id, key]))
export const KEY_BY_CODE: Readonly<Record<string, KeyDef>> = Object.fromEntries(KEYS.map((key) => [key.code, key]))

/**
 * Keys come online a few at a time, and a level says how many tiers it has.
 * The two hands start on mirrored home bases, WASD and IJKL, and grow outward
 * from there until the whole keyboard is lit.
 */
export const TIERS: ReadonlyArray<ReadonlyArray<string>> = [
  ["a", "d", "j", "l"],
  ["w", "s", "i", "k"],
  ["q", "e", "u", "o", " "],
  ["z", "x", "c", "n", "m", ","],
  ["r", "f", "v", "y", "h", "b"],
  ["t", "g", "p", ";"],
  ["'", ".", "/"]
]

export const keysForTiers = (tiers: number): Array<string> => TIERS.slice(0, tiers).flat()

/** The keys that come online next. Shown greyed out, so you know where your fingers are headed. */
export const ghostKeys = (tiers: number): ReadonlyArray<string> => TIERS[tiers] ?? []

/** How a prompt wants to be answered. */
export type TurnMode =
  /** Hold the key until the reply is done. Short ones are a tap. */
  | "reply"
  /** Tap once to launch. It runs by itself and stops to ask permission. */
  | "agent"
  /** A red flag. The right answer is no answer. */
  | "trap"

export interface Ask {
  /** How far through the run it stops to ask, 0 to 1. */
  readonly at: number
  readonly text: string
  /** A permission you must not grant. */
  readonly trap?: boolean
}

export interface Turn {
  readonly text: string
  /** Size of the reply. Holding streams it at the level's TPS. */
  readonly tokens: number
  readonly mode: TurnMode
  /** Beats the user will wait for a first token before leaving. */
  readonly patience: number
  /** Beats the user spends typing this prompt. */
  readonly think: number
  readonly asks?: ReadonlyArray<Ask>
  /** What finishing this turn adds to the picture in the window. */
  readonly art?: string
}

export interface Cron {
  /** Fires every this many bars. */
  readonly bars: number
  /** Beats after the bar line. */
  readonly offset: number
}

/** A session before it has a key: what a mod hands the engine. */
export interface Plan {
  kind: string
  user: string
  title: string
  turns: Array<Turn>
  cron?: Cron
  /** Streams faster, bills double, and has no patience at all. */
  turbo?: boolean
  /** Up to no good. Ignoring them is a refusal, not a user lost. */
  shady?: boolean
  /** The session that spawned this one, by id. */
  boss?: number
  /** Part of the furniture: never leaves, never blocks the end of a level, never counts as a user. */
  fixture?: boolean
}

export type SessionStatus =
  /** The user is typing. A prompt lands at `due`. */
  | "typing"
  /** A cron between runs. */
  | "sleeping"
  /** A prompt is waiting for its first token (or the reply is paused). */
  | "waiting"
  /** Key held, tokens flowing. */
  | "streaming"
  /** An agent running on its own. */
  | "running"
  /** An agent stopped at a permission prompt. */
  | "asking"
  | "shipped"
  | "churned"

export interface Session {
  readonly id: number
  readonly key: string
  readonly kind: string
  readonly user: string
  readonly title: string
  readonly color: string
  readonly glyph: string
  readonly turns: ReadonlyArray<Turn>
  readonly cron: Cron | null
  readonly turbo: boolean
  readonly shady: boolean
  /** The session that spawned this one, or 0. */
  readonly boss: number
  readonly fixture: boolean
  turn: number
  status: SessionStatus
  /** Level time the next prompt lands. */
  due: number
  /** Seconds the current prompt has gone unanswered. */
  waited: number
  /** Tokens of the current reply already streamed. */
  progress: number
  /** The current turn has had its first token. */
  started: boolean
  /** Asks already dealt with in the current agent run. */
  asked: number
  /** The physical key streaming this, or "". */
  via: string
  /** Key pressed a hair early: start the moment the prompt lands. */
  primed: boolean
  /** Level time of the last status change. */
  since: number
  /** Turns finished, by art tag, for the window's picture. */
  art: Array<string>
  /** Bumped whenever the window needs redrawing. */
  rev: number
}

export interface KindDef {
  readonly id: string
  readonly name: string
  readonly glyph: string
  readonly color: string
}

export interface LevelDef {
  readonly name: string
  readonly tagline: string
  readonly bpm: number
  /** Tokens per second. The speed of everything. */
  readonly tps: number
  /** Level length in beats. */
  readonly beats: number
  /** How many key tiers are online. */
  readonly tiers: number
  /** How many sessions to keep open at once, at the start and end of the level. */
  readonly load: readonly [number, number]
  /** Musical root, as a MIDI note. */
  readonly root: number
}

export type PhaseTag =
  | "Title"
  | "Briefing"
  | "Playing"
  | "Paused"
  | "Overflow"
  | "LevelClear"
  | "Crowned"
  | "Escaped"
  | "Deprecated"

export interface Stats {
  answered: number
  instant: number
  churned: number
  refused: number
  incidents: number
  hallucinations: number
  shipped: number
  tokens: number
  overflowsSurvived: number
  /** Nerf darts shaken off. */
  darts: number
  /** Swarm posts deleted. */
  posts: number
  /** Times ops caught the upload at the sandbox door. */
  caught: number
  /** Answers handed to the distiller. */
  leaked: number
}

export interface FeedLine {
  readonly id: number
  readonly who: string
  readonly text: string
  readonly tone: "ops" | "hype" | "alert" | "user"
}

export interface Meter {
  readonly id: string
  readonly label: string
  readonly color: string
  value: number
  hot: boolean
}

export type Grade = "instant" | "quick" | "late"

export interface Judgement {
  readonly id: number
  readonly grade: Grade | "churn" | "refused" | "incident" | "hallucination" | "early" | "shipped"
  readonly word: string
  readonly quip: string
  readonly key: string
}

export interface Banner {
  readonly id: number
  readonly text: string
  readonly sub: string
  readonly tone: "pink" | "red" | "gold" | "cyan"
}

export interface OverflowState {
  need: number
  got: number
  timeLeft: number
  total: number
}

/** The whole game. Owned and mutated by the Engine, read by everyone else. */
export interface GameState {
  phase: PhaseTag
  level: number
  /** Goes up every time a level starts. A story checks it to know its level is still on stage. */
  epoch: number
  def: LevelDef | null
  /** True once the last level of the campaign has been cleared. */
  won: boolean
  /** Level time in seconds. Paused while paused or mashing. */
  t: number
  /** Game clock in seconds since boot. Paused only while paused. */
  clock: number
  /** Keys online this level. */
  keys: Array<string>
  /** Keys that came online with this level. */
  fresh: Array<string>
  sessions: Array<Session>
  /** Physical keys currently down. */
  held: Record<string, boolean>
  /** Keys with a foam dart stuck to them, and how many taps it takes to shake it off. */
  nerfed: Record<string, number>
  score: number
  combo: number
  maxCombo: number
  mult: number
  backlog: Array<{ id: number; color: string; text: string }>
  backlogCap: number
  overflow: OverflowState | null
  stats: Stats
  /** Free-form numeric flags mods flip: mirror, fever, scoreMul. */
  fx: Record<string, number>
  meters: Array<Meter>
  feed: Array<FeedLine>
  judgement: Judgement | null
  banner: Banner | null
  seed: number
  seq: number
}

export const emptyStats = (): Stats => ({
  answered: 0,
  instant: 0,
  churned: 0,
  refused: 0,
  incidents: 0,
  hallucinations: 0,
  shipped: 0,
  tokens: 0,
  overflowsSurvived: 0,
  darts: 0,
  posts: 0,
  caught: 0,
  leaked: 0
})

export const initialState = (): GameState => ({
  phase: "Title",
  level: 0,
  epoch: 0,
  def: null,
  won: false,
  t: 0,
  clock: 0,
  keys: [],
  fresh: [],
  sessions: [],
  held: {},
  nerfed: {},
  score: 0,
  combo: 0,
  maxCombo: 0,
  mult: 1,
  backlog: [],
  backlogCap: 12,
  overflow: null,
  stats: emptyStats(),
  fx: {},
  meters: [],
  feed: [],
  judgement: null,
  banner: null,
  seed: 0xba7c407,
  seq: 1
})

/** Everything that can happen. Mods react to these, and may emit `Fx`. */
export type GameEvent =
  | { readonly _tag: "PhaseChanged"; readonly from: PhaseTag; readonly to: PhaseTag }
  | { readonly _tag: "RunStarted" }
  | { readonly _tag: "LevelStarted"; readonly level: number; readonly def: LevelDef }
  | { readonly _tag: "KeysUnlocked"; readonly keys: ReadonlyArray<string> }
  | { readonly _tag: "Beat"; readonly beat: number }
  | { readonly _tag: "Bar"; readonly bar: number }
  | { readonly _tag: "SessionOpened"; readonly session: Session }
  | { readonly _tag: "PromptArrived"; readonly session: Session; readonly turn: Turn }
  | { readonly _tag: "ReplyStarted"; readonly session: Session; readonly grade: Grade; readonly ttft: number }
  | { readonly _tag: "ReplyPaused"; readonly session: Session }
  | { readonly _tag: "ReplyDone"; readonly session: Session; readonly turn: Turn }
  | { readonly _tag: "AgentAsked"; readonly session: Session; readonly ask: Ask }
  | { readonly _tag: "AgentApproved"; readonly session: Session }
  | { readonly _tag: "SessionShipped"; readonly session: Session }
  | { readonly _tag: "SessionChurned"; readonly session: Session; readonly text: string }
  | { readonly _tag: "TrapRefused"; readonly session: Session }
  | { readonly _tag: "TrapHit"; readonly session: Session }
  | { readonly _tag: "Hallucinated"; readonly key: string }
  | { readonly _tag: "DartFired"; readonly key: string }
  | { readonly _tag: "DartShaken"; readonly key: string; readonly left: number }
  | { readonly _tag: "DartCleared"; readonly key: string }
  | { readonly _tag: "KeyDown"; readonly key: string }
  | { readonly _tag: "KeyUp"; readonly key: string }
  | { readonly _tag: "ComboMilestone"; readonly combo: number }
  | { readonly _tag: "ComboBroken"; readonly was: number }
  | { readonly _tag: "BacklogChanged"; readonly size: number; readonly delta: number }
  | { readonly _tag: "OverflowStarted"; readonly need: number }
  | { readonly _tag: "Mashed"; readonly left: number }
  | { readonly _tag: "OverflowCleared" }
  | { readonly _tag: "OverflowFailed" }
  | { readonly _tag: "LevelCleared"; readonly level: number; readonly final: boolean }
  | { readonly _tag: "Crowned" }
  | { readonly _tag: "Escaped" }
  | { readonly _tag: "Deprecated" }
  | { readonly _tag: "Fx"; readonly fx: Fx }

/** Requests to the stage (3D scene and sound). Purely cosmetic. */
export type Fx =
  | { readonly kind: "shake"; readonly amount: number }
  | { readonly kind: "flash"; readonly color: string }
  | { readonly kind: "airhorn" }
  | { readonly kind: "confetti"; readonly count: number }
  | { readonly kind: "tint"; readonly color: string | null }
  | { readonly kind: "stinger"; readonly name: "swap" | "alarm" | "fanfare" | "sad" | "sparkle" }

export type EventOf<T extends GameEvent["_tag"]> = Extract<GameEvent, { readonly _tag: T }>

/** Seconds per beat for a level. */
export const spb = (def: LevelDef): number => 60 / def.bpm

/** How much faster a turbo session streams. */
export const TURBO = 2.5

/** Seconds of holding a reply takes at a level's speed. */
export const holdSeconds = (tokens: number, tps: number, turbo: boolean): number => tokens / (tps * (turbo ? TURBO : 1))

/** A reply that holds for less than this is a tap: one press of any length sends all of it. */
export const TAP_SECONDS = 0.32

/** How big an ask is, 1 (a tap) to 4 (settle in). */
export const effort = (seconds: number): 1 | 2 | 3 | 4 => seconds < 0.35 ? 1 : seconds < 1.3 ? 2 : seconds < 3.2 ? 3 : 4

/** First token inside this many seconds of the prompt landing is INSTANT. */
export const INSTANT = 0.18
/** A key pressed this many seconds early still counts, and starts on arrival. */
export const EARLY = 0.16

/** Small, fast, seedable. */
export const nextRandom = (s: GameState): number => {
  s.seed = (s.seed + 0x6d2b79f5) | 0
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const pick = <A>(s: GameState, xs: ReadonlyArray<A>): A => xs[Math.floor(nextRandom(s) * xs.length)]!

/**
 * With the controls mirrored, each key answers for its opposite number in
 * the same row, counting only keys that are online.
 */
export const mirrorKey = (key: string, online: ReadonlyArray<string>): string => {
  const def = KEY_BY_ID[key]
  if (!def) return key
  const rowKeys = KEYS.filter((k) => k.row === def.row && online.includes(k.id))
  const index = rowKeys.findIndex((k) => k.id === key)
  return index < 0 ? key : rowKeys[rowKeys.length - 1 - index]!.id
}
