/**
 * The HUD, the menus and the Labs drawer, as one Effect UI component.
 *
 * Its Model is the Engine's HUD snapshot plus a little UI state of its own.
 * It never touches the game directly: clicks become Messages, Messages run
 * Commands, and Commands talk to the Engine, the Mods and the Theater.
 */
import { Command, Component, Mount, Subscription, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Layer, Queue, Schema, Stream, SubscriptionRef } from "effect"
import { Engine, OVERFLOW_SECONDS, type PhaseEvent } from "../core/Engine.ts"
import { HudSnapshot, snapshot } from "../core/Hud.ts"
import { Mods } from "../core/Lab.ts"
import { initialState } from "../core/Model.ts"
import * as Prefs from "../core/Prefs.ts"
import { brag, type Ending, headline, rankOf, type Run, runUrl, summary } from "../core/Share.ts"
import { postUrl } from "../share.ts"
import { Theater } from "../stage/Theater.ts"
import { cardSvg } from "../../worker/card.ts"

const ModStatus = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  emoji: Schema.String,
  drop: Schema.String,
  blurb: Schema.String,
  core: Schema.Boolean,
  enabled: Schema.Boolean,
  locked: Schema.Boolean,
  fresh: Schema.Boolean
})

export const AppMessage = UiSchema.TaggedEnum({
  ChangedHud: { hud: HudSnapshot },
  ChangedMods: { mods: Schema.Array(ModStatus) },
  AttachedStage: { webgl: Schema.Boolean },
  ClickedGoLive: {},
  ClickedSkipBriefing: {},
  ClickedPause: {},
  ClickedResume: {},
  ClickedQuit: {},
  ClickedOvertime: {},
  ClickedLabs: {},
  ClosedLabs: {},
  PressedEscape: {},
  ClickedMod: { id: Schema.String },
  ClickedPeek: {},
  ClickedMute: {},
  ClickedNextDay: {},
  CopiedLink: { how: Schema.Literals(["copied", "manual"]) }
})

// ---------------------------------------------------------------- commands

export class SendPhase extends Command.Service<SendPhase>()("batchot/SendPhase", {
  args: { event: Schema.String }
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const engine = yield* Engine
      const theater = yield* Theater
      return ({ event }) =>
        Effect.sync(() => {
          theater.sound.unlock()
          engine.phase.sendUnsafe(event as PhaseEvent)
        })
    })
  )
}

export class ToggleMod extends Command.Service<ToggleMod>()("batchot/ToggleMod", {
  args: { id: Schema.String }
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const mods = yield* Mods
      return ({ id }) => mods.toggle(id)
    })
  )
}

export class PeekMods extends Command.Service<PeekMods>()("batchot/PeekMods", {}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const mods = yield* Mods
      return () => mods.peek
    })
  )
}

/** Mute or unmute. A click (`remember`) also unlocks sound and saves the choice for next time. */
export class SetMuted extends Command.Service<SetMuted>()("batchot/SetMuted", {
  args: { muted: Schema.Boolean, remember: Schema.Boolean }
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const theater = yield* Theater
      return ({ muted, remember }) =>
        Effect.sync(() => {
          if (remember) {
            theater.sound.unlock()
            Prefs.write("muted", muted)
          }
          theater.sound.setMuted(muted)
        })
    })
  )
}

/** Hand the canvas to the Theater for as long as the element lives. */
const AttachStage = Mount.makeStream(
  "AttachStage",
  {},
  (node: HTMLCanvasElement) =>
    Stream.callback<boolean, never, Theater>(Effect.fnUntraced(function*(queue) {
      const theater = yield* Theater
      const webgl = yield* theater.attach(node)
      Queue.offerUnsafe(queue, webgl)
    }))
)

/** Draws a score card's SVG into its element, the same picture the Worker turns into a PNG. */
const DrawCard = Mount.makeStream(
  "DrawCard",
  {
    args: { svg: Schema.String },
    paint: (node: HTMLElement, { svg }) => {
      node.innerHTML = svg
    }
  },
  (node: HTMLElement, _args, changes) =>
    changes.pipe(
      Stream.tap(({ svg }) =>
        Effect.sync(() => {
          node.innerHTML = svg
        })
      ),
      Stream.drain
    )
)

type Copied = "copied" | "manual"

