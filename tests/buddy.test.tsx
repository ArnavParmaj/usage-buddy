import { describe, expect, mock, test } from 'claude-code/testing'
import type { On, UsageUnit } from 'claude-code'

import { bar, countdown, crossed90, didReset, pickMood } from '../hooks/mood'
import { messageBox } from '../hooks/buddy'
import { LOOP, compose, pixels, renderCritter, trace } from '../hooks/render'

// The test runtime prints console output; the mod's types leave it out.
declare const console: { log: (s: string) => void }

const NOW = Date.parse('2026-12-05T12:00:00Z')
const IN_2H = new Date(NOW + 2 * 3600_000 + 5 * 60_000).toISOString()

const measure = (five: number, week: number, ctx: number) => ({
  context: { window: 200_000, tokens: ctx * 2000, percent: ctx },
  rateLimits: [
    { kind: 'five_hour', percentUsed: five, resetsAt: IN_2H },
    { kind: 'seven_day', percentUsed: week },
  ],
  changed: ['rateLimits', 'context'] as UsageUnit[],
})

const CORNER = (isWorking = false, floatRows = 20, floatColumns = 60) =>
  ({
    plugin: 'usage-buddy',
    component: 'BesidePrompt',
    props: { maxColumns: 0, floatRows, floatColumns, isWorking, view: {} },
  }) as const

