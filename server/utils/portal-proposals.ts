import type { PortalDatabase } from './portal-db'
import type { PortalProposal } from '../../shared/portal-proposal'

export async function readProjectProposals(db: PortalDatabase, projectId: string): Promise<PortalProposal[]> {
 return db.prepare(`SELECT d.id,d.title,d.url,d.revision,d.created_at AS createdAt,d.updated_at AS updatedAt
  FROM portal_proposal_documents d WHERE d.project_id=?
  AND NOT EXISTS(SELECT 1 FROM portal_proposal_withdrawals w WHERE w.document_id=d.id)
  ORDER BY d.created_at,d.id`).all(projectId)
}
