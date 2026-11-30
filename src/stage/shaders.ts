/** GLSL for the data center. */
import * as THREE from "three"

export const FLOOR_FRAG = /* glsl */ `
uniform float uScroll; uniform float uPulse; uniform vec3 uA; uniform vec3 uB; uniform vec3 uFog; uniform float uPower;
varying vec3 vW;
void main() {
  vec2 p = vec2(vW.x, vW.z - uScroll) / 3.2;
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float d = distance(vW, cameraPosition);
  float fog = 1.0 - exp(-d * d * 0.00042);
  vec3 tint = mix(uA, uB, smoothstep(-50.0, 6.0, vW.z));
  vec3 col = vec3(0.012, 0.004, 0.03) + tint * line * (0.5 + uPulse * 0.9) * uPower;
  float gloss = smoothstep(9.0, 0.0, abs(vW.x)) * 0.05;
  col += tint * gloss * uPower;
  gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
}`

export const WORLD_VERT = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const RACK_VERT = /* glsl */ `
attribute float aSeed;
varying vec3 vLocal; varying vec3 vN; varying float vSeed; varying vec3 vW;
void main() {
  vLocal = position; vN = normal; vSeed = aSeed;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const RACK_FRAG = /* glsl */ `
uniform float uTime; uniform float uBeat; uniform float uPower; uniform vec3 uFog; uniform vec3 uTint; uniform float uDanger;
varying vec3 vLocal; varying vec3 vN; varying float vSeed; varying vec3 vW;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 col = vec3(0.016, 0.01, 0.035);
  if (abs(vN.x) > 0.5) {
    vec2 uv = vec2(vLocal.z / 2.4 + 0.5, vLocal.y / 5.2 + 0.5);
    vec2 cells = vec2(9.0, 26.0);
    vec2 id = floor(uv * cells); vec2 f = fract(uv * cells);
    float h1 = hash(id + vSeed * 17.0);
    float lit = step(0.7, h1);
    float blink = step(0.3, fract(h1 * 13.0 + uTime * (0.3 + h1 * 2.2)));
    float led = smoothstep(0.34, 0.1, length(f - 0.5));
    vec3 pal = h1 > 0.93 ? vec3(1.0, 0.25, 0.7) : h1 > 0.86 ? vec3(0.15, 0.88, 1.0) : h1 > 0.78 ? vec3(0.7, 1.0, 0.22) : vec3(1.0, 0.7, 0.12);
    pal = mix(pal, uTint, 0.35);
    pal = mix(pal, vec3(1.0, 0.1, 0.2), uDanger);
    col += pal * led * lit * blink * (1.6 + uBeat * 2.4) * uPower;
    col += vec3(0.05, 0.03, 0.09) * step(0.9, f.y);
    col += vec3(0.03, 0.02, 0.06) * step(0.94, fract(uv.x * 3.0));
  } else {
    col += vec3(0.02, 0.012, 0.05) * max(vN.y, 0.0);
  }
  float d = distance(vW, cameraPosition);
  float fog = 1.0 - exp(-d * d * 0.00042);
  gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
}`

export const HIGHWAY_FRAG = /* glsl */ `
uniform vec3 uColors[4]; uniform float uPress[4]; uniform float uFlash[4];
uniform float uScroll; uniform float uDanger; uniform float uLength; uniform float uPulse;
varying vec2 vUv; varying vec3 vW;
void main() {
  float x = clamp(vUv.x * 4.0, 0.0, 3.999);
  int lane = int(floor(x)); float fx = fract(x);
  vec3 lc = uColors[lane];
  float z = vW.z;
  float edge = smoothstep(0.05, 0.0, min(fx, 1.0 - fx));
  float chev = smoothstep(0.82, 0.9, fract((z - uScroll) * 0.22 + abs(fx - 0.5) * 0.55));
  float far = smoothstep(-uLength, -uLength * 0.55, z);
  float near = 1.0 - smoothstep(1.2, 5.5, z);
  float hit = smoothstep(0.3, 0.0, abs(z));
  float beam = uPress[lane] * smoothstep(-10.0, 0.0, z) * step(z, 0.4);
  float flash = uFlash[lane] * smoothstep(-18.0, 0.0, z) * step(z, 0.6);
  vec3 col = lc * (0.07 + chev * 0.16 + beam * 0.9 + flash * 2.4 + uPulse * 0.05);
  col += vec3(1.0) * edge * 0.3;
  col += (lc * 2.6 + 0.5) * hit;
  col = mix(col, vec3(1.0, 0.08, 0.2) * (0.4 + hit + edge), uDanger * 0.55);
  float alpha = (0.62 + edge * 0.3 + hit + beam * 0.3) * far * near;
  gl_FragColor = vec4(col, alpha);
}`

export const PORTAL_FRAG = /* glsl */ `
uniform float uTime; uniform float uPulse; uniform vec3 uA; uniform vec3 uB;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
  float swirl = sin(a * 6.0 + r * 14.0 - uTime * 2.2) * 0.5 + 0.5;
  float ring = smoothstep(0.12, 0.0, abs(r - 0.86)) * 2.6;
  float core = smoothstep(0.9, 0.0, r) * (0.25 + swirl * 0.55);
  vec3 col = mix(uA, uB, swirl) * (core + ring) * (1.0 + uPulse * 0.8);
  float alpha = clamp(core + ring, 0.0, 1.0) * smoothstep(1.0, 0.92, r);
  gl_FragColor = vec4(col, alpha);
}`

export const SPARK_VERT = /* glsl */ `
attribute float aSize; attribute vec4 aColor;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`

export const SPARK_FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 p = abs(gl_PointCoord - 0.5);
  float star = smoothstep(0.5, 0.0, p.x + p.y) + smoothstep(0.08, 0.0, min(p.x, p.y)) * 0.6;
  gl_FragColor = vec4(vColor.rgb * star * 2.2, vColor.a * star);
}`

