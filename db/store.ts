import { env } from 'cloudflare:workers';
import { emptyInternshipResult, type RecordItem } from '@/lib/models';
type Row = {id:string;kind:RecordItem['kind'];company_id:string|null;payload:string;version:number;created_at:string;updated_at:string;deleted_at:string|null};
let initialization: Promise<unknown> | undefined;
export async function database() {
  const db = env.DB;
  if (!db) throw new Error('Database unavailable');
  if (!initialization) initialization = db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, kind TEXT NOT NULL, company_id TEXT, payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, CONSTRAINT records_kind CHECK(kind IN ('company','event','es')), CONSTRAINT records_parent CHECK((kind='company' AND company_id IS NULL) OR (kind IN ('event','es') AND company_id IS NOT NULL)))"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_records_owner_kind ON records(owner_id,kind)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_records_owner_company ON records(owner_id,company_id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS deleted_companies (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, version INTEGER NOT NULL, deleted_at TEXT NOT NULL)'),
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
  const companies=new Set(rows.filter(r=>r.kind==='company'&&!r.deletedAt).map(r=>r.id));
  return {records:rows.filter(r=>!r.deletedAt&&(r.kind==='company'||companies.has(r.companyId!))),archived:rows.filter(r=>r.kind==='company'&&r.deletedAt),archivedRecords:rows.filter(r=>!r.deletedAt&&r.kind!=='company'&&!companies.has(r.companyId!))};
}
