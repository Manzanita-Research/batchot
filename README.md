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
pnpm test       # a bot plays the engine and every mod, no browser needed
pnpm sim        # casual, average and skilled simulated players: where does each one die?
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

`pnpm build` writes the game to `dist/`: one `index.html` and the link-preview
image. `alchemy.run.ts` puts that on Cloudflare with
[Alchemy](https://alchemy.run) as a Worker that only serves static files.

```
pnpm run deploy           # the prod stage, at batchot.manzanita.dev
pnpm run deploy:preview   # your own stage, at a workers.dev URL
```

The address is in three places: `DOMAIN` in `alchemy.run.ts`, `SITE` in
`src/core/Share.ts` (where score links point), and the preview tags in
`index.html`.

## Score cards

The game is static files. The one thing that runs on a server is
`worker/index.ts`, and only for two paths:

- `/s/<code>` is a small page for one run, with the tags that make its link
  unfurl, the card, and a "Beat this score" button.
- `/card/<code>.png` is the card: `worker/card.ts` writes it as an SVG and
  [resvg](https://github.com/yisibl/resvg-js) turns that into a PNG. Each card
  is drawn once and then kept in Cloudflare's cache.

A code is one letter and twelve numbers (`src/core/Share.ts`). There is no
free text in it, so a link can lie about a score but can't put words on a
card. `pnpm test` round-trips codes and draws every kind of card; add a folder
to keep the pictures: `node --experimental-strip-types test/share.ts /tmp/cards`.

Drawing a card takes more CPU than Cloudflare's free plan allows per request,
so cards need the Workers Paid plan. The game itself doesn't.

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
errors to chase.