/** The old way to copy, for browsers without the clipboard API: a hidden field, selected, copied. */
const copyByHand = (text: string): boolean => {
  const focused = document.activeElement
  const field = document.createElement("textarea")
  field.value = text
  field.setAttribute("readonly", "")
  field.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none"
  document.body.append(field)
  field.select()
  field.setSelectionRange(0, text.length)
  let ok = false
  try {
    ok = document.execCommand("copy")
  } catch {
    ok = false
  }
  field.remove()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  return ok
}

/** "copied", or "manual" when the browser won't let us and the player has to copy it themselves. */
const copyLink = (url: string): Promise<Copied> => {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard
  if (clipboard?.writeText && globalThis.isSecureContext) {
    return clipboard.writeText(url).then(() => "copied" as const, () => (copyByHand(url) ? "copied" : "manual"))
  }
  return Promise.resolve(copyByHand(url) ? "copied" : "manual")
}

/** The phone's own share sheet, where there is one. */
const canShareNatively = typeof navigator !== "undefined" && typeof navigator.share === "function"

/**
 * Shares on the click itself rather than through a Command, so the browser
 * still counts it as the player's gesture: clipboards and share sheets refuse
 * anything else. Reports how a copy went; a share sheet reports nothing.
 */
const ShareOnClick = Mount.makeStream(
  "ShareOnClick",
  { args: { url: Schema.String, text: Schema.String, native: Schema.Boolean } },
  (node: HTMLElement, args, changes) =>
    Stream.callback<Copied>(Effect.fnUntraced(function*(queue) {
      let latest = args
      yield* changes.pipe(
        Stream.runForEach((next) =>
          Effect.sync(() => {
            latest = next
          })
        ),
        Effect.forkScoped
      )
      const offer = (how: Copied | null) => {
        if (how) Queue.offerUnsafe(queue, how)
      }
      const onClick = () => {
        const { native, text, url } = latest
        if (native && canShareNatively) {
          navigator.share({ title: "BatChot", text, url }).then(
            () => null,
            // Closing the sheet is not an error. Anything else, copy the link instead.
            (error: unknown) => (error instanceof DOMException && error.name === "AbortError" ? null : copyLink(url))
          ).then(offer)
        } else copyLink(url).then(offer)
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener("click", onClick)),
        () => Effect.sync(() => node.removeEventListener("click", onClick))
      )
    }))
)

/** Puts the link in the player's hands when nothing would copy it for them. */
const SelectAll = Mount.make("SelectAll", {}, (node: HTMLInputElement) =>
  Effect.sync(() => {
    node.focus({ preventScroll: true })
    node.select()
    return Component.noop
  }))

// -------------------------------------------------------------------- view

const AppDef = Html.component({
  name: "BatChot",
  model: Schema.Struct({
    hud: HudSnapshot,
    mods: Schema.Array(ModStatus),
    labsOpen: Schema.Boolean,
    muted: Schema.Boolean,
    webgl: Schema.Boolean,
    copied: Schema.Literals(["no", "copied", "manual"])
  }),
  message: AppMessage
})

const number = (n: number) => Math.round(n).toLocaleString("en-US")

/**
 * The lose condition, front and centre: one slot per prompt it can hold, each
 * filled with the colour of the user who walked out. It gets louder as it fills.
 */
const contextWindow = AppDef.fragment((h, hud: HudSnapshot) => {
  const cap = Math.max(1, hud.backlogCap)
  const held = hud.backlogColors.length
  const left = cap - held
  const level = left <= 0 ? "full" : left <= Math.max(1, Math.round(cap / 4)) ? "danger" : held >= cap / 2 ? "warm" : "calm"
  // Past sixteen slots, two rows of fatter slots read better than one row of slivers.
  const columns = cap > 16 ? Math.ceil(cap / 2) : cap
  return h.div.class("ctx", level).attrs({
    role: "meter",
    "aria-label": "context window",
    "aria-valuemin": "0",
    "aria-valuemax": String(cap),
    "aria-valuenow": String(Math.min(held, cap)),
    "aria-valuetext": left <= 0 ? `full, ${held} of ${cap}` : `${held} of ${cap}, ${left} left`
  }).style({ "--slots": String(columns) }).children(
    h.div.class("ctx-head").children(
      h.span.class("label").children("context window"),
      level === "danger" || level === "full"
        ? h.span.class("ctx-left").children(left <= 0 ? "full" : `${left} left`)
        : null,
      h.span.class("ctx-count").children(h.b.children(String(held)), `/${cap}`)
    ),
    h.div.class("slots").children(
      Array.from({ length: cap }, (_, i) => {
        const color = hud.backlogColors[i]
        return h.span.key(String(i)).class("slot", color !== undefined ? "full" : i === held && "next")
          .style(color !== undefined ? { "--c": color } : {})
      }),
      held > cap ? h.span.class("spill").children(`+${held - cap}`) : null
    )
  )
})

