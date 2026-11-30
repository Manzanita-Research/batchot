/**
 * The only code BatChot runs on a server: score cards.
 *
 *   /s/<code>          a page for one run, with the tags that make its link unfurl
 *   /card/<code>.png   the picture those tags point at
 *
 * Everything else is the game itself, served straight from static files
 * without this Worker ever waking up.
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm"
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm"
import { decodeRun, headline, type Run, SITE, summary } from "../src/core/Share.ts"
import { cardSvg } from "./card.ts"
import bowlbyOne from "./fonts/bowlby-one.bin"
import bungee from "./fonts/bungee.bin"
import comicNeue from "./fonts/comic-neue-bold.bin"

interface Env {
  readonly ASSETS: { fetch: (request: Request) => Promise<Response> }
}

interface Context {
  waitUntil: (promise: Promise<unknown>) => void
}

let ready: Promise<void> | undefined
const fonts = [bowlbyOne, bungee, comicNeue].map((font) => new Uint8Array(font))

export const renderPng = async (run: Run): Promise<Uint8Array> => {
  ready ??= initWasm(resvgWasm)
  await ready
  const resvg = new Resvg(cardSvg(run), {
    font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Comic Neue" },
    fitTo: { mode: "width", value: 1200 }
  })
  const image = resvg.render()
  const png = image.asPng()
  image.free()
  resvg.free()
  return png
}

/** The page a shared link opens: the card, and a way into the game. */
export const sharePage = (code: string, run: Run): string => {
  const title = `BatChot: ${headline(run)}`
  const about = summary(run)
  const image = `${SITE}/card/${code}.png`
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${about}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BatChot">
<meta property="og:url" content="${SITE}/s/${code}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title} ${about}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>💅</text></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bungee&family=Comic+Neue:wght@700&display=swap" rel="stylesheet">
<style>
  html, body { margin: 0; min-height: 100%; background: #0b0218; color: #fff; font-family: "Comic Neue", "Comic Sans MS", sans-serif; font-weight: 700; }
  main { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; padding: 24px; box-sizing: border-box; }
  img { width: min(1200px, 100%); height: auto; border-radius: 18px; box-shadow: 0 0 0 4px #ff3fb4, 0 24px 80px rgba(255, 63, 180, 0.35); }
  a.play { font-family: "Bungee", sans-serif; font-size: clamp(20px, 3.4vw, 34px); color: #fff; text-decoration: none; background: #ff3fb4; padding: 16px 40px; border-radius: 999px; border: 4px solid #fff; box-shadow: 0 8px 0 #5a2bd6; transform: rotate(-2deg); }
  a.play:hover, a.play:focus-visible { background: #ff66c4; outline: none; }
  p { margin: 0; font-size: 20px; opacity: 0.8; text-align: center; }
</style>
</head>
<body>
<main>
  <img src="/card/${code}.png" width="1200" height="630" alt="${title} ${about}">
  <a class="play" href="/">Beat this score</a>
  <p>BatChot: you are the chatbot now. Free in your browser.</p>
</main>
</body>
</html>`
}

export default {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const url = new URL(request.url)

    const page = /^\/s\/([0-9a-z-]+)\/?$/.exec(url.pathname)
    if (page) {
      const run = decodeRun(page[1]!)
      // A link nobody could have made goes to the game instead of an error.
      if (!run) return Response.redirect(`${url.origin}/`, 302)
      return new Response(sharePage(page[1]!, run), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" }
      })
    }

    const card = /^\/card\/([0-9a-z-]+)\.png$/.exec(url.pathname)
    if (card) {
      const run = decodeRun(card[1]!)
      if (!run) return new Response("No such card.", { status: 404 })
      // A card never changes, so each one is drawn once and kept at the edge.
      const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default
      const key = new Request(url.toString(), { method: "GET" })
      // The cache is a nicety. If it is unavailable, draw the card anyway.
      const kept = await cache?.match(key).catch(() => undefined)
      if (kept) return kept
      const png = await renderPng(run)
      const response = new Response(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, {
        headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" }
      })
      if (cache) context.waitUntil(cache.put(key, response.clone()).catch(() => undefined))
      return response
    }

    return env.ASSETS.fetch(request)
  }
}
