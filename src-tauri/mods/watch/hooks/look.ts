// Colors, pixel icons and the small drawing helpers of the watch pane. Pure: no `$`.
import type { CacheState } from '../types'
import { MIN } from './state'

export const HOUR = 60 * MIN

// ---------- palette ----------

/** Each row kind's label color. */
export const LABEL = { git: '#FB923C', ci: '#60A5FA', deploy: '#2DD4BF', pr: '#E879F9', cache: '#FACC15', ship: '#F472B6', running: '#2DD4BF' } as const
export const OK = '#4ADE80'
export const BAD = '#F87171'
export const RUN = '#FBBF24'
export const CHANGED = '#FDBA74'
export const FAINT = '#3A3C42'
export const REPO_CHIP = { fg: '#17121F', bg: '#A78BFA' } as const

/** File names in the ship section, colored by extension. */
const EXT: Record<string, string> = { tsx: '#38BDF8', jsx: '#38BDF8', ts: '#60A5FA', js: '#FDE047', mjs: '#FDE047', scss: '#F472B6', css: '#F472B6', md: '#A8A29E', json: '#FACC15', html: '#FB923C', py: '#A3E635' }
export const extColor = (file: string): string | undefined => EXT[file.split('.').pop()?.toLowerCase() ?? '']

export const stateColor = (s: string) => (s === 'ok' ? OK : s === 'fail' ? BAD : RUN)

/** A button's colors at rest; `done` and `fail` are the result it shows after. */
export type Tone = { fg: string; bg: string; bold?: boolean }
export const TONE = {
  pull: { fg: '#FDBA74', bg: '#2E1C0F' },
  open: { fg: '#F0ABFC', bg: '#2A1630' },
  logs: { fg: '#93C5FD', bg: '#14213A' },
  out: { fg: '#D4D4D8', bg: '#26272B' },
  stop: { fg: '#FCA5A5', bg: '#2E1515' },
  ship: { fg: '#0B1A10', bg: '#4ADE80', bold: true },
  shipping: { fg: '#1A1203', bg: '#FBBF24', bold: true },
  refresh: { fg: '#A5B4FC', bg: '#1C2036' },
  bump: { fg: '#DDD6FE', bg: '#221B36' },
  warm: { fg: '#FDE68A', bg: '#2C2610' },
  done: { fg: '#4ADE80', bg: '#0F2A1A' },
  fail: { fg: '#F87171', bg: '#2E1515' },
} satisfies Record<string, Tone>

/** The health strip's cells: fine, broken, needs a look, working, or plain information. */
export type SegKind = 'ok' | 'bad' | 'warn' | 'run' | 'n'
export const SEG: Record<SegKind, { fg: string; bg: string }> = {
  ok: { fg: '#4ADE80', bg: '#0F2A1A' },
  bad: { fg: '#F87171', bg: '#3A1616' },
  warn: { fg: '#FBBF24', bg: '#33280C' },
  run: { fg: '#FBBF24', bg: '#26210F' },
  n: { fg: '#D4D4D8', bg: '#1F2024' },
}

/** How long a button shows how its work ended. */
export const SHOWN = { done: 2000, fail: 4000 } as const

const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
export const spinner = (frame: number, seed = 0) => SPIN[(frame + seed) % SPIN.length] ?? '◌'

// ---------- hardness ----------

export type Hardness = 'light' | 'medium' | 'heavy'
export const HARD_COLOR: Record<Hardness, string> = { light: '#4ADE80', medium: '#60A5FA', heavy: '#FB923C' }

/** How hard the agent is working, read from its effort level; unknown for a budget or no effort. */
export function hardnessOf(effort: string): Hardness | undefined {
  if (effort === 'low') return 'light'
  if (effort === 'medium') return 'medium'
  if (effort === 'high' || effort === 'xhigh' || effort === 'max') return 'heavy'
  return undefined
}

// ---------- agent icons ----------

type Kind = { body: string; glyph: string; hat: readonly string[]; pal: Readonly<Record<string, string>> }

