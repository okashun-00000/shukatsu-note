import { z } from 'zod';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { database, readRecord, readWorkspace } from '@/db/store';
import { schemas, type Company } from '@/lib/models';
export const dynamic='force-dynamic';
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
export async function GET() {
  const user=await getChatGPTUser();
  if (!user) return respond({error:'ログインが必要です。'},401);
  try {return respond(await readWorkspace(user.userId));}
  catch {return respond({error:'データを読み込めませんでした。時間をおいて再試行してください。'},503);}
}
const envelope=z.object({action:z.enum(['save','delete','restore','purge']),id:z.string().uuid(),version:z.number().int().nonnegative(),kind:z.enum(['company','event','es']),companyId:z.string().uuid().nullable(),data:z.unknown().optional()}).strict();
export async function POST(request:Request) {
  const user=await getChatGPTUser();
  if (!user) return respond({error:'ログインの有効期限が切れました。ログインし直してください。'},401);
  const origin=request.headers.get('origin');
  if (origin && origin!==new URL(request.url).origin) return respond({error:'送信元を確認できませんでした。'},403);
  if (!request.headers.get('content-type')?.includes('application/json')) return respond({error:'JSON形式が必要です。'},415);
  try {
    if (Number(request.headers.get('content-length')||0)>256000) return respond({error:'入力内容が大きすぎます。ESを分けて保存してください。'},413);
    const raw=await request.text();
    if (new TextEncoder().encode(raw).length>256000) return respond({error:'入力内容が大きすぎます。ESを分けて保存してください。'},413);
    let json:unknown;try{json=JSON.parse(raw);}catch{return respond({error:'入力形式を確認してください。'},400);}
    const parsed=envelope.safeParse(json);
    if (!parsed.success) return respond({error:'入力形式を確認してください。'},400);
    const input=parsed.data;
    const db=await database();
    const now=new Date().toISOString();
    const conflict=async()=>{const current=await readRecord(user.userId,input.id);return respond({error:current?'別の端末で更新されています。最新の内容を確認してください。':'このデータは見つからないか、企業がアーカイブされています。',current},current?409:404);};
    if(input.action==='purge') {
      if(input.kind!=='company'||input.companyId!==null||input.version===0)return respond({error:'削除する企業を確認してください。'},400);
      // Every statement uses the same owner/version guard. D1 batch executes atomically.
      const guard="SELECT 1 FROM records AS parent WHERE parent.id=? AND parent.owner_id=? AND parent.kind='company' AND parent.version=?";
      const results=await db.batch([
        db.prepare("INSERT INTO deleted_companies(id,owner_id,version,deleted_at) SELECT id,owner_id,version,? FROM records WHERE id=? AND owner_id=? AND kind='company' AND version=? ON CONFLICT(id) DO NOTHING").bind(now,input.id,user.userId,input.version),
        db.prepare(`UPDATE mail_imports SET state='ignored',event_key=id,payload=json_object('fingerprint',json_extract(payload,'$.fingerprint')),updated_at=? WHERE owner_id=? AND company_id=? AND EXISTS(${guard})`).bind(now,user.userId,input.id,input.id,user.userId,input.version),
        db.prepare(`DELETE FROM records WHERE owner_id=? AND company_id=? AND EXISTS(${guard})`).bind(user.userId,input.id,input.id,user.userId,input.version),
        db.prepare("DELETE FROM records WHERE id=? AND owner_id=? AND kind='company' AND version=?").bind(input.id,user.userId,input.version),
      ]);
      if(!results[3].meta.changes) {
        const removed=await db.prepare('SELECT id FROM deleted_companies WHERE id=? AND owner_id=? AND version=?').bind(input.id,user.userId,input.version).first();
        if(!removed)return conflict();
      }
      return respond({deletedId:input.id});
    }
    if (input.action==='save') {
      const valid=schemas[input.kind].safeParse(input.data);
      if (!valid.success) return respond({error:valid.error.issues[0]?.message||'入力内容を確認してください。'},400);
      if ((input.kind==='company')!==(input.companyId===null)) return respond({error:'企業を選択してください。'},400);
      // Pages opened before new fields existed must not clear their saved values.
      if(input.kind==='company'&&input.version>0&&input.data&&typeof input.data==='object'&&(!('applicationType' in input.data)||!('internship' in input.data))) {
        const current=await readRecord(user.userId,input.id);
        if(current?.kind==='company') {
          if(!('applicationType' in input.data))(valid.data as Company).applicationType=(current.data as Company).applicationType;
          if(!('internship' in input.data))(valid.data as Company).internship=(current.data as Company).internship;
        }
      }
      const payload=JSON.stringify(valid.data);
      const parent="(?='company' OR EXISTS(SELECT 1 FROM records AS parent WHERE parent.id=? AND parent.owner_id=? AND parent.kind='company' AND parent.deleted_at IS NULL))";
      let result;
      if (input.version===0) {
        result=await db.prepare(`INSERT INTO records (id,owner_id,kind,company_id,payload,version,created_at,updated_at) SELECT ?,?,?,?,?,1,?,? WHERE ${parent} AND NOT EXISTS(SELECT 1 FROM deleted_companies WHERE id=?) ON CONFLICT(id) DO NOTHING`).bind(input.id,user.userId,input.kind,input.companyId,payload,now,now,input.kind,input.companyId,user.userId,input.id).run();
      } else {
        result=await db.prepare(`UPDATE records SET payload=?,updated_at=?,version=version+1 WHERE id=? AND owner_id=? AND kind=? AND company_id IS ? AND version=? AND deleted_at IS NULL AND ${parent}`).bind(payload,now,input.id,user.userId,input.kind,input.companyId,input.version,input.kind,input.companyId,user.userId).run();
      }
      if (!result.meta.changes) {
        if (input.companyId) {
          const parentRecord=await readRecord(user.userId,input.companyId);
          if(parentRecord?.kind==='company'&&parentRecord.deletedAt) return respond({error:'この企業は別の端末でアーカイブされました。入力は残っています。企業を元に戻すと保存できます。',archivedParent:parentRecord},410);
        }
        const current=await readRecord(user.userId,input.id);
        // A retry after a lost response must not create a second record.
        if (current && !current.deletedAt && current.kind===input.kind && current.companyId===input.companyId && JSON.stringify(schemas[input.kind].parse(current.data))===payload) return respond({record:current});
        return conflict();
      }
    } else {
      if (input.version===0 || input.action==='restore'&&input.kind!=='company') return respond({error:'操作できないデータです。'},400);
      const restoring=input.action==='restore';
      const statements=[];
      if(input.action==='delete'&&input.kind==='event')statements.push(db.prepare("UPDATE mail_imports SET state='ignored',updated_at=? WHERE owner_id=? AND event_id=? AND EXISTS(SELECT 1 FROM records WHERE id=? AND owner_id=? AND kind='event' AND version=? AND deleted_at IS NULL)").bind(now,user.userId,input.id,input.id,user.userId,input.version));
      statements.push(db.prepare(`UPDATE records SET deleted_at=?,updated_at=?,version=version+1 WHERE id=? AND owner_id=? AND kind=? AND version=? AND deleted_at IS ${restoring?'NOT NULL':'NULL'}`).bind(restoring?null:now,now,input.id,user.userId,input.kind,input.version));
      const results=await db.batch(statements);
      if(!results[results.length-1].meta.changes)return conflict();
    }
    return respond({record:await readRecord(user.userId,input.id)});
  } catch {return respond({error:'保存できませんでした。入力はそのままで、もう一度お試しください。'},503);}
}
