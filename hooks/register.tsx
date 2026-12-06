import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, SessionMeasureInput, SessionUsage } from 'claude-code'

import type { BuddyLook, Reading } from '../types'
import type { BuddyProps } from './buddy'
import { TAIL, crossed90, didReset, summary } from './mood'
import { BACKGROUNDS } from './render'

const DEFAULT_LOOK: BuddyLook = { palette: 'clay', hat: 'phones', fillBody: false }
const PALETTES = ['clay', 'mint', 'lilac', 'sunny'] as const
const HATS = ['phones', 'beanie', 'sprout', 'cap', 'crown', 'bow', 'glasses', 'none'] as const
const HEX6 = /^#[0-9a-f]{6}$/
const SIZES = ['s', 'm', 'l'] as const
const BARS = ['5h', '7d', 'ctx'] as const
const PLACES = ['box', 'under', 'beside', 'above'] as const
const DIRS = ['auto', 'row', 'stack'] as const
const PLACE_NAMES = { box: 'Box left', under: 'Under buddy', beside: 'Beside buddy', above: 'Above buddy' }
const DIR_NAMES = { auto: 'Auto', row: 'Row', stack: 'Stacked' }
/** Critter size in cells; a size that doesn't fit falls back to the next smaller. */
const ART: Record<(typeof SIZES)[number], [cols: number, rows: number]> = { s: [14, 7], m: [16, 8], l: [20, 10] }

// Change a shape tag when that value's fields change: it declines what an
// earlier version stored, which outlives a reload.
const reading = atom({ plugin: 'usage-buddy', key: 'reading' } as const, null, { shape: 'reading-1' })
const look = atom({ plugin: 'usage-buddy', key: 'look' } as const, DEFAULT_LOOK, { shape: 'look-1' })
const isHidden = atom({ plugin: 'usage-buddy', key: 'isHidden' } as const, false)
const isSettingsOpen = atom({ plugin: 'usage-buddy', key: 'isSettingsOpen' } as const, false)
const isStale = atom({ plugin: 'usage-buddy', key: 'isStale' } as const, false)

const BAR_WIDTH = 8
const BARS_COLS = 3 + 1 + BAR_WIDTH + 5 + 1 + TAIL // label, bar, percent, countdown
const BAR_GAP = 2 // blanks between bars side by side
const SIDE_PAD = 2 // blanks between the message box's left edge and the bars

function toReading(u: Pick<SessionMeasureInput | SessionUsage, 'rateLimits' | 'context'>, at: number): Reading {
  const win = (kind: string) => {
    const w = u.rateLimits.find(l => l.kind === kind)
    return w ? { pct: w.percentUsed, ...(w.resetsAt ? { resetsAt: w.resetsAt } : {}) } : undefined
  }
  const five = win('five_hour'), week = win('seven_day')
  return { at, ...(five ? { five } : {}), ...(week ? { week } : {}), ...(u.context.percent !== undefined ? { ctx: u.context.percent } : {}) }
}

/** Validates what the store hands back: it may be from an older version or edited by hand. */
function asReading(v: unknown): Reading | null {
  if (!v || typeof v !== 'object' || typeof (v as Reading).at !== 'number') return null
  return v as Reading
}

function asLook(v: unknown): BuddyLook {
  const l = (v ?? {}) as Partial<BuddyLook>
  return {
    palette: PALETTES.includes(l.palette as never) ? l.palette! : DEFAULT_LOOK.palette,
    hat: HATS.includes(l.hat as never) ? l.hat! : DEFAULT_LOOK.hat,
    fillBody: l.fillBody === true,
    ...(typeof l.bg === 'string' && HEX6.test(l.bg) ? { bg: l.bg } : {}),
    ...(SIZES.includes(l.size as never) ? { size: l.size } : {}),
    ...(typeof l.body === 'string' && HEX6.test(l.body) ? { body: l.body } : {}),
    ...(typeof l.gear === 'string' && HEX6.test(l.gear) ? { gear: l.gear } : {}),
    ...(l.motion === false ? { motion: false } : {}),
    ...(Array.isArray(l.hideBars) ? { hideBars: l.hideBars.filter(b => BARS.includes(b)) } : {}),
    ...(PLACES.includes(l.barPlace as never) && l.barPlace !== 'box' ? { barPlace: l.barPlace } : {}),
    ...(DIRS.includes(l.barDir as never) && l.barDir !== 'auto' ? { barDir: l.barDir } : {}),
  }
}

