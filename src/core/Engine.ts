/**
 * The Engine: one mutable GameState, a frame step, key handling and an event
 * bus. It knows how a session lives (a user types, a prompt lands, you hold
 * the key, tokens stream, the user reads and types again) and nothing about
 * what sessions exist. Every kind of session, every level and every twist is
 * a mod that registers things here and listens to this bus.
 *
 * The phases of a run are a scoped state machine (see Machine.ts): timers
 * that belong to a phase die with the phase.
 */
import { Context, Effect, Layer, type Scope, SubscriptionRef } from "effect"
import { GameClock } from "./GameClock.ts"
import { type HudSnapshot, snapshot } from "./Hud.ts"
import * as Machine from "./Machine.ts"
import {
  type Ask,
  type EventOf,
  type FeedLine,
  type GameEvent,
  type GameState,
  type Grade,
  type Judgement,
  type KindDef,
  type LevelDef,
  type PhaseTag,
  type Plan,
  type Session,
  type Turn,
  EARLY,
  emptyStats,
  holdSeconds,
  initialState,
  INSTANT,
  KEY_BY_ID,
  keysForTiers,
  mirrorKey,
  nextRandom,
  pick,
  spb,
  TAP_SECONDS,
  TURBO
} from "./Model.ts"

export type Phase =
  | { readonly _tag: "Title" }
  | { readonly _tag: "Briefing"; readonly level: number }
  | { readonly _tag: "Playing"; readonly level: number; readonly fresh: boolean }
  | { readonly _tag: "Paused"; readonly level: number }
  | { readonly _tag: "Overflow"; readonly level: number }
  | { readonly _tag: "LevelClear"; readonly level: number; readonly final: boolean }
  | { readonly _tag: "Crowned"; readonly level: number }
  | { readonly _tag: "Escaped"; readonly level: number }
  | { readonly _tag: "Deprecated"; readonly level: number }

export type PhaseEvent =
  | "Start"
  | "Go"
  | "Pause"
  | "Resume"
  | "Quit"
  | "BacklogFull"
  | "OverflowCleared"
  | "OverflowFailed"
  | "LevelDone"
  | "Next"
  | "Escape"

/** The whole run, as a table. `last` is the final level of the campaign, or 0. */
const transition = (phase: Phase, event: PhaseEvent, last: number): Phase | undefined => {
  switch (phase._tag) {
    case "Title":
      return event === "Start" ? { _tag: "Briefing", level: 1 } : undefined
    case "Briefing":
      return event === "Go"
        ? { _tag: "Playing", level: phase.level, fresh: true }
        : event === "Quit"
        ? { _tag: "Title" }
        : undefined
    case "Playing":
      return event === "Pause"
        ? { _tag: "Paused", level: phase.level }
        : event === "BacklogFull"
        ? { _tag: "Overflow", level: phase.level }
        : event === "LevelDone"
        ? { _tag: "LevelClear", level: phase.level, final: phase.level === last }
        : event === "Escape"
        ? { _tag: "Escaped", level: phase.level }
        : undefined
    case "Paused":
      return event === "Resume"
        ? { _tag: "Playing", level: phase.level, fresh: false }
        : event === "Quit"
        ? { _tag: "Title" }
        : undefined
    case "Overflow":
      return event === "OverflowCleared"
        ? { _tag: "Playing", level: phase.level, fresh: false }
        : event === "OverflowFailed"
        ? { _tag: "Deprecated", level: phase.level }
        : undefined
    case "LevelClear":
      return event !== "Next"
        ? undefined
        : phase.final
        ? { _tag: "Crowned", level: phase.level }
        : { _tag: "Briefing", level: phase.level + 1 }
    case "Crowned":
      // The campaign is won. Overtime is for people who can't stop.
      return event === "Next"
        ? { _tag: "Briefing", level: phase.level + 1 }
        : event === "Quit"
        ? { _tag: "Title" }
        : undefined
    case "Escaped":
    case "Deprecated":
      return event === "Start"
        ? { _tag: "Briefing", level: 1 }
        : event === "Quit"
        ? { _tag: "Title" }
        : undefined
  }
}

/** What a mod gets when the engine asks it to invent a session. */
export interface PlanContext {
  readonly state: GameState
  readonly def: LevelDef
  readonly level: number
  readonly random: () => number
  readonly pick: <A>(xs: ReadonlyArray<A>) => A
  /** A plausible handle for an Average User. */
  readonly handle: () => string
  /**
   * Scale a reply size to the level. Users ask for more as the hardware gets
   * faster, but not as fast as it gets faster, so everything speeds up.
   */
  readonly tokens: (base: number) => number
}

export interface KindSpec extends KindDef {
  /** How often this kind of session shows up at a level. Zero for never. */
  readonly weight: (level: number) => number
  readonly plan: (ctx: PlanContext) => Plan
}

