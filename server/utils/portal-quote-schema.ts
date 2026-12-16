export const portalQuoteSchema = `
CREATE TABLE IF NOT EXISTS portal_quotes (
 id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 reference TEXT NOT NULL UNIQUE,
 snapshot TEXT NOT NULL,
 document_hash TEXT NOT NULL,
 signer_email TEXT NOT NULL,
 issued_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_quotes_project_idx ON portal_quotes(project_id);
CREATE TABLE IF NOT EXISTS portal_quote_links (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quotes(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 token_hash TEXT NOT NULL UNIQUE,
 document_hash TEXT NOT NULL,
 expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_quote_signatures (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quotes(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 signer_name TEXT NOT NULL,
 signer_email TEXT NOT NULL,
 signer_capacity TEXT NOT NULL,
 document_hash TEXT NOT NULL,
 consent_text TEXT NOT NULL,
 signed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_quote_drawings (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quote_signatures(quote_id),
 strokes TEXT NOT NULL
);
-- Independent of user preferences: the studio receives one operational receipt.
-- The outbox row commits atomically with the signature; transport never holds its transaction.
CREATE TABLE IF NOT EXISTS portal_quote_signed_emails (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quote_signatures(quote_id),
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed_terminal','delivery_unknown')),
 attempts INTEGER NOT NULL DEFAULT 0,
 first_attempt_at TEXT,
 next_at TEXT NOT NULL,
 claim_token TEXT,
 mail_from TEXT,
 mail_subject TEXT,
 mail_text TEXT,
 sent_at TEXT,
 last_error TEXT
);
CREATE INDEX IF NOT EXISTS portal_quote_signed_emails_due_idx ON portal_quote_signed_emails(state,next_at);
CREATE TABLE IF NOT EXISTS portal_quote_withdrawals (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quotes(id),
 withdrawn_by TEXT NOT NULL REFERENCES users(id),
 withdrawn_at TEXT NOT NULL
);
-- A deletion hides an unsigned quote without removing its retained document evidence.
CREATE TABLE IF NOT EXISTS portal_quote_deletions (
 quote_id TEXT PRIMARY KEY REFERENCES portal_quotes(id),
 deleted_by TEXT NOT NULL REFERENCES users(id),
 deleted_at TEXT NOT NULL,
 document_hash TEXT NOT NULL
);
-- The exact printable bytes are queued in the quote transaction, before R2 I/O.
-- Keep receipts separate from portal_objects: file cleanup must never delete evidence.
CREATE TABLE IF NOT EXISTS portal_quote_archives (
 quote_id TEXT NOT NULL REFERENCES portal_quotes(id),
 phase TEXT NOT NULL CHECK(phase IN ('issued','signed')),
 organization_id TEXT NOT NULL,
 project_id TEXT NOT NULL,
 object_key TEXT NOT NULL UNIQUE,
 html TEXT NOT NULL,
 content_hash TEXT NOT NULL,
 byte_size BIGINT NOT NULL CHECK(byte_size>0),
 created_at TEXT NOT NULL,
 reserved_at TEXT,
 stored_at TEXT,
 attempt_token TEXT,
 lease_until TEXT,
 last_error TEXT,
 PRIMARY KEY(quote_id,phase)
);
`
