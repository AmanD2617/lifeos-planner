import type {Plan,PersonalTask} from './contract';
import {dailyLimit} from './planner';

export const dayMs=86_400_000;
export const retention=30*dayMs;
export type Candidate={date:string;task:PersonalTask};
type Removed=NonNullable<Plan['trash']>[number];

export function candidates(plan:Plan,now:number,lead=0) {
  const result:Candidate[]=[];
  for(const [date,day] of Object.entries(plan.days)){
    for(const task of day.custom??[]){
      if(task.done&&!task.pinned&&task.completedAt&&Date.parse(task.completedAt)+retention<=now+lead)
        result.push({date,task});
    }
  }
  return result;
}

// Membership uses object identity. A replacement from another device cannot
// inherit a user's approval for an old version of the same task.
export function moveToTrash(plan:Plan,selected:Candidate[],now:number):Plan{
  const chosen=new Set(selected.map(row=>row.task));
  const days={...plan.days};
  const trash=[...plan.trash??[]];
  const removedAt=new Date(now).toISOString();
  for(const {date,task} of candidates(plan,now)){
    if(!chosen.has(task))continue;
    const day=days[date];
    days[date]={...day,custom:day.custom?.filter(t=>t!==task),
      archivedDone:(day.archivedDone??0)+1,archivedMinutes:(day.archivedMinutes??0)+task.minutes};
    trash.push({date,task,removedAt});
  }
  return trash.length===(plan.trash?.length??0)?plan:{...plan,days,trash};
}

export function restoreTask(plan:Plan,item:Removed,now:number):Plan|null{
  if(!plan.trash?.includes(item)||Date.parse(item.removedAt)+retention<=now)return null;
  const {date,task}=item;
  const day=plan.days[date];
  const tasks=day?.custom??[];
  if(!day||tasks.length>=dailyLimit||tasks.some(t=>t.id.toLowerCase()===task.id.toLowerCase()))return null;
  const restored={...day,custom:[...tasks,{...task,pinned:true}],
    archivedDone:Math.max(0,(day.archivedDone??0)-1),
    archivedMinutes:Math.max(0,(day.archivedMinutes??0)-task.minutes)};
  return {...plan,days:{...plan.days,[date]:restored},trash:plan.trash.filter(t=>t!==item)};
}

export function maintain(plan:Plan,now:number):Plan{
  const trash=plan.trash?.filter(item=>Date.parse(item.removedAt)+retention>now);
  const clean=trash?.length===plan.trash?.length?plan:{...plan,trash};
  return clean.cleanup==='auto'?moveToTrash(clean,candidates(clean,now),now):clean;
}