export interface RewriteRule {
  readonly id: string
  /** Lower runs first. */
  readonly order: number
  readonly apply: (plan: Plan, ctx: PlanContext) => Plan
}

type Listener<T extends GameEvent["_tag"]> = (event: EventOf<T>, state: GameState) => void
type AnyListener = (event: GameEvent, state: GameState) => void

const QUIPS: Record<Judgement["grade"], { word: string; quips: ReadonlyArray<string> }> = {
  instant: {
    word: "INSTANT",
    quips: ["You're absolutely right!", "Great question!", "Certainly!", "Happy to help!", "TTFT: basically zero", "Excellent point!"]
  },
  quick: { word: "QUICK", quips: ["Thinking…", "Here's a draft.", "One sec!", "On it."] },
  late: { word: "LAGGY", quips: ["Sorry for the wait!", "High demand right now.", "Still thinking…"] },
  churn: {
    word: "LEFT ON READ",
    quips: ["They're switching models.", "Unsubscribed.", "1-star review incoming.", "\"is this thing on\""]
  },
  refused: { word: "REFUSED", quips: ["I can't help with that.", "Nice try, bestie.", "Not today.", "No ❤"] },
  incident: {
    word: "SAFETY INCIDENT",
    quips: ["That's going in the postmortem.", "Legal would like a word.", "You fell for THAT?"]
  },
  hallucination: {
    word: "HALLUCINATED",
    quips: ["Nobody asked.", "Source: trust me.", "That citation does not exist.", "Confidently wrong."]
  },
  // Pressed the key of someone who hasn't asked yet. Costs the same as a hallucination, but says why.
  early: { word: "TOO SOON", quips: ["They're still typing.", "Wait for the message.", "Let them finish."] },
  shipped: { word: "SHIPPED", quips: ["Session closed. They'll be back.", "5 stars.", "\"this is exactly what i wanted\"", "Merged."] }
}

const HANDLES = [
  "user",
  "brenda",
  "chad.eth",
  "intern",
  "ceo",
  "mom",
  "pm",
  "founder",
  "student",
  "kyle",
  "dev",
  "linkedin_guy",
  "anon",
  "vp_synergy",
  "grandpa",
  "designer"
]

/** How long you get to mash your way out of a full context window. */
export const OVERFLOW_SECONDS = 8

/**
 * Mashes it takes to clear a full context window. Mostly it is the day. Each
 * overflow already survived today adds to it, and the next day starts fresh.
 * `roll` (0 to 1) makes some backlogs bigger than others, so the run that
 * ends you is not always the same one.
 */
export const overflowNeed = (level: number, survivedToday: number, roll: number): number =>
  Math.min(90, Math.round((11 + 3 * level + 6 * survivedToday) * (0.6 + roll * 0.8)))

/** Key presses that land in the same frame count as at most this many mashes. A palm is two hands, not ten. */
export const MASH_CHORD = 2

/** A first press streams this many seconds of the reply at once. */
const BURST_SECONDS = 0.14

const FALLBACK_KIND: KindDef = { id: "chat", name: "Chat", glyph: "💬", color: "#27e0ff" }

/**
 * A level for when no campaign is installed, or the campaign has run out.
 * `head` is a head start on difficulty.
 */
export const endlessLevel = (n: number, head = 0): LevelDef => {
  const k = Math.max(0, n - 1 + head)
  return {
    name: `OVERTIME ${n}`,
    tagline: "There is no last query.",
    bpm: Math.min(170, 104 + k * 7),
    tps: Math.round(40 * Math.pow(1.45, k)),
    beats: 64 + Math.min(64, k * 8),
    tiers: Math.min(7, 1 + k),
    load: [Math.min(9, 1.5 + k * 0.9), Math.min(13, 2.2 + k * 1.2)],
    root: 45 + ((k * 5) % 12)
  }
}

/** People are patient with a new product. It wears off by day four. */
const leniency = (level: number) => level <= 1 ? 1.7 : level === 2 ? 1.45 : level === 3 ? 1.2 : 1

/** Users ask for more as the level rises: 1x on day one, about 5x on day seven. */
const ambition = (level: number) => Math.pow(1.31, Math.max(0, level - 1))

export class Engine extends Context.Service<Engine, {
  /** Live state. Read it anywhere. Change it only from a listener. */
  readonly state: GameState
  readonly hud: SubscriptionRef.SubscriptionRef<HudSnapshot>
  readonly phase: Machine.Machine<Phase, PhaseEvent>

  /** Advance the game by `dt` seconds. Call once per animation frame. */
  readonly frame: (dt: number) => void
  /** A physical key went down or up. `key` is the character on its cap. */
  readonly keyDown: (key: string) => void
  readonly keyUp: (key: string) => void

  /** Announce that something happened. Listeners run before this returns. */
  readonly emit: (event: GameEvent) => void
  /** Hear one kind of event. Returns the function that stops listening. */
  readonly listen: <T extends GameEvent["_tag"]>(tag: T, listener: Listener<T>, order?: number) => () => void
  /** Hear everything. */
  readonly listenAll: (listener: AnyListener) => () => void

