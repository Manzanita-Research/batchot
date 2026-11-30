/**
 * The data center. A three.js scene that draws whatever the Engine's state
 * says, and reacts to the Engine's events with light, shake and glitter.
 * It never changes the game; switch it off and the game still plays.
 *
 * The centerpiece is the wall: one screen per key, laid out like the
 * keyboard, each showing one user's chat. BatChot floats below it and
 * fires a beam of tokens at every screen you are holding.
 */
import * as THREE from "three"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"
import { RenderPass } from "three/addons/postprocessing/RenderPass.js"
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import type { Fx, GameEvent, GameState, Session } from "../core/Model.ts"
import { ghostKeys, KEY_BY_ID, KEYS, mirrorKey, TIERS } from "../core/Model.ts"
import { drawFace } from "./draw.ts"
import { capLabel } from "./labels.ts"
import { motion } from "./motion.ts"
import { beatEvery, borderGlow, DIAL_HZ, FLASH_GAP, flashEnvelope, type Look, MAX_HZ, throb, wave } from "./pulse.ts"
import { DIAL_FRAG, FINISH, FLOOR_FRAG, FUSE_FRAG, PORTAL_FRAG, RACK_FRAG, RACK_VERT, SPARK_FRAG, SPARK_VERT, WORLD_VERT } from "./shaders.ts"
import { capRect, cronClock, drawWindow, patienceLeft, replyProgress, signature, WINDOW_H, WINDOW_W } from "./windows.ts"

const INK = 0x0b0218
const HIGHWAY_LENGTH = 62
const PALETTE = [0x27e0ff, 0xb4ff39, 0xffb21f, 0xff3fb4].map((hex) => new THREE.Color(hex))
const RED = new THREE.Color(0xff2a4d)
const LIME = new THREE.Color(0xb4ff39)

// The wall. Screens sit on a keyboard grid, staggered row by row like the real thing.
const PITCH_X = 1.4
const PITCH_Y = 1.12
const SCREEN_W = 1.22
const BORDER = 0.07
const SCREEN_H = SCREEN_W * (WINDOW_H / WINDOW_W)
const STAGGER = [0, 0.3, 0.8, 0, 0]
const WALL_Z = 0
const BEAMS = 22
const ORANGE = new THREE.Color(0xff7a1a)
const PROBE = new THREE.Color(0xff5fe0)

const keyPosition = (id: string) => {
  const key = KEY_BY_ID[id]!
  return new THREE.Vector3((key.col + STAGGER[key.row]! - 5.3) * PITCH_X, 4.7 - key.row * PITCH_Y, WALL_Z)
}

const ease = (x: number) => x * x * (3 - 2 * x)
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

interface Screen {
  readonly key: string
  readonly at: THREE.Vector3
  readonly group: THREE.Group
  readonly face: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  /** The border. Burns down as the user's patience does. */
  readonly fuse: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  /** Fills the key cap while you hold it. */
  readonly fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  /** A cron job's clock. */
  readonly dial: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  readonly canvas: HTMLCanvasElement
  readonly texture: THREE.CanvasTexture
  drawn: string
  /** 0 when off the wall, 1 when fully on. */
  shown: number
  pop: number
  pressed: number
  /** How far the border's throb has got, in cycles. */
  cycles: number
  /** Online, as opposed to a ghost of a key to come. */
  pickable: boolean
  /** The CEO's foam dart, and when it was fired. */
  readonly dart: THREE.Group
  dartAt: number
}

