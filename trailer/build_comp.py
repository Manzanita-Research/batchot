"""Write the trailer's HyperFrames composition from the edit below.

Every cut sits on a bar line of the 120 bpm bed (2 seconds a bar).
`at` is where in the take the shot starts.
"""
import json, sys

EDIT = json.load(open("/home/claude/film/edit.json"))
SHOTS = EDIT["shots"]      # [{id, take, start, dur, at, flash}]
CAPS = EDIT["captions"]    # [{id, text, start, end, where}]
RING = EDIT.get("ring")    # {x, y, w, h, start, end}

def shot(s):
    # The title screen makes no sound of its own once the music is taken out.
    sound = 'muted' if s["take"] == "title" else f'data-has-audio="true" data-volume="{s.get("volume", 0.8)}"'
    return (f'      <video id="{s["id"]}" class="clip shot" src="assets/{s["take"]}.mp4" playsinline {sound}\n'
            f'        data-start="{s["start"]}" data-duration="{s["dur"]}" data-media-start="{s["at"]}" data-track-index="0"></video>')

def cap(c):
    # The layout check reads text over footage as hidden text. It is on top; say so.
    shift = f' style="padding-left:{c["dx"]}px"' if c.get("dx") else ""
    return (f'      <div id="{c["id"]}" class="clip cap {c.get("where", "top")}" data-layout-allow-occlusion{shift} data-start="{c["start"]}" data-duration="{round(c["end"] - c["start"], 3)}" data-track-index="2">'
            f'<span data-layout-allow-occlusion>{c["text"]}</span></div>')

ring = ""
if RING:
    ring = (f'      <div id="ring" class="clip ring" data-start="{RING["start"]}" data-duration="{round(RING["end"] - RING["start"], 3)}" data-track-index="1"\n'
            f'        style="left:{RING["x"]}px; top:{RING["y"]}px; width:{RING["w"]}px; height:{RING["h"]}px"></div>')

flashes = [s["start"] for s in SHOTS if s.get("flash")]
total = EDIT["duration"]

html = f"""<!doctype html>
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      @font-face {{ font-family: "Bowlby One"; src: url("assets/fonts/bowlby-one-latin-400-normal.woff2") format("woff2"); font-weight: 400; font-display: block; }}
      @font-face {{ font-family: "Comic Neue"; src: url("assets/fonts/comic-neue-latin-700-normal.woff2") format("woff2"); font-weight: 700; font-display: block; }}
      :root {{
        --ink: #0b0218;
        --pink: #ff3fb4;
        --cyan: #27e0ff;
        --gold: #ffd84a;
      }}
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: var(--ink); }}
      #root {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; background: var(--ink); }}
      .clip {{ position: absolute; inset: 0; }}
      .shot {{ width: 1920px; height: 1080px; object-fit: cover; z-index: 1; }}

      /* Captions: the game's display face, loud enough to read on a phone with the sound off. */
      .cap {{ display: flex; justify-content: center; pointer-events: none; z-index: 3; }}
      .cap.top {{ inset: 148px 0 auto 0; }}
      .cap.low {{ inset: auto 0 64px 0; }}
      .cap span {{
        display: inline-block;
        font-family: "Bowlby One", sans-serif;
        font-size: 84px;
        line-height: 1;
        color: #fff;
        -webkit-text-stroke: 14px var(--ink);
        paint-order: stroke fill;
        text-shadow: 0 9px 0 var(--pink);
        transform: rotate(-2deg);
        white-space: nowrap;
      }}

      /* A marker for the one window the audience would otherwise miss. */
      .ring {{ inset: auto; z-index: 2; border: 8px solid var(--gold); border-radius: 26px; box-shadow: 0 0 0 6px var(--ink), 0 0 48px var(--gold); }}

      .flash {{ background: #fff; opacity: 0; pointer-events: none; z-index: 4; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="1920" data-height="1080" data-fps="30">
{chr(10).join(shot(s) for s in SHOTS)}
{ring}
{chr(10).join(cap(c) for c in CAPS)}
{chr(10).join(f'      <div id="flash-{i}" class="clip flash" data-start="{at}" data-duration="0.3" data-track-index="3"></div>' for i, at in enumerate(flashes))}
      <audio id="bed" src="assets/bed.wav" data-start="0" data-duration="{total}" data-volume="{EDIT.get('bedVolume', 0.7)}" data-track-index="4"></audio>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      const caps = {json.dumps([{"id": c["id"], "start": c["start"], "end": c["end"]} for c in CAPS])};
      for (const cap of caps) {{
        const el = "#" + cap.id + " span";
        tl.fromTo(el, {{ scale: 0.55, opacity: 0, y: 26 }}, {{ scale: 1, opacity: 1, y: 0, duration: 0.24, ease: "back.out(2.4)" }}, cap.start);
        tl.to(el, {{ scale: 0.9, opacity: 0, duration: 0.12, ease: "power2.in" }}, cap.end - 0.12);
      }}
      {json.dumps(flashes)}.forEach((at, i) => {{
        tl.fromTo("#flash-" + i, {{ opacity: 0.4 }}, {{ opacity: 0, duration: 0.26, ease: "power2.out" }}, at);
      }});
      {"" if not RING else f'''tl.fromTo("#ring", {{ scale: 1.9, opacity: 0 }}, {{ scale: 1, opacity: 1, duration: 0.35, ease: "back.out(1.6)" }}, {RING["start"]});
      for (let i = 0; i < {int((RING["end"] - RING["start"] - 0.5) / 0.5)}; i++) {{
        tl.to("#ring", {{ scale: 1.08, duration: 0.25, ease: "sine.inOut" }}, {RING["start"]} + 0.4 + i * 0.5);
        tl.to("#ring", {{ scale: 1, duration: 0.25, ease: "sine.inOut" }}, {RING["start"]} + 0.65 + i * 0.5);
      }}'''}
      // Hold the timeline open for the whole film.
      tl.to({{}}, {{ duration: 0.01 }}, {total} - 0.01);
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
"""
open("/home/claude/film/hf/trailer/index.html", "w").write(html)
print("wrote index.html,", len(SHOTS), "shots,", len(CAPS), "captions")
