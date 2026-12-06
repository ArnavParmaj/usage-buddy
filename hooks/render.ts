// Pure renderer: a rounded-voxel critter ray-marched into terminal cells.
//
// Two stages, so the expensive one can be cached:
//   trace()   -> geometry and lighting per sample, palette-free (slow, cached)
//   compose() -> colours, usage fill, glyphs and overlays (cheap)
// Each cell is 2x2 quadrants (▘▝▖▗… glyphs) and each quadrant 2x2 samples, but
// only quadrants on an edge are traced at full rate; the rest reuse one ray.
// Animations are loops of a fixed frame count, so a Client traces each frame
// once and replays it.

export type Mood = 'chill' | 'busy' | 'warm' | 'sweat' | 'asleep' | 'party' | 'unknown'
export type Palette = 'clay' | 'mint' | 'lilac' | 'sunny'
export type Hat = 'phones' | 'beanie' | 'sprout' | 'cap' | 'crown' | 'bow' | 'glasses' | 'none'
/** `bg`: the window's background as #rrggbb, which edges blend toward. */
export type Look = { palette: Palette; hat: Hat; fillBody: boolean; bg?: string; body?: string; gear?: string }

const isHex = (c: string | undefined): c is string => !!c && /^#[0-9a-fA-F]{6}$/.test(c)
/** The body and gear colours to draw: custom ones where set, else the palette's. */
export function colorsOf(look: Look): { body: string; gear: string } {
  const p = PALETTES[look.palette] ?? PALETTES.clay
  return { body: isHex(look.body) ? look.body : p.body, gear: isHex(look.gear) ? look.gear : p.gear }
}

/** Backgrounds of Claude's dark and light themes: the corner can't read the real one. */
export const BACKGROUNDS = { dark: '#191919', light: '#faf9f5' } as const
export type Run = { text: string; fg?: string; bg?: string }

export const PALETTES: Record<Palette, { body: string; gear: string }> = {
  clay: { body: '#D97757', gear: '#4A5FC1' },
  mint: { body: '#3FB68B', gear: '#E07A5F' },
  lilac: { body: '#9B87F5', gear: '#F2B33D' },
  sunny: { body: '#F2B33D', gear: '#4A5FC1' },
}

/** Frames in each mood's loop, at ~15 fps. */
export const LOOP: Record<Mood, number> = { chill: 72, warm: 72, busy: 32, sweat: 40, asleep: 40, party: 36, unknown: 60 }

// Materials: 0 is empty. Body and gear follow the palette; the rest are fixed.
const M_BODY = 1, M_GEAR = 2, M_DARK = 3, M_WHITE = 4, M_DROP = 5, M_CHEEK = 6, M_LEAF = 7, M_DRY = 8, M_BLOOM = 9
const FIXED: Record<number, [number, number, number]> = {
  [M_DARK]: [34, 30, 27], [M_WHITE]: [244, 241, 234], [M_DROP]: [127, 200, 248], [M_CHEEK]: [242, 139, 155],
  [M_LEAF]: [78, 159, 61], [M_DRY]: [163, 139, 46], [M_BLOOM]: [242, 179, 61],
}

export type Overlay = { row: number; col: number; ch: string; fg: string }
export type Trace = {
  cols: number
  rows: number
  /** Per sample, (cols*4) x (rows*4): material, light, highlight, height (0..255 each). */
  mat: Uint8Array
  light: Uint8Array
  spec: Uint8Array
  height: Uint8Array
  overlay: Overlay[]
}

// ---- scene ---------------------------------------------------------------

const MAX = 32
const P = new Float64Array(MAX * 8) // cx cy cz hx hy hz r boundRadius
const PM = new Uint8Array(MAX)
let n = 0

function prim(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number, m: number) {
  const o = n * 8
  P[o] = cx; P[o + 1] = cy; P[o + 2] = cz; P[o + 3] = hx; P[o + 4] = hy; P[o + 5] = hz
  P[o + 6] = Math.min(r, hx, hy, hz)
  P[o + 7] = Math.sqrt(hx * hx + hy * hy + hz * hz) + 0.05
  PM[n] = m
  n++
}

