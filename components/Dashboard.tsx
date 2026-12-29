'use client';

import {useState} from 'react';
import {
  ArrowUpRight, Bell, BookOpen, BriefcaseBusiness, CalendarDays, CalendarRange,
  ChevronLeft, ChevronRight, Clock3, Cloud, CodeXml, Download, Dumbbell, Feather,
  GitBranch, Handshake, LayoutGrid, ListChecks, LogOut, MessagesSquare, Network,
  NotebookPen, SquareTerminal, Target, Upload,
} from 'lucide-react';
import type {DashboardProps, Day, Plan} from '@/lib/contract';
import {books,dateKey,formatDate,pagePace,progress,plannedMinutes,changeTask,type TaskSelection,reading,shift,stats,tasks,weekDays,weekIndex,weeks} from '@/lib/planner';
import {Landscape,Mark} from './Landscape';
import {Button} from './ui/button';
import {Jobs} from './Jobs';
import {AddTask,TaskEditor,TaskRows,type TaskActions} from './TaskEditor';

const tabs = [
  {label:'Daily plan',icon:LayoutGrid},
  {label:'Weekly plan',icon:CalendarRange},
  {label:'Goals',icon:Target},
  {label:'Jobs',icon:BriefcaseBusiness},
];
const symbols=[BriefcaseBusiness,SquareTerminal,CodeXml,MessagesSquare,Network,GitBranch,Handshake,Dumbbell,BookOpen,Feather];
type CalendarProps={legacy:boolean;date:string;today:string;pick:(key:string)=>void;plan:Plan};

function Calendar({date,today,pick,plan,legacy}:CalendarProps) {
  return <section className="panel calendar" aria-label="Choose day">
    <div className="flex items-center gap-1">
      <label className="relative inline-flex gap-2 items-center mr-auto">
        <CalendarDays size={18}/>{formatDate(date,{month:'long',year:'numeric'})}
        <input aria-label="Select date" className="absolute inset-0 size-full cursor-pointer opacity-0"
          type="date" min="1000-01-08" max="9999-12-24" value={date}
          onClick={event=>event.currentTarget.showPicker?.()}
          onChange={event=>{if(event.target.value && event.target.validity.valid)pick(event.target.value)}}/>
      </label>
      <Button size="small" variant="outline" onClick={()=>pick(today)}>Today</Button>
      <Button size="icon" className="size-8" variant="ghost" aria-label="Previous week" disabled={date<'1000-01-15'} onClick={()=>pick(shift(date,-7))}><ChevronLeft size={18}/></Button>
      <Button size="icon" className="size-8" variant="ghost" aria-label="Next week" disabled={date>'9999-12-17'} onClick={()=>pick(shift(date,7))}><ChevronRight size={18}/></Button>
    </div>
    <div className="grid grid-cols-7 mt-3 gap-1 sm:gap-2">
      {weekDays(date).map(d=>{
        const score=progress(d,plan.days[d],legacy);
        return <button className="weekday" key={d} aria-pressed={date===d}
          aria-current={today===d?'date':undefined}
          aria-label={formatDate(d,{dateStyle:'full'})+', '+score.done+' of '+score.total+' tasks'}
          onClick={()=>pick(d)}>
          {formatDate(d,{weekday:'short'})}<strong>{Number(d.slice(-2))}</strong>
          <span><i style={{width:score.percent+'%'}}/></span>
        </button>;
      })}
    </div>
  </section>;
}

function Checklist({date,day,update,legacy,actions}:{legacy:boolean;actions:TaskActions;date:string;day:Day;update:(patch:Day)=>void}) {
  const mode=day.mode??'Regular';
  const list=legacy?tasks(date,mode):[];
  const minutes=plannedMinutes(date,day,legacy);
  const count=list.length+(day.custom?.length??0);
  return <section className="panel">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="heading"><ListChecks size={21}/>Daily tasks</h2>
      <div className="flex gap-2 items-center flex-wrap">
      {legacy&&<div className="bg-[#f0f4f1] rounded-xl p-1">
        {(['Regular','Light'] as const).map(m=>
          <button key={m} aria-pressed={m===mode} onClick={()=>update({mode:m})}
            className="px-3 py-2 text-xs font-semibold rounded-lg aria-pressed:bg-white aria-pressed:shadow-sm">{m}</button>)}
      </div>}
      <AddTask date={date} edit={actions.edit}/>
      </div>
    </div>
    <p className="sub flex gap-1.5 items-center mt-2 mb-1"><Clock3 size={14}/>{Math.floor(minutes/60)}h {minutes%60}m planned · {count} {count===1?'task':'tasks'}</p>
    {!count&&<p className="mt-5 text-sm text-[#56716a]">Nothing planned yet. Add your first task for {formatDate(date)}.</p>}
    <div className="divide-y divide-[#edf0ee]">
      <TaskRows items={day.custom} date={date} actions={actions}/>
      {list.map(item=>{
        const Icon=symbols[item.id];
        return <label className="task" key={item.id}>
          <input data-testid="task-toggle" type="checkbox" checked={!!day[item.id]}
            onChange={e=>update({[item.id]:e.target.checked})}/>
          <span className={'tile hue'+item.id}><Icon size={19}/></span>
          <span className="flex-1"><strong>{item.title}</strong><span className="block sub">{item.detail}</span></span>
          <span className="text-xs text-[#60736e] tabular-nums">{item.minutes}m</span>
        </label>;
      })}
    </div>
  </section>;
}

