/** A model line as Anthropic names it: haiku, sonnet, opus, fable, or one that came later. */
export type Tier = string

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** The newest model of a line: the id requests name, its context size, and the effort levels it takes (none: it has no effort). */
export type Model = { line: Tier; id: string; version: string; window: number; efforts: Effort[] }

/** The current models, weakest first, and when they were asked for (0: never, Claude Code's own names). */
export type ModelList = { at: number; models: Model[] }

/** The highest effort of a model; one that is missing is `high`. */
export type Efforts = Partial<Record<Tier, Effort>>

/** What the main loop runs on now, and why: `by` is the picker, a `!model` prefix, or the guard for long conversations. No effort: the model takes none. */
export type Pick = { model: Tier; effort?: Effort; reason: string; by: 'auto' | 'override' | 'guard'; at: number }

/** Models the picker may use and the highest effort of each, and when that was chosen (the newer of two choices counts). */
export type Choice = { models: Tier[]; efforts: Efforts; at: number }

/**
 * Whether auto is on, the current pick (null until the first task), and the prompt that started the task.
 * `own` is this session's own choice of models; without one, or once the saved choice is newer, that one counts.
 */
export type AutoState = { enabled: boolean; pick: Pick | null; task: string; own?: Choice | null }

declare module 'claude-code' {
  interface PluginState {
    'auto-model': {
      auto: AutoState
    }
  }
}
