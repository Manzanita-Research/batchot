"""Render the trailer's music bed with the game's own synth."""
import asyncio, json, base64, subprocess, sys
from playwright.async_api import async_playwright

CUES = [
  {"at": 0.0, "level": 6},
  {"at": 2.0, "level": 1},
  {"at": 4.0, "level": 2},
  {"at": 8.0, "level": 3},
  {"at": 12.0, "level": 4},
  {"at": 16.0, "level": 5},
  {"at": 20.0, "level": 7, "fever": True},
  {"at": 24.0, "level": 4, "fever": False},
  {"at": 27.9, "muted": True},
  {"at": 28.0, "playing": False},
  {"at": 32.9, "muted": False},
  {"at": 33.0, "stinger": "fanfare"},
]

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--disable-gpu"])
        page = await browser.new_page()
        page.on("pageerror", lambda e: print("[pageerror]", e))
        await page.goto("http://localhost:4173/index.html#pretty-film")
        await page.wait_for_timeout(1500)
        pcm = base64.b64decode(await page.evaluate(f"film.bed(36, 120, 45, 28, {json.dumps(CUES)})"))
        open("/home/claude/film/takes/bed.pcm", "wb").write(pcm)
        await browser.close()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", "/home/claude/film/takes/bed.pcm", "/home/claude/film/takes/bed.wav"], check=True)
    print("bed bytes", len(pcm))

asyncio.run(main())
