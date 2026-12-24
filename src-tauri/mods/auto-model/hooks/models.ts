// Which models the picker may use, and the highest effort of each. Pure: no `$`.
//
// Two choices: the saved one, for every session (~/.claude/auto-model/settings.json, also written by Helm's
// Settings), and a session's own (Helm's gear panel, /auto-model models). The newer one counts, models and efforts
// together, so a change in Settings reaches every session, and a session can still be changed after it.
import type { Choice, Effort, Efforts, Tier } from '../types'
import { EFFORTS, KNOWN, isEffort, isLine } from './list'

/** Until someone chooses: Fable, and any line the mod does not know, is not picked on its own. */
export const DEFAULT_MODELS: readonly Tier[] = ['haiku', 'sonnet', 'opus']

/** The highest effort of a model nobody set one for. */
export const DEFAULT_LIMIT: Effort = 'high'

/** The models a text names ("haiku:medium, opus") with their limits, in order; null for none, or for a word that is no model. */
export function parseModels(text: string, lines: readonly Tier[] = KNOWN): { models: Tier[]; efforts: Efforts } | null {
  const efforts: Efforts = {}
  const names: Tier[] = []
  for (const word of text.toLowerCase().split(/[\s,]+/).filter(Boolean)) {
    const [name = '', effort, more] = word.split(':')
    if (!lines.includes(name) || more !== undefined) return null
    if (effort !== undefined) {
      if (!isEffort(effort)) return null
      efforts[name] = effort
    }
    names.push(name)
  }
  return names.length ? { models: lines.filter(l => names.includes(l)), efforts } : null
}

/** A saved choice as read from its file; null for anything that is not one. */
export function choiceOf(text: string, lines: readonly Tier[] = KNOWN): Choice | null {
  try {
    const v = JSON.parse(text) as { models?: unknown; efforts?: unknown; at?: unknown } | null
    if (!v || !Array.isArray(v.models)) return null
    const named = v.models as unknown[]
    const models = lines.filter(l => named.includes(l))
    const efforts = Object.fromEntries(Object.entries(v.efforts && typeof v.efforts === 'object' ? v.efforts : {}).filter(([l, e]) => isLine(l) && isEffort(e))) as Efforts
    // The models that were on are all gone: the usual ones, with the limits kept.
    if (!models.length && Object.keys(efforts).length && named.some(isLine)) models.push(...DEFAULT_MODELS.filter(m => lines.includes(m)))
    return models.length ? { models, efforts, at: typeof v.at === 'number' && v.at > 0 ? v.at : 0 } : null
  } catch {
    return null
  }
}

/** The models and limits in force, and whether they are this session's own choice. */
export function inForce(saved: Choice | null, own: Choice | null | undefined, lines: readonly Tier[] = KNOWN): { models: readonly Tier[]; efforts: Efforts; own: boolean } {
  if (own && own.models.length && own.at >= (saved?.at ?? 0)) return { models: own.models, efforts: own.efforts ?? {}, own: true }
  if (saved) return { models: saved.models, efforts: saved.efforts, own: false }
  const usual = DEFAULT_MODELS.filter(m => lines.includes(m))
  return { models: usual.length ? usual : lines, efforts: {}, own: false }
}

/**
 * The allowed model for work that fits `model`: itself, else the next stronger one, else the strongest. A line the
 * mod does not know stands in only when nothing it knows is allowed.
 */
export function fit(model: Tier, allowed: readonly Tier[], lines: readonly Tier[] = KNOWN): Tier {
  if (!allowed.length || allowed.includes(model)) return model
  const known = KNOWN.filter(t => allowed.includes(t))
  const from = KNOWN.indexOf(KNOWN.includes(model) ? model : 'opus')
  return known.find(t => KNOWN.indexOf(t) >= from) ?? known.at(-1) ?? lines.find(t => allowed.includes(t)) ?? model
}

/** `effort` held to a limit, at a level the model has; undefined for a model that takes none. */
export function capEffort(effort: Effort, limit: Effort | undefined, supported: readonly Effort[]): Effort | undefined {
  const top = Math.min(EFFORTS.indexOf(effort), EFFORTS.indexOf(limit ?? DEFAULT_LIMIT))
  return EFFORTS.filter((e, i) => i <= top && supported.includes(e)).at(-1) ?? EFFORTS.find(e => supported.includes(e))
}
