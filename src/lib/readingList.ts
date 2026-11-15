import type { ApiListIssue, ApiListPhase, ListLength } from '../api'

/** A phase's issues in reading order, through its sections. */
export function phaseIssues(phase: ApiListPhase): ApiListIssue[] {
  return phase.sections.flatMap((s) => s.issues)
}

/** Whether an issue is read in this length - the server's inLength, on the page's side. */
export function inLength(issue: ApiListIssue, length: ListLength): boolean {
  return length === 'full' || !issue.extra
}

/** One stop along a run: a core issue, or the tie-ins between two of them, folded. */
export type RunPart =
  | { kind: 'issue'; issue: ApiListIssue }
  | { kind: 'fold'; key: number; issues: ApiListIssue[] }

/**
 * A run of issues as the page lays it out: every core issue on its own, and each stretch
 * of tie-ins between two of them - or before the first, or after the last - as one fold.
 * A fold is keyed by its first issue, which no other fold can share.
 */
export function runOf(issues: ApiListIssue[]): RunPart[] {
  const parts: RunPart[] = []
  for (const issue of issues) {
    const last = parts[parts.length - 1]
    if (!issue.extra) parts.push({ kind: 'issue', issue })
    else if (last?.kind === 'fold') last.issues.push(issue)
    else parts.push({ kind: 'fold', key: issue.id, issues: [issue] })
  }
  return parts
}

/**
 * A series' name as a list shows it. An event names its tie-ins after itself - "Queen in
 * Black: Thor" - and inside that event's list the prefix says nothing, so it goes.
 */
function shortName(name: string, listName: string): string {
  const prefix = `${listName.toLowerCase()}: `
  return name.toLowerCase().startsWith(prefix) ? name.slice(prefix.length) : name
}

/** The series a fold holds, once each, in the order they come: "Thor", not "Queen in Black: Thor". */
export function seriesIn(issues: ApiListIssue[], listName: string): string[] {
  return [...new Set(issues.map((i) => shortName(i.volumeName ?? '', listName)).filter(Boolean))]
}

/** One series run in a list, and how much of what the list holds of it you have read. */
export interface SeriesStatus {
  key: string
  name: string
  total: number
  read: number
}

/**
 * Every series run a list draws on, split into the story's - any run holding a core
 * issue - and the tie-ins', each in the order the runs first appear. A run is counted
 * whole, tie-ins and all, whatever length you follow in: the question is how much of
 * each series you have read, not how far along the story you are.
 *
 * A run is Comic Vine's volume, so two runs of one name stay two rows; those rows are told
 * apart by the year each starts in the list.
 */
export function seriesStatus(issues: ApiListIssue[], listName: string): { story: SeriesStatus[]; tieIns: SeriesStatus[] } {
  const runs = new Map<string, ApiListIssue[]>()
  for (const issue of issues) {
    const key = issue.volumeId != null ? `v${issue.volumeId}` : `n${issue.volumeName ?? ''}`
    const run = runs.get(key)
    if (run) run.push(issue)
    else runs.set(key, [issue])
  }

  const named = [...runs].map(([key, run]) => ({ key, run, name: shortName(run[0].volumeName ?? '', listName) }))
  const shared = (name: string) => named.filter((r) => r.name === name).length > 1
  const startYear = (run: ApiListIssue[]) =>
    run.map((i) => i.coverDate?.slice(0, 4)).filter(Boolean).sort()[0]

  const rows = named.map(({ key, run, name }) => {
    const year = shared(name) ? startYear(run) : undefined
    const { total, read } = tally(run)
    return { row: { key, name: year ? `${name} (${year})` : name, total, read }, story: run.some((i) => !i.extra) }
  })
  return {
    story: rows.filter((r) => r.story).map((r) => r.row),
    tieIns: rows.filter((r) => !r.story).map((r) => r.row),
  }
}

/** How a run of issues reads so far: what you hold of it, and what you have finished. */
export function tally(issues: ApiListIssue[]): { total: number; owned: number; read: number } {
  return {
    total: issues.length,
    owned: issues.filter((i) => i.owned).length,
    read: issues.filter((i) => i.readState === 'read').length,
  }
}
