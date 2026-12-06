// Dev tool, not loaded by the mod: draws the README's scenes as HTML (the corner
// over a mock of the desktop app's message box) and has headless Chrome
// screenshot them. The critter and bars come from the mod's own renderer, as the
// desktop app draws them; the surrounding app is an illustration.
// Run: bun scripts/scenes.ts   (needs Google Chrome)
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { bar, countdown, heat } from '../hooks/mood'
import { colorsOf, pixels, trace } from '../hooks/render'
import type { Hat, Look, Mood, Palette, Run } from '../hooks/render'

const CW = 7.5, CH = 16 // one character cell, in CSS pixels
const PANE = 112 // columns
const BOX = { left: 6, width: 100 } // the message box, in columns
const NOW = Date.parse('2026-12-06T10:00:00Z')
type Usage = { five: number; week: number; ctx: number }
const CALM: Usage = { five: 33, week: 43, ctx: 15 }
const FIVE_AT = '2026-12-06T13:45:00Z', WEEK_AT = '2026-12-07T06:45:00Z'
const FG: Record<string, string> = { subtle: '#7c7b78', warning: '#e2a54a', error: '#e5675e' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const runs = (rs: Run[]) => rs.map(r => `<span style="color:${FG[r.fg ?? ''] ?? r.fg ?? '#e6e4df'}">${esc(r.text)}</span>`).join('')

function bars(look: Look, u: Usage): Run[][] {
  return [
    bar('5h ', u.five, 8, heat(u.five, colorsOf(look).body), countdown(FIVE_AT, NOW)),
    bar('7d ', u.week, 8, heat(u.week, '#5DCAA5'), countdown(WEEK_AT, NOW)),
    bar('ctx', u.ctx, 8, heat(u.ctx, '#7F77DD')),
  ]
}

/** The critter as the desktop draws it: part-cell rectangles. */
function critter(look: Look, cols: number, rows: number, mood: Mood = 'chill', frame = 20): string {
  const tr = trace(cols, rows, frame, mood, look.hat)
  const rects = pixels(tr, look, 0).map(q =>
    `<div style="position:absolute;left:${q.x * CW}px;top:${q.y * CH}px;width:${q.w * CW + 0.3}px;height:${q.h * CH + 0.3}px;background:${q.c}"></div>`)
  const ov = tr.overlay.map(o => `<div class="mono" style="position:absolute;left:${o.col * CW}px;top:${o.row * CH}px;color:${o.fg}">${esc(o.ch)}</div>`)
  return `<div style="position:relative;width:${cols * CW}px;height:${rows * CH}px">${rects.join('')}${ov.join('')}</div>`
}

type Corner = { look: Look; size: [number, number]; mood: Mood; usage: Usage; place: 'box' | 'under' | 'beside' | 'above'; inRow: boolean; band?: boolean }

function cornerHtml(c: Corner): string {
  const bs = bars(c.look, c.usage)
  const barsEl = c.inRow
    ? `<div class="mono">${bs.map(runs).join('<span>  </span>')}</div>`
    : `<div class="mono">${bs.map(b => `<div>${runs(b)}</div>`).join('')}</div>`
  const art = critter(c.look, c.size[0], c.size[1], c.mood)
  if (c.place === 'box') {
    return `<div style="display:flex;justify-content:space-between;align-items:flex-end;padding-left:${(BOX.left + 2) * CW}px;padding-right:${(PANE - BOX.left - BOX.width) * CW}px">${barsEl}${art}</div>`
  }
  const right = `padding-right:${(PANE - BOX.left - BOX.width) * CW}px`
  if (c.place === 'beside') return `<div style="display:flex;justify-content:flex-end;align-items:flex-end;gap:${2 * CW}px;${right}">${barsEl}${art}</div>`
  const parts = c.place === 'above' ? [barsEl, art] : [art, barsEl]
  return `<div style="display:flex;flex-direction:column;align-items:flex-end;${right}">${parts.join('')}</div>`
}

const pill = (t: string, chev = true) => `<span class="pill">${t}${chev ? ' <span class="chev">⌄</span>' : ''}</span>`
const field = (label: string, ...items: string[]) => `<span class="lab">${label}</span>${items.join('')}`
function band(c: Corner): string {
  const row = (label: string, body: string) => `<div class="row"><span class="rl">${label}</span><span class="rb">${body}</span></div>`
  return `<div class="band" style="margin:0 ${(PANE - BOX.left - BOX.width) * CW}px 8px ${BOX.left * CW}px">
    <div class="hdr"><span><b>Usage buddy</b><span class="dim">  live preview: the buddy beside the prompt</span></span>
      <span><span class="btn">Reset</span><span class="btn primary">Done</span></span></div>
    ${row('Look', field('Size', pill('Large')) + field('Palette', pill(c.look.palette)) + field('Hat', pill(c.look.hat)))}
    ${row('Colours', field('Body', '<span class="input">#rrggbb</span><span class="btn sm">set</span>') + field('Gear', '<span class="input">#rrggbb</span><span class="btn sm">set</span>'))}
    ${row('Display', field('Body fill', pill('off')) + field('Animation', pill('on')) + field('Background', pill('dark')))}
    ${row('Bars', field('Position', pill('Box left')) + field('Layout', pill('Auto')))}
    ${row('Show', '<span class="btn">● 5h</span><span class="btn">● 7d</span><span class="btn">● ctx</span><span class="btn dimb">Hide buddy</span>')}
  </div>`
}

function page(c: Corner): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#191919;color:#e6e4df;font:14px -apple-system,BlinkMacSystemFont,sans-serif;width:${PANE * CW}px}
  .mono{font:12.4px/${CH}px "SF Mono",Menlo,monospace;white-space:pre}
  .chat{padding:22px ${(PANE - BOX.left - BOX.width) * CW}px 18px ${BOX.left * CW}px;color:#c9c7c2;line-height:1.55}
  .you{margin-left:auto;width:max-content;background:#2b2b29;border-radius:14px;padding:8px 14px;margin-bottom:14px}
  .box{margin:0 ${(PANE - BOX.left - BOX.width) * CW}px 0 ${BOX.left * CW}px;height:54px;border:1px solid #3a3a38;border-radius:18px;background:#222221;display:flex;align-items:center;padding:0 18px;color:#77756f;font-size:15px}
  .foot{display:flex;justify-content:flex-end;gap:14px;padding:10px ${(PANE - BOX.left - BOX.width) * CW + 8}px 16px;color:#b8b6b0;font-size:13px}
  .band{background:#232322;border-radius:12px;padding:10px 12px;font-size:13.5px}
  .hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
  .dim,.lab,.rl{color:#8d8b86}.row{display:flex;align-items:center;margin:7px 0}.rl{width:76px;flex-shrink:0}
  .rb{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.lab{margin-left:8px}.rb>.lab:first-child{margin-left:0}
  .pill{background:#2e2e2c;border-radius:8px;padding:3px 9px}.chev{color:#8d8b86;font-size:11px}
  .btn{background:#363634;border-radius:8px;padding:4px 11px;margin-left:6px}.rb>.btn:first-child{margin-left:0}
  .btn.primary{background:#f2f0ea;color:#1a1a1a}.btn.sm{padding:3px 8px}.dimb{color:#9a9893}
  .input{background:#2b2b29;border-radius:8px;padding:3px 10px;width:120px;color:#6f6d68}
  </style></head><body>
  <div class="chat"><div class="you">Tidy up the date parser and add tests for leap years</div>
  Done. I split <code>parseDate</code> into two smaller functions and added six tests, including Feb 29 on leap and non-leap years. All tests pass.</div>
  ${cornerHtml(c)}
  ${c.band ? band(c) : ''}
  <div class="box">Type / for commands</div>
  <div class="foot"><span>Opus 5.5</span><span style="color:#8d8b86">Medium</span><span>Auto</span></div>
  </body></html>`
}

if (import.meta.main) {
  const look = (palette: Palette, hat: Hat): Look => ({ palette, hat, fillBody: false })
  const L: [number, number] = [20, 10]
  const scenes: Record<string, Corner> = {
    hero: { look: look('clay', 'phones'), size: L, mood: 'chill', usage: CALM, place: 'box', inRow: true },
    settings: { look: look('sunny', 'cap'), size: L, mood: 'chill', usage: CALM, place: 'box', inRow: true, band: true },
    'stacked-beside': { look: look('lilac', 'sprout'), size: L, mood: 'chill', usage: CALM, place: 'beside', inRow: false },
    sweating: { look: look('sunny', 'glasses'), size: L, mood: 'sweat', usage: { five: 86, week: 61, ctx: 72 }, place: 'box', inRow: true },
    asleep: { look: look('lilac', 'beanie'), size: L, mood: 'asleep', usage: { five: 100, week: 74, ctx: 40 }, place: 'box', inRow: true },
    'bars-under': { look: look('mint', 'bow'), size: L, mood: 'chill', usage: CALM, place: 'under', inRow: true },
  }
  const tmp = join(tmpdir(), 'usage-buddy-scenes')
  mkdirSync(tmp, { recursive: true }); mkdirSync('assets/screens', { recursive: true })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  for (const [name, c] of Object.entries(scenes)) {
    const html = join(tmp, `${name}.html`)
    writeFileSync(html, page(c))
    const height = (c.band ? 600 : 380) + (c.place === 'under' || c.place === 'above' ? CH : 0)
    execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2',
      `--window-size=${Math.round(PANE * CW)},${height}`, `--screenshot=${process.cwd()}/assets/screens/${name}.png`, `file://${html}`], { stdio: 'ignore' })
    console.log(`assets/screens/${name}.png`)
  }
}
