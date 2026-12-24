import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  AgentCard,
  AutoCell,
  Busy,
  CacheState,
  RepoStatus,
  RunningItem,
  Waiting,
} from '../types'
import type { Ended, HelmHome } from './helm'
import { BEAT_MS, helmFile, helmHome, isEffort, isModel, modelsArgs, newClicks, workFor } from './helm'
import type { SegKind, Tone } from './look'
import {
  BAD,
  EMPTY_CACHE,
  FAINT,
  HARD_COLOR,
  LABEL,
  MACHINE,
  REPO_CHIP,
  RUN,
  SEG,
  SHOWN,
  SPRITE,
  TONE,
  WARM_FOR,
  barRuns,
  cacheView,
  fmtK,
  hardnessOf,
  humanCron,
  lookOf,
  machineCells,
  machineOf,
  median,
  nextCron,
  pingDue,
  pingVerdict,
  shortModel,
  spinner,
  spriteCells,
  windowOf,
} from './look'

import {
  GIT_CHANGE,
  emptyRepo,
  artifactName,
  json,
  label,
  parseStatus,
  watchedUrl,
} from './poll'
import {
  MIN,
  PANE,
  clock,
  elapsed,
  norm,
} from './state'
import {
  SIGNAL,
  SYSTEM,
  answerOf,
  draftOf,
  parseItems,
  promptFor,
} from './waiting'

type $ = EngineInterface
type Ran = { exitCode: number | null; stdout: string; stderr: string }

const repoAtom = atom({ plugin: 'watch', key: 'repo' } as const, null as RepoStatus | null)
const runningAtom = atom({ plugin: 'watch', key: 'running' } as const, [] as RunningItem[])
const waitingAtom = atom({ plugin: 'watch', key: 'waiting' } as const, null as Waiting | null)
const checkedAtom = atom({ plugin: 'watch', key: 'checkedAt' } as const, 0)
const artifactsAtom = atom({ plugin: 'watch', key: 'artifacts' } as const, {} as Record<string, string>)
const agentsAtom = atom({ plugin: 'watch', key: 'agents' } as const, [] as AgentCard[])
const collapsedAtom = atom({ plugin: 'watch', key: 'collapsed' } as const, false)
const busyAtom = atom({ plugin: 'watch', key: 'busy' } as const, {} as Record<string, Busy>)
const frameAtom = atom({ plugin: 'watch', key: 'frame' } as const, 0)
const cacheAtom = atom({ plugin: 'watch', key: 'cache' } as const, EMPTY_CACHE as CacheState)
const autoAtom = atom({ plugin: 'watch', key: 'auto' } as const, null as AutoCell | null)

/** Spinners, walking icons and sweeping bars move this often, and only while something is running. */
const FRAME_MS = 200
const STEPS_KEY = 'agentSteps'
const COLLAPSED_KEY = 'runningCollapsed'
const ACTIVE = new Set(['pending', 'running', 'waiting'])

let busy = false
let waitSeq = 0
let animating = false
// Plain running rows show elapsed time: redraw them once a second.
let slow = false
let pinging = false
let frames = 0
const forced = new Set<string>()
// Helm (helm.ts): found once, then what was last written and which clicks were already acted on.
let helm: Promise<HelmHome | null> | undefined
let beating = false
let helmAgents = false
let lastWork = ''
let lastBeat = 0
let lastClick = 0
let lastAuto = 0
let ended: Ended[] = []

// ---------- commands ----------

