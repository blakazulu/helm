import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AutoState, Choice, Efforts, ModelList, Pick, Tier } from '../types'
import { FALLBACK, fromApi, idOf, isEffort, isStale, linesOf, listOf, modelOf } from './list'
import { DEFAULT_LIMIT, capEffort, choiceOf, fit, inForce, parseModels } from './models'
import { agentPromptFor, cap, clampEffort, familyOf, guard, hasRoom, heldEffort, isFollowUp, labelOf, overrideOf, parseVerdict, promptFor, settle, stepUp, systemFor } from './pick'

type $ = EngineInterface

const autoAtom = atom({ plugin: 'auto-model', key: 'auto' } as const, { enabled: true, pick: null, task: '' } as AutoState)

/** The picker without a list; with one it is the newest Haiku. */
const PICKER = 'claude-haiku-5-5'

const MODELS_URL = 'https://api.anthropic.com/v1/models?limit=100'

/** The last good list read, for a moment when its file cannot be. */
let lastList: ModelList | null = null

/** The models last shown, so a change made elsewhere is noticed. */
let shown = ''

/** Picks waiting for their agent's id, by the prompt the agent starts with: a spawn may not say the id before the agent's first turn. */
const pending = new Map<string, Pick[]>()
/** Each picked subagent's pick, for as long as the session runs: a teammate or a resumed agent runs more than one turn. */
const byAgent = new Map<string, Pick>()
/** The last few subagent picks, newest first, for `/auto-model status`. */
const recent: { type: string; label: string; reason: string }[] = []
const RECENT_MAX = 5

/** Takes the oldest pick waiting under a prompt, or one given pick; undefined when there is none. */
function takePending(prompt: string, only?: Pick): Pick | undefined {
  const list = pending.get(prompt)
  if (!list?.length) return undefined
  const i = only ? list.indexOf(only) : 0
  if (i < 0) return undefined
  const [pick] = list.splice(i, 1)
  if (!list.length) pending.delete(prompt)
  return pick
}

async function folder($: $): Promise<string> {
  const home = ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/')
  return `${home}/.claude/auto-model`
}

/** Where the watch pane reads this session's pick: one small file per session. */
async function statePath($: $): Promise<string> {
  return `${await folder($)}/${await $.session.id()}.json`
}

/** The choice of models for every session; Helm's Settings writes the same file. */
async function savedChoice($: $, lines: readonly Tier[]): Promise<Choice | null> {
  try {
    return choiceOf(await $.fs.read(`${await folder($)}/settings.json`), lines)
  } catch {
    return null
  }
}

async function savedList($: $): Promise<ModelList | null> {
  try {
    return listOf(await $.fs.read(`${await folder($)}/models.json`))
  } catch {
    return null
  }
}

/** The current models: the saved list, else the last one read, else Claude Code's own names. */
async function listNow($: $): Promise<ModelList> {
  lastList = (await savedList($)) ?? lastList
  return lastList ?? FALLBACK
}

/** Asks Anthropic for the current models once a day, with the session's own sign-in. Any failure leaves the list as it is. */
async function refreshList($: $): Promise<void> {
  const now = await $.clock.now()
  if (!isStale(await savedList($), now)) return
  const auth = await $.session.authorize()
  if (!auth) return
  const headers: Record<string, string> = { 'anthropic-version': '2023-06-01', ...(auth.kind === 'bearer' ? { 'anthropic-beta': 'oauth-2025-04-20' } : {}) }
  const res = await $.http.fetch(MODELS_URL, { headers, auth: auth.handle, timeoutMs: 15_000 })
  const list = res.ok ? fromApi(res.text, now) : null
  if (list) await $.fs.write(`${await folder($)}/models.json`, JSON.stringify(list))
}

type Allowed = { models: readonly Tier[]; efforts: Efforts; own: boolean; list: ModelList }

/** The models the picker may use now with their limits, whether they are this session's own choice, and the list. */
async function allowedNow($: $): Promise<Allowed> {
  const list = await listNow($)
  const lines = linesOf(list)
  return { ...inForce(await savedChoice($, lines), (await read($, autoAtom)).own, lines), list }
}

/** What the row and Settings show of it: a limit for every model, and the versions. */
const shownOf = ({ models, efforts, own, list }: Allowed) => ({
  models,
  efforts: Object.fromEntries(list.models.map(m => [m.line, efforts[m.line] ?? DEFAULT_LIMIT])),
  own,
  list: list.models.map(m => ({ line: m.line, version: m.version })),
})

