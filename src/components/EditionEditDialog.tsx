import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

/** Offered before it holds anything: the first Star Wars run is the one that needs moving. */
const STAR_WARS = 'Star Wars'

interface EditionEditDialogProps {
  name: string
  seriesName: string | null
  /**
   * A limited series rather than a run of its series. Arrives already decided - an
   * edition that had to lose a subtitle to find its franchise is one - and this is
   * where that guess gets overruled.
   */
  limited?: boolean
  /**
   * The universe the run is shelved in, and the one its name and publisher give it. They
   * differ only when it was picked by hand - Darth Vader (2015), which the rule reads as
   * Marvel.
   */
  universe?: string | null
  universeAuto?: string | null
  /** The universes to offer: the library's own, and Star Wars even before it holds a run. */
  universes?: string[]
  saving?: boolean
  error?: string | null
  /** `universe` is the hand pick: null when the automatic one was chosen. */
  onSave: (next: { name: string; seriesName: string; limited: boolean; universe: string | null }) => void
  onClose: () => void
  /** Anything else about the edition that is set here, below the fields Save covers. */
  children?: ReactNode
}

export default function EditionEditDialog({
  name, seriesName, limited = false, universe = null, universeAuto = null, universes = [],
  saving = false, error = null, onSave, onClose, children,
}: EditionEditDialogProps) {
  const [nameInput, setNameInput] = useState(name)
  const [seriesInput, setSeriesInput] = useState(seriesName ?? '')
  const [limitedInput, setLimitedInput] = useState(limited)
  // '' is "none", which only the automatic answer can be: there is no picking no universe.
  const [universeInput, setUniverseInput] = useState(universe ?? '')
  const universeOptions = [...new Set([...universes, STAR_WARS, universe, universeAuto])]
    .filter((u): u is string => !!u)
    .sort((a, b) => a.localeCompare(b))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const trimmedName = nameInput.trim()
  const canSave = trimmedName.length > 0 && !saving

  const save = () => {
    if (!canSave) return
    // Choosing the automatic universe hands the run back to the rule rather than pinning
    // it there, so a later re-match can still move it.
    const pick = universeInput === (universeAuto ?? '') ? null : universeInput || null
    onSave({ name: trimmedName, seriesName: seriesInput.trim(), limited: limitedInput, universe: pick })
  }

  const onFieldKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'Enter') save() }

  return (
    <div
      className="modal-backdrop"
      data-testid="edition-edit-backdrop"
      onClick={onClose}
    >
      {/* Clicks inside the panel must not reach the backdrop's close handler. */}
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <h3>Edit edition</h3>

        <div className="modal-field">
          <label htmlFor="edition-name">Edition name</label>
          <input
            id="edition-name"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={onFieldKeyDown}
            autoFocus
          />
        </div>

        <div className="modal-field">
          <label htmlFor="edition-series">Series</label>
          <input
            id="edition-series"
            value={seriesInput}
            placeholder="No series"
            onChange={(e) => setSeriesInput(e.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </div>

        {/* Under Series because that is what it qualifies: which shelf of the series
            this volume belongs on, the runs or the rest. */}
        <div className="modal-field modal-field--check">
          <label htmlFor="edition-limited">
            <input
              id="edition-limited"
              type="checkbox"
              checked={limitedInput}
              onChange={(e) => setLimitedInput(e.target.checked)}
            />
            Limited series
          </label>
        </div>

        {/* Which shelf of the library rail it sits on. Comic Vine's publisher is left as
            it is: Star Wars is still Marvel on the issue page. */}
        <div className="modal-field">
          <label htmlFor="edition-universe">Universe</label>
          <select
            id="edition-universe"
            value={universeInput}
            onChange={(e) => setUniverseInput(e.target.value)}
          >
            {universeAuto === null && <option value="">None (automatic)</option>}
            {universeOptions.map((u) => (
              <option key={u} value={u}>{u === universeAuto ? `${u} (automatic)` : u}</option>
            ))}
          </select>
        </div>

        {children}

        {error && <p className="modal-error">{error}</p>}

        <div className="modal-actions">
          <button className="btn" onClick={save} disabled={!canSave}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
