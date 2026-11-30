/**
 * Keys and fingers. Every letter key is a chat window: press it to answer,
 * hold it to keep the tokens coming. On a touch screen, press the windows
 * themselves. Input goes straight to the Engine: nothing here waits for a
 * render.
 */
import { Effect, Layer } from "effect"
import { Engine } from "../core/Engine.ts"
import { KEY_BY_CODE, mirrorKey } from "../core/Model.ts"
import { Theater } from "./Theater.ts"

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

    const typing = (event: Event) =>
      event.target instanceof HTMLElement && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")

    yield* listen("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event)) return
      theater.sound.unlock()
      const phase = engine.state.phase
      const key = KEY_BY_CODE[event.code]
      const inPlay = phase === "Playing" || phase === "Overflow"
      // Esc pauses, until the day there is a door on it.
      const escIsDoor = engine.state.keys.includes("esc")
      if (key && inPlay && (key.id !== "esc" || escIsDoor)) {
        // Slash and quote open find-in-page in some browsers. Not today.
        event.preventDefault()
        if (!event.repeat) engine.keyDown(key.id)
        return
      }
      if (event.repeat) return
      if (event.code === "Space" || event.code === "Enter") {
        if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return
        event.preventDefault()
        if (phase === "Title" || phase === "Deprecated" || phase === "Escaped") engine.phase.sendUnsafe("Start")
        else if (phase === "Briefing") engine.phase.sendUnsafe("Go")
        else if (phase === "Paused") engine.phase.sendUnsafe("Resume")
        else if (phase === "Playing" && event.code === "Enter") engine.phase.sendUnsafe("Pause")
        else if (phase === "LevelClear") engine.phase.sendUnsafe("Next")
        else if (phase === "Overflow") engine.keyDown("d"), engine.keyUp("d")
      } else if (event.code === "Escape") {
        if (phase === "Playing") engine.phase.sendUnsafe("Pause")
        else if (phase === "Paused") engine.phase.sendUnsafe("Resume")
      }
    })

    yield* listen("keyup", (event) => {
      const key = KEY_BY_CODE[event.code]
      if (key) engine.keyUp(key.id)
    })

    // Fingers and mice press the windows directly.
    const fingers = new Map<number, string>()
    yield* listen("pointerdown", (event) => {
      theater.sound.unlock()
      const s = engine.state
      if (s.phase !== "Playing" && s.phase !== "Overflow") return
      if (event.target instanceof Element && event.target.closest("button, a, .labs")) return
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
      const taken = [...fingers.values()]
      if (taken.includes(key)) return
      fingers.set(event.pointerId, key)
      engine.keyDown(key)
    }, { passive: false })
    const lift = (event: PointerEvent) => {
      const key = fingers.get(event.pointerId)
      if (key === undefined) return
      fingers.delete(event.pointerId)
      engine.keyUp(key)
    }
    yield* listen("pointerup", lift)
    yield* listen("pointercancel", lift)
    // iOS only lets sound start from the end of a touch, not the start.
    yield* listen("touchend", () => theater.sound.unlock())
    yield* listen("click", () => theater.sound.unlock())

    // A mouse click should not leave a button holding the keyboard: the next
    // Enter belongs to the game. Keyboard users (detail 0) keep their focus.
    yield* listen("click", (event) => {
      if (event.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
    })

    // Leaving the tab mid-level pauses the game instead of failing it.
    yield* listen("visibilitychange", () => {
      if (document.hidden && engine.state.phase === "Playing") engine.phase.sendUnsafe("Pause")
    })
    yield* listen("blur" as keyof DocumentEventMap, () => {
      for (const key of Object.keys(engine.state.held)) engine.keyUp(key)
    })
  })
)
