import { accessibleProject } from '../../../utils/portal-resources'
import { readProjectProposals } from '../../../utils/portal-proposals'

export default defineEventHandler(async event => {
 const projectId = getQuery(event).projectId
 if (typeof projectId !== 'string' || !projectId) throw createError({ statusCode: 400, statusMessage: 'Projet requis.' })
 const { db, project, user } = await accessibleProject(event, projectId)
 const proposals = await readProjectProposals(db, project.id)
 // Keep the single-document response for clients opened before the upgrade.
 return { proposals, proposal: proposals[0] || null, canEdit: user.role === 'admin', project: { id: project.id, name: project.name } }
})