function engine(on: On, store: Record<string, unknown> = {}) {
  mock.store(on, store)
  mock.clock(on, { now: NOW })
  on('command.register', () => ({ value: { command: 'buddy' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('ui.toast', () => ({ value: undefined }))
}

describe('mood', () => {
  test('follows the fuller window', async () => {
    const r = (five: number, week = 0) => ({ at: NOW, five: { pct: five }, week: { pct: week } })
    expect(pickMood(null, false, NOW)).toBe('unknown')
    expect(pickMood({ at: NOW, ctx: 30 }, true, NOW)).toBe('busy')
    expect(pickMood({ at: NOW, ctx: 30 }, false, NOW)).toBe('chill')
    expect(pickMood(r(10), false, NOW)).toBe('chill')
    expect(pickMood(r(10), true, NOW)).toBe('busy')
    expect(pickMood(r(60), false, NOW)).toBe('warm')
    expect(pickMood(r(10, 85), true, NOW)).toBe('sweat')
    expect(pickMood(r(100), true, NOW)).toBe('asleep')
    expect(pickMood({ ...r(2), partyAt: NOW - 1000 }, false, NOW)).toBe('party')
    expect(pickMood({ ...r(2), partyAt: NOW - 60_000 }, false, NOW)).toBe('chill')
  })

  test('spots a reset and the 90% line', async () => {
    const a = { at: 0, five: { pct: 97 } }, b = { at: 1, five: { pct: 4 } }
    expect(didReset(a, b)).toBe(true)
    expect(didReset(b, a)).toBe(false)
    expect(crossed90({ at: 0, five: { pct: 89 } }, { at: 1, five: { pct: 90 } })).toBe(true)
    expect(crossed90({ at: 0, five: { pct: 91 } }, { at: 1, five: { pct: 95 } })).toBe(false)
  })

  test('bars fill in eighths and countdowns read short', async () => {
    const text = (p?: number, tail = '') => bar('5h ', p, 8, 'red', tail).map(r => r.text).join('')
    expect(text(50)).toBe('5h  ████────  50%       ')
    expect(text(56.25)).toBe('5h  ████▌───  56%       ')
    expect(text(100, '1h12m')).toBe('5h  ████████ 100% 1h12m ')
    expect(text(undefined)).toBe('5h  ────────   --       ')
    // rows line up whatever the tail
    expect(new Set([text(3), text(100, '10d23h'), text(undefined)].map(t => t.length)).size).toBe(1)
    expect(countdown(IN_2H, NOW)).toBe('2h05m')
    expect(countdown(new Date(NOW + 3 * 86400_000).toISOString(), NOW)).toBe('3d0h')
    expect(countdown(new Date(NOW - 1).toISOString(), NOW)).toBe('now')
  })
})

describe('renderer', () => {
  test('fills the asked size and is deterministic', async () => {
    const look = { palette: 'clay', hat: 'phones', fillBody: true } as const
    const a = renderCritter(24, 12, 1.5, 'party', look, 40)
    const b = renderCritter(24, 12, 1.5, 'party', look, 40)
    expect(a).toHaveLength(12)
    for (const row of a) expect(row.map(r => r.text).join('')).toHaveLength(24)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a).length).toBeLessThan(60_000)
  })
})

describe('renderer cost', () => {
  test('tracing a frame, and replaying a composed one, stay cheap in the mod runtime', async () => {
    const look = { palette: 'clay', hat: 'phones', fillBody: true } as const
    for (let i = 0; i < 3; i++) trace(28, 14, i, 'busy', 'phones')
    let start = Date.now()
    const traces = Array.from({ length: 16 }, (_, i) => trace(28, 14, i, 'busy', 'phones'))
    const traceMs = (Date.now() - start) / traces.length
    start = Date.now()
    for (const t of traces) compose(t, look, 40)
    const composeMs = (Date.now() - start) / traces.length
    console.log(`trace ${traceMs.toFixed(1)} ms, compose ${composeMs.toFixed(1)} ms per frame`)
    expect(traceMs).toBeLessThan(15)
    expect(composeMs).toBeLessThan(5)
  })
})

describe('hats', () => {
  test('every hat changes the drawing, and the eyes stay open behind glasses', async () => {
    const draw = (hat: 'none' | 'phones' | 'beanie' | 'sprout' | 'cap' | 'crown' | 'bow' | 'glasses') =>
      JSON.stringify(pixels(trace(16, 8, 0, 'chill', hat), { palette: 'clay', hat, fillBody: false }, 0))
    const bare = draw('none')
    const all = (['phones', 'beanie', 'sprout', 'cap', 'crown', 'bow', 'glasses'] as const).map(draw)
    for (const d of all) expect(d).not.toBe(bare)
    expect(new Set(all).size).toBe(all.length)
    // eyes are near-black: #22-ish; glasses must not cover them
    const dark = (d: string) => (d.match(/"#[0-3][0-9a-f][0-3][0-9a-f][0-3][0-9a-f]"/g) ?? []).length
    expect(dark(draw('glasses'))).toBeGreaterThanOrEqual(dark(bare) - 2)
  })
})

describe('desktop pixels', () => {
  test('tile the critter as merged rectangles, inside the tree limits', async () => {
    const look = { palette: 'clay', hat: 'phones', fillBody: false } as const
    let most = 0
    for (const mood of Object.keys(LOOP) as (keyof typeof LOOP)[]) for (const i of [0, 7, 20]) {
      const rects = pixels(trace(16, 8, i, mood, 'phones'), look, 0)
      most = Math.max(most, rects.length)
      for (const r of rects) {
        expect(r.x >= 0 && r.x + r.w <= 16 && r.y >= 0 && r.y + r.h <= 8).toBe(true)
        expect(r.c).toMatch(/^#[0-9a-f]{6}$/)
      }
    }
    console.log(`at most ${most} rectangles a frame`)
    expect(most).toBeGreaterThan(50)
    expect(most).toBeLessThan(900) // a Client tree holds 20,000 nodes and 100,000 characters
  })
})

describe('corner', () => {
  test('draws the critter and three bars after a measurement', async ($, on) => {
    engine(on)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.session.measure(measure(62, 21, 37))

    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...CORNER(), surface })
      const client = await ui.find({ type: 'Client', key: 'buddy' })
      expect(client?.props.module).toBe('hooks/buddy.tsx')
      expect((await ui.find({ in: 'buddy', type: 'Text', text: /^5h .* 62% \S+ *$/ }))?.text).toBeDefined()
      expect((await ui.find({ in: 'buddy', type: 'Text', text: /^7d .* 21% +$/ }))?.text).toBeDefined()
      expect((await ui.find({ in: 'buddy', type: 'Text', text: /^ctx .* 37% +$/ }))?.text).toBeDefined()
      // desktop draws the critter as filled Boxes, the terminal as block glyphs
      const filled = (await ui.findAll({ in: 'buddy', type: 'Box' })).filter(b => b.props.backgroundColor)
      const blocks = (await ui.findAll({ in: 'buddy', type: 'Text' })).filter(t => /[▀▄▌▐▘▝▖▗]/.test(t.text ?? ''))
      expect(surface === 'desktop' ? filled.length > 50 && blocks.length === 0 : filled.length === 0 && blocks.length > 0).toBe(true)
      await ui.advance(500)
      await ui.unmount()
    }
  })

  test('puts the bars side by side when the corner is wide, else stacks them', async ($, on) => {
    engine(on)
    await $.session.measure(measure(62, 21, 37))
    const rowsOf = async (columns: number) => {
      const ui = await $.ui.mount({ ...CORNER(false, 20, columns), surface: 'desktop' })
      const texts = (await ui.findAll({ in: 'buddy', type: 'Text' })).map(t => t.text ?? '')
      await ui.unmount()
      return texts.filter(t => /^(5h|7d|ctx) .*%/.test(t))
    }
    const wide = await rowsOf(100)
    expect(wide).toHaveLength(1)
    expect(wide[0]).toMatch(/^5h .* 62% \S+ +7d .* 21% +ctx .* 37%/)
    expect(await rowsOf(60)).toHaveLength(3)
  })

  test('on a wide box the bars sit at its left and the critter rests at its right', async ($, on) => {
    engine(on)
    await $.session.measure(measure(62, 21, 37))
    const props = async (columns: number) => {
      const ui = await $.ui.mount({ ...CORNER(false, 20, columns), surface: 'desktop' })
      const p = (await ui.find({ type: 'Client', key: 'buddy' }))?.props.props as { span?: number; artCols: number }
      await ui.unmount()
      return p
    }
    expect(await props(120)).toMatchObject({ span: 120, artCols: 16 }) // 2 + 76 + 2 + 16 fits
    expect(await props(90)).toMatchObject({ span: 90, barsInRow: false }) // no room for a row: stacked beside it
    expect((await props(40)).span).toBeUndefined() // too narrow: critter above the bars
  })

  test('the bars go where the look puts them, in the orientation it asks for', async ($, on) => {
    engine(on)
    await $.session.measure(measure(62, 21, 37))
    const corner = async (args: string, columns = 120) => {
      await $.command.run({ command: 'buddy', args, origin: { kind: 'human' } } as never)
      const ui = await $.ui.mount({ ...CORNER(false, 20, columns), surface: 'desktop' })
      const p = (await ui.find({ type: 'Client', key: 'buddy' }))?.props.props as { span?: number; place?: string; barsInRow?: boolean }
      await ui.unmount()
      return p
    }
    expect(await corner('bars under')).toMatchObject({ place: 'under', barsInRow: true })
    expect((await corner('bars under')).span).toBeUndefined()
    expect(await corner('bars above stack')).toMatchObject({ place: 'above', barsInRow: false })
    expect(await corner('bars beside row')).toMatchObject({ place: 'beside', barsInRow: true })
    expect(await corner('bars beside row', 60)).toMatchObject({ place: 'beside', barsInRow: false }) // no room for a row
    expect(await corner('bars beside', 36)).toMatchObject({ place: 'under' }) // no room beside: under it
    expect(await corner('bars box auto')).toMatchObject({ place: 'box', span: 120, barsInRow: true })
  })

  test('on desktop it lines up with the message box the surface reports under its last row', async ($, on) => {
    engine(on)
    await $.session.measure(measure(62, 21, 37))
    const ui = await $.ui.mount({ ...CORNER(false, 20, 120), surface: 'desktop' })
    expect((await ui.find({ type: 'Client', key: 'buddy' }))?.props.props).toMatchObject({ overBox: true })
    await ui.resize({ columns: 120, rows: 9 })
    const pad = async () => (await ui.findAll({ in: 'buddy', type: 'Box' })).map(b => b.props.paddingLeft).find(v => v !== undefined)
    expect(await pad()).toBe(2) // nothing reported: the pane's left edge
    await ui.setBeneath([{ x: 30, y: 8, columns: 80, rows: 1, kind: 'interface' }, { x: 0, y: 2, columns: 9, rows: 1, kind: 'conversation' }])
    expect(await pad()).toBe(32)
    expect(messageBox([{ x: 5, y: 3, columns: 4, rows: 1, kind: 'interface' }], 9, 120)).toBeUndefined()
    await ui.unmount()
  })

  test('shows bars without the critter when the corner is short', async ($, on) => {
    engine(on)
    await $.session.measure(measure(10, 5, 5))
    const ui = await $.ui.mount({ ...CORNER(false, 6), surface: 'desktop' })
    const texts = (await ui.findAll({ in: 'buddy', type: 'Text' })).map(t => t.text)
    expect(texts.some(t => t.includes('▀'))).toBe(false)
    expect(texts.some(t => t.startsWith('ctx'))).toBe(true)
    await ui.unmount()
  })

  test('steps aside when there is no room', async ($, on) => {
    engine(on)
    const ui = await $.ui.mount({ ...CORNER(false, 20, 10), surface: 'desktop' })
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    await ui.unmount()
  })

  test('brings back the last session\'s reading, in grey until a fresh one', async ($, on) => {
    engine(on, { reading: { at: NOW - 3600_000, five: { pct: 44 } }, look: { palette: 'mint', hat: 'beanie', fillBody: false } })
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ ...CORNER(), surface: 'desktop' })
    expect((await ui.find({ in: 'buddy', type: 'Text', text: /^5h .* 44%/ }))?.text).toBeDefined()
    expect((await ui.find({ in: 'buddy', type: 'Text', text: /^███[▏▎▍▌▋▊▉]$/ }))?.props.color).toBe('subtle')
    await $.session.measure(measure(45, 5, 5))
    expect((await ui.find({ in: 'buddy', type: 'Text', text: /^███[▏▎▍▌▋▊▉]$/ }))?.props.color).toBe('#3FB68B')
    await ui.unmount()
  })

  test('declines a malformed stored value', async ($, on) => {
    engine(on, { reading: 'garbage', look: { palette: 'neon' } })
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ ...CORNER(), surface: 'desktop' })
    expect((await ui.find({ in: 'buddy', type: 'Text', text: /^5h .*--/ }))?.text).toBeDefined()
    await ui.unmount()
  })
})

