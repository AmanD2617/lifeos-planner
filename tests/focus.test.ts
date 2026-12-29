import assert from 'node:assert/strict';
import test from 'node:test';
import { focusPreview, rankSelected, reorder } from '../lib/focus';
import type { PersonalTask, Plan } from '../lib/contract';

const date = '2027-01-02';
const task = (id:string,minutes:number,extra:Partial<PersonalTask>={}):PersonalTask =>
  ({id, minutes, title:'Same title', done:false, ...extra});
const a=task('a',50), b=task('b',15), pin=task('pin',10,{pinned:true}), done=task('done',80,{done:true});
const list=[a,pin,done,b];

test('short window respects fixed positions, oversized pins and zero budget',()=>{
  const result = focusPreview(list,25,date);
  assert.deepEqual(result.order,[b,pin,done,a]);
  assert.deepEqual(result.now,[b,pin]);
  assert.deepEqual(result.later,[a]);
  assert.equal(result.used,25);
  assert.equal(focusPreview(list,9,date).valid,false);
  assert.equal(focusPreview(list,1.5,date).valid,false);
  assert.deepEqual(focusPreview([b],0,date).later,[b]);
  assert.deepEqual(focusPreview([],20,date).order,[]);
});

test('urgent first, then high priority, and AI changes selected slots only',()=>{
  const due=task('urgent',25,{deadline:date});
  const priority=task('important',20,{priority:1});
  const source=[a,priority,due,b];
  assert.deepEqual(focusPreview(source,200,date).order,[due,priority,b,a]);
  assert.deepEqual(focusPreview(source,200,date,['a','important']).order,[due,a,b,priority]);
});

test('undo and apply refuse stale plans and replacement tasks',()=>{
  const plan:Plan = {days:{[date]:{custom:list,memo:'Keep'}}, jobs:[]};
  const sorted = focusPreview(list,25,date).order;
  assert.equal(reorder({...plan},plan,date,sorted),null);
  assert.equal(reorder(plan,plan,date,[a,b,done,pin]),null);
  assert.equal(reorder(plan,plan,date,[b,pin,done,b]),null);
  const applied = reorder(plan,plan,date,sorted);
  assert.ok(applied);
  assert.equal(reorder({...applied},applied,date,list),null);
  assert.deepEqual(reorder(applied,applied,date,list),plan);
});

test('AI request omits private IDs and accepts only an exact permutation',async()=>{
  const controller=new AbortController();
  const input = {provider:'Gemini' as const, key:'mock', goal:'Learn', model:'test', selected:[a,b], signal:controller.signal};
  let body = '';
  const response = (content:string):typeof fetch => async (_,options)=>{
    body=String(options?.body);
    return Response.json({choices:[{message:{content}}]});
  };
  assert.deepEqual(await rankSelected(input,response('[1,0]')),['b','a']);
  assert.deepEqual(JSON.parse(JSON.parse(body).messages[1].content),{
    goal:'Learn', tasks:[{index:0,title:a.title,minutes:50},{index:1,title:b.title,minutes:15}],
  });
  for (const bad of ['[0,0]','[0]','[1,2]','["0",1]','{}','unknown']) {
    assert.equal(await rankSelected(input,response(bad)),null);
  }
  assert.equal(await rankSelected(input,async()=>{throw Error('offline')}),null);
  let called = false;
  const spy: typeof fetch = async () => { called = true; return Response.json({}); };
  assert.equal(await rankSelected({...input, goal:'   '}, spy), null);
  assert.equal(await rankSelected({...input, selected:[a]}, spy), null);
  assert.equal(await rankSelected({...input, selected:[a, pin]}, spy), null);
  assert.equal(called, false);
  controller.abort();
  assert.equal(await rankSelected(input,response('[1,0]')),null);
});
