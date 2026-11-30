/**
 * Where BatChot lives. `pnpm run deploy` builds the game and puts it on Cloudflare
 * as a Worker: static files for the game, and `worker/index.ts` for score cards
 * and the game's anonymous beacons.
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
    // Beacons from `POST /e`. One dataset per stage, so a preview never counts
    // as a real player. Cloudflare creates it on the first write.
    const events = yield* Cloudflare.AnalyticsEngine.Dataset("Events", {
      dataset: `batchot_${stage.replace(/[^A-Za-z0-9_]/g, "_")}_events`
    })
    const site = yield* Cloudflare.Website.StaticSite("Site", {
      command: "pnpm build",
      outdir: "dist",
      // Rebuild when the game changes, not when the trailer or the tests do.
      memo: {
        include: ["src/**", "public/**", "index.html", "vite.config.ts", "worker/headers.ts", "package.json"],
        lockfile: true
      },
      // Only these paths run code. The game itself never wakes the Worker.
      main: "./worker/index.ts",
      assets: {
        runWorkerFirst: ["/s/*", "/card/*", "/e"],
        // Anything else that isn't a file gets public/404.html, with a 404.
        notFoundHandling: "404-page"
      },
      env: {
        EVENTS: events,
        // Counted per visitor at each Cloudflare location. Card drawings are
        // the costly part: past the limit a visitor gets og.jpg instead.
        CARD_LIMIT: Cloudflare.RateLimit("CARD_LIMIT", { namespaceId: 7_301, simple: { limit: 60, period: 60 } }),
        EVENT_LIMIT: Cloudflare.RateLimit("EVENT_LIMIT", { namespaceId: 7_302, simple: { limit: 30, period: 60 } })
      },
      // A card takes about 100 ms to draw. Anything past two seconds is a bug
      // or an attack, and should stop there rather than bill for thirty.
      limits: { cpuMs: 2_000 },
      // Workers Logs keeps what the Worker prints, which is error beacons (and
      // every beacon if Analytics Engine is missing). Invocation logs are off:
      // they record details of every request, and nothing about a visitor
      // should be kept that isn't in a beacon.
      observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
      domain: stage === "prod" ? DOMAIN : null
    })
    return { url: site.url }
  })
)