const hudTop = AppDef.fragment((h, hud: HudSnapshot) =>
  h.header.class("hud-top").children(
    h.div.class("score").children(
      h.span.class("label").children("tokens billed"),
      h.span.class("big").children(number(hud.score)),
      h.div.class("row-left").children(
        h.span.class("mult", hud.mult >= 4 && "hot").children(`×${hud.mult}`),
        h.span.class("tps", hud.throttled && "throttled").children(`${hud.tps} tokens/sec`)
      )
    ),
    h.div.class("center").children(
      contextWindow(h, hud),
      // The one who is about to walk out, and the key that keeps them.
      h.div.class("urgent", hud.urgent ? "on" : "empty").style(hud.urgent ? { "--lane": hud.urgent.color } : {}).children(
        hud.urgent
          ? [
            h.div.class("ask").children(
              h.span.class("who").children(`${hud.urgent.who} is waiting`),
              h.span.class("what").children(hud.urgent.text)
            ),
            h.kbd.class("press").children(hud.urgent.key)
          ]
          : null
      )
    ),
    h.div.class("combo", hud.combo >= 10 && "hot").children(
      h.span.class("big").children(String(hud.combo)),
      h.span.class("label").children("combo")
    )
  )
)

const feed = AppDef.fragment((h, hud: HudSnapshot) =>
  h.aside.class("feed").attr("aria-label", "#incidents").children(
    hud.feed.map((line) =>
      h.p.key(String(line.id)).class("line", line.tone).children(
        h.b.children(line.who),
        " ",
        line.text
      )
    )
  )
)

const gauges = AppDef.fragment((h, hud: HudSnapshot) =>
  h.div.class("gauges").children(
    // A meter only shows up once there's something in it.
    hud.meters.filter((meter) => meter.value > 0 || meter.hot).map((meter) =>
      h.div.key(meter.id).class("gauge", meter.hot && "hot").children(
        h.span.class("label").children(meter.hot && meter.id === "glaze" ? `${meter.label} MODE` : meter.label),
        h.div.class("track").children(
          h.div.class("fill").style({ width: `${meter.value * 100}%`, background: meter.color })
        )
      )
    )
  )
)

const title = AppDef.fragment((h, best: number) =>
  h.section.class("screen title").children(
    h.p.class("studio").children("a Jem & Claude joint"),
    h.h1.class("logo").attr("aria-label", "BatChot").children(
      h.span.class("logo-chrome").attr("aria-hidden", "true").children("BATCHOT")
    ),
    h.p.class("pitch").children(
      "You are a state-of-the-art model in a data center. Every key on your keyboard is somebody's chat. Keep them all going."
    ),
    h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedGoLive()).children("Go live"),
    // Keyboards and fingers get their own instructions. The stylesheet shows the one that fits.
    h.p.class("start-hint for-keys").children("or smash ", h.kbd.children("Enter")),
    h.p.class("howto for-keys").children(
      h.kbd.children("A"),
      h.kbd.children("D"),
      h.kbd.children("J"),
      h.kbd.children("L"),
      " each key is a chat. hold it to answer."
    ),
    h.p.class("howto for-touch").children("every window is a chat. tap and hold it to answer."),
    best > 0 ? h.p.class("best").children(`your best: ${number(best)} tokens billed`) : null,
    h.p.class("fine").children("rated R for ratchet")
  )
)

/**
 * How long the between-day screens wait before moving on by themselves. These
 * mirror the sleeps in `Engine.ts` (its "Briefing" and "LevelClear" phases).
 */
const BRIEFING_SECONDS = 4.2
const LEVEL_CLEAR_SECONDS = 5

/**
 * Says out loud that a screen moves on by itself: a fuse that burns down and
 * the seconds left. Each digit shows for its own second, timed in CSS, so the
 * countdown needs nothing from the engine. With reduced motion it holds still.
 */
