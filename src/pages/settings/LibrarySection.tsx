import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api'
import type { ApiSettings } from '../../api'
import { useHomeUniverse } from '../../lib/useHomeUniverse'
import { useAppliedSettings } from './useAppliedSettings'

/** Every query that shows which universe a run is in: an edited list can move any of them. */
const SHELVED = ['universes', 'editions', 'edition', 'series', 'library-books', 'library-search']

export default function LibrarySection() {
  // The universe the library actually opens on, not only the stored choice: until one is
  // chosen that is the biggest, and the box should say so rather than show a blank.
  const { universe, universes, ready } = useHomeUniverse()
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings })
  const applied = useAppliedSettings()
  const qc = useQueryClient()

  const setDefault = useMutation({
    mutationFn: (defaultUniverse: string) => api.updateSettings({ defaultUniverse }),
    ...applied,
  })

  const setLayout = useMutation({
    mutationFn: (followingLayout: ApiSettings['followingLayout']) => api.updateSettings({ followingLayout }),
    ...applied,
  })

  // Null until typed in, so the box shows what is stored - and Save has nothing to do.
  const [draft, setDraft] = useState<string | null>(null)
  const titles = draft ?? settings?.starWarsTitles.join('\n') ?? ''
  const saveTitles = useMutation({
    mutationFn: (next: string[] | null) => api.updateSettings({ starWarsTitles: next }),
    onSuccess: (next: ApiSettings) => {
      applied.onSuccess(next)
      setDraft(null)
      for (const key of SHELVED) qc.invalidateQueries({ queryKey: [key] })
    },
  })

  return (
    <section>
      <h2 className="page-title">Library</h2>
      <label className="settings__choice">
        Default universe
        <select
          value={universe ?? ''}
          onChange={(e) => setDefault.mutate(e.target.value)}
          disabled={setDefault.isPending || !ready || universes.length === 0}
        >
          {universes.map((u) => <option key={u.name} value={u.name}>{u.name}</option>)}
        </select>
      </label>
      <p className="settings__hint">
        The library opens on this universe, and Reading lists on its tab. Another is one
        click away on the library rail.
      </p>

      <label className="settings__choice">
        Following layout
        <select
          // Covers until the settings answer, which is also what the page draws meanwhile.
          value={settings?.followingLayout ?? 'covers'}
          onChange={(e) => setLayout.mutate(e.target.value as ApiSettings['followingLayout'])}
          disabled={setLayout.isPending || settings === undefined}
        >
          <option value="covers">Covers</option>
          <option value="rows">Rows</option>
        </select>
      </label>
      <p className="settings__hint">
        Rows put each follow on a line of its own on the Available tab: the cover, and the
        story of that comic beside it. Coming soon stays a grid of covers.
      </p>

      <div className="settings__subsection">
        <form onSubmit={(e) => { e.preventDefault(); saveTitles.mutate(titles.split('\n')) }}>
          <label className="settings__field">
            Star Wars titles
            <textarea
              rows={10}
              value={titles}
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
              disabled={settings === undefined}
            />
          </label>
          {/* Comic Vine files Star Wars under Marvel, so the name is all there is to go on. */}
          <p className="settings__hint">
            One word or phrase per line. A run whose name has any of them as a whole word is
            shelved under Star Wars, whatever the case. One this misses can be moved from its
            Edit edition.
          </p>
          <div className="settings__row">
            <button className="btn" type="submit" disabled={draft === null || saveTitles.isPending}>
              {saveTitles.isPending ? 'Saving…' : 'Save'}
            </button>
            <button
              className="btn-ghost"
              type="button"
              onClick={() => saveTitles.mutate(null)}
              disabled={saveTitles.isPending || settings === undefined}
            >
              Restore the built-in list
            </button>
          </div>
          {saveTitles.isError && <p className="modal-error">Could not save: {saveTitles.error.message}</p>}
        </form>
      </div>
    </section>
  )
}
