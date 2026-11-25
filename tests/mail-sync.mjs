import assert from 'node:assert/strict';
const origin='http://localhost:3000';
// Local dev authenticates every request as DEV_USER_EMAIL from .dev.vars; X-Dev-Anonymous simulates signed out.
async function call(path,body,status=200,anonymous=false){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(anonymous?{'X-Dev-Anonymous':'1'}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{})},body:body?JSON.stringify(body):undefined});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;}
const workspace=()=>call('/api/workspace'),action=(r,operation='save',data=r.data)=>({action:operation,id:r.id,kind:r.kind,companyId:r.companyId,version:r.version,data});
const suffix=crypto.randomUUID(),name='メール連携テスト '+suffix,mailboxId='local-mail-test';
const base={eventKey:'mail-test:'+suffix,messageId:'msg'+suffix.replaceAll('-',''),itemKey:'deadline',threadId:'thread'+suffix,subject:'採用 応募締切のお知らせ',sender:'hiring@example.test',receivedAt:'2026-09-25T10:00:00+09:00',sourceUrl:'https://mail.google.com/mail/u/0/#all/test',kind:'応募締切',companyId:null,company:{name,applicationType:'秋冬インターン',role:'開発'},event:{title:'冬インターン応募締切',type:'ES締切',date:'2026-10-05',time:'08:00',location:'オンライン',memo:'必要書類を提出',done:false},reason:''};
const send=items=>call('/api/mail-sync',{action:'import',mailboxId,mailboxEmail:'local@example.test',items});
let record;
try {
  await call('/api/mail-sync',undefined,401,true);
  await call('/api/mail-sync',{action:'import',mailboxId,mailboxEmail:'local@example.test',items:[{...base,sourceUrl:'https://evil.example.test'}]},400);
  const initial=await send([base]);assert.equal(initial.results[0].status,'imported');
  let w=await workspace();const parent=w.records.find(r=>r.kind==='company'&&r.data.name===name);assert.ok(parent);record=w.records.find(r=>r.companyId===parent.id);assert.equal(record.source.kind,'応募締切');
  assert.equal(parent.data.memo,'','Email source never enters company memo');
  const repeated=await send([base]);assert.equal(repeated.results[0].status,'unchanged');assert.equal((await workspace()).records.filter(r=>r.companyId===parent.id).length,1);
  const reminder={...base,messageId:base.messageId+'2',eventKey:base.eventKey+'different-extractor-key',receivedAt:'2026-09-25T11:00:00+09:00'};
  await send([reminder]);w=await workspace();assert.equal(w.records.filter(r=>r.companyId===parent.id).length,1,'Reminder identity dedup');record=w.records.find(r=>r.id===record.id);
  const reschedule={...base,messageId:base.messageId+'3',receivedAt:'2026-09-25T12:00:00+09:00',event:{...base.event,date:'2026-10-06',time:'12:00'}};
  await send([reschedule]);record=(await workspace()).records.find(r=>r.id===record.id);assert.equal(record.data.date,'2026-10-06');
  record=(await call('/api/workspace',action(record,'save',{...record.data,time:'13:00',done:true}))).record;
  const changed={...reschedule,messageId:base.messageId+'4',receivedAt:'2026-09-25T13:00:00+09:00',event:{...base.event,date:'2026-10-07'}};
  await send([changed]);record=(await workspace()).records.find(r=>r.id===record.id);assert.equal(record.data.time,'13:00');assert.equal(record.data.done,true);assert.equal(record.source.state,'review');
  await call('/api/workspace',action(record,'delete'));
  assert.equal((await send([changed])).results[0].status,'ignored');assert.ok(!(await workspace()).records.some(r=>r.id===record.id));
  assert.equal((await send([{...changed,messageId:base.messageId+'5'}])).results[0].status,'ignored','Fresh reminder respects suppression');
  const noDate={...base,eventKey:base.eventKey+'nodate',messageId:base.messageId+'6',event:null,reason:'日程がメールに記載されていません。'};
  const pending=(await send([noDate])).results[0];assert.equal(pending.status,'review');assert.ok((await workspace()).mailReview.some(r=>r.id===pending.id));
  await call('/api/mail-sync',{action:'dismiss',id:pending.id});assert.ok(!(await workspace()).mailReview.some(r=>r.id===pending.id),'Dismiss hides review item');
  assert.equal((await send([noDate])).results[0].status,'dismissed','Re-reading the same email keeps it dismissed');
  const followUp={...noDate,messageId:base.messageId+'6b',receivedAt:'2026-09-26T10:00:00+09:00'};
  assert.equal((await send([followUp])).results[0].status,'review','Newer email resurfaces a dismissed item');
  await call('/api/mail-sync',{action:'ignore',id:pending.id});assert.equal((await send([{...followUp,messageId:base.messageId+'6c',receivedAt:'2026-09-27T10:00:00+09:00'}])).results[0].status,'ignored');
  await call('/api/mail-sync',{action:'settings',enabled:false});assert.equal((await send([{...base,eventKey:base.eventKey+'paused'}])).paused,true);await call('/api/mail-sync',{action:'settings',enabled:true});
  const sibling={...base,eventKey:base.eventKey+'sibling',messageId:base.messageId+'7',itemKey:'second',event:{...base.event,title:'説明会',type:'説明会',date:'2026-10-09'}};
  await Promise.all([send([sibling]),send([sibling])]);w=await workspace();assert.equal(w.records.filter(r=>r.companyId===parent.id).length,1,'Concurrent import creates one event');
  const competing={...sibling,eventKey:base.eventKey+'race-a',messageId:base.messageId+'race',itemKey:'race',event:{...sibling.event,title:'同じメールの抽出結果A'}};
  await Promise.all([send([competing]),send([{...competing,eventKey:base.eventKey+'race-b',event:{...competing.event,title:'同じメールの抽出結果B'}}])]);
  w=await workspace();assert.equal(w.records.filter(r=>r.companyId===parent.id).length,2,'Same source with differing extraction keys creates only one event');
  const es=(await call('/api/workspace',{action:'save',id:crypto.randomUUID(),kind:'es',companyId:parent.id,version:0,data:{title:base.event.title,status:'提出済み',dueDate:base.event.date,submittedDate:base.event.date,questions:[{id:crypto.randomUUID(),prompt:'志望動機',answer:'検証',limit:400}]}})).record;
  const esCandidate={...base,eventKey:base.eventKey+'es-submitted',messageId:base.messageId+'es',event:{...base.event,title:'別コースES締切'}};
  assert.equal((await send([esCandidate])).results[0].status,'imported','Submitted or unrelated same-day ES must not hide a new deadline');
  w=await workspace();
  await call('/api/workspace',action(w.records.find(r=>r.id===parent.id),'purge'));
  assert.equal((await send([sibling])).results[0].status,'ignored','Purge preserves source suppression');
  assert.ok(!(await call('/api/mail-sync')).imports.some(r=>r.company_id===parent.id),'Purged imported content is not exposed');
  await send([{...sibling,messageId:base.messageId+'8',eventKey:base.eventKey+'new-after-company-delete'}]);assert.ok(!(await workspace()).records.some(r=>r.kind==='company'&&r.data.name===name),'Purge does not recreate company');
  await call('/api/mail-sync',{action:'finish',checkedAt:new Date().toISOString()});assert.ok((await workspace()).mailSync.lastChecked);
  console.log('PASS validation/auth, import and provenance, reminders, reschedule, manual edit preservation, deletion suppression, pending dismissal, pause/resume, concurrency, purge suppression, checkpoint');
}finally {
  await call('/api/mail-sync',{action:'settings',enabled:true});const w=await workspace();for(const r of [...w.records,...w.archived].filter(r=>r.kind==='company'&&r.data.name===name))await call('/api/workspace',action(r,'purge'));
}
