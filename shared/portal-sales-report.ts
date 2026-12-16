import type { SalesSnapshot } from './portal-sales.ts'

export function shiftMonth(month: string, delta: number) {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + delta)
  return date.toISOString().slice(0, 7)
}

// Group quotes by issue date so that signing moves a quote between segments
// without counting it a second time in a later month.
export function salesReport(data: SalesSnapshot, endMonth: string, count: number) {
  const months = Array.from({ length: count }, (_, index) => ({
    month: shiftMonth(endMonth, index + 1 - count), signedCents: 0, openCents: 0
  }))
  const buckets = new Map(months.map(month => [month.month, month]))
  const inPeriod = (day: string) => buckets.has(day.slice(0, 7))
  const quotes = data.quotes.filter(quote => inPeriod(quote.issuedOn))
  const submissions = data.contacts.filter(contact => inPeriod(contact.createdOn))
  let signedCount = 0
  for (const quote of quotes) {
    const bucket = buckets.get(quote.issuedOn.slice(0, 7))!
    if (quote.signedOn) {
      bucket.signedCents += quote.amountCents
      signedCount++
    } else bucket.openCents += quote.amountCents
  }
  return {
    months, quotes, signedCount, openCount: quotes.length - signedCount,
    signedCents: months.reduce((sum, month) => sum + month.signedCents, 0),
    openCents: months.reduce((sum, month) => sum + month.openCents, 0),
    contacts: new Set(submissions.map(entry => entry.id)).size,
    submissions: submissions.length,
    opportunities: data.opportunities.filter(item => inPeriod(item.createdOn)),
    rate: quotes.length ? Math.round(100 * signedCount / quotes.length) : null
  }
}

export type SalesReport = ReturnType<typeof salesReport>
