'use client';

import {useEffect,useState} from 'react';
import {candidates,dayMs,maintain,moveToTrash,restoreTask,retention} from '@/lib/cleanup';
import type {Plan,PersonalTask} from '@/lib/contract';
import {Button} from './ui/button';

type Props={plan:Plan;change:(p:Plan)=>void};

export function CleanupNotice({plan,change,open,enabled=true}:Props&{open:()=>void;enabled?:boolean}){
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    if(!enabled||(!plan.trash?.length&&(!plan.cleanup||plan.cleanup==='keep')))return;
    function tick(){
      if(document.hidden)return;
      const time=Date.now();
      setNow(time);
      const next=maintain(plan,time);
      if(next!==plan)change(next);
    }
    const start=setTimeout(tick,1000);
    const timer=setInterval(tick,60_000);
    return ()=>{clearTimeout(start);clearInterval(timer)};
  },[plan,change,enabled]);
  const auto=plan.cleanup==='auto';
  const count=auto||plan.cleanup==='ask'?candidates(plan,now,auto?7*dayMs:0).length:0;
  const expiredCount=plan.trash?.filter(item=>Date.parse(item.removedAt)+retention<=now).length??0;
  const expiringCount=plan.trash?.filter(item=>{
    const expiresAt=Date.parse(item.removedAt)+retention;
    return expiresAt>now&&expiresAt<=now+7*dayMs;
  }).length??0;
  if(!count&&!expiredCount&&!expiringCount)return null;
  const taskLabel=count===1?'1 completed task':count+' completed tasks';
  const expiredLabel=expiredCount===1?'1 item in Trash has expired and will be cleared on next cleanup.':expiredCount+' items in Trash have expired and will be cleared on next cleanup.';
  const expiringLabel=expiringCount===1?'1 item in Trash expires within 7 days.':expiringCount+' items in Trash expire within 7 days.';
  return <button type="button" onClick={open} className="my-2 block w-full rounded-xl border border-amber-300/80 bg-amber-50/90 p-3 text-left text-sm text-amber-950">
    {!!count&&(auto?taskLabel+' due for Trash within 7 days. ':taskLabel+' ready for review. ')}
    {!!expiredCount&&expiredLabel+' '}
    {!!expiringCount&&expiringLabel+' '}
    <strong>Review cleanup</strong>
  </button>;
}

export function Cleanup({plan,change}:Props){
  const [selected,setSelected]=useState<PersonalTask[]>([]);
  const [now,setNow]=useState(()=>Date.now());
  const [message,setMessage]=useState('');
  const rows=candidates(plan,now);
  const picked=rows.filter(({task})=>selected.includes(task));
  const auto=plan.cleanup==='auto';
  const upcoming=auto?candidates(plan,now,7*dayMs):[];
  return <section className="grid gap-3 text-sm">
    <label className="font-semibold">Completed task cleanup
      <select className="field" value={plan.cleanup??'keep'} onChange={event=>{
        const cleanup=event.target.value as Plan['cleanup'];
        if(cleanup==='auto'&&!window.confirm('Move unpinned tasks to Trash after 30 days of completion? Already eligible tasks move when you return to the dashboard. Trash expires after another 30 days.'))return;
        change({...plan,cleanup});
        setSelected([]);
      }}>
        <option value="keep">Keep everything</option>
        <option value="ask">Remind me after 30 days</option>
        <option value="auto">Automatically move to Trash after 30 days</option>
      </select>
    </label>
    <p>Only completed, unpinned tasks with a known completion time qualify. Trash expires after 30 days. Daily totals stay intact. Cleanup runs while LifeOS is open.</p>
    <p className="text-[#4a615b]">Exported backup files (.json and .lifeos) do not expire automatically and should be deleted manually when no longer needed.</p>
    {auto&&!!upcoming.length&&<div className="max-h-40 overflow-auto">
      <strong>Due now or within a week</strong>
      {upcoming.map(({date,task})=><div key={date+task.id} className="flex items-center gap-2 py-1">
        <span className="min-w-0 flex-1 break-words">{date} · {task.title}</span>
        <Button type="button" size="small" variant="outline" onClick={()=>{
          const day=plan.days[date];
          change({...plan,days:{...plan.days,[date]:{...day,custom:day.custom?.map(t=>t===task?{...t,pinned:true}:t)}}});
        }}>Pin to keep</Button>
      </div>)}
    </div>}
    {!auto&&!!rows.length&&<>
      <div className="max-h-40 overflow-auto">
        {rows.map(({date,task})=><label key={date+task.id} className="flex items-center gap-2 py-1">
          <input type="checkbox" checked={selected.includes(task)}
            onChange={e=>setSelected(e.target.checked?[...selected,task]:selected.filter(t=>t!==task))}/>
          <span className="min-w-0 break-words">{date} · {task.title}</span>
        </label>)}
      </div>
      <Button type="button" size="small" variant="outline" disabled={!picked.length} onClick={()=>{
        const prompt=picked.length===1?'Move 1 selected task to Trash? You can restore it for 30 days.':'Move '+picked.length+' selected tasks to Trash? You can restore them for 30 days.';
        if(!window.confirm(prompt))return;
        const time=Date.now();
        setNow(time);
        change(moveToTrash(plan,picked,time));setSelected([]);
      }}>Move selected to Trash ({picked.length})</Button>
    </>}
    <details>
      <summary className="cursor-pointer font-semibold">Trash ({plan.trash?.length??0})</summary>
      <p className="my-1">Restored tasks are pinned to prevent repeat cleanup.</p>
      <div className="max-h-48 overflow-auto">
        {plan.trash?.map(item=>{
          const expiresAt=Date.parse(item.removedAt)+retention;
          const expired=expiresAt<=now;
          const expiringSoon=!expired&&expiresAt<=now+7*dayMs;
          const expiryDate=new Date(expiresAt).toLocaleDateString();
          return <div key={item.date+':'+item.task.id+':'+item.removedAt} className="flex items-center gap-2 py-1">
            <span className="min-w-0 flex-1 break-words">{item.task.title}
              <small className={expired||expiringSoon?'block font-medium text-amber-800':'block text-[#60736e]'}>
                {expired?'Expired — will be cleared on next cleanup':expiringSoon?'Expires soon · '+expiryDate:'Expires '+expiryDate}
              </small>
            </span>
            <Button type="button" variant="outline" size="small" disabled={expired} onClick={()=>{
              const time=Date.now();
              setNow(time);
              const next=restoreTask(plan,item,time);
              if(next)change(next);
              setMessage(next?'Restored to '+item.date:'Cannot restore. Check for expiry, a full day or a duplicate.');
            }}>Restore</Button>
          </div>;
        })}
      </div>
      <span role="status">{message}</span>
    </details>
  </section>;
}
