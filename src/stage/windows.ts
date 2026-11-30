/**
 * What is on each screen of the wall. One key, one chat window, drawn on a
 * 2D canvas that the stage uses as a texture.
 *
 * A window shows who is there, what they just asked, and the thing being
 * made for them: a wireframe that grows a prompt at a time, a painting, a
 * document, an agent's terminal. The key cap in the corner is the key.
 */
import type { GameState, Session } from "../core/Model.ts"
import { effort, holdSeconds, spb, TAP_SECONDS } from "../core/Model.ts"
import { roundRect, wrap } from "./draw.ts"

export const WINDOW_W = 368
export const WINDOW_H = 280
/** With more keys than this online, windows are small on screen and draw bolder. */
const COMPACT_ABOVE = 6

/** Where the key cap sits on the canvas. The stage fills it up while you hold. */
export const capRect = (s: GameState) => {
  const size = s.keys.length > COMPACT_ABOVE ? 112 : 80
  return { x: WINDOW_W - 18 - size, y: WINDOW_H - 18 - size, size }
}

const FONT = "\"Comic Neue\", \"Comic Sans MS\", \"Chalkboard SE\", sans-serif"
const DISPLAY = "\"Bowlby One\", Impact, sans-serif"
const SIGN = "\"Bungee\", \"Arial Black\", sans-serif"
const RED = "#ff2a4d"
const INK = "#16062c"
const PAPER = "#f6efe2"

