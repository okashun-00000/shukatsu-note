import { env } from 'cloudflare:workers';
import { emptyInternshipResult, type AnswerItem, type RecordItem } from '@/lib/models';
import type { MailCandidate, MailSource } from '@/lib/mail-sync';
type Row = {id:string;kind:RecordItem['kind'];company_id:string|null;payload:string;version:number;created_at:string;updated_at:string;deleted_at:string|null};
type AnswerRow={id:string;payload:string;version:number;created_at:string;updated_at:string};
export function answer(row:AnswerRow):AnswerItem {return {id:row.id,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at,data:JSON.parse(row.payload)};}
let initialization: Promise<unknown> | undefined;
export async function database() {
  const db = env.DB;
  if (!db) throw new Error('Database unavailable');
  if (!initialization) initialization = db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, kind TEXT NOT NULL, company_id TEXT, payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, CONSTRAINT records_kind CHECK(kind IN ('company','event','es')), CONSTRAINT records_parent CHECK((kind='company' AND company_id IS NULL) OR (kind IN ('event','es') AND company_id IS NOT NULL)))"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_records_owner_kind ON records(owner_id,kind)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_records_owner_company ON records(owner_id,company_id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS deleted_companies (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, version INTEGER NOT NULL, deleted_at TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS mail_sync_accounts (owner_id TEXT PRIMARY KEY NOT NULL, mailbox_id TEXT NOT NULL, mailbox_email TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_checked TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS mail_imports (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, mailbox_id TEXT NOT NULL, event_key TEXT NOT NULL, event_id TEXT, company_id TEXT, company_key TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL, applied_version INTEGER NOT NULL, updated_at TEXT NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_mail_imports_owner ON mail_imports(owner_id,mailbox_id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS mail_aliases (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, import_id TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS answers (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_answers_owner ON answers(owner_id)'),
  ]).catch(error=>{initialization=undefined;throw error;});
  await initialization;
  return db;
}
export function record(row:Row):RecordItem {
  const data=JSON.parse(row.payload);
  // Older records remain unchanged in storage until the user saves them.
  if(row.kind==='company'&&data.applicationType===undefined)data.applicationType='未設定';
  if(row.kind==='company'&&data.internship===undefined)data.internship=emptyInternshipResult();
  return {id:row.id,kind:row.kind,companyId:row.company_id,data,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at,deletedAt:row.deleted_at};
}
export async function readRecord(ownerId:string,id:string) {const db=await database();const row=await db.prepare('SELECT * FROM records WHERE owner_id=? AND id=?').bind(ownerId,id).first<Row>();return row?record(row):null;}
export async function readWorkspace(ownerId:string) {
  const db=await database();
  const {results}=await db.prepare('SELECT * FROM records WHERE owner_id=? ORDER BY updated_at DESC').bind(ownerId).all<Row>();
  const rows=results.map(record);
  const {results:imports}=await db.prepare('SELECT id,event_id,payload,state FROM mail_imports WHERE owner_id=? AND state IN (?,?)').bind(ownerId,'imported','review').all<{id:string;event_id:string|null;payload:string;state:string}>();
  const imported=imports.map(row=>{const p=JSON.parse(row.payload) as MailCandidate;const source:MailSource={id:row.id,kind:p.kind,subject:p.subject,sender:p.sender,receivedAt:p.receivedAt,sourceUrl:p.sourceUrl,state:row.state,reason:p.reason};return {eventId:row.event_id,source,companyName:p.company.name,title:p.event?.title||p.subject};});
  const sourceMap=new Map(imported.map(r=>[r.eventId,r.source]));for(const row of rows){const source=sourceMap.get(row.id);if(source)row.source=source;}
  const account=await db.prepare('SELECT enabled,mailbox_email,last_checked FROM mail_sync_accounts WHERE owner_id=?').bind(ownerId).first<{enabled:number;mailbox_email:string;last_checked:string|null}>();
  const {results:answerRows}=await db.prepare('SELECT * FROM answers WHERE owner_id=? ORDER BY updated_at DESC').bind(ownerId).all<AnswerRow>();
  const companies=new Set(rows.filter(r=>r.kind==='company'&&!r.deletedAt).map(r=>r.id));
  return {records:rows.filter(r=>!r.deletedAt&&(r.kind==='company'||companies.has(r.companyId!))),archived:rows.filter(r=>r.kind==='company'&&r.deletedAt),archivedRecords:rows.filter(r=>!r.deletedAt&&r.kind!=='company'&&!companies.has(r.companyId!)),mailSync:account?{enabled:!!account.enabled,mailboxEmail:account.mailbox_email,lastChecked:account.last_checked}:undefined,answers:answerRows.map(answer),mailReview:imported.filter(r=>r.source.state==='review'&&!r.eventId).map(r=>({...r.source,companyName:r.companyName,title:r.title}))};
}
