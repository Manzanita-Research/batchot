/**
 * Where BatChot lives. `pnpm run deploy` builds the game and puts it on Cloudflare
 * as a Worker: static files for the game, and `worker/index.ts` for score cards.
 *
 * Only the `prod` stage gets the real address. Every other stage (yours is
 * `live_<you>` by default) gets a workers.dev URL, so you can try a build
 * without touching the one people are playing.
 */
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

const DOMAIN = "batchot.manzanita.dev"

export default Alchemy.Stack(
  "BatChot",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state()
  },
  Effect.gen(function*() {
    const stage = yield* Alchemy.Stage
    const site = yield* Cloudflare.Website.StaticSite("Site", {
      command: "pnpm build",
      outdir: "dist",
      // Rebuild when the game changes, not when the trailer or the tests do.
      memo: { include: ["src/**", "public/**", "index.html", "vite.config.ts", "package.json"], lockfile: true },
      // Score cards are the only thing that runs code. The game itself never wakes the Worker.
      main: "./worker/index.ts",
      assets: { runWorkerFirst: ["/s/*", "/card/*"] },
      domain: stage === "prod" ? DOMAIN : null
    })
    return { url: site.url }
  })
)
