const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0 })
export const salesMoney = (cents: number) => euros.format(cents / 100)
export const salesDate = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('fr-FR', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
})
export function salesMonth(month: string, format: 'short' | 'long' = 'long', year = true) {
  const label = new Date(month + '-01T00:00:00Z').toLocaleDateString('fr-FR', {
    month: format, year: year ? 'numeric' : undefined, timeZone: 'UTC'
  })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function exportSalesCsv(name: string, rows: string[][]) {
  function cell(text: string) {
    // Treat free-form CRM fields as text even when opened in a spreadsheet.
    const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const csv = rows.map(row => row.map(cell).join(';')).join('\r\n')
  const link = document.createElement('a')
  link.download = name + '.csv'
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
