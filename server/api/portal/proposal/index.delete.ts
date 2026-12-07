import { assertSameOrigin, requirePortalUser } from '../../../utils/portal-auth'
import { accessibleProject, recordActivity } from '../../../utils/portal-resources'
import { lockProject } from '../../../utils/portal-workflow'

export default defineEventHandler(async event => {
 assertSameOrigin(event)
 await requirePortalUser(event, 'admin')
 const body = await readBody(event)
 if (!body || typeof body.projectId !== 'string' || !body.projectId || typeof body.id !== 'string' || !body.id || body.id.length > 200 || !Number.isSafeInteger(body.revision) || body.revision < 1) throw createError({ statusCode: 400, statusMessage: 'Document et version requis.' })
 const { db, project } = await accessibleProject(event, body.projectId)
 return db.transaction(async () => {
  await lockProject(db, project.id)
  const user = await requirePortalUser(event, 'admin')
  const document = await db.prepare('SELECT id,title,revision FROM portal_proposal_documents WHERE id=? AND project_id=?').get(body.id, project.id)
  if (!document) throw createError({ statusCode: 404, statusMessage: 'Document introuvable.' })
  if (document.revision !== body.revision) throw createError({ statusCode: 409, statusMessage: 'Le document a changé. Actualisez avant de le retirer.' })
  const result = await db.prepare('INSERT INTO portal_proposal_withdrawals(document_id,project_id,removed_by,removed_at) VALUES(?,?,?,?) ON CONFLICT(document_id) DO NOTHING').run(document.id, project.id, user.id, new Date().toISOString())
  if (result.changes) await recordActivity(project.id, `MC Studio a retiré du portail : ${document.title}`)
  return { id: document.id, removed: true }
 })
})
