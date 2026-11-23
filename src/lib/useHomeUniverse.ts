import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import type { UniverseFacet } from '../api'

/**
 * The universe the library opens on: the one chosen in Settings → Home, or, until one is
 * chosen - or when the one chosen has no runs left - the universe with the most runs.
 *
 * Never null while the library holds anything: the shelf always shows one universe, never
 * all of them at once. `ready` is false until both answers are in, so the library does not
 * draw every comic for a moment before narrowing.
 */
export function useHomeUniverse(): { universe: string | null; universes: UniverseFacet[]; ready: boolean } {
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.getSettings })
  const facets = useQuery({ queryKey: ['universes'], queryFn: api.getUniverses })
  const universes = facets.data?.universes ?? []

  const chosen = settings.data?.defaultUniverse
  const biggest = universes.reduce<UniverseFacet | null>((top, u) => (!top || u.count > top.count ? u : top), null)
  const universe = universes.some((u) => u.name === chosen) ? chosen! : biggest?.name ?? null

  // A settings call that failed still leaves the biggest universe to open on.
  const ready = facets.isFetched && (settings.isFetched || settings.isError)
  return { universe, universes, ready }
}
