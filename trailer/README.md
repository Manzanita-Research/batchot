# The trailer

36 seconds, 1920x1080, 30 fps. Every picture is the real game, stepped one
frame at a time in film mode (see the main README). Nothing is mocked up.

- `specs/*.json`: one file per take. Where to fast-forward to, how the stand-in
  player behaves, how many frames to shoot.
- `film.py <take> specs/<take>.json`: shoots a take to `takes/<take>.mp4`,
  with its sound effects and no music.
- `bed.py`: the music. The game's own synth at 120 bpm, so every bar is two
  seconds and every cut can sit on a bar line.
- `edit.json`: the cut. Which take plays when, the captions, the flashes.
- `build_comp.py`: turns `edit.json` into the HyperFrames composition in
  `hyperframes/index.html`.
- `hyperframes/`: the composition. Put the takes and `bed.wav` in
  `hyperframes/assets/`, then `npx hyperframes render`.

The scripts expect the built game on `http://localhost:4173` (`pnpm build`,
then `npx vite preview --port 4173`) and were run from `/home/claude/film`;
change the paths at the top of each to move them.

`ff.js` is a robot that plays perfectly, used to fast-forward to a day.
`filmbot.js` is the player you see: late to notice things, a few keys at a time.