/** True in a Helm window whose own row shows the pick and its switch (the watch mod passes them on, its helm.ts). */
async function helmShows($: $): Promise<boolean> {
  try {
    return (await $.env.get('HELM_WORK')) === '1'
  } catch {
    return false
  }
}

/** Shows the pick in the status line (not where Helm's row does) and leaves it where the watch mod reads it. */
async function publish($: $, applied = false): Promise<void> {
  const s = await read($, autoAtom)
  const allowed = shownOf(await allowedNow($))
  // Only once the pick follows them: a change first seen here is still to be applied (noticeModels).
  if (applied) shown = JSON.stringify(allowed)
  $.ui.status((await helmShows($)) ? undefined : !s.enabled ? 'auto off' : s.pick ? `auto ${labelOf(s.pick)}` : 'auto')
  try {
    await $.fs.write(await statePath($), JSON.stringify({ enabled: s.enabled, label: s.pick ? labelOf(s.pick) : '', reason: s.pick?.reason ?? '', ...allowed }))
  } catch {
    // the pane then shows no auto cell
  }
}

/**
 * The models or limits in force changed: a pick that is no longer allowed gives way at once (not one the person
 * named, and not in a conversation too long to move), one over its limit comes down to it, and the new choice is
 * shown. A raised limit waits for the next task.
 */
async function applyModels($: $): Promise<void> {
  const { models, efforts, list } = await allowedNow($)
  const { pick } = await read($, autoAtom)
  if (pick && pick.by !== 'override') {
    const model = fit(pick.model, models, linesOf(list))
    const effort = pick.effort && heldEffort(pick.effort, model, efforts, list)
    const next =
      model === pick.model ? (effort === pick.effort ? null : { ...pick, effort })
      : guard({ ...pick, model, effort, reason: `${pick.model} is turned off` }, await contextTokens($), pick.model, models, list, efforts)
    // Every read is a copy: the same pick is the one made at that time, on that model.
    if (next) await update($, autoAtom, s => (s.pick?.at === pick.at && s.pick.model === pick.model ? { ...s, pick: next } : s))
  }
  await publish($, true)
}

/** Notices a choice saved by Helm's Settings or another session. */
async function noticeModels($: $): Promise<void> {
  if (JSON.stringify(shownOf(await allowedNow($))) !== shown) await applyModels($)
}

/** "/auto-model models ...": shows, sets or resets which models the picker may use, and how high their effort may go. */
async function modelsCommand($: $, arg: string): Promise<string> {
  const usage = 'Use /auto-model models haiku:medium sonnet opus:xhigh (this session; the level is the highest effort), models all ... (every session) or models reset.'
  const all = /^all(\s|$)/.test(arg)
  if (arg === 'reset') await update($, autoAtom, s => ({ ...s, own: null }))
  else if (arg) {
    const before = await allowedNow($)
    const lines = linesOf(before.list)
    const named = parseModels(all ? arg.slice(3) : arg, lines)
    if (!named) return usage
    // A model named without a level keeps the one it has, also one that is off.
    const had = all ? ((await savedChoice($, lines))?.efforts ?? {}) : before.efforts
    const choice: Choice = { models: named.models, efforts: { ...had, ...named.efforts }, at: await $.clock.now() }
    if (all) {
      await $.fs.write(`${await folder($)}/settings.json`, JSON.stringify(choice))
      await update($, autoAtom, s => ({ ...s, own: null }))
    } else await update($, autoAtom, s => ({ ...s, own: choice }))
  }
  if (arg) await applyModels($)
  const now = await allowedNow($)
  return `Auto model may use ${now.models.map(m => m + (now.efforts[m] && now.efforts[m] !== DEFAULT_LIMIT ? ` up to ${now.efforts[m]}` : '')).join(', ')} (${now.own ? 'this session only' : 'every session'}).${arg ? '' : ` ${usage}`}`
}

/** On or off for this session only: every session starts on. */
async function setEnabled($: $, enabled: boolean): Promise<void> {
  await update($, autoAtom, s => ({ ...s, enabled }))
  await publish($)
}

async function contextTokens($: $): Promise<number> {
  try {
    return (await $.session.usage()).context?.tokens ?? 0
  } catch {
    return 0
  }
}

/** The model the main loop runs on now: the pick when there is one, else the session's own. */
async function currentModel($: $, s: AutoState): Promise<string> {
  if (s.pick) return s.pick.model
  try {
    return String(await $.session.model())
  } catch {
    return ''
  }
}

