// The current Claude models, from Anthropic's Models API: the newest of each line, with its context size and the
// effort levels it takes. Kept in ~/.claude/auto-model/models.json, which Helm reads too. Pure: no `$`.
import type { Effort, Model, ModelList, Tier } from '../types'

/** The lines the picker has guidance for, weakest first. */
export const KNOWN: readonly Tier[] = ['haiku', 'sonnet', 'opus', 'fable']

/** Lowest first. */
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

const MAX_AGE = 24 * 3600_000
const SMALL_WINDOW = 200_000

/** A name that may go into a command line: not one of the words `/auto-model models` reads itself. */
export const isLine = (v: unknown): v is Tier => typeof v === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(v) && v !== 'all' && v !== 'reset'

export const isEffort = (v: unknown): v is Effort => (EFFORTS as readonly unknown[]).includes(v)

/** Without a list: Claude Code's own names, and nothing assumed about them that may be too much. */
export const FALLBACK: ModelList = { at: 0, models: KNOWN.map(line => ({ line, id: line, version: '', window: SMALL_WINDOW, efforts: [...EFFORTS] })) }

const windowOf = (v: unknown) => (typeof v === 'number' && v > 0 ? v : SMALL_WINDOW)
const isId = (v: unknown): v is string => typeof v === 'string' && /^claude-[a-z0-9-]{1,80}$/.test(v)

type ApiModel = {
  line?: unknown
  id?: unknown
  display_name?: unknown
  created_at?: unknown
  lifecycle?: unknown
  max_input_tokens?: unknown
  capabilities?: { effort?: Record<string, { supported?: unknown } | boolean | undefined> }
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function effortsOf(m: ApiModel): Effort[] {
  const e = m.capabilities?.effort
  if (!e || e.supported !== true) return []
  return EFFORTS.filter(level => {
    const v = e[level]
    return typeof v === 'object' && v.supported === true
  })
}

/** The Models API's answer; null for anything that names no model. */
export function fromApi(text: string, at: number): ModelList | null {
  const data = parse(text)?.data
  if (!Array.isArray(data)) return null
  const all = (data as (ApiModel | null)[])
    .filter((m): m is ApiModel & { line: Tier; id: string } => !!m && isLine(m.line) && isId(m.id))
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
  const lines = [...new Set(all.map(m => m.line))]
  // Known lines weakest first, then new ones, oldest first.
  const order = [...KNOWN.filter(l => lines.includes(l)), ...lines.filter(l => !KNOWN.includes(l)).reverse()]
  const models = order.flatMap((line): Model[] => {
    const of = all.filter(m => m.line === line)
    const m = of.find(x => x.lifecycle === 'active') ?? of[0]
    if (!m) return []
    return [{ line, id: m.id, version: /(\d+(?:\.\d+)*)\s*$/.exec(String(m.display_name ?? ''))?.[1] ?? '', window: windowOf(m.max_input_tokens), efforts: effortsOf(m) }]
  })
  return models.length ? { at, models } : null
}

/** The saved list; null for a file that is not one. */
export function listOf(text: string): ModelList | null {
  const v = parse(text)
  if (!v || typeof v.at !== 'number' || !Array.isArray(v.models)) return null
  const models = (v.models as (Partial<Record<keyof Model, unknown>> | null)[]).flatMap((m): Model[] =>
    m && isLine(m.line) && isId(m.id)
      ? [{ line: m.line, id: m.id, version: typeof m.version === 'string' ? m.version : '', window: windowOf(m.window), efforts: Array.isArray(m.efforts) ? EFFORTS.filter(e => (m.efforts as unknown[]).includes(e)) : [...EFFORTS] }]
      : [],
  )
  return models.length ? { at: v.at, models } : null
}

/** Whether to ask again. */
export const isStale = (list: ModelList | null, now: number) => !list || now - list.at >= MAX_AGE || list.at > now

export const linesOf = (list: ModelList): Tier[] => list.models.map(m => m.line)

export const modelOf = (list: ModelList, line: Tier): Model | undefined => list.models.find(m => m.line === line)

/** What a request names: the exact version, or Claude Code's own name for the line without a list. */
export const idOf = (list: ModelList, line: Tier) => modelOf(list, line)?.id ?? line
