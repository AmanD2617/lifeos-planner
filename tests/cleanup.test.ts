import assert from 'node:assert/strict';
import test from 'node:test';
import type {PersonalTask,Plan} from '../lib/contract';
import {candidates,dayMs,maintain,moveToTrash,restoreTask,retention} from '../lib/cleanup';
import {progress,plannedMinutes,taskChanged} from '../lib/planner';
import {planSchema} from '../lib/server/validation';

const date='2027-01-01';
const task:PersonalTask={id:'a6f09109-1b1a-4937-90df-d601e035f0b3',title:'Task',minutes:20,
  done:true,completedAt:'2027-02-01T10:00:00.000Z',deadline:date,priority:1};
const due=Date.parse(task.completedAt!)+retention;
const plan:Plan={jobs:[],days:{[date]:{custom:[task],memo:'Keep'}}};

test('cleanup uses completion time and preserves unknown, open and pinned tasks',()=>{
  assert.equal(candidates(plan,due-1).length,0);
  assert.equal(candidates(plan,due-7*dayMs,7*dayMs).length,1);
  assert.equal(maintain(plan,due),plan);
  const ask:Plan={...plan,cleanup:'ask'};
  assert.equal(maintain(ask,due),ask);
  for(const patch of [{done:false},{completedAt:undefined},{pinned:true}]){
    assert.equal(candidates({...plan,days:{[date]:{custom:[{...task,...patch}]}}},due).length,0);
  }
  const replaced={...plan,days:{[date]:{custom:[{...task,title:'Changed'}]}}};
  assert.equal(moveToTrash(replaced,candidates(plan,due),due),replaced);
});

test('trash and expiry retain daily totals, notes and minutes, restore protects against repeat cleanup',()=>{
  const removed=maintain({...plan,cleanup:'auto'},due);
  assert.equal(removed.trash?.length,1);
  assert.equal(removed.days[date].memo,'Keep');
  assert.equal(removed.days[date].custom?.length,0);
  assert.deepEqual(planSchema.parse(removed),removed);
  const row=removed.trash![0];
  const restored=restoreTask(removed,row,due+retention-1)!;
  assert.equal(restored.days[date].custom?.[0].pinned,true);
  assert.equal(maintain(restored,due+retention),restored);
  assert.equal(restoreTask(removed,row,due+retention),null);
  assert.equal(restoreTask({...removed,days:plan.days},row,due),null);
  const expired=maintain(removed,due+retention);
  assert.equal(expired.trash?.length,0);
  for(const result of [removed,restored,expired]){
    assert.deepEqual(progress(date,result.days[date],false),{done:1,total:1,percent:100});
    assert.equal(plannedMinutes(date,result.days[date],false),20);
  }
});

test('task metadata is validated and stale editor updates are blocked',()=>{
  for(const patch of [{priority:4},{priority:0},{priority:1.5},{deadline:'bad'},{completedAt:'yesterday'},{pinned:1},{done:false}]){
    assert.equal(planSchema.safeParse({...plan,days:{[date]:{custom:[{...task,...patch}]}}}).success,false);
  }
  for(const patch of [{priority:3},{pinned:true},{deadline:undefined},{completedAt:undefined}]){
    assert.ok(taskChanged({...plan,days:{[date]:{custom:[{...task,...patch}]}}},{date,original:task}));
  }
});

test('timezone-offset completedAt timestamps work and reopening cancels cleanup eligibility',()=>{
  const offsetCompletedAt='2027-02-01T23:30:00+05:30';
  const offsetDue=Date.parse(offsetCompletedAt)+retention;
  const offsetTask:PersonalTask={...task,completedAt:offsetCompletedAt};
  const offsetPlan:Plan={jobs:[],days:{[date]:{custom:[offsetTask]}}};
  assert.equal(planSchema.safeParse(offsetPlan).success,true);
  assert.equal(candidates(offsetPlan,offsetDue-1).length,0);
  assert.equal(candidates(offsetPlan,offsetDue).length,1);

  const reopenedTask:PersonalTask={...offsetTask,done:false,completedAt:undefined};
  const reopenedPlan:Plan={jobs:[],days:{[date]:{custom:[reopenedTask]}}};
  assert.equal(planSchema.safeParse(reopenedPlan).success,true);
  assert.equal(candidates(reopenedPlan,offsetDue).length,0);
});