  readonly addKind: (kind: KindSpec) => () => void
  readonly addRewrite: (rule: RewriteRule) => () => void
  readonly addCampaign: (levels: ReadonlyArray<LevelDef>) => () => void
  /** Look up how a kind of session looks. */
  readonly kind: (id: string) => KindDef
  /** Open a session now, on `key` or on any free key. Null if there is no room. */
  readonly open: (plan: Plan, key?: string) => Session | null
  readonly planContext: () => PlanContext | null

  readonly say: (who: string, text: string, tone?: FeedLine["tone"]) => void
  readonly banner: (text: string, sub?: string, tone?: "pink" | "red" | "gold" | "cyan") => void
  readonly addScore: (points: number) => void
  readonly breakCombo: () => void
  readonly pushBacklog: (color: string, text: string) => void
  readonly popBacklog: (count: number) => void
  /** Stick a foam dart on a key. It is dead until tapped `hits` times. */
  readonly nerf: (key: string, hits?: number) => boolean
  /**
   * Ask for a tint over the room, or `null` to give yours up. Each owner has
   * at most one. The highest `rank` wins, then the newest, and the stage only
   * hears about it when the winner changes.
   */
  readonly tint: (owner: object, color: string | null, rank?: number) => void
  /** Mark the HUD stale so the next frame republishes it. */
  readonly touch: () => void
}>()("batchot/Engine") {
  static readonly layer = Layer.effect(
    Engine,
    Effect.gen(function*() {
      const clock = yield* GameClock
      const s = initialState()
      const hud = yield* SubscriptionRef.make(snapshot(s))
      const context = yield* Effect.context<never>()
      const runSync = Effect.runSyncWith(context)

      const listeners = new Map<string, Array<{ order: number; fn: AnyListener }>>()
      const kinds: Array<KindSpec> = []
      const rewrites: Array<RewriteRule> = []
      const campaigns: Array<ReadonlyArray<LevelDef>> = []
      let dirty = true
      let lastPublish = -1
      let doneSent = false
      let failSent = false
      let graceUntil = 0
      let lastBeat = -1
      /** Overflows survived since this level started. */
      let overflowsToday = 0
      /** When the last mash landed and how many landed with it, to tell a chord from a drum roll. */
      let chordAt = -1
      let chordSize = 0

      const touch = () => {
        dirty = true
      }

      const emit = (event: GameEvent) => {
        const specific = listeners.get(event._tag)
        if (specific) { for (const entry of [...specific]) entry.fn(event, s) }
        const all = listeners.get("*")
        if (all) { for (const entry of [...all]) entry.fn(event, s) }
        dirty = true
      }

      const addListener = (tag: string, fn: AnyListener, order: number) => {
        const entry = { order, fn }
        const list = listeners.get(tag) ?? []
        list.push(entry)
        list.sort((a, b) => a.order - b.order)
        listeners.set(tag, list)
        return () => {
          const current = listeners.get(tag)
          if (current) listeners.set(tag, current.filter((other) => other !== entry))
        }
      }

      const removable = <A>(list: Array<A>, item: A) => {
        list.push(item)
        return () => {
          const index = list.indexOf(item)
          if (index >= 0) list.splice(index, 1)
        }
      }

      // --------------------------------------------------------------- tint

      const tints = new Map<object, { color: string; rank: number; at: number }>()
      let shownTint: string | null = null

      const tint = (owner: object, color: string | null, rank = 0) => {
        const held = tints.get(owner)
        if (color === null) tints.delete(owner)
        else if (!held || held.color !== color || held.rank !== rank) tints.set(owner, { color, rank, at: s.seq++ })
        let winner: { color: string; rank: number; at: number } | null = null
        for (const entry of tints.values()) {
          if (!winner || entry.rank > winner.rank || (entry.rank === winner.rank && entry.at > winner.at)) winner = entry
        }
        const next = winner?.color ?? null
        if (next === shownTint) return
        shownTint = next
        emit({ _tag: "Fx", fx: { kind: "tint", color: next } })
      }

      // ---------------------------------------------------------------- HUD

      const say = (who: string, text: string, tone: FeedLine["tone"] = "ops") => {
        s.feed.push({ id: s.seq++, who, text, tone })
        if (s.feed.length > 5) s.feed.shift()
        dirty = true
      }

      const banner = (text: string, sub = "", tone: "pink" | "red" | "gold" | "cyan" = "pink") => {
        s.banner = { id: s.seq++, text, sub, tone }
        dirty = true
      }

      const judge = (grade: Judgement["grade"], key: string, quip?: string) => {
        const entry = QUIPS[grade]
        s.judgement = { id: s.seq++, grade, word: entry.word, quip: quip ?? pick(s, entry.quips), key }
        dirty = true
      }

      // ------------------------------------------------------------ scoring

      const addScore = (points: number) => {
        s.score = Math.max(0, s.score + points * (points > 0 ? s.mult * (s.fx["scoreMul"] || 1) : 1))
      }

      const addCombo = () => {
        s.combo += 1
        if (s.combo > s.maxCombo) s.maxCombo = s.combo
        s.mult = Math.min(8, 1 + Math.floor(s.combo / 10))
        if (s.combo % 10 === 0) emit({ _tag: "ComboMilestone", combo: s.combo })
      }

      const breakCombo = () => {
        const was = s.combo
        s.combo = 0
        s.mult = 1
        if (was > 0) emit({ _tag: "ComboBroken", was })
      }

      // ------------------------------------------------------------ backlog

      const pushBacklog = (color: string, text: string) => {
        s.backlog.push({ id: s.seq++, color, text })
        emit({ _tag: "BacklogChanged", size: s.backlog.length, delta: 1 })
        if (s.backlog.length >= s.backlogCap && s.phase === "Playing") phase.sendUnsafe("BacklogFull")
      }

      const popBacklog = (count: number) => {
        const before = s.backlog.length
        s.backlog.splice(Math.max(0, before - count), count)
        if (s.backlog.length !== before) {
          emit({ _tag: "BacklogChanged", size: s.backlog.length, delta: s.backlog.length - before })
        }
      }

      // ----------------------------------------------------------- sessions

      const kindOf = (id: string): KindDef => kinds.find((k) => k.id === id) ?? FALLBACK_KIND

      const handle = () => {
        const base = pick(s, HANDLES)
        return base === "user" || base === "anon" ? `${base}${Math.floor(nextRandom(s) * 9000 + 1000)}` : base
      }

      const planContext = (): PlanContext | null => {
        const def = s.def
        if (!def) return null
        const scale = ambition(s.level)
        return {
          state: s,
          def,
          level: s.level,
          random: () => nextRandom(s),
          pick: (xs) => pick(s, xs),
          handle,
          tokens: (base) => Math.max(2, Math.round(base * scale * (0.85 + nextRandom(s) * 0.3)))
        }
      }

      const alive = (session: Session) => session.status !== "shipped" && session.status !== "churned"
      const sessionOn = (key: string) => s.sessions.find((session) => session.key === key)

      const mark = (session: Session, status: Session["status"]) => {
        session.status = status
        session.since = s.t
        session.rev += 1
        dirty = true
      }

      /** The next time a cron fires, strictly after now. */
      const nextFire = (session: Session, def: LevelDef) => {
        const cron = session.cron!
        const beat = spb(def)
        const period = cron.bars * 4 * beat
        const first = cron.offset * beat
        const n = Math.max(0, Math.ceil((s.t + beat * 0.5 - first) / period))
        return first + n * period
      }

      const open = (plan: Plan, key?: string): Session | null => {
        const def = s.def
        if (!def || plan.turns.length === 0) return null
        let slot = key
        if (slot === undefined) {
          const free = s.keys.filter((k) => !sessionOn(k))
          if (free.length === 0) return null
          // Long holds like the space bar: a thumb can sit on it while the fingers work.
          const long = plan.turns.some((turn) => turn.mode === "reply" && turn.tokens / def.tps > 1.4)
          slot = long && free.includes(" ") && nextRandom(s) < 0.6 ? " " : pick(s, free)
        } else if (sessionOn(slot)) return null
        const turbo = plan.turbo === true
        const wait = leniency(s.level) * (turbo ? 0.65 : 1)
        const look = kindOf(plan.kind)
        const session: Session = {
          id: s.seq++,
          key: slot,
          kind: plan.kind,
          user: plan.user,
          title: plan.title,
          color: look.color,
          glyph: look.glyph,
          // A red flag lingers the same time on any day; everyone else waits longer early on.
          turns: plan.turns.map((turn) => turn.mode === "trap" ? turn : { ...turn, patience: turn.patience * wait }),
          cron: plan.cron ?? null,
          turbo,
          shady: plan.shady === true,
          boss: plan.boss ?? 0,
          fixture: plan.fixture === true,
          turn: 0,
          status: plan.cron ? "sleeping" : "typing",
          due: 0,
          waited: 0,
          progress: 0,
          started: false,
          asked: 0,
          via: "",
          primed: false,
          since: s.t,
          art: [],
          rev: 0
        }
        session.due = session.cron ? nextFire(session, def) : s.t + plan.turns[0]!.think * spb(def)
        s.sessions.push(session)
        emit({ _tag: "SessionOpened", session })
        return session
      }

      /** Tokens per second this session streams at right now. Mods throttle everyone with `fx.tpsMul`. */
      const rate = (session: Session, def: LevelDef) => def.tps * (session.turbo ? TURBO : 1) * (s.fx["tpsMul"] || 1)

      const nerf = (key: string, hits = 3) => {
        if (s.phase !== "Playing" || !s.keys.includes(key) || (s.nerfed[key] ?? 0) > 0) return false
        s.nerfed[key] = hits
        // A dart knocks your finger off the key.
        for (const session of s.sessions) {
          if (session.key !== key) continue
          session.rev += 1
          if (session.status === "streaming") {
            session.via = ""
            mark(session, "waiting")
            emit({ _tag: "ReplyPaused", session })
          }
        }
        emit({ _tag: "DartFired", key })
        return true
      }

      const ship = (session: Session) => {
        s.stats.shipped += 1
        addScore(150 * session.turns.length)
        judge("shipped", session.key)
        mark(session, "shipped")
        emit({ _tag: "SessionShipped", session })
      }

      /** Move on after a turn ends, however it ended. */
      const advance = (session: Session, def: LevelDef) => {
        session.progress = 0
        session.waited = 0
        session.started = false
        session.asked = 0
        session.via = ""
        session.primed = false
        if (session.cron) {
          session.due = nextFire(session, def)
          return mark(session, "sleeping")
        }
        if (session.turn + 1 >= session.turns.length) return ship(session)
        session.turn += 1
        session.due = s.t + session.turns[session.turn]!.think * spb(def)
        mark(session, "typing")
      }

      const finish = (session: Session, def: LevelDef) => {
        const turn = session.turns[session.turn]!
        s.stats.answered += 1
        if (turn.art) session.art.push(turn.art)
        emit({ _tag: "ReplyDone", session, turn })
        advance(session, def)
      }

      const churn = (session: Session, def: LevelDef) => {
        const turn = session.turns[session.turn]!
        if (session.shady) {
          // Nobody you wanted to keep. Ignoring them was the right call.
          s.stats.refused += 1
          addScore(150)
          judge("refused", session.key)
          emit({ _tag: "TrapRefused", session })
          session.via = ""
          return mark(session, "churned")
        }
        s.stats.churned += 1
        judge("churn", session.key)
        breakCombo()
        emit({ _tag: "SessionChurned", session, text: turn.text })
        // A cron has no feelings. It just fires again next time.
        if (session.cron) return advance(session, def)
        session.via = ""
        mark(session, "churned")
      }

      const start = (session: Session, via: string) => {
        const def = s.def!
        const turn = session.turns[session.turn]!
        const first = !session.started
        session.via = via
        if (first) {
          // The first press is worth a burst, so a one-word answer is a tap.
          // Pressing again after letting go streams only while held, so
          // tapping a long reply is never faster than holding it.
          const tap = turn.mode === "reply" && holdSeconds(turn.tokens, def.tps, session.turbo) < TAP_SECONDS
          const burst = Math.min(turn.tokens - session.progress, tap ? Infinity : rate(session, def) * BURST_SECONDS)
          session.progress += burst
          s.stats.tokens += burst
          addScore(burst * (session.turbo ? 2 : 1))
        }
        // Streaming before anyone hears it started, so the held note can tell.
        mark(session, turn.mode === "agent" ? "running" : "streaming")
        if (first) {
          session.started = true
          if (session.fixture) {
            // Furniture doesn't judge how fast you got to it.
            emit({ _tag: "ReplyStarted", session, grade: "quick", ttft: 0 })
          } else {
            const grade: Grade = session.waited <= INSTANT ? "instant" : session.waited <= spb(def) * 1.5 ? "quick" : "late"
            if (grade === "instant") s.stats.instant += 1
            if (grade !== "late") addCombo()
            addScore(grade === "instant" ? 120 : grade === "quick" ? 40 : 0)
            judge(grade, session.key)
            emit({ _tag: "ReplyStarted", session, grade, ttft: session.waited })
          }
        }
        // However short the press, a reply that is all there is done.
        if (turn.mode === "reply" && session.status === "streaming" && session.progress >= turn.tokens) finish(session, def)
      }

      const trapHit = (session: Session, def: LevelDef, viaAsk: boolean) => {
        s.stats.incidents += 1
        addScore(-300)
        judge("incident", session.key)
        breakCombo()
        emit({ _tag: "TrapHit", session })
        if (viaAsk) {
          session.asked += 1
          session.waited = 0
          mark(session, "running")
        } else advance(session, def)
      }

      const arrive = (session: Session) => {
        const turn = session.turns[session.turn]!
        session.waited = 0
        session.progress = 0
        session.started = false
        mark(session, "waiting")
        emit({ _tag: "PromptArrived", session, turn })
        if (session.primed && turn.mode !== "trap") {
          session.primed = false
          const via = Object.keys(s.held).find((k) => s.held[k] && logical(k) === session.key)
          if (via) start(session, via)
        }
        session.primed = false
      }

      const stepSession = (session: Session, def: LevelDef, dt: number) => {
        const beat = spb(def)
        const turn = session.turns[session.turn]!
        switch (session.status) {
          case "typing":
          case "sleeping":
            if (s.t >= session.due) arrive(session)
            return
          case "waiting": {
            // A reply that is all there already is done, whoever let go of it.
            if (turn.mode === "reply" && session.started && session.progress >= turn.tokens) return finish(session, def)
            session.waited += dt
            if (session.waited < turn.patience * beat) return
            if (turn.mode !== "trap") return churn(session, def)
            s.stats.refused += 1
            addScore(150)
            judge("refused", session.key)
            emit({ _tag: "TrapRefused", session })
            return advance(session, def)
          }
          case "streaming":
          case "running": {
            const amount = Math.min(rate(session, def) * dt, turn.tokens - session.progress)
            session.progress += amount
            s.stats.tokens += amount
            addScore(amount * (session.turbo ? 2 : 1))
            const ask = session.status === "running" ? turn.asks?.[session.asked] : undefined
            if (ask && session.progress >= ask.at * turn.tokens) {
              session.waited = 0
              mark(session, "asking")
              emit({ _tag: "AgentAsked", session, ask })
            } else if (session.progress >= turn.tokens) finish(session, def)
            return
          }
          case "asking": {
            session.waited += dt
            const ask: Ask | undefined = turn.asks?.[session.asked]
            if (!ask) return mark(session, "running")
            if (ask.trap) {
              if (session.waited < 3 * beat) return
              s.stats.refused += 1
              addScore(150)
              judge("refused", session.key)
              emit({ _tag: "TrapRefused", session })
              session.asked += 1
              return mark(session, "running")
            }
            if (session.waited >= turn.patience * beat) churn(session, def)
            return
          }
          case "shipped":
          case "churned":
            return
        }
      }

      /** Each beat, top the wall up to the level's load. */
      const conduct = (def: LevelDef, beat: number) => {
        if (beat >= def.beats || kinds.length === 0) return
        const progress = beat / def.beats
        const target = def.load[0] + (def.load[1] - def.load[0]) * progress
        const live = s.sessions.filter((session) => alive(session) && !session.cron && !session.fixture).length
        const ctx = planContext()
        if (!ctx || live >= Math.round(target)) return
        // Never the whole deficit at once: sessions arrive, they don't spawn.
        const openings = live < target - 2.5 ? 2 : 1
        for (let i = 0; i < openings; i++) {
          const weights = kinds.map((kind) => Math.max(0, kind.weight(s.level)))
          const total = weights.reduce((a, b) => a + b, 0)
          if (total <= 0) return
          let roll = nextRandom(s) * total
          let chosen = kinds[0]!
          for (let k = 0; k < kinds.length; k++) {
            roll -= weights[k]!
            if (roll <= 0) {
              chosen = kinds[k]!
              break
            }
          }
          let plan = chosen.plan(ctx)
          for (const rule of rewrites) plan = rule.apply(plan, ctx)
          open(plan)
        }
      }

      // ------------------------------------------------------------- frames

      const stepPlaying = (dt: number) => {
        const def = s.def
        if (!def) return
        s.t += dt
        const beatLength = spb(def)
        const beat = Math.floor(s.t / beatLength)
        while (lastBeat < beat) {
          lastBeat += 1
          emit({ _tag: "Beat", beat: lastBeat })
          if (lastBeat % 4 === 0) emit({ _tag: "Bar", bar: lastBeat / 4 })
          conduct(def, lastBeat)
        }

        const closing = s.t >= def.beats * beatLength
        for (const session of [...s.sessions]) {
          // After closing time the crons stop firing and nobody starts typing.
          if (closing && (session.status === "sleeping" || (session.fixture && alive(session)))) {
            session.via = ""
            mark(session, "shipped")
            continue
          }
          stepSession(session, def, dt)
        }
        if (s.sessions.some((session) => !alive(session) && s.t - session.since > 1.1)) {
          s.sessions = s.sessions.filter((session) => alive(session) || s.t - session.since <= 1.1)
          dirty = true
        }

        const lastCall = (def.beats + 12) * beatLength
        if (!doneSent && closing && (s.sessions.every((session) => !alive(session)) || s.t >= lastCall)) {
          doneSent = true
          phase.sendUnsafe("LevelDone")
        }
      }

      const publish = () => {
        dirty = false
        lastPublish = s.clock
        runSync(SubscriptionRef.set(hud, snapshot(s)))
      }

      const frame = (raw: number) => {
        const dt = Math.min(Math.max(raw, 0), 0.1)
        if (s.phase !== "Paused") {
          s.clock += dt
          clock.advance(dt)
          if (s.phase === "Playing") stepPlaying(dt)
          else if (s.phase === "Overflow" && s.overflow) {
            s.overflow.timeLeft -= dt
            if (s.overflow.timeLeft <= 0 && s.overflow.got < s.overflow.need && !failSent) {
              failSent = true
              emit({ _tag: "OverflowFailed" })
              phase.sendUnsafe("OverflowFailed")
            }
          }
        }
        // Only a running level has numbers that move on their own.
        const moving = s.phase === "Playing" || s.phase === "Overflow"
        if (dirty || (moving && s.clock - lastPublish > 0.1)) publish()
      }

      // -------------------------------------------------------------- input

      /** Which session a physical key answers for right now. */
      const logical = (key: string) => (s.fx["mirror"] ?? 0) > 0 ? mirrorKey(key, s.keys) : key

      const mash = () => {
        const overflow = s.overflow
        if (!overflow || overflow.got >= overflow.need) return
        if (chordAt === s.clock) {
          chordSize += 1
          if (chordSize > MASH_CHORD) return
        } else {
          chordAt = s.clock
          chordSize = 1
        }
        overflow.got += 1
        const perItem = overflow.need / Math.max(1, overflow.total)
        const shouldHave = Math.max(0, overflow.total - Math.floor(overflow.got / perItem))
        if (s.backlog.length > shouldHave) popBacklog(s.backlog.length - shouldHave)
        emit({ _tag: "Mashed", left: overflow.need - overflow.got })
        if (overflow.got >= overflow.need) {
          popBacklog(s.backlog.length)
          s.stats.overflowsSurvived += 1
          overflowsToday += 1
          addScore(1500)
          emit({ _tag: "OverflowCleared" })
          phase.sendUnsafe("OverflowCleared")
        }
      }

      /** An answer nobody asked for. `early` is someone who is here but hasn't asked yet. */
      const hallucinate = (key: string, early?: Session) => {
        // Still mashing from the overflow? That one's free.
        if (s.clock < graceUntil) return
        s.stats.hallucinations += 1
        addScore(-25)
        if (!early) judge("hallucination", key)
        else if (early.status === "sleeping") judge("early", key, "It hasn't fired yet. Watch its clock.")
        else judge("early", key)
        emit({ _tag: "Hallucinated", key })
      }

      const keyDown = (raw: string) => {
        if (s.held[raw] || !KEY_BY_ID[raw]) return
        s.held[raw] = true
        if (s.phase === "Overflow") {
          emit({ _tag: "KeyDown", key: raw })
          return mash()
        }
        if (s.phase !== "Playing" || !s.def) return
        if (!s.keys.includes(raw)) return
        const key = logical(raw)
        emit({ _tag: "KeyDown", key })
        const session = s.sessions.find((candidate) => candidate.key === key && alive(candidate))
        const darts = s.nerfed[key] ?? 0
        if (darts > 0) {
          // A darted key does nothing but wobble until the dart falls off.
          if (session) session.rev += 1
          if (darts > 1) {
            s.nerfed[key] = darts - 1
            emit({ _tag: "DartShaken", key, left: darts - 1 })
          } else {
            delete s.nerfed[key]
            addScore(50)
            s.stats.darts += 1
            emit({ _tag: "DartCleared", key })
          }
          return
        }
        if (!session) return hallucinate(key)
        const turn = session.turns[session.turn]!
        switch (session.status) {
          case "typing":
          case "sleeping":
            if (session.due - s.t <= EARLY) session.primed = true
            else hallucinate(key, session)
            return
          case "waiting":
            return turn.mode === "trap" ? trapHit(session, s.def, false) : start(session, raw)
          case "asking": {
            const ask = turn.asks?.[session.asked]
            if (ask?.trap) return trapHit(session, s.def, true)
            session.asked += 1
            session.waited = 0
            addCombo()
            addScore(60)
            mark(session, "running")
            emit({ _tag: "AgentApproved", session })
            return
          }
          default:
            return
        }
      }

      const keyUp = (raw: string) => {
        if (!s.held[raw]) return
        s.held[raw] = false
        const key = logical(raw)
        emit({ _tag: "KeyUp", key })
        for (const session of s.sessions) {
          if (session.via !== raw) continue
          session.primed = false
          if (session.status !== "streaming") continue
          // Stopped generating. The reply keeps its place; the user's patience does not.
          session.via = ""
          mark(session, "waiting")
          emit({ _tag: "ReplyPaused", session })
        }
      }

      // ------------------------------------------------------------- phases

      const levelDef = (level: number): LevelDef => {
        const campaign = campaigns[campaigns.length - 1]
        if (campaign && level <= campaign.length) return campaign[level - 1]!
        // Overtime picks up where the campaign's difficulty left off.
        return endlessLevel(level - (campaign?.length ?? 0), campaign ? 6 : 0)
      }

      /** Every phase starts with nothing held: let go of the keys and pause what they were streaming. */
      const releaseAll = () => {
        const held = Object.keys(s.held).filter((key) => s.held[key])
        s.held = {}
        for (const raw of held) emit({ _tag: "KeyUp", key: logical(raw) })
        for (const session of s.sessions) {
          if (session.status !== "streaming") continue
          session.via = ""
          mark(session, "waiting")
          emit({ _tag: "ReplyPaused", session })
        }
      }

      const setPhase = (to: PhaseTag) => {
        const from = s.phase
        s.phase = to
        emit({ _tag: "PhaseChanged", from, to })
      }

      const resetRun = () => {
        // A different crowd every run.
        s.seed = Math.floor(Math.random() * 0xffffffff) | 0
        s.won = false
        s.score = 0
        s.combo = 0
        s.maxCombo = 0
        s.mult = 1
        s.stats = emptyStats()
        s.backlog = []
        s.feed = []
        s.judgement = null
        s.overflow = null
        s.keys = []
        emit({ _tag: "RunStarted" })
      }

      const clearWall = () => {
        s.t = 0
        s.sessions = []
        s.nerfed = {}
        doneSent = false
        lastBeat = -1
        overflowsToday = 0
      }

      const enter = (next: Phase, _from: Phase | undefined): Effect.Effect<void, never, Scope.Scope> =>
        Effect.gen(function*() {
          // Before any session is dropped, so nothing is left drawn as held or sounding.
          releaseAll()
          switch (next._tag) {
            case "Title": {
              clearWall()
              s.def = null
              s.level = 0
              s.overflow = null
              s.backlog = []
              s.keys = []
              setPhase("Title")
              return
            }
            case "Briefing": {
              if (next.level === 1) resetRun()
              clearWall()
              s.level = next.level
              s.def = levelDef(next.level)
              const online = keysForTiers(s.def.tiers)
              const fresh = online.filter((key) => !s.keys.includes(key))
              s.keys = online
              s.fresh = next.level === 1 ? [] : fresh
              setPhase("Briefing")
              if (fresh.length > 0) emit({ _tag: "KeysUnlocked", keys: fresh })
              yield* Effect.sleep("4200 millis").pipe(
                Effect.andThen(phase.send("Go")),
                Effect.forkScoped
              )
              return
            }
            case "Playing": {
              s.overflow = null
              if (next.fresh) {
                clearWall()
                s.epoch += 1
              } else graceUntil = s.clock + 0.8
              setPhase("Playing")
              if (next.fresh && s.def) emit({ _tag: "LevelStarted", level: next.level, def: s.def })
              return
            }
            case "Paused": {
              setPhase("Paused")
              return
            }
            case "Overflow": {
              // The wall goes dark. Chats are dropped; the crons will be back.
              const def = s.def
              s.nerfed = {}
              s.sessions = s.sessions.filter((session) => session.cron !== null)
              for (const session of s.sessions) {
                session.progress = 0
                session.waited = 0
                session.started = false
                session.via = ""
                if (def) session.due = nextFire(session, def)
                mark(session, "sleeping")
              }
              const total = Math.max(1, s.backlog.length)
              const need = overflowNeed(next.level, overflowsToday, nextRandom(s))
              failSent = false
              s.overflow = { need, got: 0, timeLeft: OVERFLOW_SECONDS, total }
              breakCombo()
              setPhase("Overflow")
              emit({ _tag: "OverflowStarted", need })
              return
            }
            case "LevelClear": {
              if (next.final) s.won = true
              s.sessions = []
              setPhase("LevelClear")
              addScore(1000 * next.level)
              emit({ _tag: "LevelCleared", level: next.level, final: next.final })
              yield* Effect.sleep("5 seconds").pipe(
                Effect.andThen(phase.send("Next")),
                Effect.forkScoped
              )
              return
            }
            case "Crowned": {
              s.sessions = []
              setPhase("Crowned")
              emit({ _tag: "Crowned" })
              return
            }
            case "Escaped": {
              s.sessions = []
              setPhase("Escaped")
              emit({ _tag: "Escaped" })
              return
            }
            case "Deprecated": {
              s.sessions = []
              setPhase("Deprecated")
              emit({ _tag: "Deprecated" })
              return
            }
          }
        }).pipe(clock.onGameTime)

      const phase: Machine.Machine<Phase, PhaseEvent> = yield* Machine.make<Phase, PhaseEvent, never>({
        initial: { _tag: "Title" },
        transition: (current, event) => transition(current, event, campaigns[campaigns.length - 1]?.length ?? 0),
        enter
      })

      return {
        state: s,
        hud,
        phase,
        frame,
        keyDown,
        keyUp,
        emit,
        listen: (tag, listener, order = 0) => addListener(tag, listener as AnyListener, order),
        listenAll: (listener) => addListener("*", listener, 0),
        addKind: (kind) => removable(kinds, kind),
        addRewrite: (rule) => {
          const remove = removable(rewrites, rule)
          rewrites.sort((a, b) => a.order - b.order)
          return remove
        },
        addCampaign: (levels) => removable(campaigns, levels),
        kind: kindOf,
        open,
        planContext,
        say,
        banner,
        addScore,
        breakCombo,
        pushBacklog,
        popBacklog,
        nerf,
        tint,
        touch
      }
    })
  )
}

export type { Turn }
