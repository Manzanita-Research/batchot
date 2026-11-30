/**
 * The soundtrack, synthesized live. No samples: every kick, airhorn and
 * sparkle is an oscillator. The music is scheduled a few milliseconds ahead
 * of the Engine's clock, so the beat you hear is the beat you play.
 */
import type { Fx, GameEvent, GameState, LevelDef } from "../core/Model.ts"
import { KEY_BY_ID, spb } from "../core/Model.ts"

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)
const PENTATONIC = [0, 3, 5, 7, 10]
const CHORDS = [0, 0, 8, 10]

export class Sound {
  private ctx: BaseAudioContext | null = null
  /** Filming: the context is stepped by hand, so it never reports "running". */
  private stepped = false
  private master!: GainNode
  private music!: GainNode
  private noise!: AudioBuffer
  private muted = false
  private scheduled = -1
  private titleStep = -1
  private level: LevelDef | null = null
  private holds = new Map<number, { stop: () => void }>()

  /** The tab is hidden, and the context was suspended for it. */
  private hidden = false
  private suspendedForHidden = false

  /**
   * Browsers only allow sound after a click or key press. Call from one, every
   * time: it also wakes a context the system has suspended or interrupted since.
   *
   * iOS is the hard case. A phone call, Siri or another app can interrupt the
   * context ("interrupted" in Safari, or plain "suspended"), and only a new
   * gesture may resume it; a closed context has to be built again. None of this
   * can be tried outside a real iPhone, so every step is allowed to fail.
   */
  unlock() {
    try {
      if (this.ctx instanceof AudioContext && this.ctx.state === "closed") this.drop()
      if (!this.ctx) {
        // Ask to be played like music, so the ring/silent switch doesn't mute the game on iOS.
        try {
          const session = (navigator as { audioSession?: { type: string } }).audioSession
          if (session) session.type = "playback"
        } catch {
          // Older Safari has no audio session, everyone else ignores it.
        }
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        const ctx = new Ctor()
        // When the system pauses us, try to come back by ourselves. Where that's refused, the next gesture does it.
        ctx.addEventListener("statechange", () => {
          if (ctx === this.ctx && this.asleep(ctx) && !this.hidden) void ctx.resume().catch(() => {})
        })
        this.wire(ctx)
      }
      if (this.ctx instanceof AudioContext && this.asleep(this.ctx) && !this.hidden) void this.ctx.resume().catch(() => {})
    } catch {
      this.ctx = null
    }
  }

  /** Suspended, or Safari's "interrupted", which isn't in the DOM types yet. */
  private asleep(ctx: AudioContext) {
    const state = ctx.state as string
    return state === "suspended" || state === "interrupted"
  }

  /** Let go of a dead context. Held notes on it are gone with it. */
  private drop() {
    for (const hold of this.holds.values()) {
      try {
        hold.stop()
      } catch {
        // Its context is closed.
      }
    }
    this.holds.clear()
    this.scheduled = -1
    this.titleStep = -1
    this.level = null
    this.ctx = null
  }

  /** Quiet while the tab is hidden, so a phone doesn't keep the audio hardware awake in a pocket. */
  setHidden(hidden: boolean) {
    this.hidden = hidden
    const ctx = this.ctx
    if (this.stepped || !(ctx instanceof AudioContext)) return
    try {
      if (hidden && ctx.state === "running") {
        this.suspendedForHidden = true
        void ctx.suspend().catch(() => {})
      } else if (!hidden && this.suspendedForHidden) {
        this.suspendedForHidden = false
        // iOS may refuse this without a gesture. Then the next tap or key press resumes it.
        void ctx.resume().catch(() => {})
      }
    } catch {
      // Nothing to be done. The next gesture tries again.
    }
  }

  /** Play into this context instead of the speakers. The film crew hands in an offline one. */
  adopt(ctx: BaseAudioContext, music = true) {
    this.holds.clear()
    this.level = null
    this.scheduled = -1
    this.titleStep = -1
    this.stepped = true
    this.wire(ctx)
    // A trailer lays its own music bed under the takes, so a take can be recorded dry.
    if (!music) this.music.gain.value = 0
  }

