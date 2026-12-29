import {useState} from 'react';
import {Bell, BriefcaseBusiness, ChevronRight, Plus, Search, Trash2} from 'lucide-react';
import {channels, cutoff, stages, type Job} from '@/lib/contract';
import {due, formatDate, stats} from '@/lib/planner';
import {Button} from './ui/button';
import {Modal} from './ui/dialog';

type Props={jobs:Job[];today:string;save:(jobs:Job[])=>void;showDue:boolean;toggleDue:()=>void};

function JobForm({initial,stale,save,remove,close}:{initial:Job;stale:boolean;save:(job:Job)=>void;remove?:()=>void;close:()=>void}) {
  const [job,setJob]=useState(initial);
  const [mode,setMode]=useState<'edit'|'delete'|'conflict'>('edit');
  // Once the original changes, never revive a pending deletion, even if a later poll matches.
  if(stale && mode!=='conflict') setMode('conflict');
  const blocked=stale || mode==='conflict';
  const dismiss=()=>{
    if(!blocked || job===initial || window.confirm('Discard your unsaved application draft?')) close();
  };
  const field=(key:keyof Job)=>({
    value:job[key],
    onChange:(e:{target:{value:string}})=>setJob({...job,[key]:e.target.value}),
  });
  if(mode==='delete'&&!blocked) return <Modal title="Delete application?" close={()=>setMode('edit')}>
    <p className="break-words text-[var(--text-secondary)]">Remove {job.company} · {job.role} and its notes? This can’t be undone.</p>
    <div className="mt-5 flex justify-end gap-2">
      <Button variant="outline" onClick={()=>setMode('edit')}>Keep</Button>
      <Button variant="danger" onClick={remove}>Delete</Button>
    </div>
  </Modal>;
  return <Modal title={blocked?'Application changed':remove?'Edit application':'New application'} close={dismiss}>
    {blocked&&<p role="alert" className="mb-4 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-sm text-[var(--warning-text)]">
      This application changed or was removed on another device. Copy your draft before closing, then check the latest applications.
    </p>}
    <form className="grid gap-4" onSubmit={e=>{
      e.preventDefault();
      if(!blocked&&job.company.trim()&&job.role.trim())save({...job,company:job.company.trim(),role:job.role.trim()});
    }}>
      <label className="text-[var(--text-primary)]">Company<input readOnly={blocked} className="field" data-testid="company" required maxLength={256} {...field('company')}/></label>
      <label className="text-[var(--text-primary)]">Role<input readOnly={blocked} className="field" data-testid="role" required maxLength={256} {...field('role')}/></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-[var(--text-primary)]">Stage<select disabled={blocked} className="field" {...field('stage')}>{stages.map(s=><option key={s}>{s}</option>)}</select></label>
        <label className="text-[var(--text-primary)]">Channel<select disabled={blocked} className="field" {...field('channel')}>{channels.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="text-[var(--text-primary)]">Applied<input readOnly={blocked} type="date" min={cutoff} max="9999-12-31" className="field tabular-nums" {...field('applied')}/></label>
        <label className="text-[var(--text-primary)]">Follow-up<input readOnly={blocked} type="date" min="1000-01-01" max="9999-12-31" className="field tabular-nums" {...field('next')}/></label>
      </div>
      <label className="text-[var(--text-primary)]">Notes<textarea readOnly={blocked} rows={3} className="field" maxLength={16000} {...field('note')}/></label>
      <div className="flex justify-between gap-2">
        {remove&&<Button type="button" variant="ghost" disabled={blocked} className="text-[var(--danger-text)]" onClick={()=>setMode('delete')}><Trash2 size={16}/>Delete</Button>}
        <Button type="submit" data-testid="save-job" className="ml-auto" disabled={blocked||!job.company.trim()||!job.role.trim()}>Save application</Button>
      </div>
    </form>
  </Modal>;
}

export function Jobs({jobs,today,save,showDue,toggleDue}:Props) {
  const [search,setSearch]=useState('');
  const [stage,setStage]=useState('');
  const [channel,setChannel]=useState('');
  const [editor,setEditor]=useState<{index:number;original?:Job}|null>(null);
  const index=editor?.index??-1;
  const stale=index>=0 && (!jobs[index] || (Object.keys(jobs[index]) as (keyof Job)[])
    .some(key=>jobs[index][key]!==editor?.original?.[key]));
  const totals=stats(jobs,today);
  const filtered=jobs.map((job,i)=>({job,i})).filter(({job})=>
    [job.company,job.role,job.note].join(' ').toLowerCase().includes(search.trim().toLowerCase()) &&
    (!stage||stage===job.stage)&&(!channel||channel===job.channel)&&(!showDue||due(job,today))
  ).sort(({job:a},{job:b})=>showDue?a.next.localeCompare(b.next):b.applied.localeCompare(a.applied));
  const close=()=>setEditor(null);
  return <div className="space-y-5">
    <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] sm:p-7">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="kicker text-[var(--accent)]">PIPELINE</p>
          <h2 className="mt-1 text-lg font-bold sm:text-xl">Applications</h2>
        </div>
        <Button
          className="bg-[var(--accent)] px-3 text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
          data-testid="new-job"
          onClick={()=>setEditor({index:-1})}
        >
          <Plus size={18}/>Add job
        </Button>
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {Object.entries({'Total':totals.total,'On-campus':totals.on,'Off-campus':totals.off,'Unknown':totals.unknown,'Active':totals.active,'Offers':totals.offers}).map(([label,n])=>
          <div key={label} className="flex flex-col-reverse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
            <dd className="text-2xl font-semibold text-[var(--text-primary)] tabular-nums">{n}</dd>
          </div>)}
      </dl>
      <p className="mt-4 text-xs text-[var(--text-muted)]">Counts exclude entries marked Verify.</p>
    </section>
    <section className="panel">
      <div className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative col-span-2 lg:col-span-1">
          <Search className="absolute top-3.5 left-3 text-[var(--text-muted)]" size={17}/>
          <input type="search" className="field pl-10!" placeholder="Search company, role or notes" aria-label="Search applications" value={search} onChange={e=>setSearch(e.target.value)}/>
        </div>
        <select className="field" aria-label="Filter stage" value={stage} onChange={e=>setStage(e.target.value)}>
          <option value="">All stages</option>{stages.map(s=><option key={s}>{s}</option>)}
        </select>
        <select className="field" aria-label="Filter channel" value={channel} onChange={e=>setChannel(e.target.value)}>
          <option value="">All channels</option>{channels.map(c=><option key={c}>{c}</option>)}
        </select>
        <Button className="col-span-2 lg:col-span-1" variant={showDue?'default':'outline'} aria-pressed={showDue} onClick={toggleDue}>
          <Bell size={16}/>Follow-ups due (<span className="tabular-nums">{totals.due}</span>)
        </Button>
      </div>
      <div className="divide-y divide-[var(--border-subtle)]">
        {filtered.map(({job,i})=><button key={i} className="flex w-full items-center gap-3 rounded-xl px-2 py-4 text-left transition-colors hover:bg-[var(--bg-hover)]" onClick={()=>setEditor({index:i,original:job})}>
          <span className="hidden size-11 shrink-0 place-items-center rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] font-bold text-[var(--accent)] sm:grid">{job.company.slice(0,2).toUpperCase()}</span>
          <span className="min-w-0 flex-1 break-words">
            <strong className="block text-[15px] text-[var(--text-primary)]">{job.company}</strong>
            <span className="sub block">{job.role} · {job.channel}</span>
            {job.applied&&<span className="sub block tabular-nums">Applied {formatDate(job.applied,{dateStyle:'medium'})}</span>}
          </span>
          <span className="text-right">
            <span className="inline-flex rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-xs font-semibold text-[var(--accent)]">{job.stage}</span>
            {job.next&&<span className={`mt-1 block text-xs tabular-nums ${due(job,today)?'font-bold text-[var(--warning-text)]':'text-[var(--text-muted)]'}`}>Follow up {formatDate(job.next)}</span>}
          </span>
          <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]"/>
        </button>)}
      </div>
      {!filtered.length&&<div className="py-12 text-center">
        <BriefcaseBusiness className="mx-auto mb-3 text-[var(--text-muted)]"/>
        <h2 className="font-semibold text-[var(--text-primary)]">{jobs.length?'No matching applications':'No applications yet'}</h2>
        <p className="sub mt-1">{jobs.length?'Change your filters to see more roles.':'Add a job to start tracking your search.'}</p>
      </div>}
    </section>
    {editor&&<JobForm stale={stale} initial={editor.original??{company:'',role:'',channel:'Off-campus',stage:'Applied',applied:today>=cutoff?today:'',next:'',note:''}}
      close={close} remove={index<0?undefined:()=>{save(jobs.filter((_,i)=>i!==index));close()}}
      save={job=>{save(index<0?[job,...jobs]:jobs.map((j,i)=>i===index?job:j));close()}}/>}
  </div>;
}
