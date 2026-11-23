import { test, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import EditionEditDialog from '../src/components/EditionEditDialog'

afterEach(() => { cleanup() })

function renderDialog(props: Partial<Parameters<typeof EditionEditDialog>[0]> = {}) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  render(
    <EditionEditDialog
      name="Batman Vol. 2 (New 52 TPB)"
      seriesName="Batman"
      onSave={onSave}
      onClose={onClose}
      {...props}
    />,
  )
  return { onSave, onClose }
}

test('shows both fields, labelled and prefilled', () => {
  renderDialog()
  expect(screen.getByRole('heading', { name: /edit edition/i })).toBeInTheDocument()
  expect(screen.getByLabelText(/edition name/i)).toHaveValue('Batman Vol. 2 (New 52 TPB)')
  expect(screen.getByLabelText(/^series$/i)).toHaveValue('Batman')
})

test('an empty series renders as an empty field, not the word null', () => {
  renderDialog({ seriesName: null })
  expect(screen.getByLabelText(/^series$/i)).toHaveValue('')
})

test('saving passes the edited values back, trimmed', () => {
  const { onSave } = renderDialog()
  fireEvent.change(screen.getByLabelText(/edition name/i), { target: { value: '  Batman Vol. 2  ' } })
  fireEvent.change(screen.getByLabelText(/^series$/i), { target: { value: '  Batman  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith({ name: 'Batman Vol. 2', seriesName: 'Batman', limited: false, universe: null })
})

test('pressing Enter in a field saves', () => {
  const { onSave } = renderDialog()
  fireEvent.keyDown(screen.getByLabelText(/edition name/i), { key: 'Enter' })
  expect(onSave).toHaveBeenCalled()
})

test('Cancel closes without saving', () => {
  const { onSave, onClose } = renderDialog()
  fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
  expect(onClose).toHaveBeenCalled()
  expect(onSave).not.toHaveBeenCalled()
})

test('Escape closes without saving', () => {
  const { onSave, onClose } = renderDialog()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).toHaveBeenCalled()
  expect(onSave).not.toHaveBeenCalled()
})

test('clicking the backdrop closes', () => {
  const { onClose } = renderDialog()
  fireEvent.click(screen.getByTestId('edition-edit-backdrop'))
  expect(onClose).toHaveBeenCalled()
})

test('clicking inside the panel does not close', () => {
  const { onClose } = renderDialog()
  fireEvent.click(screen.getByRole('heading', { name: /edit edition/i }))
  expect(onClose).not.toHaveBeenCalled()
})

test('a blank name cannot be saved', () => {
  const { onSave } = renderDialog()
  fireEvent.change(screen.getByLabelText(/edition name/i), { target: { value: '   ' } })
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).not.toHaveBeenCalled()
})

test('Save is disabled while a save is in flight', () => {
  renderDialog({ saving: true })
  expect(screen.getByRole('button', { name: /saving/i })).toBeDisabled()
})

test('an error is shown inside the dialog', () => {
  renderDialog({ error: 'Rename failed: folder exists' })
  expect(screen.getByText(/folder exists/)).toBeInTheDocument()
})

test('the limited box shows what the edition is, and saves a change to it', () => {
  const onSave = vi.fn()
  render(
    <EditionEditDialog
      name="Batman: Bad Seeds - Sunset (2026)"
      seriesName="Batman"
      limited
      onSave={onSave}
      onClose={vi.fn()}
    />,
  )
  const box = screen.getByRole('checkbox', { name: /limited series/i })
  expect(box).toBeChecked()

  fireEvent.click(box)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ limited: false }))
})

test('an edition nobody marked limited saves unchanged', () => {
  const onSave = vi.fn()
  render(<EditionEditDialog name="Batman (2025)" seriesName="Batman" onSave={onSave} onClose={vi.fn()} />)
  expect(screen.getByRole('checkbox', { name: /limited series/i })).not.toBeChecked()

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ limited: false }))
})

test('the universe offers Star Wars and marks the automatic one', () => {
  renderDialog({ universe: 'Marvel', universeAuto: 'Marvel', universes: ['DC Comics', 'Marvel'] })
  const select = screen.getByLabelText(/^universe$/i)
  expect(select).toHaveValue('Marvel')
  expect(screen.getAllByRole('option').map((o) => o.textContent))
    .toEqual(['DC Comics', 'Marvel (automatic)', 'Star Wars'])
})

test('picking a universe passes it back as the pick', () => {
  const { onSave } = renderDialog({ universe: 'Marvel', universeAuto: 'Marvel', universes: ['Marvel'] })
  fireEvent.change(screen.getByLabelText(/^universe$/i), { target: { value: 'Star Wars' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ universe: 'Star Wars' }))
})

// Back to the rule rather than pinned to Marvel, so a re-match can still move it.
test('choosing the automatic universe clears the pick', () => {
  const { onSave } = renderDialog({ universe: 'Star Wars', universeAuto: 'Marvel', universes: ['Marvel', 'Star Wars'] })
  fireEvent.change(screen.getByLabelText(/^universe$/i), { target: { value: 'Marvel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ universe: null }))
})
