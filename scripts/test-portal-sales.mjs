#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { salesReport, shiftMonth } from '../shared/portal-sales-report.ts'

// Always use a new temporary SQLite database, with cloud credentials disabled.
const work = mkdtempSync(join(tmpdir(), 'mc-sales-'))
Object.assign(process.env, {
  NODE_ENV: 'development', DATABASE_URL: '', NUXT_DATABASE_URL: '',
  NUXT_PORTAL_DB_PATH: join(work, 'portal.sqlite')
})
const { portalDb } = await import('../server/utils/portal-db.ts')
const { salesSnapshot } = await import('../server/utils/portal-sales.ts')
let db
try {
  db = await portalDb()
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  await run('INSERT INTO organizations(id,name) VALUES(?,?)', 'org', 'Société test')
  await run('INSERT INTO users(id,email,name,password_hash,role) VALUES(?,?,?,?,?)', 'admin', 'admin@example.test', 'Admin', 'unused', 'admin')
  await run('INSERT INTO projects(id,organization_id,name) VALUES(?,?,?)', 'project', 'org', 'Projet test')

  const quote = async (id, createdAt, amountCents, extra = {}) => {
    const { documentKind = 'quote', expiresAt = '2027-02-01', signedAt, state } = extra
    const snapshot = { title: id, clientName: 'Société test', amountCents, expiresAt }
    if (documentKind !== undefined && documentKind !== null) snapshot.documentKind = documentKind
    await run('INSERT INTO portal_quotes(id,project_id,reference,snapshot,document_hash,signer_email,issued_by,created_at) VALUES(?,?,?,?,?,?,?,?)',
      id, 'project', id, JSON.stringify(snapshot), 'hash', 'client@example.test', 'admin', createdAt)
    if (signedAt) await run('INSERT INTO portal_quote_signatures(quote_id,user_id,signer_name,signer_email,signer_capacity,document_hash,consent_text,signed_at) VALUES(?,?,?,?,?,?,?,?)',
      id, 'admin', 'Client', 'client@example.test', 'Direction', 'hash', 'Accord', signedAt)
    if (state === 'withdrawn') await run('INSERT INTO portal_quote_withdrawals(quote_id,withdrawn_by,withdrawn_at) VALUES(?,?,?)', id, 'admin', createdAt)
    if (state === 'deleted') await run('INSERT INTO portal_quote_deletions(quote_id,deleted_by,deleted_at,document_hash) VALUES(?,?,?,?)', id, 'admin', createdAt, 'hash')
  }
  await quote('legacy', '2026-11-30T23:30:00Z', 10001, { documentKind: null, signedAt: '2026-12-02T10:00:00Z', expiresAt: '2026-12-01' })
  await quote('open', '2026-12-12T10:00:00Z', 20002)
  await quote('invoice', '2026-12-12T10:00:00Z', 900000, { documentKind: 'invoice' })
  await quote('expired', '2026-12-12T10:00:00Z', 800000, { expiresAt: '2026-12-15' })
  await quote('withdrawn', '2026-12-12T10:00:00Z', 700000, { state: 'withdrawn' })
  await quote('deleted', '2026-12-12T10:00:00Z', 600000, { state: 'deleted' })
  // One logical CRM quote has a signed revision followed by an unsigned revision.
  await run('INSERT INTO portal_crm_contacts(id,name,company,created_at,updated_at) VALUES(?,?,?,?,?)', 'contact', 'Contact test', 'Société test', '2026-11-30 23:30:00', '2026-12-01')
  await run('INSERT INTO portal_crm_contacts(id,name,created_at,updated_at,archived_at) VALUES(?,?,?,?,?)', 'archived', 'Archivé', '2026-12-01', '2026-12-01', '2026-12-02')
  // readQuotes uses UTC for validity, even when Paris has moved to the next day.
  await quote('valid-utc', '2026-12-12T10:00:00Z', 111, { expiresAt: '2026-12-16' })
  const opportunity = async (id, stage) => run(
    'INSERT INTO portal_crm_opportunities(id,contact_id,title,source,amount_cents,stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    id, 'contact', id, 'Test', 12345, stage, '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z')
  await opportunity('won', 'won')
  await opportunity('lost', 'lost')
  await opportunity('active', 'proposal')
  for (const [index, day] of ['2026-11-30T23:30:00Z', '2026-12-03'].entries()) {
    await run('INSERT INTO portal_contact_submissions(id,contact_id,created_at) VALUES(?,?,?)', 'request-' + index, 'contact', day)
  }
  await run('INSERT INTO portal_crm_contacts(id,name,created_at,updated_at) VALUES(?,?,?,?)', 'manual', 'Saisie manuelle', '2026-12-01', '2026-12-01')
  const document = async (id, op, kind) => run('INSERT INTO portal_crm_documents(id,opportunity_id,kind,created_at) VALUES(?,?,?,?)', id, op, kind, '2026-12-01')
  const version = async (id, doc, n, amount, date) => run(
    'INSERT INTO portal_crm_document_versions(id,document_id,version,title,scope,exclusions,schedule,amount_cents,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    id, doc, n, id, '', '', '', amount, date)
  await document('crm-signed', 'won', 'quote')
  await version('v1', 'crm-signed', 1, 30003, '2026-12-10T10:00:00Z')
  await version('v2', 'crm-signed', 2, 40004, '2026-12-11T10:00:00Z')
  await version('v3', 'crm-signed', 3, 50005, '2026-12-12T10:00:00Z')
  for (const id of ['v1', 'v2']) await run(
    'INSERT INTO portal_crm_signatures(version_id,signer,signed_on,evidence,recorded_at) VALUES(?,?,?,?,?)',
    id, 'Client', '2026-12-14', 'Preuve test', '2026-12-14')
  await document('crm-open', 'active', 'quote')
  await version('open-v1', 'crm-open', 1, 100000, '2026-12-01T10:00:00Z')
  await version('open-v2', 'crm-open', 2, 60006, '2026-12-15T10:00:00Z')
  await document('contract', 'active', 'contract')
  await version('contract-v1', 'contract', 1, 900000, '2026-12-15T10:00:00Z')
  await document('lost-quote', 'lost', 'quote')
  await version('lost-v1', 'lost-quote', 1, 900000, '2026-12-15T10:00:00Z')

  // Paris is already on 17 December at 23:30 UTC.
  const snapshot = await salesSnapshot(db, new Date('2026-12-16T23:30:00Z'))
  assert.equal(snapshot.today, '2026-12-17')
  assert.deepEqual(snapshot.quotes.map(q => q.id).sort(), ['crm-open', 'crm-signed', 'legacy', 'open', 'valid-utc'])
  assert.deepEqual(snapshot.contacts, [{ id: 'contact', createdOn: '2026-12-03' }, { id: 'contact', createdOn: '2026-12-01' }])
  const legacy = snapshot.quotes.find(q => q.id === 'legacy')
  assert.equal(legacy.issuedOn, '2026-12-01')
  assert.equal(legacy.signedOn, '2026-12-02')
  const signed = snapshot.quotes.find(q => q.id === 'crm-signed')
  assert.equal(signed.amountCents, 40004)
  assert.equal(signed.title, 'v2')
  assert.equal(signed.versionId, 'v2')
  assert.equal(signed.signedOn, '2026-12-14')
  assert.equal(snapshot.quotes.find(q => q.id === 'crm-open').amountCents, 60006)
  assert.equal(snapshot.opportunities.length, 3)

  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  const report = salesReport(snapshot, '2027-01', 3)
  assert.deepEqual(report.months, [
    { month: '2026-11', signedCents: 0, openCents: 0 },
    { month: '2026-12', signedCents: 50005, openCents: 80119 },
    { month: '2027-01', signedCents: 0, openCents: 0 }
  ])
  assert.equal(report.signedCount, 2)
  assert.equal(report.openCount, 3)
  assert.equal(report.rate, 40)
  assert.equal(report.signedCents, 50005)
  assert.equal(report.openCents, 80119)
  assert.equal(report.contacts, 1)
  assert.equal(report.submissions, 2)
  assert.equal(report.opportunities.length, 3)
  const empty = salesReport(snapshot, '2025-01', 1)
  assert.equal(empty.rate, null)
  assert.equal(empty.signedCount, 0)
  assert.equal(empty.contacts, 0)
  // A later signature belongs to the original issue month, and contacts
  // follow their creation month rather than the signature month.
  const crossMonth = salesReport({
    ...snapshot,
    quotes: [{ ...legacy, issuedOn: '2026-12-31', signedOn: '2027-01-03' }],
    contacts: [{ id: 'a', createdOn: '2026-12-31' }, { id: 'b', createdOn: '2027-01-01' }]
  }, '2027-01', 1)
  assert.equal(crossMonth.signedCount, 0)
  assert.equal(crossMonth.rate, null)
  assert.equal(crossMonth.contacts, 1)
  const openQuotes = snapshot.quotes.filter(q => !q.signedOn)
  const rounded = salesReport({ ...snapshot, quotes: [signed, ...openQuotes.slice(0, 2)] }, '2026-12', 1)
  assert.equal(rounded.rate, 33)
  const roundedUp = salesReport({ ...snapshot, quotes: [signed, legacy, openQuotes[0]] }, '2026-12', 1)
  assert.equal(roundedUp.rate, 67)

  // Execute the actual Nuxt handler with synthetic dependencies. Verify auth
  // completes before opening the database, and failures never read a snapshot.
  const source = readFileSync(new URL('../server/api/portal/admin/sales.get.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  let allowed = false
  const calls = []
  const dependencies = {
    '../../../utils/portal-auth': { requirePortalUser: async (event, role) => {
      calls.push(['auth', role, event])
      if (!allowed) throw new Error('Forbidden fixture')
    } },
    '../../../utils/portal-db': { portalDb: async () => { calls.push(['db']); return db } },
    '../../../utils/portal-sales': { salesSnapshot: async value => { calls.push(['snapshot']); assert.equal(value, db); return snapshot } }
  }
  const module = { exports: {} }
  runInNewContext(compiled, {
    module, exports: module.exports,
    require: name => { assert.ok(name in dependencies, name); return dependencies[name] },
    defineEventHandler: handler => handler
  })
  const handler = module.exports.default
  await assert.rejects(handler('anonymous'), /Forbidden fixture/)
  assert.deepEqual(calls, [['auth', 'admin', 'anonymous']])
  calls.length = 0
  allowed = true
  assert.equal(await handler('admin'), snapshot)
  assert.deepEqual(calls, [['auth', 'admin', 'admin'], ['db'], ['snapshot']])
  console.log('PASS ventes : devis et versions, exclusions, dates Paris, rapport et accès admin')
} finally {
  if (db) await db.close()
  rmSync(work, { recursive: true, force: true })
}