const SIZE_WORDS: Record<string, BuddyLook['size']> = { s: 's', small: 's', m: 'm', medium: 'm', l: 'l', large: 'l' }

/** One line naming the look, with only the settings that differ from the default. */
function describe(l: BuddyLook): string {
  const extra = [
    l.size && l.size !== 'm' ? `size ${l.size.toUpperCase()}` : '',
    l.body ? `body ${l.body}` : '',
    l.gear ? `gear ${l.gear}` : '',
    l.bg ? `background ${l.bg}` : '',
    l.motion === false ? 'still' : '',
    l.hideBars?.length ? `hiding ${l.hideBars.join(', ')}` : '',
    l.barPlace ? `bars ${PLACE_NAMES[l.barPlace].toLowerCase()}` : '',
    l.barDir ? (l.barDir === 'row' ? 'bars in a row' : 'bars stacked') : '',
  ].filter(Boolean)
  return `Look: ${l.palette}, ${l.hat}, body fill ${l.fillBody ? 'on' : 'off'}${extra.map(x => ', ' + x).join('')}.`
}

/** Changes the look everywhere at once: the corner (the settings' live preview) and the store. */
async function setLook($: EngineInterface, change: (l: BuddyLook) => BuddyLook) {
  const nextLook = asLook(change(await read($, look)))
  await update($, look, () => nextLook)
  await $.store.set('look', nextLook)
}

