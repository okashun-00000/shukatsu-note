import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Integration fixtures are confined to the local Sites preview.
const origin='http://localhost:3000';
const signIn=await fetch(origin+'/signin-with-chatgpt?return_to=%2F',{redirect:'manual'});
const cookie=signIn.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie);
async function call(body,status=200){
  const response=await fetch(origin+'/api/workspace',{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:origin}:{})},body:body?JSON.stringify(body):undefined});
  const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
const action=(r,operation='save',data=r.data)=>({action:operation,id:r.id,kind:r.kind,companyId:r.companyId,version:r.version,data});
const shared={name:'応募区分テスト '+crypto.randomUUID().slice(0,8),industry:'IT',role:'エンジニア',stage:'検討中',priority:'中',url:'',memo:'保持するメモ'};
const createCompany=data=>call({action:'save',id:crypto.randomUUID(),kind:'company',companyId:null,version:0,data}).then(x=>x.record);
const ids=[];
try {
  let main=await createCompany({...shared,applicationType:'本選考'});ids.push(main.id);
  const summer=await createCompany({...shared,applicationType:'夏インターン'});ids.push(summer.id);
  const autumn=await createCompany({...shared,applicationType:'秋冬インターン'});ids.push(autumn.id);
  const omitted=await createCompany(shared);ids.push(omitted.id);assert.equal(omitted.data.applicationType,'未設定');
  await call({...action(main),id:crypto.randomUUID(),version:0,data:{...shared,applicationType:'不正な区分'}},400);
  const retry=await call({...action(main),version:0});assert.equal(retry.record.version,1);

  // Insert an actual pre-feature payload to exercise the read path, not a new-schema create.
  const root=path.resolve('.wrangler');const files=fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.sqlite'));
  let legacy;
  for(const file of files){
    const localPath=path.resolve(root,file);assert.ok(localPath.startsWith(root+path.sep));
    const db=new DatabaseSync(localPath);
    try {
      if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='records'").get())continue;
      const source=db.prepare('SELECT owner_id FROM records WHERE id=?').get(main.id);if(!source)continue;
      legacy={id:crypto.randomUUID(),kind:'company',companyId:null,version:7,data:shared};ids.push(legacy.id);
      const now=new Date().toISOString();
      db.prepare('INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) VALUES(?,?,?,NULL,?,7,?,?)').run(legacy.id,source.owner_id,'company',JSON.stringify(shared),now,now);
      break;
    } finally {db.close();}
  }
  assert.ok(legacy,'Local legacy fixture must be inserted');
  let workspace=await call();const restoredLegacy=workspace.records.find(r=>r.id===legacy.id);
  assert.equal(restoredLegacy.data.applicationType,'未設定');assert.equal(restoredLegacy.version,7);assert.equal(restoredLegacy.data.memo,shared.memo);
  assert.equal((await call(action(legacy))).record.version,8);

  const legacyUpdate={...main.data,stage:'一次面接'};delete legacyUpdate.applicationType;
  const updating=action(main,'save',legacyUpdate);
  main=(await call(updating)).record;assert.equal(main.data.applicationType,'本選考');
  assert.equal((await call(updating)).record.version,main.version,'Lost-response retry does not increment version');
  const pairs=[];
  for(const parent of [main,summer,autumn]){
    const category=parent.data.applicationType;
    const event=(await call({action:'save',id:crypto.randomUUID(),kind:'event',companyId:parent.id,version:0,data:{title:category+'の面接',type:'面接',date:'2026-09-25',time:'10:00',location:'オンライン',memo:'',done:false}})).record;
    const es=(await call({action:'save',id:crypto.randomUUID(),kind:'es',companyId:parent.id,version:0,data:{title:category+'のES',status:'下書き',dueDate:'2026-09-25',submittedDate:'',questions:[{id:crypto.randomUUID(),prompt:'志望理由',answer:category+'専用の回答',limit:400}]}})).record;
    pairs.push({parent,event,es});
  }
  workspace=await call();
  for(const {parent,event,es} of pairs){
    assert.equal(workspace.records.find(r=>r.id===event.id).companyId,parent.id);
    assert.equal(workspace.records.find(r=>r.id===es.id).data.questions[0].answer,parent.data.applicationType+'専用の回答');
  }
  assert.equal(workspace.records.find(r=>r.id===summer.id).data.stage,'検討中');
  const archived=(await call(action(summer,'delete'))).record;
  workspace=await call();
  assert.ok(!workspace.records.some(r=>r.id===summer.id||r.companyId===summer.id));
  assert.equal(workspace.records.filter(r=>[main.id,autumn.id].includes(r.companyId)).length,4);
  assert.equal(workspace.archived.find(r=>r.id===summer.id).data.applicationType,'夏インターン');
  await call(action(archived,'restore'));workspace=await call();
  assert.equal(workspace.records.filter(r=>r.companyId===summer.id).length,2);
  console.log('PASS legacy read/write, category validation, old-client preservation, idempotent retries, independent same-name applications, archive/restore isolation');
} finally {
  const workspace=await call();
  for(const r of workspace.records.filter(r=>r.kind==='company'&&ids.includes(r.id)))await call(action(r,'delete'));
}