describe('settings', () => {
  test('a size that does not fit steps down; a bar beside the critter takes no row', async ($, on) => {
    engine(on, { look: { palette: 'clay', hat: 'phones', fillBody: false, size: 'l', hideBars: ['7d', 'ctx'] } })
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.session.measure(measure(30, 5, 5))
    const size = async (rows: number) => {
      const ui = await $.ui.mount({ ...CORNER(false, rows), surface: 'desktop' })
      const p = (await ui.find({ type: 'Client', key: 'buddy' }))?.props.props as { artCols: number; artRows: number } | undefined
      const bars = (await ui.findAll({ in: 'buddy', type: 'Text' })).filter(t => /^(5h|7d|ctx) .*%/.test(t.text ?? '')).length
      await ui.unmount()
      return [p?.artCols ?? 0, p?.artRows ?? 0, bars]
    }
    // one bar fits beside the critter in 60 columns, so it takes no row of its own
    expect(await size(20)).toEqual([20, 10, 1]) // L
    expect(await size(10)).toEqual([20, 10, 1]) // L still fits
    expect(await size(8)).toEqual([16, 8, 1]) // L needs 10 rows: M
    expect(await size(7)).toEqual([14, 7, 1]) // then S
    expect(await size(5)).toEqual([0, 0, 1]) // bar alone
  })
})

