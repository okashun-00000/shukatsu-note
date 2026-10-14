'use client';
import { Mail, Pause, Play, ExternalLink, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { MailSyncStatus, MailReview } from '@/lib/mail-sync';

export function MailSyncPanel({status,review,pending,onToggle,onIgnore,selectToggle,selecting,selectBox}:{status?:MailSyncStatus;review:MailReview[];pending:boolean;onToggle:(enabled:boolean)=>void;onIgnore:(id:string)=>void;selectToggle:ReactNode;selecting:boolean;selectBox:(item:MailReview)=>ReactNode}) {
  if(!status)return null;
  const checked=status.lastChecked?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(status.lastChecked)):'初回更新待ち';
  return <section className="mail-sync-panel surface">
    <div className="mail-sync-heading"><span className="mail-sync-icon"><Mail size={21}/></span><div><h2>メールから自動更新 <span>{status.enabled?'1時間ごと':'一時停止中'}</span></h2><p>{status.mailboxEmail} · 最終確認：{checked}</p></div><Button variant="outline" disabled={pending} onClick={()=>onToggle(!status.enabled)}>{status.enabled?<Pause/>:<Play/>}{status.enabled?'一時停止':'再開'}</Button></div>
    <p className="mail-sync-note">「募集案内」は未予約です。不要な予定はゴミ箱から削除すると、同じ案内を再登録しません。自動更新はクラウドで実行されるため、パソコンを閉じていても動きます。</p>
    {review.length>0&&<div className="mail-review"><div className="mail-review-heading"><h3>メールの確認待ち <span>{review.length} 件</span></h3>{selectToggle}</div>{review.map(item=><div key={item.id} className="mail-review-row"><div><strong>{item.companyName} · {item.title}</strong><p>{item.reason||'日程を特定できませんでした。元のメールでご確認ください。'}</p><a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">元のメールを開く <ExternalLink size={12}/></a></div>{selecting?selectBox(item):<Button variant="ghost" size="icon" className="company-delete-button" aria-label={item.title+'を興味なしにする'} disabled={pending} onClick={()=>onIgnore(item.id)}><Trash2/></Button>}</div>)}</div>}
  </section>;
}