export const FINISH = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uAberration: { value: 0 },
    uTint: { value: new THREE.Color(0xffffff) },
    uTintAmount: { value: 0 },
    uFlash: { value: new THREE.Color(0xffffff) },
    uFlashAmount: { value: 0 },
    uGrey: { value: 0 },
    uTime: { value: 0 }
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform float uAberration; uniform vec3 uTint; uniform float uTintAmount;
uniform vec3 uFlash; uniform float uFlashAmount; uniform float uGrey; uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5; float r2 = dot(c, c);
  vec2 off = c * (0.004 + uAberration * 0.03) * (0.4 + r2 * 3.0);
  vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
  col *= 1.0 - r2 * 0.9;
  col = mix(col, col * (0.55 + uTint * 0.9) + uTint * 0.05, uTintAmount);
  float grey = dot(col, vec3(0.3, 0.59, 0.11));
  col = mix(col, vec3(grey) * vec3(0.8, 0.85, 1.0), uGrey);
  col += uFlash * uFlashAmount;
  col += (fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.025;
  gl_FragColor = vec4(col, 1.0);
}`
}


/**
 * A window's border. It is lit clockwise from the top for `uFill` of the way
 * round, so as a user's patience drains the border burns away, with a hot
 * tip where it is burning.
 */
export const FUSE_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uFill; uniform float uAspect;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float f = fract(atan(p.x * uAspect, p.y) / 6.2831853 + 1.0);
  float lit = step(f, uFill);
  float tip = smoothstep(0.035, 0.0, abs(f - uFill)) * step(uFill, 0.995) * step(0.005, uFill);
  gl_FragColor = vec4(uColor * mix(0.07, 1.0, lit) + vec3(1.0, 0.9, 0.7) * tip * 2.5, 1.0);
}`

/** A clock face that fills as a cron job's next run approaches. */
export const DIAL_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uFill;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float f = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
  float ring = smoothstep(0.07, 0.0, abs(r - 0.9));
  float pie = step(f, uFill) * step(r, 0.8);
  float tick = step(0.82, r) * step(r, 0.98) * step(abs(fract(f * 4.0 + 0.5) - 0.5), 0.012);
  float hub = step(r, 0.1);
  float alpha = max(max(ring, pie * 0.8), max(tick, hub));
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(uColor * (ring * 1.3 + pie * 0.8 + tick + hub * 1.5), alpha);
}`
