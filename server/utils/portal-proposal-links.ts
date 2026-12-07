import { createError } from 'h3'
import { newToken } from './portal-auth'
import type { PortalDatabase } from './portal-db'
import { lockProject } from './portal-workflow'

const unavailable = () => createError({ statusCode: 404, statusMessage: 'Document introuvable.' })

/** A share grants access to one active document, without creating a portal identity. */
export async function createProposalLink(db: PortalDatabase, projectId: string, documentId: string) {
 return db.transaction(async tx => {
  await lockProject(tx, projectId)
  const document = await tx.prepare(`SELECT d.id FROM portal_proposal_documents d WHERE d.id=? AND d.project_id=?
   AND NOT EXISTS(SELECT 1 FROM portal_proposal_withdrawals w WHERE w.document_id=d.id)`).get(documentId, projectId)
  if (!document) throw unavailable()
  // Keep the random token so copying the link again returns the same URL.
  // The project lock serializes creation with document edits and withdrawals.
  await tx.prepare('INSERT INTO portal_proposal_links(document_id,token) VALUES(?,?) ON CONFLICT(document_id) DO NOTHING')
   .run(document.id, newToken())
  return (await tx.prepare('SELECT token FROM portal_proposal_links WHERE document_id=?').get(document.id)).token as string
 })
}

export async function accessProposalLink(db: PortalDatabase, token: unknown): Promise<{ title: string; url: string }> {
 if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw unavailable()
 const document = await db.prepare(`SELECT d.title,d.url FROM portal_proposal_links l
  JOIN portal_proposal_documents d ON d.id=l.document_id WHERE l.token=?
  AND NOT EXISTS(SELECT 1 FROM portal_proposal_withdrawals w WHERE w.document_id=d.id)`).get(token)
 if (!document) throw unavailable()
 return { title: document.title, url: document.url }
}
