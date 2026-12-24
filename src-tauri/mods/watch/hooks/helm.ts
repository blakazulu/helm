// Helm shows this mod's work itself (the row and the drawer of its Claude windows). In a window where it does,
// it sets HELM_WORK=1 next to HELM_AGENT_ID and HELM_AGENT_DIR: the pane and the band then stay closed, and the
// two sides talk through two small files in that folder. Pure parts only: no `$`.
//
// - `<id>.<session>.work`: what Helm draws, written by this mod when it changes, and every BEAT_MS so Helm knows
//   the mod still runs. One file per session: a nested `claude -p` inherits the window's id.
// - `<id>.<session>.do`: what was clicked in Helm, written by Helm: stop one thing, hold the cache, auto-model,
//   and the models auto-model may use in this session (none: the saved choice again).
import type { AgentCard, AutoCell, Busy, CacheState, RunningItem, Waiting } from '../types'
import { nextCron, shortModel, windowOf } from './look'

export type HelmHome = { id: string; dir: string }

/** How often the file is written although nothing changed. Helm stops trusting one older than two minutes. */
export const BEAT_MS = 30_000
/** A click older than this is never acted on. */
export const CLICK_MS = 15_000

const ID = /^[A-Za-z0-9_-]{1,64}$/

/** Where to talk to Helm; null outside a Helm window that shows this mod's work. */
export function helmHome(work: string | undefined, id: string | undefined, dir: string | undefined): HelmHome | null {
  return work === '1' && id && ID.test(id) && dir ? { id, dir: dir.replace(/\\/g, '/').replace(/\/+$/, '') } : null
}

/** The path of one of the two files; '' for a session id that is not one. */
export function helmFile(home: HelmHome, session: string, kind: 'work' | 'do'): string {
  return ID.test(session) ? `${home.dir}/${home.id}.${session}.${kind}` : ''
}

export type Click =
  | { n: number; act: 'stop'; id: string }
  | { n: number; act: 'hold' | 'auto'; on: boolean }
  | { n: number; act: 'models'; models: string[]; efforts?: Record<string, string> }

/** A model name a click may pass to auto-model's command: one plain word, and none the command reads itself. */
export const isModel = (m: unknown): m is string => typeof m === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(m) && m !== 'all' && m !== 'reset'
export const isEffort = (e: unknown): e is string => e === 'low' || e === 'medium' || e === 'high' || e === 'xhigh' || e === 'max'

const isEfforts = (v: unknown): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([m, e]) => isModel(m) && isEffort(e))

/** What auto-model's command is told: the models with their highest effort, or to follow the saved choice again. */
export const modelsArgs = (models: readonly string[], efforts: Readonly<Record<string, string>> = {}) =>
  `models ${models.map(m => (efforts[m] ? `${m}:${efforts[m]}` : m)).join(' ') || 'reset'}`

/** The clicks made after `after` (a time, which each carries as its number) that are still fresh, oldest first. */
export function newClicks(text: string, after: number, now: number): Click[] {
  let list: unknown
  try {
    list = (JSON.parse(text) as { list?: unknown }).list
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list
    .filter((c): c is Click => {
      if (!c || typeof c.n !== 'number' || c.n <= after || now - c.n > CLICK_MS || c.n > now + 5000) return false
      if (c.act === 'models') return Array.isArray(c.models) && c.models.length <= 12 && c.models.every(isModel) && (c.efforts === undefined || isEfforts(c.efforts))
      return c.act === 'stop' ? typeof c.id === 'string' && c.id !== '' : (c.act === 'hold' || c.act === 'auto') && typeof c.on === 'boolean'
    })
    .sort((a, b) => a.n - b.n)
}

/** An agent that ended: whether it answered, so Helm only celebrates work that finished. */
export type Ended = { id: string; ok: boolean }

export type Work = {
  agents: readonly AgentCard[]
  running: readonly RunningItem[]
  cache: CacheState
  auto: AutoCell | null
  waiting: Waiting | null
  busy: Readonly<Record<string, Busy>>
  ended: readonly Ended[]
}

/** What Helm draws, without the time of writing (so an unchanged one is not written again). */
export function workFor(home: HelmHome, session: string, w: Work, now: number) {
  return {
    v: 1,
    id: home.id,
    session,
    cache: { at: w.cache.lastAt, tokens: w.cache.tokens, held: w.cache.heldUntil > now ? w.cache.heldUntil : 0, ping: w.cache.lastPingAt, note: w.cache.note },
    auto: w.auto,
    agents: w.agents.map(a => ({
      id: a.id,
      type: a.type,
      title: a.title,
      model: shortModel(a.model),
      effort: a.effort,
      steps: a.steps,
      est: a.est,
      tokens: a.tokens,
      pct: a.tokens ? Math.round((a.tokens / windowOf(a.model, w.cache.model, w.cache.window)) * 100) : 0,
      since: a.since,
    })),
    items: w.running.map(i => ({
      id: i.id,
      kind: i.kind,
      title: i.label,
      detail: i.detail ?? '',
      since: i.since,
      next: i.kind === 'cron' && i.schedule ? nextCron(i.schedule, now) : 0,
      stop: i.canStop,
    })),
    waiting: w.waiting?.items ?? [],
    busy: Object.fromEntries(Object.entries(w.busy).map(([k, b]) => [k, { phase: b.phase, text: b.text }])),
    ended: w.ended,
  }
}