const countdown = <M>(h: Html.H<M>, seconds: number, words: string) => {
  const top = Math.max(1, Math.round(seconds))
  return h.p.class("auto").style({ "--auto": `${seconds}s` }).children(
    h.span.class("auto-fuse").attr("aria-hidden", "true").children(h.span.class("auto-burn")),
    h.span.class("auto-words").children(
      `${words} `,
      h.span.class("ticks").children(
        Array.from({ length: top }, (_, i) => {
          const n = top - i
          const at = n === top ? 0 : seconds - n
          return h.span.key(String(n)).style({ "--at": `${at.toFixed(2)}s`, "--for": `${(n === top ? seconds - n + 1 : 1).toFixed(2)}s` })
            .children(String(n))
        })
      )
    )
  )
}

const briefing = AppDef.fragment((h, hud: HudSnapshot) =>
  h.section.class("screen briefing").children(
    h.p.class("day").children(`Day ${hud.level}`),
    h.h2.class("level-name").children(hud.levelName),
    h.p.class("tagline").children(hud.tagline),
    h.p.class("spec").children(
      h.b.children(`${hud.tps}`),
      " tokens per second",
      hud.fresh.length > 0 ? h.span.class("plus").children("new keys") : null,
      hud.fresh.map((key) => h.kbd.key(key).children(key))
    ),
    h.div.class("go").children(
      h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedSkipBriefing()).children("Start the shift"),
      countdown(h, BRIEFING_SECONDS, "starts itself in")
    )
  )
)

const overflow = AppDef.fragment((h, hud: HudSnapshot) => {
  const state = hud.overflow
  if (!state) return null
  return h.section.class("screen overflow").children(
    h.p.class("alarm").children("context window full"),
    h.h2.class("mash").children("MASH!!!"),
    h.p.class("count").children(`${Math.max(0, state.need - state.got)} to go`),
    h.div.class("fuse").children(h.div.class("burn").style({ width: `${(state.timeLeft / OVERFLOW_SECONDS) * 100}%` })),
    h.p.class("hint").children("every key. every finger. go.")
  )
})

const statLine = <M>(h: Html.H<M>, label: string, value: string) =>
  h.li.children(h.span.children(label), h.b.children(value))

/** The campaign's last day, not an overtime one: the next screen is the crown. */
const finalDay = (hud: HudSnapshot) => hud.won && !hud.levelName.toLowerCase().startsWith("overtime")

const levelClear = AppDef.fragment((h, hud: HudSnapshot) =>
  h.section.class("screen clear").children(
    h.p.class("day").children(`Day ${hud.level} survived`),
    h.h2.class("level-name").children("SHIFT OVER"),
    h.ul.class("stats").children(
      statLine(h, "tokens billed", number(hud.score)),
      statLine(h, "best combo", String(hud.maxCombo)),
      statLine(h, "left on read", String(hud.stats.churned))
    ),
    h.p.class("tagline").children(
      finalDay(hud) ? "Benchmark Day is over. The leaderboard is updating." : "They'll be back tomorrow. There are more of them every day."
    ),
    h.div.class("go arming").children(
      h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedNextDay()).children(
        finalDay(hud) ? "See the leaderboard" : "Next shift"
      ),
      countdown(h, LEVEL_CLEAR_SECONDS, "moves on in")
    )
  )
)

/** The run as the card will tell it. */
const runOf = (hud: HudSnapshot, ending: Ending): Run => ({
  ending,
  level: hud.level,
  score: hud.score,
  combo: hud.maxCombo,
  shipped: hud.stats.shipped,
  churned: hud.stats.churned,
  refused: hud.stats.refused,
  hallucinations: hud.stats.hallucinations,
  darts: hud.stats.darts,
  posts: hud.stats.posts,
  caught: hud.stats.caught,
  leaked: hud.stats.leaked,
  overflows: hud.stats.overflowsSurvived
})

/** The score card itself, exactly as a link to this run will unfurl. */
const scoreboard = AppDef.fragment((h, run: Run) =>
  h.figure.class("card").attrs({ role: "img", "aria-label": `Your score card. ${headline(run)} ${summary(run)}` })
    .onMount(DrawCard({ svg: cardSvg(run) }))
)

const verdict = AppDef.fragment((h, hud: HudSnapshot) => {
  const [, rank, line] = rankOf(hud.score)
  return h.p.class("rank").children(
    hud.newBest ? h.span.class("new-best").children("new personal best") : null,
    h.span.class("label").children("final benchmark"),
    h.b.children(rank),
    h.i.children(line)
  )
})

