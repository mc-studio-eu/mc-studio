import { assertSameOrigin, requirePortalUser } from '../../../utils/portal-auth'
import { sendProjectEmail } from '../../../utils/portal-project-email'

export default defineEventHandler(async event => {
  assertSameOrigin(event)
  await requirePortalUser(event, 'admin')
  return sendProjectEmail(event, await readBody(event))
})
