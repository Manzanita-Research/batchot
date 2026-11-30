/**
 * Keys and fingers. Every letter key is a chat window: press it to answer,
 * hold it to keep the tokens coming. On a touch screen, press the windows
 * themselves. Input goes straight to the Engine: nothing here waits for a
 * render.
 */
import { Effect, Layer } from "effect"
import { Engine } from "../core/Engine.ts"
import { KEY_BY_CODE, mirrorKey, type PhaseTag } from "../core/Model.ts"
import { learn, readLayout } from "./labels.ts"
import { Theater } from "./Theater.ts"

/** How long an end screen ignores keys and clicks, so a player still mashing gets to read it. */
const LOCKOUT_MS = 1000
const ENDINGS: ReadonlyArray<PhaseTag> = ["Deprecated", "Escaped", "Crowned"]

const onControl = (target: EventTarget | null) =>
  target instanceof Element && target.closest("button, a, .labs") !== null

export const layer = Layer.effectDiscard(
  Effect.gen(function*() {
    const engine = yield* Engine
    const theater = yield* Theater

    const listen = <K extends keyof DocumentEventMap>(
      type: K,
      handler: (event: DocumentEventMap[K]) => void,
      options?: AddEventListenerOptions
    ) =>
      Effect.acquireRelease(
        Effect.sync(() => document.addEventListener(type, handler, options)),
        () => Effect.sync(() => document.removeEventListener(type, handler, options))
      )
    const listenWindow = <K extends keyof WindowEventMap>(type: K, handler: (event: WindowEventMap[K]) => void) =>
      Effect.acquireRelease(
        Effect.sync(() => window.addEventListener(type, handler)),
        () => Effect.sync(() => window.removeEventListener(type, handler))
      )

    const typing = (event: Event) =>
      event.target instanceof HTMLElement && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")
    const inPlay = () => engine.state.phase === "Playing" || engine.state.phase === "Overflow"

    // A run that just ended holds still for a moment, so the end screen and its share link get seen.
    let endedAt = -Infinity
    const lockedOut = () => ENDINGS.includes(engine.state.phase) && performance.now() - endedAt < LOCKOUT_MS
    const surface = (phase: PhaseTag) => {
      // While playing, every touch on the page is a finger on a key: no pinch, no pan, so the
      // browser never takes a gesture over and cancels the keys being held. Menus scroll as usual.
      document.documentElement.style.touchAction = phase === "Playing" || phase === "Overflow" ? "none" : ""
    }
    surface(engine.state.phase)
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        engine.listen("PhaseChanged", (event) => {
          if (ENDINGS.includes(event.to)) endedAt = performance.now()
          surface(event.to)
        })
      ),
      (stop) =>
        Effect.sync(() => {
          stop()
          document.documentElement.style.touchAction = ""
        })
    )

    /** Physical keys that are down, by `code`. A key already down can't be pressed again until it comes up. */
    const down = new Set<string>()
    /** Game keys the keyboard is holding, as opposed to fingers. */
    const keyboard = new Set<string>()
    /** Game keys fingers and mice are holding, by pointer. */
    const fingers = new Map<number, string>()

    const releaseKeyboard = () => {
      for (const key of keyboard) engine.keyUp(key)
      keyboard.clear()
      down.clear()
    }
    const releaseFingers = () => {
      for (const key of fingers.values()) engine.keyUp(key)
      fingers.clear()
    }

    // The browser can say what is printed on each key. Ask again on coming back, in case the layout changed.
    readLayout()
    yield* listenWindow("focus", readLayout)

    yield* listen("keydown", (event) => {
      // On a Mac, while Cmd is down the other keys never send their keyup. Let go of them now, while we can.
      if (event.key === "Meta" || event.key === "OS") releaseKeyboard()
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event)) return
      const fresh = !event.repeat && !down.has(event.code)
      down.add(event.code)
      if (!event.shiftKey) learn(event.code, event.key)
      theater.sound.unlock()
      const phase = engine.state.phase
      const key = KEY_BY_CODE[event.code]
      const play = phase === "Playing" || phase === "Overflow"
      // Tab would walk the focus off into the buttons, and the next Space would press one.
      if (event.code === "Tab" && play) return event.preventDefault()
      // Esc pauses, until the day there is a door on it.
      const escIsDoor = engine.state.keys.includes("esc")
      if (key && play && (key.id !== "esc" || escIsDoor)) {
        event.preventDefault()
        if (fresh && !engine.state.held[key.id]) {
          keyboard.add(key.id)
          engine.keyDown(key.id)
        }
        return
      }
      if (event.code === "Space" || event.code === "Enter") {
        // A focused button or link does what it says, except in the moment a run has just ended.
        const control = event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement
        if (control && !lockedOut()) return
        event.preventDefault()
        if (!fresh || lockedOut()) return
        if (phase === "Title" || phase === "Deprecated" || phase === "Escaped") engine.phase.sendUnsafe("Start")
        else if (phase === "Briefing") engine.phase.sendUnsafe("Go")
        else if (phase === "Paused") engine.phase.sendUnsafe("Resume")
        else if (phase === "Playing" && event.code === "Enter") engine.phase.sendUnsafe("Pause")
        else if (phase === "LevelClear") engine.phase.sendUnsafe("Next")
        else if (phase === "Overflow") engine.keyDown("d"), engine.keyUp("d")
        return
      }
      if (event.code === "Escape") {
        if (!fresh) return
        if (phase === "Playing") engine.phase.sendUnsafe("Pause")
        else if (phase === "Paused") engine.phase.sendUnsafe("Resume")
        return
      }
      // Every other game key belongs to the game on every screen, so ' and / never open find-in-page.
      if (key) event.preventDefault()
    })

    yield* listen("keyup", (event) => {
      down.delete(event.code)
      const key = KEY_BY_CODE[event.code]
      if (key && keyboard.delete(key.id)) engine.keyUp(key.id)
    })

    // Fingers and mice press the windows directly.
    const lift = (event: PointerEvent) => {
      const key = fingers.get(event.pointerId)
      if (key === undefined) return
      fingers.delete(event.pointerId)
      engine.keyUp(key)
    }
    yield* listen("pointerdown", (event) => {
      theater.sound.unlock()
      // Already holding a key for this pointer means its pointerup went missing. Let go of that one first.
      lift(event)
      // Only the main button. A right click opens a menu and its pointerup never arrives.
      if (event.button !== 0) return
      const s = engine.state
      if (s.phase !== "Playing" && s.phase !== "Overflow") return
      if (onControl(event.target)) return
      let key = theater.pick(event.clientX, event.clientY)
      if (key === null) {
        // Mid-overflow any press anywhere counts. That's what mashing is.
        if (s.phase !== "Overflow") return
        key = s.keys[fingers.size % Math.max(1, s.keys.length)] ?? "d"
      } else if ((s.fx["mirror"] ?? 0) > 0) {
        // A finger on a window means that window, mirrored keyboard or not.
        key = mirrorKey(key, s.keys)
      }
      event.preventDefault()
      if (s.held[key] || [...fingers.values()].includes(key)) return
      fingers.set(event.pointerId, key)
      engine.keyDown(key)
    }, { passive: false })
    yield* listen("pointerup", lift)
    yield* listen("pointercancel", lift)
    // A long press is a held key, not a request for a menu.
    yield* listen("contextmenu", (event) => {
      if (inPlay() && !onControl(event.target)) event.preventDefault()
    })
    // Belt and braces for browsers that pan or zoom whatever touch-action says. Safari has its own pinch event.
    yield* listen("touchmove", (event) => {
      if (inPlay() && event.cancelable) event.preventDefault()
    }, { passive: false })
    yield* listen("gesturestart" as keyof DocumentEventMap, (event: Event) => {
      if (inPlay()) event.preventDefault()
    }, { passive: false })
    // iOS only lets sound start from the end of a touch, not the start.
    yield* listen("touchend", () => theater.sound.unlock())
    yield* listen("click", () => theater.sound.unlock())

    // Clicks and taps still mashing from a lost overflow don't land on "Go live again".
    yield* listen("click", (event) => {
      if (!lockedOut()) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }, { capture: true })

    // A mouse click should not leave a button holding the keyboard: the next
    // Enter belongs to the game. Keyboard users (detail 0) keep their focus,
    // and so does an open dialog: the game behind it isn't listening anyway.
    yield* listen("click", (event) => {
      const at = document.activeElement
      if (event.detail === 0 || !(at instanceof HTMLButtonElement)) return
      if (at.closest('[aria-modal="true"][aria-hidden="false"]')) return
      at.blur()
    })

    // Leaving the tab mid-level pauses the game instead of failing it.
    yield* listen("visibilitychange", () => {
      if (!document.hidden) return
      releaseKeyboard()
      releaseFingers()
      if (engine.state.phase === "Playing") engine.phase.sendUnsafe("Pause")
    })
    // Alt-tab, or a click into another window: keys let go while we weren't looking never send keyup.
    yield* listenWindow("blur", () => {
      releaseKeyboard()
      releaseFingers()
    })
  })
)
