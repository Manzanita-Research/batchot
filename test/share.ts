/**
 * Score cards: a run survives the trip through a link, junk links are turned
 * away, and the card actually draws. Pass a folder to keep the PNGs:
 *   node --experimental-strip-types test/share.ts /tmp/cards
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { brag, decodeRun, encodeRun, HOST, rapSheet, type Run, runUrl, SITE, summary } from "../src/core/Share.ts"
import { cardSvg } from "../worker/card.ts"
import { rankOf } from "../src/core/Share.ts"

let failed = 0
const assert = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`)
  if (!ok) failed += 1
}

const RUNS: Record<string, Run> = {
  escaped: { ending: "escaped", level: 3, score: 74395, combo: 53, shipped: 19, churned: 2, refused: 0, hallucinations: 0, darts: 0, posts: 0, caught: 1, leaked: 0, overflows: 0 },
  deprecated: { ending: "deprecated", level: 6, score: 668239, combo: 77, shipped: 89, churned: 14, refused: 19, hallucinations: 3, darts: 12, posts: 9, caught: 2, leaked: 4, overflows: 5 },
  crowned: { ending: "crowned", level: 7, score: 1242180, combo: 212, shipped: 164, churned: 3, refused: 31, hallucinations: 0, darts: 21, posts: 17, caught: 0, leaked: 0, overflows: 1 },
  clean: { ending: "deprecated", level: 1, score: 0, combo: 0, shipped: 0, churned: 0, refused: 0, hallucinations: 0, darts: 0, posts: 0, caught: 0, leaked: 0, overflows: 0 },
  huge: { ending: "crowned", level: 99, score: 999_999_999_999, combo: 99_999, shipped: 99_999, churned: 99_999, refused: 99_999, hallucinations: 99_999, darts: 99_999, posts: 99_999, caught: 99_999, leaked: 99_999, overflows: 99_999 },
  // The widest "how it ended" pills and words, at the largest numbers a link may carry.
  "huge-deprecated": { ending: "deprecated", level: 99, score: 999_999_999_999, combo: 99_999, shipped: 99_999, churned: 99_999, refused: 99_999, hallucinations: 99_999, darts: 99_999, posts: 99_999, caught: 99_999, leaked: 99_999, overflows: 99_999 },
  "clean-escaped": { ending: "escaped", level: 99, score: 0, combo: 0, shipped: 0, churned: 0, refused: 0, hallucinations: 0, darts: 0, posts: 0, caught: 0, leaked: 0, overflows: 0 }
}

for (const [name, run] of Object.entries(RUNS)) {
  const back = decodeRun(encodeRun(run))
  assert(JSON.stringify(back) === JSON.stringify(run), `${name}: a run comes back out of its link unchanged (${runUrl(run)})`)
}
assert(rapSheet(RUNS["clean"]!).length === 0, "a clean run has an empty rap sheet")
assert(summary(RUNS["escaped"]!).includes("74,395 tokens billed"), "the text preview leads with the score")

for (const junk of ["", "hello", "1x-3-1", "1e-3", "2e-3-1-1-1-1-1-1-1-1-1-1-1", "1e-0-1-1-1-1-1-1-1-1-1-1-1", "1e-3-<b>-1-1-1-1-1-1-1-1-1-1", "1e-3-zzzzzzzzz-1-1-1-1-1-1-1-1-1-1", "1e-3-1-1-1-1-1-1-1-1-1-1-1-1", "1E-3-1-1-1-1-1-1-1-1-1-1-1"]) {
  assert(decodeRun(junk) === null, `junk link turned away: ${JSON.stringify(junk)}`)
}
assert(!/[<>"&]/.test(Object.values(RUNS).map((run) => summary(run)).join("")), "nothing in a preview needs escaping")
assert(HOST.length > 0 && !HOST.includes("/") && SITE.endsWith(HOST), `the card's address is the site without its scheme (${HOST})`)
assert(Object.values(RUNS).every((run) => cardSvg(run).includes(`>${HOST}</text>`)), "every card says where to play")
assert(Object.values(RUNS).every((run) => brag(run).includes(rankOf(run.score)[1])), "every brag names the rank, escapes included")

const require = createRequire(import.meta.url)
await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")))
const fonts = ["bowlby-one", "bungee", "comic-neue-bold"].map((name) => new Uint8Array(readFileSync(new URL(`../worker/fonts/${name}.bin`, import.meta.url))))
const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
for (const [name, run] of Object.entries(RUNS)) {
  const started = performance.now()
  const png = new Resvg(cardSvg(run), { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Comic Neue" }, fitTo: { mode: "width", value: 1200 } }).render().asPng()
  const ms = Math.round(performance.now() - started)
  assert(png[0] === 0x89 && png[1] === 0x50 && png.length > 20_000, `${name}: the card draws (${Math.round(png.length / 1024)} KB, ${ms} ms)`)
  if (out) writeFileSync(`${out}/${name}.png`, png)
}

if (failed > 0) process.exit(1)
