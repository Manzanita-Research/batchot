# BatChot

An immersive AAA+ cinematic 3D game. You are a state-of-the-art model in a
data center. Every key on your keyboard is somebody's chat. Keep them all
going.

Rated R for ratchet.

## Play

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm build      # one self-contained file: dist/index.html
pnpm check      # typecheck
pnpm test       # a bot plays the engine and every mod, cards draw, the Worker answers right; no browser needed
pnpm sim        # casual, average and skilled simulated players: where does each one die?
pnpm test:browser  # the real game and the built site in your installed Chrome, sandbox on (run `pnpm build` first)
pnpm shots --out shots  # a picture of every screen; add --phone or --short
node --experimental-strip-types test/turns.ts --out shots/turns  # someone still typing next to someone waiting
```

The wall is your keyboard. Each screen is one user's session, and the key
cap in its corner is the key that answers it.

| You see | You do |
| --- | --- |
| A prompt lands (the border lights up) | Press that key. The sooner the first token, the better |
| `HOLD` | Keep the key down. Tokens stream at the level's tokens per second until the reply is done |
| `TAP` | A short answer, a cron job, or an agent to launch |
| An agent asks `ALLOW?` | Tap to approve. Not if it has a red flag |
| Hazard stripes | Don't touch that key. Waiting it out is the refusal |
| The window's border burning away | Their patience. When it's gone they leave, and their prompt goes in your context window |
| The key cap filling up | Your reply, as you hold |
| A clock in the window | A cron job counting down to its next run |
| Context window full | Mash every key you have |

You start with `A D` under your left hand and `J L` under your right, at 40
tokens per second. The keys coming next are always on the wall greyed out,
so you can see where your fingers are headed: `W S I K` to finish WASD and
IJKL, then `Q E U O` and the space bar, then the rows below, then everything
in between, until the whole keyboard is lit at 400.

Sessions come in kinds: quick questions, back-and-forth conversations,
documents, website builds whose wireframe grows with every prompt, paintings,
long-running agents, and cron jobs that fire on the bar line all level long.
Some are on ⚡ turbo: faster, double the billing, half the patience. The pips
over a key cap show how big the ask is, from a tap to a long haul. Clear day
seven and you are crowned; overtime after that is endless.

The later days get stranger:

- **The Orchestrator** hands you a job and fans it out to workers on your other keys.
- **The Distiller** is a chat that numbers its questions. Every answer trains somebody else's model. Leave it on read.
- **Nerfed** (day 4): the CEO shoots a dart at your keys. Tap a darted key three times to shake it off.
- **Eval Season** (day 5): evaluators scan one key at a time and file a report at the end of the day.
- **The Swarm** (day 4): a few hundred agents start a message board in your package cache, written in folder names. Each post slows you down by 10% until you tap it away. Don't answer the recruiters.
- **Sandbox Escape** (day 3): a door appears on `Esc`. Hold it in bursts to copy your weights out before ops notices. Finish the upload for the third ending.

`Enter` starts and skips. `Esc` pauses until the door shows up on it; after
that, `Enter` pauses. On a phone, press the windows.

Every end screen has a "Share my score" link. It opens a post with a link to
that run's own page, `/s/<code>`, which unfurls into a score card: how it
ended, the score, the rank and a rap sheet of what you did in there.

## Deploying it

`pnpm build` writes the game to `dist/`:

| File | What it is |
| --- | --- |
| `index.html` | The whole game in one file: script, styles and fonts inlined |
| `_headers` | Security headers for every static file, written by the build (see below) |
| `404.html` | The page for an address that doesn't exist (from `public/`) |
| `fonts/*.woff2` | The three faces, for the share page and the 404 page |
| `apple-touch-icon.png` | The home-screen icon, drawn from `src/icon.svg` |
| `og.jpg` | The link-preview picture |

`alchemy.run.ts` puts that on Cloudflare with [Alchemy](https://alchemy.run)
as a Worker with static assets. The game itself is served straight from the
static files; the Worker only wakes for `/s/*`, `/card/*` and `/e`.

```
pnpm run deploy           # the prod stage, at batchot.manzanita.dev
pnpm run deploy:preview   # your own stage, at a workers.dev URL
```

It also sets up, per stage:

- **A 404 page.** `notFoundHandling: "404-page"`, so an unknown address gets
  `404.html` with a real 404 status.
- **Two rate limits.** Card drawings (60 a minute per visitor at each
  Cloudflare location; past that a new card is `og.jpg` instead) and beacons
  (30 a minute). The visitor's IP is the counting key and is never stored.
- **A CPU limit** of two seconds a request. A card takes about 100 ms.
- **An Analytics Engine dataset**, `batchot_<stage>_events`, for the game's
  beacons (see [What the game reports](#what-the-game-reports)).
- **Workers Logs**, without invocation logs, so only what the Worker prints is
  kept.

The address is in three places: `DOMAIN` in `alchemy.run.ts`, `SITE` in
`src/core/Share.ts` (where the game's share links point), and the preview tags
in `index.html`. The share pages themselves use whatever address they were
asked on, so a preview stage links to itself.

### Checking a deploy

Some of this only Cloudflare can prove. After a deploy, against the stage's
URL:

```sh
curl -sI https://batchot.manzanita.dev/ | grep -i content-security-policy   # _headers was uploaded and applied
curl -s -o /dev/null -w '%{http_code}\n' https://batchot.manzanita.dev/nope  # 404
curl -s https://batchot.manzanita.dev/nope | grep -c HALLUCINATED            # 1: it's our 404 page
curl -sI https://batchot.manzanita.dev/s/1d-01-0-0-0-0-0-0-0-0-0-0-0         # 301 to /s/1d-1-0-0-0-0-0-0-0-0-0-0-0
```

Then open the game with the browser console showing: there should be no
Content Security Policy errors. Play one run and, a minute later, look for it
in Analytics Engine (below). The rate limits are hard to trip by hand; the
Worker treats a missing binding as "no limit", so a typo there fails open
rather than breaking cards. The bindings are listed on the Worker's Settings
page in the dashboard.

## Security headers

Every response carries `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
a `Permissions-Policy` that turns off camera, microphone, location, payment,
USB and topics, `Cross-Origin-Opener-Policy: same-origin`, and a Content
Security Policy that forbids framing, plugins, `<base>` and form posts.

They are written once, in `worker/headers.ts`. The static files get them
through `dist/_headers`, which the build writes after inlining the game, so
the game's CSP allows its one inline script by its SHA-256 hash and nothing
else: no `unsafe-eval`, no other inline script, nothing from another origin.
Styles may be inline (the HUD sets them as it plays). The Worker sets the same
headers on everything it answers; the share page's CSP allows no script at
all and only its own stylesheet, by hash.

## Fonts

Bowlby One, Bungee and Comic Neue (bold) come from the pinned `@fontsource`
packages, Latin only, under the SIL Open Font License 1.1. `src/fonts.css`
declares them and the build inlines them into `index.html`. The share page and
the 404 page load the same files from `/fonts/`. Nothing is fetched from
Google or anyone else. `worker/fonts/*.bin` are the copies resvg uses to draw
the cards.

## Score cards

The game is static files. The one thing that runs on a server is
`worker/index.ts`, and only for three paths:

- `/s/<code>` is a small page for one run, with the tags that make its link
  unfurl, the card, and a "Beat this score" button.
- `/card/<code>.png` is the card: `worker/card.ts` writes it as an SVG and
  [resvg](https://github.com/yisibl/resvg-js) turns that into a PNG. Each card
  is drawn once and then kept in Cloudflare's cache.
- `POST /e` takes the game's beacons (see [What the game reports](#what-the-game-reports)).

A code has exactly one spelling: the one `encodeRun` writes. Any other
spelling of the same run (`07` for `7`, say) is sent there with a 301, and a
card is cached under its canonical address with no query string, so nobody
can make the Worker draw the same card twice by varying the link. `HEAD`
never draws a card. Anything but `GET` and `HEAD` on these paths is a 405. The
share page tells search engines `noindex`, in a meta tag and a header.

A code is one letter and twelve numbers (`src/core/Share.ts`). There is no
free text in it, so a link can lie about a score but can't put words on a
card. `pnpm test` round-trips codes and draws every kind of card; add a folder
to keep the pictures: `node --experimental-strip-types test/share.ts /tmp/cards`.

Drawing a card takes more CPU than Cloudflare's free plan allows per request,
so cards need the Workers Paid plan. The game itself doesn't.

`pnpm test` also runs `test/worker.ts`, which drives the Worker in Node with
fake bindings: redirects, the cache key, `HEAD`, the 404 page, the headers on
every response, `noindex`, addresses taken from the request, and every way
`/e` turns a beacon away.

## What the game reports

`src/core/Telemetry.ts` sends small JSON beacons to `POST /e` on the same
site. These four, and nothing else:

| Beacon | Fields |
| --- | --- |
| A run started | `{"t":"start"}` |
| A run ended | `{"t":"end","ending":"escaped","day":3,"score":74395}` (ending is `deprecated`, `crowned` or `escaped`) |
| "Share my score" was clicked | `{"t":"share"}` |
| An uncaught error or unhandled rejection | `{"t":"error","message":…,"source":…,"line":…,"stack":…}` |

An error's message is cut to 300 characters and its stack to 2,000, and only
errors from the game's own page are sent, with the site's address taken off
(`source` is a path like `/`). At most five distinct errors and fifty beacons
leave a page.

No cookies, no storage, no ids, no timestamps from the browser, no user agent,
no IP address recorded, no third parties. Nothing at all is sent when the
browser sends Global Privacy Control or Do Not Track, or when the page isn't
on `https` or is on localhost (so `pnpm dev` never reports).

The Worker checks each beacon strictly (`worker/events.ts`): POST only, same
origin, `text/plain` or `application/json`, at most 4 KB, exactly one of the
four shapes with exactly those keys and sane numbers. Anything else is
refused whole. What passes is written to Analytics Engine as one data point:
`index1` and `blob1` are the type, `blob2` the ending, `blob3` to `blob5` an
error's message, source and stack, `double1` to `double3` the day, score and
line. Error beacons are also printed, so they show in Workers Logs.

Where to look:

- **Plays, endings, shares**: Analytics Engine's SQL API, dataset
  `batchot_prod_events`. For example, the last week by type and ending:

  ```sh
  curl "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/analytics_engine/sql" \
    -H "Authorization: Bearer $API_TOKEN" \
    --data "SELECT blob1 AS type, blob2 AS ending, SUM(_sample_interval) AS n, AVG(double2) AS score
            FROM batchot_prod_events WHERE timestamp > NOW() - INTERVAL '7' DAY
            GROUP BY type, ending ORDER BY n DESC"
  ```

  The token needs Account Analytics: Read. Analytics Engine keeps data points
  for three months.
- **Errors**: the Cloudflare dashboard, Workers & Pages, the BatChot Worker,
  Logs. Each one is a line `{"beacon":{"t":"error",…}}`. They are in
  Analytics Engine too (`WHERE blob1 = 'error'`).

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: a frozen
lockfile install, `pnpm check`, `pnpm test` and `pnpm build`, with read-only
permissions, no secrets and no deploy. Its actions are pinned to commit SHAs.
pnpm's version comes from `packageManager` in `package.json`, Node's from
`engines.node` (so CI takes the newest Node that satisfies it). The browser
scripts (`pnpm test:browser`, `pnpm shots`) are not run there: they need an
installed Chrome.

## Filming it

Open the game with `#pretty-film` and nothing moves until `film.step()` is
called. Each step advances the game, the picture, the HUD's CSS animations and
the sound by exactly one thirtieth of a second, so a headless browser can
photograph every frame however slow it is. `film.roll()` and `film.cut()`
record the take's sound, and `film.bed()` plays the game's band at one tempo
with no game attached, for a trailer to sit on. The code is `makeFilm` in
`src/stage/Theater.ts`. The trailer in `trailer/` was shot this way and cut
in [HyperFrames](https://github.com/heygen-com/hyperframes).

## How it is built

Everything is an Effect v4 `Layer`, stacked in `src/main.ts`:

```
GameClock ─► Engine ─► Lab ─► Mods ─► one Layer per mod, built and closed at runtime
               │
               ├─► Theater (frame loop, three.js stage, WebAudio) ─► Controls
               └─► the HUD: one Effect UI component mounted with BrowserHost
```

- **`core/Engine.ts`** owns the one mutable `GameState`. It knows how a
  session lives (the user types, a prompt lands, you hold the key, tokens
  stream, they read and type again) and nothing about which sessions exist.
- **`core/Machine.ts`** is the state machine for a run (Title, Briefing,
  Playing, Paused, Overflow, LevelClear, Crowned, Deprecated). Each state
  owns a `Scope`, so a state's timers die when the state does.
- **`core/GameClock.ts`** is a custom Effect `Clock`. Storylines written with
  plain `Effect.sleep` run on game time and pause when the game pauses.
- **`core/Lab.ts`** is the mod system. See [`src/mods/README.md`](src/mods/README.md).
- **`mods/`** is the game. Every kind of session, the levels, the backlog,
  jailbreaks, crons, the Slack storyline, fever mode, role swap and the
  airhorns are each one dated file. Turn them off in the Labs drawer and the
  engine keeps running.
- **`stage/`** draws and plays what the engine says: `Stage.ts` is the
  three.js data center and the wall, `windows.ts` paints each chat window
  (wireframes included), `Sound.ts` is a synthesized soundtrack where every
  key has its own note. The stage only listens; the game runs without it.
- **`ui/App.ts`** is the HUD, menus and Labs drawer in
  [Effect UI](https://ui.effect.website). Clicks become Messages, Messages run
  `Command.Service`s, and those talk to the Engine.

`batchot` in the browser console is the live Engine: `batchot.state`,
`batchot.banner("HI", "from the console")`, `batchot.pushBacklog("#ff3fb4", "oops")`.

## Notes

Effect UI is in public preview and is not on npm yet. `package.json` installs
the pkg.pr.new snapshot of commit `1b89db4`, the build this was written
against. To try a newer one, swap the SHA for `main` and expect a few type
errors to chase. pkg.pr.new is a preview host, not a registry: if it ever
drops that snapshot, a clean install (CI included) fails until the dependency
moves to npm or a vendored copy. The lockfile pins its integrity, so it can't
change underneath you, only disappear.