function Overview({date,plan,today,pick,openJobs,change,legacy,actions}:CalendarProps & {actions:TaskActions;openJobs:(due:boolean)=>void;change:DashboardProps['change']}) {
  const day=plan.days[date]??{};
  const update=(patch:Day)=>change({...plan,days:{...plan.days,[date]:{...day,...patch}}});
  const pace=pagePace(date,day.pages);
  const summary=stats(plan.jobs,today);
  const score=progress(date,day,legacy);
  const week=legacy?weekIndex(date):-1;
  return <>
    <section className="hero">
      <Landscape/>
      <div className="relative">
        <p className="kicker text-[#ffe1a8]">{formatDate(date,{weekday:'long',day:'numeric',month:'long'})}</p>
        <h1 className="mt-2 font-extrabold tracking-tight text-3xl sm:text-[40px]">{legacy?'Hello, Aman':'Your day'}<span className="text-[#f5ca76]">.</span></h1>
        <p className="text-sm mt-2 text-[#e0eee8]">{week>=0?'Week '+(week+1)+' · '+weeks[week].title:'Your daily plan'}</p>
        <div className="max-w-[320px] mt-6">
          <div className="flex justify-between text-sm font-medium">
            <span>{score.done} of {score.total} tasks complete</span><strong className="text-[#ffdb96]">{score.percent}%</strong>
          </div>
          <div className="mt-2 rounded-full bg-white/25 h-2"><div className="rounded-full bg-[#f5ca76] h-full transition-all" style={{width:score.percent+'%'}}/></div>
        </div>
      </div>
    </section>
    <div className="overview">
      <div className="grid gap-5 content-start min-w-0">
        <Calendar {...{date,today,pick,plan,legacy}}/>
        <Checklist {...{date,day,update,legacy,actions}}/>
      </div>
      <div className="grid gap-5 content-start min-w-0">
        <section className="panel">
          <button className="heading justify-between w-full" onClick={()=>openJobs(false)}>
            <span className="flex gap-2 items-center"><BriefcaseBusiness size={19}/>Job search</span><ArrowUpRight size={18}/>
          </button>
          <dl className="grid grid-cols-3 my-5">
            {Object.entries({Total:summary.total,Active:summary.active,Offers:summary.offers}).map(([label,n])=>
              <div key={label} className="flex flex-col-reverse border-l border-[#e4ebe6] pl-4 first:pl-0 first:border-none">
                <dt className="sub">{label}</dt><dd className="text-2xl font-bold">{n}</dd>
              </div>)}
          </dl>
          <button className="flex items-center gap-2 bg-[#fdf3df] text-[#81500f] rounded-xl w-full text-[13px] font-semibold p-3 hover:bg-[#faeac7]" onClick={()=>openJobs(true)}>
            <Bell size={16}/>{summary.due} follow-up{summary.due===1?'':'s'} due<ChevronRight className="ml-auto" size={16}/>
          </button>
        </section>
        {legacy&&<section className="panel">
          <h2 className="heading"><BookOpen size={20}/>Reading</h2>
          <div className="flex items-center gap-4 my-4">
            <span aria-hidden className="book"><Mark/></span>
            <div><strong className="text-sm">Harry Potter</strong><p className="sub mt-1">{reading(date)}</p></div>
          </div>
          <label>Pages left across all three books<input className="field" inputMode="numeric" placeholder="Enter remaining pages" maxLength={256} value={day.pages??''} onChange={e=>update({pages:e.target.value})}/></label>
          {pace!==null&&<p className="sub mt-2">{pace===0?"All three books finished!":pace+" pages per day through 31 Jan 2027"}</p>}
        </section>}
        <section className="panel">
          <label><span className="heading"><NotebookPen size={19}/>Daily notes</span>
            <textarea data-testid="day-note" rows={5} maxLength={16000} className="field mt-4!" placeholder="What’s on your mind?" value={day.memo??''} onChange={e=>update({memo:e.target.value})}/>
          </label>
        </section>
      </div>
    </div>
  </>;
}