const BAND = (surface: 'terminal' | 'desktop' | 'mobile', hasSurvey = false) =>
  ({
    plugin: 'usage-buddy',
    component: 'AbovePrompt',
    surface,
    props: { hasSurvey, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 90, scroll: { offset: 0, bodyRows: 12 }, view: {} },
  }) as const

describe('settings band', () => {
  test('/buddy pops it up; picks change the corner; Done puts it away', async ($, on) => {
    engine(on)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.session.measure(measure(30, 5, 5))
    const band = await $.ui.mount(BAND('desktop'))
    expect(await band.find({ type: 'Select', key: 'size' })).toBeUndefined() // down until asked
    await $.command.run({ command: 'buddy', args: '', origin: { kind: 'human' } } as never)
    expect(await band.find({ type: 'Select', key: 'size' })).toBeDefined()

    await band.select({ key: 'size', value: 'l' })
    await band.select({ key: 'palette', value: 'mint' })
    await band.input({ key: 'body', text: '#FF8800', kind: 'submit' })
    await band.input({ key: 'gear', text: 'orange', kind: 'submit' }) // refused: not a hex colour
    await band.select({ key: 'motion', value: 'off' })
    await band.press({ key: 'bar-ctx' })
    expect((await band.find({ type: 'Button', key: 'bar-ctx' }))?.props.label).toBe('○ ctx')

    const corner = await $.ui.mount({ ...CORNER(), surface: 'desktop' })
    const props = (await corner.find({ type: 'Client', key: 'buddy' }))?.props.props as { artCols: number; look: Record<string, unknown> }
    expect(props.artCols).toBe(20)
    expect(props.look).toEqual({ palette: 'mint', hat: 'phones', fillBody: false, size: 'l', body: '#ff8800', motion: false, hideBars: ['ctx'] })

    await band.press({ key: 'reset' })
    expect((await corner.find({ type: 'Client', key: 'buddy' }))?.props.props).toMatchObject({ artCols: 16, look: { palette: 'clay' } })
    await band.press({ key: 'done' })
    expect(await band.find({ type: 'Select', key: 'size' })).toBeUndefined()
    await band.unmount()
    await corner.unmount()
  })

  test('draws on every surface, a phone included', async ($, on) => {
    engine(on)
    await $.command.run({ command: 'buddy', args: '', origin: { kind: 'human' } } as never)
    for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
      const band = await $.ui.mount(BAND(surface))
      expect(await band.find({ type: 'Button', key: 'done' })).toBeDefined()
      await band.unmount()
    }
  })
})