/**
 * One 10x8 crab per agent type: three rows of hat or prop over the shared body. Each letter is a color of
 * that type's `pal`; `.` is see-through. The glyph stands in for the icon on one-line rows.
 */
const KINDS: Record<string, Kind> = {
  'claude': { body: '#D97757', glyph: '✻', hat: ['..K.KK.K..', '..KKKKKK..', '..KKRRKK..'], pal: { K: '#FACC15', R: '#EF4444' } },
  'general-purpose': { body: '#5AA9F2', glyph: '✦', hat: ['..RR..GG..', '....YY....', '..PPPPPP..'], pal: { R: '#EF4444', G: '#22C55E', Y: '#FACC15', P: '#8B5CF6' } },
  'Explore': { body: '#2DD4BF', glyph: '⌕', hat: ['...KKKK...', '..NNNNNN..', 'KKKKKKKKKK'], pal: { K: '#E2CF9A', N: '#8B6F3E' } },
  'Plan': { body: '#A78BFA', glyph: '▤', hat: ['...YYYY...', '...YWWY...', '....GG....'], pal: { Y: '#FACC15', W: '#FEF9C3', G: '#9CA3AF' } },
  'code-simplifier': { body: '#F472B6', glyph: '≡', hat: ['..S....S..', '....SS....', '..RR..RR..'], pal: { S: '#E5E7EB', R: '#EF4444' } },
  'log-analyzer': { body: '#F5B942', glyph: '§', hat: ['...HhHh...', '..hHhHhH..', '.HHHHHHHH.'], pal: { H: '#7A4E2D', h: '#A9744A' } },
  'claude-code-guide': { body: '#A3E635', glyph: '◈', hat: ['.WWW..WWW.', '.WLWWWWLW.', '..CCCCCC..'], pal: { W: '#F8FAFC', L: '#94A3B8', C: '#2563EB' } },
  'context-ow-verify': { body: '#E7E5E4', glyph: '✓', hat: ['.......GG.', '.GG...GG..', '..GGGGG...'], pal: { G: '#22C55E' } },
  'context-ow-fixer': { body: '#EF4444', glyph: '✚', hat: ['...YYYY...', '..YYYYYY..', '.yyyyyyyy.'], pal: { Y: '#FACC15', y: '#CA8A04' } },
  'statusline-setup': { body: '#94A3B8', glyph: '▭', hat: ['..O.OO.O..', '.OOO..OOO.', '..O.OO.O..'], pal: { O: '#FB923C' } },
}
const PARTY_HAT = ['....W.....', '....HH....', '...HHHH...']
const BODY = ['.BBBBBBBB.', '.BEBBBBEB.', 'DBBBBBBBBD', '.BBBBBBBB.']
const LEGS = ['.D.D..D.D.', 'D.D....D.D']
const EYE = '#121212'

export type Look = Kind & { dark: string }

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')
const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}
const shade = (hex: string, f: number) => {
  const [r, g, b] = rgbOf(hex)
  return `#${hex2(r * f)}${hex2(g * f)}${hex2(b * f)}`
}
function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return `#${hex2(f(0))}${hex2(f(8))}${hex2(f(4))}`
}

/** The icon and colors of an agent type; a plugin's `name:type` falls back to its type, an unknown one to a party hat colored from its name. */
export function lookOf(type: string): Look {
  const known = KINDS[type] ?? KINDS[type.split(':').pop() ?? '']
  if (known) return { ...known, dark: shade(known.body, 0.62) }
  let h = 0
  for (const c of type) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  const body = hslHex(hue, 0.72, 0.64)
  return { body, dark: hslHex(hue, 0.55, 0.4), glyph: '?', hat: PARTY_HAT, pal: { W: '#F8FAFC', H: hslHex((hue + 160) % 360, 0.85, 0.62) } }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function base64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    const n = ((bytes[i] ?? 0) << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += (B64[(n >> 18) & 63] ?? '') + (B64[(n >> 12) & 63] ?? '') + (b === undefined ? '=' : (B64[(n >> 6) & 63] ?? '')) + (c === undefined ? '=' : (B64[n & 63] ?? ''))
  }
  return out
}