function Goals({plan,open,legacy}:{plan:Plan;open:(date:string)=>void;legacy:boolean}) {
  if(!legacy){
    const planned=Object.keys(plan.days).filter(d=>plan.days[d].custom?.length).sort();
    const items=planned.flatMap(d=>plan.days[d].custom??[]);
    return <section className="panel">
      <h2 className="heading"><Target size={20}/>Personal progress</h2>
      <p className="sub my-4">{items.length?items.filter(t=>t.done).length+' of '+items.length+' tasks completed':'Add a task to your daily or weekly plan to track your progress here.'}</p>
      {planned.map(d=>{
        const score=progress(d,plan.days[d],false);
        return <button key={d} onClick={()=>open(d)} className="flex items-center w-full text-sm gap-3 py-4 border-t border-[#e4ebe6]">
          {formatDate(d,{dateStyle:'medium'})}<span className="sub ml-auto">{score.done}/{score.total} tasks</span><ChevronRight size={16}/>
        </button>;
      })}
    </section>;
  }
  const dates=weeks.flatMap(w=>w.problems.map((_,i)=>shift(w.start,i)));
  return <div className="grid gap-5">
    <section className="panel">
      <p className="kicker text-[#43766d]">29 Dec 2026 – 31 Jan 2027</p>
      <h2 className="mt-2 text-2xl font-bold">January goals</h2>
      <p className="sub mt-1">Days completed across your five-week plan</p>
      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5 mt-6">
        {tasks(dates[0]).map(({title,id})=>{
          const count=dates.filter(d=>plan.days[d]?.[id]).length;
          const Icon=symbols[id];
          return <div key={id} className="flex gap-3 items-center">
            <span className={'tile hue'+id}><Icon size={19}/></span>
            <div className="flex-1">
              <div className="flex items-center justify-between text-sm"><strong>{title}</strong><span className="sub">{count} / {dates.length}</span></div>
              <div className="bg-[#edf3ef] rounded-full mt-2 h-2"><div className="bg-[#258270] h-full rounded-full" style={{width:100*count/dates.length+'%'}}/></div>
            </div>
          </div>;
        })}
      </div>
    </section>
    <section className="panel">
      <h2 className="heading"><BookOpen size={20}/>Harry Potter · 57 chapters</h2>
      {books.map((book,i)=>{
        const days=dates.filter(d=>reading(d).includes(book));
        return <button key={book} className="flex items-center w-full gap-3 text-left mt-4 hover:underline" onClick={()=>open(days[0])}>
          <span className="tile">{i+1}</span><span className="flex-1 text-sm font-semibold">{book}<span className="block sub">{formatDate(days[0])} – {formatDate(days[days.length-1])}</span></span><ChevronRight size={18}/>
        </button>;
      })}
    </section>
  </div>;
}

function Weekly({date,plan,pick,open,legacy,actions,today}:CalendarProps & {actions:TaskActions;open:(d:string)=>void}) {
  const dates=weekDays(date);
  const index=legacy?weekIndex(dates[6]):-1;
  const week=weeks[index];
  const scores=dates.map(d=>progress(d,plan.days[d],legacy));
  const minutes=dates.reduce((sum,d)=>sum+plannedMinutes(d,plan.days[d],legacy),0);
  return <section className="panel">
    <div className="flex flex-wrap justify-between gap-3 items-center">
      {legacy&&<div className="flex flex-wrap gap-2">{weeks.map((w,i)=>
        <Button variant={index===i?'default':'outline'} key={w.start} size="small" aria-pressed={index===i} onClick={()=>pick(w.start)}>Week {i+1}</Button>)}</div>}
      <div className="flex flex-wrap gap-1 items-center">
        <Button size="icon" variant="ghost" aria-label="Previous week" disabled={date<'1000-01-15'} onClick={()=>pick(shift(date,-7))}><ChevronLeft size={18}/></Button>
        <Button size="small" variant="outline" onClick={()=>pick(today)}>This week</Button>
        <Button size="icon" variant="ghost" aria-label="Next week" disabled={date>'9999-12-17'} onClick={()=>pick(shift(date,7))}><ChevronRight size={18}/></Button>
        <AddTask date={date} edit={actions.edit}/>
      </div>
    </div>
    <p className="kicker mt-6">{formatDate(dates[0])} – {formatDate(dates[6],{dateStyle:'medium'})}</p>
    <h2 className="text-2xl font-bold">{week?.title??'Your week'}</h2>
    <p className="sub mt-2 mb-5">{scores.reduce((n,s)=>n+s.done,0)} of {scores.reduce((n,s)=>n+s.total,0)} tasks complete · {Math.floor(minutes/60)}h {minutes%60}m planned</p>
    {week&&Object.entries({'Project':week.code,'Interviews':week.interview,'GSoC':week.community,'Nidanos':week.agency,'Blog':week.blog}).map(([label,text])=>
      <p key={label} className="mb-3 text-sm sm:flex"><strong className="block w-28 shrink-0">{label}</strong>{text}</p>)}
    <h3 className="heading mt-6 mb-2">{week?'Daily DSA practice & tasks':'Daily tasks'}</h3>
    {dates.map((d,i)=>{
      const score=scores[i];
      const problem=week?.problems[(Date.parse(d)-Date.parse(week.start))/86400000];
      return <div key={d} className="border-t border-[#e4ebe6]">
        <button onClick={()=>open(d)} className="w-full text-left py-4 flex items-center gap-3 text-sm hover:bg-[#f8fbfa]">
          <span className="sub w-12 shrink-0">{formatDate(d)}</span>
          <strong className="flex-1">{problem??formatDate(d,{weekday:'long'})}</strong>
          <span className="sub">{score.done}/{score.total} tasks</span><ChevronRight size={16}/>
        </button>
        <div className="sm:pl-[60px] divide-y divide-[#edf0ee]"><TaskRows date={d} items={plan.days[d]?.custom} actions={actions}/></div>
      </div>;
    })}
  </section>;
}