const TAU = Math.PI * 2
// Open eyes' front centres, stamped crisp after tracing (see trace).
const eyes: [number, number, number][] = []

function build(f: number, mood: Mood, hat: Hat) {
  n = 0
  prim(7, 7, 3.5, 5, 3.6, 2.8, 2.7, M_BODY) // rounded nearly to a pebble: fewer straight diagonals to stair-step
  const xs = [3.3, 5.5, 8.5, 10.7]
  for (let i = 0; i < 4; i++) {
    let lift = 0
    if (mood === 'busy') lift = Math.max(0, Math.sin(TAU * 4 * f + i * Math.PI)) * 0.9
    if (mood === 'party') lift = Math.max(0, Math.sin(TAU * 6 * f + i * 1.6)) * 0.7
    prim(xs[i]!, 2.7 + lift * 0.5, 3.6, 0.75, 1.4 - lift * 0.5, 0.75, 0.7, M_BODY)
  }
  // one smooth blink per loop
  const canBlink = mood === 'chill' || mood === 'warm' || mood === 'busy'
  const bw = canBlink && f > 0.6 && f < 0.68 ? Math.sin(((f - 0.6) / 0.08) * Math.PI) : 0
  const eh = mood === 'asleep' ? 0.16 : 0.95 * (1 - bw) + 0.16
  eyes.length = 0
  if (mood === 'party') {
    prim(4.7, 7.8, 0.75, 0.8, 0.8, 0.4, 0.6, M_DARK); prim(9.3, 7.8, 0.75, 0.8, 0.8, 0.4, 0.6, M_DARK)
    prim(7, 5.3, 0.75, 1.1, 0.35, 0.35, 0.3, M_DARK)
  } else {
    const side = mood === 'unknown' ? Math.sin(TAU * f) * 0.35 : 0
    // open eyes are stamped after tracing; a blink or sleep line is geometry
    if (eh > 0.6) eyes.push([4.8 + side, 7.9, 0.3], [9.2 + side, 7.9, 0.3])
    else { prim(4.8 + side, 7.9, 0.75, 0.85, eh, 0.45, 0.6, M_DARK); prim(9.2 + side, 7.9, 0.75, 0.85, eh, 0.45, 0.6, M_DARK) }
    if (mood === 'sweat') prim(7, 5.3, 0.75, 0.4, 0.4, 0.35, 0.4, M_DARK)
    else if (mood === 'asleep' || mood === 'unknown') prim(7, 5.3, 0.75, 0.45, 0.18, 0.3, 0.18, M_DARK)
    else { prim(7, 5.3, 0.75, 0.6, 0.25, 0.3, 0.25, M_DARK) }
  }
  if (mood === 'warm' || mood === 'sweat') { prim(3.6, 6.2, 0.85, 0.5, 0.3, 0.3, 0.3, M_CHEEK); prim(10.4, 6.2, 0.85, 0.5, 0.3, 0.3, 0.3, M_CHEEK) }
  if (mood === 'sweat') { const d = ((f * 2) % 1) * 3; prim(12.2, 10.2 - d, 1.2, 0.32, 0.42, 0.32, 0.32, M_DROP) }
  if (hat === 'phones') {
    prim(1.3, 7.8, 3.5, 0.95, 1.9, 1.7, 0.95, M_GEAR); prim(12.7, 7.8, 3.5, 0.95, 1.9, 1.7, 0.95, M_GEAR)
    const band = [[1.5, 10.6, 0.55, 1.1], [2.4, 12, 0.8, 0.55], [4.4, 12.8, 1.4, 0.5], [7, 13.1, 1.4, 0.5], [9.6, 12.8, 1.4, 0.5], [11.6, 12, 0.8, 0.55], [12.5, 10.6, 0.55, 1.1]]
    for (const [x, y, hx, hy] of band) prim(x!, y!, 3.5, hx!, hy!, 0.6, 0.4, M_GEAR)
  } else if (hat === 'beanie') {
    prim(7, 11.4, 3.5, 5.2, 1.5, 3, 1.3, M_GEAR); prim(7, 13.4, 3.5, 0.9, 0.9, 0.9, 0.9, M_WHITE)
  } else if (hat === 'sprout') {
    const g = mood === 'sweat' ? M_DRY : M_LEAF, w = mood === 'sweat' ? -0.6 : 0
    prim(7, 12.2, 3.5, 0.22, 1.6, 0.22, 0.2, g); prim(5.6, 13.6 + w, 3.5, 1, 0.35, 0.5, 0.35, g); prim(8.4, 14, 3.5, 1, 0.35, 0.5, 0.35, g)
    if (mood !== 'sweat' && mood !== 'asleep') prim(7, 14.2, 3.5, 0.55, 0.55, 0.55, 0.55, M_BLOOM)
  } else if (hat === 'cap') {
    prim(7, 11.1, 3.6, 4.7, 1.3, 2.9, 1.2, M_GEAR) // crown of the cap
    prim(7, 10.4, 0.1, 4.1, 0.22, 1.3, 0.2, M_GEAR) // brim, out over the face
    prim(7, 12.45, 3.6, 0.4, 0.2, 0.4, 0.2, M_WHITE) // button
  } else if (hat === 'crown') {
    prim(7, 11.1, 3.5, 3.8, 0.6, 2.3, 0.25, M_BLOOM)
    for (const x of [4.0, 7, 10.0]) prim(x, 12.3, 3.5, 0.55, 0.8, 0.55, 0.35, M_BLOOM)
    prim(7, 11.1, 1.15, 0.45, 0.4, 0.2, 0.25, M_CHEEK) // jewel
  } else if (hat === 'bow') {
    prim(5.3, 11.2, 2.4, 1.3, 0.85, 0.55, 0.6, M_GEAR); prim(8.7, 11.2, 2.4, 1.3, 0.85, 0.55, 0.6, M_GEAR)
    prim(7, 11.2, 2.2, 0.5, 0.55, 0.5, 0.45, M_GEAR)
  } else if (hat === 'glasses') {
    // rims sit just in front of the face; the eyes are stamped inside them after tracing
    prim(4.8, 7.9, 0.45, 1.55, 1.4, 0.15, 0.35, M_GEAR); prim(9.2, 7.9, 0.45, 1.55, 1.4, 0.15, 0.35, M_GEAR)
    prim(7, 8.3, 0.45, 0.9, 0.18, 0.12, 0.12, M_GEAR)
  }
}

