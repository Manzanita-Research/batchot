/**
 * The Theater owns everything the player sees and hears outside the HUD:
 * the frame loop, the 3D stage and the sound. It is a Layer like everything
 * else, so a headless test simply leaves it out.
 */
import { Context, Effect, Layer, type Scope } from "effect"
import { Engine } from "../core/Engine.ts"
import { Sound } from "./Sound.ts"
import { Stage } from "./Stage.ts"

const FPS = 30

/**
 * The film crew. Open the game with #film and nothing moves until `film.step()`
 * is called: the game, the picture, the HUD's CSS animations and the sound all
 * advance by exactly one thirtieth of a second. The sound plays into an offline
 * context that is paused between frames, so the soundtrack that comes out of
 * `film.cut()` lines up with the pictures to the sample.
 */
const encode = (buffer: AudioBuffer, seconds: number): string => {
  const length = Math.min(buffer.length, Math.round(seconds * 48000))
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const pcm = new Int16Array(length * 2)
  for (let i = 0; i < length; i++) {
    pcm[i * 2] = Math.max(-1, Math.min(1, left[i]!)) * 32767
    pcm[i * 2 + 1] = Math.max(-1, Math.min(1, right[i]!)) * 32767
  }
  const bytes = new Uint8Array(pcm.buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(binary)
}

const makeFilm = (engine: Engine["Service"], sound: Sound, stage: () => Stage | null) => {
  let ctx: OfflineAudioContext | null = null
  let rendering: Promise<AudioBuffer> | null = null
  let frames = 0
  let clock = 0
  const born = new WeakMap<Animation, number>()
  const nextPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  const animations = () => {
    for (const animation of document.getAnimations()) {
      let at = born.get(animation)
      if (at === undefined) {
        at = clock
        born.set(animation, at)
        animation.pause()
      }
      animation.currentTime = (clock - at) * 1000
    }
  }
  return {
    /** Start a take. Sound is recorded for at most this many seconds. */
    roll: async (seconds: number, music = true) => {
      ctx = new OfflineAudioContext(2, Math.ceil(48000 * seconds), 48000)
      sound.adopt(ctx, music)
      frames = 0
      const first = ctx.suspend(0)
      rendering = ctx.startRendering()
      await first
    },
    /** A take's worth of frames with nobody filming, to let whatever piled up while fast-forwarding play out. */
    settle: (count: number) => {
      for (let i = 0; i < count; i++) {
        engine.frame(1 / FPS)
        stage()?.render(engine.state, 1 / FPS)
        clock += 1 / FPS
      }
    },
    /**
     * The game's own band, playing with no game: one tempo, no cuts, for a trailer to sit on.
     * Cues change the arrangement as it goes. Returns 16-bit stereo PCM, base64.
     */
    bed: async (
      seconds: number,
      bpm: number,
      root: number,
      riserEndsAt: number,
      cues: ReadonlyArray<{ at: number; level?: number; fever?: boolean; playing?: boolean; muted?: boolean; stinger?: "swap" | "alarm" | "fanfare" | "sad" | "sparkle"; airhorn?: boolean }>
    ) => {
      const offline = new OfflineAudioContext(2, Math.ceil(48000 * seconds), 48000)
      const band = new Sound()
      band.adopt(offline)
      const def = { name: "TRAILER", tagline: "", bpm, tps: 100, beats: Math.round((riserEndsAt * bpm) / 60), tiers: 1, load: [1, 1] as const, root }
      const fake = { phase: "Playing", def, t: 0, clock: 0, level: 1, fx: {} as Record<string, number> }
      let playing = true
      let next = 0
      const total = Math.floor(seconds * FPS)
      const done = offline.startRendering()
      for (let frame = 0; frame < total; frame++) {
        const paused = offline.suspend(Math.max(frame / FPS, 128 / 48000))
        if (frame > 0) void offline.resume()
        await paused
        fake.t = frame / FPS
        fake.clock = fake.t
        while (next < cues.length && cues[next]!.at <= fake.t + 1e-6) {
          const cue = cues[next++]!
          if (cue.level !== undefined) fake.level = cue.level
          if (cue.fever !== undefined) fake.fx["fever"] = cue.fever ? 1 : 0
          if (cue.playing !== undefined) playing = cue.playing
          if (cue.muted !== undefined) band.setMuted(cue.muted)
          if (cue.stinger) band.onEvent({ _tag: "Fx", fx: { kind: "stinger", name: cue.stinger } }, fake as never)
          if (cue.airhorn) band.onEvent({ _tag: "Fx", fx: { kind: "airhorn" } }, fake as never)
        }
        if (playing) band.update(fake as never)
      }
      void offline.resume()
      return encode(await done, total / FPS)
    },
    /** One video frame. Resolves when the page is ready to be photographed. */
    step: async () => {
      engine.frame(1 / FPS)
      sound.update(engine.state)
      stage()?.render(engine.state, 1 / FPS)
      clock += 1 / FPS
      await nextPaint()
      animations()
      if (ctx) {
        frames += 1
        const next = ctx.suspend(frames / FPS)
        void ctx.resume()
        await next
      }
    },
    /** End the take. Returns the soundtrack as 16-bit stereo PCM, base64. */
    cut: async () => {
      if (!ctx || !rendering) return ""
      void ctx.resume()
      const buffer = await rendering
      ctx = null
      rendering = null
      return encode(buffer, frames / FPS)
    }
  }
}

export class Theater extends Context.Service<Theater, {
  readonly sound: Sound
  /** Draw on this canvas for as long as the Scope stays open. */
  readonly attach: (canvas: HTMLCanvasElement) => Effect.Effect<boolean, never, Scope.Scope>
  /** Which key's screen is under this point of the page, if any. */
  readonly pick: (clientX: number, clientY: number) => string | null
}>()("batchot/Theater") {
  static readonly layer = Layer.effect(
    Theater,
    Effect.gen(function*() {
      const engine = yield* Engine
      const sound = new Sound()
      let stage: Stage | null = null
      /** Says so while the graphics card has taken the picture away. */
      let notice: HTMLElement | null = null

      yield* Effect.acquireRelease(
        Effect.sync(() =>
          engine.listenAll((event, state) => {
            sound.onEvent(event, state)
            stage?.onEvent(event, state)
          })
        ),
        (stop) => Effect.sync(stop)
      )

      // Filming: nobody runs the loop. The camera steps it, one video frame at a time.
      const filming = location.hash.includes("film")
      if (filming) {
        document.body.classList.add("film")
        ;(globalThis as { film?: unknown }).film = makeFilm(engine, sound, () => stage)
      }

      // A hidden tab goes quiet, and doesn't hold the phone's audio while it is in a pocket.
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const hide = () => sound.setHidden(document.hidden)
          document.addEventListener("visibilitychange", hide)
          return hide
        }),
        (hide) => Effect.sync(() => document.removeEventListener("visibilitychange", hide))
      )

      // The one loop: step the game, then the music, then the picture.
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          if (filming) return () => {}
          let last = performance.now()
          let handle = 0
          const frame = (now: number) => {
            const dt = (now - last) / 1000
            last = now
            // With no picture there is nothing to play by. Hold the game until it comes back.
            if (stage?.contextLost && engine.state.phase === "Playing") engine.phase.sendUnsafe("Pause")
            engine.frame(dt)
            sound.update(engine.state)
            stage?.render(engine.state, Math.min(dt, 0.1))
            handle = requestAnimationFrame(frame)
          }
          handle = requestAnimationFrame(frame)
          return () => cancelAnimationFrame(handle)
        }),
        (stop) => Effect.sync(stop)
      )

      return {
        sound,
        pick: (clientX, clientY) => stage?.pick(clientX, clientY) ?? null,
        attach: (canvas) =>
          Effect.acquireRelease(
            Effect.sync(() => {
              try {
                stage = new Stage(canvas, (lost) => {
                  notice?.remove()
                  notice = null
                  if (!lost) return
                  if (engine.state.phase === "Playing") engine.phase.sendUnsafe("Pause")
                  notice = document.createElement("p")
                  notice.className = "no-webgl"
                  notice.setAttribute("role", "status")
                  // Under the pause screen's buttons, not across its title.
                  Object.assign(notice.style, {
                    zIndex: "50",
                    opacity: "1",
                    top: "auto",
                    bottom: "14%",
                    transform: "translateX(-50%)",
                    padding: "0.6em 1.1em",
                    borderRadius: "0.8em",
                    background: "rgba(22, 6, 44, 0.88)",
                    color: "#fff"
                  })
                  notice.textContent = "The graphics card dropped the picture. The game is paused until it comes back."
                  ;(canvas.parentElement ?? document.body).append(notice)
                })
                return true
              } catch (error) {
                console.warn("BatChot: no WebGL, running without the 3D stage", error)
                return false
              }
            }),
            () =>
              Effect.sync(() => {
                notice?.remove()
                notice = null
                stage?.dispose()
                stage = null
              })
          )
      }
    })
  )
}
