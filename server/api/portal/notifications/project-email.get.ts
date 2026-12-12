import { requirePortalUser } from '../../../utils/portal-auth'
import { previewProjectEmail } from '../../../utils/portal-project-email'

export default defineEventHandler(async event => {
  await requirePortalUser(event, 'admin')
  const { projectId, tab } = getQuery(event)
  return previewProjectEmail(event, projectId, tab)
})
