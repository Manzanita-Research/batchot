import { initWasm, Resvg } from "@resvg/resvg-wasm"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { defineConfig, type Plugin } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"
import { headersFile } from "./worker/headers.ts"

const require = createRequire(import.meta.url)

/** The faces the share page and the 404 page load from /fonts/. The game has its own copies inlined (src/fonts.css). */
const FONTS = {
  "bowlby-one.woff2": "@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2",
  "bungee.woff2": "@fontsource/bungee/files/bungee-latin-400-normal.woff2",
  "comic-neue-700.woff2": "@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff2"
}

/**
 * The files that go next to dist/index.html once it is finished:
 *
 *   _headers               security headers, with a CSP that allows the inlined script by its hash
 *   fonts/*.woff2          first-party fonts for the pages the Worker and Cloudflare serve
 *   apple-touch-icon.png   the home-screen icon, drawn from src/icon.svg
 */
const extras = (): Plugin => {
  let outDir = "dist"
  return {
    name: "batchot:extras",
    apply: "build",
    configResolved: (config) => {
      outDir = config.build.outDir
    },
    // After vite-plugin-singlefile has inlined everything, so the hash is of the script as shipped.
    writeBundle: async () => {
      const html = readFileSync(join(outDir, "index.html"), "utf8")
      const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
        .map((match) => createHash("sha256").update(match[1]!).digest("base64"))
      writeFileSync(join(outDir, "_headers"), headersFile(hashes))

      mkdirSync(join(outDir, "fonts"), { recursive: true })
      for (const [name, source] of Object.entries(FONTS)) copyFileSync(require.resolve(source), join(outDir, "fonts", name))

      await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm"))).catch((error: Error) => {
        // Vite can build twice in one process (alchemy dev); the wasm only loads once.
        if (!/already/i.test(error.message)) throw error
      })
      const icon = new Resvg(readFileSync("src/icon.svg", "utf8"), { fitTo: { mode: "width", value: 180 } })
      writeFileSync(join(outDir, "apple-touch-icon.png"), icon.render().asPng())
      icon.free()
    }
  }
}

// One self-contained index.html, so the whole game is a single file to host.
export default defineConfig({
  plugins: [viteSingleFile(), extras()],
  build: { target: "es2022", chunkSizeWarningLimit: 4000 }
})