function pose(f: number, mood: Mood) {
  let yaw = Math.sin(TAU * f) * 0.18, pitch = -0.16, hop = Math.sin(TAU * 2 * f) * 0.12
  if (mood === 'party') { yaw = TAU * f; hop = Math.abs(Math.sin(TAU * 3 * f)) * 1.6 }
  if (mood === 'busy') { hop = Math.abs(Math.sin(TAU * 4 * f)) * 0.35; yaw = Math.sin(TAU * f) * 0.22 }
  if (mood === 'asleep') { yaw = 0.2; hop = Math.sin(TAU * f) * 0.1 }
  if (mood === 'unknown') { yaw = Math.sin(TAU * f) * 0.18; pitch = -0.1; hop = 0 }
  return { yaw, pitch, hop }
}

// Primitives a ray can touch, refilled per ray (bounding-sphere test).
const near = new Int32Array(MAX)
let nn = 0
let hitM = 0

function sdNear(x: number, y: number, z: number): number {
  let best = 1e9
  for (let k = 0; k < nn; k++) {
    const i = near[k]!, o = i * 8, r = P[o + 6]!
    let dx = x - P[o]!; if (dx < 0) dx = -dx; dx = dx - P[o + 3]! + r
    let dy = y - P[o + 1]!; if (dy < 0) dy = -dy; dy = dy - P[o + 4]! + r
    let dz = z - P[o + 2]!; if (dz < 0) dz = -dz; dz = dz - P[o + 5]! + r
    const ox = dx > 0 ? dx : 0, oy = dy > 0 ? dy : 0, oz = dz > 0 ? dz : 0
    let m = dx > dy ? dx : dy; if (dz > m) m = dz; if (m > 0) m = 0
    const d = Math.sqrt(ox * ox + oy * oy + oz * oz) + m - r
    if (d < best) { best = d; hitM = PM[i]! }
  }
  return best
}