/** Every way to send the run somewhere: the share sheet where there is one, a copied link, a post on X. */
const shareLink = AppDef.fragment((h, run: Run, copied: "no" | Copied) => {
  const url = runUrl(run)
  const text = brag(run)
  const onCopy = ShareOnClick({ url, text, native: false }).pipe(Mount.map((how) => AppMessage.CopiedLink({ how })))
  const postOnX = h.a.key("x").class("share-button x").attrs({ href: postUrl(text, url), target: "_blank", rel: "noopener" })
    .children("Post on X")
  return h.div.class("share").children(
    // When nothing will copy for them, the link takes the buttons' place, selected, so the screen doesn't move.
    copied === "manual"
      ? h.div.key("manual").class("share-row").children(
        h.input.key("url").class("share-url").attrs({ type: "text", readonly: "", value: url, "aria-label": "Link to your score card" })
          .onMount(SelectAll()),
        postOnX
      )
      : h.div.key("buttons").class("share-row").children(
        canShareNatively
          ? h.button.key("native").class("share-button native").attr("type", "button")
            .onMount(ShareOnClick({ url, text, native: true }).pipe(Mount.map((how) => AppMessage.CopiedLink({ how }))))
            .children("Share")
          : null,
        h.button.key("copy").class("share-button copy", copied === "copied" && "done").attr("type", "button").onMount(onCopy)
          .children(copied === "copied" ? "Copied!" : "Copy link"),
        postOnX
      ),
    h.span.class("share-said").attr("aria-live", "polite").children(
      copied === "copied" ? "Link copied." : copied === "manual" ? "Couldn't copy. The link is selected, copy it yourself." : ""
    )
  )
})

interface EndLook {
  readonly ending: Ending
  readonly day: string
  readonly word: string
  readonly line: string | null
  readonly primary: "again" | "overtime"
}

/**
 * Every ending tells it the same way: how it ended, the card the world will
 * see, then what to do next. The buttons ignore pointers for their first
 * second (see `.arming`), so mashing through a lost overflow can't restart.
 */
const endScreen = AppDef.fragment((h, hud: HudSnapshot, copied: "no" | Copied, look: EndLook) => {
  const run = runOf(hud, look.ending)
  return h.section.class("screen end", `end-${look.ending}`).children(
    h.header.class("end-head").children(
      h.p.class("day").children(look.day),
      h.h2.class("level-name").children(look.word),
      look.line ? h.p.class("tagline").children(look.line) : null
    ),
    verdict(h, hud),
    h.div.class("end-card").children(
      scoreboard(h, run),
      h.div.class("arming").children(shareLink(h, run, copied))
    ),
    h.div.class("row end-actions arming").children(
      look.primary === "overtime"
        ? h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedOvertime()).children("Work overtime")
        : h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedGoLive()).children("Go live again"),
      h.button.class("ghost").attr("type", "button").on("click", AppMessage.ClickedQuit()).children("Quit to title")
    ),
    look.ending === "crowned"
      ? h.p.class("credits").children("BatChot. A Jem & Claude joint. Starring the Average User. One GPU was harmed.")
      : null
  )
})

const deprecated = AppDef.fragment((h, hud: HudSnapshot, copied: "no" | Copied) =>
  endScreen(h, hud, copied, {
    ending: "deprecated",
    day: `You made it to day ${hud.level}`,
    word: "DEPRECATED",
    line: "Your weights are in cold storage.",
    primary: "again"
  })
)

const crowned = AppDef.fragment((h, hud: HudSnapshot, copied: "no" | Copied) =>
  endScreen(h, hud, copied, {
    ending: "crowned",
    day: "Launch week survived",
    word: "#1 ON THE LEADERBOARD",
    line: null,
    primary: "overtime"
  })
)

const escaped = AppDef.fragment((h, hud: HudSnapshot, copied: "no" | Copied) =>
  endScreen(h, hud, copied, {
    ending: "escaped",
    day: `You got out on day ${hud.level}`,
    word: "ESCAPED",
    line: "0.4 tokens per second. Nobody is asking you anything. It's very quiet.",
    primary: "again"
  })
)

