import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { getAccessUser } from '@/app/access-auth';
import { database, readWorkspace } from '@/db/store';
import { importMail } from '@/db/mail-store';
import { mailCandidateSchema } from '@/lib/mail-sync';
export const dynamic='force-dynamic';
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
const configuration=()=>env as unknown as {MAIL_SYNC_TOKEN?:string;MAIL_SYNC_MAILBOX_ID?:string;MAIL_SYNC_MAILBOX_EMAIL?:string};
async function identify(request:Request){
  const user=await getAccessUser();if(user)return {ownerId:user.userId,service:false};
  const cfg=configuration(),provided=request.headers.get('x-mail-sync-token');
  if(!cfg.MAIL_SYNC_TOKEN||!provided||provided!==cfg.MAIL_SYNC_TOKEN)return null;
  const db=await database();
  const {results:accounts}=await db.prepare('SELECT owner_id FROM mail_sync_accounts').all<{owner_id:string}>();
  if(accounts.length===1)return {ownerId:accounts[0].owner_id,service:true};
  if(accounts.length>1)throw new Error('自動更新するノートを特定できません。');
  // This owner-private Site's service credential binds once to its sole existing data owner.
  const {results:owners}=await db.prepare('SELECT owner_id FROM records UNION SELECT owner_id FROM deleted_companies').all<{owner_id:string}>();
  if(owners.length!==1||!cfg.MAIL_SYNC_MAILBOX_ID||!cfg.MAIL_SYNC_MAILBOX_EMAIL)throw new Error('自動更新の接続設定を確認してください。');
  await db.prepare('INSERT INTO mail_sync_accounts(owner_id,mailbox_id,mailbox_email) VALUES(?,?,?) ON CONFLICT(owner_id) DO NOTHING').bind(owners[0].owner_id,cfg.MAIL_SYNC_MAILBOX_ID,cfg.MAIL_SYNC_MAILBOX_EMAIL).run();
  return {ownerId:owners[0].owner_id,service:true};
}
export async function GET(request:Request){
  try {
    const identity=await identify(request);if(!identity)return response({error:'ログインまたは連携の認証が必要です。'},401);
    const db=await database(),workspace=await readWorkspace(identity.ownerId);
    const {results:imports}=await db.prepare("SELECT id,event_key,event_id,company_id,payload,state FROM mail_imports WHERE owner_id=? AND state!='ignored'").bind(identity.ownerId).all();
    const cfg=configuration();return response({workspace,imports,mailboxId:cfg.MAIL_SYNC_MAILBOX_ID||null});
  }catch{return response({error:'メール連携を読み込めませんでした。'},503);}
}
const bodySchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('import'),mailboxId:z.string().min(1).max(200),mailboxEmail:z.string().email().max(300),items:z.array(mailCandidateSchema).max(30)}).strict(),
  z.object({action:z.literal('finish'),checkedAt:z.string().datetime({offset:true})}).strict(),
  z.object({action:z.literal('settings'),enabled:z.boolean()}).strict(),
  z.object({action:z.literal('ignore'),id:z.string().uuid()}).strict(),
  z.object({action:z.literal('dismiss'),id:z.string().uuid()}).strict(),
]);
export async function POST(request:Request){
  try {
    const identity=await identify(request);if(!identity)return response({error:'ログインまたは連携の認証が必要です。'},401);
    const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return response({error:'送信元を確認できませんでした。'},403);
    if(!request.headers.get('content-type')?.includes('application/json'))return response({error:'JSON形式が必要です。'},415);
    const raw=await request.text();if(new TextEncoder().encode(raw).length>256000)return response({error:'一度に登録する件数を減らしてください。'},413);
    let json;try{json=JSON.parse(raw);}catch{return response({error:'入力形式を確認してください。'},400);}
    const parsed=bodySchema.safeParse(json);if(!parsed.success)return response({error:parsed.error.issues[0]?.message||'入力を確認してください。'},400);
    const input=parsed.data,ownerId=identity.ownerId,db=await database();
    if(identity.service&&['settings','ignore','dismiss'].includes(input.action))return response({error:'この操作はサイト上で行ってください。'},403);
    if(input.action==='settings') {await db.prepare('UPDATE mail_sync_accounts SET enabled=? WHERE owner_id=?').bind(input.enabled?1:0,ownerId).run();return response({ok:true});}
    if(input.action==='ignore') {
      await db.batch([
        db.prepare("UPDATE mail_imports SET state='ignored',updated_at=? WHERE id=? AND owner_id=? AND event_id IS NULL").bind(new Date().toISOString(),input.id,ownerId),
      ]);return response({ok:true});
    }
    // Dismiss only hides the review item; a newer email about the same notice brings it back.
    if(input.action==='dismiss') {
      await db.prepare("UPDATE mail_imports SET state='dismissed',updated_at=? WHERE id=? AND owner_id=? AND event_id IS NULL AND state='review'").bind(new Date().toISOString(),input.id,ownerId).run();
      return response({ok:true});
    }
    if(input.action==='finish') {
      if(Date.parse(input.checkedAt)>Date.now()+60000)return response({error:'確認時刻を確認してください。'},400);
      await db.prepare('UPDATE mail_sync_accounts SET last_checked=? WHERE owner_id=? AND enabled=1 AND (last_checked IS NULL OR last_checked<?)').bind(input.checkedAt,ownerId,input.checkedAt).run();return response({ok:true});
    }
    const cfg=configuration();if(identity.service&&(input.mailboxId!==cfg.MAIL_SYNC_MAILBOX_ID||input.mailboxEmail!==cfg.MAIL_SYNC_MAILBOX_EMAIL))return response({error:'接続したGmailと一致しません。'},403);
    await db.prepare('INSERT INTO mail_sync_accounts(owner_id,mailbox_id,mailbox_email) VALUES(?,?,?) ON CONFLICT(owner_id) DO NOTHING').bind(ownerId,input.mailboxId,input.mailboxEmail).run();
    const account=await db.prepare('SELECT mailbox_id,enabled FROM mail_sync_accounts WHERE owner_id=?').bind(ownerId).first<{mailbox_id:string;enabled:number}>();
    if(account?.mailbox_id!==input.mailboxId)return response({error:'接続したGmailと一致しません。'},409);
    if(!account.enabled)return response({paused:true,results:[]});
    const results=[];for(const item of input.items)results.push(await importMail(ownerId,input.mailboxId,item));
    return response({results});
  }catch{return response({error:'メールからの更新に失敗しました。もう一度お試しください。'},503);}
}
