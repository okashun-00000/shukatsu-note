// Converts a 「データを書き出す」 JSON export into SQL for the Worker's D1 database.
// Usage: node scripts/import-export.mjs <export.json> <owner-email> > import.sql
//        npx wrangler d1 execute shukatsu-note --remote --file import.sql
import { readFileSync } from 'node:fs';

const [file, email] = process.argv.slice(2);
if (!file || !email) {
  console.error('Usage: node scripts/import-export.mjs <export.json> <owner-email>');
  process.exit(1);
}
const owner = email.trim().toLowerCase();
const data = JSON.parse(readFileSync(file, 'utf8'));
const rows = [...(data.records ?? []), ...(data.archived ?? []), ...(data.archivedRecords ?? [])];
const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

// Matches the schema created by db/store.ts so the import works before the first page load.
console.log("CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, kind TEXT NOT NULL, company_id TEXT, payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, CONSTRAINT records_kind CHECK(kind IN ('company','event','es')), CONSTRAINT records_parent CHECK((kind='company' AND company_id IS NULL) OR (kind IN ('event','es') AND company_id IS NOT NULL)));");
console.log('CREATE TABLE IF NOT EXISTS mail_sync_accounts (owner_id TEXT PRIMARY KEY NOT NULL, mailbox_id TEXT NOT NULL, mailbox_email TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_checked TEXT);');
const seen = new Set();
for (const r of rows) {
  if (seen.has(r.id)) continue;
  seen.add(r.id);
  console.log(`INSERT OR IGNORE INTO records (id,owner_id,kind,company_id,payload,version,created_at,updated_at,deleted_at) VALUES (${[r.id, owner, r.kind, r.companyId, JSON.stringify(r.data), r.version, r.createdAt, r.updatedAt, r.deletedAt].map((v, i) => (i === 5 ? Number(v) : q(v))).join(',')});`);
}
// The export omits the Gmail profile ID; MAIL_SYNC_MAILBOX_ID supplies it.
const mailboxId = process.env.MAIL_SYNC_MAILBOX_ID;
if (data.mailSync && mailboxId) {
  console.log(`INSERT OR IGNORE INTO mail_sync_accounts (owner_id,mailbox_id,mailbox_email,enabled,last_checked) VALUES (${q(owner)},${q(mailboxId)},${q(data.mailSync.mailboxEmail)},${data.mailSync.enabled ? 1 : 0},${q(data.mailSync.lastChecked)});`);
}
console.error(`${seen.size} records for ${owner}`);
