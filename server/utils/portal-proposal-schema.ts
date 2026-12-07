export const portalProposalLegacyMigration = `
INSERT INTO portal_proposal_documents(id,project_id,title,url,revision,updated_by,created_at,updated_at)
 SELECT 'legacy:' || project_id,project_id,'Propal / Annexe',url,revision,updated_by,updated_at,updated_at
 FROM portal_project_proposals WHERE 1=1
 ON CONFLICT(id) DO NOTHING
`

export const portalProposalSchema = `
CREATE TABLE IF NOT EXISTS portal_project_proposals (
 project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 url TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS portal_proposal_documents (
 id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 url TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS portal_proposal_documents_project_idx ON portal_proposal_documents(project_id);
CREATE TABLE IF NOT EXISTS portal_proposal_withdrawals (
 document_id TEXT PRIMARY KEY REFERENCES portal_proposal_documents(id) ON DELETE CASCADE,
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 removed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
 removed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_proposal_links (
 document_id TEXT PRIMARY KEY REFERENCES portal_proposal_documents(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
${portalProposalLegacyMigration};
`
