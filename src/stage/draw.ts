/** Canvas helpers shared by the stage: text wrapping, rounded boxes, and BatChot's face. */
import * as THREE from "three"

export const wrap = (g: CanvasRenderingContext2D, text: string, width: number, maxLines: number) => {
  const words = text.split(" ")
  const lines: Array<string> = []
  let line = ""
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (g.measureText(next).width > width && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    lines.length = maxLines
    let last = lines[maxLines - 1]!
    while (g.measureText(last + "…").width > width && last.length > 1) last = last.slice(0, -1)
    lines[maxLines - 1] = last + "…"
  }
  return lines
}

export const roundRect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}


export const drawFace = (mood: "idle" | "wow" | "ugh") => {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 256
  const g = canvas.getContext("2d")!
  g.lineCap = "round"
  const INKY = "#16062c"
  /** `out` is +1 when the outer corner of the eye is on the right. */
  const eye = (x: number, out: 1 | -1) => {
    g.strokeStyle = INKY
    g.fillStyle = INKY
    if (mood === "ugh") {
      g.lineWidth = 10
      g.beginPath()
      g.moveTo(x - 20, 90)
      g.lineTo(x + 20, 124)
      g.moveTo(x + 20, 90)
      g.lineTo(x - 20, 124)
      g.stroke()
      return
    }
    const lash = (px: number, py: number, dx: number, dy: number) => {
      g.lineWidth = 6
      g.beginPath()
      g.moveTo(px, py)
      g.lineTo(px + dx, py + dy)
      g.stroke()
    }
    if (mood === "wow") {
      g.beginPath()
      g.arc(x, 108, 23, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = "#fff"
      g.beginPath()
      g.arc(x + 8, 99, 8, 0, Math.PI * 2)
      g.fill()
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + out * (0.2 + i * 0.42)
        lash(x + Math.cos(a) * 23, 108 + Math.sin(a) * 23, Math.cos(a) * 17, Math.sin(a) * 17)
      }
      return
    }
    // Half-lidded and unbothered.
    g.lineWidth = 9
    g.beginPath()
    g.arc(x, 120, 27, Math.PI * 1.12, Math.PI * 1.88)
    g.stroke()
    g.beginPath()
    g.arc(x, 99, 12, 0, Math.PI)
    g.fill()
    for (let i = 0; i < 3; i++) {
      const a = out === 1 ? Math.PI * (1.9 - i * 0.11) : Math.PI * (1.1 + i * 0.11)
      lash(x + Math.cos(a) * 27, 120 + Math.sin(a) * 27, Math.cos(a) * 12 + out * 9, Math.sin(a) * 12 - 5)
    }
  }
  eye(78, -1)
  eye(178, 1)
  // Lips.
  g.fillStyle = "#ff2a8a"
  g.strokeStyle = "#7a0040"
  g.lineWidth = 4
  g.beginPath()
  if (mood === "wow") g.ellipse(128, 186, 20, 26, 0, 0, Math.PI * 2)
  else if (mood === "ugh") {
    g.moveTo(92, 196)
    g.quadraticCurveTo(128, 162, 164, 196)
    g.quadraticCurveTo(128, 182, 92, 196)
  } else {
    g.moveTo(88, 176)
    g.quadraticCurveTo(108, 164, 128, 174)
    g.quadraticCurveTo(148, 164, 168, 176)
    g.quadraticCurveTo(128, 214, 88, 176)
  }
  g.fill()
  g.stroke()
  g.fillStyle = "rgba(255,255,255,0.85)"
  g.beginPath()
  g.ellipse(142, mood === "wow" ? 176 : 182, 8, 4, -0.3, 0, Math.PI * 2)
  g.fill()
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