async function take($: EngineInterface, next: Reading) {
  const prev = await read($, reading)
  const party = didReset(prev, next) ? { partyAt: next.at } : prev?.partyAt ? { partyAt: prev.partyAt } : {}
  const merged = { ...next, ...party }
  await update($, reading, () => merged)
  await update($, isStale, () => false)
  await $.store.set('reading', merged)
  if (crossed90(prev, next)) $.ui.toast('Usage buddy: 90% of your 5-hour window is used')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'buddy',
      description: 'Usage buddy: show usage, or change its size, colours, hat, motion and bars',
      argumentHint: '[size s|m|l] [color clay|mint|lilac|sunny|#hex] [gear #hex] [hat …] [fill on|off] [motion on|off] [bar 5h|7d|ctx on|off] [bars box|under|beside|above|row|stack|auto] [bg dark|light|#hex] [reset] [hide|show]',
    })
    const [stored, storedLook] = await Promise.all([$.store.get('reading'), $.store.get('look')])
    const old = asReading(stored)
    if (old && (await read($, reading)) === null) {
      await update($, reading, () => old)
      await update($, isStale, () => true)
    }
    await update($, look, () => asLook(storedLook))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await take($, toReading(e, await $.clock.now()))
    return next(e)
  })

  on('command.run', { command: 'buddy' }, async ($, e) => {
    const words = e.args.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      // pops the settings up above the message box; the corner buddy is its live preview
      await update($, isSettingsOpen, () => true)
      return { text: summary(await read($, reading), await $.clock.now()), isTextDisplayOnly: true }
    }
    const cur = await read($, look)
    const nextLook = { ...cur }
    const notes: string[] = []
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!, v = words[i + 1]
      if (w === 'hide' || w === 'show') {
        await update($, isHidden, () => w === 'hide')
        notes.push(w === 'hide' ? 'Hidden. /buddy show brings it back.' : 'Shown.')
      } else if (w === 'color' && PALETTES.includes(v as never)) {
        nextLook.palette = v as BuddyLook['palette']; delete nextLook.body; delete nextLook.gear; i++
      } else if (w === 'hat' && HATS.includes(v as never)) {
        nextLook.hat = v as BuddyLook['hat']; i++
      } else if (w === 'fill' && (v === 'on' || v === 'off')) {
        nextLook.fillBody = v === 'on'; i++
      } else if (w === 'bg' && (v === 'dark' || v === 'light' || HEX6.test(v ?? ''))) {
        nextLook.bg = v === 'dark' || v === 'light' ? BACKGROUNDS[v] : v; i++
      } else if (w === 'color' && HEX6.test(v ?? '')) {
        nextLook.body = v; i++
      } else if (w === 'gear' && HEX6.test(v ?? '')) {
        nextLook.gear = v; i++
      } else if (w === 'size' && v && SIZE_WORDS[v]) {
        nextLook.size = SIZE_WORDS[v]; i++
      } else if (w === 'motion' && (v === 'on' || v === 'off')) {
        if (v === 'off') nextLook.motion = false
        else delete nextLook.motion
        i++
      } else if (w === 'bar' && BARS.includes(v as never) && (words[i + 2] === 'on' || words[i + 2] === 'off')) {
        const rest = (nextLook.hideBars ?? []).filter(b => b !== v)
        nextLook.hideBars = words[i + 2] === 'off' ? [...rest, v as (typeof BARS)[number]] : rest
        i += 2
      } else if (w === 'bars' && (PLACES.includes(v as never) || DIRS.includes(v as never))) {
        // one word or both, in either order: /buddy bars under stack
        for (let u = words[i + 1]; PLACES.includes(u as never) || DIRS.includes(u as never); u = words[++i + 1]) {
          if (PLACES.includes(u as never)) nextLook.barPlace = u as BuddyLook['barPlace']
          else nextLook.barDir = u as BuddyLook['barDir']
        }
      } else if (w === 'reset') {
        Object.assign(nextLook, DEFAULT_LOOK)
        for (const k of ['bg', 'size', 'body', 'gear', 'motion', 'hideBars', 'barPlace', 'barDir'] as const) delete nextLook[k]
      } else {
        return { text: `Didn't understand "${words.slice(i).join(' ')}". Try: /buddy size l, /buddy color mint, /buddy color #ff8800, /buddy hat beanie, /buddy motion off, /buddy bar 7d off, /buddy bars under, /buddy bars stack, /buddy reset.`, isTextDisplayOnly: true }
      }
    }
    await setLook($, () => nextLook)
    return { text: notes.join(' ') || describe(asLook(nextLook)), isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!(await read($, isSettingsOpen))) return next(e)
    const { Box, Text, Button, Select, Input } = $.ui.resolve(e)
    const lk = await read($, look)
    const hidden = await read($, isHidden)
    const set = (change: (l: BuddyLook) => BuddyLook) => void setLook($, change)
    const opts = (vals: readonly string[], names?: Record<string, string>) => vals.map(v => ({ value: v, label: names?.[v] ?? v }))
    const without = <K extends keyof BuddyLook>(l: BuddyLook, ...keys: K[]) => { const c = { ...l }; for (const k of keys) delete c[k]; return c }
    const hexField = (key: 'body' | 'gear', label: string) => (
      <Input
        key={key}
        label={label}
        placeholder="#rrggbb"
        value={lk[key] ?? ''}
        submitLabel="set"
        onSubmit={v => {
          const c = v.trim().toLowerCase()
          if (c === '') set(l => without(l, key))
          else if (HEX6.test(c)) set(l => ({ ...l, [key]: c }))
          else $.ui.toast(`"${v}" isn't a colour like #ff8800`)
        }}
      />
    )
    const barButton = (b: (typeof BARS)[number]) => {
      const isShown = !lk.hideBars?.includes(b)
      return (
        <Button key={`bar-${b}`} label={`${isShown ? '●' : '○'} ${b}`} dimColor={!isShown}
          onPress={() => set(l => ({ ...l, hideBars: isShown ? [...(l.hideBars ?? []), b] : (l.hideBars ?? []).filter(x => x !== b) }))} />
      )
    }
    const pick = (key: string, label: string, value: string, options: { value: string; label: string }[], onSelect: (v: string) => void) => (
      <Select key={key} label={label} value={value} options={options} onSelect={onSelect} />
    )
    // one labelled row; the label column keeps the rows lined up
    const row = (label: string, ...children: RenderChildren[]) => (
      <Box flexDirection="row" alignItems="center">
        <Box width={9} flexShrink={0}><Text dimColor>{label}</Text></Box>
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap="md" rowGap="sm">{children}</Box>
      </Box>
    )
    return (
      <Box flexDirection="column" rowGap="sm">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Text><Text bold>Usage buddy</Text><Text dimColor>  live preview: the buddy beside the prompt</Text></Text>
          <Box flexDirection="row" columnGap="sm">
            <Button key="reset" label="Reset" dimColor onPress={() => set(() => DEFAULT_LOOK)} />
            <Button key="done" label="Done" variant="primary" onPress={() => void update($, isSettingsOpen, () => false)} />
          </Box>
        </Box>
        {row('Look',
          pick('size', 'Size', lk.size ?? 'm', opts(SIZES, { s: 'Small', m: 'Medium', l: 'Large' }), v => set(l => ({ ...l, size: v as BuddyLook['size'] }))),
          pick('palette', 'Palette', lk.palette, opts(PALETTES), v => set(l => without({ ...l, palette: v as BuddyLook['palette'] }, 'body', 'gear'))),
          pick('hat', 'Hat', lk.hat, opts(HATS), v => set(l => ({ ...l, hat: v as BuddyLook['hat'] }))),
        )}
        {row('Colours',
          <Box width={26}>{hexField('body', 'Body')}</Box>,
          <Box width={26}>{hexField('gear', 'Gear')}</Box>,
        )}
        {row('Display',
          pick('fill', 'Body fill', lk.fillBody ? 'on' : 'off', opts(['on', 'off']), v => set(l => ({ ...l, fillBody: v === 'on' }))),
          pick('motion', 'Animation', lk.motion === false ? 'off' : 'on', opts(['on', 'off']), v => set(l => (v === 'off' ? { ...l, motion: false } : without(l, 'motion')))),
          pick('bg', 'Background', lk.bg === BACKGROUNDS.light ? 'light' : 'dark', opts(['dark', 'light']), v => set(l => ({ ...l, bg: BACKGROUNDS[v as 'dark' | 'light'] }))),
        )}
        {row('Bars',
          pick('place', 'Position', lk.barPlace ?? 'box', opts(PLACES, PLACE_NAMES), v => set(l => ({ ...l, barPlace: v as BuddyLook['barPlace'] }))),
          pick('dir', 'Layout', lk.barDir ?? 'auto', opts(DIRS, DIR_NAMES), v => set(l => ({ ...l, barDir: v as BuddyLook['barDir'] }))),
        )}
        {row('Show',
          barButton('5h'), barButton('7d'), barButton('ctx'),
          <Button key="hide" label={hidden ? 'Show buddy' : 'Hide buddy'} dimColor onPress={() => void update($, isHidden, h => !h)} />,
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (await read($, isHidden)) return next(e)
    // BesidePrompt is raised on these two; only they carry Client.
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    const { Box, Client } = $.ui.resolve(e)
    const { floatRows, floatColumns } = e.props
    // The bars go where the look says, side by side or stacked; the critter takes
    // its size, or the next smaller that fits. A place with no room for both falls
    // back to the critter above the bars.
    const lk = await read($, look)
    const place = lk.barPlace ?? 'box'
    const dir = lk.barDir ?? 'auto'
    const barCount = 3 - (lk.hideBars?.length ?? 0)
    const rowWidth = barCount * BARS_COLS + (barCount - 1) * BAR_GAP
    const sizes = SIZES.slice(0, SIZES.indexOf(lk.size ?? 'm') + 1).reverse()
    const pick = (cols: number, rows: number) => sizes.map(z => ART[z]).find(([c, r]) => cols >= c && rows >= r)
    // beside the critter: the bars' width and the extra pad in front of them
    const besideFit = (inRow: boolean, pad: number) =>
      barCount > 0 ? pick(floatColumns - pad - (inRow ? rowWidth : BARS_COLS) - BAR_GAP, floatRows) : undefined
    const autoRow = (pad: number) => floatColumns >= rowWidth + pad + BAR_GAP + ART.s[0]
    const sideways = place === 'box' || place === 'beside'
    const pad = place === 'box' ? SIDE_PAD : 0
    let inRow = dir === 'row' ? floatColumns >= rowWidth : dir === 'stack' ? false : sideways ? autoRow(pad) : floatColumns >= rowWidth
    let side = sideways ? besideFit(inRow, pad) : undefined
    if (sideways && !side && dir === 'auto' && inRow) { inRow = false; side = besideFit(false, pad) }
    if (sideways && !side) inRow = dir !== 'stack' && floatColumns >= rowWidth
    const barRows = barCount === 0 ? 0 : inRow ? 1 : barCount
    const showBars = barCount > 0 && floatColumns >= BARS_COLS && floatRows >= (side ? 0 : barRows)
    const fit = side ?? pick(floatColumns, floatRows - (showBars ? barRows : 0))
    const stackedPlace = side ? place : place === 'above' ? 'above' : 'under'
    if (!showBars && !fit) return next(e)
    const props: BuddyProps = {
      reading: await read($, reading),
      look: lk,
      isWorking: e.props.isWorking,
      isStale: await read($, isStale),
      artCols: fit ? fit[0] : 0,
      artRows: fit ? fit[1] : 0,
      barWidth: showBars ? BAR_WIDTH : 0,
      barsInRow: inRow,
      place: stackedPlace,
      ...(side && place === 'box' ? { span: floatColumns, padLeft: SIDE_PAD, overBox: e.surface === 'desktop' } : {}),
      fine: e.surface === 'desktop',
    }
    return (
      <Box position="absolute" anchor="above" right={0} bottom={props.overBox ? -1 : 0}>
        <Client key="buddy" module="./buddy.tsx" props={props} />
      </Box>
    )
  })
}
