// Run with: node --import tsx scripts/test-portal-project-email.mjs
// Direct utility tests use an isolated SQLite DB and a mocked Resend transport.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'mc-project-email-'))
const dbPath = join(work, 'portal.sqlite')
process.env.DATABASE_URL = ''
process.env.NUXT_DATABASE_URL = ''
process.env.NUXT_PORTAL_DB_PATH = dbPath
process.env.NODE_ENV = 'development'
process.env.PORTAL_EMAIL_DISABLED = ''
const runtime = { resendApiKey: 'test-resend-key', contactFrom: 'MC Studio <test@example.test>', public: { siteUrl: 'https://portal.example.test' } }
globalThis.useRuntimeConfig = () => runtime
globalThis.createError = ({ statusCode = 500, statusMessage = 'Erreur' } = {}) => Object.assign(new Error(statusMessage), { statusCode, statusMessage })
const providerCalls = []
let providerError = null
globalThis.$fetch = async (url, options) => {
  providerCalls.push({ url, ...options })
  if (providerError) throw providerError
  return { id: 'mock-resend-id' }
}

const { portalDb } = await import('../server/utils/portal-db.ts')
const db = await portalDb()
const prefix = `project-email-${randomUUID()}`
const ids = Object.fromEntries(['org', 'otherOrg', 'project', 'otherProject', 'admin', 'client', 'client2', 'suspended', 'outsider'].map(key => [key, `${prefix}-${key}`]))
let sqlite
try {
  const { DatabaseSync } = await import('node:sqlite')
  sqlite = new DatabaseSync(dbPath)
  sqlite.exec('PRAGMA foreign_keys=ON')
  sqlite.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').run(ids.org, 'Client Email')
  sqlite.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').run(ids.otherOrg, 'Autre Client')
  for (const [key, role, org, email] of [
    ['admin', 'admin', null, 'admin@example.test'],
    ['client', 'client', ids.org, 'client@example.test'],
    ['client2', 'client', ids.org, 'client2@example.test'],
    ['suspended', 'client', ids.org, 'suspended@example.test'],
    ['outsider', 'client', ids.otherOrg, 'outsider@example.test']
  ]) {
    sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,organization_id) VALUES(?,?,?,?,?,?)').run(ids[key], email, key, 'unused', role, org)
  }
  for (const key of ['client', 'client2', 'suspended', 'outsider']) sqlite.prepare('INSERT INTO portal_members(user_id,member_role,suspended) VALUES(?,?,?)').run(ids[key], 'contributor', key === 'suspended' ? 1 : 0)
  sqlite.prepare('INSERT INTO projects(id,organization_id,name,created_at,updated_at) VALUES(?,?,?,?,?)').run(ids.project, ids.org, 'Projet maquette', '2026-01-01', '2026-01-01')
  sqlite.prepare('INSERT INTO projects(id,organization_id,name) VALUES(?,?,?)').run(ids.otherProject, ids.otherOrg, 'Autre projet')

  const { notifyProject, flushNotificationEmails, deliverOperationNotifications } = await import('../server/utils/portal-notifications.ts')
  const { previewProjectEmail, sendProjectEmail } = await import('../server/utils/portal-project-email.ts')

  // Routine project mutations create visible client notifications only. Email preferences do not queue client mail.
  sqlite.prepare('INSERT INTO portal_notification_preferences(user_id,in_app,email) VALUES(?,?,?)').run(ids.client, 1, 1)
  sqlite.prepare('INSERT INTO portal_notification_preferences(user_id,in_app,email) VALUES(?,?,?)').run(ids.client2, 1, 1)
  sqlite.prepare('INSERT INTO portal_notification_preferences(user_id,in_app,email) VALUES(?,?,?)').run(ids.suspended, 1, 1)
  sqlite.prepare('INSERT INTO portal_notification_preferences(user_id,in_app,email) VALUES(?,?,?)').run(ids.outsider, 1, 1)
  // Reproduce two publications from the Maquettes tab with a local Figma fixture.
  const { hashToken } = await import('../server/utils/portal-auth.ts')
  const session = randomUUID()
  sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hashToken(session), ids.admin, '2099-01-01')
  globalThis.defineEventHandler = handler => handler
  globalThis.getRequestHeader = () => undefined
  globalThis.getCookie = () => session
  globalThis.readBody = event => event.body
  process.env.FIGMA_ACCESS_TOKEN = 'fixture'
  globalThis.fetch = async url => {
    const { pathname } = new URL(url)
    if (pathname === '/v1/files/fixture') {
      const frame = { type: 'FRAME', id: '1:2', name: 'Accueil', absoluteBoundingBox: { width: 1, height: 1 } }
      return Response.json({ name: 'Application Onboarding', document: { children: [{ children: [frame] }] } })
    }
    if (pathname === '/v1/images/fixture') return Response.json({ images: { '1:2': 'https://test.figma.com/frame.png' } })
    assert.equal(pathname, '/frame.png')
    return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXwAAAABJRU5ErkJggg==', 'base64'))
  }
  const { default: publish } = await import('../server/api/portal/mockups/publish.post.ts')
  const body = { projectId: ids.project, url: 'https://www.figma.com/design/fixture', sourceVersion: '1', nodeIds: ['1:2'] }
  const { resourceId } = await publish({ method: 'POST', body })
  await publish({ method: 'POST', body: { ...body, resourceId, sourceVersion: '2' } })
  const routineRows = sqlite.prepare("SELECT user_id,visible,email_status FROM portal_notifications WHERE project_id=? AND kind='mockup'").all(ids.project)
  assert.deepEqual(routineRows.map(row => row.user_id).sort(), [ids.client, ids.client2, ids.client, ids.client2].sort())
  assert.ok(routineRows.every(row => row.visible === 1 && row.email_status === 'disabled'), 'client events stay in-app and never enter the email queue')
  assert.equal(providerCalls.length, 0)

  // Legacy client pending/failed rows are not swept up by routine email flushes.
  const insertQueue = sqlite.prepare('INSERT INTO portal_notifications(id,user_id,project_id,kind,title,body,created_at,visible,email_status) VALUES(?,?,?,?,?,?,?,?,?)')
  for (const [key, status, kind] of [['client', 'pending', 'mockup'], ['client2', 'failed:1000000000000', 'request_reply']]) insertQueue.run(`${prefix}-${key}-${status}`, ids[key], ids.project, kind, 'Ancien email client', 'Ne pas envoyer', new Date().toISOString(), 1, status)
  insertQueue.run(`${prefix}-admin-pending`, ids.admin, ids.project, 'mockup', 'Admin notification', 'Préserver les mails admin', new Date().toISOString(), 1, 'pending')
  assert.deepEqual(await flushNotificationEmails({}), { processed: 1, sent: 1 })
  assert.equal(providerCalls.length, 1, 'the routine dispatcher keeps admin notification delivery')
  assert.match(providerCalls[0].body.text, /portal\.example\.test\/portal/)
  assert.equal(sqlite.prepare('SELECT email_status FROM portal_notifications WHERE id=?').get(`${prefix}-client-pending`).email_status, 'pending')
  assert.equal(sqlite.prepare('SELECT email_status FROM portal_notifications WHERE id=?').get(`${prefix}-client2-failed:1000000000000`).email_status, 'failed:1000000000000')

  sqlite.prepare('UPDATE portal_notification_preferences SET in_app=0 WHERE user_id=?').run(ids.client2)
  assert.equal(await notifyProject(ids.project, 'request_reply', 'Réponse'), 1)
  assert.equal(await notifyProject(ids.project, 'weekly_report', 'Rapport hebdomadaire', 'Bilan', undefined, 'weekly', ids.client2), 1)
  assert.deepEqual(await flushNotificationEmails({}), { processed: 0, sent: 0 })
  assert.deepEqual(await deliverOperationNotifications({}), { processed: 1, sent: 1 })
  assert.equal(providerCalls.length, 2, 'weekly reports remain deliverable through the operations dispatcher')

  const preview = await previewProjectEmail({}, ids.project, 'mockup')
  assert.equal(preview.emailReady, true)
  assert.deepEqual(preview.recipients.map(({ id }) => id).sort(), [ids.client, ids.client2].sort(), 'preview excludes suspended and cross-organization users')
  assert.ok(preview.subject && preview.message && preview.link)
  assert.match(preview.link, /projectId=/)
  assert.match(preview.link, /tab=mockup/)

  // The chosen recipient must still be active, in the same organization, and opted into email at send time.
  const chosen = preview.recipients.find(person => person.id === ids.client)
  const sendBody = { projectId: ids.project, tab: 'mockup', recipientId: chosen.id, email: chosen.email, subject: preview.subject, message: preview.message, link: preview.link, requestId: randomUUID() }
  sqlite.prepare('UPDATE users SET email=? WHERE id=?').run('changed@example.test', ids.client)
  await assert.rejects(sendProjectEmail({}, sendBody), error => error.statusCode === 409)
  assert.equal(providerCalls.length, 2, 'changed address blocks delivery before provider call')
  sqlite.prepare('UPDATE users SET email=? WHERE id=?').run(chosen.email, ids.client)
  sqlite.prepare('UPDATE portal_notification_preferences SET email=0 WHERE user_id=?').run(ids.client)
  await assert.rejects(sendProjectEmail({}, sendBody), error => error.statusCode === 409)
  assert.equal(providerCalls.length, 2, 'changed preferences block delivery before provider call')
  sqlite.prepare('UPDATE portal_notification_preferences SET email=1 WHERE user_id=?').run(ids.client)

  await assert.rejects(sendProjectEmail({}, { ...sendBody, recipientId: ids.suspended, email: 'suspended@example.test' }), error => error.statusCode === 409)
  await assert.rejects(sendProjectEmail({}, { ...sendBody, recipientId: ids.outsider, email: 'outsider@example.test' }), error => error.statusCode === 409)
  assert.equal(providerCalls.length, 2)

  const requestId = randomUUID()
  await assert.rejects(sendProjectEmail({}, { ...sendBody, link: 'https://other.invalid' }), { statusCode: 409 })
  await assert.rejects(sendProjectEmail({}, { ...sendBody, message: '   ' }), { statusCode: 400 })
  await assert.rejects(previewProjectEmail({}, ids.project, 'admin'), { statusCode: 400 })
  assert.equal(providerCalls.length, 2)
  const explicitSend = { ...sendBody, requestId, message: 'Merci de vérifier la dernière maquette.' }
  assert.deepEqual(await sendProjectEmail({}, explicitSend), { sent: true })
  assert.deepEqual(providerCalls.at(-1).body.to, [chosen.email])
  assert.equal(providerCalls.at(-1).body.text, explicitSend.message + '\n\n' + preview.link)
  assert.equal(providerCalls.at(-1).body.subject, preview.subject)
  const firstKey = providerCalls.at(-1).headers['Idempotency-Key']
  assert.ok(firstKey, 'manual delivery uses a stable provider idempotency key')
  assert.deepEqual(await sendProjectEmail({}, explicitSend), { sent: true })
  assert.equal(providerCalls.at(-1).headers['Idempotency-Key'], firstKey, 'retries with the same requestId reuse the provider idempotency key')
  assert.equal(providerCalls.at(-1).body.to[0], chosen.email)

  const callCount = providerCalls.length
  runtime.resendApiKey = ''
  await assert.rejects(sendProjectEmail({}, { ...explicitSend, requestId: randomUUID() }), error => error.statusCode === 503)
  assert.equal(providerCalls.length, callCount)
  runtime.resendApiKey = 'test-resend-key'
  providerError = Object.assign(new Error('mock provider failure'), { response: { status: 500 } })
  await assert.rejects(sendProjectEmail({}, { ...explicitSend, requestId: randomUUID() }), error => error.statusCode === 502)
  providerError = null
  console.log('PASS in-app-only routine client notifications, admin and weekly email dispatch, recipient eligibility, live preference/address recheck, manual project email and Resend idempotency/error handling')
} finally {
  sqlite?.close()
  await db.close()
  rmSync(work, { recursive: true, force: true })
}