export class Stage {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400)
  private readonly composer: EffectComposer
  private readonly bloom: UnrealBloomPass
  private readonly finish: ShaderPass
  private readonly world = new THREE.Group()
  private readonly floor: THREE.ShaderMaterial
  private readonly racks: THREE.ShaderMaterial
  private readonly portal: THREE.ShaderMaterial
  private readonly rackGroup = new THREE.Group()
  private readonly lights: THREE.InstancedMesh
  private readonly screens = new Map<string, Screen>()
  private readonly beams: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>> = []
  private readonly probe = new THREE.Group()
  private readonly probeScan: THREE.Mesh
  /** Where bootleg tokens go. */
  private readonly offsite = new THREE.Vector3(0, 8, -46)
  private readonly avatar = new THREE.Group()
  private readonly avatarGem: THREE.Mesh
  private readonly avatarFace: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private readonly faces: Record<"idle" | "wow" | "ugh", THREE.Texture>
  private readonly halo: THREE.Points
  private readonly sparks: THREE.Points
  private readonly sparkData: Array<{ life: number; max: number; vx: number; vy: number; vz: number; gravity: number }> = []
  private sparkCursor = 0

  private time = 0
  private scroll = 0
  private beatPulse = 0
  private shake = 0
  private flashAmount = 0
  /** When the last full-screen flash went off. */
  private flashAt = -Infinity
  /** A clock for idle animation, like rack lights blinking. It stops while reduced motion is on. */
  private livelyTime = 0
  private tintTarget = 0
  private mood: "idle" | "wow" | "ugh" = "idle"
  private moodUntil = 0
  private phaseAt = 0
  private lastPhase = ""
  private readonly camPos = new THREE.Vector3(0, 3.4, 9)
  private readonly camLook = new THREE.Vector3(0, 3.4, 0)
  private readonly tmpPos = new THREE.Vector3()
  private readonly tmpLook = new THREE.Vector3()
  private readonly dummy = new THREE.Object3D()
  /** Where the camera is framing: the middle of the keys that are online. */
  private readonly frameAt = new THREE.Vector3(0, 3.5, WALL_Z)
  private frameW = 8
  private frameH = 3
  /** Where every screen goes, worked out again only when the keys on the wall change. */
  private places = new Map<string, THREE.Vector3>()
  private placesFor = ""
  private readonly raycaster = new THREE.Raycaster()
  private readonly up = new THREE.Vector3(0, 1, 0)
  private width = 1
  private height = 1
  /** The pixel ratio we are drawing at. Follows the screen when the window moves to another one, or zooms. */
  private ratio = 0
  /** 0 is everything on. Each step up trades looks for frame rate. */
  private quality = 0
  /** This window's frame times, for judging whether the machine is keeping up. */
  private readonly samples: Array<number> = []
  private sampled = 0
  /** Windows in a row with time to spare, and how many it takes to try more looks again. */
  private easy = 0
  private easyNeeded = 3
  private raisedAt = -Infinity
  private readonly adaptive = !location.hash.includes("pretty")
  /** The graphics card took the picture away. Nothing draws until it hands it back. */
  private lost = false
  private readonly tag: HTMLCanvasElement
  private readonly tagTexture: THREE.CanvasTexture

  /** `watch` hears when the WebGL context is lost (true) and when it comes back (false). */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly watch?: (lost: boolean) => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.scene.background = new THREE.Color(INK)
    this.scene.add(this.world)

    this.reflections()

    const fog = new THREE.Color(INK)

    // Floor.
    this.floor = new THREE.ShaderMaterial({
      uniforms: {
        uScroll: { value: 0 },
        uPulse: { value: 0 },
        uPower: { value: 1 },
        uA: { value: new THREE.Color(0xff3fb4) },
        uB: { value: new THREE.Color(0x27e0ff) },
        uFog: { value: fog }
      },
      vertexShader: WORLD_VERT,
      fragmentShader: FLOOR_FRAG
    })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 260), this.floor)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, -0.05, -90)
    this.world.add(floor)

    // Server racks, two rows a side, rolling toward the camera forever.
    this.racks = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBeat: { value: 0 },
        uPower: { value: 1 },
        uDanger: { value: 0 },
        uTint: { value: new THREE.Color(0xffffff) },
        uFog: { value: fog }
      },
      vertexShader: RACK_VERT,
      fragmentShader: RACK_FRAG
    })
    const perRow = 46
    const rackGeometry = new THREE.BoxGeometry(1.5, 5.2, 2.4)
    const rackMesh = new THREE.InstancedMesh(rackGeometry, this.racks, perRow * 4)
    const seeds = new Float32Array(perRow * 4)
    let index = 0
    for (const [x, y, scale] of [[-9, 2.6, 1], [9, 2.6, 1], [-12.5, 3.6, 1.4], [12.5, 3.6, 1.4]] as const) {
      for (let i = 0; i < perRow; i++) {
        this.dummy.position.set(x, y, 12 - i * 3.2)
        this.dummy.scale.set(1, scale, 1)
        this.dummy.rotation.set(0, 0, 0)
        this.dummy.updateMatrix()
        rackMesh.setMatrixAt(index, this.dummy.matrix)
        seeds[index] = Math.random() * 100
        index++
      }
    }
    rackGeometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1))
    rackMesh.frustumCulled = false
    this.rackGroup.add(rackMesh)

    // Ceiling light bars.
    const barCount = 24
    this.lights = new THREE.InstancedMesh(
      new THREE.BoxGeometry(14, 0.08, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      barCount
    )
    for (let i = 0; i < barCount; i++) {
      this.dummy.position.set(0, 8.2, 12 - i * 6.4)
      this.dummy.scale.set(1, 1, 1)
      this.dummy.updateMatrix()
      this.lights.setMatrixAt(i, this.dummy.matrix)
      this.lights.setColorAt(i, new THREE.Color(i % 2 ? 0xff3fb4 : 0x27e0ff).multiplyScalar(1.8))
    }
    this.lights.frustumCulled = false
    this.rackGroup.add(this.lights)
    this.world.add(this.rackGroup)

    // The far end: where the users come from.
    this.portal = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uA: { value: new THREE.Color(0xff3fb4).multiplyScalar(0.55) },
        uB: { value: new THREE.Color(0x7a2bff).multiplyScalar(0.55) }
      },
      vertexShader: WORLD_VERT,
      fragmentShader: PORTAL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), this.portal)
    portal.position.set(0, 7, -HIGHWAY_LENGTH - 16)
    this.world.add(portal)

    // The wall of chats: one screen per key.
    const faceGeometry = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H)
    const fuseGeometry = new THREE.PlaneGeometry(SCREEN_W + BORDER * 2, SCREEN_H + BORDER * 2)
    // Unit square with its origin on the bottom edge, so scaling y fills it upward.
    const fillGeometry = new THREE.PlaneGeometry(1, 1)
    fillGeometry.translate(0, 0.5, 0)
    const dialGeometry = new THREE.PlaneGeometry(1, 1)
    // A foam dart: orange body along z, blue suction cup on the end that sticks.
    const dartBody = new THREE.CylinderGeometry(0.05, 0.05, 0.46, 10)
    dartBody.rotateX(Math.PI / 2)
    const dartTip = new THREE.CylinderGeometry(0.085, 0.06, 0.07, 12)
    dartTip.rotateX(Math.PI / 2)
    const dartFoam = new THREE.MeshBasicMaterial({ color: ORANGE.clone().multiplyScalar(1.3) })
    const dartRubber = new THREE.MeshBasicMaterial({ color: 0x2a8cff })
    for (const key of KEYS) {
      const canvas = document.createElement("canvas")
      canvas.width = WINDOW_W
      canvas.height = WINDOW_H
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      const group = new THREE.Group()
      const fuse = new THREE.Mesh(
        fuseGeometry,
        new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: new THREE.Color(0x000000) },
            uFill: { value: 1 },
            uAspect: { value: (SCREEN_W + BORDER * 2) / (SCREEN_H + BORDER * 2) }
          },
          vertexShader: WORLD_VERT,
          fragmentShader: FUSE_FRAG
        })
      )
      const fill = new THREE.Mesh(
        fillGeometry,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
      )
      const dial = new THREE.Mesh(
        dialGeometry,
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color(0xffd84a) }, uFill: { value: 0 } },
          vertexShader: WORLD_VERT,
          fragmentShader: DIAL_FRAG,
          transparent: true,
          depthWrite: false
        })
      )
      const face = new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }))
      fuse.position.z = -0.02
      fill.position.z = 0.012
      dial.position.set(-SCREEN_W * 0.17, -SCREEN_H * 0.17, 0.012)
      dial.scale.setScalar(SCREEN_H * 0.5)
      fill.visible = dial.visible = false
      face.userData["key"] = key.id
      const dart = new THREE.Group()
      dart.add(new THREE.Mesh(dartBody, dartFoam), new THREE.Mesh(dartTip, dartRubber))
      dart.children[1]!.position.z = -0.24
      dart.position.set((Math.random() - 0.5) * 0.4, (Math.random() - 0.3) * 0.3, 0.26)
      dart.rotation.set(0.25 + Math.random() * 0.2, (Math.random() - 0.5) * 0.5, 0)
      dart.visible = false
      group.add(fuse, face, fill, dial, dart)
      const at = keyPosition(key.id)
      group.position.copy(at)
      group.visible = false
      this.world.add(group)
      this.screens.set(key.id, { key: key.id, at, group, face, fuse, fill, dial, canvas, texture, drawn: "", shown: 0, pop: 0, pressed: 0, cycles: 0, pickable: false, dart, dartAt: -1 })
    }

    // Token beams, from her to whatever you are holding.
    const beamGeometry = new THREE.CylinderGeometry(0.022, 0.05, 1, 6, 1, true)
    beamGeometry.translate(0, 0.5, 0)
    for (let i = 0; i < BEAMS; i++) {
      const beam = new THREE.Mesh(
        beamGeometry,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })
      )
      beam.visible = false
      this.world.add(beam)
      this.beams.push(beam)
    }

    // The evaluators' scanner: a pink frame that sits on whichever window they are watching.
    const probeFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(SCREEN_W + 0.34, SCREEN_H + 0.34)),
      new THREE.LineBasicMaterial({ color: PROBE.clone().multiplyScalar(2.2) })
    )
    this.probeScan = new THREE.Mesh(
      new THREE.PlaneGeometry(SCREEN_W + 0.3, 0.05),
      new THREE.MeshBasicMaterial({ color: PROBE.clone().multiplyScalar(2), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
    )
    this.tag = document.createElement("canvas")
    this.tag.width = 256
    this.tag.height = 64
    this.tagTexture = new THREE.CanvasTexture(this.tag)
    this.tagTexture.colorSpace = THREE.SRGBColorSpace
    this.paintTag()
    const probeTag = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.155), new THREE.MeshBasicMaterial({ map: this.tagTexture, toneMapped: false }))
    probeTag.position.set(-(SCREEN_W + 0.34) / 2 + 0.31, (SCREEN_H + 0.34) / 2 + 0.08, 0)
    this.probe.add(probeFrame, this.probeScan, probeTag)
    this.probe.position.z = WALL_Z + 0.05
    this.probe.visible = false
    this.world.add(this.probe)

    // BatChot herself: a rhinestone with lashes.
    this.faces = { idle: drawFace("idle"), wow: drawFace("wow"), ugh: drawFace("ugh") }
    this.avatarGem = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff62c4,
        metalness: 0.2,
        roughness: 0.3,
        flatShading: true,
        envMapIntensity: 0.5,
        emissive: 0xff2aa0,
        emissiveIntensity: 0.14
      })
    )
    this.avatarFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({ map: this.faces.idle, transparent: true, depthTest: false })
    )
    this.avatarFace.renderOrder = 8
    const haloCount = 44
    const haloPositions = new Float32Array(haloCount * 3)
    const haloColors = new Float32Array(haloCount * 4)
    const haloSizes = new Float32Array(haloCount)
    for (let i = 0; i < haloCount; i++) {
      const a = (i / haloCount) * Math.PI * 2
      const r = 1.75 + Math.sin(i * 7.1) * 0.12
      haloPositions.set([Math.cos(a) * r, Math.sin(i * 3.3) * 0.16, Math.sin(a) * r], i * 3)
      const c = PALETTE[i % 4]!
      haloColors.set([c.r, c.g, c.b, 1], i * 4)
      haloSizes[i] = 0.1 + (i % 3) * 0.05
    }
    const haloGeometry = new THREE.BufferGeometry()
    haloGeometry.setAttribute("position", new THREE.BufferAttribute(haloPositions, 3))
    haloGeometry.setAttribute("aColor", new THREE.BufferAttribute(haloColors, 4))
    haloGeometry.setAttribute("aSize", new THREE.BufferAttribute(haloSizes, 1))
    const sparkMaterial = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
    this.halo = new THREE.Points(haloGeometry, sparkMaterial)
    this.halo.rotation.x = 0.35
    this.avatar.add(this.avatarGem, this.avatarFace, this.halo)
    this.world.add(this.avatar)
    // She is the only lit thing in the room, so these lights are all hers.
    const key = new THREE.DirectionalLight(0xffffff, 1.25)
    key.position.set(3, 6, 7)
    const fill = new THREE.DirectionalLight(0x27e0ff, 0.9)
    fill.position.set(-6, 1, -2)
    this.world.add(key, fill, new THREE.AmbientLight(0xa050c0, 0.75))

    // Glitter.
    const sparkCount = 900
    const sparkGeometry = new THREE.BufferGeometry()
    sparkGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(sparkCount * 3), 3))
    sparkGeometry.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(sparkCount * 4), 4))
    sparkGeometry.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(sparkCount), 1))
    this.sparks = new THREE.Points(sparkGeometry, sparkMaterial)
    this.sparks.frustumCulled = false
    this.sparks.renderOrder = 9
    for (let i = 0; i < sparkCount; i++) this.sparkData.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, gravity: 0 })
    this.world.add(this.sparks)

    // Lens.
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.7, 0.92)
    this.composer.addPass(this.bloom)
    this.finish = new ShaderPass(FINISH)
    this.composer.addPass(this.finish)
    this.composer.addPass(new OutputPass())

    // A finger on the picture is always a finger on a key, never a pan or a zoom.
    canvas.style.touchAction = "none"
    canvas.style.setProperty("-webkit-touch-callout", "none")
    canvas.style.setProperty("-webkit-user-select", "none")
    // After three.js's own listeners, so it has its state back before we use it.
    canvas.addEventListener("webglcontextlost", this.onLost)
    canvas.addEventListener("webglcontextrestored", this.onRestored)
    // Windows painted before the web fonts arrived are in the fallback font. Paint them again.
    document.fonts?.addEventListener("loadingdone", this.refont)
    void document.fonts?.ready.then(this.refont)

    this.resize()
  }

  /** The room's reflections are rendered once, into a texture on the graphics card. */
  private reflections() {
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment?.dispose()
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
  }

  private paintTag() {
    const tg = this.tag.getContext("2d")!
    tg.fillStyle = "#ff5fe0"
    tg.fillRect(0, 0, 256, 64)
    tg.fillStyle = "#16062c"
    tg.font = "34px \"Bungee\", \"Arial Black\", sans-serif"
    tg.textBaseline = "middle"
    tg.fillText("🔬 EVAL", 14, 34)
    this.tagTexture.needsUpdate = true
  }

  private readonly refont = () => {
    for (const screen of this.screens.values()) screen.drawn = ""
    this.paintTag()
  }

  private readonly onLost = (event: Event) => {
    event.preventDefault()
    this.lost = true
    this.watch?.(true)
  }

  private readonly onRestored = () => {
    // Three.js uploads the meshes, shaders and textures again by itself. The reflections were
    // rendered rather than uploaded, so render them again, and repaint every window to be safe.
    this.lost = false
    this.reflections()
    this.refont()
    this.ratio = 0
    this.watch?.(false)
  }

  /** Whether the picture is gone until the graphics card gives the context back. */
  get contextLost() {
    return this.lost
  }

  private pixelRatio() {
    const full = Math.min(window.devicePixelRatio || 1, 1.5)
    return this.quality === 0 ? full : this.quality === 3 ? Math.min(full, 0.75) : Math.min(full, 1)
  }

  resize() {
    const ratio = this.pixelRatio()
    if (ratio !== this.ratio) {
      this.ratio = ratio
      this.renderer.setPixelRatio(ratio)
      this.composer.setPixelRatio(ratio)
      this.width = 0
    }
    this.bloom.enabled = this.quality < 2
    const width = Math.max(1, this.canvas.clientWidth)
    const height = Math.max(1, this.canvas.clientHeight)
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  /** Which key's screen is under this point of the page, if any. For fingers and mice. */
  pick(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect()
    const point = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(point, this.camera)
    const faces = [...this.screens.values()].filter((screen) => screen.group.visible && screen.pickable).map((screen) => screen.face)
    const hit = this.raycaster.intersectObjects(faces, false)[0]
    return hit ? (hit.object.userData["key"] as string) : null
  }

  // ------------------------------------------------------------ reactions

  private colorOf(session: Session) {
    return new THREE.Color(session.color)
  }

  onEvent(event: GameEvent, s: GameState) {
    switch (event._tag) {
      case "Beat":
        // On every beat up to twice a second; past that, every other beat. Never with reduced motion.
        if (!motion.reduced && event.beat % beatEvery(s.def?.bpm ?? 120) === 0) this.beatPulse = 1
        return
      case "KeyDown": {
        const screen = this.screens.get(event.key)
        if (screen) screen.pressed = 1
        return
      }
      case "KeyUp": {
        const screen = this.screens.get(event.key)
        if (screen) screen.pressed = 0
        return
      }
      case "KeysUnlocked":
        for (const key of event.keys) {
          const screen = this.screens.get(key)
          if (!screen) continue
          screen.pop = 1
          this.burst(screen.at.x, screen.at.y, screen.at.z + 0.2, PALETTE[0]!, 14, 4)
        }
        return
      case "PromptArrived": {
        const screen = this.screens.get(event.session.key)
        if (screen) screen.pop = 1
        return
      }
      case "ReplyStarted": {
        const at = this.screens.get(event.session.key)?.at
        if (at) this.burst(at.x, at.y, at.z + 0.2, this.colorOf(event.session), event.grade === "instant" ? 22 : 9, event.grade === "instant" ? 5 : 3)
        if (event.grade === "instant") this.setMood("wow", 0.3)
        return
      }
      case "ReplyDone": {
        const at = this.screens.get(event.session.key)?.at
        if (at) this.burst(at.x, at.y, at.z + 0.2, this.colorOf(event.session), 14, 4)
        return
      }
      case "SessionShipped": {
        const screen = this.screens.get(event.session.key)
        if (!screen) return
        screen.pop = 1
        this.burst(screen.at.x, screen.at.y, screen.at.z + 0.2, LIME, 34, 6)
        return
      }
      case "SessionChurned":
      case "Hallucinated":
        this.setMood("ugh", 0.6)
        this.shake = Math.max(this.shake, 0.18)
        return
      case "TrapHit": {
        this.setMood("ugh", 1)
        const at = this.screens.get(event.session.key)?.at
        if (at) this.burst(at.x, at.y, at.z + 0.2, RED, 40, 7)
        return
      }
      case "DartFired": {
        const screen = this.screens.get(event.key)
        if (!screen) return
        screen.dartAt = this.time
        this.shake = Math.max(this.shake, 0.2)
        return
      }
      case "DartShaken": {
        const screen = this.screens.get(event.key)
        if (screen) screen.pop = 0.7
        return
      }
      case "DartCleared": {
        const screen = this.screens.get(event.key)
        if (!screen) return
        screen.dartAt = -1
        this.burst(screen.at.x, screen.at.y, screen.at.z + 0.3, ORANGE, 18, 5)
        return
      }
      case "Mashed": {
        this.shake = Math.max(this.shake, 0.22)
        const keys = s.keys
        const at = this.screens.get(keys[Math.floor(Math.random() * keys.length)] ?? "d")?.at
        if (at) this.burst(at.x, at.y, at.z + 0.2, RED, 8, 5)
        return
      }
      case "OverflowCleared":
        this.confetti(160)
        return
      case "Crowned":
        this.confetti(320)
        this.setMood("wow", 4)
        return
      case "Fx":
        return this.onFx(event.fx)
    }
  }

  private onFx(fx: Fx) {
    switch (fx.kind) {
      case "shake":
        this.shake = Math.max(this.shake, fx.amount)
        return
      case "flash":
        // It covers the whole screen, so it stays faint, and a burst of them is one flash every half second.
        if (motion.reduced || this.time - this.flashAt < FLASH_GAP) return
        this.finish.uniforms["uFlash"]!.value.set(fx.color)
        this.flashAt = this.time
        return
      case "confetti":
        return this.confetti(fx.count)
      case "tint":
        if (fx.color) this.finish.uniforms["uTint"]!.value.set(fx.color)
        this.tintTarget = fx.color ? 0.5 : 0
        return
    }
  }

  private setMood(mood: "idle" | "wow" | "ugh", seconds: number) {
    this.mood = mood
    this.moodUntil = this.time + seconds
    this.avatarFace.material.map = this.faces[mood]
  }

  private burst(x: number, y: number, z: number, color: THREE.Color, count: number, speed: number) {
    const positions = this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute
    const colors = this.sparks.geometry.getAttribute("aColor") as THREE.BufferAttribute
    const sizes = this.sparks.geometry.getAttribute("aSize") as THREE.BufferAttribute
    for (let i = 0; i < count; i++) {
      const k = this.sparkCursor = (this.sparkCursor + 1) % this.sparkData.length
      const a = Math.random() * Math.PI * 2
      const up = 0.4 + Math.random()
      const data = this.sparkData[k]!
      data.vx = Math.cos(a) * speed * Math.random()
      data.vz = Math.sin(a) * speed * Math.random() * 0.6
      data.vy = up * speed
      data.gravity = 14
      data.max = data.life = 0.5 + Math.random() * 0.5
      positions.setXYZ(k, x, y, z)
      colors.setXYZW(k, color.r, color.g, color.b, 1)
      sizes.setX(k, 0.12 + Math.random() * 0.16)
    }
  }

  private confetti(count: number) {
    const positions = this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute
    const colors = this.sparks.geometry.getAttribute("aColor") as THREE.BufferAttribute
    const sizes = this.sparks.geometry.getAttribute("aSize") as THREE.BufferAttribute
    for (let i = 0; i < Math.min(count, 320); i++) {
      const k = this.sparkCursor = (this.sparkCursor + 1) % this.sparkData.length
      const data = this.sparkData[k]!
      const color = i % 5 === 0 ? new THREE.Color(0xffffff) : PALETTE[i % 4]!
      data.vx = (Math.random() - 0.5) * 5
      data.vz = (Math.random() - 0.5) * 3
      data.vy = -1 - Math.random() * 3
      data.gravity = 2.5
      data.max = data.life = 1.6 + Math.random() * 1.4
      positions.setXYZ(k, this.frameAt.x + (Math.random() - 0.5) * 18, 6.5 + Math.random() * 3, 3 - Math.random() * 5)
      colors.setXYZW(k, color.r, color.g, color.b, 1)
      sizes.setX(k, 0.16 + Math.random() * 0.22)
    }
  }


  /**
   * Every two seconds, look at the typical frame time. Below about 26 frames a
   * second, give up some glow to get them back. With plenty to spare for a
   * while, try some glow again. If that keeps tipping it over, wait longer
   * before the next try, so it doesn't see-saw.
   *
   * A screen that only shows 30 frames a second never looks like it has time to
   * spare, but it is never stepped down either unless it falls under 26.
   */
  private tune(dt: number) {
    if (!this.adaptive) return
    this.samples.push(dt)
    this.sampled += dt
    if (this.sampled < 2) return
    const sorted = this.samples.sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0
    this.samples.length = 0
    this.sampled = 0
    if (median > 1 / 26 && this.quality < 3) {
      if (this.time - this.raisedAt < 10) this.easyNeeded = Math.min(60, this.easyNeeded * 2)
      this.quality += 1
      this.easy = 0
    } else if (median < 1 / 50 && this.quality > 0) {
      this.easy += 1
      if (this.easy < this.easyNeeded) return
      this.quality -= 1
      this.easy = 0
      this.raisedAt = this.time
    } else this.easy = 0
  }

  // --------------------------------------------------------------- frames

  render(s: GameState, dt: number) {
    if (this.lost) return
    // Hidden tabs and the first frame back can hand us a huge dt. Those say nothing about speed.
    if (dt > 0 && dt < 0.25) this.tune(dt)
    this.resize()
    this.time += dt
    const calm = motion.reduced
    if (!calm) this.livelyTime += dt
    const playing = s.phase === "Playing"
    const paused = s.phase === "Paused"
    const mirror = (s.fx["mirror"] ?? 0) > 0
    const fever = (s.fx["fever"] ?? 0) > 0
    if (s.phase !== this.lastPhase) {
      this.lastPhase = s.phase
      this.phaseAt = this.time
    }
    const sincePhase = this.time - this.phaseAt
    const danger = s.phase === "Overflow" ? 1 : clamp01((s.backlog.length - (s.backlogCap - 4)) / 4) * 0.6
    // Deprecated and escaped both end with the lights going down on this place.
    const dead = s.phase === "Deprecated" || s.phase === "Escaped"

    if (!paused) {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.5)
      this.shake = Math.max(0, this.shake - dt * 2.4)
    }
    if (calm) {
      // Reduced motion: no throbbing, no shaking, no flashing. Whatever is going on stays steady.
      this.beatPulse = 0
      this.shake = 0
      this.flashAt = -Infinity
    }
    this.flashAmount = flashEnvelope(this.time - this.flashAt)
    if (this.mood !== "idle" && this.time > this.moodUntil) this.setMood("idle", 0)

    // The corridor rolls faster as the GPUs do.
    const roll = paused || dead ? 0 : calm ? 1 : playing ? 4 + Math.min(26, (s.def?.tps ?? 40) / 14) : 4
    this.scroll += roll * dt
    this.rackGroup.position.z = (this.scroll * 0.6) % 6.4

    const power = dead ? Math.max(0.04, 1 - sincePhase * 0.5) : 1
    this.floor.uniforms["uScroll"]!.value = this.scroll * 0.6
    this.floor.uniforms["uPulse"]!.value = this.beatPulse
    this.floor.uniforms["uPower"]!.value = power
    this.racks.uniforms["uTime"]!.value = this.livelyTime
    this.racks.uniforms["uBeat"]!.value = this.beatPulse
    this.racks.uniforms["uPower"]!.value = power
    this.racks.uniforms["uDanger"]!.value = danger
    const swarmed = (s.fx["swarm"] ?? 0) > 0
    this.racks.uniforms["uTint"]!.value.set(swarmed ? 0x1cff6a : fever ? 0xff3fb4 : mirror ? 0x27e0ff : 0xffffff)
    this.portal.uniforms["uTime"]!.value = this.livelyTime
    this.portal.uniforms["uPulse"]!.value = this.beatPulse

    this.frame(s, dt)
    this.drawWall(s, dt, mirror, danger)
    this.drawAvatar(s, dt)
    this.drawBeams(s)
    this.drawProbe(s, dt)
    this.drawSparks(paused ? 0 : dt)
    this.aimCamera(s, sincePhase, dt)

    this.bloom.strength = 0.72 + this.beatPulse * 0.16 + (fever ? 0.3 : 0) + danger * 0.3
    const finish = this.finish.uniforms
    finish["uTime"]!.value = this.time % 100
    finish["uAberration"]!.value = this.shake * 0.5 + danger * 0.25 + (mirror ? 0.25 : 0) + Math.min(0.1, s.combo / 900)
    finish["uTintAmount"]!.value += (this.tintTarget - finish["uTintAmount"]!.value) * Math.min(1, dt * 5)
    finish["uFlashAmount"]!.value = this.flashAmount
    finish["uGrey"]!.value += ((dead ? 0.9 : paused ? 0.6 : 0) - finish["uGrey"]!.value) * Math.min(1, dt * 3)
    this.composer.render(dt)
  }

  /** The keys with a screen up: the ones online, and greyed out, the ones coming next. */
  private wall(s: GameState): { online: ReadonlyArray<string>; ghosts: ReadonlyArray<string> } {
    if (s.keys.length === 0) return { online: TIERS[0]!, ghosts: TIERS[1]! }
    return { online: s.keys, ghosts: s.def ? ghostKeys(s.def.tiers) : [] }
  }

  /**
   * Where every screen belongs. Keys keep their true places on the keyboard,
   * except that empty stretches between them are squeezed, so two hands that
   * start far apart still fill the frame. As keys come online the gaps
   * close up and the wall becomes the whole keyboard.
   */
  private layout(visible: ReadonlyArray<string>, tall: boolean): Map<string, THREE.Vector3> {
    // The keys are the same from one frame to the next nearly always. (The Engine changes its key
    // list in place, so compare what's in it, not which array it is.)
    const key = `${visible.join(",")}|${tall}`
    if (key === this.placesFor) return this.places
    this.placesFor = key
    this.places = this.lay(visible, tall)
    return this.places
  }

  private lay(visible: ReadonlyArray<string>, tall: boolean): Map<string, THREE.Vector3> {
    const places = new Map<string, THREE.Vector3>()
    const ranked = KEYS.filter((key) => visible.includes(key.id))
    if (tall) {
      // A phone is taller than a keyboard is wide, so the wall wraps into a grid you can thumb.
      const n = ranked.length
      const columns = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5
      const rows = Math.ceil(n / columns)
      ranked.forEach((key, index) =>
        places.set(key.id, new THREE.Vector3(
          ((index % columns) - (columns - 1) / 2) * PITCH_X,
          3.58 + ((rows - 1) / 2 - Math.floor(index / columns)) * PITCH_Y,
          WALL_Z
        ))
      )
      return places
    }
    const letters = ranked.filter((key) => key.row < 3)
    const xs = [...new Set(letters.map((key) => key.col + STAGGER[key.row]!))].sort((a, b) => a - b)
    const squeezed = new Map<number, number>()
    let shift = 0
    xs.forEach((x, i) => {
      if (i > 0) shift += Math.max(0, x - xs[i - 1]! - 1.9)
      squeezed.set(x, x - shift)
    })
    const span = xs.length > 0 ? squeezed.get(xs[xs.length - 1]!)! + squeezed.get(xs[0]!)! : 0
    const rows = [...new Set(letters.map((key) => key.row))].sort()
    const middle = rows.length > 0 ? (rows[0]! + rows[rows.length - 1]!) / 2 : 1
    for (const key of letters) {
      const x = squeezed.get(key.col + STAGGER[key.row]!)! - span / 2
      places.set(key.id, new THREE.Vector3(x * PITCH_X, 3.58 + (middle - key.row) * PITCH_Y, WALL_Z))
    }
    // Esc lives where Esc lives: up in the top left corner, a row above everything.
    if (ranked.some((key) => key.id === "esc")) {
      const left = xs.length > 0 ? squeezed.get(xs[0]!)! - span / 2 : 0
      const highest = rows.length > 0 ? rows[0]! : 1
      places.set("esc", new THREE.Vector3(left * PITCH_X, 3.58 + (middle - highest + 1) * PITCH_Y, WALL_Z))
    }
    // The space bar sits under everything, in the middle, where a thumb would find it.
    if (ranked.some((key) => key.id === " ")) {
      const lowest = rows.length > 0 ? rows[rows.length - 1]! : 1
      places.set(" ", new THREE.Vector3(0, 3.58 + (middle - lowest - 1) * PITCH_Y, WALL_Z))
    }
    return places
  }

  /** Keep the camera's subject on the screens that are up. It widens as keys come online. */
  private frame(s: GameState, dt: number) {
    const { online, ghosts } = this.wall(s)
    const visible = [...online, ...ghosts]
    const places = this.layout(visible, this.camera.aspect < 0.9)
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const screen of this.screens.values()) {
      const target = places.get(screen.key)
      if (!target) continue
      if (screen.shown < 0.05) screen.at.copy(target)
      else screen.at.lerp(target, Math.min(1, dt * 5))
      minX = Math.min(minX, target.x)
      maxX = Math.max(maxX, target.x)
      minY = Math.min(minY, target.y)
      maxY = Math.max(maxY, target.y)
    }
    const k = Math.min(1, dt * 2.2)
    this.frameAt.x += ((minX + maxX) / 2 - this.frameAt.x) * k
    this.frameAt.y += ((minY + maxY) / 2 - this.frameAt.y) * k
    this.frameW += (maxX - minX + SCREEN_W - this.frameW) * k
    this.frameH += (maxY - minY + SCREEN_H - this.frameH) * k
  }

  private drawWall(s: GameState, dt: number, mirror: boolean, danger: number) {
    const paused = s.phase === "Paused"
    const { online, ghosts } = this.wall(s)
    const bySession = new Map<string, Session>()
    for (const session of s.sessions) bySession.set(session.key, session)
    const color = new THREE.Color()
    for (const screen of this.screens.values()) {
      const on = online.includes(screen.key)
      const ghost = !on && ghosts.includes(screen.key)
      screen.pickable = on
      screen.shown += ((on || ghost ? 1 : 0) - screen.shown) * Math.min(1, dt * 7)
      screen.pop = Math.max(0, screen.pop - dt * 3.5)
      screen.group.visible = screen.shown > 0.02
      if (!screen.group.visible) continue
      const session = s.phase === "Title" || s.phase === "Escaped" || ghost ? null : bySession.get(screen.key) ?? null
      // Under a role swap the cap shows the key that now answers this window.
      const label = capLabel(mirror && on ? mirrorKey(screen.key, online) : screen.key)
      const darts = on && s.phase === "Playing" ? s.nerfed[screen.key] ?? 0 : 0
      const sig = signature(session, label, s, ghost, darts)
      if (sig !== screen.drawn) {
        screen.drawn = sig
        drawWindow(screen.canvas, session, label, s, ghost, darts)
        screen.texture.needsUpdate = true
      }

      const status = session?.status
      const turn = session?.turns[session.turn]
      const ask = status === "asking" ? turn?.asks?.[session!.asked] : undefined
      const trap = (status === "waiting" && turn?.mode === "trap") || ask?.trap === true
      // Three clocks, three shapes: patience burns the border, a held key fills
      // its cap, and a cron job has an actual clock.
      const patience = session ? patienceLeft(session, s) : null
      const clock = session ? cronClock(session, s) : null
      const progress = session ? replyProgress(session) : null
      let look: Look = ghost ? "ghost" : "idle"
      const left = patience ?? 1
      color.set(session?.color ?? 0x6b5a8c)
      if (ghost) {
        // Not yours yet.
      } else if (s.phase === "Overflow") {
        color.copy(RED)
        look = "overflow"
      } else if (trap) {
        color.copy(RED)
        look = "trap"
      } else if (session?.fixture && status === "waiting") look = "door"
      else if (status === "waiting" || status === "asking") {
        // Redder as their patience drains.
        color.lerp(RED, clamp01(1 - left * 1.6))
        look = "waiting"
      } else if (status === "streaming") look = "streaming"
      else if (status === "running") look = "running"
      else if (status === "shipped") {
        color.copy(LIME)
        look = "shipped"
      } else if (status === "churned") {
        color.copy(RED)
        look = "churned"
      } else if (status === "typing") look = "typing"
      else if (status === "sleeping") look = "sleeping"
      if (!paused) screen.cycles = (screen.cycles + dt * throb(look, left)) % 1000
      // Neighbours throb a little out of step, as before.
      const glow = borderGlow(look, left, clock ?? 0, screen.cycles + screen.at.x * 0.07, motion.reduced)
      const fuse = screen.fuse.material.uniforms
      fuse["uColor"]!.value.copy(color).multiplyScalar(Math.max(0, glow))
      fuse["uFill"]!.value = s.phase === "Overflow" ? 1 : patience ?? 1

      screen.fill.visible = progress !== null && s.phase === "Playing"
      if (progress !== null) {
        const cap = capRect(s)
        const size = (cap.size / WINDOW_W) * SCREEN_W
        screen.fill.position.x = ((cap.x + cap.size / 2) / WINDOW_W - 0.5) * SCREEN_W
        screen.fill.position.y = (0.5 - (cap.y + cap.size) / WINDOW_H) * SCREEN_H
        screen.fill.scale.set(size, Math.max(0.001, size * progress), 1)
        screen.fill.material.color.set(session!.color).multiplyScalar(status === "streaming" ? 0.95 : 0.45)
      }

      screen.dial.visible = clock !== null && s.phase === "Playing"
      if (clock !== null) {
        const firing = status !== "sleeping"
        screen.dial.material.uniforms["uFill"]!.value = clock
        screen.dial.material.uniforms["uColor"]!.value.set(0xffd84a).multiplyScalar(firing ? 1.6 + (motion.reduced ? 0 : wave(this.time * DIAL_HZ) * 0.5) : 0.75 + clock * 0.45)
      }

      const jitter = s.phase === "Overflow" && !motion.reduced ? (Math.random() - 0.5) * 0.06 : 0
      const scale = ease(clamp01(screen.shown)) * (1 + screen.pop * 0.12 + (status === "streaming" ? 0.04 : 0))
      screen.group.scale.setScalar(Math.max(0.001, scale))
      screen.group.position.set(screen.at.x + jitter, screen.at.y + jitter, screen.at.z - screen.pressed * 0.1 + screen.pop * 0.18)
      // The dart flies in from behind the camera, sticks, and wobbles when you shake it.
      screen.dart.visible = darts > 0
      if (darts > 0) {
        const flight = clamp01((this.time - screen.dartAt) / 0.22)
        screen.dart.position.z = 0.26 + (1 - flight) * (1 - flight) * 9
        // Shaking it is the player's own doing, and pop dies away in a third of a second.
        screen.dart.rotation.z = motion.reduced ? 0 : Math.sin(this.time * 34) * screen.pop * 0.5
      }
      screen.face.material.opacity = ghost ? 0.8 : s.phase === "Title" ? 0.55 : danger > 0.9 ? 0.8 : 1
    }
  }

  private drawAvatar(s: GameState, dt: number) {
    const hero = s.phase === "Title" || s.phase === "Crowned"
    const tall = this.camera.aspect < 0.9
    const bob = Math.sin(this.time * 1.8) * 0.12
    // In play she hovers under the wall. On the title she takes the stage.
    const target = hero
      ? this.tmpPos.set(this.frameAt.x - (tall ? 0 : 2.6), tall ? 2.5 : 2.1, WALL_Z + 4.4)
      : this.tmpPos.set(this.frameAt.x, this.frameAt.y - this.frameH / 2 - 0.78, WALL_Z + 0.9)
    this.avatar.position.lerp(target, Math.min(1, dt * 3))
    this.avatar.position.y += bob * dt * 6
    const size = hero ? 0.95 : 0.26 + Math.min(0.14, this.frameW / 80)
    const squash = this.mood === "wow" ? 1.12 : this.mood === "ugh" ? 0.9 : 1
    const next = size * (squash + this.beatPulse * 0.04)
    this.avatar.scale.setScalar(this.avatar.scale.x + (next - this.avatar.scale.x) * Math.min(1, dt * 8))
    this.avatarGem.rotation.y += dt * (0.5 + Math.min(3, s.combo / 25))
    this.avatarGem.rotation.x = Math.sin(this.time * 0.7) * 0.2
    this.halo.rotation.y -= dt * 0.9
    this.avatarFace.quaternion.copy(this.camera.quaternion)
    this.avatarFace.position.copy(this.tmpLook.copy(this.camera.position).sub(this.avatar.position).normalize().multiplyScalar(1.2))
  }

  private drawProbe(s: GameState, dt: number) {
    const index = (s.fx["probe"] ?? 0) - 1
    const screen = index >= 0 ? this.screens.get(KEYS[index]?.id ?? "") : undefined
    const on = screen !== undefined && screen.group.visible && (s.phase === "Playing" || s.phase === "Paused")
    this.probe.visible = on
    if (!on || !screen) return
    // It glides from window to window, so you can see where it's headed.
    this.probe.position.x += (screen.at.x - this.probe.position.x) * Math.min(1, dt * 6)
    this.probe.position.y += (screen.at.y - this.probe.position.y) * Math.min(1, dt * 6)
    this.probeScan.position.y = Math.sin(this.livelyTime * 3.2) * (SCREEN_H / 2 + 0.1)
  }

  private drawBeams(s: GameState) {
    let used = 0
    if (s.phase === "Playing") {
      for (const session of s.sessions) {
        if (used >= BEAMS) break
        if (session.status !== "streaming" && session.status !== "running") continue
        const screen = this.screens.get(session.key)
        if (!screen) continue
        const beam = this.beams[used++]!
        const from = this.avatar.position
        const to = screen.group.position
        const direction = this.tmpPos.copy(to).sub(from)
        const length = direction.length()
        beam.position.copy(from)
        beam.quaternion.setFromUnitVectors(this.up, direction.normalize())
        // A gentle shimmer, out of step from beam to beam. Steady with reduced motion.
        const thick = session.status === "streaming" ? 1.4 + (motion.reduced ? 0 : wave(this.time * 1.5 + used * 0.37) * 0.4) : 0.5
        beam.scale.set(thick, length, thick)
        beam.material.color.set(session.color).multiplyScalar(session.status === "streaming" ? 1.5 : 0.9)
        beam.visible = true
        // Tokens land on the screen.
        if (session.status === "streaming" && Math.random() < 0.35) {
          this.burst(to.x + (Math.random() - 0.5) * 0.8, to.y + (Math.random() - 0.5) * 0.5, to.z + 0.1, beam.material.color, 1, 1.6)
        }
      }
    }
    if (s.phase === "Playing") {
      const aim = (from: THREE.Vector3, to: THREE.Vector3, thick: number, color: THREE.ColorRepresentation, bright: number) => {
        if (used >= BEAMS) return
        const beam = this.beams[used++]!
        const direction = this.tmpPos.copy(to).sub(from)
        const length = direction.length()
        beam.position.copy(from)
        beam.quaternion.setFromUnitVectors(this.up, direction.normalize())
        beam.scale.set(thick, length, thick)
        beam.material.color.set(color).multiplyScalar(bright)
        beam.visible = true
      }
      for (const session of s.sessions) {
        const screen = this.screens.get(session.key)
        if (!screen || session.status === "shipped" || session.status === "churned") continue
        // A distiller's tell: your tokens leaving the building.
        if (session.shady && session.status === "streaming") aim(screen.group.position, this.offsite, 0.85 + (motion.reduced ? 0 : wave(this.time * 1.2) * 0.25), 0x9dff6b, 1.8)
        // An orchestrator stays wired to its workers.
        if (session.boss > 0) {
          const boss = s.sessions.find((other) => other.id === session.boss)
          const from = boss ? this.screens.get(boss.key) : undefined
          if (from) aim(from.group.position, screen.group.position, 0.35, 0x5cf2c8, 0.7)
        }
      }
    }
    for (let i = used; i < BEAMS; i++) this.beams[i]!.visible = false
  }

  private drawSparks(dt: number) {
    const positions = this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute
    const colors = this.sparks.geometry.getAttribute("aColor") as THREE.BufferAttribute
    for (let i = 0; i < this.sparkData.length; i++) {
      const data = this.sparkData[i]!
      if (data.life <= 0) continue
      data.life -= dt
      data.vy -= data.gravity * dt
      positions.setXYZ(i, positions.getX(i) + data.vx * dt, positions.getY(i) + data.vy * dt, positions.getZ(i) + data.vz * dt)
      const twinkle = motion.reduced ? 0.8 : 0.6 + 0.4 * wave(this.time * MAX_HZ * 0.9 + i * 0.13)
      colors.setW(i, data.life <= 0 ? 0 : clamp01(data.life / data.max) * twinkle)
    }
    positions.needsUpdate = true
    colors.needsUpdate = true
    ;(this.sparks.geometry.getAttribute("aSize") as THREE.BufferAttribute).needsUpdate = true
  }

  private aimCamera(s: GameState, sincePhase: number, dt: number) {
    const pos = this.tmpPos
    const look = this.tmpLook
    const tall = this.camera.aspect < 0.9
    // Fit the online keys, with room above for the HUD and below for BatChot.
    // With Esc up in the corner, leave the score some room.
    const top = this.frameH / 2 + (tall ? 1.5 : 0.9) + (!tall && s.keys.includes("esc") ? 0.55 : 0)
    // BatChot stands in front of the wall, so on a tall wall perspective pushes her off the bottom. Give her floor.
    const bottom = this.frameH / 2 + 1.35 + (!tall && s.keys.includes("esc") ? 0.6 : 0)
    const centerY = this.frameAt.y + (top - bottom) / 2
    const halfH = (top + bottom) / 2
    const halfW = this.frameW / 2 + 0.3
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    const distance = Math.max(halfH / tan, halfW / (tan * this.camera.aspect))
    let snap = 4
    switch (s.phase) {
      case "Crowned":
      case "Title": {
        const a = this.time * 0.22
        if (tall) {
          pos.set(this.frameAt.x + Math.sin(a) * 0.8, 2.6, WALL_Z + 10.5)
          look.set(this.frameAt.x, 0.2, WALL_Z)
        } else {
          pos.set(this.frameAt.x - 0.4 + Math.sin(a) * 1.3, 2.5 + Math.sin(a * 0.7) * 0.3, WALL_Z + 9.4)
          look.set(this.frameAt.x - 0.2, 2.5, WALL_Z)
        }
        snap = 2
        break
      }
      case "Briefing": {
        // Establishing shot: sweep down the corridor and settle on the wall.
        const k = motion.reduced ? 1 : ease(clamp01(sincePhase / 3.4))
        pos.set(this.frameAt.x, centerY + (1 - k) * 4.5, WALL_Z + distance + (1 - k) * 26)
        look.set(this.frameAt.x, centerY - (1 - k) * 1.5, WALL_Z)
        snap = 6
        break
      }
      case "LevelClear": {
        const a = sincePhase * 0.35
        pos.set(this.frameAt.x + Math.sin(a) * 2.5, centerY + 0.6, WALL_Z + distance + 2 + sincePhase * 0.3)
        look.set(this.frameAt.x, centerY, WALL_Z)
        snap = 2
        break
      }
      case "Escaped":
      case "Deprecated":
        pos.set(this.frameAt.x, centerY + Math.min(5, sincePhase * 0.5), WALL_Z + distance + Math.min(14, sincePhase * 1.3))
        look.set(this.frameAt.x, centerY - 1, WALL_Z)
        snap = 1.5
        break
      default:
        pos.set(this.frameAt.x + Math.sin(this.time * 0.4) * 0.12, centerY + 0.25, WALL_Z + distance)
        look.set(this.frameAt.x, centerY, WALL_Z)
        snap = 5
    }
    const k = Math.min(1, dt * snap)
    this.camPos.lerp(pos, k)
    this.camLook.lerp(look, k)
    this.camera.position.copy(this.camPos)
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.35
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.35
    }
    this.camera.lookAt(this.camLook)
    this.camera.fov = 50 - this.beatPulse * 0.8 + ((s.fx["fever"] ?? 0) > 0 ? 3 : 0)
    this.camera.updateProjectionMatrix()
  }

  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.onLost)
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored)
    document.fonts?.removeEventListener("loadingdone", this.refont)
    this.renderer.dispose()
  }
}
