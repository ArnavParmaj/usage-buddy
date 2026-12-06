// The Client the corner draws: owns the animation clock and a frame cache, so
// the hooks module only sends new props when a reading changes.
//
// Tracing a frame is slow in the mod runtime, so each mood is a fixed loop:
// the first pass traces one frame per tick, every later pass replays the cache.
import type { ClientModule, ClientSurface } from 'claude-code'

import type { BuddyLook, Reading } from '../types'
import { bar, countdown, heat, pickMood } from './mood'
import { LOOP, colorsOf, compose, pixels, trace } from './render'
import type { Mood, Overlay, Rect, Run, Trace } from './render'

export type BuddyProps = {
  reading: Reading | null
  look: BuddyLook
  isWorking: boolean
  isStale: boolean
  artCols: number
  artRows: number
  barWidth: number
  /** Bars side by side in one row (wide corner) or stacked one per row. */
  barsInRow?: boolean
  /** Where the bars sit against the critter. Absent: under. */
  place?: 'box' | 'under' | 'beside' | 'above'
  /** Set when the bars sit beside the critter: the columns to span, bars at the left. */
  span?: number
  padLeft?: number
  /** The float reaches one row down over the message box, to learn its edges. */
  overBox?: boolean
  /** Draw the critter as part-cell Boxes (desktop) instead of block glyphs (terminal). */
  fine: boolean
}

type State = { frame: number; now: number }
type Art = { glyphs: Run[][] } | { rects: Rect[]; overlay: Overlay[]; cols: number; rows: number }
type Loop = { traces: (Trace | undefined)[]; composed: (Art | undefined)[]; composedFor: string }

const FRAME_MS = 66 // ~15 fps
const KEEP = 3 // loops kept: the current mood and the ones it moves between
const loops = new Map<string, Loop>()
// The newest props, for the timer: it outlives the render that set it up.
let latest: BuddyProps

function loopFor(key: string, length: number): Loop {
  let l = loops.get(key)
  if (!l) {
    l = { traces: new Array(length), composed: new Array(length), composedFor: '' }
    loops.set(key, l)
    while (loops.size > KEEP) loops.delete(loops.keys().next().value!)
  }
  return l
}

/** The art for this tick: traces at most one new frame, else replays. */
export function frameArt(p: BuddyProps, mood: Mood, frame: number): Art | undefined {
  if (p.artRows <= 0) return undefined
  const len = LOOP[mood]
  const l = loopFor(`${mood}|${p.look.hat}|${p.artCols}x${p.artRows}`, len)
  const fill = p.look.fillBody ? Math.round(p.reading?.five?.pct ?? 0) : 0
  const lookKey = `${p.look.palette}|${p.look.fillBody}|${fill}|${p.look.bg ?? ''}|${p.look.body ?? ''}|${p.look.gear ?? ''}|${p.fine}`
  if (l.composedFor !== lookKey) { l.composed = new Array(len); l.composedFor = lookKey }
  const i = frame % len
  if (!l.traces[i]) l.traces[i] = trace(p.artCols, p.artRows, i, mood, p.look.hat)
  const tr = l.traces[i]!
  return (l.composed[i] ??= p.fine
    ? { rects: pixels(tr, p.look, fill), overlay: tr.overlay, cols: tr.cols, rows: tr.rows }
    : { glyphs: compose(tr, p.look, fill) })
}

const still = (p: BuddyProps, surface: ClientSurface<State>) => surface.isMotionReduced || p.look.motion === false

function tick(props: () => BuddyProps, surface: ClientSurface<State>) {
  const s = surface.state ?? { frame: 0, now: Date.now() }
  const now = Date.now()
  if (!surface.isWindowFocused || still(props(), surface)) {
    // hold still, but keep the countdown honest once a second
    if (Math.floor(now / 1000) !== Math.floor(s.now / 1000)) surface.setState({ frame: s.frame, now })
    return
  }
  surface.setState({ frame: s.frame + 1, now })
}

