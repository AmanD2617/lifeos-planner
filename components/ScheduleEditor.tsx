'use client';

import {createContext, useContext, useEffect, useState} from 'react';
import {CalendarRange, ChevronDown, Download, Plus, Trash2} from 'lucide-react';
import type {Plan, ScheduleBlock, ScheduleVersion} from '@/lib/contract';
import {dateKey, formatDate, localDate} from '@/lib/planner';
import {saveSchedule, scheduleAt, scheduleIssue} from '@/lib/schedule';
import {Button} from './ui/button';
import {Modal} from './ui/dialog';

// Keep a dirty dialog mounted if a background sync discovers an expired session.
export const ScheduleSession = createContext<{expired:boolean; setDirty:(dirty:boolean)=>void}>({
  expired:false, setDirty:()=>{},
});

type Props = {plan:Plan; change:(next:Plan)=>void; today:string; date:string; disabled?:boolean};
type Draft = {from:string; original?:ScheduleVersion[]; initial:ScheduleBlock[]};
const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const weekdays = [1,2,3,4,5];
const weekend = [6,0];
const week = [...weekdays,...weekend];
const kinds = {focus:'Focus', routine:'Routine', break:'Break', note:'Untimed note'};

function repeatLabel(selected:number[]) {
  if(selected.length===7)return 'Every day';
  if(selected.length===5 && weekdays.every(day=>selected.includes(day)))return 'Weekdays';
  if(selected.length===2 && weekend.every(day=>selected.includes(day)))return 'Weekends';
  return week.filter(day=>selected.includes(day)).map(day=>days[day].slice(0,3)).join(', ') || 'Choose days';
}

