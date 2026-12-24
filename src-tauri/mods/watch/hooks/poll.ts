// Pure parsing for the watch mod: what git and the model print, and the names the Running list shows.
// CI, Netlify, PRs and the changelog moved to Helm (src-tauri/src/remote.rs), with these rules ported there.
import type { RepoStatus } from '../types'

/** JSON from a CLI's stdout, skipping any notice printed before it. */
export function json<T>(text: string): T | null {
  const i = text.search(/[[{]/)
  if (i < 0) return null
  try {
    return JSON.parse(text.slice(i)) as T
  } catch {
    return null
  }
}

export function emptyRepo(path: string): RepoStatus {
  return {
    path,
    name: path.split('/').pop() ?? path,
    branch: '',
    hasUpstream: false,
    ahead: 0,
    behind: 0,
    dirty: 0,
    files: [],
    error: '',
    checkedAt: 0,
  }
}

/**
 * `git status --porcelain=v1 -b -z`: "## main...origin/main [ahead 1, behind 2]", then "XY path" per changed file,
 * each ended by NUL. A rename or copy is followed by its old path as one more field.
 */
export function parseStatus(stdout: string) {
  const fields = stdout.split('\0')
  const m = (fields[0] ?? '').match(/^## (.+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/)
  const info = m?.[3] ?? ''
  const upstream = m?.[2] ?? ''
  const files: string[] = []
  for (let i = 1; i < fields.length; i++) {
    const f = fields[i] ?? ''
    if (f.length < 4) continue
    files.push(f.slice(3))
    if (/[RC]/.test(f.slice(0, 2))) i++
  }
  return {
    branch: (m?.[1] ?? '?').replace(/^No commits yet on /, ''),
    upstream,
    hasUpstream: upstream !== '' && !info.includes('gone'),
    ahead: Number(info.match(/ahead (\d+)/)?.[1] ?? 0),
    behind: Number(info.match(/behind (\d+)/)?.[1] ?? 0),
    dirty: files.length,
    files,
  }
}

export const GIT_CHANGE = /\bgit\b[^|;&]*\b(push|commit|pull|merge|rebase|reset|checkout|switch|tag|fetch|am|revert|cherry-pick)\b|npm run release|bump-version/

export const label = (s: string, max = 40) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 3)}...` : one
}

/** The artifact a watch task is for: Claude Code names it "live updates for artifact <url> (...)". */
export const watchedUrl = (description: string) => /^live updates for artifact (\S+)/.exec(description)?.[1] ?? ''

/** What the pane calls an artifact: the title it was published under, else the last part of its link. */
export const artifactName = (url: string, titles: Readonly<Record<string, string>>) =>
  titles[url] || url.split('/').filter(Boolean).pop() || url
