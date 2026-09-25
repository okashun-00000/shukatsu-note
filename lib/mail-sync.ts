import { z } from 'zod';
import { APPLICATION_TYPES, schemas } from '@/lib/models';

export const mailCandidateSchema=z.object({
  eventKey:z.string().trim().min(1).max(400),
  messageId:z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/),
  itemKey:z.string().trim().min(1).max(200),
  threadId:z.string().max(200),
  subject:z.string().min(1).max(500),sender:z.string().min(1).max(500),
  receivedAt:z.string().datetime({offset:true}),
  sourceUrl:z.string().url().refine(value=>{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='mail.google.com';},'GmailのURLを指定してください'),
  kind:z.enum(['予約済み','応募締切','募集案内']),
  companyId:z.string().uuid().nullable(),
  company:z.object({name:z.string().trim().min(1).max(100),applicationType:z.enum(APPLICATION_TYPES),role:z.string().max(150)}).strict(),
  event:schemas.event.nullable(),
  reason:z.string().max(500).default(''),
}).strict();
export type MailCandidate=z.infer<typeof mailCandidateSchema>;
export type MailSource={id:string;kind:MailCandidate['kind'];subject:string;sender:string;receivedAt:string;sourceUrl:string;state:string;reason:string};
export type MailSyncStatus={enabled:boolean;mailboxEmail:string;lastChecked:string|null};
export type MailReview=MailSource&{companyName:string;title:string};
export function normalizeCompany(value:string){return value.normalize('NFKC').toLowerCase().replace(/株式会社|有限会社|[\s・･]/g,'');}
export async function stableId(value:string){const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('');return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;}
