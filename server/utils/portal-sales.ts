import type { SalesOpportunity, SalesQuote, SalesSnapshot } from '../../shared/portal-sales.ts'
import type { PortalDatabase } from './portal-db.ts'

const parisDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
})

function calendarDay(value: string): string {
  // CRM signatures and next actions are already calendar dates, without a timezone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  // SQLite CURRENT_TIMESTAMP values are UTC even when they omit the suffix.
  const timestamp = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
    ? `${value.replace(' ', 'T')}Z` : value
  return parisDate.format(new Date(timestamp))
}

/** A small, read-only snapshot: no document bodies, contact details or CRM history. */
export async function salesSnapshot(db: PortalDatabase, now = new Date()): Promise<SalesSnapshot> {
  const today = parisDate.format(now)
  // Match readQuotes' validity boundary; displayed issue/signature days use Paris.
  const quoteValidityDay = now.toISOString().slice(0, 10)
  return db.transaction(async tx => {
    if (tx.dialect === 'postgres') await tx.prepare('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY').run()
    // Both stores retain the immutable quote snapshot as text. Extract only the
    // dashboard fields in SQL instead of transferring full document bodies.
    const snapshotField = (field: string) => tx.dialect === 'postgres'
      ? `(CAST(q.snapshot AS JSONB)->>'${field}')`
      : `json_extract(q.snapshot,'$.${field}')`
    const portalRows = await tx.prepare(`SELECT q.id,q.reference,q.project_id AS projectId,q.created_at AS createdAt,
      ${snapshotField('documentKind')} AS documentKind,${snapshotField('title')} AS title,
      ${snapshotField('clientName')} AS clientName,${snapshotField('amountCents')} AS amountCents,
      ${snapshotField('expiresAt')} AS expiresAt,o.name AS organizationName,s.signed_at AS signedAt
      FROM portal_quotes q JOIN projects p ON p.id=q.project_id JOIN organizations o ON o.id=p.organization_id
      LEFT JOIN portal_quote_signatures s ON s.quote_id=q.id
      WHERE NOT EXISTS (SELECT 1 FROM portal_quote_deletions d WHERE d.quote_id=q.id)
        AND NOT EXISTS (SELECT 1 FROM portal_quote_withdrawals w WHERE w.quote_id=q.id)
      ORDER BY q.created_at DESC,q.id`).all()
    const quotes: SalesQuote[] = portalRows
      .filter(row => row.documentKind !== 'invoice' && (row.signedAt || !(row.expiresAt < quoteValidityDay)))
      .map(row => ({
        id: row.id, source: 'portal', reference: row.reference, title: row.title,
        company: row.clientName || row.organizationName, amountCents: Number(row.amountCents),
        issuedOn: calendarDay(row.createdAt), signedOn: row.signedAt ? calendarDay(row.signedAt) : null,
        projectId: row.projectId, opportunityId: null
      }))

    // A logical CRM quote contributes once. Retain the newest signed version
    // even if an unsigned revision was drafted afterwards; otherwise use the
    // latest revision and omit unsigned documents on lost opportunities.
    const crmRows = await tx.prepare(`SELECT * FROM (
      SELECT d.id,d.opportunity_id AS opportunityId,v.id AS versionId,v.version,v.title,v.amount_cents AS amountCents,
        v.created_at AS createdAt,s.signed_on AS signedOn,op.stage,op.project_id AS projectId,
        COALESCE(NULLIF(c.company,''),org.name,contact_org.name,'') AS company,
        ROW_NUMBER() OVER (PARTITION BY d.id ORDER BY CASE WHEN s.version_id IS NOT NULL THEN 0 ELSE 1 END,
          v.version DESC,v.id DESC) AS position
      FROM portal_crm_documents d JOIN portal_crm_document_versions v ON v.document_id=d.id
      JOIN portal_crm_opportunities op ON op.id=d.opportunity_id
      LEFT JOIN portal_crm_signatures s ON s.version_id=v.id
      LEFT JOIN portal_crm_contacts c ON c.id=op.contact_id
      LEFT JOIN organizations org ON org.id=op.organization_id
      LEFT JOIN organizations contact_org ON contact_org.id=c.organization_id
      WHERE d.kind='quote'
    ) ranked WHERE position=1 AND ("signedOn" IS NOT NULL OR stage<>'lost')
      ORDER BY "createdAt" DESC,id`).all()
    quotes.push(...crmRows.map((row): SalesQuote => ({
      id: row.id, source: 'crm', versionId: row.versionId, reference: `CRM · v${row.version}`,
      title: row.title, company: row.company, amountCents: Number(row.amountCents),
      issuedOn: calendarDay(row.createdAt), signedOn: row.signedOn ? calendarDay(row.signedOn) : null,
      projectId: row.projectId, opportunityId: row.opportunityId
    })))
    quotes.sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || a.source.localeCompare(b.source) || a.id.localeCompare(b.id))

    const contactRows = await tx.prepare(`SELECT contact_id AS id,created_at AS createdAt FROM portal_contact_submissions
      WHERE contact_id IS NOT NULL ORDER BY created_at DESC,contact_id`).all()
    const opportunityRows = await tx.prepare(`SELECT op.id,op.title,op.source,op.stage,op.amount_cents AS amountCents,
      op.next_action AS nextAction,op.next_action_date AS nextActionDate,op.created_at AS createdAt,
      COALESCE(c.name,'') AS contact,COALESCE(NULLIF(c.company,''),org.name,contact_org.name,'') AS company
      FROM portal_crm_opportunities op LEFT JOIN portal_crm_contacts c ON c.id=op.contact_id
      LEFT JOIN organizations org ON org.id=op.organization_id
      LEFT JOIN organizations contact_org ON contact_org.id=c.organization_id
      ORDER BY op.created_at DESC,op.id`).all()
    const opportunities: SalesOpportunity[] = opportunityRows.map(row => ({
      id: row.id, title: row.title, company: row.company, contact: row.contact, source: row.source, stage: row.stage,
      amountCents: Number(row.amountCents), nextAction: row.nextAction,
      nextActionDate: row.nextActionDate ? calendarDay(row.nextActionDate) : '', createdOn: calendarDay(row.createdAt)
    }))
    return {
      today, quotes, contacts: contactRows.map(row => ({ id: row.id, createdOn: calendarDay(row.createdAt) })), opportunities
    }
  }, { readOnly: true })
}