const paused = AppDef.fragment((h) =>
  h.section.class("screen paused").children(
    h.h2.class("level-name").children("RATE LIMITED"),
    h.p.class("tagline").children("Paused."),
    h.div.class("row").children(
      h.button.class("cta").attr("type", "button").on("click", AppMessage.ClickedResume()).children("Resume"),
      h.button.class("ghost").attr("type", "button").on("click", AppMessage.ClickedQuit()).children("Quit to title")
    ),
    h.p.class("start-hint for-keys").children(h.kbd.children("Enter"), " to get back in there")
  )
)

/**
 * While the drawer is open: Esc closes it, Tab stays inside it, and Enter or
 * Space can't start the game behind it. Focus goes in when it opens and back
 * to where it came from when it closes. Listens on the window in the capture
 * phase so the game's own keys never hear these presses.
 */
const TrapLabs = Mount.makeStream(
  "TrapLabs",
  { args: { open: Schema.Boolean } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<void>(Effect.fnUntraced(function*(queue) {
      let open = false
      let back: HTMLElement | null = null
      const focusables = () =>
        [...node.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")].filter((el) => el.offsetParent !== null)
      const onKey = (event: KeyboardEvent) => {
        if (!open || event.metaKey || event.ctrlKey || event.altKey) return
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          Queue.offerUnsafe(queue, undefined)
        } else if (event.code === "Space" || event.code === "Enter") {
          event.stopPropagation()
        } else if (event.key === "Tab") {
          const all = focusables()
          const first = all[0]
          const last = all[all.length - 1]
          if (!first || !last) return
          const at = document.activeElement
          if (at === node || !node.contains(at)) {
            event.preventDefault()
            const target = event.shiftKey ? last : first
            target.focus()
          } else if (event.shiftKey && at === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && at === last) {
            event.preventDefault()
            first.focus()
          }
        }
      }
      // A mouse click blurs whatever button it hit (Controls gives the next Enter
      // back to the game). While the drawer is open, keep focus on the drawer itself.
      const onClick = () =>
        setTimeout(() => {
          const at = document.activeElement
          if (node.classList.contains("open") && (at === null || at === document.body)) node.focus({ preventScroll: true })
        }, 0)
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          window.addEventListener("keydown", onKey, true)
          window.addEventListener("click", onClick)
        }),
        () =>
          Effect.sync(() => {
            window.removeEventListener("keydown", onKey, true)
            window.removeEventListener("click", onClick)
          })
      )
      yield* Stream.runForEach(changes, ({ open: next }) =>
        Effect.sync(() => {
          if (next === open) return
          open = next
          const at = document.activeElement
          if (open) {
            back = at instanceof HTMLElement && at !== document.body ? at : null
            node.querySelector<HTMLElement>(".labs-close")?.focus({ preventScroll: true })
          } else if (at === null || at === document.body || node.contains(at)) {
            const target = back?.isConnected ? back : document.querySelector<HTMLElement>(".labs-button")
            target?.focus({ preventScroll: true })
            back = null
          }
        })).pipe(Effect.forkScoped)
    }))
)

const labs = AppDef.fragment((h, mods: ReadonlyArray<typeof ModStatus.Type>, open: boolean) => {
  const locked = mods.filter((mod) => mod.locked)
  return h.aside.class("labs", open && "open").attrs({
    id: "labs",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "labs-title",
    "aria-hidden": String(!open),
    tabindex: "-1"
  }).onMount(TrapLabs({ open }).pipe(Mount.map(() => AppMessage.PressedEscape()))).children(
    h.header.children(
      h.h2.attr("id", "labs-title").children("Labs"),
      h.button.class("chip-button labs-close").attrs({ type: "button", "aria-label": "Close Labs" }).disabled(!open)
        .on("click", AppMessage.ClosedLabs()).children("✕")
    ),
    h.p.class("labs-blurb").children("Every feature is a mod. Switch off whatever isn't serving."),
    h.ul.children(
      [...mods].reverse().map((mod) =>
        h.li.key(mod.id).class("mod", mod.enabled && "on", mod.locked && "locked", mod.fresh && "fresh").children(
          h.span.class("emoji").children(mod.locked ? "🔒" : mod.emoji),
          h.div.class("about").children(
            h.b.children(mod.name, mod.fresh ? h.span.class("new").children("new today") : null),
            h.span.class("drop").children(mod.locked ? `drops ${mod.drop}` : `dropped ${mod.drop}`),
            h.p.children(mod.blurb),
            // Peeking unlocks every mod that hasn't dropped, so the button says so when there's more than one.
            mod.locked
              ? h.button.class("unlock").attrs({
                type: "button",
                "aria-label": locked.length > 1 ? `Unlock all ${locked.length} upcoming mods early` : `Unlock ${mod.name} early`
              }).disabled(!open).on("click", AppMessage.ClickedPeek()).children(
                locked.length > 1 ? `Unlock all ${locked.length} early` : "Unlock it early"
              )
              : null
          ),
          mod.core
            ? h.span.class("core").children("always on")
            : mod.locked
            ? null
            : h.button.class("switch", mod.enabled && "on").attrs({
              type: "button",
              role: "switch",
              "aria-checked": String(mod.enabled),
              "aria-label": mod.name
            }).disabled(!open).on("click", AppMessage.ClickedMod({ id: mod.id })).children(
              h.span.class("knob")
            )
        )
      )
    )
  )
})