/** Fable would fit but is not allowed: the person is told, and how to use it. */
function suggestFable($: $, model: string, { models, list }: Allowed): void {
  if (model !== 'fable' || models.includes('fable')) return
  $.ui.toast(`This task fits Fable. Running on ${cap(fit('fable', models, linesOf(list)))}; start the message with !fable to use Fable.`)
}

/** The picker's answer to one prompt; null when it did not answer or said something else. */
async function ask($: $, prompt: string, { models, efforts, list }: Allowed) {
  const model = list.at && modelOf(list, 'haiku') ? idOf(list, 'haiku') : PICKER
  const res = await $.model.complete({ model, system: systemFor(list, models, efforts), prompt, maxTokens: 160, timeoutMs: 8000, effort: 'low' })
  return res.isAnswered ? parseVerdict(res.text, linesOf(list)) : null
}

/** The last try fell short: the running pick goes up a step, unless the person named it or the conversation is too long. */
async function raise($: $, from: Pick, failed: 'effort' | 'model'): Promise<void> {
  if (from.by === 'override') return
  const { models, efforts, list } = await allowedNow($)
  const up = stepUp(from, failed, models, efforts, list)
  const pick = up && guard({ ...up, by: 'auto', at: await $.clock.now() }, await contextTokens($), from.model, models, list, efforts)
  if (pick) await update($, autoAtom, cur => ({ ...cur, pick }))
}

