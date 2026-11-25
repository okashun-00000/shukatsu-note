'use client';
import { useState } from 'react';
import { Check, Copy, MessageSquareText, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { ANSWER_CATEGORIES, answerSchema, type Answer, type AnswerItem } from '@/lib/models';

type Category = Answer['category'];
type Draft = {id:string;version:number;data:Answer};

// Starting points for questions asked at almost every company.
const COMMON_QUESTIONS:{question:string;category:Category}[] = [
  {question:'自己紹介をしてください（1分程度）',category:'自己紹介'},
  {question:'学生時代に力を入れたことは何ですか',category:'ガクチカ'},
  {question:'研究内容を専門外の人にもわかるように説明してください',category:'研究'},
  {question:'あなたの強みと弱みを教えてください',category:'強み・弱み'},
  {question:'この業界を志望する理由は何ですか',category:'志望動機'},
  {question:'挫折経験と、それをどう乗り越えたかを教えてください',category:'価値観・人柄'},
  {question:'チームで意見が対立したとき、どう行動しましたか',category:'価値観・人柄'},
  {question:'入社後に挑戦したいこと・5年後10年後のキャリアは',category:'キャリア'},
  {question:'就職活動の軸を教えてください',category:'キャリア'},
  {question:'最後に何か質問はありますか（逆質問）',category:'逆質問'},
];

async function send(body:{action:'save'|'delete';id:string;version:number;data?:Answer}) {
  const response=await fetch('/api/answers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  let result:{error?:string};try{result=await response.json();}catch{throw new Error('接続を確認して、もう一度お試しください。');}
  if(!response.ok)throw new Error(result.error||'保存できませんでした。');
}

export function AnswerLibrary({answers,ready,online,onChanged,notify}:{answers:AnswerItem[];ready:boolean;online:boolean;onChanged:()=>Promise<unknown>;notify:(message:string)=>void}) {
  const [search,setSearch]=useState('');
  const [category,setCategory]=useState<Category|'すべて'>('すべて');
  const [draft,setDraft]=useState<Draft|null>(null);
  const [dirty,setDirty]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());

  const keyword=search.trim().toLowerCase();
  const visible=answers.filter(a=>(category==='すべて'||a.data.category===category)&&(!keyword||[a.data.question,a.data.answer,a.data.points].some(t=>t.toLowerCase().includes(keyword))));
  const groups=ANSWER_CATEGORIES.map(c=>({category:c,items:visible.filter(a=>a.data.category===c)})).filter(g=>g.items.length);
  const asked=new Set(answers.map(a=>a.data.question.trim()));
  const suggestions=COMMON_QUESTIONS.filter(q=>!asked.has(q.question));

  function open(item?:AnswerItem,preset?:{question:string;category:Category}) {
    setDraft(item?{id:item.id,version:item.version,data:{...item.data}}:{id:crypto.randomUUID(),version:0,data:{question:preset?.question||'',category:preset?.category||(category==='すべて'?'その他':category),answer:'',points:''}});
    setDirty(!item&&!!preset);setError('');
  }
  function close() {if(busy)return;if(dirty&&!window.confirm('保存していない入力があります。閉じますか？'))return;setDraft(null);setDirty(false);}
  function change(values:Partial<Answer>) {if(!draft)return;setDraft({...draft,data:{...draft.data,...values}});setDirty(true);setError('');}
  async function save() {
    if(!draft)return;
    const check=answerSchema.safeParse(draft.data);
    if(!check.success){setError(check.error.issues[0]?.message||'入力を確認してください。');return;}
    setBusy(true);
    try{await send({action:'save',id:draft.id,version:draft.version,data:check.data});await onChanged();setDraft(null);setDirty(false);notify('回答を保存しました。');}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function remove(item:AnswerItem) {
    if(!window.confirm(`「${item.data.question}」の回答を削除しますか？ 元に戻せません。`))return;
    setBusy(true);
    try{await send({action:'delete',id:item.id,version:item.version});await onChanged();if(draft?.id===item.id){setDraft(null);setDirty(false);}notify('回答を削除しました。');}
    catch(e){notify((e as Error).message);}
    finally{setBusy(false);}
  }
  async function copy(item:AnswerItem) {
    try{await navigator.clipboard.writeText(item.data.answer);notify('回答をコピーしました。');}catch{notify('コピーできませんでした。');}
  }
  function toggle(id:string) {setExpanded(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;});}

  return <>
    <div className="toolbar">
      <div className="search-field"><Search size={16}/><Input aria-label="回答を検索" placeholder="質問・回答・ポイントで検索" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <NativeSelect aria-label="カテゴリで絞り込み" value={category} onChange={e=>setCategory(e.target.value as typeof category)}><option value="すべて">すべてのカテゴリ</option>{ANSWER_CATEGORIES.map(c=><option key={c}>{c}</option>)}</NativeSelect>
      <span className="result-count">{visible.length} 件</span>
      <Button disabled={!ready||!online} onClick={()=>open()}><Plus/>回答を追加</Button>
    </div>
    {suggestions.length>0&&<section className="surface answer-suggestions"><h2>よく聞かれる質問から追加</h2><p>押すと質問が入った状態で編集画面が開きます。</p><div className="answer-chips">{suggestions.map(q=><button key={q.question} disabled={!ready||!online} onClick={()=>open(undefined,q)}><Plus size={13}/>{q.question}</button>)}</div></section>}
    {groups.length?groups.map(group=><section className="surface answer-group" key={group.category} aria-label={group.category}>
      <div className="section-heading"><h2>{group.category} <small>{group.items.length}件</small></h2></div>
      <div className="answer-list">{group.items.map(item=>{const long=item.data.answer.length>180;const open_=expanded.has(item.id);return <article className="answer-card" key={item.id}>
        <div className="answer-card-head"><h3>{item.data.question}</h3><div className="answer-card-actions">
          <Button variant="ghost" size="icon" aria-label={`${item.data.question}の回答をコピー`} title="回答をコピー" disabled={!item.data.answer} onClick={()=>void copy(item)}><Copy size={15}/></Button>
          <Button variant="ghost" size="icon" aria-label={`${item.data.question}を編集`} title="編集" onClick={()=>open(item)}><Pencil size={15}/></Button>
          <Button variant="ghost" size="icon" className="company-delete-button" aria-label={`${item.data.question}を削除`} title="削除" disabled={busy||!online} onClick={()=>void remove(item)}><Trash2 size={15}/></Button>
        </div></div>
        {item.data.answer?<p className={`answer-text ${long&&!open_?'clamped':''}`}>{item.data.answer}</p>:<p className="answer-text muted">回答はまだありません。</p>}
        {long&&<button className="text-link" onClick={()=>toggle(item.id)}>{open_?'閉じる':'全文を見る'}</button>}
        {item.data.points&&<div className="answer-points"><strong>話すときのポイント</strong><p>{item.data.points}</p></div>}
        <small className="answer-meta">{item.data.answer.length}字 · 約{Math.max(1,Math.round(item.data.answer.length/300*60))}秒</small>
      </article>;})}</div>
    </section>):<section className="surface"><div className="empty-state answer-empty"><MessageSquareText size={28}/><h2>{answers.length?'条件に合う回答がありません':'面接の回答をまとめましょう'}</h2><p>{answers.length?'検索やカテゴリの条件を変えてみてください。':'企業に関係なく使える回答を、質問ごとに保存できます。上の「よく聞かれる質問」から始めるのがおすすめです。'}</p></div></section>}

    <Dialog open={!!draft} onOpenChange={o=>{if(!o)close();}}><DialogContent className="editor-dialog" showCloseButton={false}>{draft&&<>
      <div className="editor-heading"><div><DialogTitle>面接の回答を{draft.version?'編集':'追加'}</DialogTitle><DialogDescription>企業に関係なく使える回答として保存します。</DialogDescription></div><Button variant="ghost" size="icon" aria-label="編集画面を閉じる" onClick={close}><X/></Button></div>
      <form onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={busy} className="editor-fields">
        <label className="form-field"><span>質問 *</span><Input value={draft.data.question} maxLength={300} placeholder="例：学生時代に力を入れたことは何ですか" onChange={e=>change({question:e.target.value})}/></label>
        <label className="form-field"><span>カテゴリ</span><NativeSelect aria-label="カテゴリ" value={draft.data.category} onChange={e=>change({category:e.target.value as Category})}>{ANSWER_CATEGORIES.map(c=><option key={c}>{c}</option>)}</NativeSelect></label>
        <label className="form-field"><span>回答</span><Textarea rows={9} value={draft.data.answer} maxLength={10000} placeholder="結論 → 理由・エピソード → 学び・入社後の活かし方 の順にまとめると話しやすくなります。" onChange={e=>change({answer:e.target.value})}/><small>{draft.data.answer.length}字 · 話すと約{Math.max(1,Math.round(draft.data.answer.length/300*60))}秒（1分≒300字）</small></label>
        <label className="form-field"><span>話すときのポイント・深掘り対策</span><Textarea rows={4} value={draft.data.points} maxLength={4000} placeholder="例：数字（参加人数・改善率）を必ず入れる／「なぜそうしたか」を聞かれたら〜" onChange={e=>change({points:e.target.value})}/></label>
      </fieldset>{error&&<div className="notice error" role="alert"><p>{error}</p></div>}
      <div className="editor-footer"><div>{draft.version>0&&<Button variant="ghost" type="button" className="delete-action" disabled={busy||!online} onClick={()=>{const item=answers.find(a=>a.id===draft.id);if(item)void remove(item);}}><Trash2/><span>削除</span></Button>}</div><div><Button variant="outline" type="button" onClick={close} disabled={busy}>キャンセル</Button><Button type="submit" className="save-action" disabled={busy||!online}>{busy?<RefreshCw className="spinning"/>:<Check/>}{busy?'保存中…':'保存する'}</Button></div></div>
      </form></>}</DialogContent></Dialog>
  </>;
}
