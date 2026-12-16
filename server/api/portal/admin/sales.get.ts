import type { SalesSnapshot } from '#shared/portal-sales'
import { requirePortalUser } from '../../../utils/portal-auth'
import { portalDb } from '../../../utils/portal-db'
import { salesSnapshot } from '../../../utils/portal-sales'

export default defineEventHandler(async (event): Promise<SalesSnapshot> => {
  await requirePortalUser(event, 'admin')
  return salesSnapshot(await portalDb())
})
