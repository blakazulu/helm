// Pure parts of the "Waiting on you" band: when to ask, what to ask, and reading the answer.
import type { WaitingItem } from '../types'
import { noDashes } from './state'

// Only ask the model when the end of the reply looks like it hands something to the person.
export const SIGNAL = /\?|\b(log ?in|sign in|press|click|restart|reload|reinstall|let me know|tell me|which|choose|pick|approve|confirm|do you want|should i|your call|test it)\b/i

export const SYSTEM = 'You read the end of an AI coding assistant reply and list what it is waiting on from the user. You answer with JSON only.'

const INSTRUCTIONS = `List only:
- questions the user must answer before the assistant can continue, and
- manual steps the user must perform themselves (log in somewhere, test on a device, restart an app, press a button).
Ignore requests to report back ("tell me when it is installed", "let me know how it goes", "say push when you are ready"): they are not questions, so never turn one into "Have you...?". A manual step they mention can still be listed as an action.
Ignore offers the user can simply ignore ("want me to also...?") unless the reply cannot continue without an answer.

Answer with exactly this JSON shape:
{"items":[{"kind":"question","text":"<the question, at most 60 characters>","options":[{"key":"a","label":"<what a stands for, at most 24 characters>"},{"key":"b","label":"<what b stands for>"}]},{"kind":"question","text":"<a yes or no question>","options":[{"key":"yes","label":""},{"key":"no","label":""}]},{"kind":"action","text":"<the step, at most 70 characters>"}]}

Rules: keep the option keys exactly as the reply labels them (a/b/c or 1/2/3). A letter or number key always needs a label that says what it stands for. A yes or no question gets exactly the keys "yes" and "no" with empty labels, never a and b. An open question gets "options":[]. At most 4 items. Never use em or en dashes. If nothing waits on the user, answer {"items":[]}.`

export const promptFor = (tail: string) => `${INSTRUCTIONS}\n\nThe reply:\n<<<\n${tail}\n>>>`

// A button that only says "a" or "2" tells nobody what it means. Helm checks the same (wkOpts in helm.html).
const BARE = /^\W*(?:[a-z]|\d+)\W*$/i
const clearOptions = (options: WaitingItem['options']) => (options.some(o => !o.label && BARE.test(o.key)) ? [] : options)

export function parseItems(text: string): WaitingItem[] {
  const s = text.indexOf('{')
  const t = text.lastIndexOf('}')
  if (s < 0 || t < s) return []
  try {
    const j = JSON.parse(text.slice(s, t + 1)) as { items?: Partial<WaitingItem>[] }
    return (j.items ?? [])
      .slice(0, 4)
      .map(it => ({
        kind: it.kind === 'action' ? ('action' as const) : ('question' as const),
        text: noDashes(String(it.text ?? '').trim()).slice(0, 90),
        options: clearOptions((Array.isArray(it.options) ? it.options : [])
          .slice(0, 5)
          .map(o => ({ key: noDashes(String(o?.key ?? '').trim()).slice(0, 8), label: noDashes(String(o?.label ?? '').trim()).slice(0, 30) }))
          .filter(o => o.key)),
      }))
      .filter(it => it.text)
  } catch {
    return []
  }
}

export function answerOf(item: WaitingItem, key: string): string {
  if (item.kind === 'action') return 'done'
  const opt = item.options.find(o => o.key === key)
  return opt?.label ? `${key} (${opt.label})` : key
}

export function draftOf(items: WaitingItem[], picks: string[]): string {
  return items
    .map((it, i) => (picks[i] ? `${i + 1}: ${answerOf(it, picks[i])}` : ''))
    .filter(Boolean)
    .join(', ')
}
