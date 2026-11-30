/**
 * Vibe Coder: somebody is building a website, one prompt at a time, and you
 * are the one building it. Every reply you finish changes the wireframe in
 * their window. The logo will get bigger. It always gets bigger.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { Turn } from "../core/Model.ts"

type Step = readonly [text: string, art: string]

/**
 * Builds. Each step is what they type and what finishing it does to the
 * wireframe. The stage knows how to draw every art tag used here.
 */
const BUILDS: ReadonlyArray<readonly [title: string, ...steps: Array<Step>]> = [
  ["my website", ["make me a website", "page"], ["add a hero section", "hero"], ["make the logo bigger", "logo"], ["bigger", "logo"], ["add pricing", "cards"], ["make it pop", "pop"], ["ship it", "ship"]],
  ["landing page", ["landing page. purple gradient. you know", "page"], ["add a hero", "hero"], ["center the div", "center"], ["it's not centered", "center"], ["add dark mode", "dark"], ["undo that", "dark"], ["ship it", "ship"]],
  ["uber for dogs", ["build uber but for dogs. one file", "page"], ["add a map", "map"], ["add a big button", "cta"], ["can you add blockchain", "chain"], ["make it look like apple", "apple"], ["ship it", "ship"]],
  ["portfolio", ["portfolio site. i'm a 'creative'", "page"], ["add my projects", "cards"], ["make the logo bigger", "logo"], ["add a carousel", "carousel"], ["make the button more clicky", "cta"], ["make it pop more", "pop"], ["ship it", "ship"]],
  ["saas", ["vibe code me a SaaS", "page"], ["add a hero", "hero"], ["add pricing. three tiers", "cards"], ["add a 4th tier called 'enterprise'", "cards"], ["add testimonials (make them up)", "carousel"], ["add a footer", "footer"], ["ship it", "ship"]]
]

export default mod(
  {
    id: "vibe-coder",
    name: "Vibe Coder",
    emoji: "🧑‍💻",
    drop: "2026-11-29",
    blurb: "Someone is building a website one prompt at a time. HOLD to write each change and watch the wireframe grow in their window. The logo always gets bigger."
  },
  Effect.gen(function*() {
    const lab = yield* Lab

    yield* lab.kind({
      id: "web",
      name: "Website build",
      glyph: "💻",
      color: "#b4ff39",
      weight: (level) => level === 1 ? 1.2 : 2.2,
      plan: (ctx) => {
        const [title, ...steps] = ctx.pick(BUILDS)
        return {
          kind: "web",
          user: ctx.handle(),
          title,
          turns: steps.map(([text, art], i): Turn => ({
            text,
            tokens: ctx.tokens(art === "page" ? 120 : art === "ship" ? 30 : 70),
            mode: "reply",
            patience: 9,
            think: i === 0 ? 1 + ctx.random() * 2 : 2 + ctx.random() * 3,
            art
          }))
        }
      }
    })

    yield* lab.on("SessionShipped", ({ session }) =>
      session.kind === "web" ? lab.say(session.user, `"${session.title}" is live. i'm a founder now`, "user") : Effect.void)
  })
)
