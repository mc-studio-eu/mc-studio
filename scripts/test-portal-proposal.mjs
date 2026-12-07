// Run with node scripts/test-portal-proposal.mjs. To reuse a local test server, set PORTAL_TEST_BASE and PORTAL_TEST_DB_PATH.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const work = mkdtempSync(join(tmpdir(), 'mc-proposal-')), dbPath = process.env.PORTAL_TEST_DB_PATH || join(work, 'portal.sqlite'), dotenvPath = join(work, 'empty.env')
const port = Number(process.env.PORTAL_TEST_PORT || 4197), base = process.env.PORTAL_TEST_BASE || `http://127.0.0.1:${port}`
if (process.env.PORTAL_TEST_BASE && (!process.env.PORTAL_TEST_DB_PATH || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname))) throw new Error('External-server mode requires a localhost URL and its explicit test database path.')
const prefix = `proposal-qa-${randomUUID()}-`, orgId = prefix + 'org', otherOrgId = prefix + 'other', projectId = prefix + 'project', otherProjectId = prefix + 'other-project'
writeFileSync(dotenvPath, '')
if (!process.env.PORTAL_TEST_BASE) {
 // /auth/me without a cookie does not initialize the schema.
 process.env.DATABASE_URL = ''; process.env.NUXT_DATABASE_URL = ''; process.env.NUXT_PORTAL_DB_PATH = dbPath; process.env.NODE_ENV = 'development'
 const { portalDb } = await import('../server/utils/portal-db.ts')
 const initial = await portalDb(); await initial.close()
}
const server = process.env.PORTAL_TEST_BASE ? null : spawn(process.execPath, ['node_modules/nuxt/bin/nuxt.mjs', 'dev', '--host', '127.0.0.1', '--port', String(port), '--dotenv', dotenvPath], {
 env: { ...process.env, DATABASE_URL: '', NUXT_DATABASE_URL: '', NUXT_PORTAL_DB_PATH: dbPath, PORTAL_EMAIL_DISABLED: '1', NUXT_RESEND_API_KEY: '', NODE_ENV: 'development', NUXT_PUBLIC_SITE_URL: base },
 stdio: process.env.PORTAL_TEST_DEBUG ? 'inherit' : 'ignore'
})
let db
async function request(path, user = 'admin', method = 'GET', body, headers = {}) {
 const response = await fetch(base + path, { method, signal: AbortSignal.timeout(45000), headers: { ...(user ? { cookie: `mc_portal_session=${prefix}${user}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
 const data = await response.json()
 return { status: response.status, data }
}
function expect(result, status) { assert.equal(result.status, status, JSON.stringify(result.data)); return result.data }
const figmaUrl = 'https://www.figma.com/design/ABC123/Proposition?node-id=4-2'
const { proposalFigmaUrls } = await import('../shared/portal-proposal.ts')
for (const invalid of [null, '', 'https://figma.com.evil.test/design/abc', 'https://www.figma.com@evil.test/design/abc', 'http://figma.com/design/abc', 'https://user@figma.com/design/abc', 'https://figma.com:444/design/abc', 'https://figma.com/community/file/abc', 'javascript:alert(1)', 'https://evil.test/design/abc']) assert.equal(proposalFigmaUrls(invalid), null)
for (const kind of ['file', 'design', 'proto', 'board', 'slides', 'deck']) {
 const parsed = proposalFigmaUrls(`https://figma.com/${kind}/ABC123/Proposition?node-id=4-2&scaling=contain`)
 assert.equal(new URL(parsed.embedUrl).hostname, 'embed.figma.com')
 assert.equal(new URL(parsed.embedUrl).searchParams.get('node-id'), '4-2')
 assert.equal(new URL(parsed.embedUrl).searchParams.get('embed-host'), 'mc-studio')
}
console.log('PASS strict Figma source allowlist and official embed URLs preserve document targeting')
const { portalSchema } = await import('../server/utils/portal-schema.ts')
const { portalProposalSchema, portalProposalLegacyMigration } = await import('../server/utils/portal-proposal-schema.ts')
const migrationDb = new DatabaseSync(':memory:')
try {
 migrationDb.exec('PRAGMA foreign_keys=ON'); migrationDb.exec(portalSchema)
 migrationDb.exec(`CREATE TABLE portal_project_proposals (project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, url TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_by TEXT REFERENCES users(id) ON DELETE SET NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
 migrationDb.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').run('migration-org', 'Legacy client')
 migrationDb.prepare('INSERT INTO users(id,email,name,password_hash,role) VALUES(?,?,?,?,?)').run('migration-admin', 'migration@example.test', 'Admin', 'unused', 'admin')
 migrationDb.prepare('INSERT INTO projects(id,organization_id,name) VALUES(?,?,?)').run('migration-project', 'migration-org', 'Legacy project')
 migrationDb.prepare('INSERT INTO portal_project_proposals(project_id,url,revision,updated_by,updated_at) VALUES(?,?,?,?,?)').run('migration-project', figmaUrl, 7, 'migration-admin', '2026-11-01T12:00:00.000Z')
 migrationDb.exec(portalProposalSchema); migrationDb.exec(portalProposalSchema)
 assert.equal(migrationDb.prepare('SELECT COUNT(*) AS n FROM portal_proposal_documents').get().n, 1)
 const migrated = migrationDb.prepare('SELECT * FROM portal_proposal_documents').get()
 assert.equal(migrated.id, 'legacy:migration-project'); assert.equal(migrated.title, 'Propal / Annexe'); assert.equal(migrated.url, figmaUrl); assert.equal(migrated.revision, 7)
 assert.equal(migrated.updated_at, '2026-11-01T12:00:00.000Z')
 migrationDb.prepare('UPDATE portal_proposal_documents SET title=?,revision=? WHERE id=?').run('Renamed document', 8, migrated.id)
 migrationDb.exec(portalProposalLegacyMigration)
 assert.equal(migrationDb.prepare('SELECT title FROM portal_proposal_documents').get().title, 'Renamed document')
 console.log('PASS legacy schema migration retains links, versions and dates without duplicates or overwriting edits')
} finally { migrationDb.close() }

try {
 const deadline = Date.now() + 90000
 while (true) {
  try { const response = await fetch(base + '/api/portal/auth/me', { signal: AbortSignal.timeout(5000) }); if (response.ok) break } catch {}
  if ((server && server.exitCode !== null) || Date.now() > deadline) throw new Error('Nuxt server failed to start')
  await new Promise(resolve => setTimeout(resolve, 300))
 }
 db = new DatabaseSync(dbPath); db.exec('PRAGMA foreign_keys=ON')
 db.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').run(orgId, 'Client test')
 db.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').run(otherOrgId, 'Autre client')
 for (const [id, role, org, memberRole] of [['admin','admin',null,null], ['client','client',orgId,'contributor'], ['viewer','client',orgId,'viewer'], ['other','client',otherOrgId,'contributor']]) {
  db.prepare('INSERT INTO users(id,email,name,password_hash,role,organization_id) VALUES(?,?,?,?,?,?)').run(`${prefix}${id}`, `${prefix}${id}@example.test`, id, 'unused', role, org)
  if (memberRole) db.prepare('INSERT INTO portal_members(user_id,member_role,suspended) VALUES(?,?,0)').run(`${prefix}${id}`, memberRole)
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(createHash('sha256').update(`${prefix}${id}`).digest('hex'), `${prefix}${id}`, '2099-01-01T00:00:00.000Z')
 }
 db.prepare('INSERT INTO projects(id,organization_id,name) VALUES(?,?,?)').run(projectId, orgId, 'Projet test')
 db.prepare('INSERT INTO projects(id,organization_id,name) VALUES(?,?,?)').run(otherProjectId, otherOrgId, 'Autre projet')
 const path = `/api/portal/proposal?projectId=${projectId}`
 const save = (user = 'admin', body = {}, headers = {}) => request('/api/portal/proposal', user, 'PUT', { projectId, url: figmaUrl, revision: 0, ...body }, headers)
 expect(await save('client'), 403); expect(await save('viewer'), 403); expect(await save(''), 401)
 expect(await save('admin', {}, { origin: 'https://foreign.example' }), 403)
 for (const url of ['https://evil.test/design/abc', 'http://figma.com/design/abc', 'https://figma.com.evil.test/design/abc', 'https://user@figma.com/design/abc']) expect(await save('admin', { url }), 400)
 expect(await save('admin', { revision: -1 }), 400)
 expect(await request('/api/portal/proposal', 'admin'), 400)
 expect(await request(path, 'other'), 404)
 expect(await request(path, ''), 401)
 assert.equal(expect(await request(path, 'client'), 200).proposal, null)
 assert.deepEqual(expect(await request(path, 'client'), 200).proposals, [])
 const proposal = expect(await save(), 200).proposal
 assert.equal(proposal.revision, 1)
 assert.equal(proposal.url, figmaUrl)
 for (const user of ['client','viewer']) {
  const result = expect(await request(path, user), 200)
  assert.deepEqual(result.proposal, proposal)
  assert.equal(result.canEdit, false)
 }
 assert.equal(expect(await request(path), 200).canEdit, true)
 assert.equal(expect(await request(`/api/portal/proposal?projectId=${otherProjectId}`), 200).proposal, null)
 expect(await save(), 409)
 const results = await Promise.all([save('admin', { revision: 1, url: figmaUrl + '&page-id=0-1' }), save('admin', { revision: 1, url: figmaUrl + '&page-id=0-2' })])
 assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
 assert.equal(expect(await request(path, 'client'), 200).proposal.revision, 2)

 const firstId = randomUUID(), secondId = randomUUID()
 const add = (id, title, body = {}, user = 'admin') => save(user, { id, title, ...body })
 for (const title of ['', '  ', 'a'.repeat(161), 'Line\nTitle']) expect(await add(firstId, title), 400)
 for (const id of ['', 'bad-id', null]) expect(await add(id, 'Proposition'), 400)
 expect(await add(firstId, 'Proposition', { revision: 1 }), 409)
 expect(await add(firstId, 'Proposition', {}, 'client'), 403)
 expect(await add(firstId, 'Proposition', {}, 'viewer'), 403)
 const first = expect(await add(firstId, '  Proposition commerciale  '), 200).proposal
 assert.equal(first.title, 'Proposition commerciale'); assert.equal(first.id, firstId)
 const second = expect(await add(secondId, 'Annexe technique', { url: figmaUrl + '&page-id=0-9' }), 200).proposal
 const listBefore = expect(await request(path, 'client'), 200).proposals
 assert.equal(listBefore.length, 3)
 assert.equal(expect(await request(path, 'client'), 200).proposal.id, proposal.id)
 assert.deepEqual(listBefore.map(row => row.title), ['Propal / Annexe', 'Proposition commerciale', 'Annexe technique'])
 assert.deepEqual(expect(await request(path, 'viewer'), 200).proposals, listBefore)
 expect(await add(firstId, 'Collision inter-projets', { projectId: otherProjectId }), 409)
 expect(await add(firstId, 'Collision inter-projets', { projectId: otherProjectId, revision: first.revision }), 409)
 const revised = expect(await add(firstId, 'Proposition 2027', { revision: first.revision, url: figmaUrl + '&page-id=0-3' }), 200).proposal
 assert.equal(revised.revision, 2)
 expect(await add(firstId, 'Modification périmée', { revision: first.revision }), 409)
 const listAfter = expect(await request(path, 'client'), 200).proposals
 assert.deepEqual(listAfter.map(row => row.id), listBefore.map(row => row.id))
 assert.deepEqual(listAfter.find(row => row.id === secondId), second)
 assert.deepEqual(listAfter.find(row => row.id === firstId), revised)
 assert.equal(expect(await request(`/api/portal/proposal?projectId=${otherProjectId}`), 200).proposals.length, 0)
 const explicitLegacy = expect(await add(proposal.id, 'Proposition initiale', { revision: 2 }), 200).proposal
 assert.equal(explicitLegacy.id, proposal.id); assert.equal(explicitLegacy.revision, 3)
 const legacySaved = expect(await save('admin', { revision: 3 }), 200).proposal
 assert.equal(legacySaved.id, proposal.id); assert.equal(legacySaved.title, 'Proposition initiale')
 assert.equal(expect(await request(path, 'client'), 200).proposals.length, 3)
 console.log('PASS multiple titled documents, strict IDs/titles, stable order, independent revisions and legacy API compatibility')
 const overviewBefore = expect(await request(`/api/portal/resources?projectId=${projectId}`, 'client'), 200)
 assert.equal(overviewBefore.proposals.length, 3)
 assert.equal(overviewBefore.proposals.find(row => row.id === firstId).title, revised.title)
 const share = (user = 'admin', body = {}, headers = {}) => request('/api/portal/proposal/share', user, 'POST', { projectId, id: firstId, ...body }, headers)
 expect(await share(''), 401); expect(await share('client'), 403); expect(await share('viewer'), 403)
 expect(await share('admin', {}, { origin: 'https://foreign.example' }), 403)
 expect(await share('admin', { projectId: otherProjectId }), 404)
 expect(await share('admin', { id: randomUUID() }), 404)
 const shareUrl = new URL(expect(await share(), 200).url)
 assert.equal(shareUrl.origin, base); assert.match(shareUrl.pathname, /^\/portal\/propal\/[\w-]{43}$/)
 assert.equal(expect(await share(), 200).url, shareUrl.href)
 const token = shareUrl.pathname.split('/').pop()
 const publicPath = `/api/portal/proposal/public/${token}`
 assert.deepEqual(expect(await request(publicPath, ''), 200), { title: revised.title, url: revised.url })
 expect(await request('/api/portal/proposal/public/invalid', ''), 404)
 expect(await request(`/api/portal/proposal/public/${'a'.repeat(43)}`, ''), 404)
 console.log('PASS share authorization, stable URL, anonymous document access and project isolation')
 const withdraw = (document, user = 'admin', body = {}, headers = {}) => request('/api/portal/proposal', user, 'DELETE', { projectId, id: document.id, revision: document.revision, ...body }, headers)
 expect(await withdraw(revised, 'client'), 403); expect(await withdraw(revised, 'viewer'), 403); expect(await withdraw(revised, ''), 401)
 expect(await withdraw(revised, 'admin', {}, { origin: 'https://foreign.example' }), 403)
 expect(await withdraw(revised, 'admin', { projectId: otherProjectId }), 404)
 expect(await withdraw(revised, 'admin', { revision: 1 }), 409)
 expect(await withdraw(revised), 200); expect(await withdraw(revised), 200)
 expect(await request(publicPath, ''), 404); expect(await share(), 404)
 assert.ok(db.prepare('SELECT id FROM portal_proposal_documents WHERE id=?').get(firstId), 'withdrawal retains the original document')
 assert.ok(!expect(await request(path, 'client'), 200).proposals.some(row => row.id === firstId))
 assert.ok(!expect(await request(`/api/portal/resources?projectId=${projectId}`, 'client'), 200).proposals.some(row => row.id === firstId))
 expect(await add(firstId, 'Resurrection', { revision: revised.revision }), 409)
 db.prepare('INSERT INTO portal_project_proposals(project_id,url,revision,updated_by) VALUES(?,?,?,?)').run(projectId, figmaUrl, 1, prefix + 'admin')
 expect(await withdraw(legacySaved), 200)
 db.exec(portalProposalSchema)
 assert.ok(db.prepare('SELECT url FROM portal_project_proposals WHERE project_id=?').get(projectId), 'legacy link retained')
 assert.ok(!expect(await request(path, 'client'), 200).proposals.some(row => row.id === legacySaved.id), 'migration cannot restore a withdrawn legacy document')
 assert.deepEqual(expect(await request(path, 'client'), 200).proposals.map(row => row.id), [secondId])
 console.log('PASS overview documents, guarded individual withdrawal, invalidation, preserved originals and migration anti-resurrection')
 console.log('PASS admin write/read, client and viewer read-only, CSRF, project isolation and conflicting edits')
 db.prepare('DELETE FROM projects WHERE id=?').run(projectId)
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM portal_proposal_documents WHERE project_id=?').get(projectId).n, 0)
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM portal_project_proposals WHERE project_id=?').get(projectId).n, 0)
 console.log('PASS proposal deletion cascades with its project')
} finally {
 if (db) { db.prepare('DELETE FROM organizations WHERE id IN (?,?)').run(orgId, otherOrgId); db.prepare('DELETE FROM users WHERE id IN (?,?,?,?)').run(...['admin','client','viewer','other'].map(id => prefix + id)); db.close() }
 if (server) { server.kill('SIGTERM')
 await Promise.race([new Promise(resolve => server.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))])
 if (server.exitCode === null) server.kill('SIGKILL') }
 rmSync(work, { recursive: true, force: true })
}
