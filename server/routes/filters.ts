import type { FilterState } from '../models/progress.js'

export interface LibraryQuery {
  universe?: string
  readState?: string
}

const READ_STATES: FilterState[] = ['unread', 'read']

// An unrecognised value means "no read-state filter", matching how a junk universe
// simply matches nothing rather than failing the request.
export function readStateOf(value: string | undefined): FilterState | undefined {
  return READ_STATES.includes(value as FilterState) ? (value as FilterState) : undefined
}

export function editionFilterOf(query: LibraryQuery) {
  return { universe: query.universe || undefined, readState: readStateOf(query.readState) }
}
