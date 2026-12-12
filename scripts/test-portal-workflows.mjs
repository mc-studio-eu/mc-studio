#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, scryptSync, randomUUID } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Run with `node scripts/test-portal-workflows.mjs` from the repository root.
// The isolated Nuxt server defaults to 127.0.0.1:4179; override PORTAL_TEST_PORT if needed.
// The script always creates a temporary SQLite database and disables outbound email.
const root = process.cwd()
const work = mkdtempSync(join(tmpdir(), 'mc-portal-workflows-'))
const dbPath = join(work, 'portal.sqlite')
const dotenvPath = join(work, 'empty.env')
const port = Number(process.env.PORTAL_TEST_PORT || 4179)
const baseUrl = `http://127.0.0.1:${port}`
writeFileSync(dotenvPath, '')
chmodSync(work, 0o700)

const env = {
  ...process.env,
  DATABASE_URL: '',
  NUXT_DATABASE_URL: '',
  R2_ENDPOINT: '',
  R2_BUCKET: '',
  R2_ACCESS_KEY_ID: '',
  R2_SECRET_ACCESS_KEY: '',
  NUXT_PORTAL_DB_PATH: dbPath,
  NUXT_RESEND_API_KEY: '',
  PORTAL_EMAIL_DISABLED: '1',
  PORTAL_REMINDER_SECRET: 'portal-test-reminder-secret',
  NUXT_PUBLIC_SITE_URL: baseUrl,
  NODE_ENV: 'development'
}
let server
let db
let passed = 0

