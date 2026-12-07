import { proposalFigmaUrls } from '../../../../shared/portal-proposal'
import { assertSameOrigin, requirePortalUser } from '../../../utils/portal-auth'
import { accessibleProject, recordActivity } from '../../../utils/portal-resources'
import { lockProject } from '../../../utils/portal-workflow'

export default defineEventHandler(async event => {
 assertSameOrigin(event)
 await requirePortalUser(event, 'admin')
 const body = await readBody(event)
 if (!body || typeof body.projectId !== 'string' || !body.projectId) throw createError({ statusCode: 400, statusMessage: 'Projet requis.' })
 const urls = proposalFigmaUrls(body.url)
 if (!urls) throw createError({ statusCode: 400, statusMessage: 'Ajoutez un lien HTTPS de fichier Figma valide.' })
 if (!Number.isSafeInteger(body.revision) || body.revision < 0) throw createError({ statusCode: 400, statusMessage: 'Version invalide. Rechargez la Propal / Annexe.' })
 const legacy = body.id === undefined
 if (!legacy && (typeof body.id !== 'string' || !body.id || body.id.length > 200)) throw createError({ statusCode: 400, statusMessage: 'Identifiant de document invalide.' })
 const title = typeof body.title === 'string' ? body.title.trim() : ''
 if ((!legacy && !title) || title.length > 160 || /[\u0000-\u001f\u007f]/.test(title)) throw createError({ statusCode: 400, statusMessage: 'Ajoutez un titre de document de 1 à 160 caractères.' })
 const { db, project } = await accessibleProject(event, body.projectId)
 return db.transaction(async () => {
  await lockProject(db, project.id)
  const user = await requirePortalUser(event, 'admin')
  if (!legacy && await db.prepare('SELECT document_id FROM portal_proposal_withdrawals WHERE document_id=?').get(body.id)) throw createError({ statusCode: 409, statusMessage: 'Ce document a été retiré du portail. Actualisez la liste.' })
  const current = legacy
   ? await db.prepare('SELECT id,title,revision FROM portal_proposal_documents d WHERE project_id=? AND NOT EXISTS(SELECT 1 FROM portal_proposal_withdrawals w WHERE w.document_id=d.id) ORDER BY created_at,id LIMIT 1').get(project.id)
   : await db.prepare('SELECT id,title,revision FROM portal_proposal_documents WHERE id=? AND project_id=?').get(body.id, project.id)
  if (!legacy && !current && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id)) throw createError({ statusCode: 400, statusMessage: 'Le nouveau document doit avoir un identifiant UUID valide.' })
  if (Number(current?.revision || 0) !== body.revision) throw createError({ statusCode: 409, statusMessage: 'La Propal / Annexe a changé. Actualisez avant de la modifier.' })
  const proposal = { id: current?.id || (legacy ? `legacy:${project.id}` : body.id), title: title || current?.title || 'Propal / Annexe', url: urls.url, revision: body.revision + 1, updatedAt: new Date().toISOString() }
  if (current) {
   await db.prepare('UPDATE portal_proposal_documents SET title=?,url=?,revision=?,updated_by=?,updated_at=? WHERE id=? AND project_id=?')
    .run(proposal.title, proposal.url, proposal.revision, user.id, proposal.updatedAt, proposal.id, project.id)
  } else {
   const result = await db.prepare('INSERT INTO portal_proposal_documents(id,project_id,title,url,revision,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
    .run(proposal.id, project.id, proposal.title, proposal.url, proposal.revision, user.id, proposal.updatedAt, proposal.updatedAt)
   if (!result.changes) throw createError({ statusCode: 409, statusMessage: 'Cet identifiant de document est déjà utilisé. Rechargez avant de réessayer.' })
  }
  await recordActivity(project.id, `MC Studio a partagé la Propal / Annexe : ${proposal.title}`)
  return { proposal: { ...proposal, createdAt: (await db.prepare('SELECT created_at AS createdAt FROM portal_proposal_documents WHERE id=?').get(proposal.id)).createdAt }, canEdit: true }
 })
})
