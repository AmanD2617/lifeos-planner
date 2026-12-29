'use client';

import { useEffect, useRef, useState } from 'react';
import { ListOrdered, Undo2 } from 'lucide-react';
import type { Plan, PersonalTask } from '@/lib/contract';
import { focusPreview, providers, rankSelected, reorder, type Provider } from '@/lib/focus';
import { Modal } from './ui/dialog';
import { Button } from './ui/button';

type Props = {plan: Plan; change: (p: Plan) => void; date: string};

export function Focus({plan, change, date}: Props) {
  const [base, open] = useState<Plan>();
  const [undo, remember] = useState<{after:Plan; previous:PersonalTask[]; day:string}>();
  return <div className="flex flex-wrap gap-2">
    <Button onClick={()=>open(plan)}><ListOrdered size={17}/> Plan my day</Button>
    {undo && undo.after === plan && undo.day === date &&
      <Button variant="outline" onClick={()=>{
        const result = reorder(plan, undo.after, date, undo.previous);
        if (result) change(result);
        remember(undefined);
      }}><Undo2 size={16}/> Undo order</Button>}
    {base && <Planner key={date} base={base} date={date} stale={plan !== base}
      close={()=>open(undefined)} apply={order=>{
        const result = reorder(plan,base,date,order);
        if (!result) return;
        remember({day:date, after:result, previous:base.days[date].custom ?? []});
        change(result);
        open(undefined);
      }}/>}
  </div>;
}

type PreviewProps = {
  base:Plan; date:string; stale:boolean; close:()=>void; apply:(tasks:PersonalTask[])=>void;
};

function Planner({base,date,stale,close,apply}: PreviewProps) {
  const tasks = base.days[date]?.custom ?? [];
  const flexible = tasks.filter(t => !t.done && !t.pinned);
  const [minutes, setMinutes] = useState('60');
  const [provider, setProvider] = useState<Provider>('OpenAI');
  const [model, setModel] = useState('');
  const [secret, setSecret] = useState('');
  const [goal, setGoal] = useState('');
  const [ids, select] = useState<string[]>([]);
  const [ranking, setRanking] = useState<string[] | null>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(()=>()=>request.current?.abort(), [stale]);
  const selected = flexible.filter(t=>ids.includes(t.id));
  const preview = focusPreview(tasks,Number(minutes),date,ranking ?? []);
  const changed = preview.order.some((t,i)=>t !== tasks[i]);

  async function suggest() {
    if (stale || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const result = await rankSelected({provider, model, key:secret, goal, selected, signal:controller.signal});
    if (!controller.signal.aborted) {
      setRanking(result);
      setBusy(false);
    }
  }

  return <Modal title="Plan my day" close={close}>
    {stale ? <p role="alert">Your plan changed. Close and reopen this preview to use the latest tasks.</p> :
      !tasks.some(t=>!t.done) ? <p>Add a personal task for {date} to start planning.</p> :
      <div className="grid gap-4 text-sm">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-36">Available minutes
            <input type="number" className="field" min={0} max={1440} step={1} value={minutes}
              onChange={e=>setMinutes(e.target.value)}/>
          </label>
          {[20,60,90].map(n=><Button key={n} size="small" variant="outline" onClick={()=>setMinutes(String(n))}>{n}m</Button>)}
        </div>
        <p className="text-slate-600">Personal tasks · {date}. Local order favors due dates, priority and short tasks. Pins reserve time and stay in place.</p>
        {flexible.length > 1 && <details className="border-y border-slate-200 py-3">
          <summary className="font-semibold text-teal-800 cursor-pointer">Optional AI ranking</summary>
          <fieldset disabled={busy} className="grid gap-3 mt-3 min-w-0" onChange={()=>setRanking(undefined)}>
            <label>Goal<input className="field" placeholder="Prepare for an interview" maxLength={400}
              value={goal} onChange={e=>setGoal(e.target.value)}/></label>
            <p>Choose at least two tasks. Only their relative order can change with AI.</p>
            {flexible.map(t=><label key={t.id} className="flex items-center gap-2 [overflow-wrap:anywhere]">
              <input type="checkbox" checked={ids.includes(t.id)}
                onChange={e=>select(e.target.checked ? [...ids,t.id] : ids.filter(id=>id!==t.id))}/>
              {t.title} · {t.minutes}m
            </label>)}
            <label>Provider<select className="field" value={provider} onChange={e=>{
              setSecret(''); setModel(''); setProvider(e.target.value as Provider);
            }}>{Object.keys(providers).map(name=><option key={name}>{name}</option>)}</select></label>
            <label>Model ID<input className="field" value={model} placeholder="From your provider" maxLength={120}
              onChange={e=>setModel(e.target.value)}/></label>
            <label>{provider} API key<input type="password" autoComplete="off" spellCheck={false} className="field" value={secret}
              onChange={e=>setSecret(e.target.value)}/></label>
            <p className="text-xs text-slate-600">This sends your goal, checked titles and minutes directly to {provider} with your key. Provider fees and retention policies may apply. LifeOS clears the key when this dialog closes.</p>
            <Button variant="outline" disabled={!secret.trim() || !model.trim() || !goal.trim() || selected.length<2}
              onClick={suggest}>Send selection to {provider}</Button>
          </fieldset>
        </details>}
        <div role="status">
          {busy ? <Button variant="outline" onClick={()=>{
            request.current?.abort(); setBusy(false); setRanking(undefined);
          }}>Cancel AI request</Button> : ranking === null ? 'AI unavailable. Showing the local plan.' :
            ranking ? <Button variant="ghost" onClick={()=>setRanking(undefined)}>AI order applied to preview · Reset</Button> : null}
        </div>
        {!minutes || !Number.isInteger(+minutes) || +minutes<0 || +minutes>1440 ?
          <p role="alert">Enter 0 to 1,440 whole minutes.</p> : !preview.valid ?
          <p role="alert">Your pins need {preview.used} minutes. Increase the budget or unpin a task.</p> : <>
            <Group heading={'Fits now · '+preview.used+' min'} tasks={preview.now}/>
            {preview.later.length>0 && <Group heading="Outside the time budget" tasks={preview.later}/>}
          </>}
        <p className="text-xs text-slate-600">Only the order changes. All tasks stay on this date. Undo is available until your next change.</p>
        <div className="flex flex-wrap gap-2 justify-end">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button disabled={!minutes || !changed || !preview.valid || busy} onClick={()=>apply(preview.order)}>
            {changed ? 'Apply order' : 'Order unchanged'}
          </Button>
        </div>
      </div>}
  </Modal>;
}

function Group({heading,tasks}:{heading:string; tasks:PersonalTask[]}) {
  return <section>
    <h3 className="font-bold text-teal-900">{heading}</h3>
    {tasks.map(t=><div key={t.id} className="flex justify-between gap-3 py-2 border-b border-slate-100">
      <div className="min-w-0 [overflow-wrap:anywhere]">{t.title}
        <div className="text-xs text-slate-500">{[t.pinned && 'Pinned', t.deadline && 'Due '+t.deadline, t.priority && 'P'+t.priority].filter(Boolean).join(' · ')}</div>
      </div>
      <span className="shrink-0 tabular-nums">{t.minutes}m</span>
    </div>)}
  </section>;
}
