import assert from 'node:assert/strict';
import test from 'node:test';
import type {Day,Plan} from '../lib/contract';
import {changeTask,dailyLimit,plannedMinutes,progress,taskChanged} from '../lib/planner';

const date='2026-12-31';
const tomorrow='2027-01-01';
const original={id:'188d021e-b339-466b-a902-13adff13a310',title:'Review notes',minutes:45,done:false};
const selection={date,original};
const day:Day={custom:[original],memo:'Do not lose',mode:'Light',0:true};
const plan:Plan={jobs:[],days:{[date]:day,[tomorrow]:{memo:'New year'}}};

test('new planners have no preset time or progress, legacy planners count active presets and custom tasks',()=>{
  assert.deepEqual(progress(date,{},false),{done:0,total:0,percent:0});
  assert.equal(plannedMinutes(date,{},false),0);
  assert.equal(plannedMinutes(date,day,false),45);
  assert.deepEqual(progress(date,day,false),{done:0,total:1,percent:0});
  assert.deepEqual(progress(date,day,true),{done:1,total:6,percent:17});
  assert.equal(plannedMinutes(date,day,true),plannedMinutes(date,{mode:'Light'},true)+45);
});

test('edits and rescheduling preserve completion, notes and other data on both days',()=>{
  const done={...original,done:true};
  const updated=changeTask(plan,selection,date,done);
  assert.ok(updated);
  assert.equal(progress(date,updated.days[date],false).percent,100);
  const moved=changeTask(updated,{date,original:done},tomorrow,{...done,title:'New title'});
  assert.ok(moved);
  assert.deepEqual(moved.days[date],{...day,custom:[]});
  assert.deepEqual(moved.days[tomorrow],{memo:'New year',custom:[{...done,title:'New title'}]});
  assert.deepEqual(plan.days[date].custom,[original]);
  assert.deepEqual(changeTask(updated,{date,original:done},date,null)?.days[date].custom,[]);
});

test('concurrent remote changes prevent both overwrite and deletion',()=>{
  for(const custom of [[],[{...original,done:true}],[{...original,title:'Different'}],[{...original,minutes:12}]]){
    const remote={jobs:[],days:{[date]:{custom}}};
    assert.equal(taskChanged(remote,selection),true);
    assert.equal(changeTask(remote,selection,date,null),null);
    assert.equal(changeTask(remote,selection,date,original),null);
  }
  const remote={jobs:[],days:{[date]:{...day,memo:'Other device'}}};
  assert.equal(changeTask(remote,selection,date,original)?.days[date].memo,'Other device');
});

test('a full destination rejects new tasks and moves without removing the source',()=>{
  const custom=Array.from({length:dailyLimit},(_,i)=>({...original,id:String(i)}));
  const full:Plan={...plan,days:{...plan.days,[tomorrow]:{custom}}};
  assert.equal(changeTask(full,selection,tomorrow,original),null);
  assert.equal(changeTask(full,{date:tomorrow},tomorrow,original),null);
  assert.equal(full.days[date].custom?.length,1);
  assert.deepEqual(changeTask(plan,{date:tomorrow},tomorrow,original)?.days[tomorrow].custom,[original]);
});