export const SPRITE = { columns: 10, rows: 4 } as const
const DEFAULT_COLOR = 0x01000000

/**
 * The icon as a Raster's cells: two pixels a cell, the upper as a half block's foreground and the lower
 * as its background. `step` picks the leg pose, so the crab walks while its agent runs.
 */
export function spriteCells(look: Look, step: number): string {
  const rows = [...look.hat, ...BODY, LEGS[step % 2] ?? '']
  const hex = (ch: string) => (ch === 'B' ? look.body : ch === 'D' ? look.dark : ch === 'E' ? EYE : look.pal[ch])
  return pixelCells(rows, hex, SPRITE.columns, SPRITE.rows)
}

/** Pixel rows (one letter a pixel, `.` see-through) as Raster cells of `columns` x `rows`, two pixels a cell. */
function pixelCells(pixels: readonly string[], hex: (ch: string) => string | undefined, columns: number, rows: number): string {
  const color = (ch: string | undefined): number | undefined => {
    const h = ch && ch !== '.' ? hex(ch) : undefined
    return h ? parseInt(h.slice(1), 16) : undefined
  }
  const words = new Uint32Array(columns * rows * 3)
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < columns; x++) {
      const top = color(pixels[2 * r]?.[x])
      const bottom = color(pixels[2 * r + 1]?.[x])
      const i = (r * columns + x) * 3
      words[i] = top === undefined && bottom === undefined ? 0x20 : top === undefined ? 0x2584 : 0x2580
      words[i + 1] = top ?? bottom ?? DEFAULT_COLOR
      words[i + 2] = top !== undefined && bottom !== undefined ? bottom : DEFAULT_COLOR
    }
  }
  return base64(new Uint8Array(words.buffer))
}

// ---------- other running work ----------

type Machine = { color: string; glyph: string; word: string; pal: Readonly<Record<string, string>>; frames: readonly (readonly string[])[]; periodMs: number }

const ECG = ['....R.......', '...R.R......', 'RRR...R.RRRR', '.......R....']

/**
 * Work that is not an agent draws as a small machine, never a creature: a terminal for a shell, linked
 * nodes for a workflow, a pulse for a monitor, a clock for a cron, a page for an artifact watch. 6x4
 * pixels, a few frames each, one frame per `periodMs`.
 */
const MACHINES: Record<string, Machine> = {
  shell: {
    color: '#4ADE80', glyph: '▸', word: 'shell', periodMs: 600,
    pal: { T: '#64748B', K: '#0F1A12', G: '#4ADE80', C: '#E5E7EB' },
    frames: [['TTTTTT', 'KGKKKK', 'KKGKKK', 'KGKCCK'], ['TTTTTT', 'KGKKKK', 'KKGKKK', 'KGKKKK']],
  },
  workflow: {
    color: '#C084FC', glyph: '⧉', word: 'workflow', periodMs: 700,
    pal: { A: '#C084FC', a: '#4C2F66', B: '#F472B6', b: '#6B2A4A', C: '#2DD4BF', c: '#1C5C55', L: '#6B7280' },
    frames: [['AA..bb', 'AA..bb', '.LLLL.', '..cc..'], ['aa..BB', 'aa..BB', '.LLLL.', '..cc..'], ['aa..bb', 'aa..bb', '.LLLL.', '..CC..']],
  },
  monitor: {
    color: '#FB7185', glyph: '◉', word: 'monitor', periodMs: 250,
    pal: { R: '#FB7185' },
    frames: Array.from({ length: 12 }, (_, f) => ECG.map(row => (row + row).slice(f, f + 6))),
  },
  cron: {
    color: '#7AA2F7', glyph: '⟳', word: 'cron', periodMs: 1000,
    pal: { B: '#7AA2F7', W: '#E0E7FF', H: '#1E293B' },
    frames: [['.BBBB.', 'BWHWWB', 'BWHWWB', '.BBBB.'], ['.BBBB.', 'BWWWWB', 'BWHHWB', '.BBBB.']],
  },
  watch: {
    color: '#FBBF24', glyph: '◧', word: 'artifact watch', periodMs: 1200,
    pal: { P: '#F8FAFC', F: '#CBD5E1', L: '#94A3B8', E: '#FBBF24' },
    frames: [['PPPPF.', 'PLLLP.', 'PLLPPE', 'PPPPP.'], ['PPPPF.', 'PLLLP.', 'PLLPP.', 'PPPPP.']],
  },
}
/** Any other kind of task: a box with a light. */
const TASK: Machine = {
  color: '#94A3B8', glyph: '▫', word: 'task', periodMs: 800,
  pal: { S: '#94A3B8', D: '#E5E7EB' },
  frames: [['SSSSSS', 'S.DD.S', 'S.DD.S', 'SSSSSS'], ['SSSSSS', 'S....S', 'S....S', 'SSSSSS']],
}

