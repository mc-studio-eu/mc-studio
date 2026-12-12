import { portalDb } from './portal-db'
import { notificationEmailSubject, operationsEmailState, portalBaseUrl, sendPortalEmail } from './portal-notifications'

const sections = {
  roadmap: 'Roadmap', requests: 'Demandes', file: 'Fichiers', mockup: 'Maquettes',
  quote: 'Devis et factures', proposal: 'Proposition et annexes', assets: 'Assets',
  payment: 'Paiements', analytics: 'Analytics', satisfaction: 'Satisfaction',
  questionnaires: 'Questionnaires', link: 'Liens utiles', wiki: 'Wiki MC Studio',
  settings: 'Vue d’ensemble',
}

function emailError(statusCode: number, message: string) {
  return createError({ statusCode, data: { message } })
}

export async function previewProjectEmail(event: any, projectId: unknown, tab: unknown) {
  if (typeof projectId !== 'string' || !projectId || typeof tab !== 'string' || !Object.hasOwn(sections, tab)) {
    throw emailError(400, 'Choisissez un projet et une rubrique.')
  }
  const db = await portalDb()
  const project = await db.prepare('SELECT name FROM projects WHERE id=?').get(projectId)
  if (!project) throw emailError(404, 'Projet introuvable.')

  const recipients = await db.prepare(`
    SELECT u.id,u.name,u.email FROM users u
    JOIN projects project ON project.organization_id=u.organization_id
    LEFT JOIN portal_members m ON m.user_id=u.id
    LEFT JOIN portal_notification_preferences p ON p.user_id=u.id
    WHERE project.id=? AND u.role='client' AND COALESCE(m.suspended,0)=0 AND COALESCE(p.email,1)=1
    ORDER BY u.name,u.id
  `).all(projectId) as { id: string; name: string; email: string }[]

  const section = sections[tab as keyof typeof sections]
  const name = project.name.replace(/\s+/g, ' ').trim()
  const url = new URL('/portal', portalBaseUrl(event))
  url.searchParams.set('projectId', projectId)
  // Project settings are only accessible to administrators.
  url.searchParams.set('tab', tab === 'settings' ? 'home' : tab)
  return {
    recipients,
    subject: notificationEmailSubject(`${name} · ${section}`),
    message: `Bonjour,\n\nLa rubrique « ${section} » du projet « ${name} » a été mise à jour. Vous pouvez la consulter dans votre espace client en suivant ce lien.`,
    link: url.href,
    emailReady: operationsEmailState(event) === 'configured',
  }
}

export async function sendProjectEmail(event: any, body: Record<string, unknown>) {
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 2000 || typeof body.requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) {
    throw emailError(400, 'Vérifiez votre message et réessayez.')
  }

  // Recheck the selection at confirmation. Use only the server's address, subject and portal URL.
  const preview = await previewProjectEmail(event, body.projectId, body.tab)
  const recipient = preview.recipients.find(user => user.id === body.recipientId && user.email === body.email)
  if (!recipient || preview.subject !== body.subject || preview.link !== body.link) {
    throw emailError(409, 'Le projet ou le destinataire a changé. Fermez puis rouvrez l’aperçu avant de confirmer.')
  }
  if (!preview.emailReady) throw emailError(503, 'L’envoi d’e-mails est indisponible.')

  const status = await sendPortalEmail(event, recipient.email, preview.subject, `${message}\n\n${preview.link}`,
    `portal-project-${body.requestId}`)
  if (status === 'disabled') throw emailError(503, 'L’envoi d’e-mails est indisponible.')
  if (status === 'rejected') throw emailError(502, 'Le service de messagerie a refusé cet envoi.')
  if (status !== 'sent') throw emailError(502, 'Envoi non confirmé. Réessayez sans modifier le message ni le destinataire.')
  return { sent: true }
}