describe('/buddy', () => {
  test('reports usage and changes the look', async ($, on) => {
    engine(on)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.session.measure(measure(62, 21, 37))
    const run = (args: string) => $.command.run({ command: 'buddy', args, origin: { kind: 'human' } } as never)
    expect((await run(''))?.text).toMatch(/5-hour window: 62% used, resets in 2h0\dm/)
    expect((await run('color lilac hat sprout fill on'))?.text).toBe('Look: lilac, sprout, body fill on.')
    expect((await run('bg light'))?.text).toBe('Look: lilac, sprout, body fill on, background #faf9f5.')
    expect((await run('bg #10141a'))?.text).toBe('Look: lilac, sprout, body fill on, background #10141a.')
    expect((await run('bg blue'))?.text).toMatch(/Didn't understand/)
    expect((await run('size large color #ff8800 gear #112233 motion off bar 7d off'))?.text)
      .toBe('Look: lilac, sprout, body fill on, size L, body #ff8800, gear #112233, background #10141a, still, hiding 7d.')
    expect((await run('color mint'))?.text).toBe('Look: mint, sprout, body fill on, size L, background #10141a, still, hiding 7d.')
    expect((await run('reset'))?.text).toBe('Look: clay, phones, body fill off.')
    expect((await run('size huge'))?.text).toMatch(/Didn't understand/)
    expect((await run('color neon'))?.text).toMatch(/Didn't understand/)
    expect((await run('hide'))?.text).toMatch(/Hidden/)
    const ui = await $.ui.mount({ ...CORNER(), surface: 'desktop' })
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    await ui.unmount()
  })
})