const Buddy: ClientModule<BuddyProps, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  latest = props
  if (surface.state === undefined) {
    surface.every(FRAME_MS, () => tick(() => latest, surface))
    surface.setState({ frame: 0, now: Date.now() })
  }
  const { frame, now } = surface.state ?? { frame: 0, now: Date.now() }
  const { reading: r, look } = props
  const mood = pickMood(r, props.isWorking, now)
  const line = (runs: Run[]) => (
    <Text>
      {runs.map(x => (
        <Text color={x.fg} backgroundColor={x.bg}>
          {x.text}
        </Text>
      ))}
    </Text>
  )
  const art = frameArt(props, mood, still(props, surface) ? 0 : frame)
  const w = props.barWidth
  // a reading carried over from the last session shows in grey until a fresh one arrives
  const tint = (pct: number | undefined, normal: string) => (props.isStale ? 'subtle' : heat(pct, normal))
  const shows = (b: '5h' | '7d' | 'ctx') => !look.hideBars?.includes(b)
  const bars: Run[][] = w <= 0 ? [] : [
    shows('5h') && bar('5h ', r?.five?.pct, w, tint(r?.five?.pct, colorsOf(look).body), countdown(r?.five?.resetsAt, now)),
    shows('7d') && bar('7d ', r?.week?.pct, w, tint(r?.week?.pct, '#5DCAA5'), countdown(r?.week?.resetsAt, now)),
    shows('ctx') && bar('ctx', r?.ctx, w, tint(r?.ctx, '#7F77DD')),
  ].filter((b): b is Run[] => !!b)

  const barsEl = props.barsInRow ? bars.length > 0 && line(bars.flatMap((b, i) => (i ? [{ text: '  ' }, ...b] : b))) : bars.map(line)
  const artEl = (
    <Box flexDirection="column">
      {art && 'glyphs' in art && art.glyphs.map(line)}
      {art && 'rects' in art && (
        <Box width={art.cols} height={art.rows}>
          {art.rects.map(q => (
            <Box position="absolute" left={q.x} top={q.y} right={art.cols - q.x - q.w} bottom={art.rows - q.y - q.h} backgroundColor={q.c} />
          ))}
          {art.overlay.map(o => (
            <Box position="absolute" left={o.col} top={o.row} width={1} height={1}>
              <Text color={o.fg}>{o.ch}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  )
  if (props.span) {
    // bars along the message box's left, the critter at its right, both resting on it.
    // The float reaches one row down over the box; on desktop that row reports the box's
    // edges (it is cut there, so nothing draws). Without a report, span the whole pane.
    const box = props.overBox ? messageBox(surface.beneath, surface.rows, props.span) : undefined
    const left = box ? box.x : 0
    const right = box ? Math.max(0, props.span - box.x - box.columns) : 0
    return (
      <Box flexDirection="column" width={props.span}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" paddingLeft={left + (props.padLeft ?? 0)} paddingRight={right}>
          <Box>{barsEl}</Box>
          {artEl}
        </Box>
        {props.overBox && <Text> </Text>}
      </Box>
    )
  }
  const barsCol = <Box flexDirection="column">{barsEl}</Box>
  if (props.place === 'beside' || props.place === 'box') {
    return (
      <Box flexDirection="row" alignItems="flex-end">
        <Box paddingRight={2}>{barsCol}</Box>
        {artEl}
      </Box>
    )
  }
  return (
    <Box flexDirection="column" alignItems="flex-end">
      {props.place === 'above' && barsCol}
      {artEl}
      {props.place !== 'above' && barsCol}
    </Box>
  )
}

export function messageBox(beneath: ClientSurface['beneath'], rows: number, span: number) {
  const last = rows - 1
  return beneath
    .filter(b => b.kind === 'interface' && b.y <= last && b.y + b.rows > last && b.columns >= span / 3)
    .sort((a, b) => b.columns - a.columns)[0]
}

export default Buddy