/** Asks Haiku what the prompt needs; keeps the current pick for a follow-up or when the picker cannot answer. */
async function choose($: $, text: string): Promise<void> {
  const s = await read($, autoAtom)
  if (!s.enabled) return
  if (s.pick && isFollowUp(text)) return
  const parsed = await ask($, promptFor(text, s.task, s.pick), await allowedNow($))
  if (!parsed) return
  if (s.pick && !parsed.newTask) return parsed.failed === 'effort' || parsed.failed === 'model' ? raise($, s.pick, parsed.failed) : undefined
  // Read again: the choice may have changed while the picker was thinking.
  const allowed = await allowedNow($)
  const { models, efforts, list } = allowed
  suggestFable($, parsed.model, allowed)
  const v = settle(parsed, models, efforts, list)
  const at = await $.clock.now()
  const pick = guard({ model: v.model, effort: v.effort, reason: v.reason, by: 'auto', at }, await contextTokens($), await currentModel($, s), models, list, efforts)
  if (pick) await update($, autoAtom, cur => ({ ...cur, pick, task: text.slice(0, 600) }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'auto-model', description: 'Turn auto model and effort on or off (on, off, or nothing to toggle), or choose the models it may use and their highest effort', argumentHint: '[on|off|status|models]' })
    await publish($, true)
    $.clock.every(3000, () => void noticeModels($).catch(() => undefined))
    void refreshList($).catch(() => undefined)
    $.clock.every(3600_000, () => void refreshList($).catch(() => undefined))
    return next(e)
  })

  on('command.run', { command: 'auto-model' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const models = /^models(?:\s+(.*))?$/.exec(arg)
    if (models) return { text: await modelsCommand($, (models[1] ?? '').trim()) }
    const s = await read($, autoAtom)
    if (arg === 'status') {
      if (!s.enabled) return { text: 'Auto model is off.' }
      const agents = recent.length ? ` Agents: ${recent.map(r => `${r.type} ${r.label}`).join(', ')}.` : ''
      return { text: (s.pick ? `Auto model is on: ${labelOf(s.pick)} (${s.pick.reason || s.pick.by}).` : 'Auto model is on; the next new task picks a model.') + agents }
    }
    const enabled = arg === 'on' ? true : arg === 'off' ? false : !s.enabled
    await setEnabled($, enabled)
    return { text: enabled ? 'Auto model on: each new task picks its model and effort.' : 'Auto model off: the session model is used as set.' }
  })

  // "!opus ..." names the model itself: the prefix is taken off before Claude reads the prompt.
  on('prompt.submit', async ($, e, next) => {
    if (e.command || !e.text.trimStart().startsWith('!')) return next(e)
    const list = await listNow($)
    const o = overrideOf(e.text, linesOf(list))
    if (!o) return next(e)
    // The person's own word: neither the switches nor the limits count, only what the model can do.
    const effort = capEffort(o.effort, 'max', modelOf(list, o.model)?.efforts ?? [])
    const at = await $.clock.now()
    const pick = guard({ model: o.model, effort, reason: `you asked for ${o.model}`, by: 'override', at }, await contextTokens($), await currentModel($, await read($, autoAtom)), undefined, list, Object.fromEntries(linesOf(list).map(l => [l, 'max'])))
    if (pick) {
      await update($, autoAtom, s => ({ ...s, enabled: true, pick, task: o.rest.slice(0, 600) }))
      await publish($)
    } else {
      $.ui.toast(`Staying on the current model: the conversation is too long to move to ${o.model}`)
    }
    return next({ ...e, text: o.rest || e.text })
  })

  // A built-in agent type with no model on its call: the picker reads its task and names the model; its effort waits
  // for its requests. Left alone: a model named on the call, a fork, a resumed agent, an agent type a plugin or a
  // person defined (its definition may name a model, which is not shown here), and a workflow script's agent (its
  // prompt may be a placeholder and its requests may pass no hook).
  on('agent.spawn', async ($, e, next) => {
    const named = e.model && e.model !== 'inherit'
    if (named || e.fork || e.resume || e.workflow || e.provider.plugin !== 'engine') return next(e)
    if (!(await read($, autoAtom)).enabled) return next(e)
    const allowed = await allowedNow($)
    const { models, efforts, list } = allowed
    const parsed = await ask($, agentPromptFor(e), allowed)
    if (!parsed) return next(e)
    suggestFable($, parsed.model, allowed)
    const v = settle(parsed, models, efforts, list)
    const pick: Pick = { model: v.model, effort: clampEffort(v.effort), reason: v.reason, by: 'auto', at: await $.clock.now() }
    pending.set(e.prompt, [...(pending.get(e.prompt) ?? []), pick])
    let result: Awaited<ReturnType<typeof next>>
    try {
      result = await next({ ...e, model: idOf(list, pick.model) })
    } catch (err) {
      takePending(e.prompt, pick)
      throw err
    }
    if (result.deny !== undefined) {
      takePending(e.prompt, pick)
      return result
    }
    // The spawn's answer says whose pick this is: it outranks whatever a turn.start matched by prompt alone.
    if (result.agentId) {
      takePending(e.prompt, pick)
      byAgent.set(result.agentId, pick)
    }
    recent.unshift({ type: e.subagentType, label: labelOf(pick), reason: pick.reason })
    recent.length = Math.min(recent.length, RECENT_MAX)
    return result
  }).catch(($, e, next) => next(e))

  // The main loop's turn: pick before its first request goes out. A subagent's turn: claim the pick its spawn left.
  on('turn.start', async ($, e, next) => {
    if (e.agentId && !byAgent.has(e.agentId)) {
      const pick = takePending(e.text)
      if (pick) byAgent.set(e.agentId, pick)
    }
    if (!e.agentId && e.text) {
      await noticeModels($).catch(() => undefined)
      const before = (await read($, autoAtom)).pick
      try {
        if (before?.by !== 'override' || before.at < (await $.clock.now()) - 5000) await choose($, e.text)
      } catch {
        // a picker failure leaves the current model in place
      }
      if ((await read($, autoAtom)).pick !== before) await publish($)
    }
    return next(e)
  })

  // Every request of the main loop runs on the pick. A picked subagent's runs at its pick's effort (its model was
  // set at its spawn); any other subagent keeps its own, never above high, with auto on or off.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId) {
      // A pick counts only on the model it named: an agent matched by prompt alone may be another model's.
      const mine = (await read($, autoAtom)).enabled ? byAgent.get(e.agentId) : undefined
      const pick = mine && familyOf(e.model) === mine.model ? mine : undefined
      const effort = pick ? pick.effort : clampEffort(e.effort)
      return yield* next(effort === e.effort ? e : { ...e, effort })
    }
    const s = await read($, autoAtom)
    if (!s.enabled) return yield* next(e)
    if (!s.pick) {
      // No pick yet (first turn, or the picker did not answer): the session's own model must still be an allowed one.
      // and its effort within the limit.
      const fam = familyOf(e.model)
      const { models, efforts, list } = await allowedNow($)
      if (!linesOf(list).includes(fam)) return yield* next(e)
      const fits = fit(fam, models, linesOf(list))
      const to = fits === fam || hasRoom(list, fits, await contextTokens($)) ? fits : fam
      const effort = isEffort(e.effort) ? heldEffort(e.effort, to, efforts, list) : e.effort
      if (to === fam && effort === e.effort) return yield* next(e)
      return yield* next({ ...e, model: to === fam ? e.model : idOf(list, to), effort })
    }
    const { efforts, list } = await allowedNow($)
    // A limit lowered a moment ago counts already; what the person named goes over it.
    const effort = s.pick.by === 'override' ? s.pick.effort : heldEffort(s.pick.effort, s.pick.model, efforts, list)
    return yield* next({ ...e, model: idOf(list, s.pick.model), effort })
  })
}