  private wire(ctx: BaseAudioContext) {
    this.ctx = ctx
    // A hard squash, then a trim, so forty airhorns at once still can't clip.
    const squash = ctx.createDynamicsCompressor()
    squash.threshold.value = -16
    squash.knee.value = 6
    squash.ratio.value = 14
    squash.attack.value = 0.002
    squash.release.value = 0.12
    const trim = ctx.createGain()
    trim.gain.value = 1.15
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 1
    this.music = ctx.createGain()
    this.music.gain.value = 0.9
    this.music.connect(this.master)
    this.master.connect(squash).connect(trim).connect(ctx.destination)
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02)
  }

  // -------------------------------------------------------------- voices

  private tone(options: {
    freq: number
    at?: number
    dur: number
    type?: OscillatorType
    gain?: number
    slideTo?: number
    out?: AudioNode
    cutoff?: number
    attack?: number
  }) {
    const ctx = this.ctx
    if (!ctx) return
    const at = Math.max(ctx.currentTime, options.at ?? ctx.currentTime)
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = options.type ?? "triangle"
    osc.frequency.setValueAtTime(options.freq, at)
    if (options.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slideTo), at + options.dur)
    const peak = options.gain ?? 0.2
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(peak, at + (options.attack ?? 0.005))
    gain.gain.exponentialRampToValueAtTime(0.0001, at + options.dur)
    let node: AudioNode = osc
    if (options.cutoff) {
      const filter = ctx.createBiquadFilter()
      filter.type = "lowpass"
      filter.frequency.setValueAtTime(options.cutoff, at)
      filter.Q.value = 6
      osc.connect(filter)
      node = filter
    }
    node.connect(gain).connect(options.out ?? this.master)
    osc.start(at)
    osc.stop(at + options.dur + 0.05)
    return { osc, gain }
  }

  private hiss(options: { at?: number; dur: number; gain?: number; band?: number; q?: number; out?: AudioNode; sweepTo?: number }) {
    const ctx = this.ctx
    if (!ctx) return
    const at = Math.max(ctx.currentTime, options.at ?? ctx.currentTime)
    const source = ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = "bandpass"
    filter.frequency.setValueAtTime(options.band ?? 6000, at)
    if (options.sweepTo) filter.frequency.exponentialRampToValueAtTime(options.sweepTo, at + options.dur)
    filter.Q.value = options.q ?? 1
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(options.gain ?? 0.2, at)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + options.dur)
    source.connect(filter).connect(gain).connect(options.out ?? this.master)
    source.start(at)
    source.stop(at + options.dur + 0.05)
  }

  private kick(at: number, gain = 0.9) {
    this.tone({ freq: 150, slideTo: 42, dur: 0.22, type: "sine", gain, at, out: this.music })
  }

  private clap(at: number) {
    this.hiss({ at, dur: 0.14, gain: 0.35, band: 1800, q: 0.8, out: this.music })
    this.hiss({ at: at + 0.012, dur: 0.1, gain: 0.25, band: 2400, q: 0.8, out: this.music })
  }

  private hat(at: number, open: boolean) {
    this.hiss({ at, dur: open ? 0.16 : 0.04, gain: open ? 0.16 : 0.09, band: 9000, q: 0.6, out: this.music })
  }

  // --------------------------------------------------------------- music

  /** Call once a frame. Schedules whatever is due in the next 120 ms. */
  update(s: GameState) {
    const ctx = this.ctx
    if (!ctx || (ctx.state !== "running" && !this.stepped)) return
    if (s.phase === "Playing" && s.def) {
      if (this.level !== s.def || s.t < 0.05) {
        this.level = s.def
        this.scheduled = Math.floor(s.t / (spb(s.def) / 4)) - 1
      }
      const sixteenth = spb(s.def) / 4
      const until = s.t + 0.12
      while ((this.scheduled + 1) * sixteenth < until) {
        this.scheduled += 1
        const offset = this.scheduled * sixteenth - s.t
        if (offset > -0.03) this.step(s, s.def, this.scheduled, ctx.currentTime + Math.max(0, offset))
      }
      return
    }
    this.level = null
    // Everywhere else: a slow heartbeat so the room never goes silent.
    const tempo = s.phase === "Overflow" ? 0.11 : 0.34
    const index = Math.floor(s.clock / tempo)
    if (index === this.titleStep) return
    this.titleStep = index
    const at = ctx.currentTime + 0.02
    if (s.phase === "Overflow") {
      this.kick(at, 0.8)
      if (index % 2 === 0) this.tone({ freq: index % 4 === 0 ? 880 : 660, dur: 0.09, type: "square", gain: 0.1, at })
    } else if (s.phase === "Title" || s.phase === "Briefing" || s.phase === "LevelClear" || s.phase === "Crowned") {
      if (index % 4 === 0) this.kick(at, 0.5)
      if (index % 8 === 6) this.hat(at, true)
      const note = 45 + PENTATONIC[(index * 3) % 5]! + (index % 16 < 8 ? 0 : 3)
      if (index % 2 === 0) this.tone({ freq: hz(note + 12), dur: 0.5, type: "sine", gain: 0.06, at, out: this.music })
      if (index % 16 === 0) this.tone({ freq: hz(33), dur: 2.4, type: "sawtooth", gain: 0.1, cutoff: 220, at, out: this.music })
    }
  }

  private step(s: GameState, def: LevelDef, index: number, at: number) {
    const inBar = index % 16
    const bar = Math.floor(index / 16)
    const level = s.level
    const chord = def.root + CHORDS[bar % 4]!
    const fever = (s.fx["fever"] ?? 0) > 0

    if (inBar % 4 === 0) this.kick(at)
    if (level >= 5 && inBar === 14) this.kick(at, 0.5)
    if (inBar % 8 === 4) this.clap(at)
    if (inBar % 4 === 2) this.hat(at, true)
    else if (level >= 2 && inBar % 2 === 1) this.hat(at, false)

    // Rolling off-beat bass.
    if (inBar % 4 !== 0 && (level >= 4 || inBar % 2 === 0)) {
      this.tone({
        freq: hz(chord - 12),
        dur: 0.13,
        type: "sawtooth",
        gain: 0.2,
        cutoff: 500 + level * 120 + (fever ? 900 : 0),
        at,
        out: this.music
      })
    }
    // A cheap, shiny arpeggio that gets busier every level.
    const hash = ((index * 2654435761) >>> 0) % 100
    if (level >= 2 && hash < 22 + level * 6) {
      const degree = PENTATONIC[(index * 7 + bar) % 5]!
      this.tone({
        freq: hz(chord + 12 + degree + (hash % 2 ? 12 : 0)),
        dur: 0.12,
        type: "square",
        gain: fever ? 0.07 : 0.04,
        at,
        out: this.music
      })
    }
    // The last two bars: a riser, because something is always about to happen.
    const stepsLeft = def.beats * 4 - index
    if (stepsLeft === 32) this.hiss({ at, dur: (spb(def) / 4) * 32, gain: 0.12, band: 500, sweepTo: 9000, q: 2, out: this.music })
  }

  // ------------------------------------------------------------ reactions

  /** Every key has a note. Left to right climbs the scale; the top row is an octave up. */
  private pitch(key: string, root: number) {
    const def = KEY_BY_ID[key]
    if (!def) return root
    return root + PENTATONIC[def.col % 5]! + 12 * Math.floor(def.col / 5) + (def.row === 0 ? 12 : def.row >= 2 ? -12 : 0)
  }

  /** A note that lasts as long as the key is held. */
  private sustain(id: number, freq: number) {
    const ctx = this.ctx
    if (!ctx || this.holds.size >= 6) return
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    osc.type = "sawtooth"
    osc.frequency.value = freq
    filter.type = "lowpass"
    filter.frequency.setValueAtTime(500, ctx.currentTime)
    // The filter opens while tokens stream, so a long hold swells.
    filter.frequency.linearRampToValueAtTime(2600, ctx.currentTime + 3)
    gain.gain.setValueAtTime(0.0001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.055, ctx.currentTime + 0.05)
    osc.connect(filter).connect(gain).connect(this.master)
    osc.start()
    this.holds.set(id, {
      stop: () => {
        gain.gain.cancelScheduledValues(ctx.currentTime)
        gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03)
        osc.stop(ctx.currentTime + 0.2)
      }
    })
  }

  private release(id: number) {
    this.holds.get(id)?.stop()
    this.holds.delete(id)
  }

  onEvent(event: GameEvent, s: GameState) {
    const ctx = this.ctx
    if (!ctx) return
    const root = (s.def?.root ?? 45) + 12
    switch (event._tag) {
      case "PromptArrived": {
        const freq = hz(this.pitch(event.session.key, root) + 12)
        if (event.turn.mode === "trap") this.tone({ freq: 110, dur: 0.25, type: "sawtooth", gain: 0.08, cutoff: 500 })
        else if (event.session.cron) this.tone({ freq: freq * 2, dur: 0.05, type: "square", gain: 0.07 })
        else this.tone({ freq, dur: 0.12, type: "sine", gain: 0.07 })
        return
      }
      case "ReplyStarted": {
        const freq = hz(this.pitch(event.session.key, root) + 12)
        this.tone({ freq, dur: 0.16, type: "square", gain: 0.1, cutoff: 3200 })
        if (event.grade === "instant") this.tone({ freq: freq * 2, dur: 0.22, type: "triangle", gain: 0.09 })
        if (event.session.status === "streaming") this.sustain(event.session.id, freq / 2)
        return
      }
      case "ReplyPaused":
        return this.release(event.session.id)
      case "ReplyDone": {
        this.release(event.session.id)
        const freq = hz(this.pitch(event.session.key, root) + 24)
        this.tone({ freq, dur: 0.08, type: "triangle", gain: 0.08 })
        this.tone({ freq: freq * 1.5, dur: 0.14, type: "triangle", gain: 0.08, at: ctx.currentTime + 0.07 })
        return
      }
      case "AgentAsked":
        this.tone({ freq: event.ask.trap ? 196 : 1320, dur: 0.09, type: "square", gain: 0.07 })
        this.tone({ freq: event.ask.trap ? 185 : 1760, dur: 0.12, type: "square", gain: 0.07, at: ctx.currentTime + 0.11 })
        return
      case "AgentApproved":
        this.tone({ freq: hz(this.pitch(event.session.key, root) + 24), dur: 0.07, type: "square", gain: 0.08, cutoff: 4000 })
        return
      case "SessionShipped":
        ;[0, 7, 12].forEach((interval, i) =>
          this.tone({ freq: hz(this.pitch(event.session.key, root) + 12 + interval), dur: 0.14, type: "triangle", gain: 0.09, at: ctx.currentTime + i * 0.06 })
        )
        return
      case "SessionChurned":
        this.release(event.session.id)
        return this.womp()
      case "Hallucinated":
        this.tone({ freq: 233, dur: 0.07, type: "square", gain: 0.06 })
        return
      case "DartFired":
        // Thwip.
        this.hiss({ dur: 0.09, gain: 0.3, band: 3000, sweepTo: 600, q: 2 })
        this.tone({ freq: 190, slideTo: 80, dur: 0.12, type: "sine", gain: 0.25, at: ctx.currentTime + 0.07 })
        return
      case "DartShaken":
        this.tone({ freq: 280 + (3 - event.left) * 90, slideTo: 520, dur: 0.09, type: "triangle", gain: 0.12 })
        return
      case "DartCleared":
        this.tone({ freq: 500, slideTo: 1400, dur: 0.1, type: "sine", gain: 0.14 })
        return
      case "TrapRefused":
        this.hiss({ dur: 0.07, gain: 0.2, band: 5000 })
        this.tone({ freq: 700, slideTo: 1500, dur: 0.12, type: "sine", gain: 0.1 })
        return
      case "TrapHit":
        return this.stinger("alarm")
      case "KeysUnlocked":
        event.keys.slice(0, 8).forEach((key, i) =>
          this.tone({ freq: hz(this.pitch(key, root) + 12), dur: 0.18, type: "triangle", gain: 0.09, at: ctx.currentTime + i * 0.07 })
        )
        return
      case "Mashed": {
        const overflow = s.overflow
        const progress = overflow ? overflow.got / overflow.need : 0
        this.tone({ freq: 220 * Math.pow(2, progress * 2), dur: 0.06, type: "square", gain: 0.12 })
        return
      }
      case "OverflowStarted":
        this.hiss({ dur: 1.2, gain: 0.3, band: 300, sweepTo: 6000, q: 3 })
        return this.stinger("alarm")
      case "OverflowFailed":
      case "Deprecated":
        return this.stinger("sad")
      case "LevelStarted":
        this.tone({ freq: hz(root - 12), dur: 0.8, type: "sawtooth", gain: 0.2, cutoff: 900 })
        return
      case "LevelCleared":
        return this.stinger("fanfare")
      case "Crowned":
        this.sparkle(root)
        return this.stinger("fanfare")
      case "Escaped":
        // A door, a long way off, and then not much.
        this.hiss({ dur: 2.5, gain: 0.2, band: 4000, sweepTo: 200, q: 1 })
        this.tone({ freq: hz(root - 12), slideTo: hz(root - 24), dur: 3, type: "sine", gain: 0.2 })
        return
      case "SessionOpened":
        // The swarm arrives as a low hum.
        if (event.session.kind === "swarm") this.tone({ freq: 55 + Math.random() * 4, dur: 2.2, type: "sawtooth", gain: 0.07, cutoff: 260, attack: 0.4 })
        return
      case "PhaseChanged":
        if (event.to !== "Playing") {
          for (const hold of this.holds.values()) hold.stop()
          this.holds.clear()
        }
        return
      case "Fx":
        return this.onFx(event.fx, root)
    }
  }

  private onFx(fx: Fx, root: number) {
    if (fx.kind === "airhorn") return this.airhorn()
    if (fx.kind === "stinger") return fx.name === "sparkle" ? this.sparkle(root) : this.stinger(fx.name)
  }

  private womp() {
    this.tone({ freq: 140, slideTo: 60, dur: 0.28, type: "sawtooth", gain: 0.16, cutoff: 600 })
  }

  private sparkle(root: number) {
    const ctx = this.ctx
    if (!ctx) return
    for (let i = 0; i < 6; i++) {
      this.tone({
        freq: hz(root + 24 + PENTATONIC[(i * 2) % 5]! + (i > 2 ? 12 : 0)),
        dur: 0.18,
        type: "triangle",
        gain: 0.07,
        at: ctx.currentTime + i * 0.045
      })
    }
  }

  /** The most important instrument in the game. */
  private airhorn() {
    const ctx = this.ctx
    if (!ctx) return
    const blasts = [0, 0.16, 0.32]
    blasts.forEach((offset, i) => {
      const dur = i === 2 ? 0.75 : 0.11
      for (const freq of [466, 554, 698, 932]) {
        this.tone({
          freq: freq * 1.02,
          slideTo: freq * 0.94,
          dur,
          type: "sawtooth",
          gain: 0.075,
          cutoff: 3800,
          at: ctx.currentTime + offset
        })
      }
    })
  }

  private stinger(name: "swap" | "alarm" | "fanfare" | "sad" | "sparkle") {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    if (name === "alarm") {
      for (let i = 0; i < 4; i++) {
        this.tone({ freq: i % 2 ? 620 : 830, dur: 0.14, type: "square", gain: 0.11, at: now + i * 0.15 })
      }
    } else if (name === "fanfare") {
      ;[0, 4, 7, 12, 16].forEach((interval, i) =>
        this.tone({ freq: hz(60 + interval), dur: i === 4 ? 0.8 : 0.16, type: "sawtooth", gain: 0.11, cutoff: 3000, at: now + i * 0.11 })
      )
    } else if (name === "sad") {
      ;[0, -1, -2, -3].forEach((interval, i) =>
        this.tone({
          freq: hz(58 + interval),
          slideTo: i === 3 ? hz(50) : hz(58 + interval - 0.4),
          dur: i === 3 ? 0.9 : 0.3,
          type: "sawtooth",
          gain: 0.12,
          cutoff: 900,
          at: now + i * 0.32
        })
      )
    } else if (name === "swap") {
      this.hiss({ dur: 0.5, gain: 0.25, band: 8000, sweepTo: 300, q: 2 })
      this.tone({ freq: 1200, slideTo: 150, dur: 0.5, type: "sawtooth", gain: 0.1, cutoff: 2500 })
    }
  }
}
