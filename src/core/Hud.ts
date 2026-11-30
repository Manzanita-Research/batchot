/**
 * What the HUD is allowed to know. The engine boils the live game state down
 * to this snapshot a few times a second (and at once when something the
 * player should feel has happened). Effect UI keeps it as its Model.
 */
import { Schema } from "effect"
import type { GameState, Session } from "./Model.ts"
import { keyLabel, mirrorKey, spb } from "./Model.ts"

const Tone = Schema.Literals(["ops", "hype", "alert", "user"])

export const HudSnapshot = Schema.Struct({
  phase: Schema.String,
  level: Schema.Number,
  levelName: Schema.String,
  tagline: Schema.String,
  tps: Schema.Number,
  throttled: Schema.Boolean,
  keys: Schema.Number,
  fresh: Schema.Array(Schema.String),
  progress: Schema.Number,
  score: Schema.Number,
  combo: Schema.Number,
  maxCombo: Schema.Number,
  mult: Schema.Number,
  backlog: Schema.Number,
  backlogCap: Schema.Number,
  /** The colour of each user whose prompt is in the context window, oldest first. */
  backlogColors: Schema.Array(Schema.String),
  mirror: Schema.Boolean,
  fever: Schema.Boolean,
  won: Schema.Boolean,
  best: Schema.Number,
  newBest: Schema.Boolean,
  /** The prompt closest to walking out, and the key that saves it. */
  urgent: Schema.NullOr(Schema.Struct({
    key: Schema.String,
    who: Schema.String,
    text: Schema.String,
    color: Schema.String,
    trap: Schema.Boolean,
    left: Schema.Number
  })),
  overflow: Schema.NullOr(Schema.Struct({
    need: Schema.Number,
    got: Schema.Number,
    timeLeft: Schema.Number,
    total: Schema.Number
  })),
  judgement: Schema.NullOr(Schema.Struct({
    id: Schema.Number,
    grade: Schema.String,
    word: Schema.String,
    quip: Schema.String,
    key: Schema.String
  })),
  banner: Schema.NullOr(Schema.Struct({
    id: Schema.Number,
    text: Schema.String,
    sub: Schema.String,
    tone: Schema.String
  })),
  feed: Schema.Array(Schema.Struct({
    id: Schema.Number,
    who: Schema.String,
    text: Schema.String,
    tone: Tone
  })),
  meters: Schema.Array(Schema.Struct({
    id: Schema.String,
    label: Schema.String,
    color: Schema.String,
    value: Schema.Number,
    hot: Schema.Boolean
  })),
  stats: Schema.Struct({
    answered: Schema.Number,
    instant: Schema.Number,
    churned: Schema.Number,
    refused: Schema.Number,
    incidents: Schema.Number,
    hallucinations: Schema.Number,
    shipped: Schema.Number,
    tokens: Schema.Number,
    overflowsSurvived: Schema.Number,
    darts: Schema.Number,
    posts: Schema.Number,
    caught: Schema.Number,
    leaked: Schema.Number
  })
})

export type HudSnapshot = typeof HudSnapshot.Type

/** Seconds of patience a session has left, or Infinity if nobody is waiting on you. */
export const patienceLeft = (session: Session, beat: number): number => {
  const turn = session.turns[session.turn]
  if (!turn || turn.mode === "trap") return Infinity
  if (session.status === "waiting") return turn.patience * beat - session.waited
  if (session.status === "asking" && !turn.asks?.[session.asked]?.trap) return turn.patience * beat - session.waited
  return Infinity
}

export const snapshot = (s: GameState): HudSnapshot => {
  const def = s.def
  const beat = def ? spb(def) : 1
  const mirror = (s.fx["mirror"] ?? 0) > 0

  let urgent: HudSnapshot["urgent"] = null
  if (s.phase === "Playing") {
    let least = Infinity
    for (const session of s.sessions) {
      if (session.fixture) continue
      const left = patienceLeft(session, beat)
      if (left >= least) continue
      least = left
      const turn = session.turns[session.turn]!
      const ask = session.status === "asking" ? turn.asks?.[session.asked] : undefined
      urgent = {
        key: keyLabel(mirror ? mirrorKey(session.key, s.keys) : session.key),
        who: session.user,
        text: ask ? `allow: ${ask.text}` : turn.text,
        color: session.color,
        trap: false,
        left: Math.max(0, Math.round(left * 2) / 2)
      }
    }
  }

  return {
    phase: s.phase,
    level: s.level,
    levelName: def?.name ?? "",
    tagline: def?.tagline ?? "",
    tps: Math.round((def?.tps ?? 0) * (s.fx["tpsMul"] || 1)),
    throttled: (s.fx["tpsMul"] || 1) < 1,
    keys: s.keys.length,
    fresh: s.fresh.map(keyLabel),
    progress: def ? Math.max(0, Math.min(1, s.t / (def.beats * beat))) : 0,
    score: Math.round(s.score),
    combo: s.combo,
    maxCombo: s.maxCombo,
    mult: s.mult * (s.fx["scoreMul"] || 1),
    backlog: s.backlog.length,
    backlogCap: s.backlogCap,
    backlogColors: s.backlog.map((entry) => entry.color),
    mirror,
    fever: (s.fx["fever"] ?? 0) > 0,
    won: s.won,
    best: s.fx["best"] ?? 0,
    newBest: (s.fx["newBest"] ?? 0) > 0,
    urgent,
    overflow: s.overflow ? { ...s.overflow, timeLeft: Math.max(0, Math.ceil(s.overflow.timeLeft * 10) / 10) } : null,
    judgement: s.judgement ? { ...s.judgement } : null,
    banner: s.banner ? { ...s.banner } : null,
    feed: s.feed.map((line) => ({ ...line })),
    meters: s.meters.map((meter) => ({ ...meter, value: Math.round(meter.value * 100) / 100 })),
    stats: { ...s.stats, tokens: Math.round(s.stats.tokens) }
  }
}
