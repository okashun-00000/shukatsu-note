import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Fixtures may only be written to the local preview, never a published Site.
const origin='http://localhost:3000';
const auth=await fetch(origin+'/signin-with-chatgpt?return_to=%2F',{redirect:'manual'});
const cookie=auth.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
async function call(body,status=200){
  const response=await fetch(origin+'/api/workspace',{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:origin}:{})},body:body?JSON.stringify(body):undefined});
  const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
const action=(r,operation='save',data=r.data)=>({action:operation,id:r.id,kind:r.kind,companyId:r.companyId,version:r.version,data});
const blank={selection:'未入力',participation:'未定',resultDate:'',reflection:''};
const outcome={selection:'合格',participation:'参加済み',resultDate:'2026-08-01',reflection:'課題の整理が評価された。\n次回は結論から話す。'};
const shared={name:'インターン結果テスト '+crypto.randomUUID().slice(0,8),industry:'IT',role:'開発',stage:'最終面接',priority:'高',url:'',memo:'既存メモ',applicationType:'夏インターン'};
const ids=[];
try {
  let company=(await call({action:'save',id:crypto.randomUUID(),kind:'company',companyId:null,version:0,data:shared})).record;ids.push(company.id);
  assert.deepEqual(company.data.internship,blank);
  company=(await call(action(company,'save',{...company.data,internship:outcome}))).record;
  assert.deepEqual(company.data.internship,outcome);assert.equal(company.data.stage,'最終面接');assert.equal(company.data.memo,'既存メモ');
  assert.deepEqual((await call()).records.find(r=>r.id===company.id).data.internship,outcome);
  const legacyUpdate={...company.data,memo:'古い画面からメモ更新'};delete legacyUpdate.internship;
  const oldRequest=action(company,'save',legacyUpdate);
  company=(await call(oldRequest)).record;assert.deepEqual(company.data.internship,outcome);
  assert.equal((await call(oldRequest)).record.version,company.version,'Retry must not increment version');
  for(const invalid of [{...outcome,selection:'内定'},{...outcome,participation:'合格'},{...outcome,resultDate:'2026-02-30'},{...outcome,reflection:'a'.repeat(8001)},{selection:'合格'}]){
    await call(action(company,'save',{...company.data,internship:invalid}),400);
  }
  const stale=company;
  company=(await call(action(company,'save',{...company.data,internship:{...outcome,reflection:'別の端末のフィードバック'}}))).record;
  const conflict=await call(action(stale,'save',{...stale.data,internship:{...outcome,selection:'辞退'}}),409);
  assert.deepEqual(conflict.current.data.internship,company.data.internship);
  for(const applicationType of ['本選考','夏インターン']){
    company=(await call(action(company,'save',{...company.data,applicationType}))).record;
    assert.equal(company.data.internship.reflection,'別の端末のフィードバック');
  }
  const archived=(await call(action(company,'delete'))).record;
  assert.deepEqual((await call()).archived.find(r=>r.id===company.id).data.internship,company.data.internship);
  company=(await call(action(archived,'restore'))).record;assert.deepEqual(company.data.internship,archived.data.internship);

  // Read an actual legacy row and verify normalization never rewrites stored data.
  const root=path.resolve('.wrangler');let verified=false;
  for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.sqlite'))){
    const localPath=path.resolve(root,file);assert.ok(localPath.startsWith(root+path.sep));const db=new DatabaseSync(localPath);
    try {
      if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='records'").get())continue;
      const source=db.prepare('SELECT owner_id FROM records WHERE id=?').get(company.id);if(!source)continue;
      const id=crypto.randomUUID();ids.push(id);const now=new Date().toISOString(),payload=JSON.stringify(shared);
      db.prepare('INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) VALUES(?,?,?,NULL,?,7,?,?)').run(id,source.owner_id,'company',payload,now,now);
      const legacy=(await call()).records.find(r=>r.id===id);assert.deepEqual(legacy.data.internship,blank);assert.equal(legacy.version,7);
      const stored=db.prepare('SELECT payload,version FROM records WHERE id=?').get(id);assert.equal(stored.payload,payload);assert.equal(stored.version,7);verified=true;break;
    } finally {db.close();}
  }
  assert.ok(verified);
  console.log('PASS internship outcomes, multiline persistence, unchanged selection stage, legacy reads/clients, retries, validation, concurrent edits, category changes, archive/restore');
} finally {
  for(const r of (await call()).records.filter(r=>r.kind==='company'&&ids.includes(r.id)))await call(action(r,'delete'));
}