function downloadDraft(from:string, blocks:ScheduleBlock[]) {
  const data = JSON.stringify({from,blocks},null,2);
  const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schedule-draft-'+from+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

type BlockProps = {
  block:ScheduleBlock;
  open:boolean;
  blocked:boolean;
  toggle:()=>void;
  update:(patch:Partial<ScheduleBlock>)=>void;
  remove:()=>void;
};

function Block({block,open,blocked,toggle,update,remove}:BlockProps) {
  const {title,kind,days:selected,minutes,start,light} = block;
  // Keep overrides available if inclusion is toggled off and on before saving.
  const [previous,setPrevious] = useState(light);
  function include(checked:boolean) {
    if(!checked)setPrevious(light);
    update({light:checked ? previous??{} : undefined});
  }

  function changeKind(next:ScheduleBlock['kind']) {
    if(light)setPrevious(light);
    update({
      kind:next,
      light:next==='focus' ? previous : undefined,
      start:next==='note' ? undefined : start,
      minutes:next==='note' ? 0 : minutes||30,
    });
  }

  return <section className={'min-w-0 rounded-xl border '+(open?'border-[var(--accent-border)]':'border-[var(--border-subtle)]')}>
    <div className="flex items-center gap-1 px-2">
      <button type="button" aria-expanded={open} onClick={toggle}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-3 pl-1 text-left">
        <ChevronDown size={16} className={'shrink-0 text-[var(--text-muted)] '+(open?'rotate-180':'')}/>
        <span className="min-w-0">
          <strong className="block truncate text-sm font-semibold">{title.trim()||'New block'}</strong>
          <span className="block text-xs leading-5 text-[var(--text-secondary)] tabular-nums">
            {kind!=='note' && <>{start||'Set time'} · {minutes}m · </>}
            {kind!=='focus' && <>{kinds[kind]} · </>}{repeatLabel(selected)}
          </span>
        </span>
      </button>
      {kind==='focus'&&<label className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 hover:bg-[var(--bg-muted)]">
        <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!!light} disabled={blocked}
          aria-label={open?'Include in Light':'Include '+title+' in Light'} onChange={e=>include(e.target.checked)}/>
        <span className="text-xs">Light{light && <span className="block text-center font-normal">{light.minutes??minutes}m</span>}</span>
      </label>}
    </div>
    {open&&<div className="grid min-w-0 gap-3 border-t border-[var(--border-subtle)] p-3">
      <label>Title<input className="field" required maxLength={120} value={title} readOnly={blocked}
        placeholder="Name this block" onChange={e=>update({title:e.target.value})}/></label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <label className="col-span-2 sm:col-span-1">Type
          <select className="field" value={kind} disabled={blocked} onChange={e=>changeKind(e.target.value as ScheduleBlock['kind'])}>
            {Object.entries(kinds).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {kind!=='note'&&<>
          <label>Start<input className="field tabular-nums" type="time" required value={start??''}
            readOnly={blocked} onChange={e=>update({start:e.target.value})}/></label>
          <label>Minutes<input className="field tabular-nums" type="number" min={1} max={1440}
            required value={minutes||''} readOnly={blocked} onChange={e=>update({minutes:Number(e.target.value)})}/></label>
        </>}
      </div>
      <fieldset className="min-w-0" disabled={blocked}>
        <legend className="text-[13px] font-semibold">Repeat on</legend>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {week.map(day=><button type="button" key={day} aria-label={days[day]} aria-pressed={selected.includes(day)}
            className="weekday border border-[var(--border-subtle)]" onClick={()=>update({days:selected.includes(day)
              ? selected.filter(d=>d!==day) : [...selected,day]})}>{days[day].slice(0,2)}</button>)}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4">
          {[weekdays,weekend,week].map(group=><button key={group.length} type="button" onClick={()=>update({days:group})}
            className="min-h-8 text-xs font-medium text-[var(--text-secondary)] underline underline-offset-4">{repeatLabel(group)}</button>)}
        </div>
      </fieldset>
      <label>Details<textarea className="field" rows={2} maxLength={1000} readOnly={blocked}
        value={block.detail??''} onChange={e=>update({detail:e.target.value||undefined})}/></label>
      {light&&<div className="grid min-w-0 gap-3 rounded-xl bg-[var(--accent-soft)] p-3">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label>Light minutes<input type="number" min={1} max={minutes} className="field" readOnly={blocked}
            placeholder={String(minutes)} value={light.minutes??''}
            onChange={e=>update({light:{...light,minutes:e.target.value===''?undefined:Number(e.target.value)}})}/></label>
          <label>Light order<input type="number" min={1} max={100} className="field" readOnly={blocked}
            placeholder="Auto" value={light.order??''}
            onChange={e=>update({light:{...light,order:e.target.value===''?undefined:Number(e.target.value)}})}/></label>
        </div>
        <p className="sub">Leave blank to keep the Regular duration and order. Set order to 1 to go first.</p>
        <label>Light details<textarea className="field" rows={2} maxLength={1000} readOnly={blocked}
          placeholder="Use Regular details" value={light.detail??''}
          onChange={e=>update({light:{...light,detail:e.target.value||undefined}})}/></label>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="small" variant="ghost" className="text-[var(--danger-text)]" disabled={blocked}
          onClick={()=>{if(!title.trim()||window.confirm('Remove “'+title+'” from this schedule?'))remove()}}>
          <Trash2 size={15}/>Remove
        </Button>
        <Button size="small" variant="outline" onClick={toggle}>Collapse</Button>
      </div>
    </div>}
  </section>;
}

function Editor({plan,change,today,disabled,draft,close}:Props & {draft:Draft; close:()=>void}) {
  const {from,initial,original} = draft;
  const [blocks,setBlocks] = useState(initial);
  const [expanded,setExpanded] = useState('');
  const [error,setError] = useState('');
  const {expired,setDirty} = useContext(ScheduleSession);
  const dirty = JSON.stringify(blocks)!==JSON.stringify(initial);
  const next = original?.find(version=>version.from>from);
  const conflict = disabled || (original!==plan.schedule && JSON.stringify(original)!==JSON.stringify(plan.schedule));
  const warning = expired ? 'Your session expired.'
    : conflict ? 'The cloud plan changed.'
    : from<today ? 'The start date has passed.' : '';
  const blocked = !!warning;
  const issue = error||scheduleIssue(blocks);

  useEffect(()=>{
    if(!expired)setDirty(dirty);
  },[dirty,expired,setDirty]);
  useEffect(()=>()=>setDirty(false),[setDirty]);
  useEffect(()=>{
    if(!dirty)return;
    const warn = (event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  function dismiss() {
    if(!dirty || window.confirm('Discard your unsaved schedule changes?'))close();
  }

  function edit(updated:ScheduleBlock[]) {
    if(blocked)return;
    setError('');
    setBlocks(updated);
  }

  function add() {
    const id = crypto.randomUUID();
    edit([...blocks,{id,title:'',days:[localDate(from).getDay()],kind:'focus',minutes:30}]);
    setExpanded(id);
    requestAnimationFrame(()=>{
      const panel = document.getElementById('schedule-'+id);
      panel?.querySelector<HTMLInputElement>('input[required]')?.focus({preventScroll:true});
      panel?.scrollIntoView({block:'start'});
    });
  }

  function save() {
    if(blocked||issue||!dirty)return;
    if(from<dateKey(new Date())) {
      setError('The start date has passed. Copy your edits and reopen the schedule.');
      return;
    }
    if(!blocks.length&&!window.confirm('Clear all recurring blocks from this date?'))return;
    try {
      change(saveSchedule(plan,from,blocks));
      close();
    } catch(reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your schedule. Copy your edits before closing.');
    }
  }

  return <Modal title="Edit schedule" close={dismiss}>
    <p className="mb-1 text-sm font-semibold">From {formatDate(from,{dateStyle:'long'})}
      {next&&<> until {formatDate(next.from,{dateStyle:'long'})}</>}</p>
    <p className="sub">These blocks replace the weekly plan from this date. Earlier days and one-off tasks stay unchanged.</p>
    <p className="sub mt-2">Only focus blocks count toward your goal. Choose Light on essentials to group them together. Allow up to three hours, including a 10-minute break after the first of two or more blocks.</p>
    <div className="my-4 grid min-w-0 gap-2">
      {blocks.map(block=><div className="min-w-0 scroll-mt-3" id={'schedule-'+block.id} key={block.id}>
        <Block block={block} open={expanded===block.id} blocked={blocked}
          toggle={()=>setExpanded(expanded===block.id?'':block.id)}
          update={patch=>edit(blocks.map(item=>item.id===block.id?{...item,...patch}:item))}
          remove={()=>{edit(blocks.filter(item=>item.id!==block.id));setExpanded('')}}/>
      </div>)}
      {!blocks.length&&<div className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center">
        <CalendarRange size={22} className="mx-auto mb-2 text-[var(--accent)]"/>
        <p className="text-sm font-semibold">No recurring blocks</p>
        <p className="sub mt-1">Add a focus block, routine, break or untimed note.</p>
      </div>}
      <Button variant="outline" disabled={blocked||blocks.length>=100} onClick={add}>
        <Plus size={16}/>{blocks.length>=100?'100 block limit':'Add block'}
      </Button>
    </div>
    <div className="sticky -bottom-5 -mb-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pt-3 pb-5 sm:-bottom-7 sm:-mb-7 sm:pb-7">
      {(blocked||issue)&&<div role="alert" className="mb-3 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-sm text-[var(--warning-text)] [overflow-wrap:anywhere]">
        {blocked ? <>{warning} {dirty&&'Download your edits for reference before closing. '}{expired?'Sign in again to make changes.':'Reopen the editor to make changes.'}</> : issue}
      </div>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={dismiss}>{blocked?'Close':'Cancel'}</Button>
        {blocked&&dirty&&<Button onClick={()=>downloadDraft(from,blocks)}><Download size={16}/>Download draft</Button>}
        <Button disabled={blocked||!!issue||!dirty} onClick={save}>Save schedule</Button>
      </div>
    </div>
  </Modal>;
}

export default function ScheduleEditor(props:Props) {
  const [draft,setDraft] = useState<Draft>();
  const {today,date,plan,disabled} = props;
  function open() {
    const from = date<today ? today : date;
    setDraft({from,original:plan.schedule,initial:scheduleAt(plan,from)?.blocks??[]});
  }
  return <>
    <Button type="button" size="small" variant="outline" disabled={disabled} onClick={open}>
      <CalendarRange size={16}/>Edit schedule
    </Button>
    {draft&&<Editor {...props} draft={draft} close={()=>setDraft(undefined)}/>}
  </>;
}
