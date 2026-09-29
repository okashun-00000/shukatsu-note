import assert from 'node:assert/strict';

// New status round-trip uses the local preview only; fixture IDs are purged below.
const origin='http://localhost:3000';
const auth=await fetch(origin+'/signin-with-chatgpt?return_to=%2F',{redirect:'manual'});
const cookie=auth.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
async function call(body,status=200){
  const response=await fetch(origin+'/api/workspace',{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:origin}:{})},body:body?JSON.stringify(body):undefined});
  const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
const action=(r,operation='save',data=r.data)=>({action:operation,id:r.id,kind:r.kind,companyId:r.companyId,version:r.version,data});
const ids=[];
const shared={name:'応募済み保存テスト '+crypto.randomUUID().slice(0,8),industry:'IT',role:'開発',stage:'応募準備',priority:'中',url:'',memo:'保持するメモ',applicationType:'本選考'};
try {
  const create=async data=>{const r=(await call({action:'save',id:crypto.randomUUID(),kind:'company',companyId:null,version:0,data})).record;ids.push(r.id);return r;};
  let target=await create(shared);
  const sibling=await create({...shared,applicationType:'夏インターン',role:'研究開発'});
  const before=target;
  target=(await call(action(target,'save',{...target.data,stage:'応募済み'}))).record;
  assert.equal(target.data.stage,'応募済み');assert.equal(target.data.memo,shared.memo);
  let rows=(await call()).records;
  assert.deepEqual(rows.find(r=>r.id===target.id),target);
  assert.deepEqual(rows.find(r=>r.id===sibling.id),sibling);
  await call(action(before,'save',{...before.data,stage:'ES提出'}),409);
  await call(action(target,'save',{...target.data,stage:'不正な状況'}),400);
  target=(await call(action(target,'save',{...target.data,stage:'ES提出'}))).record;
  assert.equal(target.data.stage,'ES提出');
  const direct=await create({...shared,role:'総合職',stage:'応募済み'});
  rows=(await call()).records;
  assert.equal(rows.find(r=>r.id===direct.id).data.stage,'応募済み');
  assert.deepEqual(rows.find(r=>r.id===sibling.id),sibling);
  console.log('PASS application status create/update/read, ES progression, concurrency conflict, validation, sibling isolation');
} finally {
  const workspace=await call();
  for(const r of [...workspace.records,...workspace.archived].filter(r=>r.kind==='company'&&ids.includes(r.id)))await call(action(r,'purge'));
}
