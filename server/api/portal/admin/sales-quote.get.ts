import { requirePortalUser } from '../../../utils/portal-auth'
import { portalDb } from '../../../utils/portal-db'

export default defineEventHandler(async event => {
  await requirePortalUser(event, 'admin')
  const { projectId, quoteId } = getQuery(event)
  if (typeof projectId !== 'string' || typeof quoteId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Projet et devis requis.' })
  }
  const db = await portalDb()
  const row = await db.prepare(`SELECT q.reference, q.snapshot, s.signed_at AS signedAt
    FROM portal_quotes q LEFT JOIN portal_quote_signatures s ON s.quote_id=q.id
    WHERE q.id=? AND q.project_id=?
      AND NOT EXISTS (SELECT 1 FROM portal_quote_deletions d WHERE d.quote_id=q.id)
      AND NOT EXISTS (SELECT 1 FROM portal_quote_withdrawals w WHERE w.quote_id=q.id)`).get(quoteId, projectId)
  const quote = row && JSON.parse(row.snapshot)
  if (!quote || quote.documentKind === 'invoice') {
    throw createError({ statusCode: 404, statusMessage: 'Devis introuvable.' })
  }
  return {
    reference: String(row.reference), title: String(quote.title), content: String(quote.content || ''),
    amountCents: Number(quote.amountCents), signedAt: row.signedAt as string | null, expiresAt: String(quote.expiresAt)
  }
})