function hash(value) { return createHash('sha256').update(value).digest('hex') }
function passwordHash(password) {
  const salt = randomBytes(16).toString('hex')
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`
}
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++
    console.log(`PASS ${name}`)
  }, error => {
    console.error(`FAIL ${name}: ${error?.message || error}`)
    throw error
  })
}
async function waitForServer() {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`Nuxt dev server exited with code ${server.exitCode}`)
    }
    try {
      const response = await fetch(`${baseUrl}/api/portal/auth/me`)
      if (response.ok) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  throw new Error('Timed out waiting for Nuxt dev server')
}
async function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    signal: AbortSignal.timeout(45_000),
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie: `mc_portal_session=${cookie}` } : {}),
      ...headers
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const text = await response.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  const cookieHeader = response.headers.getSetCookie?.().find(value => value.startsWith('mc_portal_session='))
  const session = cookieHeader?.match(/^mc_portal_session=([^;]+)/)?.[1]
  return { status: response.status, data, session, headers: response.headers }
}
function expectStatus(result, status, hint = '') {
  assert.equal(result.status, status, `${hint} expected HTTP ${status}, got ${result.status}: ${JSON.stringify(result.data)}`)
}
function seed() {
  db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys=ON')
  const insertOrg = db.prepare('INSERT INTO organizations(id,name) VALUES(?,?)')
  insertOrg.run('org-a', 'Organisation A')
  insertOrg.run('org-b', 'Organisation B')
  const insertUser = db.prepare('INSERT INTO users(id,email,name,password_hash,role,organization_id) VALUES(?,?,?,?,?,?)')
  const defaultPassword = 'Portal-test-Password-2026!'
  for (const [id, email, name, role, org] of [
    ['admin', 'admin@test.invalid', 'Administrateur test', 'admin', null],
    ['decider', 'decider@test.invalid', 'Décideur test', 'client', 'org-a'],
    ['contributor', 'contributor@test.invalid', 'Contributeur test', 'client', 'org-a'],
    ['viewer', 'viewer@test.invalid', 'Lecteur test', 'client', 'org-a'],
    ['other-org', 'other@test.invalid', 'Autre organisation', 'client', 'org-b']
  ]) insertUser.run(id, email, name, passwordHash(defaultPassword), role, org)
  const member = db.prepare('INSERT INTO portal_members(user_id,member_role,suspended) VALUES(?,?,0)')
  member.run('decider', 'decision_maker')
  member.run('contributor', 'contributor')
  member.run('viewer', 'viewer')
  member.run('other-org', 'decision_maker')
  db.prepare('INSERT INTO projects(id,organization_id,name,description,status,progress,due_date,current_phase) VALUES(?,?,?,?,?,?,?,?)')
    .run('project-a', 'org-a', 'Projet A', '', 'En cours', 0, '2030-01-01', 'Cadrage')
  db.prepare('INSERT INTO projects(id,organization_id,name,description,status,progress,due_date,current_phase) VALUES(?,?,?,?,?,?,?,?)')
    .run('project-b', 'org-b', 'Projet B', '', 'En cours', 0, '2030-01-01', 'Cadrage')
  db.prepare('INSERT INTO projects(id,organization_id,name,description,status,progress,due_date,current_phase) VALUES(?,?,?,?,?,?,?,?)')
    .run('project-c', 'org-a', 'Projet sans roadmap', '', 'En cours', 0, '2030-01-01', '')
  db.prepare('INSERT INTO portal_project_deciders(project_id,user_id) VALUES(?,?)').run('project-a', 'decider')
  db.prepare(`INSERT INTO resources(id,project_id,kind,title,created_by)
    VALUES('mockup-a','project-a','mockup','Maquette A','admin')`).run()
  db.prepare(`INSERT INTO resources(id,project_id,kind,title,status,created_by)
    VALUES('mockup-versioned','project-a','mockup','Maquette versionnée','pending','admin')`).run()
  db.prepare(`INSERT INTO resources(id,project_id,kind,title,created_by)
    VALUES('mockup-b','project-b','mockup','Maquette B','admin')`).run()
  db.prepare(`INSERT INTO mockup_versions(id,resource_id,number,file_key,source_version,published_by,created_at)
    VALUES('version-a','mockup-versioned',1,'synthetic-figma-key','1','admin',?)`).run(new Date().toISOString())
  const now = new Date().toISOString()
  const legacy = db.prepare(`INSERT INTO portal_milestones(id,project_id,title,description,kind,status,due_date,responsible_id,blocker,created_by,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
  legacy.run('legacy-roadmap-done', 'project-a', 'Jalon historique terminé', 'Donnée conservée', 'deliverable', 'done', '2029-12-10', 'contributor', '', 'admin', now, now)
  legacy.run('legacy-roadmap-blocked', 'project-a', 'Checklist historique bloquée', 'Blocage conservé', 'checklist', 'blocked', '2030-02-10', 'contributor', 'Attente du client', 'admin', now, now)
  return { defaultPassword }
}
async function login(email, password = 'Portal-test-Password-2026!') {
  const result = await request('/api/portal/auth/login', { method: 'POST', body: { email, password } })
  expectStatus(result, 200, `login ${email}`)
  assert.ok(result.session, `login ${email} should issue session cookie`)
  return result.session
}
async function run() {
  try {
    const startServer = () => spawn(process.execPath, ['node_modules/nuxt/bin/nuxt.mjs', 'dev', '--host', '127.0.0.1', '--port', String(port), '--dotenv', dotenvPath], {
      cwd: root,
      env: { ...env, HOST: '127.0.0.1', PORT: String(port), NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) },
      stdio: process.env.PORTAL_TEST_DEBUG ? 'inherit' : 'ignore'
    })
    const stopServer = async () => {
      if (!server || server.exitCode !== null) return
      const process = server
      process.kill('SIGTERM')
      await Promise.race([new Promise(resolve => process.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))])
      if (process.exitCode === null) {
        process.kill('SIGKILL')
        await new Promise(resolve => process.once('exit', resolve))
      }
    }
    server = startServer()
    await waitForServer()
    const initialized = await request('/api/portal/auth/login', { method: 'POST', body: { email: 'schema-init@test.invalid', password: 'not-a-real-password' } })
    expectStatus(initialized, 401, 'initialize the isolated portal schema')
    seed()
    // Migration runs at SQLite startup, so restart after seeding representative legacy rows.
    await stopServer()
    server = startServer()
    await waitForServer()

    const admin = await login('admin@test.invalid')
    const decider = await login('decider@test.invalid')
    let contributor = await login('contributor@test.invalid')
    const viewer = await login('viewer@test.invalid')
    const outsider = await login('other@test.invalid')

    await test('storage report is private and reserved for administrators', async () => {
      const path = '/api/portal/admin/storage'
      expectStatus(await request(path), 401)
      expectStatus(await request(path, { cookie: contributor }), 403)
      const report = await request(path, { cookie: admin })
      expectStatus(report, 200)
      assert.equal(report.headers.get('cache-control'), 'private, no-store')
      assert.equal(report.data.r2Configured, false)
      assert.equal(report.data.budget.reservedBytes, null)
      assert.equal(report.data.inventory.r2Files.count, 0)
    })

    await test('roadmap migration preserves legacy milestones and remains idempotent', async () => {
      const roadmap = await request('/api/portal/roadmap?projectId=project-a', { cookie: contributor })
      expectStatus(roadmap, 200, 'client reads migrated roadmap')
      assert.equal(roadmap.data.permissions.canEdit, false)
      const legacyPhase = roadmap.data.phases.find(phase => phase.title === 'Étapes existantes')
      assert.ok(legacyPhase, 'legacy milestones should be grouped into a historical phase')
      assert.equal(legacyPhase.steps.length, 2)
      const done = legacyPhase.steps.find(step => step.id === 'legacy-roadmap-done')
      assert.equal(done.status, 'done')
      assert.equal(done.kind, 'deliverable')
      assert.equal(done.description, 'Donnée conservée')
      assert.equal(done.endDate, '2029-12-10')
      assert.equal(done.responsibleId, 'contributor')
      const blocked = legacyPhase.steps.find(step => step.id === 'legacy-roadmap-blocked')
      assert.equal(blocked.status, 'blocked')
      assert.equal(blocked.blocker, 'Attente du client')
      assert.equal(roadmap.data.summary.progress, 50, 'only completed steps count toward progress')
      const count = db.prepare('SELECT COUNT(*) AS n FROM portal_roadmap_steps WHERE project_id=?').get('project-a').n
      await stopServer()
      server = startServer()
      await waitForServer()
      const afterRestart = await request('/api/portal/roadmap?projectId=project-a', { cookie: contributor })
      expectStatus(afterRestart, 200, 'roadmap survives restart')
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM portal_roadmap_steps WHERE project_id=?').get('project-a').n, count, 'startup migration must not duplicate imported rows')
      assert.equal(afterRestart.data.phases.find(phase => phase.title === 'Étapes existantes').steps.length, 2)
      expectStatus(await request('/api/portal/roadmap?projectId=project-b', { cookie: contributor }), 404, 'foreign roadmap read')
      const empty = await request('/api/portal/roadmap?projectId=project-c', { cookie: contributor })
      expectStatus(empty, 200, 'project without roadmap')
      assert.equal(empty.data.phases.length, 0)
      const legacyApi = await request('/api/portal/milestones', { cookie: admin })
      assert.ok([404, 410].includes(legacyApi.status), `legacy API is retired, got HTTP ${legacyApi.status}`)
    })

    await test('satisfaction questionnaires are editable, versioned, and isolated by project and role', async () => {
      const url = '/api/portal/satisfaction?projectId=project-a'
      expectStatus(await request(url), 401, 'anonymous survey read')
      expectStatus(await request('/api/portal/satisfaction?projectId=project-b', { cookie: contributor }), 404, 'foreign survey read')
      const initial = await request(url, { cookie: contributor })
      expectStatus(initial, 200)
      assert.equal(initial.data.revision, 0)
      assert.equal(initial.data.response, null)
      assert.equal(initial.data.project.name, 'Projet A')
      assert.equal(initial.data.project.organizationName, 'Organisation A')
      assert.equal(initial.data.respondent.name, 'Contributeur test')
      assert.equal(initial.data.definition.sections.length, 7)
      assert.equal(initial.data.definition.sections.flatMap(s => s.questions).length, 18)
      assert.equal(initial.data.permissions.canSubmit, true)
      const definition = structuredClone(initial.data.definition)
      definition.title = 'Votre bilan du projet'
      definition.description = 'Un questionnaire personnalisé pour ce projet.'
      definition.sections.reverse()
      definition.sections[0].questions.push({ id: 'custom', label: 'Votre précision', description: 'Une aide personnalisée', type: 'text', required: false, options: [] })
      const save = (cookie, body, headers = {}) => request('/api/portal/satisfaction', { method: 'PUT', cookie, body, headers })
      const payload = { projectId: 'project-a', revision: 0, definition }
      expectStatus(await save(contributor, payload), 403, 'clients cannot edit definition')
      expectStatus(await save(viewer, payload), 403, 'viewers cannot edit definition')
      expectStatus(await save(admin, payload, { origin: 'https://foreign.invalid' }), 403, 'foreign origin cannot edit definition')
      for (const invalid of [
        { ...definition, title: '' },
        { ...definition, googleReviewUrl: 'javascript:alert(1)' },
        { ...definition, referralUrl: 'http://example.invalid' },
        { ...definition, sections: [] },
        { ...definition, sections: [definition.sections[0], definition.sections[0]] },
        { ...definition, sections: [{ id: 'a', title: 'Test', description: '', questions: [{ id: 'b', label: 'Choix', description: '', type: 'choice', required: true, options: ['Oui', 'Oui'] }] }] }
      ]) expectStatus(await save(admin, { ...payload, definition: invalid }), 400, 'invalid definition')
      const edited = await save(admin, payload)
      expectStatus(edited, 200, 'admin saves default-derived survey')
      assert.equal(edited.data.revision, 1)
      expectStatus(await save(admin, payload), 409, 'stale editor cannot overwrite newer definition')
      const reloaded = await request(url, { cookie: contributor })
      assert.deepEqual(reloaded.data.definition, definition)
      const otherProject = await request('/api/portal/satisfaction?projectId=project-b', { cookie: admin })
      assert.equal(otherProject.data.revision, 0)
      assert.notEqual(otherProject.data.definition.title, definition.title)
      const submit = (cookie, body, headers = {}) => request('/api/portal/satisfaction', { method: 'POST', cookie, body, headers })
      const requiredAnswers = { experience: 9, result: 8, needs: 'Oui, totalement' }
      const responseBody = { projectId: 'project-a', revision: 1, answers: requiredAnswers }
      expectStatus(await submit(undefined, responseBody), 401)
      expectStatus(await submit(admin, responseBody), 403, 'administrator cannot submit a client response')
      expectStatus(await submit(viewer, responseBody), 403, 'viewer cannot submit')
      expectStatus(await submit(outsider, responseBody), 404, 'foreign organization cannot submit')
      expectStatus(await submit(contributor, responseBody, { origin: 'https://foreign.invalid' }), 403)
      expectStatus(await submit(contributor, { ...responseBody, revision: 0 }), 409, 'stale form cannot submit')
      expectStatus(await submit(contributor, { ...responseBody, answers: {} }), 400, 'required answers enforced')
      for (const answers of [
        { ...requiredAnswers, experience: 0 }, { ...requiredAnswers, experience: 11 },
        { ...requiredAnswers, experience: '9' }, { ...requiredAnswers, experience: 3.5 },
        { ...requiredAnswers, needs: 'An invented choice' }, { ...requiredAnswers, unknown: 'extra' },
        { ...requiredAnswers, custom: 'x'.repeat(10001) }
      ]) expectStatus(await submit(contributor, { ...responseBody, answers }), 400, 'invalid answer rejected')
      const filled = { ...responseBody, answers: { ...requiredAnswers, custom: 'Mon retour personnalisé.' } }
      const concurrent = await Promise.all([submit(contributor, filled), submit(contributor, filled)])
      assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409], 'one immutable response per user/project')
      const response = concurrent.find(result => result.status === 200).data.response
      assert.equal(response.respondent.name, 'Contributeur test')
      assert.deepEqual(response.answers, filled.answers)
      assert.deepEqual(response.definition, definition)
      const own = await request(url, { cookie: contributor })
      assert.equal(own.data.response.id, response.id)
      assert.equal(own.data.permissions.canSubmit, false)
      const colleague = await request(url, { cookie: decider })
      assert.equal(colleague.data.response, null, 'another client cannot read a colleague’s response')
      expectStatus(await request('/api/portal/satisfaction/responses?projectId=project-a', { cookie: contributor }), 403)
      const adminResponses = await request('/api/portal/satisfaction/responses?projectId=project-a', { cookie: admin })
      expectStatus(adminResponses, 200)
      assert.equal(adminResponses.data.responses.length, 1)
      assert.equal(adminResponses.data.responses[0].id, response.id)
      const next = structuredClone(definition)
      next.title = 'Nouveau titre après réponse'
      next.sections = [{ id: 'new-section', title: 'Nouvelle section', description: '', questions: [] }]
      next.googleReviewUrl = ''
      next.referralUrl = 'https://example.invalid/referral'
      expectStatus(await save(admin, { projectId: 'project-a', revision: 1, definition: next }), 200)
      const snapshot = await request(url, { cookie: contributor })
      assert.equal(snapshot.data.definition.title, next.title)
      assert.deepEqual(snapshot.data.response.definition, definition, 'saved response retains its original labels, order, options and links')
      assert.deepEqual(snapshot.data.response.answers, filled.answers)
      assert.equal(db.prepare('SELECT COUNT(*) AS total FROM portal_satisfaction_responses WHERE project_id=?').get('project-a').total, 1)
    })

    await test('asset folders persist per project and accept uploads only into that project’s folders', async () => {
      const createFolder = (cookie, projectId, label, headers = {}) => request('/api/portal/assets/folders', {
        method: 'POST', cookie, body: { projectId, label }, headers
      })
      expectStatus(await createFolder(undefined, 'project-a', 'Illustrations'), 401, 'anonymous folder creation')
      expectStatus(await createFolder(contributor, 'project-a', 'Illustrations'), 403, 'client folder creation')
      expectStatus(await createFolder(viewer, 'project-a', 'Illustrations'), 403, 'viewer folder creation')
      expectStatus(await createFolder(admin, 'missing-project', 'Illustrations'), 404, 'folder for missing project')
      expectStatus(await createFolder(admin, 'project-a', 'Illustrations', { origin: 'https://foreign.invalid' }), 403, 'cross-origin folder creation')
      for (const label of ['', '   ', 'x'.repeat(81), 'Dossier\u0000invalide']) {
        expectStatus(await createFolder(admin, 'project-a', label), 400, 'invalid folder name')
      }
      expectStatus(await createFolder(admin, 'project-a', ' marques '), 409, 'default folder name collision')
      const created = await createFolder(admin, 'project-a', '  Illustrations  ')
      expectStatus(created, 200, 'admin creates folder')
      const folderId = created.data.id
      assert.equal(created.data.label, 'Illustrations')
      assert.equal(db.prepare('SELECT project_id,label FROM portal_asset_folders WHERE id=?').get(folderId).project_id, 'project-a')
      expectStatus(await createFolder(admin, 'project-a', 'ILLUSTRATIONS'), 409, 'case-insensitive duplicate folder')
      const concurrent = await Promise.all([createFolder(admin, 'project-a', 'Éléments'), createFolder(admin, 'project-a', 'E\u0301le\u0301ments')])
      assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409], 'equivalent Unicode names must create only one folder')
      expectStatus(await createFolder(admin, 'project-b', 'Illustrations'), 200, 'same name in another project')
      const initial = await request('/api/portal/assets?projectId=project-a', { cookie: contributor })
      expectStatus(initial, 200, 'client reads own folders')
      assert.ok(initial.data.folders.some(folder => folder.id === folderId && folder.label === 'Illustrations'))
      const foreign = await request('/api/portal/assets?projectId=project-b', { cookie: contributor })
      expectStatus(foreign, 404, 'cross-organization folder listing')
      const otherProject = await request('/api/portal/assets?projectId=project-b', { cookie: admin })
      assert.ok(!otherProject.data.folders.some(folder => folder.id === folderId), 'folder IDs are scoped to their project')
      const postAsset = async (cookie, projectId, category) => {
        const form = new FormData()
        form.set('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXwAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), 'folder-test.png')
        form.set('title', 'Illustration de test')
        form.set('category', category)
        const response = await fetch(`${baseUrl}/api/portal/assets?projectId=${projectId}`, { method: 'POST', headers: { cookie: `mc_portal_session=${cookie}` }, body: form })
        return { status: response.status, data: await response.json() }
      }
      const initAssetUpload = (cookie, projectId, category) => request('/api/portal/uploads/init', {
        method: 'POST', cookie,
        body: { projectId, kind: 'asset', clientKey: randomUUID(), fileName: 'folder-test.png', fileSize: 100, mimeType: 'image/png', title: 'Illustration de test', category }
      })
      expectStatus(await initAssetUpload(contributor, 'project-a', folderId), 403, 'client cannot initialize asset uploads')
      expectStatus(await initAssetUpload(admin, 'project-b', folderId), 400, 'upload initialization rejects another project’s folder')
      expectStatus(await initAssetUpload(admin, 'project-a', 'unknown-folder'), 400, 'upload initialization rejects nonexistent folders')
      expectStatus(await initAssetUpload(admin, 'project-a', folderId), 200, 'upload initialization accepts a custom folder')
      expectStatus(await initAssetUpload(admin, 'project-a', 'applications'), 200, 'upload initialization accepts default folders')
      expectStatus(await postAsset(contributor, 'project-a', folderId), 403, 'client cannot upload assets')
      expectStatus(await postAsset(admin, 'project-b', folderId), 400, 'another project cannot use the folder')
      expectStatus(await postAsset(admin, 'project-a', 'unknown-folder'), 400, 'nonexistent upload folder')
      const customUpload = await postAsset(admin, 'project-a', folderId)
      expectStatus(customUpload, 200, 'upload into custom folder')
      expectStatus(await postAsset(admin, 'project-a', 'applications'), 200, 'default folders stay compatible')
      const reloaded = await request('/api/portal/assets?projectId=project-a', { cookie: contributor })
      assert.ok(reloaded.data.folders.some(folder => folder.id === folderId), 'folder survives a fresh request')
      assert.ok(reloaded.data.assets.some(asset => asset.id === customUpload.data.id && asset.category === folderId))
      const download = await fetch(`${baseUrl}/api/portal/assets/${customUpload.data.id}`, { headers: { cookie: `mc_portal_session=${contributor}` } })
      assert.equal(download.status, 200, 'client can download an asset from its custom folder')
      const deniedDownload = await fetch(`${baseUrl}/api/portal/assets/${customUpload.data.id}`, { headers: { cookie: `mc_portal_session=${outsider}` } })
      assert.equal(deniedDownload.status, 404, 'foreign organization cannot download custom-folder assets')
      const assetId = customUpload.data.id
      expectStatus(await request(`/api/portal/assets/${assetId}`, { method: 'DELETE', cookie: contributor }), 403, 'client cannot delete assets')
      expectStatus(await request(`/api/portal/assets/${assetId}`, { method: 'DELETE', cookie: outsider }), 403, 'foreign client cannot delete assets')
      expectStatus(await request(`/api/portal/assets/${assetId}`, { method: 'DELETE', cookie: admin, headers: { origin: 'https://untrusted.invalid' } }), 403, 'cross-origin deletion is rejected')
      assert.ok(db.prepare('SELECT id FROM portal_assets WHERE id=?').get(assetId), 'denied deletion preserves the asset')
      expectStatus(await request(`/api/portal/assets/${assetId}`, { method: 'DELETE', cookie: admin }), 200, 'admin can delete assets')
      const afterDelete = await request('/api/portal/assets?projectId=project-a', { cookie: contributor })
      assert.ok(!afterDelete.data.assets.some(asset => asset.id === assetId), 'deleted asset disappears for clients')
      assert.ok(afterDelete.data.folders.some(folder => folder.id === folderId), 'deleting an asset preserves its folder')
      expectStatus(await request(`/api/portal/assets/${assetId}`, { method: 'DELETE', cookie: admin }), 404, 'already deleted asset returns not found')
    })

    await test('new requests support organization-scoped creation, replies, status changes, and validation', async () => {
      const created = await request('/api/portal/requests', {
        method: 'POST', cookie: contributor,
        body: { projectId: 'project-a', title: 'Clarifier le périmètre', body: 'Pouvez-vous préciser les livrables attendus ?' }
      })
      expectStatus(created, 200, 'contributor creates a request')
      const requestId = created.data.id
      assert.ok(requestId)
      assert.ok(db.prepare("SELECT 1 FROM portal_notifications WHERE user_id='admin' AND project_id='project-a' AND kind='request_created'").get(), 'request creation should persist an in-app notification for the admin')
      expectStatus(await request('/api/portal/requests', { method: 'POST', cookie: viewer, body: { projectId: 'project-a', title: 'Demande lecteur', body: 'Interdite' } }), 403, 'reader cannot create a request')

      const list = await request('/api/portal/requests?projectId=project-a', { cookie: contributor })
      expectStatus(list, 200, 'organization request list')
      assert.ok(list.data.requests.some(item => item.id === requestId && item.authorId === 'contributor'))
      assert.equal(list.data.permissions.canCreate, true)
      const readerList = await request('/api/portal/requests?projectId=project-a', { cookie: viewer })
      expectStatus(readerList, 200, 'reader request list')
      assert.equal(readerList.data.permissions.canCreate, false)
      const foreignList = await request('/api/portal/requests?projectId=project-b', { cookie: contributor })
      expectStatus(foreignList, 404, 'cross-organization request list')

      const initial = await request(`/api/portal/requests/${requestId}`, { cookie: contributor })
      expectStatus(initial, 200, 'request detail')
      assert.equal(initial.data.request.id, requestId)
      assert.equal(initial.data.request.status, 'open')
      assert.equal(initial.data.permissions.canReply, true)
      expectStatus(await request(`/api/portal/requests/${requestId}`, { cookie: outsider }), 404, 'cross-organization request detail')

      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: viewer, body: { body: 'Réponse interdite' } }), 403, 'reader reply denied')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: viewer, body: { status: 'resolved' } }), 403, 'reader status change denied')
      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: outsider, body: { body: 'Réponse hors organisation' } }), 404, 'cross-organization reply')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: outsider, body: { status: 'resolved' } }), 404, 'cross-organization status change')

      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: contributor, body: { body: 'Voici une précision côté client.' } }), 200, 'client reply')
      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: admin, body: { body: 'Nous allons confirmer les livrables.' } }), 200, 'admin reply')
      assert.ok(db.prepare("SELECT 1 FROM portal_notifications WHERE user_id='admin' AND project_id='project-a' AND kind='request_reply'").get(), 'client reply should persist an in-app notification for the admin')
      assert.ok(db.prepare("SELECT 1 FROM portal_notifications WHERE user_id='contributor' AND project_id='project-a' AND kind='request_reply'").get(), 'admin reply should persist an in-app notification for the client')
      const replied = await request(`/api/portal/requests/${requestId}`, { cookie: decider })
      expectStatus(replied, 200)
      assert.equal(replied.data.messages.filter(item => item.type === 'reply').length, 2)
      assert.ok(replied.data.messages.some(item => item.authorId === 'contributor' && item.body === 'Voici une précision côté client.'))
      assert.ok(replied.data.messages.some(item => item.authorId === 'admin' && item.body === 'Nous allons confirmer les livrables.'))

      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: decider, body: { status: 'resolved' } }), 403, 'non-author member cannot resolve')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: admin, body: { status: 'resolved' } }), 200, 'admin resolves request')
      const resolved = await request(`/api/portal/requests/${requestId}`, { cookie: contributor })
      assert.equal(resolved.data.request.status, 'resolved')
      assert.ok(resolved.data.request.resolvedAt)
      assert.ok(resolved.data.messages.some(item => item.type === 'status' && item.status === 'resolved'))
      assert.ok(db.prepare("SELECT 1 FROM portal_notifications WHERE user_id='contributor' AND project_id='project-a' AND kind='request_status'").get(), 'status change should persist an in-app notification for the client')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: viewer, body: { status: 'open' } }), 403, 'reader cannot reopen')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: decider, body: { status: 'open' } }), 403, 'other member cannot reopen')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: contributor, body: { status: 'open' } }), 200, 'author reopens request')
      assert.equal((await request(`/api/portal/requests/${requestId}`, { cookie: contributor })).data.request.status, 'open')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: admin, body: { status: 'resolved' } }), 200, 'admin resolves after reopening')

      const overlong = 'x'.repeat(10_001)
      for (const body of [
        { projectId: 'project-a', title: '', body: 'Description valide' },
        { projectId: 'project-a', title: 'Titre sans description', body: '   ' },
        { projectId: 'project-a', title: 'x'.repeat(161), body: 'Description valide' },
        { projectId: 'project-a', title: 'Description trop longue', body: overlong }
      ]) expectStatus(await request('/api/portal/requests', { method: 'POST', cookie: contributor, body }), 400, 'invalid request input')
      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: contributor, body: { body: '  ' } }), 400, 'empty reply')
      expectStatus(await request(`/api/portal/requests/${requestId}/messages`, { method: 'POST', cookie: contributor, body: { body: overlong } }), 400, 'overlong reply')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: admin, body: { status: 'closed' } }), 400, 'invalid status')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: admin, body: { status: 'open' } }), 200, 'admin reopens request')
      expectStatus(await request(`/api/portal/requests/${requestId}`, { method: 'PATCH', cookie: contributor, body: { status: 'resolved' } }), 200, 'author resolves request')
      assert.equal((await request(`/api/portal/requests/${requestId}`, { cookie: contributor })).data.request.status, 'resolved')

      await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { suspended: true } }).then(result => expectStatus(result, 200, 'suspend request author'))
      expectStatus(await request(`/api/portal/requests/${requestId}`, { cookie: contributor }), 401, 'suspended author cannot read requests')
      const suspendedMe = await request('/api/portal/auth/me', { cookie: contributor })
      expectStatus(suspendedMe, 200)
      assert.equal(suspendedMe.data.user, null)
      expectStatus(await request('/api/portal/auth/login', { method: 'POST', body: { email: 'contributor@test.invalid', password: 'Portal-test-Password-2026!' } }), 401, 'suspended contributor login')
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { suspended: false } }), 200, 'unsuspend request author')
      contributor = await login('contributor@test.invalid')

      // Keep the later notification-preference workflow's seeded unread count deterministic.
      db.prepare("DELETE FROM portal_notifications WHERE project_id='project-a' AND kind IN ('request_created','request_reply','request_status')").run()
    })

    await test('client project access stays within its organization', async () => {
      const own = await request('/api/portal/client/project?projectId=project-a', { cookie: decider })
      expectStatus(own, 200)
      assert.equal(own.data.project.id, 'project-a')
      const foreign = await request('/api/portal/client/project?projectId=project-b', { cookie: decider })
      expectStatus(foreign, 404)
      const resourceForeign = await request('/api/portal/resources?projectId=project-b', { cookie: decider })
      expectStatus(resourceForeign, 404)
    })

    await test('reader, contributor and designated decision maker have distinct review rights', async () => {
      const project = await request('/api/portal/client/project?projectId=project-a', { cookie: contributor })
      expectStatus(project, 200)
      assert.equal(project.data.permissions.canContribute, true)
      assert.equal(project.data.permissions.canReview, false)
      const readOnly = await request('/api/portal/client/project?projectId=project-a', { cookie: viewer })
      expectStatus(readOnly, 200)
      assert.equal(readOnly.data.permissions.canContribute, false)
      assert.equal(readOnly.data.permissions.canReview, false)
      const denyContributorReview = await request('/api/portal/client/review', { method: 'POST', cookie: contributor, body: { projectId: 'project-a', resourceId: 'mockup-a', state: 'approved' } })
      expectStatus(denyContributorReview, 403)
      const denyReaderReview = await request('/api/portal/client/review', { method: 'POST', cookie: viewer, body: { projectId: 'project-a', resourceId: 'mockup-a', state: 'approved' } })
      expectStatus(denyReaderReview, 403)
      const allowDeciderReview = await request('/api/portal/client/review', { method: 'POST', cookie: decider, body: { projectId: 'project-a', resourceId: 'mockup-a', state: 'approved' } })
      expectStatus(allowDeciderReview, 200)
    })

    await test('only the designated decision maker can review the latest mockup version', async () => {
      const contributorReview = await request('/api/portal/mockups/review', { method: 'POST', cookie: contributor, body: { projectId: 'project-a', versionId: 'version-a', state: 'approved' } })
      expectStatus(contributorReview, 403)
      const readerReview = await request('/api/portal/mockups/review', { method: 'POST', cookie: viewer, body: { projectId: 'project-a', versionId: 'version-a', state: 'approved' } })
      expectStatus(readerReview, 403)
      const decision = await request('/api/portal/mockups/review', { method: 'POST', cookie: decider, body: { projectId: 'project-a', versionId: 'version-a', state: 'approved' } })
      expectStatus(decision, 200)
      assert.equal(db.prepare('SELECT state,reviewed_by FROM mockup_versions WHERE id=?').get('version-a').state, 'approved')
      const resources = await request('/api/portal/resources?projectId=project-a', { cookie: decider })
      assert.ok(resources.data.reviewHistory.some(item => item.versionId === 'version-a' && item.authorId === 'decider'))
    })

    await test('suspension revokes active sessions and blocks a fresh login', async () => {
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { suspended: true } }), 200)
      const me = await request('/api/portal/auth/me', { cookie: contributor })
      expectStatus(me, 200)
      assert.equal(me.data.user, null)
      expectStatus(await request('/api/portal/auth/login', { method: 'POST', body: { email: 'contributor@test.invalid', password: 'Portal-test-Password-2026!' } }), 401)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get('contributor').n, 0)
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { suspended: false } }), 200)
      contributor = await login('contributor@test.invalid')
    })

    await test('member role updates validate input and are admin-only', async () => {
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: contributor, body: { memberRole: 'viewer' } }), 403)
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { memberRole: 'owner' } }), 400)
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { memberRole: 'viewer' } }), 200)
      const result = await request('/api/portal/client/project?projectId=project-a', { cookie: await login('contributor@test.invalid') })
      expectStatus(result, 200)
      assert.equal(result.data.permissions.canContribute, false)
      expectStatus(await request('/api/portal/admin/members/contributor', { method: 'PATCH', cookie: admin, body: { memberRole: 'contributor' } }), 200)
    })

    await test('password reset is generic, one-time, expires, and revokes sessions', async () => {
      const unknown = await request('/api/portal/auth/forgot-password', { method: 'POST', body: { email: 'absent@test.invalid' } })
      const known = await request('/api/portal/auth/forgot-password', { method: 'POST', body: { email: 'other@test.invalid' } })
      expectStatus(unknown, 200)
      expectStatus(known, 200)
      assert.deepEqual(unknown.data, known.data)
      assert.equal(known.data.ok, true)

      const token = 'synthetic-one-time-reset-token'
      db.prepare('INSERT INTO portal_password_resets(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)')
        .run(hash(token), 'other-org', new Date(Date.now() + 60_000).toISOString(), new Date().toISOString())
      const reset = await request('/api/portal/auth/reset-password', { method: 'POST', body: { token, password: 'Portal-new-Password-2026!' } })
      expectStatus(reset, 200)
      expectStatus(await request('/api/portal/auth/me', { cookie: outsider }), 200)
      assert.equal((await request('/api/portal/auth/me', { cookie: outsider })).data.user, null)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get('other-org').n, 0)
      expectStatus(await request('/api/portal/auth/reset-password', { method: 'POST', body: { token, password: 'Portal-new-Password-2026!' } }), 410)
      expectStatus(await request('/api/portal/auth/login', { method: 'POST', body: { email: 'other@test.invalid', password: 'Portal-test-Password-2026!' } }), 401)
      assert.ok(await login('other@test.invalid', 'Portal-new-Password-2026!'))

      const expired = 'synthetic-expired-reset-token'
      db.prepare('INSERT INTO portal_password_resets(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)')
        .run(hash(expired), 'other-org', new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() - 120_000).toISOString())
      expectStatus(await request('/api/portal/auth/reset-password', { method: 'POST', body: { token: expired, password: 'Portal-another-Password-2026!' } }), 410)
    })

    await test('account password change invalidates every active session', async () => {
      const freshViewer = await login('viewer@test.invalid')
      const result = await request('/api/portal/auth/change-password', { method: 'POST', cookie: freshViewer, body: { currentPassword: 'Portal-test-Password-2026!', password: 'Portal-viewer-Password-2026!' } })
      expectStatus(result, 200)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get('viewer').n, 0)
      assert.equal((await request('/api/portal/auth/me', { cookie: viewer })).data.user, null)
      assert.ok(await login('viewer@test.invalid', 'Portal-viewer-Password-2026!'))
    })

    await test('roadmap phases and steps support scoped CRUD, ordering, dates, overlap, resources, and dependencies', async () => {
      const activeViewer = await login('viewer@test.invalid', 'Portal-viewer-Password-2026!')
      const phase = (cookie, body) => request('/api/portal/roadmap/phases', { method: 'POST', cookie, body })
      const step = (cookie, body) => request('/api/portal/roadmap/steps', { method: 'POST', cookie, body })
      expectStatus(await phase(contributor, { projectId: 'project-a', title: 'Client phase' }), 403)
      expectStatus(await phase(activeViewer, { projectId: 'project-a', title: 'Reader phase' }), 403)
      expectStatus(await phase(contributor, { projectId: 'project-b', title: 'Foreign phase' }), 404)
      expectStatus(await phase(admin, { projectId: 'missing-project', title: 'Missing project' }), 404)

      for (const [startDate, endDate] of [['2030-02-30', '2030-03-01'], ['2030-04-01', '2030-03-31']]) {
        expectStatus(await phase(admin, { projectId: 'project-a', title: 'Invalid dates', startDate, endDate }), 400, 'phase rejects invalid and reversed dates')
      }
      const firstPhase = await phase(admin, { projectId: 'project-a', title: 'Cadrage', description: 'Phase initiale', startDate: '2030-03-01', endDate: '2030-04-30', status: 'in_progress' })
      expectStatus(firstPhase, 200)
      const secondPhase = await phase(admin, { projectId: 'project-a', title: 'UX/UI', startDate: '2030-04-15', endDate: '2030-05-31', status: 'planned' })
      expectStatus(secondPhase, 200, 'overlapping phases are allowed')
      const firstPhaseId = firstPhase.data.id
      const secondPhaseId = secondPhase.data.id
      expectStatus(await request(`/api/portal/roadmap/phases/${secondPhaseId}`, { method: 'PATCH', cookie: admin, body: { position: 0 } }), 200, 'admin reorders phases')
      const removablePhase = await phase(admin, { projectId: 'project-a', title: 'Phase supprimable' })
      expectStatus(removablePhase, 200)
      expectStatus(await request(`/api/portal/roadmap/phases/${removablePhase.data.id}`, { method: 'DELETE', cookie: admin }), 200, 'admin can delete a phase')
      expectStatus(await request(`/api/portal/roadmap/phases/${firstPhaseId}`, { method: 'PATCH', cookie: contributor, body: { title: 'Nope' } }), 403)
      expectStatus(await request(`/api/portal/roadmap/phases/${firstPhaseId}`, { method: 'DELETE', cookie: decider }), 403)

      for (const [startDate, endDate] of [['2030-02-30', '2030-03-01'], ['2030-04-20', '2030-04-19']]) {
        expectStatus(await step(admin, { projectId: 'project-a', phaseId: firstPhaseId, title: 'Invalid step dates', startDate, endDate }), 400, 'step rejects invalid and reversed dates')
      }
      const firstStep = await step(admin, {
        projectId: 'project-a', phaseId: firstPhaseId, title: 'Analyse des besoins', description: 'Étape historique non requise',
        startDate: '2030-04-01', endDate: '2030-04-25', status: 'in_progress', resourceIds: ['mockup-a'], responsibleId: 'contributor'
      })
      expectStatus(firstStep, 200)
      const secondStep = await step(admin, {
        projectId: 'project-a', phaseId: secondPhaseId, title: 'Wireframes', startDate: '2030-04-20', endDate: '2030-05-10',
        status: 'planned', dependencyIds: [firstStep.data.id]
      })
      expectStatus(secondStep, 200, 'overlapping steps and scoped dependencies are allowed')
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'PATCH', cookie: admin, body: { dependencyIds: [secondStep.data.id] } }), 400, 'dependency cycles are rejected')
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'PATCH', cookie: admin, body: { resourceIds: ['mockup-b'] } }), 400, 'step cannot link another project’s resource')
      const foreignPhase = await phase(admin, { projectId: 'project-b', title: 'Projet B' })
      expectStatus(foreignPhase, 200)
      const foreignStep = await step(admin, { projectId: 'project-b', phaseId: foreignPhase.data.id, title: 'Étape externe' })
      expectStatus(foreignStep, 200)
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'PATCH', cookie: admin, body: { dependencyIds: [foreignStep.data.id] } }), 400, 'dependencies are limited to the same project')
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'PATCH', cookie: activeViewer, body: { status: 'done' } }), 403)
      const reloaded = await request('/api/portal/roadmap?projectId=project-a', { cookie: contributor })
      expectStatus(reloaded, 200)
      assert.equal(reloaded.data.phases[0].id, secondPhaseId, 'phase order is persisted')
      assert.equal(reloaded.data.summary.progress, 25, 'planned and in-progress steps do not count as completed')
      const loadedFirst = reloaded.data.phases.flatMap(item => item.steps).find(item => item.id === firstStep.data.id)
      assert.deepEqual(loadedFirst.resourceIds, ['mockup-a'])
      assert.deepEqual(reloaded.data.phases.flatMap(item => item.steps).find(item => item.id === secondStep.data.id).dependencyIds, [firstStep.data.id])
      const reader = await request('/api/portal/roadmap?projectId=project-a', { cookie: activeViewer })
      assert.equal(reader.data.permissions.canEdit, false)
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'PATCH', cookie: contributor, body: { title: 'Direct edit' } }), 403)
      expectStatus(await request(`/api/portal/roadmap/steps/${firstStep.data.id}`, { method: 'DELETE', cookie: contributor }), 403)
      const removable = await step(admin, { projectId: 'project-a', phaseId: firstPhaseId, title: 'Retirable' })
      expectStatus(removable, 200, 'admin can create a step')
      expectStatus(await request(`/api/portal/roadmap/steps/${removable.data.id}`, { method: 'DELETE', cookie: admin }), 200, 'admin can delete a step')

      const noDeciderPhase = await phase(admin, { projectId: 'project-c', title: 'Sans décideur' })
      expectStatus(noDeciderPhase, 200)
      const noDeciderStep = await step(admin, { projectId: 'project-c', phaseId: noDeciderPhase.data.id, title: 'Validation bloquée', requiresValidation: true })
      expectStatus(noDeciderStep, 200)
      expectStatus(await request(`/api/portal/roadmap/steps/${noDeciderStep.data.id}/validation`, { method: 'POST', cookie: admin, body: { description: 'Aucun décideur assigné' } }), 409, 'validation cannot be routed without a configured decision maker')
    })

    await test('roadmap validation supports requests, decisions, changes, resubmission, history, and stale rejection', async () => {
      const createdStep = await request('/api/portal/roadmap/steps', {
        method: 'POST', cookie: admin,
        body: { projectId: 'project-a', phaseId: 'legacy-milestones:project-a', title: 'Livrable à valider', startDate: '2030-06-01', endDate: '2030-06-15', status: 'planned', requiresValidation: true, resourceIds: ['mockup-versioned'] }
      })
      expectStatus(createdStep, 200)
      const stepId = createdStep.data.id
      expectStatus(await request(`/api/portal/roadmap/steps/${stepId}/validation`, { method: 'POST', cookie: contributor, body: { description: 'Demande client interdite' } }), 403)
      expectStatus(await request(`/api/portal/roadmap/steps/${stepId}/validation`, { method: 'POST', cookie: admin, body: { description: 'Lien vers un autre projet', resourceId: 'mockup-b' } }), 400, 'validation attachment must belong to the same project')
      for (const dueDate of ['2030-02-30', '2029-12-01']) {
        expectStatus(await request(`/api/portal/roadmap/steps/${stepId}/validation`, { method: 'POST', cookie: admin, body: { description: 'À vérifier', dueDate } }), 400, 'invalid validation deadline is rejected')
      }
      expectStatus(await request(`/api/portal/roadmap/steps/${stepId}`, { method: 'PATCH', cookie: admin, body: { status: 'done' } }), 400, 'required validation cannot be bypassed by marking done')
      const pending = await request(`/api/portal/roadmap/steps/${stepId}/validation`, { method: 'POST', cookie: admin, body: { description: 'Merci de vérifier la maquette.', url: 'https://example.invalid/preview', resourceId: 'mockup-versioned', dueDate: '2030-06-20' } })
      expectStatus(pending, 200)
      assert.ok(pending.data.id)
      const awaiting = await request('/api/portal/roadmap?projectId=project-a', { cookie: decider })
      const currentStep = awaiting.data.phases.flatMap(item => item.steps).find(item => item.id === stepId)
      assert.equal(currentStep.status, 'awaiting_validation')
      assert.equal(currentStep.validations.at(-1).status, 'pending', 'no response never approves automatically')
      expectStatus(await request(`/api/portal/roadmap/validations/${pending.data.id}/decision`, { method: 'POST', cookie: contributor, body: { decision: 'approved', comment: 'Interdit sans droit de décision' } }), 403)
      expectStatus(await request(`/api/portal/roadmap/validations/${pending.data.id}/decision`, { method: 'POST', cookie: decider, body: { decision: 'invalid', comment: 'Choix invalide' } }), 400)
      const changed = await request(`/api/portal/roadmap/validations/${pending.data.id}/decision`, { method: 'POST', cookie: decider, body: { decision: 'changes', comment: 'Merci d’ajuster le contraste.' } })
      expectStatus(changed, 200)
      expectStatus(await request(`/api/portal/roadmap/validations/${pending.data.id}/decision`, { method: 'POST', cookie: decider, body: { decision: 'approved', comment: 'Décision périmée' } }), 409, 'stale validation decision rejected')
      const resubmitted = await request(`/api/portal/roadmap/steps/${stepId}/validation`, { method: 'POST', cookie: admin, body: { description: 'Nouvelle version avec contraste ajusté.', resourceId: 'mockup-versioned' } })
      expectStatus(resubmitted, 200)
      assert.notEqual(resubmitted.data.id, pending.data.id)
      const history = await request('/api/portal/roadmap?projectId=project-a', { cookie: decider })
      const validatedStep = history.data.phases.flatMap(item => item.steps).find(item => item.id === stepId)
      assert.deepEqual(validatedStep.validations.map(item => item.status), ['changes', 'pending'])
      assert.equal(validatedStep.validations[0].comment, 'Merci d’ajuster le contraste.')
      expectStatus(await request(`/api/portal/roadmap/validations/${resubmitted.data.id}/decision`, { method: 'POST', cookie: decider, body: { decision: 'approved', comment: 'Validé.' } }), 200)
      const approved = await request('/api/portal/roadmap?projectId=project-a', { cookie: contributor })
      const approvedStep = approved.data.phases.flatMap(item => item.steps).find(item => item.id === stepId)
      assert.equal(approvedStep.status, 'done')
      assert.deepEqual(approvedStep.validations.map(item => item.status), ['changes', 'approved'])
    })

    await test('phase prerequisites scope links, reject cycles, and gate roadmap transitions', async () => {
      const write = (path, method, body, cookie = admin) => request(`/api/portal/roadmap${path}`, { method, cookie, body })
      const addPhase = async (title, options) => {
        const result = await write('/phases', 'POST', { projectId: 'project-a', title, ...options })
        expectStatus(result, 200)
        return `/phases/${result.data.id}`
      }
      const addStep = async (phase, title) => {
        const result = await write('/steps', 'POST', { phaseId: phase.split('/').at(-1), title })
        expectStatus(result, 200)
        return result.data.id
      }
      const setup = await addPhase('Phase 1 · Cadrage')
      const meeting = await addStep(setup, 'Réunion de démarrage')
      const requirement = { prerequisiteStepIds: [meeting] }
      const ux = await addPhase('Phase 2 · UX/UI', requirement)
      const uxId = ux.split('/').at(-1)
      const wireframes = await addStep(ux, 'Wireframes')
      const foreign = await request('/api/portal/roadmap?projectId=project-b', { cookie: admin })
      const foreignStep = foreign.data.phases.flatMap(phase => phase.steps)[0].id

      expectStatus(await write('/phases', 'POST', { projectId: 'project-a', title: 'Démarrage anticipé', status: 'in_progress', ...requirement }), 409)
      expectStatus(await write(ux, 'PATCH', requirement, decider), 403)
      for (const id of [foreignStep, wireframes, 'unknown-step']) {
        expectStatus(await write(ux, 'PATCH', { prerequisiteStepIds: [id] }), 400, 'prerequisites must come from an active step in another phase of the same project')
      }
      expectStatus(await write(setup, 'PATCH', { prerequisiteStepIds: [wireframes] }), 400, 'phase cycle')
      expectStatus(await write(`/steps/${meeting}`, 'PATCH', { dependencyIds: [wireframes] }), 400, 'mixed cycle')
      expectStatus(await write(`/steps/${meeting}`, 'PATCH', { phaseId: uxId }), 400, 'moving a prerequisite into its dependent phase creates a cycle')
      expectStatus(await write(`/steps/${meeting}`, 'DELETE'), 409, 'archiving a linked step would silently unlock its dependent phase')
      expectStatus(await write(setup, 'DELETE'), 409, 'archiving a phase also protects its linked steps')
      const plan = await request('/api/portal/roadmap?projectId=project-a', { cookie: decider })
      expectStatus(plan, 200)
      assert.deepEqual(plan.data.phases.find(phase => phase.id === uxId).prerequisiteStepIds, [meeting], 'client reads the configured link after failed mutations')

      expectStatus(await write(ux, 'PATCH', { status: 'in_progress' }), 409)
      expectStatus(await write(ux, 'PATCH', { status: 'awaiting_validation' }), 409)
      expectStatus(await write('/steps', 'POST', { phaseId: uxId, title: 'Étape anticipée', status: 'in_progress' }), 409)
      expectStatus(await write(`/steps/${wireframes}`, 'PATCH', { status: 'done' }), 409)
      expectStatus(await write(`/steps/${wireframes}/validation`, 'POST', { description: 'Maquettes à valider' }), 409)
      expectStatus(await write(`/steps/${meeting}`, 'PATCH', { status: 'done' }), 200)
      expectStatus(await write(ux, 'PATCH', { status: 'in_progress' }), 200)
      const validation = await write(`/steps/${wireframes}/validation`, 'POST', { description: 'Maquettes à valider' })
      expectStatus(validation, 200)
      expectStatus(await write(`/steps/${meeting}`, 'PATCH', { status: 'planned' }), 200)
      expectStatus(await write(ux, 'PATCH', { title: 'Phase 2 · Design UX/UI' }), 200, 'metadata can be updated while a prerequisite is reopened')
      const approval = { decision: 'approved' }
      expectStatus(await write(`/validations/${validation.data.id}/decision`, 'POST', approval, decider), 409)
      expectStatus(await write(`/steps/${meeting}`, 'PATCH', { status: 'done' }), 200)
      expectStatus(await write(`/validations/${validation.data.id}/decision`, 'POST', approval, decider), 200)
      expectStatus(await write(ux, 'PATCH', { status: 'done' }), 200)
      expectStatus(await write(ux, 'PATCH', { prerequisiteStepIds: [] }), 200)
      expectStatus(await write(setup, 'DELETE'), 200)
      expectStatus(await write(ux, 'PATCH', requirement), 400, 'an archived prerequisite cannot be linked again')
      expectStatus(await write(ux, 'DELETE'), 200)
    })

    await test('a client file upload fulfills its assigned request and removes the todo', async () => {
      const created = await request('/api/portal/files/requests', { method: 'POST', cookie: admin, body: { projectId: 'project-a', title: 'Brief de campagne', description: 'Ajouter le brief final.', responsibleId: 'contributor', dueDate: '2030-01-01' } })
      expectStatus(created, 200)
      const requestId = created.data.id
      const before = await request('/api/portal/resources?projectId=project-a', { cookie: contributor })
      assert.ok(before.data.todos.some(item => item.id === requestId && item.kind === 'file'))

      // Exercise payloads larger than the former 10 MiB cap and verify the stored bytes survive download.
      const fileBytes = randomBytes(11 * 1024 * 1024)
      const form = new FormData()
      form.set('file', new Blob([fileBytes], { type: 'application/octet-stream' }), 'brief.bin')
      form.set('requestId', requestId)
      const uploaded = await fetch(`${baseUrl}/api/portal/files?projectId=project-a`, { method: 'POST', headers: { cookie: `mc_portal_session=${contributor}` }, body: form })
      const uploadBody = await uploaded.json()
      expectStatus({ status: uploaded.status, data: uploadBody }, 200, 'client file upload')
      assert.ok(uploadBody.id)

      const downloaded = await fetch(`${baseUrl}/api/portal/files/${uploadBody.id}`, { headers: { cookie: `mc_portal_session=${contributor}` } })
      assert.equal(downloaded.status, 200, `uploaded file download expected HTTP 200, got ${downloaded.status}`)
      const downloadedBytes = Buffer.from(await downloaded.arrayBuffer())
      assert.equal(downloadedBytes.length, fileBytes.length)
      assert.equal(hash(downloadedBytes), hash(fileBytes), 'downloaded file must match the uploaded bytes')
      const freshOutsider = await login('other@test.invalid', 'Portal-new-Password-2026!')
      const hiddenFromOtherOrganization = await fetch(`${baseUrl}/api/portal/files/${uploadBody.id}`, { headers: { cookie: `mc_portal_session=${freshOutsider}` } })
      assert.equal(hiddenFromOtherOrganization.status, 404, 'another organization cannot download the uploaded file')

      const requests = await request('/api/portal/files/requests?projectId=project-a', { cookie: admin })
      const fulfilled = requests.data.requests.find(item => item.id === requestId)
      assert.equal(fulfilled.status, 'fulfilled')
      assert.equal(fulfilled.uploadedBy, 'Contributeur test')
      assert.equal(fulfilled.fileName, 'brief.bin')
      const after = await request('/api/portal/resources?projectId=project-a', { cookie: contributor })
      assert.ok(!after.data.todos.some(item => item.id === requestId))
    })

    await test('file uploads enforce size, empty-file, role, organization, and request-conflict rules', async () => {
      const activeViewer = await login('viewer@test.invalid', 'Portal-viewer-Password-2026!')
      const postFile = async (cookie, projectId, bytes, filename = 'test.bin', requestId = '') => {
        const form = new FormData()
        form.set('file', new Blob([bytes], { type: 'application/octet-stream' }), filename)
        if (requestId) form.set('requestId', requestId)
        return fetch(`${baseUrl}/api/portal/files?projectId=${projectId}`, {
          method: 'POST', headers: { cookie: `mc_portal_session=${cookie}` }, body: form
        })
      }

      const initFileUpload = fileSize => request('/api/portal/uploads/init', {
        method: 'POST', cookie: contributor,
        body: { projectId: 'project-a', kind: 'file', fileName: 'size-test.bin', fileSize, clientKey: randomUUID() }
      })
      const multipartMax = 50 * 1024 * 1024
      const directMax = 250 * 1024 * 1024
      const multipart = await initFileUpload(multipartMax)
      expectStatus(multipart, 200, 'initialize a file at the local multipart limit')
      assert.equal(multipart.data.transport, 'multipart')
      for (const bytes of [multipartMax + 1, directMax]) {
        expectStatus(await initFileUpload(bytes), 503, 'require R2 for a file within the direct upload limit')
      }
      const overDirectLimit = await initFileUpload(directMax + 1)
      expectStatus(overDirectLimit, 413, 'reject a file one byte over the direct upload limit')
      assert.match(overDirectLimit.data.statusMessage, /250 Mo/)

      const tooLarge = await postFile(contributor, 'project-a', Buffer.alloc(50 * 1024 * 1024 + 1), 'over-limit.bin')
      assert.equal(tooLarge.status, 413, `file over 50 MiB should return 413, got ${tooLarge.status}`)
      const maxBytes = Buffer.alloc(50 * 1024 * 1024, 0x5a)
      const maxUploadResponse = await postFile(contributor, 'project-a', maxBytes, 'limite-épreuve.bin')
      const maxUpload = await maxUploadResponse.json()
      expectStatus({ status: maxUploadResponse.status, data: maxUpload }, 200, 'file exactly at 50 MiB limit')
      try {
        const maxDownload = await fetch(`${baseUrl}/api/portal/files/${maxUpload.id}`, { headers: { cookie: `mc_portal_session=${contributor}` } })
        assert.equal(maxDownload.status, 200, `50 MiB file download expected HTTP 200, got ${maxDownload.status}`)
        const maxDownloadedBytes = Buffer.from(await maxDownload.arrayBuffer())
        assert.equal(maxDownloadedBytes.length, maxBytes.length)
        assert.equal(hash(maxDownloadedBytes), hash(maxBytes), '50 MiB download must match the uploaded bytes')
        assert.match(maxDownload.headers.get('content-disposition') || '', /limite-%C3%A9preuve\.bin/i, 'download filename should preserve UTF-8')
      } finally {
        if (maxUpload.id) expectStatus(await request(`/api/portal/files/${maxUpload.id}`, { method: 'DELETE', cookie: admin }), 200, 'remove exact-limit test file')
      }
      const empty = await postFile(contributor, 'project-a', Buffer.alloc(0), 'empty.txt')
      assert.equal(empty.status, 400, `empty file should return 400, got ${empty.status}`)
      const reader = await postFile(activeViewer, 'project-a', Buffer.from('reader'), 'reader.txt')
      assert.equal(reader.status, 403, `viewer upload should return 403, got ${reader.status}`)
      const foreignProject = await postFile(contributor, 'project-b', Buffer.from('foreign'), 'foreign.txt')
      assert.equal(foreignProject.status, 404, `cross-organization upload should return 404, got ${foreignProject.status}`)

      const requested = await request('/api/portal/files/requests', {
        method: 'POST', cookie: admin,
        body: { projectId: 'project-a', title: 'Un seul fichier', description: '', responsibleId: 'contributor' }
      })
      expectStatus(requested, 200)
      const requestId = requested.data.id
      const race = await Promise.all([
        postFile(contributor, 'project-a', Buffer.from('first'), 'first.txt', requestId),
        postFile(contributor, 'project-a', Buffer.from('second'), 'second.txt', requestId)
      ])
      const statuses = race.map(response => response.status).sort((a, b) => a - b)
      assert.deepEqual(statuses, [200, 409], `only one upload may fulfill a request, got HTTP ${statuses.join(', ')}`)

      // Seed only the aggregate size to exercise quota rejection without storing a 500 MiB fixture.
      db.prepare(`INSERT INTO resources(id,project_id,kind,title,file_name,file_size,created_by)
        VALUES(?,?,?,?,?,?,?)`).run('quota-fixture', 'project-a', 'file', 'Quota fixture', 'quota.bin', 500 * 1024 * 1024, 'admin')
      try {
        const overQuota = await postFile(contributor, 'project-a', Buffer.from('x'), 'quota-test.txt')
        assert.equal(overQuota.status, 413, `project over 500 MiB quota should return 413, got ${overQuota.status}`)
      } finally {
        db.prepare('DELETE FROM resources WHERE id=?').run('quota-fixture')
      }
    })

    await test('notification preferences, read state, and reminder deduplication work', async () => {
      db.prepare("DELETE FROM portal_notifications WHERE user_id='decider'").run()
      db.prepare('INSERT INTO portal_notifications(id,user_id,project_id,kind,title,body,created_at,visible,email_status) VALUES(?,?,?,?,?,?,?,?,?)')
        .run('notification-a', 'decider', 'project-a', 'review', 'Validation requise', 'À examiner', new Date().toISOString(), 1, 'disabled')
      const before = await request('/api/portal/notifications', { cookie: decider })
      expectStatus(before, 200)
      assert.equal(before.data.unreadCount, 1)
      assert.equal(before.data.preferences.reminderDays, 3)
      expectStatus(await request('/api/portal/notifications/preferences', { method: 'PUT', cookie: decider, body: { inApp: true, email: false, reminderDays: 1 } }), 200)
      expectStatus(await request('/api/portal/notifications/preferences', { method: 'PUT', cookie: decider, body: { inApp: true, email: false, reminderDays: 31 } }), 400)
      expectStatus(await request('/api/portal/notifications', { method: 'PATCH', cookie: decider, body: { id: 'notification-a' } }), 200)
      const after = await request('/api/portal/notifications', { cookie: decider })
      assert.equal(after.data.unreadCount, 0)
      assert.deepEqual(after.data.preferences, { inApp: true, email: false, reminderDays: 1 })

      const reminderStep = await request('/api/portal/roadmap/steps', {
        method: 'POST', cookie: admin,
        body: { projectId: 'project-a', phaseId: 'legacy-milestones:project-a', title: 'Validation à relancer', status: 'planned', requiresValidation: true }
      })
      expectStatus(reminderStep, 200)
      const pendingReminder = await request(`/api/portal/roadmap/steps/${reminderStep.data.id}/validation`, {
        method: 'POST', cookie: admin, body: { description: 'Merci de valider le livrable.', dueDate: '2030-01-01' }
      })
      expectStatus(pendingReminder, 200)
      const roadmapTodos = await request('/api/portal/resources?projectId=project-a', { cookie: decider })
      expectStatus(roadmapTodos, 200)
      assert.ok(roadmapTodos.data.todos.some(item => item.kind === 'roadmap' && item.id === pendingReminder.data.id), 'pending roadmap validation appears as a client todo')
      const aged = new Date(Date.now() - 4 * 86400000).toISOString()
      await request('/api/portal/notifications/preferences', { method: 'PUT', cookie: decider, body: { inApp: true, email: false, reminderDays: 1 } })
      const headers = { authorization: 'Bearer portal-test-reminder-secret' }
      const tooSoon = await request('/api/portal/notifications/remind', { method: 'POST', headers, body: { projectId: 'project-a' } })
      expectStatus(tooSoon, 200)
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM portal_notifications WHERE user_id='decider' AND kind='reminder'").get().n, 0)
      db.prepare('UPDATE portal_roadmap_validations SET requested_at=? WHERE id=?').run(aged, pendingReminder.data.id)

      expectStatus(await request('/api/portal/notifications/preferences', { method: 'PUT', cookie: decider, body: { inApp: false, email: false, reminderDays: 1 } }), 200)
      const disabled = await request('/api/portal/notifications/remind', { method: 'POST', headers, body: { projectId: 'project-a' } })
      expectStatus(disabled, 200)
      assert.equal(disabled.data.queued, 0)
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM portal_notifications WHERE user_id='decider' AND kind='reminder'").get().n, 0)

      expectStatus(await request('/api/portal/notifications/preferences', { method: 'PUT', cookie: decider, body: { inApp: true, email: false, reminderDays: 1 } }), 200)

      const first = await request('/api/portal/notifications/remind', { method: 'POST', headers, body: { projectId: 'project-a' } })
      expectStatus(first, 200)
      assert.ok(first.data.queued >= 1)
      const reminderCount = db.prepare("SELECT COUNT(*) AS n FROM portal_notifications WHERE user_id='decider' AND kind='roadmap_reminder' AND dedupe_key LIKE ?").get(`reminder:roadmap:${pendingReminder.data.id}:%:decider`).n
      const reminder = db.prepare("SELECT title,body,email_status FROM portal_notifications WHERE user_id='decider' AND kind='roadmap_reminder' AND dedupe_key LIKE ?").get(`reminder:roadmap:${pendingReminder.data.id}:%:decider`)
      assert.ok(reminder)
      assert.equal(reminder.title, 'Action attendue : Validation à relancer')
      assert.ok(reminder.body.includes('projet Projet A') && reminder.body.includes('2030-01-01'))
      assert.equal(reminder.email_status, 'disabled')
      const second = await request('/api/portal/notifications/remind', { method: 'POST', headers, body: { projectId: 'project-a' } })
      expectStatus(second, 200)
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM portal_notifications WHERE user_id='decider' AND kind='roadmap_reminder' AND dedupe_key LIKE ?").get(`reminder:roadmap:${pendingReminder.data.id}:%:decider`).n, reminderCount)
      expectStatus(await request('/api/portal/notifications/remind', { method: 'POST', body: { projectId: 'project-a' } }), 401)
    })

    await test('mockup edits stay in the portal and only admins can prepare or send project email', async () => {
      const projectId = 'project-a', tab = 'mockup'
      const mockup = { projectId, kind: tab, title: 'Nouvelle interface', url: 'https://example.invalid/v1', status: 'pending' }
      const created = await request('/api/portal/resources', { method: 'POST', cookie: admin, body: mockup })
      expectStatus(created, 200)
      expectStatus(await request(`/api/portal/resources/${created.data.id}`, {
        method: 'PATCH', cookie: admin, body: { ...mockup, url: 'https://example.invalid/v2' }
      }), 200)
      const notices = db.prepare("SELECT visible,email_status FROM portal_notifications WHERE user_id='contributor' AND kind='mockup' AND title=?").all('Nouvelle maquette : Nouvelle interface')
      assert.equal(notices.length, 2)
      assert.ok(notices.every(row => row.visible === 1 && row.email_status === 'disabled'))

      const route = '/api/portal/notifications/project-email'
      const previewUrl = route + '?projectId=project-a&tab=mockup'
      expectStatus(await request(previewUrl), 401)
      expectStatus(await request(previewUrl, { cookie: decider }), 403)
      const preview = await request(previewUrl, { cookie: admin })
      expectStatus(preview, 200)
      const { subject, message, link, emailReady, recipients } = preview.data
      assert.equal(emailReady, false)
      assert.equal(link, baseUrl + '/portal?projectId=project-a&tab=mockup')
      assert.ok(!recipients.some(person => person.id === 'decider' || person.id === 'other-org'))
      const { id, email } = recipients.find(person => person.id === 'contributor')
      const body = { projectId, tab, subject, message, link, email, recipientId: id, requestId: randomUUID() }
      expectStatus(await request(route, { method: 'POST', cookie: decider, body }), 403)
      expectStatus(await request(route, { method: 'POST', cookie: admin, headers: { origin: 'https://other.invalid' }, body }), 403)
      expectStatus(await request(route, { method: 'POST', cookie: admin, body }), 503, 'transport disabled')
    })

    assert.ok(admin && outsider)
  } finally {
    db?.close()
    if (server && server.exitCode === null) {
      server.kill('SIGTERM')
      await Promise.race([new Promise(resolve => server.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))])
    }
    rmSync(work, { recursive: true, force: true })
  }
  console.log(`\n${passed} workflow assertions passed.`)
}

run().catch(error => {
  console.error(error?.stack || error)
  process.exitCode = 1
})