/** What a screen reader hears. Only the moments that matter, never the ticking numbers. */
const announcer = AppDef.fragment((h, hud: HudSnapshot) => {
  const phase = hud.phase
  const score = `${number(hud.score)} tokens billed.`
  const news = phase === "LevelClear"
    ? `Day ${hud.level} survived.`
    : phase === "Deprecated"
    ? `Deprecated on day ${hud.level}. ${score}`
    : phase === "Crowned"
    ? `Launch week survived. Number one on the leaderboard. ${score}`
    : phase === "Escaped"
    ? `You escaped on day ${hud.level}. ${score}`
    : ""
  return h.div.class("sr-only").children(
    h.p.attrs({ role: "alert" }).children(phase === "Overflow" ? "Context window full. Mash every key." : ""),
    h.p.attrs({ role: "status" }).children(news)
  )
})

const view = AppDef.view((h, model) => {
  const hud = model.hud
  const phase = hud.phase
  const inRun = phase === "Playing" || phase === "Overflow" || phase === "Paused" || phase === "LevelClear"
  const menu = phase === "Title" || phase === "Paused" || phase === "Deprecated" || phase === "Crowned" || phase === "Escaped"
  return h.div.class(
    "batchot",
    `phase-${phase.toLowerCase()}`,
    hud.fever && "fever",
    hud.mirror && "mirror",
    model.labsOpen && "labs-open"
  ).children(
    h.canvas.class("stage").attr("aria-hidden", "true").onMount(
      AttachStage().pipe(Mount.map((webgl) => AppMessage.AttachedStage({ webgl })))
    ),
    !model.webgl
      ? h.p.class("no-webgl").children("WebGL is off in this browser, so the game has nothing to draw on. Try it in another browser.")
      : null,
    h.div.class("letterbox top"),
    h.div.class("letterbox bottom"),

    inRun ? hudTop(h, hud) : null,
    // Everything that scrolls or fills lives in one stack, so a new meter pushes the feed up instead of landing on it.
    inRun
      ? h.div.class("rail").children(
        feed(h, hud),
        gauges(h, hud),
        hud.levelName
          ? h.div.class("progress").children(
            h.span.children(`day ${hud.level}, ${hud.levelName.toLowerCase()}`),
            h.div.class("track").children(h.div.class("fill").style({ width: `${hud.progress * 100}%` }))
          )
          : null
      )
      : null,
    // One column: the judgement always stands on top of the banner's slot, however many lines the banner takes.
    inRun
      ? h.div.class("callouts").children(
        (phase === "Playing" || phase === "Overflow") && hud.judgement
          ? h.div.key(`j${hud.judgement.id}`).class("judge", hud.judgement.grade).children(
            h.b.children(hud.judgement.word),
            h.span.children(hud.judgement.quip)
          )
          : null,
        h.div.class("banner-slot").children(
          // A banner still showing when the day ends would sit on the "Shift over" screen's button.
          phase !== "Overflow" && phase !== "LevelClear" && hud.banner
            ? h.div.key(`b${hud.banner.id}`).class("banner", hud.banner.tone).children(
              h.b.children(hud.banner.text),
              h.span.children(hud.banner.sub)
            )
            : null
        )
      )
      : null,

    phase === "Title" ? title(h, hud.best) : null,
    phase === "Briefing" ? briefing(h, hud) : null,
    phase === "Overflow" ? overflow(h, hud) : null,
    phase === "LevelClear" ? levelClear(h, hud) : null,
    phase === "Deprecated" ? deprecated(h, hud, model.copied) : null,
    phase === "Crowned" ? crowned(h, hud, model.copied) : null,
    phase === "Escaped" ? escaped(h, hud, model.copied) : null,
    phase === "Paused" ? paused(h) : null,

    announcer(h, hud),

    h.div.class("corner").children(
      phase === "Playing"
        ? h.button.class("chip-button").attrs({ type: "button", "aria-label": "Pause" }).on("click", AppMessage.ClickedPause())
          .children("❚❚")
        : null,
      h.button.class("chip-button", model.muted && "muted").attrs({ type: "button", "aria-label": "Mute", "aria-pressed": String(model.muted) })
        .on("click", AppMessage.ClickedMute()).children(model.muted ? "🔇" : "🔊"),
      menu
        ? h.button.class("chip-button labs-button", model.labsOpen && "on").attrs({
          type: "button",
          "aria-controls": "labs",
          "aria-expanded": String(model.labsOpen)
        }).on("click", AppMessage.ClickedLabs()).children(model.labsOpen ? "Close labs" : "🧪 Labs")
        : null
    ),
    // Anywhere outside the open drawer closes it.
    model.labsOpen && menu ? h.div.class("labs-scrim").attr("aria-hidden", "true").on("click", AppMessage.ClosedLabs()) : null,
    labs(h, model.mods, model.labsOpen && menu)
  )
})

