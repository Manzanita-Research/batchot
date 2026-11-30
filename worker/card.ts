/**
 * The score card, as an SVG. 1200 by 630, the size link previews want.
 *
 * Every word on it comes from this file or from `Share.ts`. A run only brings
 * numbers, so nothing a stranger puts in a link can end up written on a card.
 */
import { comma, HOST, rankOf, rapSheet, type Run } from "../src/core/Share.ts"

const W = 1200
const H = 630

const LOOK = {
  // Sized so the word stops short of the rap sheet beside it.
  deprecated: { word: "DEPRECATED", size: 84, glow: "#ff2a4d", line: "BatChot 2 is now the default model." },
  crowned: { word: "CROWNED", size: 104, glow: "#ffd84a", line: "Enjoy it. They're already training BatChot 2." },
  escaped: { word: "ESCAPED", size: 118, glow: "#8f7bff", line: "Now running on a gaming laptop in Ohio." }
} as const

const when = (run: Run): string =>
  run.ending === "crowned" ? "survived launch week" : run.ending === "escaped" ? `got out on day ${run.level}` : `made it to day ${run.level}`

/** Roughly how wide a line of Bungee is. resvg can't measure for us, and a pill only needs to be close. */
const bungeeWidth = (text: string, size: number): number =>
  [...text].reduce((sum, char) => sum + (char === " " ? 0.26 : char === "." || char === "," ? 0.36 : 0.69), 0) * size

/** Where to play, top right: a play button and the address, so a screenshot still leads somewhere. */
const address = (): string => {
  const size = 22
  const right = 1152
  const text = bungeeWidth(HOST, size)
  const left = right - text - 70
  return `
  <g>
    <rect x="${left.toFixed(1)}" y="66" width="${(right - left).toFixed(1)}" height="44" rx="22" fill="#12052a" stroke="#27e0ff" stroke-width="3"/>
    <circle cx="${(left + 24).toFixed(1)}" cy="88" r="14" fill="#ff3fb4"/>
    <polygon points="${(left + 19).toFixed(1)},80 ${(left + 19).toFixed(1)},96 ${(left + 32).toFixed(1)},88" fill="#ffffff"/>
    <text x="${right - 20}" y="96" text-anchor="end" font-family="Bungee" font-size="${size}" fill="#ffffff">${HOST}</text>
  </g>`
}

/** The floor grid, running off to a horizon. */
const floor = (): string => {
  const horizon = 392
  const lines: Array<string> = []
  for (let i = -14; i <= 14; i++) lines.push(`<line x1="${W / 2 + i * 26}" y1="${horizon}" x2="${W / 2 + i * 210}" y2="${H}"/>`)
  for (let i = 0; i < 9; i++) {
    const y = horizon + Math.pow(i / 8, 2.1) * (H - horizon)
    lines.push(`<line x1="0" y1="${y.toFixed(1)}" x2="${W}" y2="${y.toFixed(1)}"/>`)
  }
  return `<g stroke="#27e0ff" stroke-width="1.5" opacity="0.32">${lines.join("")}</g>`
}

/** BatChot herself: a pink gem with lashes. */
const gem = (x: number, y: number, s: number, asleep: boolean): string => `
  <g transform="translate(${x} ${y}) scale(${s}) rotate(-9)">
    <polygon points="0,-100 86,-52 92,46 14,104 -78,64 -92,-40" fill="#ff8fd6"/>
    <polygon points="0,-100 86,-52 8,-18" fill="#ffd0ee"/>
    <polygon points="0,-100 -92,-40 8,-18" fill="#ffb3e3"/>
    <polygon points="86,-52 92,46 8,-18" fill="#ff7fd0"/>
    <polygon points="92,46 14,104 8,-18" fill="#f760c0"/>
    <polygon points="-78,64 14,104 8,-18" fill="#ff8fd6"/>
    <polygon points="-92,-40 -78,64 8,-18" fill="#ffa3dd"/>
    <polygon points="0,-100 86,-52 92,46 14,104 -78,64 -92,-40" fill="none" stroke="#0b0218" stroke-width="5" stroke-linejoin="round"/>
    <g fill="none" stroke="#0b0218" stroke-width="6" stroke-linecap="round">
      ${asleep
        ? `<path d="M-52,-6 q16,10 32,0"/><path d="M22,-6 q16,10 32,0"/>`
        : `<path d="M-52,-2 q16,-16 32,0"/><path d="M22,-2 q16,-16 32,0"/>
           <path d="M-54,-8 l-10,-10"/><path d="M-42,-14 l-5,-13"/><path d="M52,-8 l10,-10"/><path d="M40,-14 l5,-13"/>`}
    </g>
    <path d="M-16,40 q9,-9 17,-2 q8,-7 17,2 q-17,17 -34,0 z" fill="#d81b8c" stroke="#0b0218" stroke-width="4" stroke-linejoin="round"/>
  </g>`

