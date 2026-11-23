import { Link } from 'react-router-dom'

interface FilterItem {
  key: string
  label: string
  /** Set to navigate instead of filtering in place. */
  href?: string
}

interface FilterSidebarProps {
  title: string
  items: FilterItem[]
  active: string | null
  onSelect?: (key: string | null) => void
  /** One entry is always chosen, so a click on it keeps it rather than clearing the filter. */
  required?: boolean
}

/**
 * A titled rail of choices. Universes and Status filter the grid in place; an entry given
 * an href navigates instead.
 *
 * There is no All row: nothing selected is already "all", so the selected row is the
 * switch back to it - a second click clears the filter. Unless the rail is `required`,
 * where there is no "all" to go back to.
 */
export default function FilterSidebar({ title, items, active, onSelect, required = false }: FilterSidebarProps) {
  const className = (key: string) =>
    `filter-sidebar__item${active === key ? ' filter-sidebar__item--active' : ''}`

  const body = (item: FilterItem) => <span className="filter-sidebar__label">{item.label}</span>

  return (
    <aside className="filter-sidebar" aria-label={title}>
      <div className="filter-sidebar__title">{title}</div>
      <ul className="filter-sidebar__list">
        {items.map((item) => (
          <li key={item.key}>
            {item.href ? (
              <Link to={item.href} className={className(item.key)}>{body(item)}</Link>
            ) : (
              <button
                className={className(item.key)}
                aria-pressed={active === item.key}
                onClick={() => onSelect?.(active === item.key && !required ? null : item.key)}
              >
                {body(item)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </aside>
  )
}