export const MACHINE = { columns: 6, rows: 2 } as const

export function machineOf(kind: string): Machine {
  return MACHINES[kind] ?? { ...TASK, word: kind || TASK.word }
}

/** The machine's cells at `now`: the frame its period has reached, so it moves at any redraw rate. */
export function machineCells(kind: string, now: number): string {
  const m = machineOf(kind)
  const frame = m.frames[Math.floor(now / m.periodMs) % m.frames.length] ?? []
  return pixelCells(frame, ch => m.pal[ch], MACHINE.columns, MACHINE.rows)
}

// ---------- cron ----------

/** One field of a cron expression as the set of values it allows; null when it does not parse. */
function cronField(spec: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>()
  for (const part of spec.split(',')) {
    const [range = '', stepText] = part.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) return null
    let lo: number
    let hi: number
    if (range === '*') [lo, hi] = [min, max]
    else if (range.includes('-')) [lo, hi] = range.split('-').map(Number) as [number, number]
    else [lo, hi] = [Number(range), stepText === undefined ? Number(range) : max]
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi) return null
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out
}

/** The next time a five-field cron expression fires after `now`, in local time; 0 when it does not parse or not within two days. */
export function nextCron(expr: string, now: number): number {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return 0
  const [mi = '', ho = '', dm = '', mo = '', dw = ''] = parts
  const minutes = cronField(mi, 0, 59)
  const hours = cronField(ho, 0, 23)
  const days = cronField(dm, 1, 31)
  const months = cronField(mo, 1, 12)
  const weekdays = cronField(dw, 0, 7)
  if (!minutes || !hours || !days || !months || !weekdays) return 0
  if (weekdays.has(7)) weekdays.add(0)
  const t = new Date(now)
  t.setSeconds(0, 0)
  t.setMinutes(t.getMinutes() + 1)
  for (let i = 0; i < 2 * 24 * 60; i++) {
    const day = dm === '*' && dw === '*' ? true : dm === '*' ? weekdays.has(t.getDay()) : dw === '*' ? days.has(t.getDate()) : days.has(t.getDate()) || weekdays.has(t.getDay())
    if (day && minutes.has(t.getMinutes()) && hours.has(t.getHours()) && months.has(t.getMonth() + 1)) return t.getTime()
    t.setMinutes(t.getMinutes() + 1)
  }
  return 0
}

/** A cron expression in words where it is a common one: "every 5 minutes", "daily at 09:30"; else as written. */
export function humanCron(expr: string): string {
  const p = expr.trim().split(/\s+/)
  if (p.length !== 5) return expr
  const [mi = '', ho = '', dm, mo, dw] = p
  if (dm !== '*' || mo !== '*' || dw !== '*') return expr
  const every = (n: string, unit: string) => (n === '1' ? `every ${unit}` : `every ${n} ${unit}s`)
  const stepOf = (s: string) => /^\*\/(\d+)$/.exec(s)?.[1]
  const two = (s: string) => s.padStart(2, '0')
  if (mi === '*' && ho === '*') return 'every minute'
  const ms = stepOf(mi)
  if (ms && ho === '*') return every(ms, 'minute')
  if (!/^\d+$/.test(mi)) return expr
  const hs = stepOf(ho)
  if (hs) return every(hs, 'hour')
  if (ho === '*') return `hourly at :${two(mi)}`
  if (/^\d+$/.test(ho)) return `daily at ${two(ho)}:${two(mi)}`
  return expr
}