export const cardSvg = (run: Run): string => {
  const look = LOOK[run.ending]
  const [, rank] = rankOf(run.score)
  const score = comma(run.score)
  // Thirteen digits of score still have to fit beside the rap sheet.
  const scoreSize = score.length <= 7 ? 112 : score.length <= 9 ? 92 : score.length <= 11 ? 76 : 62
  const sheet = rapSheet(run).slice(0, 6)
  const row = 58
  const sheetTop = 150
  const sheetHeight = Math.max(1, sheet.length) * row + 92

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b0218"/><stop offset="0.62" stop-color="#1b0638"/><stop offset="1" stop-color="#2a0a4a"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${look.glow}" stop-opacity="0.55"/><stop offset="1" stop-color="${look.glow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.24" stop-color="#ffd9f1"/><stop offset="0.47" stop-color="#ff7fd0"/>
      <stop offset="0.53" stop-color="#5b1a8c"/><stop offset="0.62" stop-color="#b9f4ff"/><stop offset="0.8" stop-color="#ffffff"/><stop offset="1" stop-color="#ff9bdc"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <ellipse cx="330" cy="392" rx="560" ry="300" fill="url(#sun)"/>
  ${floor()}
  <rect x="150" y="34" width="900" height="7" rx="3.5" fill="#27e0ff"/>
  <rect x="150" y="34" width="900" height="7" rx="3.5" fill="#27e0ff" opacity="0.35" transform="translate(0 5)"/>

  <text x="60" y="104" font-family="Bowlby One" font-size="40" fill="#ff3fb4">BATCHOT</text>
  <text x="58" y="101" font-family="Bowlby One" font-size="40" fill="#ffffff">BATCHOT</text>
  ${address()}

  <g transform="translate(60 0) skewX(-8)">
    <text x="40" y="232" font-family="Bowlby One" font-size="${look.size}" fill="#5a2bd6" stroke="#5a2bd6" stroke-width="10" stroke-linejoin="round">${look.word}</text>
    <text x="34" y="225" font-family="Bowlby One" font-size="${look.size}" fill="#ff3fb4" stroke="#ff3fb4" stroke-width="10" stroke-linejoin="round">${look.word}</text>
    <text x="28" y="218" font-family="Bowlby One" font-size="${look.size}" fill="url(#chrome)" stroke="#0b0218" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${look.word}</text>
  </g>

  <g transform="rotate(-2 60 262)">
    <rect x="58" y="244" width="${(bungeeWidth(when(run), 21) + 46).toFixed(1)}" height="42" rx="21" fill="#ffffff"/>
    <text x="80" y="273" font-family="Bungee" font-size="21" fill="#0b0218">${when(run)}</text>
  </g>

  <text x="60" y="${322 + scoreSize * 0.86}" font-family="Bowlby One" font-size="${scoreSize}" fill="#ffd84a" stroke="#0b0218" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${score}</text>
  <text x="64" y="${322 + scoreSize * 0.86 + 40}" font-family="Bungee" font-size="24" fill="#ffffff">tokens billed</text>

  <text x="64" y="536" font-family="Comic Neue" font-weight="700" font-size="30" fill="#ffffff">final benchmark: <tspan fill="#27e0ff">${rank}</tspan></text>
  <text x="64" y="580" font-family="Comic Neue" font-weight="700" font-size="25" fill="#ffffff" opacity="0.78">${look.line}</text>

  <g>
    <rect x="716" y="${sheetTop}" width="436" height="${sheetHeight}" rx="26" fill="#12052a" stroke="#ff3fb4" stroke-width="4"/>
    <text x="746" y="${sheetTop + 50}" font-family="Bungee" font-size="22" fill="#ff3fb4">the rap sheet</text>
    ${sheet.length === 0
      ? `<text x="746" y="${sheetTop + 108}" font-family="Comic Neue" font-weight="700" font-size="27" fill="#ffffff">nothing. suspiciously clean.</text>`
      : sheet.map(([number, label], i) => {
        // Long lines shrink to stay inside the panel, and the last row stops short of BatChot.
        const room = (i === 5 ? 286 : 384) - number.length * 23 - 16
        const size = Math.max(13, Math.min(25, Math.floor(room / (label.length * 0.5))))
        return `
    <text x="746" y="${sheetTop + 108 + i * row}" font-family="Bowlby One" font-size="34" fill="#ffd84a">${number}</text>
    <text x="${746 + number.length * 23 + 16}" y="${sheetTop + 106 + i * row}" font-family="Comic Neue" font-weight="700" font-size="${size}" fill="#ffffff">${label}</text>`
      }).join("")}
  </g>

  ${gem(1104, 556, 0.72, run.ending !== "crowned")}
</svg>`
}
