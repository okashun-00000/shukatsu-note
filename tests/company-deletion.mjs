import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const origin='http://localhost:3000';
const auth=await fetch(origin+'/signin-with-chatgpt?return_to=%2F',{redirect:'manual'}),cookie=auth.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
async function call(body,status=200){const r=await fetch(origin+'/api/workspace',{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:origin}:{})},body:body?JSON.stringify(body):undefined});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;}
const action=(r,operation='save',data=r.data)=>({action:operation,id:r.id,kind:r.kind,companyId:r.companyId,version:r.version,data});
const data={name:'削除テスト '+crypto.randomUUID().slice(0,8),industry:'IT',role:'開発',stage:'検討中',priority:'中',url:'',memo:'テスト専用',applicationType:'夏インターン'};
const ids=[];let db;const foreignIds=[];
async function create(){const r=(await call({action:'save',id:crypto.randomUUID(),kind:'company',companyId:null,version:0,data})).record;ids.push(r.id);return r;}
async function child(parent,kind='event'){const content=kind==='event'?{title:'対象の予定',type:'面接',date:'2026-09-25',time:'',location:'',memo:'',done:false}:{title:'対象のES',status:'下書き',dueDate:'',submittedDate:'',questions:[{id:crypto.randomUUID(),prompt:'自己PR',answer:'保存した回答',limit:400}]};return (await call({action:'save',id:crypto.randomUUID(),kind,companyId:parent.id,version:0,data:content})).record;}
try {
  let target=await create();const other=await create(),event=await child(target),es=await child(target,'es');
  const root=path.resolve('.wrangler');
  for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.sqlite'))){
    const localPath=path.resolve(root,file);assert.ok(localPath.startsWith(root+path.sep));const candidate=new DatabaseSync(localPath);
    if(candidate.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='records'").get()&&candidate.prepare('SELECT id FROM records WHERE id=?').get(target.id)){db=candidate;break;}candidate.close();
  }
  assert.ok(db,'Only use local preview database');
  await call({...action(target,'purge'),version:0},400);
  await call({...action(target,'purge'),companyId:other.id},400);
  await call(action(event,'purge'),400);
  target=(await call(action(target,'save',{...target.data,memo:'最新'}))).record;
  await call({...action(target,'purge'),version:1},409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE company_id=?').get(target.id).n,2,'Stale deletion preserves every child');
  assert.ok(!db.prepare('SELECT id FROM deleted_companies WHERE id=?').get(target.id));
  await call(action(es,'delete'));
  const purge=action(target,'purge');assert.equal((await call(purge)).deletedId,target.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE id=? OR company_id=?').get(target.id,target.id).n,0,'Removes active and soft-deleted payloads');
  assert.equal((await call(purge)).deletedId,target.id,'Lost-response retry succeeds');
  await call({...action(target),version:0},404);await call(action(event),404);
  assert.ok((await call()).records.some(r=>r.id===other.id),'Same-name application is preserved');

  let archived=await create();await child(archived);await child(archived,'es');archived=(await call(action(archived,'delete'))).record;
  assert.equal((await call()).archivedRecords.filter(r=>r.companyId===archived.id).length,2);
  await call(action(archived,'purge'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE id=? OR company_id=?').get(archived.id,archived.id).n,0);

  const foreign=crypto.randomUUID(),foreignChild=crypto.randomUUID(),now=new Date().toISOString();foreignIds.push(foreign,foreignChild);
  db.prepare('INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)').run(foreign,'other-test-owner','company',null,JSON.stringify(data),now,now);
  db.prepare('INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)').run(foreignChild,'other-test-owner','event',foreign,JSON.stringify(event.data),now,now);
  await call({...action(other,'purge'),id:foreign},404);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE id=? OR company_id=?').get(foreign,foreign).n,2,'Ownership guard includes children');
  assert.ok(!db.prepare('SELECT id FROM deleted_companies WHERE id=?').get(foreign));

  const racing=await create();const racingChild=await child(racing);
  const responses=await Promise.all([fetch(origin+'/api/workspace',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json',Origin:origin},body:JSON.stringify(action(racing,'purge'))}),fetch(origin+'/api/workspace',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({...action(racingChild),id:crypto.randomUUID(),version:0})})]);
  assert.equal(responses[0].status,200);assert.ok([200,404].includes(responses[1].status));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE id=? OR company_id=?').get(racing.id,racing.id).n,0,'Atomic cascade leaves no racing child');
  console.log('PASS permanent deletion, active/archived cascade, stale-version preservation, owner isolation, same-name independence, retries, delayed creation blocked, child race');
} finally {
  for(const r of [...(await call()).records,...(await call()).archived].filter(r=>r.kind==='company'&&ids.includes(r.id)))await call(action(r,'purge'));
  if(db){for(const id of foreignIds)db.prepare('DELETE FROM records WHERE id=? AND owner_id=?').run(id,'other-test-owner');db.close();}
}
