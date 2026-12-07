import { assertSameOrigin, requirePortalUser } from '../../../utils/portal-auth'
import { accessibleProject } from '../../../utils/portal-resources'
import { createProposalLink } from '../../../utils/portal-proposal-links'
import { portalBaseUrl } from '../../../utils/portal-notifications'

export default defineEventHandler(async event => {
 assertSameOrigin(event)
 await requirePortalUser(event, 'admin')
 const body = await readBody(event)
 if (!body || typeof body.projectId !== 'string' || !body.projectId || typeof body.id !== 'string' || !body.id || body.id.length > 200) {
  throw createError({ statusCode: 400, statusMessage: 'Projet et document requis.' })
 }
 const { db, project } = await accessibleProject(event, body.projectId)
 const token = await createProposalLink(db, project.id, body.id)
 return { url: `${portalBaseUrl(event)}/portal/propal/${token}` }
})
