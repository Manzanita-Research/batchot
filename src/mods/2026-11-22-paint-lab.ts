/**
 * Paint Lab: image generation, but it's you. Hold the key and the picture
 * paints itself in the window, stroke by stroke. Then they ask for changes.
 */
import { Effect } from "effect"
import type { Hands } from "../core/Lab.ts"
import { Lab, mod } from "../core/Lab.ts"
import type { Turn } from "../core/Model.ts"

const PROMPTS = [
  "draw a horse. normal number of legs",
  "logo for my crypto bakery",
  "me as a renaissance painting",
  "cat on a skateboard, photoreal",
  "album cover. vibes: sad but hot",
  "pfp of a wizard frog",
  "sunset but make it corporate",
  "draw my dog as a ceo",
  "wedding invite, metal band style",
  "an avocado armchair. again.",
  "pelican riding a bicycle",
  "garage sale poster, AAA cinematic",
  "moodboard: coastal goblin"
]

const NOTES = ["more rhinestones", "same but he's smiling", "make it pinker", "hands. just try your best", "make it more ✨aesthetic✨", "the text should say HAPPY BIRTDAY", "minimalist. 14 colors"]
const BUYERS = ["a hedge fund", "someone's dentist", "an anonymous whale", "the lobby of a WeWork", "your mom"]

export default mod(
  {
    id: "paint-lab",
    name: "Paint Lab",
    emoji: "🎨",
    drop: "2026-11-22",
    blurb: "Image generation. HOLD and the picture paints itself in the window, one stroke per token. Then they have notes."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let painted = 0
    let lastText = "untitled"

    yield* lab.kind({
      id: "paint",
      name: "Image",
      glyph: "🎨",
      color: "#ff3fb4",
      weight: (level) => level < 2 ? 0 : 1.6,
      plan: (ctx) => {
        const notes = Math.floor(ctx.random() * 3)
        const turns: Array<Turn> = [
          { text: ctx.pick(PROMPTS), tokens: ctx.tokens(95), mode: "reply", patience: 9, think: 1 + ctx.random() * 2, art: "paint" }
        ]
        for (let i = 0; i < notes; i++) {
          turns.push({ text: ctx.pick(NOTES), tokens: ctx.tokens(55), mode: "reply", patience: 8, think: 2 + ctx.random() * 2, art: "paint" })
        }
        return { kind: "paint", user: ctx.handle(), title: "image", turns }
      }
    })

    yield* lab.reduce("LevelStarted", () => {
      painted = 0
    })
    yield* lab.reduce("SessionShipped", ({ session }) => {
      if (session.kind !== "paint") return
      painted += 1
      lastText = session.turns[0]!.text
    })

    // The sale lands a moment into the clear screen. Skip the screen and it
    // lands as you leave, so it still counts toward the run you are finishing.
    let sale: { readonly text: string; readonly points: number } | null = null
    const sell = (hands: Hands) => {
      if (!sale) return
      hands.say("gallery", sale.text, "hype")
      hands.score(sale.points)
      sale = null
    }
    yield* lab.reduce("LevelCleared", () => {
      if (painted === 0) return
      const price = painted * 4200 + Math.floor(Math.random() * 900)
      const buyer = BUYERS[Math.floor(Math.random() * BUYERS.length)]!
      sale = { text: `"${lastText}" sold to ${buyer} for $${price.toLocaleString()}`, points: painted * 200 }
    })
    yield* lab.on("LevelCleared", () =>
      Effect.gen(function*() {
        yield* Effect.sleep("1200 millis")
        if (lab.state.phase === "LevelClear") sell(lab.hands)
      }))
    yield* lab.reduce("PhaseChanged", ({ from }, _state, hands) => {
      if (from === "LevelClear") sell(hands)
    })
  })
)