async function run($: $, argv: string[], timeoutMs = 20_000): Promise<Ran> {
  try {
    const r = await $.process.run(argv, { timeoutMs, env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', NO_COLOR: '1' } })
    return { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr }
  } catch (err) {
    return { exitCode: -1, stdout: '', stderr: String(err) }
  }
}

function git($: $, path: string, args: string[], timeoutMs?: number): Promise<Ran> {
  return run($, ['git', '-C', path, ...args], timeoutMs)
}

// ---------- buttons at work ----------

/**
 * Runs a button's work with the button showing it: a spinner and `verbs[0]` while it runs, then `verbs[1]`
 * or the failure for a moment. `work` answers '' on success, else the short reason.
 */
async function withBusy($: $, key: string, verbs: readonly [string, string], work: () => Promise<string>): Promise<void> {
  if ((await read($, busyAtom))[key]?.phase === 'busy') return
  const at = await $.clock.now()
  await update($, busyAtom, m => ({ ...m, [key]: { phase: 'busy' as const, text: verbs[0], at } }))
  let failed = ''
  try {
    failed = await work()
  } catch (err) {
    failed = String(err)
  }
  await settle($, key, failed ? { phase: 'fail', text: label(failed, 30) } : { phase: 'done', text: verbs[1] })
}

/** Shows how a button's work ended, then forgets it. */
async function settle($: $, key: string, end: Omit<Busy, 'at'>): Promise<void> {
  const at = await $.clock.now()
  await update($, busyAtom, m => ({ ...m, [key]: { ...end, at } }))
  $.clock.after(end.phase === 'fail' ? SHOWN.fail : SHOWN.done, () => {
    void update($, busyAtom, m => {
      const cur = m[key]
      if (!cur || cur.phase === 'busy' || cur.at !== at) return m
      const rest = { ...m }
      delete rest[key]
      return rest
    })
  })
}

async function homeDir($: $): Promise<string> {
  return ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/')
}

async function readText($: $, path: string): Promise<string> {
  try {
    return await $.fs.read(path)
  } catch {
    return ''
  }
}

// ---------- polling ----------

const STATUS = ['status', '--porcelain=v1', '-b', '-z']

async function readGit($: $, path: string, before: RepoStatus | undefined, now: number): Promise<RepoStatus> {
  const r: RepoStatus = { ...(before ?? emptyRepo(path)), error: '', checkedAt: now }
  const st = await git($, path, STATUS)
  if (st.exitCode !== 0) return { ...r, error: 'not a git repo' }
  const s = parseStatus(st.stdout)
  Object.assign(r, { branch: s.branch, hasUpstream: s.hasUpstream, ahead: s.ahead, behind: s.behind, dirty: s.dirty, files: s.files })
  const top = await git($, path, ['rev-parse', '--show-toplevel'])
  if (top.exitCode === 0) r.name = top.stdout.trim().split('/').pop() ?? r.name
  return r
}

/**
 * The repo this session works in, for the header (name and branch). CI, the live site, PRs and the changelog moved to
 * Helm's project rows and changes popover, so nothing here asks GitHub or Netlify.
 */
async function tick($: $, force: boolean): Promise<void> {
  if (busy) return
  busy = true
  try {
    const now = await $.clock.now()
    const top = await git($, norm(await $.session.cwd()), ['rev-parse', '--show-toplevel'])
    const current = top.exitCode === 0 ? norm(top.stdout.trim()) : ''
    if (!current) {
      await update($, repoAtom, () => null)
      await update($, checkedAtom, () => now)
      return
    }
    const mine = await read($, repoAtom)
    const before = mine && norm(mine.path) === current ? mine : undefined
    const due = force || forced.has(current) || !before || now - before.checkedAt > 3 * MIN
    forced.clear()
    if (due) {
      const r = await readGit($, current, before, now)
      await update($, repoAtom, () => r)
    }
    await update($, checkedAtom, () => now)
  } catch (err) {
    $.ui.log(`watch: ${String(err)}`, { to: 'debug' })
  } finally {
    busy = false
  }
}

// ---------- running work ----------

/** Stops a background task, a cron or a subagent by its id; '' when it stopped, else why not. */
async function stopTask($: $, id: string, isCron: boolean): Promise<string> {
  const res = (isCron ? await $.tool.call({ tool: 'CronDelete', id }) : await $.tool.call({ tool: 'TaskStop', task_id: id })) as { deny?: string; isError?: boolean; text?: string }
  if (res.deny) return res.deny
  return res.isError ? label(res.text ?? 'failed', 30) : ''
}

async function stopItem($: $, item: RunningItem): Promise<string> {
  const failed = await stopTask($, item.id, item.kind === 'cron')
  // The row stays while the button says it stopped.
  if (!failed) $.clock.after(SHOWN.done, () => void update($, runningAtom, list => list.filter(x => x.id !== item.id)))
  return failed
}

async function stopAgent($: $, card: AgentCard): Promise<string> {
  const failed = await stopTask($, card.id, false)
  if (!failed) $.clock.after(SHOWN.done, () => void update($, agentsAtom, list => list.filter(x => x.id !== card.id)))
  return failed
}

// ---------- agents ----------

async function stepHistory($: $): Promise<Record<string, number[]>> {
  try {
    const got = await $.store.get(STEPS_KEY)
    return got && typeof got === 'object' ? (got as Record<string, number[]>) : {}
  } catch {
    return {}
  }
}

/** The median step count of this type's past runs: what its bar fills toward. 0 when none finished yet. */
async function estimateFor($: $, type: string): Promise<number> {
  return median((await stepHistory($))[type] ?? [])
}

async function recordSteps($: $, type: string, steps: number): Promise<void> {
  const all = await stepHistory($)
  await $.store.set(STEPS_KEY, { ...all, [type]: [...(all[type] ?? []), steps].slice(-15) })
}

function newCard(id: string, type: string, title: string, model: string, est: number, now: number): AgentCard {
  return { id, type, title: label(title || type, 80), model, effort: '', steps: 0, est, tokens: 0, since: now, lastAt: now }
}

/**
 * Brings the cards in line with the engine's own list: ended agents leave, and running ones this module
 * has no card for (started before it loaded) get one. A card the list does not name (a workflow's agent)
 * stays until its turn ends, or ten quiet minutes.
 */
async function syncAgents($: $): Promise<void> {
  let list: Awaited<ReturnType<$['agent']['list']>>
  try {
    list = await $.agent.list()
  } catch {
    return
  }
  const now = await $.clock.now()
  const cards = await read($, agentsAtom)
  const byId = new Map(list.map(a => [a.id, a]))
  const adopted: AgentCard[] = []
  for (const a of list) {
    if (a.teammateId || !ACTIVE.has(a.status) || cards.some(c => c.id === a.id)) continue
    adopted.push(newCard(a.id, a.type, a.description, '', await estimateFor($, a.type), now))
  }
  const ends = (c: AgentCard) => {
    const a = byId.get(c.id)
    return a ? !ACTIVE.has(a.status) : now - c.lastAt > 10 * MIN
  }
  if (!adopted.length && !cards.some(ends)) return
  await update($, agentsAtom, cur => [...cur.filter(c => !ends(c)), ...adopted.filter(n => !cur.some(c => c.id === n.id))])
}

/** An agent's turn ended: a run that answered teaches its type's step count; the card leaves. */
async function finishAgent($: $, id: string, answered: boolean): Promise<void> {
  ended = [...ended.filter(x => x.id !== id), { id, ok: answered }].slice(-10)
  const card = (await read($, agentsAtom)).find(c => c.id === id)
  if (!card) return
  await update($, agentsAtom, list => list.filter(c => c.id !== id))
  if (answered && card.steps > 0) await recordSteps($, card.type, card.steps).catch(() => undefined)
}

async function toggleRunning($: $): Promise<void> {
  const next = !(await read($, collapsedAtom))
  await update($, collapsedAtom, () => next)
  try {
    await $.store.set(COLLAPSED_KEY, next)
  } catch {
    // remembered for this session only
  }
}

// ---------- prompt cache ----------

async function keepWarm($: $): Promise<string> {
  const now = await $.clock.now()
  const c = await read($, cacheAtom)
  if (cacheView(c, now).state !== 'warm') return 'cache is cold'
  await update($, cacheAtom, cur => ({ ...cur, heldUntil: now + WARM_FOR, note: '' }))
  return ''
}

async function stopWarm($: $, note: string): Promise<void> {
  await update($, cacheAtom, cur => ({ ...cur, heldUntil: 0, note }))
}

/** Inside a keep-warm window, one tiny question over the transcript after 50 quiet minutes restarts the cache's hour. */
async function warmCheck($: $): Promise<void> {
  if (pinging) return
  const now = await $.clock.now()
  const c = await read($, cacheAtom)
  if (c.heldUntil && now >= c.heldUntil) return stopWarm($, 'keep warm ended')
  if (!pingDue(c, now)) return
  pinging = true
  try {
    const res = await $.model.fork({ prompt: 'Reply with the single word: warm' })
    if (!res.isAnswered) return stopWarm($, `keep warm stopped: ${res.reason}`)
    const why = pingVerdict(res.usage)
    if (why) return stopWarm($, `keep warm stopped: ${why}`)
    const at = await $.clock.now()
    await update($, cacheAtom, cur => ({ ...cur, lastAt: at, lastPingAt: at, note: `pinged, read ${fmtK(res.usage.cache_read_input_tokens)}` }))
  } catch (err) {
    await stopWarm($, `keep warm stopped: ${label(String(err), 40)}`)
  } finally {
    pinging = false
  }
}

async function addPending($: $, id: string, kind: string, text: string, detail = ''): Promise<void> {
  const since = await $.clock.now()
  await update($, runningAtom, list => [...list, { id: `pending-${id}`, kind, label: label(text, 80), detail: label(detail === text ? '' : detail, 120), since, canStop: false }])
}

// ---------- waiting on you ----------

async function clearWaiting($: $): Promise<void> {
  waitSeq += 1
  await update($, waitingAtom, () => null)
}

async function extractWaiting($: $, answer: string): Promise<void> {
  const mine = ++waitSeq
  const tail = answer.slice(-2500)
  if (!SIGNAL.test(tail.slice(-1200))) {
    await update($, waitingAtom, () => null)
    return
  }
  const prompt = promptFor(tail)
  let res = await $.model.complete({ model: 'claude-haiku-5-5', system: SYSTEM, prompt, maxTokens: 700, timeoutMs: 30_000 })
  if (!res.isAnswered && res.reason === 'api-error') res = await $.model.complete({ model: 'haiku', system: SYSTEM, prompt, maxTokens: 700, timeoutMs: 30_000 })
  // A newer prompt or reply arrived while the model read this one.
  if (mine !== waitSeq || !res.isAnswered) return
  const items = parseItems(res.text)
  await update($, waitingAtom, () => (items.length ? { items, picks: items.map(() => ''), draft: '' } : null))
}

/** One open item answers at once; several build up a draft in the prompt box for the person to send. */
async function pick($: $, index: number, key: string): Promise<void> {
  const w: Waiting | null = await read($, waitingAtom)
  const item = w?.items[index]
  if (!w || !item) return
  if (w.items.length === 1) {
    await clearWaiting($)
    void $.prompt.submit({ text: answerOf(item, key) })
    return
  }
  const picks = w.items.map((_, i) => (i === index ? key : (w.picks[i] ?? '')))
  const draft = draftOf(w.items, picks)
  const box = await $.prompt.read()
  // Never overwrite what the person typed themselves.
  if (!box.text.trim() || box.text === w.draft) await $.prompt.fill({ text: draft, mode: 'replace' })
  await update($, waitingAtom, cur => (cur ? { ...cur, picks, draft } : cur))
}

// ---------- auto model ----------

/** What the auto-model mod left for this session; null when it is not loaded here. */
async function readAuto($: $): Promise<void> {
  let text = ''
  try {
    text = await readText($, `${await homeDir($)}/.claude/auto-model/${await $.session.id()}.json`)
  } catch {
    // no session id or home: no cell
  }
  const got = json<Partial<AutoCell>>(text)
  const cell: AutoCell | null = got && typeof got.enabled === 'boolean' ? {
        enabled: got.enabled,
        label: String(got.label ?? ''),
        reason: String(got.reason ?? ''),
        ...(Array.isArray(got.models) ? { models: got.models.filter(isModel), own: got.own === true } : {}),
        ...(got.efforts && typeof got.efforts === 'object' ? { efforts: Object.fromEntries(Object.entries(got.efforts).filter(([m, e]) => isModel(m) && isEffort(e))) } : {}),
        ...(Array.isArray(got.list) ? { list: got.list.filter(l => isModel(l?.line)).map(l => ({ line: l.line, version: String(l.version ?? '').slice(0, 12) })) } : {}),
      }
    : null
  await update($, autoAtom, cur => (JSON.stringify(cur) === JSON.stringify(cell) ? cur : cell))
}

/** The auto cell's press: the mod's own command switches it, so the two never disagree. */
async function toggleAuto($: $): Promise<string> {
  const cur = await read($, autoAtom)
  await $.command.run({ command: 'auto-model', args: cur?.enabled ? 'off' : 'on' })
  await readAuto($)
  return ''
}

/** A forced poll for the refresh button, after any poll already running. */
async function refreshNow($: $): Promise<string> {
  for (let i = 0; busy && i < 30; i++) await $.clock.sleep(200)
  await tick($, true)
  const r = await read($, repoAtom)
  return r?.error && r.error !== 'not a git repo' ? r.error : ''
}

// ---------- Helm ----------

/** Where Helm wants this session's work, or null where the pane shows it. The environment never changes. */
function helmOf($: $): Promise<HelmHome | null> {
  return (helm ??= Promise.all([$.env.get('HELM_WORK'), $.env.get('HELM_AGENT_ID'), $.env.get('HELM_AGENT_DIR')])
    .then(([work, id, dir]) => helmHome(work, id, dir))
    .catch(() => null))
}

/** A click in Helm does what the pane's own button does. */
async function helmClicks($: $, text: string, now: number): Promise<void> {
  for (const c of newClicks(text, lastClick, now)) {
    lastClick = c.n
    if (c.act === 'stop') {
      const card = (await read($, agentsAtom)).find(a => a.id === c.id)
      const item = (await read($, runningAtom)).find(i => i.id === c.id && i.canStop)
      if (card) void withBusy($, `stop-${c.id}`, ['stopping', 'stopped'], () => stopAgent($, card))
      else if (item) void withBusy($, `stop-${c.id}`, ['stopping', 'stopped'], () => stopItem($, item))
    } else if (c.act === 'hold') {
      void withBusy($, 'warm', ['working', 'done'], () => (c.on ? keepWarm($) : stopWarm($, '').then(() => '')))
    } else if (c.act === 'models') {
      void withBusy($, 'models', ['working', 'done'], async () => {
        await $.command.run({ command: 'auto-model', args: modelsArgs(c.models, c.efforts) })
        await readAuto($)
        return ''
      })
    } else if ((await read($, autoAtom))?.enabled === !c.on) {
      void withBusy($, 'auto', ['working', 'done'], () => toggleAuto($))
    }
  }
}

/** Acts on what was clicked in Helm, then writes what Helm draws if it changed. Nothing outside Helm. */
async function helmBeat($: $): Promise<void> {
  if (beating) return
  beating = true
  try {
    const home = await helmOf($)
    if (!home) return
    const now = await $.clock.now()
    const session = await $.session.id()
    const out = helmFile(home, session, 'work')
    if (!out) return
    // A click from before this module loaded is nobody's any more.
    if (!lastClick) lastClick = now
    await helmClicks($, await readText($, helmFile(home, session, 'do')), now)
    // A typed /auto-model changes only that mod's file: no turn, no click.
    if (now - lastAuto >= 2000) {
      lastAuto = now
      await readAuto($)
    }
    const agents = await read($, agentsAtom)
    helmAgents = agents.length > 0
    const work = workFor(
      home,
      session,
      { agents, running: await read($, runningAtom), cache: await read($, cacheAtom), auto: await read($, autoAtom), waiting: await read($, waitingAtom), busy: await read($, busyAtom), ended },
      now,
    )
    const text = JSON.stringify(work)
    if (text === lastWork && now - lastBeat < BEAT_MS) return
    await $.fs.write(out, JSON.stringify({ ...work, ts: now }))
    lastWork = text
    lastBeat = now
  } catch (err) {
    $.ui.log(`watch: ${String(err)}`, { to: 'debug' })
  } finally {
    beating = false
  }
}

// ---------- hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'watch', description: 'Open the Watch pane: the session repo, the prompt cache, auto-model and running work' })
    if (!(await helmOf($))) void $.ui.open({ id: PANE, title: 'Watch' })
    try {
      if ((await $.store.get(COLLAPSED_KEY)) === true) await update($, collapsedAtom, () => true)
    } catch {
      // expanded by default
    }
    $.clock.after(1000, () => {
      void tick($, false)
      void readAuto($)
    })
    $.clock.every(60_000, () => {
      void tick($, false)
      void warmCheck($)
      void readAuto($)
    })
    $.clock.every(FRAME_MS, () => {
      frames += 1
      if (animating || (slow && frames % 5 === 0)) void update($, frameAtom, n => n + 1)
      if (frames % (animating || helmAgents ? 10 : 50) === 0) void syncAgents($)
      if (frames % 3 === 0) void helmBeat($)
    })
    return next(e)
  })

  // A subagent starting: its card, before its first step.
  on('agent.spawn', async ($, e, next) => {
    const got = await next(e)
    try {
      const id = got.agentId
      if (id && !e.isTeammate) {
        const card = newCard(id, e.subagentType, e.description, got.model ?? '', await estimateFor($, e.subagentType), await $.clock.now())
        await update($, agentsAtom, list => [...list.filter(c => c.id !== id), card])
      }
    } catch {
      // bookkeeping never changes the spawn
    }
    return got
  })

  // Every model request: a subagent's counts as a step on its card; the main loop's restarts the cache's hour.
  on('turn.step', async function* ($, e, next) {
    const res = yield* next(e)
    try {
      const now = await $.clock.now()
      const u = res.usage
      const tokens = u ? u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens : 0
      const id = e.agentId
      if (id) {
        if (!(await read($, agentsAtom)).some(c => c.id === id)) await syncAgents($)
        const effort = typeof e.effort === 'string' ? e.effort : ''
        await update($, agentsAtom, list =>
          list.map(c => (c.id === id ? { ...c, steps: c.steps + 1, model: e.model || c.model, effort: effort || c.effort, tokens: tokens || c.tokens, lastAt: now } : c)),
        )
      } else if (u) {
        // By the turn's first request the auto-model mod has made its pick.
        if (e.index === 0) void readAuto($)
        const ctx = await $.session
          .usage()
          .then(x => x.context)
          .catch(() => undefined)
        await update($, cacheAtom, c => ({ ...c, lastAt: now, tokens: ctx?.tokens ?? tokens, window: ctx?.window ?? c.window, model: e.model, note: c.heldUntil > now ? c.note : '' }))
      }
    } catch {
      // bookkeeping never changes the response
    }
    return res
  })

  on('command.run', { command: 'watch' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'Watch' })
    void tick($, true)
    return { text: opened.isPlaced ? 'Watch pane open, refreshing.' : 'Watch pane is open but the terminal is too narrow to place it.' }
  })

  // After git work in this session, check the repo now (its branch in the header).
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    try {
      if (e.tool === 'Bash' || e.tool === 'PowerShell') {
        const cmd = String(e.command ?? '')
        if (GIT_CHANGE.test(cmd)) {
          const repo = await read($, repoAtom)
          if (repo) {
            const p = norm(repo.path)
            forced.add(p)
            void tick($, false)
          }
        }
        if (e.run_in_background) await addPending($, e.tool_use_id, 'shell', e.description || cmd, cmd)
      } else if (e.tool === 'Artifact' && (e.action ?? 'publish') === 'publish' && !('deny' in ran) && !ran.isError) {
        // The title each artifact went out under, so the watch Claude Code keeps on it is named in Running.
        const out = ran.result as unknown as { url?: unknown; title?: unknown }
        const url = typeof out.url === 'string' ? out.url : e.url ?? ''
        const title = typeof out.title === 'string' ? out.title : e.title ?? ''
        const file = (e.file_path ?? '').split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? ''
        if (url) await update($, artifactsAtom, known => ({ ...known, [url]: title || known[url] || file }))
      }
    } catch {
      // bookkeeping never changes the tool's result
    }
    return ran
  })

  // The engine's own list of in-flight work and session crons, at the end of every turn.
  on('classic.Stop', async ($, e, next) => {
    try {
      const now = await $.clock.now()
      const before = new Map((await read($, runningAtom)).map(x => [x.id, x.since]))
      const titles = await read($, artifactsAtom)
      const items: RunningItem[] = [
        // Subagents have cards of their own.
        ...(e.background_tasks ?? []).filter(t => t.type !== 'subagent' && !t.agent_type).map(t => {
          // Claude Code watches each artifact this session publishes, for comments sent to Claude.
          const watched = watchedUrl(t.description)
          const name = watched
            ? artifactName(watched, titles)
            : t.type === 'shell' ? t.description || t.command || t.id : t.type === 'workflow' ? t.name || t.description : t.description
          const detail = watched
            ? 'comments sent to Claude'
            : t.type === 'shell' ? (t.command ?? '') : t.type === 'workflow' ? (t.name ? t.description : '') : [t.server, t.tool].filter(Boolean).join(' · ')
          return {
            id: t.id,
            kind: watched ? 'watch' : t.type,
            label: label(name, 80),
            detail: label(detail === name ? '' : detail, 120),
            since: before.get(t.id) ?? now,
            canStop: true,
          }
        }),
        ...(e.session_crons ?? []).map(c => ({
          id: c.id,
          kind: 'cron',
          label: label(c.prompt, 80),
          detail: humanCron(c.schedule),
          schedule: c.schedule,
          since: before.get(c.id) ?? now,
          canStop: true,
        })),
      ]
      await update($, runningAtom, () => items)
    } catch {
      // leave the last list in place
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await clearWaiting($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId) {
      await finishAgent($, e.agentId, e.reason === 'answer').catch(() => undefined)
    } else {
      void readAuto($)
    }
    if (!e.agentId && e.reason === 'answer' && e.answer) {
      const answer = e.answer
      $.clock.after(1, () => void extractWaiting($, answer).catch(() => undefined))
    }
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const Raster = 'Raster' in table ? table.Raster : undefined
    const repo = await read($, repoAtom)
    const running = await read($, runningAtom)
    const checkedAt = await read($, checkedAtom)
    const agents = await read($, agentsAtom)
    const collapsed = await read($, collapsedAtom)
    const busyMap = await read($, busyAtom)
    const frame = await read($, frameAtom)
    const cache = await read($, cacheAtom)
    const auto = await read($, autoAtom)
    const now = await $.clock.now()
    const width = Math.max(30, e.props.bodyColumns - 2)

    /** A button's work running, or how it ended while that still shows. */
    const live = (key: string): Busy | undefined => {
      const b = busyMap[key]
      return b && (b.phase === 'busy' || now - b.at < SHOWN[b.phase]) ? b : undefined
    }
    animating =
      agents.length > 0 ||
      Object.keys(busyMap).some(k => live(k)?.phase === 'busy')
    slow = running.length > 0

    const chipText = (t: Tone, text: string) =>
      t.bold ? (
        <Text color={t.fg} backgroundColor={t.bg} bold>
          {` ${text} `}
        </Text>
      ) : (
        <Text color={t.fg} backgroundColor={t.bg}>
          {` ${text} `}
        </Text>
      )
    /** A colored button; while its work runs, a spinner and a verb in its place, then how it ended. */
    const chip = (key: string, text: string, tone: Tone, onPress: () => unknown, hotkey?: string) => {
      const b = live(key)
      if (b) {
        const t = b.phase === 'busy' ? tone : b.phase === 'done' ? TONE.done : TONE.fail
        return chipText(t, `${b.phase === 'busy' ? spinner(frame) : b.phase === 'done' ? '✓' : '✗'} ${b.text}`)
      }
      return hotkey ? (
        <Button key={key} plain hotkey={hotkey} onPress={() => void onPress()}>
          {chipText(tone, text)}
        </Button>
      ) : (
        <Button key={key} plain onPress={() => void onPress()}>
          {chipText(tone, text)}
        </Button>
      )
    }
    const act = (key: string, verbs: readonly [string, string], work: () => Promise<string>) => () => withBusy($, key, verbs, work)
    const sep = () => <Text dimColor> · </Text>

    /** One cell of the health strip: a word and its state, on its state's ground. */
    const seg = (text: string, kind: SegKind) =>
      kind === 'bad' || kind === 'warn' ? (
        <Text color={SEG[kind].fg} backgroundColor={SEG[kind].bg} bold>
          {` ${text} `}
        </Text>
      ) : (
        <Text color={SEG[kind].fg} backgroundColor={SEG[kind].bg}>
          {` ${text} `}
        </Text>
      )
    const glyph = (state: string, k = 2) => (state === 'ok' ? '✓' : state === 'fail' ? '✗' : spinner(frame, k))
    const segOf = (state: string): SegKind => (state === 'ok' ? 'ok' : state === 'fail' ? 'bad' : 'run')

    /** The cache cell is the keep-warm switch: press to hold a warm cache, press again to let it go. */
    const cacheSeg = () => {
      const v = cacheView(cache, now)
      const held = cache.heldUntil > now
      const tokens = cache.tokens ? ` ${fmtK(cache.tokens)}` : ''
      if (live('warm')) return chip('warm', '', TONE.warm, () => undefined)
      if (live('warm-off')) return chip('warm-off', '', TONE.out, () => undefined)
      if (held) {
        return (
          <Button key="warm-off" plain onPress={() => void withBusy($, 'warm-off', ['stopping', 'stopped'], () => stopWarm($, '').then(() => ''))}>
            {seg(`cache held${tokens}`, 'ok')}
          </Button>
        )
      }
      if (v.state === 'warm') {
        return (
          <Button key="warm" plain onPress={() => void withBusy($, 'warm', ['arming', 'armed'], () => keepWarm($))}>
            {seg(`cache ${v.left}m${tokens}`, v.left > 20 ? 'n' : v.left > 5 ? 'warn' : 'bad')}
          </Button>
        )
      }
      return seg(v.state === 'cold' ? 'cache cold' : 'cache -', 'n')
    }

    /** The auto-model switch: its pick while on, grey "auto off" while off; absent when that mod is not loaded. */
    const autoSeg = () => {
      if (live('auto')) return chip('auto', '', TONE.out, () => undefined)
      if (!auto) return null
      return (
        <Button key="auto" plain onPress={() => void withBusy($, 'auto', auto.enabled ? ['turning off', 'off'] : ['turning on', 'on'], () => toggleAuto($))}>
          {auto.enabled ? seg(`auto ${auto.label || 'on'}`, 'ok') : seg('auto off', 'n')}
        </Button>
      )
    }

    const strip = () => {
      const cells: JSX.Element[] = []
      // Git, CI, the live site, PRs and the changelog live in Helm (project rows and the changes popover).
      cells.push(cacheSeg())
      const autoCell = autoSeg()
      if (autoCell) cells.push(autoCell)
      return (
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          {cells}
        </Box>
      )
    }

    type Problem = { key: string; tone: 'bad' | 'warn' | 'info'; title: string; when?: string; lines: string[]; buttons: JSX.Element[] }

    /** Everything that is not fine, worst first; an all-clear repo has none. */
    const problems = (r: RepoStatus | null): Problem[] => {
      const out: Problem[] = []
      if (r) {
        if (r.error === 'not a git repo') out.push({ key: 'nogit', tone: 'bad', title: 'Not a git repo', lines: [], buttons: [] })
        if (r.error && r.error !== 'not a git repo') out.push({ key: 'err', tone: 'warn', title: r.error, lines: [], buttons: [] })
      }
      const v = cacheView(cache, now)
      if (cache.heldUntil > now) out.push({ key: 'held', tone: 'info', title: `Cache held to ${clock(cache.heldUntil)}`, lines: cache.note ? [cache.note] : [], buttons: [] })
      else if (cache.note) out.push({ key: 'note', tone: 'warn', title: cache.note, lines: [], buttons: [] })
      else if (v.state === 'warm' && v.left <= 10) out.push({ key: 'cools', tone: 'warn', title: `Cache cools in ${v.left}m`, lines: ['press the cache cell to keep it warm'], buttons: [] })
      return out
    }

    const problemRow = (p: Problem) => {
      const c = p.tone === 'bad' ? BAD : p.tone === 'warn' ? RUN : FAINT
      return (
        <Box key={`p-${p.key}`} flexDirection="column">
          <Box justifyContent="space-between">
            <Text wrap="truncate-end">
              <Text color={c}>▎</Text>
              {p.tone === 'info' ? (
                <Text>{p.title}</Text>
              ) : (
                <Text color={c} bold>
                  {p.title}
                </Text>
              )}
              {p.when ? <Text dimColor>{` · ${p.when}`}</Text> : null}
            </Text>
            {p.buttons.length ? <Box columnGap={1}>{p.buttons}</Box> : <Text> </Text>}
          </Box>
          {p.lines.map(line => (
            <Text wrap="truncate-end">
              <Text color={c}>▎</Text>
              <Text dimColor={p.tone === 'info'}>{line}</Text>
            </Text>
          ))}
        </Box>
      )
    }

    /** The repo's name and branch; the right side is the refresh button, showing when it last checked. */
    const header = (r: RepoStatus | null) => {
      const at = clock(r?.checkedAt ?? checkedAt)
      return (
        <Box justifyContent="space-between">
          <Text wrap="truncate-end">
            {r ? (
              <Text color={REPO_CHIP.fg} backgroundColor={REPO_CHIP.bg} bold>
                {` ${r.name} `}
              </Text>
            ) : (
              <Text dimColor>{checkedAt ? 'not in a git repo' : 'loading...'}</Text>
            )}
            {r?.branch ? <Text bold>{` ${r.branch}`}</Text> : null}
          </Text>
          {live('refresh') ? (
            chip('refresh', '', TONE.refresh, () => undefined)
          ) : (
            <Button key="refresh" plain hotkey="r" onPress={() => void withBusy($, 'refresh', ['refreshing', 'refreshed'], () => refreshNow($))}>
              <Text dimColor>{`↻ ${at}`}</Text>
            </Button>
          )}
        </Box>
      )
    }

    const bar = (a: AgentCard, w: number, seed: number, color: string) => (
      <Text>
        {barRuns(a.steps, a.est, w, frame, seed).map(r => (
          <Text color={r.on ? color : FAINT}>{'━'.repeat(r.n)}</Text>
        ))}
      </Text>
    )

    /** One running subagent: its type's walking icon, what it does, how hard, how far along. */
    const agentCard = (a: AgentCard, i: number) => {
      const look = lookOf(a.type)
      const hard = hardnessOf(a.effort)
      const color = hard ? HARD_COLOR[hard] : look.body
      const pct = a.tokens ? Math.round((a.tokens / windowOf(a.model, cache.model, cache.window)) * 100) : 0
      const stats = `${a.tokens ? `ctx ${pct}% · ${fmtK(a.tokens)}  ` : ''}${elapsed(a.since, now)}`
      const steps = a.est ? `${a.steps}/~${a.est} steps` : `${a.steps}/? steps`
      const model = [shortModel(a.model), a.effort].filter(Boolean).join(' · ')
      const stopKey = `stop-${a.id}`
      return (
        <Box flexDirection="column">
          <Box flexDirection="row">
            {Raster ? (
              <Raster key={`icon-${a.id}`} columns={SPRITE.columns} rows={SPRITE.rows} cells={spriteCells(look, Math.floor(frame / 2) + i)} />
            ) : (
              <Box width={SPRITE.columns}>
                <Text color={look.body}>{look.glyph}</Text>
              </Box>
            )}
            <Box flexDirection="column" marginLeft={2} flexGrow={1} flexShrink={1}>
              <Box justifyContent="space-between">
                <Text bold wrap="truncate-end">
                  {a.title}
                </Text>
                <Box columnGap={1}>
                  <Text color={look.body}>{spinner(frame, i * 3)}</Text>
                  {chip(stopKey, 'stop', TONE.stop, act(stopKey, ['stopping', 'stopped'], () => stopAgent($, a)))}
                </Box>
              </Box>
              <Text wrap="truncate-end">
                <Text color={look.body}>{a.type}</Text>
                {model ? <Text dimColor>{` · ${model}`}</Text> : null}
              </Text>
              <Box justifyContent="space-between">
                <Text>
                  {hard ? <Text color={color}>{`${hard} `}</Text> : null}
                  {steps}
                </Text>
                <Text dimColor>{stats}</Text>
              </Box>
              {bar(a, width - SPRITE.columns - 2, i * 7, color)}
            </Box>
          </Box>
          <Text color={FAINT}>{'─'.repeat(width)}</Text>
        </Box>
      )
    }

    /** The same agent on one line, for the collapsed section. */
    const agentRow = (a: AgentCard, i: number) => {
      const look = lookOf(a.type)
      const hard = hardnessOf(a.effort)
      const color = hard ? HARD_COLOR[hard] : look.body
      return (
        <Box justifyContent="space-between">
          <Text wrap="truncate-end">
            {'  '}
            <Text color={look.body}>{look.glyph}</Text>
            {` ${a.title}`}
          </Text>
          <Text>
            {' '}
            {bar(a, 6, i * 7, color)}
            {' '}
            <Text color={color}>{(hard ?? '').padEnd(6)}</Text>
            <Text dimColor>{elapsed(a.since, now).padStart(6)}</Text>
          </Text>
        </Box>
      )
    }

    /**
     * Shells, workflows, monitors, crons and artifact watches: a small machine and two rows (what runs, its
     * kind and command), or one line in the collapsed section. A cron counts down to its next run.
     */
    const otherRow = (item: RunningItem) => {
      const key = `stop-${item.id}`
      const m = machineOf(item.kind)
      const next = item.kind === 'cron' && item.schedule ? nextCron(item.schedule, now) : 0
      const when =
        item.kind === 'cron' ? (
          <Text color={m.color}>{next ? `next ${elapsed(now, next)}` : 'scheduled'}</Text>
        ) : item.kind === 'watch' ? (
          <Text dimColor>watching</Text>
        ) : (
          <Text dimColor>{elapsed(item.since, now)}</Text>
        )
      const stop = item.canStop || live(key) ? chip(key, 'stop', TONE.stop, act(key, ['stopping', 'stopped'], () => stopItem($, item))) : <Text> </Text>
      if (collapsed) {
        return (
          <Box justifyContent="space-between">
            <Text wrap="truncate-end">
              {'  '}
              <Text color={m.color}>{m.glyph}</Text>
              {` ${item.label}`}
            </Text>
            <Box columnGap={1}>
              {when}
              {stop}
            </Box>
          </Box>
        )
      }
      return (
        <Box flexDirection="row">
          {Raster ? (
            <Raster key={`icon-${item.id}`} columns={MACHINE.columns} rows={MACHINE.rows} cells={machineCells(item.kind, now)} />
          ) : (
            <Box width={MACHINE.columns}>
              <Text color={m.color}>{m.glyph}</Text>
            </Box>
          )}
          <Box flexDirection="column" marginLeft={2} flexGrow={1} flexShrink={1}>
            <Box justifyContent="space-between">
              <Text bold wrap="truncate-end">
                {item.label}
              </Text>
              <Box columnGap={1}>
                {when}
                {stop}
              </Box>
            </Box>
            <Text wrap="truncate-end">
              <Text color={m.color}>{m.word}</Text>
              {item.detail ? <Text dimColor>{` · ${item.detail}`}</Text> : null}
            </Text>
          </Box>
        </Box>
      )
    }

    const n = agents.length
    const issues = problems(repo)
    return (
      <Box flexDirection="column" paddingX={1}>
        {header(repo)}
        {strip()}
        {issues.length ? (
          <Box flexDirection="column" marginTop={1}>
            {issues.map(problemRow)}
          </Box>
        ) : null}
        <Box flexDirection="column" marginTop={1}>
          <Button key="running" plain onPress={() => void toggleRunning($)}>
            <Text color={LABEL.running}>{collapsed ? '▸' : '▾'}</Text>
            <Text bold>{' Running'}</Text>
            <Text dimColor>{!n && !running.length ? ' · nothing in the background' : ` · ${n} agent${n === 1 ? '' : 's'}${running.length ? ` · ${running.length} other` : ''}`}</Text>
          </Button>
          {agents.map((a, i) => (collapsed ? agentRow(a, i) : agentCard(a, i)))}
          {running.map(otherRow)}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Helm's own answer buttons show these.
    if (await helmOf($)) return next(e)
    const w = await read($, waitingAtom)
    if (!w || !w.items.length || e.props.hasSurvey || e.props.isWorking) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const q = w.items.filter(i => i.kind === 'question').length
    const a = w.items.length - q
    const summary = [q ? `${q} question${q > 1 ? 's' : ''}` : '', a ? `${a} manual step${a > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')
    const rows = Math.max(1, e.props.maxRows - 3)
    return (
      <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1}>
        <Text>
          <Text bold color="claude">
            Waiting on you
          </Text>
          <Text dimColor>{`  ${summary}`}</Text>
        </Text>
        {w.items.slice(0, rows).map((it, i) => (
          <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
            <Text dimColor>{String(i + 1)}</Text>
            <Text>{it.text}</Text>
            {it.kind === 'action' ? (
              <Button key={`done-${i}`} variant={w.picks[i] ? 'primary' : undefined} onPress={() => pick($, i, 'done')}>
                Done
              </Button>
            ) : it.options.length ? (
              it.options.map(o => (
                <Button key={`opt-${i}-${o.key}`} variant={w.picks[i] === o.key ? 'primary' : undefined} onPress={() => pick($, i, o.key)}>
                  {o.label ? `${o.key}  ${o.label}` : o.key}
                </Button>
              ))
            ) : (
              <Text dimColor>type your answer</Text>
            )}
          </Box>
        ))}
      </Box>
    )
  })
}
