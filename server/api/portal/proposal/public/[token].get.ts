import { portalDb } from '../../../../utils/portal-db'
import { accessProposalLink } from '../../../../utils/portal-proposal-links'

export default defineEventHandler(async event => {
 return accessProposalLink(await portalDb(), getRouterParam(event, 'token'))
})
