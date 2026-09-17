'use client';

import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { RecordItem } from '@/lib/models';

export function CompanyDeleteDialog({company,eventCount,esCount,pending,disabled,error,onClose,onConfirm}:{
  company:RecordItem<'company'>|null;eventCount:number;esCount:number;pending:boolean;disabled:boolean;error:string;onClose:()=>void;onConfirm:()=>void;
}) {
  return <Dialog open={!!company} onOpenChange={open=>{if(!open&&!pending)onClose();}}>
    <DialogContent className="company-delete-dialog" showCloseButton={false}>
      <span className="company-delete-icon"><Trash2 size={23}/></span>
      <DialogTitle>この企業の応募を削除しますか？</DialogTitle>
      <DialogDescription>企業メモ、インターン結果、関連する予定・ESをすべて削除します。この操作は元に戻せません。</DialogDescription>
      {company&&<div className="company-delete-target">
        <strong>{company.data.name}</strong>
        <span>{company.data.applicationType}{company.data.role&&' / '+company.data.role}</span>
        <p>保存中の予定 {eventCount} 件 · ES {esCount} 件</p>
      </div>}
      <p className="company-delete-hint">同じ企業の別の応募区分は残ります。記録を残して一覧から外したい場合は、アーカイブをご利用ください。</p>
      {error&&<p className="company-delete-error" role="alert">{error}</p>}
      <div className="company-delete-footer">
        <Button variant="outline" autoFocus disabled={pending} onClick={onClose}>キャンセル</Button>
        <Button className="company-delete-confirm" disabled={pending||disabled} onClick={onConfirm}><Trash2/>{pending?'削除中…':'削除する'}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
