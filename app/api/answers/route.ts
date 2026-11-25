import { z } from 'zod';
import { getAccessUser } from '@/app/access-auth';
import { answer, database } from '@/db/store';
import { answerSchema } from '@/lib/models';
export const dynamic='force-dynamic';
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
const envelope=z.object({action:z.enum(['save','delete']),id:z.string().uuid(),version:z.number().int().nonnegative(),data:z.unknown().optional()}).strict();
async function current(ownerId:string,id:string){const db=await database();const row=await db.prepare('SELECT * FROM answers WHERE owner_id=? AND id=?').bind(ownerId,id).first<Parameters<typeof answer>[0]>();return row?answer(row):null;}
export async function POST(request:Request) {
  const user=await getAccessUser();
  if (!user) return respond({error:'ログインの有効期限が切れました。ログインし直してください。'},401);
  const origin=request.headers.get('origin');
  if (origin && origin!==new URL(request.url).origin) return respond({error:'送信元を確認できませんでした。'},403);
  if (!request.headers.get('content-type')?.includes('application/json')) return respond({error:'JSON形式が必要です。'},415);
  try {
    const raw=await request.text();
    if (new TextEncoder().encode(raw).length>64000) return respond({error:'入力内容が大きすぎます。'},413);
    let json:unknown;try{json=JSON.parse(raw);}catch{return respond({error:'入力形式を確認してください。'},400);}
    const parsed=envelope.safeParse(json);
    if (!parsed.success) return respond({error:'入力形式を確認してください。'},400);
    const input=parsed.data,db=await database(),now=new Date().toISOString();
    // Same optimistic version check as records: a stale editor never overwrites a newer save.
    const conflict=async()=>{const latest=await current(user.userId,input.id);return respond({error:latest?'別の端末で更新されています。最新の内容を確認してください。':'この回答は見つかりませんでした。',current:latest},latest?409:404);};
    if (input.action==='delete') {
      const result=await db.prepare('DELETE FROM answers WHERE id=? AND owner_id=? AND version=?').bind(input.id,user.userId,input.version).run();
      return result.meta.changes?respond({deletedId:input.id}):conflict();
    }
    const valid=answerSchema.safeParse(input.data);
    if (!valid.success) return respond({error:valid.error.issues[0]?.message||'入力内容を確認してください。'},400);
    const payload=JSON.stringify(valid.data);
    const result=input.version===0
      ?await db.prepare('INSERT INTO answers (id,owner_id,payload,version,created_at,updated_at) VALUES (?,?,?,1,?,?) ON CONFLICT(id) DO NOTHING').bind(input.id,user.userId,payload,now,now).run()
      :await db.prepare('UPDATE answers SET payload=?,updated_at=?,version=version+1 WHERE id=? AND owner_id=? AND version=?').bind(payload,now,input.id,user.userId,input.version).run();
    if (!result.meta.changes) {
      const latest=await current(user.userId,input.id);
      // A retried create whose first response was lost is not a conflict.
      if (latest && input.version===0 && JSON.stringify(latest.data)===payload) return respond({answer:latest});
      return conflict();
    }
    return respond({answer:await current(user.userId,input.id)});
  } catch {return respond({error:'保存できませんでした。入力はそのままで、もう一度お試しください。'},503);}
}
