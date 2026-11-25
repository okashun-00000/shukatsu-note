import { z } from 'zod';
import type { MailSource, MailSyncStatus, MailReview } from '@/lib/mail-sync';

export const PROGRESS_STAGES = ['検討中','応募準備','応募済み','ES提出','書類選考','一次面接','二次面接','最終面接','内定'] as const;
export const STAGES = [...PROGRESS_STAGES,'お見送り','辞退'] as const;
export const EVENT_TYPES = ['面接','説明会','ES締切','適性検査','その他'] as const;
export const APPLICATION_TYPES = ['本選考','夏インターン','秋冬インターン','その他','未設定'] as const;
export const INTERNSHIP_RESULTS = ['未入力','結果待ち','合格','不合格','辞退'] as const;
export const INTERNSHIP_PARTICIPATION = ['未定','参加予定','参加済み','不参加'] as const;
export function emptyInternshipResult() { return {selection:'未入力' as const,participation:'未定' as const,resultDate:'',reflection:''}; }
export function isInternship(applicationType:string) {return applicationType==='夏インターン'||applicationType==='秋冬インターン';}
const day = z.string().refine(v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v, '日付を確認してください');
const optionalDay = z.union([z.literal(''), day]);
const internshipSchema = z.object({selection:z.enum(INTERNSHIP_RESULTS),participation:z.enum(INTERNSHIP_PARTICIPATION),resultDate:optionalDay,reflection:z.string().max(8000)}).strict();
const companySchema = z.object({name:z.string().trim().min(1,'企業名を入力してください').max(100),industry:z.string().max(100),role:z.string().max(150),stage:z.enum(STAGES),priority:z.enum(['高','中','低']),url:z.string().max(2000).refine(v=>!v || /^https?:\/\//i.test(v) && URL.canParse(v),'URLはhttps://またはhttp://で入力してください'),memo:z.string().max(20000),applicationType:z.enum(APPLICATION_TYPES).default('未設定'),internship:internshipSchema.default(emptyInternshipResult)}).strict();
const eventSchema = z.object({title:z.string().trim().min(1,'予定名を入力してください').max(150),type:z.enum(EVENT_TYPES),date:day,time:z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/),location:z.string().max(2000),memo:z.string().max(10000),done:z.boolean()}).strict();
const esSchema = z.object({title:z.string().trim().min(1,'ESのタイトルを入力してください').max(150),status:z.enum(['下書き','提出済み']),dueDate:optionalDay,submittedDate:optionalDay,questions:z.array(z.object({id:z.string().uuid(),prompt:z.string().trim().min(1,'設問を入力してください').max(2000),answer:z.string().max(30000),limit:z.number().int().min(0).max(30000)}).strict()).min(1).max(30)}).strict().refine(v=>v.status!=='提出済み'||v.submittedDate!=='',{message:'提出日を入力してください',path:['submittedDate']});
export const schemas = {company:companySchema,event:eventSchema,es:esSchema};
// Interview answers are reusable across companies, so they live outside the company-bound records.
export const ANSWER_CATEGORIES = ['自己紹介','ガクチカ','志望動機','強み・弱み','研究','価値観・人柄','キャリア','逆質問','その他'] as const;
export const answerSchema = z.object({question:z.string().trim().min(1,'質問を入力してください').max(300),category:z.enum(ANSWER_CATEGORIES),answer:z.string().max(10000),points:z.string().max(4000)}).strict();
export type Answer = z.infer<typeof answerSchema>;
export type AnswerItem = {id:string;version:number;createdAt:string;updatedAt:string;data:Answer};
export type Company = z.infer<typeof companySchema>;
export type Schedule = z.infer<typeof eventSchema>;
export type EntrySheet = z.infer<typeof esSchema>;
export type Kind = keyof typeof schemas;
export type Data = Company | Schedule | EntrySheet;
export type RecordItem<K extends Kind = Kind> = { id:string;kind:K;companyId:string|null;version:number;createdAt:string;updatedAt:string;deletedAt:string|null;source?:MailSource;data:K extends 'company'?Company:K extends 'event'?Schedule:EntrySheet };
export type Workspace = {records:RecordItem[];archived:RecordItem<'company'>[];archivedRecords:RecordItem[];mailSync?:MailSyncStatus;mailReview?:MailReview[];answers?:AnswerItem[]};
export function japanDate(date = new Date()) { return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(date); }
export function dateLabel(day:string) { if (!day) return '未設定'; return new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',weekday:'short',timeZone:'Asia/Tokyo'}).format(new Date(day+'T12:00:00+09:00')); }
export function isPastEvent(event:Schedule) { return !event.done && (event.time ? Date.parse(event.date+'T'+event.time+':00+09:00') < Date.now() : event.date < japanDate()); }
