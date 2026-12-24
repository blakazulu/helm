/** The repo this session works in, for the pane's header. CI, the live site, PRs and the changelog live in Helm. */
export type RepoStatus = {
  path: string
  name: string
  branch: string
  hasUpstream: boolean
  ahead: number
  behind: number
  dirty: number
  /** Changed and untracked paths from git status, relative to the repo root. */
  files: string[]
  error: string
  checkedAt: number
}

/**
 * Background work that is not a subagent: a shell, workflow, monitor, cron or artifact watch. `detail` is
 * the second row (the command, the schedule in words); `schedule` is a cron's expression, for its next run.
 */
export type RunningItem = { id: string; kind: string; label: string; since: number; canStop: boolean; detail?: string; schedule?: string }

export type WaitingOption = { key: string; label: string }

export type WaitingItem = { kind: 'question' | 'action'; text: string; options: WaitingOption[] }

export type Waiting = { items: WaitingItem[]; picks: string[]; draft: string }

/**
 * A running subagent as its card draws it. `steps` counts its model requests; `est` is the median step
 * count of past runs of the same type (0 when none finished yet); `tokens` is its last request's context.
 */
export type AgentCard = {
  id: string
  type: string
  title: string
  model: string
  effort: string
  steps: number
  est: number
  tokens: number
  since: number
  lastAt: number
}

/** A button's work: running, or how it ended, shown for a moment after. */
export type Busy = { phase: 'busy' | 'done' | 'fail'; text: string; at: number }

/**
 * The main conversation's prompt cache, estimated: warm for an hour after `lastAt`, the last request.
 * `heldUntil` is the end of a keep-warm window (0 when off).
 */
export type CacheState = { lastAt: number; tokens: number; window: number; model: string; heldUntil: number; lastPingAt: number; note: string }

/** The auto-model mod's state as it leaves it for this session: on or off, and its pick ("Sonnet·med"). */
export type AutoCell = {
  enabled: boolean
  label: string
  reason: string
  /** The models it may use, and whether that is this session's own choice; absent from an older auto-model. */
  models?: string[]
  own?: boolean
  /** The highest effort of each model, and each model's version; absent from an older auto-model. */
  efforts?: Record<string, string>
  list?: { line: string; version: string }[]
}

declare module 'claude-code' {
  interface PluginState {
    watch: {
      repo: RepoStatus | null
      running: RunningItem[]
      waiting: Waiting | null
      checkedAt: number
      /** Artifacts this session published, link to title, so a watch on one is named in Running. */
      artifacts: Record<string, string>
      /** Subagents running now, one card each. */
      agents: AgentCard[]
      /** Whether the Running section shows one line per agent instead of cards. */
      collapsed: boolean
      /** Buttons whose work is running or just ended, by key. */
      busy: Record<string, Busy>
      /** Animation frame: spinners, walking icons, sweeping bars. */
      frame: number
      cache: CacheState
      /** Null when the auto-model mod is not loaded in this session. */
      auto: AutoCell | null
    }
  }
}