const C = [7, 8.6, 3.5] // framed low, so the feet stand on the frame's bottom edge

/** Traces frame `index` of `mood`'s loop into a palette-free sample grid. */
export function trace(cols: number, rows: number, index: number, mood: Mood, hat: Hat): Trace {
  const f = (((index % LOOP[mood]) + LOOP[mood]) % LOOP[mood]) / LOOP[mood]
  build(f, mood, hat)
  const { yaw, pitch, hop } = pose(f, mood)
  const cA = Math.cos(pitch), sA = Math.sin(pitch), cB = Math.cos(yaw), sB = Math.sin(yaw)
  // view -> world: yaw about y after pitch about x
  const r0 = cB, r1 = sA * sB, r2 = -cA * sB, r4 = cA, r5 = sA, r6 = sB, r7 = -sA * cB, r8 = cA * cB
  const L = norm(r0 * -0.5 + r1 * 0.8 + r2 * -0.75, r4 * 0.8 + r5 * -0.75, r6 * -0.5 + r7 * 0.8 + r8 * -0.75)
  const Dx = r2, Dy = r5, Dz = r8
  const H = norm(L[0] - Dx, L[1] - Dy, L[2] - Dz)

  const scale = Math.min(cols / 16, (rows * 2) / 15.5)
  const SX = cols * 4, SY = rows * 4, N = SX * SY
  const mat = new Uint8Array(N), light = new Uint8Array(N), spec = new Uint8Array(N), height = new Uint8Array(N)

  // `sx`, `sy` in sample units; writes sample `q`
  const shoot = (sx: number, sy: number, q: number) => {
    const vx = ((sx + 0.5) / 4 - cols / 2) / scale
    const vy = -(((sy + 0.5) / 4) * 2 - rows) / scale - hop
    const ox = r0 * vx + r1 * vy + r2 * -14 + C[0]!
    const oy = r4 * vy + r5 * -14 + C[1]!
    const oz = r6 * vx + r7 * vy + r8 * -14 + C[2]!
    nn = 0
    let tMin = 1e9, tMax = -1e9
    for (let i = 0; i < n; i++) {
      const o = i * 8
      const px = P[o]! - ox, py = P[o + 1]! - oy, pz = P[o + 2]! - oz
      const tc = px * Dx + py * Dy + pz * Dz
      const qx = px - Dx * tc, qy = py - Dy * tc, qz = pz - Dz * tc
      const br = P[o + 7]!
      if (qx * qx + qy * qy + qz * qz <= br * br) {
        near[nn++] = i
        if (tc - br < tMin) tMin = tc - br
        if (tc + br > tMax) tMax = tc + br
      }
    }
    if (nn === 0) return
    let t = tMin > 0 ? tMin : 0
    for (let s = 0; s < 40 && t <= tMax; s++) {
      const x = ox + Dx * t, y = oy + Dy * t, z = oz + Dz * t
      const d = sdNear(x, y, z)
      if (d < 0.02) {
        const m = hitM
        const e = 0.03
        const a1 = sdNear(x + e, y - e, z - e), a2 = sdNear(x - e, y - e, z + e), a3 = sdNear(x - e, y + e, z - e), a4 = sdNear(x + e, y + e, z + e)
        let nx = a1 - a2 - a3 + a4, ny = -a1 - a2 + a3 + a4, nz = -a1 + a2 - a3 + a4
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
        nx /= nl; ny /= nl; nz /= nl
        let dif = nx * L[0] + ny * L[1] + nz * L[2]; if (dif < 0) dif = 0
        let ao = sdNear(x + nx * 0.7, y + ny * 0.7, z + nz * 0.7) / 0.7
        ao = (ao < 0 ? 0 : ao > 1 ? 1 : ao) * 0.35 + 0.65
        let sp = nx * H[0] + ny * H[1] + nz * H[2]; if (sp < 0) sp = 0
        sp *= sp; sp *= sp; sp *= sp; sp = sp * sp * sp // ^24
        const li = (0.42 + 0.68 * dif) * ao
        mat[q] = m
        light[q] = li >= 1.5 ? 255 : Math.round((li / 1.5) * 255)
        spec[q] = Math.round(sp * 0.25 * 255)
        const h = y / 16
        height[q] = h <= 0 ? 0 : h >= 1 ? 255 : Math.round(h * 255)
        return
      }
      t += d
    }
  }

  // pass 1: one ray per quadrant (centre of its 2x2 samples), copied to all 4
  const QX = cols * 2, QY = rows * 2
  for (let qj = 0; qj < QY; qj++) for (let qi = 0; qi < QX; qi++) {
    const q = qj * 2 * SX + qi * 2
    shoot(qi * 2 + 0.5, qj * 2 + 0.5, q)
    const m = mat[q]!, l = light[q]!, p = spec[q]!, h = height[q]!
    for (const k of [q + 1, q + SX, q + SX + 1]) { mat[k] = m; light[k] = l; spec[k] = p; height[k] = h }
  }
  // pass 2: quadrants beside a different material get their 4 samples traced
  const qm = (qi: number, qj: number) => (qi < 0 || qj < 0 || qi >= QX || qj >= QY ? 0 : mat[qj * 2 * SX + qi * 2]!)
  const edge: number[] = []
  for (let qj = 0; qj < QY; qj++) for (let qi = 0; qi < QX; qi++) {
    const m = qm(qi, qj)
    if (qm(qi - 1, qj) !== m || qm(qi + 1, qj) !== m || qm(qi, qj - 1) !== m || qm(qi, qj + 1) !== m) edge.push(qi, qj)
  }
  for (let k = 0; k < edge.length; k += 2) {
    const si = edge[k]! * 2, sj = edge[k + 1]! * 2
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const q = (sj + dy) * SX + si + dx
      mat[q] = 0
      shoot(si + dx, sj + dy, q)
    }
  }

  // At corner size an eye is ~1.5 px and smears across pixel edges, so each
  // open, camera-facing eye is stamped as a block snapped to the quadrant grid,
  // the same size in quadrants on both sides. 1.7 x 1.9 world units.
  const ew = Math.max(2, Math.round(1.7 * 2 * scale)), eh = Math.max(2, Math.round(1.9 * scale))
  if (Dz > 0.6) {
    for (const [wx, wy, wz] of eyes) {
      const dx = wx - C[0]!, dy = wy - C[1]!, dz = wz - C[2]!
      const vx = r0 * dx + r6 * dz, vy = r1 * dx + r4 * dy + r7 * dz
      const sx = (vx * scale + cols / 2) * 4 - 0.5
      const sy = ((rows - (vy + hop) * scale) / 2) * 4 - 0.5
      const qx0 = Math.round(sx / 2 - ew / 2), qy0 = Math.round(sy / 2 - eh / 2)
      for (let qy = qy0; qy < qy0 + eh; qy++) for (let qx = qx0; qx < qx0 + ew; qx++) {
        if (qx < 0 || qx >= QX || qy < 0 || qy >= QY) continue
        for (let dy2 = 0; dy2 < 2; dy2++) for (let dx2 = 0; dx2 < 2; dx2++) {
          const q = (qy * 2 + dy2) * SX + qx * 2 + dx2
          if (mat[q] === M_BODY || mat[q] === M_DARK || mat[q] === M_GEAR) { mat[q] = M_DARK; light[q] = 150; spec[q] = 0 }
        }
      }
    }
  }

  return { cols, rows, mat, light, spec, height, overlay: overlays(cols, rows, index, mood) }
}