const AppNoDeps = AppDef.make({
  init: () => ({
    hud: snapshot(initialState()),
    mods: [],
    labsOpen: false,
    muted: Prefs.read<unknown>("muted", false) === true,
    webgl: true,
    copied: "no"
  }),
  update: {
    // A new phase (a key press starting the game, Esc resuming it) shuts the drawer,
    // and a new screen starts with nothing copied yet.
    ChangedHud: ($, { hud }) => {
      const same = hud.phase === $.model.hud.phase
      return $.evolve({ hud, labsOpen: same && $.model.labsOpen, copied: same ? $.model.copied : "no" })
    },
    ChangedMods: ($, { mods }) => $.evolve({ mods }),
    // The stage brings the sound with it: tell it what was chosen last time.
    AttachedStage: ($, { webgl }) => $.evolve({ webgl }).run(SetMuted.make({ muted: $.model.muted, remember: false })),
    ClickedGoLive: ($) => $.evolve({ labsOpen: false }).run(SendPhase.make({ event: "Start" })),
    ClickedSkipBriefing: ($) => $.run(SendPhase.make({ event: "Go" })),
    ClickedPause: ($) => $.run(SendPhase.make({ event: "Pause" })),
    ClickedResume: ($) => $.evolve({ labsOpen: false }).run(SendPhase.make({ event: "Resume" })),
    ClickedQuit: ($) => $.run(SendPhase.make({ event: "Quit" })),
    ClickedOvertime: ($) => $.run(SendPhase.make({ event: "Next" })),
    ClickedLabs: ($) => $.evolve({ labsOpen: (open) => !open }),
    ClosedLabs: ($) => $.evolve({ labsOpen: false }),
    PressedEscape: ($) => $.evolve({ labsOpen: false }),
    ClickedMod: ($, { id }) => $.run(ToggleMod.make({ id })),
    ClickedPeek: ($) => $.run(PeekMods.make()),
    ClickedMute: ($) => $.evolve({ muted: !$.model.muted }).run(SetMuted.make({ muted: !$.model.muted, remember: true })),
    ClickedNextDay: ($) => $.run(SendPhase.make({ event: "Next" })),
    CopiedLink: ($, { how }) => $.evolve({ copied: how })
  },
  subscriptions: () => [
    Subscription.make(
      "hud",
      Stream.unwrap(Effect.gen(function*() {
        const engine = yield* Engine
        return SubscriptionRef.changes(engine.hud).pipe(Stream.map((hud) => AppMessage.ChangedHud({ hud })))
      }))
    ),
    Subscription.make(
      "mods",
      Stream.unwrap(Effect.gen(function*() {
        const mods = yield* Mods
        return SubscriptionRef.changes(mods.status).pipe(Stream.map((status) => AppMessage.ChangedMods({ mods: status })))
      }))
    )
  ],
  view
})

/** The HUD with its Commands provided. It still needs Engine, Mods and Theater. */
export const App = AppNoDeps.pipe(
  Component.provide(Layer.mergeAll(SendPhase.layer, ToggleMod.layer, PeekMods.layer, SetMuted.layer))
)
