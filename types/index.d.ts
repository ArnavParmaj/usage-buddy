export type UsageWindow = { pct: number; resetsAt?: string }

/** One usage reading, as the last `session.measure` reported it. */
export type Reading = {
  five?: UsageWindow
  week?: UsageWindow
  /** Context window fill, 0..100. */
  ctx?: number
  /** Epoch ms the reading was taken. */
  at: number
  /** Epoch ms of the last limit reset seen, for the party. */
  partyAt?: number
}

export type BuddyLook = {
  palette: 'clay' | 'mint' | 'lilac' | 'sunny'
  hat: 'phones' | 'beanie' | 'sprout' | 'cap' | 'crown' | 'bow' | 'glasses' | 'none'
  fillBody: boolean
  /** The window's background, #rrggbb, that edges blend toward. Absent: Claude's dark theme. */
  bg?: string
  /** S 14x7, M 16x8, L 20x10 cells. Absent: M. */
  size?: 's' | 'm' | 'l'
  /** Custom #rrggbb colours that replace the palette's. */
  body?: string
  gear?: string
  /** false holds the critter still. Absent: animated. */
  motion?: boolean
  /** Bars left out of the corner. */
  hideBars?: ('5h' | '7d' | 'ctx')[]
  /** Where the bars go: along the message box's left, under, beside or above the critter. Absent: box. */
  barPlace?: 'box' | 'under' | 'beside' | 'above'
  /** Bars side by side, one per row, or a row when it fits. Absent: auto. */
  barDir?: 'auto' | 'row' | 'stack'
}

declare module 'claude-code' {
  interface PluginState {
    'usage-buddy': {
      reading: Shaped<Reading | null>
      look: Shaped<BuddyLook>
      isHidden: boolean
      /** True until this session's first measurement: the reading came from the store. */
      isStale: boolean
      /** The settings band above the prompt is up: /buddy raises it, Done lowers it. */
      isSettingsOpen: boolean
    }
  }
}