export default function Dashboard({plan,change,status,signOut,download,restore,email,legacy}:DashboardProps) {
  const today=dateKey(new Date());
  const [date,pick]=useState(today);
  const [tab,setTab]=useState(0);
  const [showDue,setDue]=useState(false);
  const [selection,edit]=useState<TaskSelection|null>(null);
  const actions:TaskActions={edit,toggle:(date,original)=>{
    const next=changeTask(plan,{date,original},date,{...original,done:!original.done});
    if(next)change(next);
  }};
  function openDay(d:string){pick(d);navigate(0)}
  function navigate(i:number,due=false) {
    setTab(i);
    setDue(due);
    window.scrollTo(0,0);
  }
  return <div className="workspace">
    <aside className="sidebar">
      <div className="brand"><Mark/>LifeOS</div>
      <nav aria-label="Planner">
        {tabs.map(({label,icon:Icon},i)=><button key={i} data-testid={i===3?'jobs-tab':undefined}
          onClick={()=>navigate(i)} aria-current={tab===i?'page':undefined}>
          <Icon size={20}/>{label}
        </button>)}
      </nav>
      <div className="account">
        <span className="avatar">{legacy?'A':email.slice(0,1).toUpperCase()}</span>
        <div className="min-w-0"><strong>{legacy?'Aman':'My account'}</strong><div className="truncate text-xs text-[#bbd2ca]" title={email}>{email}</div></div>
      </div>
    </aside>
    <main className="content">
      <header className="bar">
        <div className="brand"><Mark/>LifeOS</div>
        <h1 className="hidden lg:block text-2xl font-extrabold">{tabs[tab].label}</h1>
        <span className="sync" role="status"><Cloud size={16} className="shrink-0"/>{status}</span>
        <label className="action relative" title="Import backup">
          <Upload size={17}/><span>Import</span>
          <input type="file" accept=".json,application/json" data-testid="backup-import" aria-label="Import backup"
            className="absolute inset-0 size-full opacity-0 cursor-pointer"
            onChange={event=>{
              const file=event.target.files?.[0];
              event.target.value='';
              if(file)void restore(file);
            }}/>
        </label>
        <button className="action" aria-label="Export backup" title="Export backup" data-testid="backup-export" onClick={download}><Download size={17}/><span>Export</span></button>
        <button className="action" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={17}/></button>
      </header>
      {tab===0?<Overview {...{date,today,pick,plan,change,legacy,actions}} openJobs={due=>navigate(3,due)}/>:
        tab===3?<Jobs jobs={plan.jobs} today={today} save={jobs=>change({...plan,jobs})} showDue={showDue} toggleDue={()=>setDue(!showDue)}/>:
        tab===2?<Goals plan={plan} legacy={legacy} open={openDay}/>:
        <Weekly {...{date,today,pick,plan,legacy,actions}} open={openDay}/>}
      {selection&&<TaskEditor selection={selection} plan={plan} close={()=>edit(null)} save={(next,d)=>{
        change(next);pick(d);edit(null);
      }}/>}
    </main>
  </div>;
}