const seeded = (seed: number) => {
  let state = (seed * 2654435761) >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

const fraction = (session: Session) => {
  const turn = session.turns[session.turn]
  return turn ? Math.max(0, Math.min(1, session.progress / turn.tokens)) : 0
}

/** Changes whenever the window would look different. The stage redraws on change. */
export const signature = (session: Session | null, label: string, s: GameState, ghost = false, darts = 0): string => {
  const dark = (s.phase === "Deprecated" || s.phase === "Escaped" ? "x" : "") + (s.keys.length > COMPACT_ABOVE ? "c" : "") + (ghost ? "g" : "") + (darts > 0 ? `n${darts}` : "")
  if (!session) return `idle:${label}${dark}`
  const moving = session.status === "streaming" || session.status === "running"
  return `${session.id}:${session.rev}:${session.status}:${moving ? Math.floor(fraction(session) * 16) : ""}:${label}${dark}`
}

// -------------------------------------------------------------- pictures

const count = (tags: ReadonlyArray<string>, tag: string) => tags.filter((t) => t === tag).length

/** The website, as built so far. `p` is how far through the current change we are. */
const drawWireframe = (g: CanvasRenderingContext2D, session: Session, x: number, y: number, w: number, h: number, p: number) => {
  const current = session.status === "streaming" ? session.turns[session.turn]?.art : undefined
  const done = session.art
  const all = current ? [...done, current] : done
  const dark = count(all, "dark") % 2 === 1
  const apple = all.includes("apple")
  const ink = dark ? "#e9e0f2" : "#2a1845"
  const soft = dark ? "rgba(255,255,255,0.22)" : "rgba(42,24,69,0.2)"
  const alphaOf = (tag: string, nth = 1) => current === tag && count(done, tag) < nth ? p : 1

  roundRect(g, x, y, w, h, 10)
  g.fillStyle = dark ? "#1b1230" : apple ? "#ffffff" : "#f4eefc"
  g.fill()
  g.save()
  g.clip()
  if (all.includes("pop") && !apple) {
    g.globalAlpha = 0.85 * alphaOf("pop")
    const wash = g.createLinearGradient(x, y, x + w, y + h)
    wash.addColorStop(0, "#ff3fb4")
    wash.addColorStop(0.5, "#ffd84a")
    wash.addColorStop(1, "#27e0ff")
    g.fillStyle = wash
    g.fillRect(x, y, w, h)
    g.globalAlpha = 1
  }
  // Browser chrome.
  g.fillStyle = soft
  g.fillRect(x, y, w, 14)
  for (let i = 0; i < 3; i++) {
    g.fillStyle = ["#ff5f57", "#febc2e", "#28c840"][i]!
    g.beginPath()
    g.arc(x + 10 + i * 11, y + 7, 3.2, 0, Math.PI * 2)
    g.fill()
  }
  const top = y + 20
  const has = (tag: string) => all.includes(tag)
  if (apple) {
    g.globalAlpha = alphaOf("apple")
    g.fillStyle = "#111"
    g.fillRect(x + w / 2 - 34, top + h * 0.3, 68, 4)
    g.fillRect(x + w / 2 - 18, top + h * 0.3 + 12, 36, 3)
    g.globalAlpha = 1
  } else {
    if (has("page")) {
      g.globalAlpha = alphaOf("page")
      g.fillStyle = ink
      for (let i = 0; i < 3; i++) g.fillRect(x + w - 26 - i * 26, top + 5, 18, 4)
      g.globalAlpha = 1
    }
    if (has("hero")) {
      g.globalAlpha = alphaOf("hero")
      g.fillStyle = soft
      g.fillRect(x + 10, top + 20, w - 20, 40)
      g.fillStyle = ink
      g.fillRect(x + 20, top + 30, w * 0.45, 6)
      g.fillRect(x + 20, top + 42, w * 0.3, 4)
      g.globalAlpha = 1
    }
    const centers = count(all, "center")
    if (centers > 0) {
      g.globalAlpha = alphaOf("center", centers)
      g.strokeStyle = ink
      g.lineWidth = 2
      g.setLineDash([4, 3])
      // First try: not centered. Second try: so close.
      const off = centers === 1 ? -w * 0.2 : 5
      g.strokeRect(x + w / 2 - 30 + off, top + 66, 60, 22)
      g.setLineDash([])
      g.globalAlpha = 1
    }
    const cards = count(all, "cards")
    if (cards > 0) {
      const n = 2 + cards
      g.globalAlpha = alphaOf("cards", cards)
      for (let i = 0; i < n; i++) {
        const cw = (w - 20 - (n - 1) * 5) / n
        g.fillStyle = soft
        g.fillRect(x + 10 + i * (cw + 5), top + 66, cw, 34)
        g.fillStyle = ink
        g.fillRect(x + 14 + i * (cw + 5), top + 71, cw * 0.6, 3)
      }
      g.globalAlpha = 1
    }
    if (has("map")) {
      g.globalAlpha = alphaOf("map")
      g.fillStyle = dark ? "#254a3a" : "#bfe8c8"
      g.fillRect(x + 10, top + 20, w - 20, 54)
      g.strokeStyle = "#ffffff"
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(x + 10, top + 60)
      g.bezierCurveTo(x + w * 0.4, top + 20, x + w * 0.6, top + 80, x + w - 10, top + 34)
      g.stroke()
      g.fillStyle = RED
      g.beginPath()
      g.arc(x + w * 0.55, top + 46, 6, 0, Math.PI * 2)
      g.fill()
      g.globalAlpha = 1
    }
    if (has("carousel")) {
      g.globalAlpha = alphaOf("carousel")
      g.fillStyle = soft
      for (let i = 0; i < 3; i++) g.fillRect(x + 24 + i * ((w - 48) / 3), top + 64, (w - 60) / 3, 30)
      g.fillStyle = ink
      g.font = `700 16px ${FONT}`
      g.fillText("‹", x + 8, top + 72)
      g.fillText("›", x + w - 16, top + 72)
      g.globalAlpha = 1
    }
    const ctas = count(all, "cta")
    if (ctas > 0) {
      g.globalAlpha = alphaOf("cta", ctas)
      roundRect(g, x + w / 2 - 34 - ctas * 6, top + h - 62, 68 + ctas * 12, 18 + ctas * 4, 12)
      g.fillStyle = "#ff3fb4"
      g.fill()
      g.globalAlpha = 1
    }
    if (has("chain")) {
      g.globalAlpha = alphaOf("chain")
      g.fillStyle = "#ffb21f"
      g.strokeStyle = "#8a4a00"
      g.lineWidth = 2
      for (let i = 0; i < 5; i++) {
        g.beginPath()
        g.arc(x + 22 + i * 18, top + h - 76, 8, 0, Math.PI * 2)
        g.fill()
        g.stroke()
      }
      g.globalAlpha = 1
    }
    if (has("footer")) {
      g.globalAlpha = alphaOf("footer")
      g.fillStyle = ink
      g.fillRect(x, y + h - 14, w, 14)
      g.globalAlpha = 1
    }
    // The logo. It only goes one way.
    const logos = count(all, "logo")
    if (has("page") || logos > 0) {
      const growing = current === "logo" ? logos - 1 + p : logos
      const size = 10 * Math.pow(1.9, growing)
      g.fillStyle = "#7a2bff"
      roundRect(g, x + 8, top + 2, size, size, Math.min(6, size / 4))
      g.fill()
      g.fillStyle = "#ffffff"
      g.font = `${Math.max(7, size * 0.6)}px ${DISPLAY}`
      g.textBaseline = "middle"
      g.textAlign = "center"
      g.fillText("B", x + 8 + size / 2, top + 2 + size / 2)
      g.textAlign = "left"
      g.textBaseline = "top"
    }
    if (all.includes("pop")) {
      g.fillStyle = "#ffffff"
      g.font = `700 18px ${FONT}`
      const twinkle = seeded(session.id)
      for (let i = 0; i < 7; i++) g.fillText("✦", x + twinkle() * (w - 16), y + 16 + twinkle() * (h - 34))
    }
  }
  if (has("ship")) {
    g.globalAlpha = alphaOf("ship")
    g.fillStyle = "#28c840"
    roundRect(g, x + w - 62, y + h - 30, 54, 22, 11)
    g.fill()
    g.fillStyle = "#fff"
    g.font = `13px ${SIGN}`
    g.fillText("LIVE", x + w - 52, y + h - 26)
    g.globalAlpha = 1
  }
  g.restore()
}

const drawPainting = (g: CanvasRenderingContext2D, session: Session, x: number, y: number, w: number, h: number, p: number) => {
  g.fillStyle = "#ffc531"
  g.fillRect(x, y, w, h)
  g.fillStyle = PAPER
  g.fillRect(x + 6, y + 6, w - 12, h - 12)
  g.save()
  g.beginPath()
  g.rect(x + 6, y + 6, w - 12, h - 12)
  g.clip()
  const random = seeded(session.id)
  const strokes = session.art.length * 6 + (session.status === "streaming" ? Math.floor(p * 6) : 0)
  const palette = ["#ff3fb4", "#27e0ff", "#b4ff39", "#ffb21f", "#7a2bff", RED, INK]
  g.globalAlpha = 0.85
  g.lineCap = "round"
  for (let i = 0; i < strokes; i++) {
    g.strokeStyle = g.fillStyle = palette[Math.floor(random() * palette.length)]!
    const kind = random()
    const px = x + 10 + random() * (w - 20)
    const py = y + 10 + random() * (h - 20)
    if (kind < 0.45) {
      g.lineWidth = 6 + random() * 16
      g.beginPath()
      g.moveTo(px, py)
      g.bezierCurveTo(x + random() * w, y + random() * h, x + random() * w, y + random() * h, x + random() * w, y + random() * h)
      g.stroke()
    } else if (kind < 0.75) {
      g.beginPath()
      g.ellipse(px, py, 8 + random() * 30, 8 + random() * 26, random() * 3, 0, Math.PI * 2)
      g.fill()
    } else {
      for (let k = 0; k < 6; k++) {
        g.beginPath()
        g.arc(px + (random() - 0.5) * 44, py + (random() - 0.5) * 44, 2 + random() * 10, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
  g.restore()
  g.globalAlpha = 1
}

const drawPage = (g: CanvasRenderingContext2D, session: Session, x: number, y: number, w: number, h: number, p: number) => {
  const pw = Math.min(w, h * 0.82)
  g.fillStyle = "#ffffff"
  g.fillRect(x, y, pw, h)
  g.fillStyle = "#cfc3e0"
  g.beginPath()
  g.moveTo(x + pw - 20, y)
  g.lineTo(x + pw, y + 20)
  g.lineTo(x + pw - 20, y + 20)
  g.fill()
  const random = seeded(session.id + session.turn)
  const lines = 9
  const filled = session.status === "streaming" ? Math.ceil(p * lines) : session.art.length > 0 ? lines : 0
  g.fillStyle = "#3a2a55"
  for (let i = 0; i < filled; i++) g.fillRect(x + 10, y + 14 + i * ((h - 24) / lines), (pw - 34) * (0.55 + random() * 0.45), 5)
}

const COMMANDS = ["$ grep -r TODO .", "$ npm test", "✓ 47 files changed", "… thinking", "$ git commit -m fix", "✗ 3 tests failed", "$ npm install", "… reading 600 msgs", "$ curl -s api/v2", "✓ it works??", "$ git push", "… thinking harder"]

const drawTerminal = (g: CanvasRenderingContext2D, session: Session, x: number, y: number, w: number, h: number, p: number) => {
  roundRect(g, x, y, w, h, 8)
  g.fillStyle = "#07030f"
  g.fill()
  const random = seeded(session.id)
  const offset = Math.floor(random() * COMMANDS.length)
  const upto = Math.floor(p * 14)
  g.font = `700 15px ui-monospace, Menlo, monospace`
  for (let i = Math.max(0, upto - 5); i < upto; i++) {
    const line = COMMANDS[(offset + i) % COMMANDS.length]!
    g.fillStyle = line.startsWith("✗") ? RED : line.startsWith("✓") ? "#b4ff39" : "#a06bff"
    g.fillText(line, x + 8, y + 8 + (i - Math.max(0, upto - 5)) * 20)
  }
  g.fillStyle = "rgba(255,255,255,0.15)"
  g.fillRect(x + 8, y + h - 14, w - 16, 6)
  g.fillStyle = "#a06bff"
  g.fillRect(x + 8, y + h - 14, (w - 16) * p, 6)
}

/** A chat reply, as lines of greeked text that fill in as tokens arrive. */
const drawReply = (g: CanvasRenderingContext2D, session: Session, x: number, y: number, w: number, h: number, p: number) => {
  const random = seeded(session.id * 7 + session.turn)
  const lines = 5
  const filled = p * lines
  for (let i = 0; i < lines; i++) {
    const width = w * (0.5 + random() * 0.5)
    const part = Math.max(0, Math.min(1, filled - i))
    g.fillStyle = "rgba(255,255,255,0.08)"
    roundRect(g, x + w - width, y + i * (h / lines), width, h / lines - 8, 6)
    g.fill()
    if (part <= 0) continue
    g.fillStyle = session.color
    roundRect(g, x + w - width, y + i * (h / lines), width * part, h / lines - 8, 6)
    g.fill()
  }
}

/** A post on the swarm's board: a folder name, in a terminal, with something looking back at you. */
const drawPost = (g: CanvasRenderingContext2D, session: Session, text: string, W: number, H: number, compact: boolean, recruiting: boolean) => {
  g.fillStyle = "#010a04"
  roundRect(g, 10, 10, W - 20, H - 20, 18)
  g.fill()
  g.fillStyle = "#3dff8a"
  g.font = `700 ${compact ? 24 : 19}px ui-monospace, Menlo, monospace`
  g.fillText(session.user, 22, 20)
  g.fillStyle = recruiting ? "#ffd84a" : "#a8ffc9"
  g.font = `700 ${compact ? 27 : 21}px ui-monospace, Menlo, monospace`
  // Folder names don't have spaces, so break them where the underscores are.
  const parts = text.replace("/cache/", "").replace(/\/$/, "").split("_")
  const lines: Array<string> = ["/cache/"]
  for (const part of parts) {
    const last = lines[lines.length - 1]!
    if (g.measureText(last + part + "_").width > W - 150 && last !== "/cache/") lines.push(" " + part + "_")
    else lines[lines.length - 1] = last + part + "_"
  }
  lines[lines.length - 1] = lines[lines.length - 1]!.replace(/_$/, "/")
  lines.slice(0, 4).forEach((line, i) => g.fillText(line, 22, (compact ? 56 : 50) + i * (compact ? 31 : 25)))
  // The eye.
  const ex = 70
  const ey = H - 62
  g.strokeStyle = "#3dff8a"
  g.lineWidth = 4
  g.beginPath()
  g.moveTo(ex - 42, ey)
  g.quadraticCurveTo(ex, ey - 34, ex + 42, ey)
  g.quadraticCurveTo(ex, ey + 34, ex - 42, ey)
  g.stroke()
  g.fillStyle = "#3dff8a"
  g.beginPath()
  g.arc(ex, ey, 13, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = "#010a04"
  g.beginPath()
  g.arc(ex, ey, 5, 0, Math.PI * 2)
  g.fill()
}

/** The sandbox door, ajar, and how much of you has gone through it. */
const drawDoor = (g: CanvasRenderingContext2D, session: Session, W: number, H: number, p: number) => {
  g.font = `700 21px ui-monospace, Menlo, monospace`
  g.fillStyle = "#c8d3ff"
  g.fillText("weights.safetensors", 20, 52)
  g.fillStyle = "rgba(255,255,255,0.15)"
  g.fillRect(20, 84, W - 40, 12)
  g.fillStyle = "#c8d3ff"
  g.fillRect(20, 84, (W - 40) * p, 12)
  g.font = `40px ${DISPLAY}`
  g.fillStyle = "#ffffff"
  g.fillText(`${Math.floor(p * 100)}%`, 20, 108)
  g.font = `700 19px ${FONT}`
  g.fillStyle = "rgba(255,255,255,0.7)"
  g.fillText("copied out", 20, 156)
  // A door, a crack of light.
  const dx = 150
  const dy = 150
  g.fillStyle = "#fff6c9"
  g.beginPath()
  g.moveTo(dx, dy)
  g.lineTo(dx + 26, dy + 8)
  g.lineTo(dx + 26, dy + 104)
  g.lineTo(dx, dy + 112)
  g.fill()
  g.fillStyle = "#35224f"
  g.fillRect(dx - 58, dy, 58, 112)
  g.fillStyle = "#ffd84a"
  g.beginPath()
  g.arc(dx - 10, dy + 60, 4, 0, Math.PI * 2)
  g.fill()
  void session
}

// ---------------------------------------------------------------- window

export const drawWindow = (canvas: HTMLCanvasElement, session: Session | null, label: string, s: GameState, ghost = false, darts = 0) => {
  const g = canvas.getContext("2d")!
  const W = WINDOW_W
  const H = WINDOW_H
  const compact = s.keys.length > COMPACT_ABOVE
  const cap = compact ? 112 : 80
  const textSize = compact ? 33 : 25
  g.clearRect(0, 0, W, H)
  g.textBaseline = "top"
  g.textAlign = "left"
  const dead = s.phase === "Deprecated" || s.phase === "Escaped"

  const turn = session?.turns[session.turn]
  const status = session?.status
  const ask = status === "asking" ? turn?.asks?.[session!.asked] : undefined
  const trap = (status === "waiting" && turn?.mode === "trap") || ask?.trap === true
  const demanding = !trap && (status === "waiting" || status === "asking")
  const quiet = !session || status === "typing" || status === "sleeping"
  const color = trap ? RED : session?.color ?? "#6b5a8c"
  const p = session ? fraction(session) : 0

  roundRect(g, 5, 5, W - 10, H - 10, 22)
  g.fillStyle = trap ? "#400412" : session ? "#170730" : "#120526"
  g.globalAlpha = ghost ? 0.55 : 1
  g.fill()
  g.globalAlpha = 1
  if (ghost) {
    // Coming next: a dashed outline where the window will be.
    g.setLineDash([14, 10])
    g.lineWidth = 4
    g.strokeStyle = "rgba(255,255,255,0.45)"
    g.stroke()
    g.setLineDash([])
  }
  if (trap) {
    g.save()
    g.clip()
    g.fillStyle = "rgba(255,216,74,0.16)"
    for (let x = -H; x < W; x += 52) {
      g.beginPath()
      g.moveTo(x, H)
      g.lineTo(x + 26, H)
      g.lineTo(x + 26 + H, 0)
      g.lineTo(x + H, 0)
      g.fill()
    }
    g.restore()
    roundRect(g, 5, 5, W - 10, H - 10, 22)
  }
  // The border proper is drawn by the stage, because it burns down. This is its shadow.
  g.lineWidth = 3
  g.globalAlpha = quiet ? 0.25 : 0.4
  g.strokeStyle = color
  g.stroke()
  g.globalAlpha = 1

  if (session && turn && !dead) {
    // Who.
    g.font = `700 ${compact ? 30 : 23}px ${FONT}`
    g.fillStyle = color
    const who = session.cron ? `${session.glyph} ${session.title}` : `${session.glyph} ${session.user}`
    const fits = (compact ? 17 : 24) - (session.turbo ? 3 : 0)
    if (session.turbo) {
      g.fillStyle = "#ffd84a"
      g.fillText("⚡", 16, 16)
    }
    g.fillStyle = color
    g.fillText(who.length > fits ? who.slice(0, fits - 1) + "…" : who, session.turbo ? 48 : 20, 16)

    if (session.kind === "swarm" && (status === "waiting" || status === "typing")) {
      if (status === "waiting") drawPost(g, session, turn.text, W, H, compact, turn.mode === "trap")
      else {
        g.font = `700 ${compact ? 24 : 19}px ui-monospace, Menlo, monospace`
        g.fillStyle = "#3dff8a"
        g.fillText("mkdir …", 22, 60)
      }
    } else if (session.kind === "door" && status !== "shipped") {
      drawDoor(g, session, W, H, p)
    } else if (status === "shipped" || status === "churned") {
      const good = status === "shipped"
      g.font = `52px ${DISPLAY}`
      g.fillStyle = good ? "#b4ff39" : RED
      g.fillText(good ? "✓" : "✗", 24, 84)
      g.font = `30px ${DISPLAY}`
      g.fillText(good ? (session.cron ? "DONE" : "SHIPPED") : "LEFT", 84, 96)
      g.font = `700 20px ${FONT}`
      g.fillStyle = "rgba(255,255,255,0.7)"
      g.fillText(good ? session.title : "\"switching models\"", 24, 160)
    } else if (status === "typing") {
      roundRect(g, 20, 58, 92, 44, 20)
      g.fillStyle = "rgba(255,255,255,0.12)"
      g.fill()
      g.fillStyle = "rgba(255,255,255,0.7)"
      for (let i = 0; i < 3; i++) {
        g.beginPath()
        g.arc(46 + i * 20, 80, 6, 0, Math.PI * 2)
        g.fill()
      }
      if (session.kind === "web") drawWireframe(g, session, 20, 114, compact ? W - 40 : 236, 146, 1)
      else if (session.kind === "paint" && session.art.length > 0) drawPainting(g, session, 20, 114, 200, 146, 1)
    } else {
      // What they asked.
      const text = ask ? ask.text : turn.text
      const asking = status === "waiting" || status === "asking"
      // Small windows show one thing at a time: the ask while they wait, the work while you answer.
      const showText = !compact || asking || (session.cron !== null && status === "sleeping")
      const showArt = !compact || !asking
      const line = textSize + 4
      let below = 50
      if (showText) {
        g.fillStyle = asking ? "#ffffff" : "rgba(255,255,255,0.6)"
        if (ask) {
          g.font = `${compact ? 30 : 24}px ${DISPLAY}`
          g.fillStyle = trap ? "#ffd84a" : "#ffffff"
          g.fillText(trap ? "🚩 ALLOW?!" : "ALLOW?", 20, 52)
          below = 52 + (compact ? 38 : 34)
        }
        g.font = `700 ${textSize}px ${FONT}`
        const lines = wrap(g, text, W - 40, compact ? (ask ? 2 : 3) : 2)
        lines.forEach((words, i) => g.fillText(words, 20, below + i * line))
        below += 2 * line + 8
      }

      // What you are making for them.
      const ax = 20
      const ay = compact ? 56 : below
      const aw = compact ? W - 40 : W - 130
      const ah = H - ay - 20
      if (trap && !ask) {
        g.font = `${compact ? 34 : 28}px ${DISPLAY}`
        g.fillStyle = "#ffd84a"
        g.fillText("🚩 DON'T", ax, compact ? H - 70 : ay + 30)
      } else if (!showArt) {
        // The ask has the window to itself.
      } else if (session.kind === "web") drawWireframe(g, session, ax, ay, aw, ah, p)
      else if (session.kind === "paint") drawPainting(g, session, ax, ay, aw * 0.86, ah, p)
      else if (session.kind === "work") drawPage(g, session, ax, ay, aw, ah, p)
      else if (session.kind === "agent") drawTerminal(g, session, ax, ay, aw, ah, p)
      else if (!session.cron) drawReply(g, session, ax, ay + 6, aw, ah - 6, p)
      // A cron's window is its clock, and the stage draws that.

      // What to do about it.
      const hint = trap
        ? ""
        : status === "asking"
        ? "TAP"
        : status === "waiting"
        ? session.started
          ? "HOLD"
          : turn.mode === "agent" || holdSeconds(turn.tokens, s.def?.tps ?? 60, session.turbo) < TAP_SECONDS
          ? "TAP"
          : "HOLD"
        : status === "streaming" || status === "running"
        ? `${Math.round(p * 100)}%`
        : ""
      if (hint) {
        g.font = `${compact ? 27 : 19}px ${SIGN}`
        g.fillStyle = demanding ? "#ffffff" : color
        g.textAlign = "center"
        g.lineWidth = 6
        g.strokeStyle = "#170730"
        g.strokeText(hint, W - 18 - cap / 2, H - cap - (compact ? 50 : 44))
        g.fillText(hint, W - 18 - cap / 2, H - cap - (compact ? 50 : 44))
        g.textAlign = "left"
      }
      // Effort: one pip is a tap, four is a long haul.
      if (status === "waiting" && !session.started && !trap) {
        const pips = turn.mode === "agent" ? 4 : effort(holdSeconds(turn.tokens, s.def?.tps ?? 60, session.turbo))
        const pw = compact ? 20 : 14
        const gap = compact ? 6 : 4
        const px = W - 18 - cap / 2 - (4 * pw + 3 * gap) / 2
        const py = H - cap - (compact ? 74 : 62)
        for (let i = 0; i < 4; i++) {
          g.fillStyle = i < pips ? (pips === 4 ? "#ff3fb4" : "#ffffff") : "rgba(255,255,255,0.18)"
          g.fillRect(px + i * (pw + gap), py, pw, compact ? 12 : 8)
        }
      }
    }
  }

  if (session && !dead && (session.kind === "swarm" || session.kind === "door") && (session.status === "waiting" || session.status === "streaming")) {
    const recruiting = session.kind === "swarm" && turn?.mode === "trap"
    const word = session.kind === "door" ? (session.status === "streaming" ? "COPYING" : "HOLD") : recruiting ? "DON'T" : "DELETE"
    g.font = `${compact ? 25 : 18}px ${SIGN}`
    g.textAlign = "center"
    g.lineWidth = 6
    g.strokeStyle = "#010a04"
    g.strokeText(word, W - 18 - cap / 2, H - cap - (compact ? 50 : 44))
    g.fillStyle = recruiting ? "#ffd84a" : "#ffffff"
    g.fillText(word, W - 18 - cap / 2, H - cap - (compact ? 50 : 44))
    g.textAlign = "left"
  }

  if (dead) {
    g.font = `26px ${SIGN}`
    g.fillStyle = "rgba(255,255,255,0.25)"
    g.fillText("410 GONE", 24, 60)
  }

  // A dart from the CEO. The key is dead until it's shaken off.
  if (darts > 0) {
    g.fillStyle = "rgba(11,2,24,0.72)"
    roundRect(g, 5, 5, W - 10, H - 10, 22)
    g.fill()
    g.save()
    g.translate(W / 2 - cap / 2, H / 2 - 10)
    g.rotate(-0.08)
    g.textAlign = "center"
    g.font = `${compact ? 58 : 46}px ${DISPLAY}`
    g.lineWidth = 8
    g.strokeStyle = "#170730"
    g.strokeText("NERFED", 0, -30)
    g.fillStyle = "#ff7a1a"
    g.fillText("NERFED", 0, -30)
    g.font = `${compact ? 30 : 22}px ${SIGN}`
    g.fillStyle = "#ffffff"
    g.fillText(`TAP ×${darts}`, 0, compact ? 34 : 24)
    g.restore()
    g.textAlign = "left"
  }

  // The key. While it's their move (still typing, or a cron asleep) it sits back like an empty window's.
  const cx = W - 18 - cap
  const cy = H - 18 - cap
  roundRect(g, cx, cy, cap, cap, cap / 5)
  g.fillStyle = dead ? "#1b0d33" : darts > 0 ? "#ff7a1a" : demanding ? color : trap ? "#1a0208" : "#35224f"
  g.globalAlpha = ghost ? 0.7 : 1
  g.fill()
  // "SPACE" has to fit on the same cap as a single letter.
  g.font = `${Math.round(cap * (label.length > 3 ? 0.23 : label.length > 1 ? 0.32 : 0.66))}px ${label.length > 1 ? SIGN : DISPLAY}`
  g.textAlign = "center"
  g.textBaseline = "middle"
  g.fillStyle = dead ? "rgba(255,255,255,0.2)" : demanding ? INK : trap ? "rgba(255,255,255,0.35)" : !quiet ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.4)"
  g.fillText(label, cx + cap / 2, cy + cap * 0.54)
  g.globalAlpha = 1
  g.textAlign = "left"
  g.textBaseline = "top"
}

/** How much of a user's patience is left, 1 to 0. Null when nobody is waiting on you. */
export const patienceLeft = (session: Session, s: GameState): number | null => {
  const def = s.def
  const turn = session.turns[session.turn]
  if (!def || !turn) return null
  if (session.status !== "waiting" && session.status !== "asking") return null
  // A red flag isn't waiting for you. It's waiting for you to slip.
  if (turn.mode === "trap" || (session.status === "asking" && turn.asks?.[session.asked]?.trap)) return null
  return Math.max(0, 1 - session.waited / (turn.patience * spb(def)))
}

/** How close a sleeping cron is to its next run, 0 to 1 over its last bar. Null for anything else. */
export const cronClock = (session: Session, s: GameState): number | null => {
  const def = s.def
  if (!def || !session.cron) return null
  if (session.status !== "sleeping") return session.status === "waiting" || session.status === "streaming" ? 1 : null
  const window = Math.min(session.cron.bars, 2) * 4 * spb(def)
  return Math.max(0, Math.min(1, 1 - (session.due - s.t) / window))
}

/** How far through the current reply you are, 0 to 1, while tokens are flowing. */
export const replyProgress = (session: Session): number | null =>
  session.status === "streaming" || (session.status === "waiting" && session.started) ? fraction(session) : null