function norm(x: number, y: number, z: number): [number, number, number] {
  const l = Math.sqrt(x * x + y * y + z * z) || 1
  return [x / l, y / l, z / l]
}

// Deterministic 0..1 hash, so frames are reproducible (tests, no Math.random).
const hash = (a: number) => { const s = Math.sin(a * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

function overlays(cols: number, rows: number, index: number, mood: Mood): Overlay[] {
  const out: Overlay[] = []
  const at = (row: number, col: number, ch: string, fg = 'subtle') => {
    if (row >= 0 && row < rows && col >= 0 && col < cols) out.push({ row, col, ch, fg })
  }
  const right = cols - 3
  if (mood === 'busy') { const k = Math.floor(index / 8) % 3; at(1 + k, right - 3, '♪'); at(3 - k, right, '♫') }
  if (mood === 'asleep') { const k = Math.floor(index / 10) % 2; at(2, right - 3, k ? 'z' : 'Z'); at(0, right, k ? 'Z' : 'z') }
  if (mood === 'unknown') at(1, right - 1, '?')
  if (mood === 'party') {
    const f = Math.floor(index / 2)
    for (let i = 0; i < 6; i++) at(Math.floor(hash(f * 7 + i) * rows * 0.6), Math.floor(hash(f * 13 + i * 3) * cols), '✦*+·✧*'[i]!, 'warning')
  }
  return out
}

// ---- compose -------------------------------------------------------------

const rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

// by quadrant mask, bits TL=8 TR=4 BL=2 BR=1
const GLYPH = ['', '▗', '▖', '▄', '▝', '▐', '▞', '▟', '▘', '▚', '▌', '▙', '▀', '▜', '▛', '▀']

// Blend in linear light, so a half-covered edge pixel looks half as bright, not darker.
const lin = (v: number) => Math.pow(v / 255, 2.2)
const unlin = (v: number) => Math.pow(v, 1 / 2.2) * 255
function mix(bg: [number, number, number], r: number, g: number, b: number, t: number): string {
  if (t >= 1) return hex(r, g, b)
  return hex(unlin(lin(bg[0]) * (1 - t) + lin(r) * t), unlin(lin(bg[1]) * (1 - t) + lin(g) * t), unlin(lin(bg[2]) * (1 - t) + lin(b) * t))
}

/**
 * Colours a trace: palette, optional body fill to `fill`% (0..100), glyphs.
 * A cell holds two colours, so edges are anti-aliased against `look.bg`: a
 * partly covered pixel is drawn blended toward it, and empty pixels beside an
 * edge are painted the faint share of colour that spills into them.
 */
export function compose(tr: Trace, look: Look, fill: number): Run[][] {
  const { cols, rows, mat, light, spec, height } = tr
  const body = rgb(colorsOf(look).body), gear = rgb(colorsOf(look).gear)
  const bg = rgb(look.bg && /^#[0-9a-fA-F]{6}$/.test(look.bg) ? look.bg : BACKGROUNDS.dark)
  const pale: [number, number, number] = [body[0] + (255 - body[0]) * 0.6, body[1] + (255 - body[1]) * 0.6, body[2] + (255 - body[2]) * 0.6]
  const pct = fill < 0 ? 0 : fill > 100 ? 100 : fill
  const level = Math.round(((0.4 + (11 * pct) / 100) / 16) * 255)
  const SX = cols * 4
  const ov = new Map<number, Overlay>()
  for (const o of tr.overlay) ov.set(o.row * cols + o.col, o)

  const qc = new Float64Array(12) // 4 quadrants x summed rgb
  const qh = new Uint8Array(4) // covered samples per quadrant, 0..4
  const out: Run[][] = []
  for (let r = 0; r < rows; r++) {
    const line: Run[] = []
    const push = (text: string, fg?: string, bgc?: string) => {
      const last = line[line.length - 1]
      if (last && last.fg === fg && last.bg === bgc) last.text += text
      else if (bgc) line.push({ text, fg: fg!, bg: bgc })
      else if (fg) line.push({ text, fg })
      else line.push({ text })
    }
    for (let c = 0; c < cols; c++) {
      let mask = 0, faint = 0
      for (let q = 0; q < 4; q++) {
        const qx = q & 1, qy = q >> 1
        let h = 0, R = 0, G = 0, B = 0
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const i = (r * 4 + qy * 2 + dy) * SX + c * 4 + qx * 2 + dx
          const m = mat[i]!
          if (!m) continue
          const base = m === M_BODY ? (look.fillBody && height[i]! > level ? pale : body) : m === M_GEAR ? gear : FIXED[m]!
          const l = (light[i]! / 255) * 1.5, s = spec[i]!
          R += base[0] * l + s; G += base[1] * l + s; B += base[2] * l + s; h++
        }
        qh[q] = h; qc[q * 3] = R; qc[q * 3 + 1] = G; qc[q * 3 + 2] = B
        if (h >= 2) mask |= 8 >> q
        else if (h === 1) faint |= 8 >> q
      }
      // sums over the quadrants in `m`: [R, G, B, covered samples, quadrants]
      const sum = (m: number) => {
        let R = 0, G = 0, B = 0, h = 0, k = 0
        for (let q = 0; q < 4; q++) if (m & (8 >> q)) { R += qc[q * 3]!; G += qc[q * 3 + 1]!; B += qc[q * 3 + 2]!; h += qh[q]!; k++ }
        return [R, G, B, h, k] as const
      }
      const paint = (m: number) => {
        const [R, G, B, h, k] = sum(m)
        return h ? mix(bg, R / h, G / h, B / h, h / (k * 4)) : undefined
      }
      const o = ov.get(r * cols + c)
      if (mask === 0) {
        if (o) push(o.ch, o.fg)
        else if (faint) push(GLYPH[faint]!, paint(faint))
        else push(' ')
      } else if (mask === 15) {
        push('▀', paint(12), paint(3))
      } else {
        push(GLYPH[mask]!, paint(mask), faint ? paint(15 & ~mask) : undefined)
      }
    }
    out.push(line)
  }
  return out
}

/** A filled rectangle in cell units, for surfaces that draw Boxes at part-cell offsets. */
export type Rect = { x: number; y: number; w: number; h: number; c: string }

/**
 * Colours a trace as rectangles instead of glyphs: one pixel per 2x1 samples
 * (half a column by a quarter row, about square on desktop), runs of a colour
 * merged. Boxes tile with no gap between rows, where text lines leave one, so
 * the critter draws as one solid piece. Edges blend toward `look.bg`.
 */
export function pixels(tr: Trace, look: Look, fill: number): Rect[] {
  const { cols, rows, mat, light, spec, height } = tr
  const body = rgb(colorsOf(look).body), gear = rgb(colorsOf(look).gear)
  const bg = rgb(look.bg && /^#[0-9a-fA-F]{6}$/.test(look.bg) ? look.bg : BACKGROUNDS.dark)
  const pale: [number, number, number] = [body[0] + (255 - body[0]) * 0.6, body[1] + (255 - body[1]) * 0.6, body[2] + (255 - body[2]) * 0.6]
  const pct = fill < 0 ? 0 : fill > 100 ? 100 : fill
  const level = Math.round(((0.4 + (11 * pct) / 100) / 16) * 255)
  const SX = cols * 4, SY = rows * 4, PX = cols * 2
  const out: Rect[] = []
  for (let py = 0; py < SY; py++) {
    let run: Rect | undefined
    for (let px = 0; px < PX; px++) {
      let h = 0, R = 0, G = 0, B = 0
      for (let dx = 0; dx < 2; dx++) {
        const i = py * SX + px * 2 + dx
        const m = mat[i]!
        if (!m) continue
        const base = m === M_BODY ? (look.fillBody && height[i]! > level ? pale : body) : m === M_GEAR ? gear : FIXED[m]!
        const l = (light[i]! / 255) * 1.5, sp = spec[i]!
        R += base[0] * l + sp; G += base[1] * l + sp; B += base[2] * l + sp; h++
      }
      if (!h) { run = undefined; continue }
      const c = mix(bg, R / h, G / h, B / h, h / 2)
      if (run && run.c === c) run.w += 0.5
      else { run = { x: px / 2, y: py / 4, w: 0.5, h: 0.25, c }; out.push(run) }
    }
  }
  return out
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
// Rounded to steps of 4 so neighbouring cells merge into one run more often.
function hex(r: number, g: number, b: number) {
  const q = (v: number) => { const x = Math.round(v / 4) * 4; return HEX[x < 0 ? 0 : x > 255 ? 255 : x]! }
  return '#' + q(r) + q(g) + q(b)
}

/** trace + compose in one call: for tests, snapshots and one-off frames. */
export function renderCritter(cols: number, rows: number, index: number, mood: Mood, look: Look, fill: number): Run[][] {
  return compose(trace(cols, rows, index, mood, look.hat), look, fill)
}
