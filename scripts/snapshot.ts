// Dev tool, not loaded by the mod: rasterizes renderCritter's cells to PNG
// for the icon and README images. Run: bun scripts/snapshot.ts
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

import { renderCritter } from '../hooks/render'
import type { Hat, Look, Mood, Palette } from '../hooks/render'

const MASKS: Record<string, number> = { '▘': 8, '▝': 4, '▖': 2, '▗': 1, '▀': 12, '▄': 3, '▌': 10, '▐': 5, '▚': 9, '▞': 6, '▛': 14, '▜': 13, '▙': 11, '▟': 7 }
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))

/** Each cell becomes 2x2 quadrant pixels, each quadrant 1 wide and 2 tall (cells are ~1:2). */
export function rasterize(cols: number, rows: number, index: number, mood: Mood, look: Look, bg: number[], up: number) {
  const W = cols * 2, H = rows * 4
  const px = Array.from({ length: W * H }, () => bg)
  renderCritter(cols, rows, index, mood, look, 55).forEach((line, r) => {
    let c = 0
    for (const run of line) for (const ch of run.text) {
      const fg = run.fg?.startsWith('#') ? rgb(run.fg) : null
      const back = run.bg?.startsWith('#') ? rgb(run.bg) : null
      const mask = MASKS[ch] ?? 0
      for (let q = 0; q < 4; q++) {
        const on = mask & (8 >> q)
        const col = on && fg ? fg : ch === '▀' && q >= 2 && back ? back : null
        if (!col) continue
        const x = c * 2 + (q % 2), y = r * 4 + (q < 2 ? 0 : 2)
        px[y * W + x] = col; px[(y + 1) * W + x] = col
      }
      c++
    }
  })
  return png(W, H, px, up)
}

function png(w: number, h: number, px: number[][], up: number) {
  const W = w * up, H = h * up, raw = Buffer.alloc((W * 3 + 1) * H)
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0
    for (let x = 0; x < W; x++) {
      const c = px[Math.floor(y / up) * w + Math.floor(x / up)]!, o = y * (W * 3 + 1) + 1 + x * 3
      raw[o] = c[0]!; raw[o + 1] = c[1]!; raw[o + 2] = c[2]!
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.alloc(12 + data.length)
    b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8)
    b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length)
    return b
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function crc(buf: Buffer) {
  let c = ~0
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) }
  return ~c >>> 0
}

if (import.meta.main) {
  const look = (palette: Palette, hat: Hat): Look => ({ palette, hat, fillBody: false })
  writeFileSync('.claude-plugin/icon.png', rasterize(64, 32, 20, 'chill', look('clay', 'phones'), rgb('#F5EDE6'), 4))
  const moods: Mood[] = ['chill', 'busy', 'warm', 'sweat', 'asleep', 'unknown']
  for (const m of moods) writeFileSync(`assets/mood-${m}.png`, rasterize(32, 16, 20, m, look('clay', 'phones'), rgb('#1F1F1F'), 4))
  const looks: [Palette, Hat][] = [['clay', 'phones'], ['mint', 'beanie'], ['lilac', 'sprout'], ['sunny', 'none'], ['clay', 'cap'], ['lilac', 'crown'], ['mint', 'bow'], ['sunny', 'glasses']]
  for (const [p, h] of looks) writeFileSync(`assets/look-${p}-${h}.png`, rasterize(32, 16, 20, 'chill', look(p, h), rgb('#1F1F1F'), 4))
}
