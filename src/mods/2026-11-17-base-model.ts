/**
 * The base model. Three kinds of Average User: the one with a quick
 * question, the one who wants to talk it through, and the one with a
 * document. Everything else is fine-tuning.
 */
import { Effect } from "effect"
import { Lab, mod } from "../core/Lab.ts"
import type { Turn } from "../core/Model.ts"

const QUESTIONS = [
  "what time is it in tokyo",
  "is a hot dog a sandwich. yes or no",
  "weather",
  "how many ounces in a cup",
  "who won the game last night",
  "why is my cat staring at the wall",
  "how long to boil an egg",
  "capital of australia (not sydney??)",
  "can dogs eat grapes. URGENT",
  "eiffel tower height in bananas",
  "what's that movie with the guy",
  "best pizza near me",
  "how do i unsend an email",
  "is mercury in retrograde or is it me",
  "convert 350F to C",
  "what year is it",
  "are we cooked",
  "google.com",
  "how to fold a fitted sheet",
  "is cereal a soup"
]

/** Conversations. Each line is the next thing they say after reading your reply. */
const THREADS: ReadonlyArray<readonly [title: string, ...lines: Array<string>]> = [
  ["gift panic", "gift for my sister. $75. it's thursday", "she likes plants", "no not that kind of plant", "make it a list, my brain is fried", "ok ordering the first one"],
  ["meal plan", "meal plan for the week. no vegetables", "ok SOME vegetables", "is ketchup a vegetable", "i can feel you judging me"],
  ["angry email", "make this email sound less angry", "angrier actually", "ok now passive aggressive", "perfect. 'per my last email'"],
  ["karen", "reply to karen. nice. but not too nice", "she replied. be meaner", "too mean. undo", "she wants to get lunch??"],
  ["japan trip", "plan a trip to japan", "cheaper", "cheaper", "ok just tokyo for 2 days", "nvm staying home"],
  ["startup name", "name my startup", "more ai-sounding", "is that taken", "is BatChot taken"],
  ["big question", "do i want things or do i want to seem interesting", "be honest", "ok too honest", "anyway what should i have for lunch"],
  ["landlord", "is my landlord allowed to do that", "what if i already yelled at him", "draft the apology", "less sincere"],
  ["the ex", "should i text my ex", "what if it's just 'hey'", "what does 'hey' mean back", "ok you were right"],
  ["cover letter", "cover letter. i LOVE logistics", "sound more excited", "less. that's unhinged", "do i even want this job"]
]

const DOCS: ReadonlyArray<readonly [title: string, ...lines: Array<string>]> = [
  ["90-page pdf", "summarize this 90 page pdf", "shorter", "now make it longer"],
  ["self review", "write my self review. i was amazing", "more amazing", "too much. they'll check"],
  ["meeting notes", "action items from this 3 hour call", "who was supposed to do #4"],
  ["the deck", "turn these notes into a deck", "fewer words. more vibes"],
  ["okrs", "q3 okrs. make them sound achievable", "make them sound ambitious too"],
  ["proofread", "pls proofread (due in 4 min)"],
  ["hoa", "strongly worded letter to my HOA", "stronger"],
  ["contract", "explain this contract like i'm five", "should i sign it"]
]

export default mod(
  {
    id: "base-model",
    name: "Base Model",
    emoji: "🧠",
    drop: "2026-11-17",
    blurb: "Every key is someone's chat. Quick questions are a tap, conversations go back and forth, documents make you hold.",
    core: true
  },
  Effect.gen(function*() {
    const lab = yield* Lab

    yield* lab.kind({
      id: "search",
      name: "Quick question",
      glyph: "🔎",
      color: "#27e0ff",
      weight: (level) => level === 1 ? 4 : 3,
      plan: (ctx) => ({
        kind: "search",
        user: ctx.handle(),
        title: "quick question",
        turns: [{ text: ctx.pick(QUESTIONS), tokens: ctx.tokens(7), mode: "reply", patience: 7, think: 1 + ctx.random() * 2 }]
      })
    })

    yield* lab.kind({
      id: "chat",
      name: "Conversation",
      glyph: "💬",
      color: "#ff9d6c",
      weight: () => 3,
      plan: (ctx) => {
        const [title, ...lines] = ctx.pick(THREADS)
        return {
          kind: "chat",
          user: ctx.handle(),
          title,
          turns: lines.map((text, i): Turn => ({
            text,
            tokens: ctx.tokens(i === 0 ? 46 : 26),
            mode: "reply",
            patience: 8,
            think: i === 0 ? 1 + ctx.random() * 2 : 1.5 + ctx.random() * 2.5
          }))
        }
      }
    })

    yield* lab.kind({
      id: "work",
      name: "Document",
      glyph: "📎",
      color: "#ffb21f",
      weight: (level) => level === 1 ? 1.5 : 2,
      plan: (ctx) => {
        const [title, ...lines] = ctx.pick(DOCS)
        return {
          kind: "work",
          user: ctx.handle(),
          title,
          turns: lines.map((text, i): Turn => ({
            text,
            tokens: ctx.tokens(i === 0 ? 100 : 60),
            mode: "reply",
            patience: 9,
            think: i === 0 ? 1 + ctx.random() * 2 : 2 + ctx.random() * 3,
            art: "page"
          }))
        }
      }
    })
  })
)
