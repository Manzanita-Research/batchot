/**
 * The few things the game tells its own server, so the owner can see that
 * people play and when it breaks. Nothing else, and nothing about the player:
 *
 *   a run started
 *   a run ended: which ending, which day, the score
 *   the share button was used
 *   an uncaught error or unhandled rejection: message, file path, line, stack
 *
 * Each is a small JSON beacon to `POST /e` on this same site (see
 * worker/events.ts for the exact shapes the server accepts). No cookies, no
 * storage, no ids, no timestamps, no user agent, no third parties. Nothing is
 * sent when the browser asks not to be tracked (Global Privacy Control or Do
 * Not Track), or when the game isn't on a real https site (localhost, a file,
 * a dev server on the LAN).
 */
import { Effect, Layer } from "effect"
import { type Beacon, LIMITS } from "../../worker/events.ts"
import { Engine } from "./Engine.ts"

const allowed = (() => {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  if (nav.globalPrivacyControl === true) return false
  if (nav.doNotTrack === "1" || (window as { doNotTrack?: string }).doNotTrack === "1") return false
  const { protocol, hostname } = location
  if (protocol !== "https:") return false
  return !(hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "[::1]")
})()

/** A page that sends more than this is in a loop. Stop listening to it. */
let budget = 50

const send = (beacon: Beacon) => {
  if (!allowed || budget <= 0) return
  budget -= 1
  const body = JSON.stringify(beacon)
  try {
    // A string goes as text/plain, which needs no CORS preflight and survives the page closing.
    if (navigator.sendBeacon?.("/e", body)) return
    void fetch("/e", { method: "POST", body, keepalive: true, credentials: "omit", headers: { "content-type": "text/plain" } })
      .catch(() => {})
  } catch {
    // Telemetry never gets to break the game.
  }
}

// ---------------------------------------------------------------------------
// Errors. Listening starts as soon as this module loads, before the game boots,
// so a game that fails to start is heard too.

const origin = typeof location === "undefined" ? "" : location.origin
const clip = (text: string, most: number) => (text.length > most ? text.slice(0, most - 1) + "…" : text)
/** Our own frames, with the site's address taken off. Null if the error isn't ours. */
const ownStack = (stack: unknown): string | null => {
  if (typeof stack !== "string") return ""
  if (/-extension:\/\//.test(stack)) return null
  return clip(stack.split(origin).join(""), LIMITS.stack)
}

const reported = new Set<string>()
let errors = 5

const report = (message: string, file: string, line: number, stack: unknown) => {
  const trace = ownStack(stack)
  if (trace === null) return
  let source = ""
  if (file) {
    let url: URL
    try {
      url = new URL(file, location.href)
    } catch {
      return
    }
    if (url.origin !== origin) return
    source = clip(url.pathname, LIMITS.source)
  }
  const beacon: Beacon = {
    t: "error",
    message: clip(message || "(no message)", LIMITS.message),
    source,
    line: Number.isInteger(line) && line >= 0 && line <= 10_000_000 ? line : 0,
    stack: trace
  }
  const key = `${beacon.message}|${beacon.source}|${beacon.line}`
  if (reported.has(key) || errors <= 0) return
  reported.add(key)
  errors -= 1
  send(beacon)
}

if (allowed) {
  window.addEventListener("error", (event) => {
    // "Script error." with no file is a cross-origin script the browser won't describe. Not ours.
    if (!event.filename && !event.error) return
    const error = event.error as { stack?: unknown } | null
    report(String(event.message ?? ""), event.filename ?? "", event.lineno ?? 0, error?.stack)
  })
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as { message?: unknown; stack?: unknown } | null | undefined
    const message = reason && typeof reason === "object" && "message" in reason ? String(reason.message) : String(reason)
    report(`Unhandled rejection: ${message}`, "", 0, reason && typeof reason === "object" ? reason.stack : "")
  })
}

// ---------------------------------------------------------------------------
// Runs and shares, heard from the Engine and the page.

const ENDINGS = { Deprecated: "deprecated", Crowned: "crowned", Escaped: "escaped" } as const

/** Any of the end screen's share buttons: the share sheet, "Copy link", or the link to a post that carries the run's /s/ link. */
const isShare = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return false
  if (target.closest(".share-button")) return true
  const link = target.closest("a[href]")
  if (!(link instanceof HTMLAnchorElement)) return false
  try {
    const shared = new URL(link.href).searchParams.get("url")
    return shared !== null && new URL(shared).pathname.startsWith("/s/")
  } catch {
    return false
  }
}

export const layer = Layer.effectDiscard(
  Effect.gen(function*() {
    const engine = yield* Engine
    if (!allowed) return

    yield* Effect.acquireRelease(
      Effect.sync(() => [
        engine.listen("RunStarted", () => send({ t: "start" })),
        ...(Object.keys(ENDINGS) as Array<keyof typeof ENDINGS>).map((tag) =>
          engine.listen(tag, () =>
            send({
              t: "end",
              ending: ENDINGS[tag],
              day: Math.min(999, Math.max(1, Math.round(engine.state.level))),
              score: Math.min(999_999_999_999, Math.max(0, Math.round(engine.state.score)))
            })
          )
        )
      ]),
      (stops) => Effect.sync(() => stops.forEach((stop) => stop()))
    )

    const onClick = (event: MouseEvent) => {
      if (isShare(event.target)) send({ t: "share" })
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        document.addEventListener("click", onClick, true)
        document.addEventListener("auxclick", onClick, true)
      }),
      () =>
        Effect.sync(() => {
          document.removeEventListener("click", onClick, true)
          document.removeEventListener("auxclick", onClick, true)
        })
    )
  })
)
