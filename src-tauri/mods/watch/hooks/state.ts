// Small pure helpers shared by the watch mod's files.
export const PANE = 'watch'

export const MIN = 60_000

export const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** "now", "45s", "4m", "3h", "2d" */
export function ago(at: number, now: number): string {
  if (!at) return ''
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 10) return 'now'
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)}d`
}

/** Elapsed time for running work: "0:42", "12:05", "3h 10m" */
export function elapsed(since: number, now: number): string {
  const s = Math.max(0, Math.round((now - since) / 1000))
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function clock(at: number): string {
  if (!at) return '-'
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const noDashes = (s: string) => s.replace(/[–—]/g, '-')
