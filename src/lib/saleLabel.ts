const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Mar 2026" for a book that is out, "Out Feb 2027" for one still to come. */
export function saleLabel(onSale: string, today = new Date().toISOString().slice(0, 10)): string {
  const [year, month] = onSale.split('-')
  const when = `${MONTHS[Number(month) - 1] ?? ''} ${year}`.trim()
  return onSale > today ? `Out ${when}` : when
}
