import { database, readRecord, readWorkspace } from '@/db/store';
import { schemas, type Company, type Schedule, type RecordItem } from '@/lib/models';
import { normalizeCompany, stableId, type MailCandidate } from '@/lib/mail-sync';

type ImportRow={id:string;owner_id:string;mailbox_id:string;event_key:string;event_id:string|null;company_id:string|null;company_key:string;payload:string;state:string;applied_version:number;updated_at:string};
export async function importMail(ownerId:string,mailboxId:string,candidate:MailCandidate) {
  const db=await database(),now=new Date().toISOString();
  const aliasId=await stableId([ownerId,mailboxId,candidate.messageId,candidate.itemKey].join('|'));
  const alias=await db.prepare('SELECT import_id FROM mail_aliases WHERE id=? AND owner_id=?').bind(aliasId,ownerId).first<{import_id:string}>();
  let id=alias?.import_id||await stableId([ownerId,mailboxId,candidate.eventKey].join('|'));
  let current=await db.prepare('SELECT * FROM mail_imports WHERE id=? AND owner_id=?').bind(id,ownerId).first<ImportRow>();
  const companyKey=await stableId(normalizeCompany(candidate.company.name)+'|'+candidate.company.applicationType+'|'+candidate.company.role.normalize('NFKC').trim());
  const fingerprint=await stableId(JSON.stringify([companyKey,candidate.kind,candidate.event?.title,candidate.event?.date,candidate.event?.time]));
  // A second email with the same precise company/title/slot is a reminder, not a new appointment.
  if(!current&&candidate.event){
    const {results}=await db.prepare('SELECT * FROM mail_imports WHERE owner_id=? AND mailbox_id=? AND company_key=?').bind(ownerId,mailboxId,companyKey).all<ImportRow>();
    const matching=results.filter(row=>JSON.parse(row.payload).fingerprint===fingerprint);
    if(matching.length===1){current=matching[0];id=current.id;}
  }
  // Claim source identity first: concurrent extraction changes must use the same import.
  await db.prepare('INSERT INTO mail_aliases(id,owner_id,import_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM mail_sync_accounts WHERE owner_id=? AND enabled=1) ON CONFLICT(id) DO NOTHING').bind(aliasId,ownerId,id,ownerId).run();
  const claimed=await db.prepare('SELECT import_id FROM mail_aliases WHERE id=? AND owner_id=?').bind(aliasId,ownerId).first<{import_id:string}>();
  if(!claimed)return {id,status:'paused'};
  id=claimed.import_id;
  current=await db.prepare('SELECT * FROM mail_imports WHERE id=? AND owner_id=?').bind(id,ownerId).first<ImportRow>();
  if(current?.state==='ignored')return {id,status:'ignored'};
  if(current&&Date.parse((JSON.parse(current.payload) as MailCandidate).receivedAt)>Date.parse(candidate.receivedAt))return {id,status:'older'};
  // Re-reading the same email keeps a dismissed item hidden; only a newer email resurfaces it.
  if(current?.state==='dismissed'&&Date.parse((JSON.parse(current.payload) as MailCandidate).receivedAt)>=Date.parse(candidate.receivedAt))return {id,status:'dismissed'};
  if(current&&current.payload===JSON.stringify({...candidate,fingerprint}))return {id,status:'unchanged'};
  const workspace=await readWorkspace(ownerId),companies=[...workspace.records,...workspace.archived].filter(r=>r.kind==='company') as RecordItem<'company'>[];
  let parent=current?.company_id?await readRecord(ownerId,current.company_id):null;
  let reason=candidate.reason;
  if(!parent&&candidate.companyId)parent=await readRecord(ownerId,candidate.companyId);
  if(parent&&parent.kind!=='company')throw new Error('企業の指定が正しくありません');
  if(!parent&&!candidate.companyId&&!current?.company_id){
    const matches=companies.filter(r=>normalizeCompany(r.data.name)===normalizeCompany(candidate.company.name)&&r.data.applicationType===candidate.company.applicationType&&(!candidate.company.role||r.data.role===candidate.company.role));
    if(matches.length===1)parent=matches[0];
    else if(matches.length>1)reason='応募先の候補が複数あります。メールを確認してください。';
    else if(candidate.event){
      const parentId=await stableId([ownerId,mailboxId,'company',companyKey].join('|'));
      const previouslyLinked=await db.prepare('SELECT company_id FROM mail_imports WHERE owner_id=? AND mailbox_id=? AND company_key=? AND company_id IS NOT NULL LIMIT 1').bind(ownerId,mailboxId,companyKey).first<{company_id:string}>();
      if(previouslyLinked){parent=await readRecord(ownerId,previouslyLinked.company_id);if(!parent)reason='削除済みの応募先です。';}
      else {
        const data=schemas.company.parse({...candidate.company,industry:'',stage:'検討中',priority:'中',url:'',memo:''});
        await db.prepare("INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) SELECT ?,?,'company',NULL,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM deleted_companies WHERE id=?) AND EXISTS(SELECT 1 FROM mail_sync_accounts WHERE owner_id=? AND enabled=1) ON CONFLICT(id) DO NOTHING").bind(parentId,ownerId,JSON.stringify(data),now,now,parentId,ownerId).run();
        parent=await readRecord(ownerId,parentId);if(!parent)reason='削除済みの応募先、または自動更新が一時停止中です。';
      }
    }
  }
  if(parent?.deletedAt||current?.company_id&&!parent||candidate.companyId&&!parent)reason='削除・アーカイブ済み、または確認できない応募先です。';
  const record=current?.event_id?await readRecord(ownerId,current.event_id):null;
  if(current?.event_id&&(!record||record.deletedAt)){
    await db.prepare("UPDATE mail_imports SET state='ignored',updated_at=? WHERE id=? AND owner_id=?").bind(now,id,ownerId).run();return {id,status:'ignored'};
  }
  let status=!candidate.event||!parent||parent.deletedAt||reason?'review':'imported';
  if(record&&record.version!==current?.applied_version){status='review';reason='手動で編集された予定です。メールの更新内容を確認してください。';}
  if(!record&&parent&&candidate.event?.type==='ES締切'&&workspace.records.some(r=>{if(r.kind!=='es'||r.companyId!==parent!.id)return false;const es=r.data as {dueDate:string;status:string;title:string};return es.status==='下書き'&&es.dueDate===candidate.event!.date&&es.title===candidate.event!.title;})){status='review';reason='同じ名前・日付のES締切が登録されています。重複していないか確認してください。';}
  const payload=JSON.stringify({...candidate,reason,fingerprint});
  const eventId=record?.id||(status==='imported'?await stableId([ownerId,mailboxId,'event',id].join('|')):null);
  const appliedVersion=status==='imported'?(record?record.version+1:1):(current?.applied_version||0);
  // The ledger CAS and record write share a transaction. Ignore/delete always wins races.
  const batch=[
    db.prepare("INSERT INTO mail_imports(id,owner_id,mailbox_id,event_key,event_id,company_id,company_key,payload,state,applied_version,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mail_sync_accounts WHERE owner_id=? AND enabled=1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,state=excluded.state,event_id=excluded.event_id,company_id=excluded.company_id,applied_version=excluded.applied_version,updated_at=excluded.updated_at WHERE mail_imports.state!='ignored' AND mail_imports.updated_at=? AND (mail_imports.event_id IS NULL OR EXISTS(SELECT 1 FROM records WHERE id=mail_imports.event_id AND owner_id=? AND deleted_at IS NULL AND version=?))").bind(id,ownerId,mailboxId,candidate.eventKey,eventId,parent?.id||current?.company_id||null,companyKey,payload,status,appliedVersion,now,ownerId,current?.updated_at||'',ownerId,record?.version||0),
  ];
  if(status==='imported'&&parent&&candidate.event){
    const eventData={...candidate.event,done:record?(record.data as Schedule).done:false};
    batch.push(db.prepare("INSERT INTO records(id,owner_id,kind,company_id,payload,version,created_at,updated_at) SELECT ?,?,'event',?,?,1,?,? WHERE EXISTS(SELECT 1 FROM mail_imports WHERE id=? AND owner_id=? AND state='imported' AND updated_at=?) AND EXISTS(SELECT 1 FROM records WHERE id=? AND owner_id=? AND kind='company' AND deleted_at IS NULL) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,version=records.version+1,updated_at=excluded.updated_at WHERE records.owner_id=? AND records.deleted_at IS NULL AND records.version=?").bind(eventId,ownerId,parent.id,JSON.stringify(eventData),now,now,id,ownerId,now,parent.id,ownerId,ownerId,record?.version||0));
  }
  const result=await db.batch(batch);
  if(!result[0].meta.changes)return {id,status:'unchanged'};
  if(status==='imported'&&!result[1].meta.changes){await db.prepare("UPDATE mail_imports SET state='review',event_id=?,applied_version=?,updated_at=? WHERE id=? AND owner_id=? AND updated_at=? AND state!='ignored'").bind(record?.id||null,current?.applied_version||0,new Date().toISOString(),id,ownerId,now).run();return {id,status:'review'};}
  return {id,status};
}
