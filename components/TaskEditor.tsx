'use client';

import {useEffect,useState} from 'react';
import {Pencil, Plus, Trash2} from 'lucide-react';
import type {Plan,PersonalTask} from '@/lib/contract';
import {changeTask,dailyLimit,formatDate,taskChanged,type TaskSelection} from '@/lib/planner';
import {Button} from './ui/button';
import {Modal} from './ui/dialog';

export type TaskActions={
  edit:(selection:TaskSelection)=>void;
  toggle:(date:string,task:PersonalTask)=>void;
};

export function AddTask({edit,date}:{edit:TaskActions['edit'];date:string}) {
  return <Button size="small" data-testid="add-task" onClick={()=>edit({date})}>
    <Plus size={16}/>Add task
  </Button>;
}

export function TaskRows({date,items,actions}:{date:string;items?:PersonalTask[];actions:TaskActions}) {
  return items?.map(task=><div key={task.id} className="flex items-center gap-2">
    <label className="task min-w-0 flex-1">
      <input type="checkbox" className="accent-[var(--accent)]" data-testid="custom-toggle" checked={task.done} onChange={()=>actions.toggle(date,task)}/>
      <span className="min-w-0 flex-1">
        <strong className="block [overflow-wrap:anywhere]">{task.title}</strong>
        {(task.pinned||task.priority===1||task.deadline)&&<span className="mt-1 flex flex-wrap gap-1.5">
          {task.pinned&&<span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--text-secondary)]">Pinned</span>}
          {task.priority===1&&<span className="inline-flex items-center rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--warning-text)]">High priority</span>}
          {task.deadline&&<span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--text-secondary)] tabular-nums">Due {task.deadline}</span>}
        </span>}
      </span>
      <span className="text-xs text-[var(--text-muted)] tabular-nums">{task.minutes}m</span>
    </label>
    <Button size="icon" variant="ghost" data-testid="edit-task" aria-label={'Edit '+task.title}
      onClick={()=>actions.edit({date,original:task})}><Pencil size={16}/></Button>
  </div>);
}

type EditorProps={plan:Plan;selection:TaskSelection;close:()=>void;save:(plan:Plan,date:string)=>void};

export function TaskEditor({selection,plan,save,close}:EditorProps) {
  const initial=selection.original;
  const [title,setTitle]=useState(initial?.title??'');
  const [date,setDate]=useState(selection.date);
  const [duration,setDuration]=useState(String(initial?.minutes??30));
  const [priority,setPriority]=useState(initial?.priority??2);
  const [deadline,setDeadline]=useState(initial?.deadline??'');
  const [pinned,setPinned]=useState(initial?.pinned??false);
  const [mode,setMode]=useState<'edit'|'delete'|'conflict'>('edit');
  const blocked=mode==='conflict'||taskChanged(plan,selection);
  if(blocked&&mode!=='conflict')setMode('conflict');
  const dirty=title!==(initial?.title??'')||date!==selection.date||duration!==String(initial?.minutes??30)
    || priority!==(initial?.priority??2)||deadline!==(initial?.deadline??'')||pinned!==(initial?.pinned??false);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const dismiss=()=>{if(!dirty||window.confirm('Discard your task changes?'))close()};
  const minutes=Number(duration);
  const target=plan.days[date]?.custom??[];
  const moving=!initial||date!==selection.date;
  const full=moving&&target.length>=dailyLimit;
  const duplicate=moving&&initial&&target.some(item=>item.id===initial.id);
  const valid=!blocked&&!duplicate&&!full&&!!title.trim()&&!!date&&Number.isInteger(minutes)&&minutes>=1&&minutes<=1440;

  function commit(next:PersonalTask|null,destination:string) {
    if(blocked)return;
    const result=changeTask(plan,selection,destination,next);
    if(result)save(result,destination);
    else setMode('conflict');
  }

  if(mode==='delete'&&!blocked&&initial)return <Modal title="Delete task?" close={()=>setMode('edit')}>
    <p className="text-[var(--text-secondary)] [overflow-wrap:anywhere]">Remove “{initial.title}” from {formatDate(selection.date,{dateStyle:'long'})}?</p>
    <div className="mt-5 flex justify-end gap-2">
      <Button variant="outline" onClick={()=>setMode('edit')}>Keep task</Button>
      <Button variant="danger" data-testid="confirm-delete-task" onClick={()=>commit(null,selection.date)}>Delete task</Button>
    </div>
  </Modal>;
  return <Modal title={blocked?'Task changed':initial?'Edit task':'Add task'} close={dismiss}>
    {blocked&&<p role="alert" className="mb-4 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-sm text-[var(--warning-text)]">This task changed on another device. Copy your draft before closing, then reopen the latest version.</p>}
    <form className="grid gap-4" onSubmit={e=>{
      e.preventDefault();
      if(valid){
        const done=initial?.done??false;
        const next:PersonalTask={
          id:initial?.id??crypto.randomUUID(),
          title:title.trim(),
          minutes,
          done,
          priority,
          pinned,
          ...(done&&initial?.completedAt?{completedAt:initial.completedAt}:{}),
          ...(deadline?{deadline}:{}),
        };
        commit(next,date);
      }
    }}>
      <label className="text-[var(--text-primary)]">Task title<input data-testid="task-title" className="field" readOnly={blocked} required maxLength={200}
        placeholder="What do you want to do?" value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-[var(--text-primary)]">Date<input type="date" data-testid="task-date" min="1000-01-08" max="9999-12-24" required readOnly={blocked}
          className="field tabular-nums" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="text-[var(--text-primary)]">Minutes<input type="number" data-testid="task-minutes" required min={1} max={1440} step={1} readOnly={blocked}
          className="field tabular-nums" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-[var(--text-primary)]">Priority<select disabled={blocked} className="field" value={priority} onChange={e=>setPriority(Number(e.target.value))}>
          <option value={1}>High</option><option value={2}>Normal</option><option value={3}>Low</option>
        </select></label>
        <label className="text-[var(--text-primary)]">Deadline (optional)<input type="date" max="9999-12-31" readOnly={blocked} className="field tabular-nums"
          value={deadline} onChange={e=>setDeadline(e.target.value)}/></label>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
        <input type="checkbox" className="size-4 accent-[var(--accent)]" disabled={blocked} checked={pinned} onChange={e=>setPinned(e.target.checked)}/>
        Pin task and exclude from cleanup
      </label>
      {full&&<p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">That day already has {dailyLimit} personal tasks. Choose another date.</p>}
      {duplicate&&<p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">This task already exists on that date.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {initial&&<Button type="button" data-testid="delete-task" disabled={blocked} variant="ghost" className="mr-auto px-2 text-[var(--danger-text)]"
          onClick={()=>setMode('delete')}><Trash2 size={16}/>Delete</Button>}
        <Button type="button" variant="outline" onClick={dismiss}>Cancel</Button>
        <Button data-testid="save-task" type="submit" disabled={!valid}>Save task</Button>
      </div>
    </form>
  </Modal>;
}
