// Pure logic: readings -> mood, bars and summary text. No engine calls here.
import type { Reading } from '../types'
import type { Mood, Run } from './render'

export const PARTY_MS = 4000

export function pickMood(r: Reading | null, isWorking: boolean, now: number): Mood {
  if (r?.partyAt && now - r.partyAt < PARTY_MS) return 'party'
  const p = peak(r)
  // No plan windows: an API-key session (ctx only) idles normally; no reading at all is '?'.
  if (p === undefined) return r?.ctx !== undefined ? (isWorking ? 'busy' : 'chill') : 'unknown'
  if (p >= 100) return 'asleep'
  if (p > 80) return 'sweat'
  if (isWorking) return 'busy'
  if (p >= 50) return 'warm'
  return 'chill'
}

/** The fuller of the two plan windows, or undefined with no reading. */
export function peak(r: Reading | null): number | undefined {
  const ps = [r?.five?.pct, r?.week?.pct].filter((p): p is number => p !== undefined)
  return ps.length ? Math.max(...ps) : undefined
}

/** A window reset when its percent fell sharply between two readings. */
export function didReset(prev: Reading | null, next: Reading): boolean {
  const drop = (a?: number, b?: number) => a !== undefined && b !== undefined && a - b >= 20
  return drop(prev?.five?.pct, next.five?.pct) || drop(prev?.week?.pct, next.week?.pct)
}

/** True when the reading crossed 90% of the 5-hour window. */
export function crossed90(prev: Reading | null, next: Reading): boolean {
  const a = prev?.five?.pct ?? 0, b = next.five?.pct ?? 0
  return a < 90 && b >= 90
}

export function countdown(resetsAt: string | undefined, now: number): string {
  if (!resetsAt) return ''
  const ms = Date.parse(resetsAt) - now
  if (!(ms > 0)) return 'now'
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  if (d > 0) return `${d}d${h}h`
  if (h > 0) return `${h}h${String(m % 60).padStart(2, '0')}m`
  return `${m}m`
}

const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']

export const TAIL = 6 // widest countdown, '23h59m' or '10d23h'

/**
 * One bar: `5h  ████▋─── 62% 1h12m`, filled in eighths of a cell. Every bar of
 * one width comes out the same length, so right-aligned rows line up.
 */
export function bar(label: string, pct: number | undefined, width: number, color: string, tail = ''): Run[] {
  const runs: Run[] = [{ text: label + ' ', fg: 'subtle' }]
  const end = (p: string) => ({ text: ` ${p.padStart(4)} ${tail.padEnd(TAIL).slice(0, TAIL)}` })
  if (pct === undefined) return [...runs, { text: '─'.repeat(width), fg: 'subtle' }, end('--')]
  const f = (Math.max(0, Math.min(100, pct)) / 100) * width
  const full = Math.floor(f), part = EIGHTHS[Math.floor((f - full) * 8)] ?? ''
  const used = full + (part ? 1 : 0)
  runs.push({ text: '█'.repeat(full) + part, fg: color })
  if (used < width) runs.push({ text: '─'.repeat(width - used), fg: 'subtle' })
  runs.push(end(`${Math.round(pct)}%`))
  return runs
}

export function heat(pct: number | undefined, normal: string): string {
  if (pct === undefined) return normal
  return pct >= 100 ? 'error' : pct > 80 ? 'warning' : normal
}

export function summary(r: Reading | null, now: number): string {
  if (!r || (r.five === undefined && r.week === undefined && r.ctx === undefined)) {
    return 'No usage reading yet. It arrives with Claude\'s next reply.'
  }
  const line = (name: string, w?: { pct: number; resetsAt?: string }) =>
    w ? `${name}: ${Math.round(w.pct)}% used` + (w.resetsAt ? `, resets in ${countdown(w.resetsAt, now)}` : '') : `${name}: no reading (API key sessions have no plan limits)`
  return [
    line('5-hour window', r.five),
    line('Weekly window', r.week),
    `Context window: ${r.ctx === undefined ? 'no reading' : Math.round(r.ctx) + '% full'}`,
    `Updated ${Math.max(0, Math.round((now - r.at) / 1000))}s ago.`,
  ].join('\n')
}