// ---------- progress ----------

/** The runs of a progress bar `width` cells wide: lit to steps/est, held at 95% until the agent ends; a sweep when no estimate exists. */
export function barRuns(steps: number, est: number, width: number, frame: number, seed = 0): { on: boolean; n: number }[] {
  if (width <= 0) return []
  if (est > 0) {
    const n = Math.round(Math.min(steps / est, 0.95) * width)
    return [{ on: true, n }, { on: false, n: width - n }].filter(r => r.n > 0)
  }
  const seg = Math.max(2, Math.round(width / 5))
  const pos = ((frame + seed) % (width + seg)) - seg
  const start = Math.max(0, pos)
  const end = Math.min(width, pos + seg)
  if (end <= start) return [{ on: false, n: width }]
  return [{ on: false, n: start }, { on: true, n: end - start }, { on: false, n: width - end }].filter(r => r.n > 0)
}

export function median(xs: readonly number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? (s[m] ?? 0) : Math.round(((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2)
}

// ---------- models and tokens ----------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

/** "claude-opus-5-5" -> "Opus 5.5"; an alias -> "Haiku". */
export function shortModel(id: string): string {
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/i.exec(id)
  if (m) return `${cap(m[1] ?? '')} ${m[2]}${m[3] ? `.${m[3]}` : ''}`
  return /^(opus|sonnet|haiku|fable)$/i.test(id) ? cap(id) : id
}

const family = (id: string) => /opus|sonnet|haiku|fable/i.exec(id)?.[0]?.toLowerCase() ?? id

/** An agent's context window: 1M where its id says so, the session's own for the session's model, else 200k. */
export function windowOf(model: string, mainModel: string, mainWindow: number): number {
  if (/\[1m\]/i.test(model)) return 1_000_000
  if (mainWindow && mainModel && family(model) === family(mainModel)) return mainWindow
  return 200_000
}

export const fmtK = (t: number) => (t >= 1000 ? `${Math.round(t / 1000)}k` : String(t))

export const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s)

// ---------- prompt cache ----------

export const EMPTY_CACHE: CacheState = { lastAt: 0, tokens: 0, window: 0, model: '', heldUntil: 0, lastPingAt: 0, note: '' }

/** Keep warm pings after this much quiet, inside the cache's hour. */
export const PING_AFTER = 50 * MIN
/** How long one press of keep warm holds the cache. */
export const WARM_FOR = 6 * HOUR

/** Warm or cold on the one-hour clock since the last request, with whole minutes left. */
export function cacheView(c: CacheState, now: number): { state: 'none' | 'warm' | 'cold'; left: number; color: string } {
  if (!c.lastAt) return { state: 'none', left: 0, color: '#8D9097' }
  const left = Math.ceil((c.lastAt + HOUR - now) / MIN)
  if (left <= 0) return { state: 'cold', left: 0, color: BAD }
  return { state: 'warm', left, color: c.heldUntil > now || left > 20 ? OK : left > 5 ? RUN : BAD }
}

/** A ping is due inside a keep-warm window after 50 quiet minutes, and never onto a cache already cold. */
export function pingDue(c: CacheState, now: number): boolean {
  return c.heldUntil > now && c.lastAt > 0 && now - c.lastAt >= PING_AFTER && now - c.lastAt < HOUR
}

/** Why a ping's usage says the cache was not served warm; empty when it was. */
export function pingVerdict(u: { cache_read_input_tokens: number; cache_creation_input_tokens: number }): string {
  if (!u.cache_read_input_tokens) return 'the ping found the cache cold'
  if (u.cache_creation_input_tokens >= u.cache_read_input_tokens * 0.1) return 'the ping rewrote the cache'
  return ''
}
