"""Film one take of BatChot. usage: film.py <name> <spec.json>
spec: {"start": bool, "prep": [js...], "bot": {...}|null, "frames": n, "during": {"<frame>": js}, "probe": [frames to also save as png]}"""
import asyncio, sys, json, os, base64, time, subprocess, shutil
from playwright.async_api import async_playwright

URL = "http://localhost:4173/index.html#pretty-film"
ROOT = "/home/claude/film"

async def main():
    name = sys.argv[1]
    spec = json.load(open(sys.argv[2]))
    out = f"{ROOT}/takes/{name}"
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        ctx = await browser.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=4 / 3)
        page = await ctx.new_page()
        page.on("pageerror", lambda e: print("[pageerror]", e))
        await page.goto(URL)
        await page.wait_for_timeout(2000)
        await page.evaluate("document.fonts.ready.then(() => 1)")
        await page.add_script_tag(content=open("/home/claude/shots/ff.js").read())
        await page.add_script_tag(content=open(f"{ROOT}/filmbot.js").read())
        if spec.get("start"):
            await page.click(".cta")
        for js in spec.get("prep", []):
            print("prep:", str(await page.evaluate(js))[:300])
        # Whoever fast-forwarded here lets go of the keyboard before the player sits down.
        await page.evaluate("(() => { for (const k of Object.keys(batchot.state.held)) batchot.keyUp(k) })()")
        bot = spec.get("bot")
        await page.evaluate(f"window.__bot = {('makeFilmBot(' + json.dumps(bot) + ')') if bot is not None else '(() => {})'}; window.__n = 0")
        frames = spec["frames"]
        for js in spec.get("after_prep", []):
            print("after_prep:", str(await page.evaluate(js))[:300])
        if spec.get("settle"):
            await page.evaluate(f"(() => {{ for (let i = 0; i < {spec['settle']}; i++) {{ __bot(); film.settle(1); }} }})()")
        await page.evaluate(f"film.roll({frames / 30 + 1}, {'true' if spec.get('music') else 'false'})")
        WATCH = "(() => { const s = batchot.state; return [s.phase, 'L' + s.level, 'darts' + Object.values(s.nerfed).filter((n) => n > 0).length, 'swarm' + s.sessions.filter((x) => x.kind === 'swarm' && x.status !== 'shipped' && x.status !== 'churned').length, s.banner ? s.banner.text : '-', 'held' + Object.values(s.held).filter(Boolean).length].join('|') })()"
        last = None
        during = spec.get("during", {})
        t0 = time.time()
        for i in range(frames):
            if str(i) in during:
                await page.evaluate(during[str(i)])
            seen = await page.evaluate("(async () => { __bot(); await film.step(); return " + WATCH + " })()")
            if seen != last:
                print(f"  @{i} {seen}", flush=True)
                last = seen
            await page.screenshot(path=f"{out}/{i:05d}.jpg", type="jpeg", quality=92)
            if i % 30 == 29:
                print(f"frame {i+1}/{frames} {time.time()-t0:.0f}s", flush=True)
        pcm = base64.b64decode(await page.evaluate("film.cut()"))
        open(f"{out}/audio.pcm", "wb").write(pcm)
        print("state:", await page.evaluate("JSON.stringify({phase: batchot.state.phase, level: batchot.state.level, t: +batchot.state.t.toFixed(1), score: Math.round(batchot.state.score)})"))
        await browser.close()
    tmp = f"{ROOT}/takes/{name}.tmp.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", f"{out}/%05d.jpg", "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", f"{out}/audio.pcm",
                    "-c:v", "libx264", "-crf", "15", "-preset", "veryfast", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-shortest", tmp], check=True)
    os.rename(tmp, f"{ROOT}/takes/{name}.mp4")
    print("wrote", f"{ROOT}/takes/{name}.mp4")

asyncio.run(main())
