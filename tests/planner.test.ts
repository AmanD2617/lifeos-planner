import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Job} from '../lib/contract';
import {books,due,pagePace,progress,reading,shift,stats,tasks,weekDays,weekIndex,weeks} from '../lib/planner';

test('Monday to Sunday calendar follows local dates across years and leap days',()=>{
  assert.deepEqual(weekDays('2027-01-03'),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
  assert.equal(shift('2028-03-01',-1),'2028-02-29');
  assert.equal(weekIndex('2026-12-28'),-1);
  assert.equal(weekIndex('2027-02-01'),-1);
});

test('every day in the roadmap has a DSA assignment and a reading target',()=>{
  const first=weeks[0].start;
  const assignments=weeks.flatMap(w=>w.problems);
  assert.equal(assignments.length,34);
  assignments.forEach((assignment,i)=>{
    const date=shift(first,i);
    assert.equal(tasks(date)[1].detail,'Solve '+assignment+'.');
    assert.ok(books.some(book=>reading(date).includes(book)));
  });
  assert.equal(reading(first),books[0]+' · Ch. 1');
  assert.equal(reading('2027-01-31'),books[2]+' · Ch. 21–22');
});

test('page pace includes selected day and rounds up through the deadline',()=>{
  assert.equal(pagePace('2026-12-29','35'),2);
  assert.equal(pagePace('2027-01-31','42'),42);
  assert.equal(pagePace('2027-01-31','0'),0);
  assert.equal(pagePace('2027-02-01','42'),null);
  for(const invalid of ['','-2','1.5','ten'])assert.equal(pagePace('2027-01-30',invalid),null);
});

test('light mode preserves task identities and ignores hidden completions',()=>{
  const date='2027-01-16';
  const completed={0:true,3:true,7:true,8:true};
  assert.deepEqual(tasks(date,'Light').map(t=>t.id),[0,1,2,7,8]);
  assert.deepEqual(progress(date,{...completed,mode:'Light'}),{done:3,total:5,percent:60});
  assert.deepEqual(progress(date,completed),{done:4,total:10,percent:40});
});

test('unverified entries do not count and follow-ups include only due active roles',()=>{
  const today='2027-01-01';
  const base:Job={company:'Example',role:'Developer',applied:'2026-12-19',next:today,stage:'Applied',channel:'On-campus',note:''};
  assert.ok(due(base,today));
  assert.ok(!due({...base,next:''},today));
  assert.deepEqual(stats([base,{...base,stage:'Verify'},{...base,stage:'Closed'},{...base,stage:'Offer',channel:'Off-campus'},
    {...base,channel:'Unknown',next:'2027-01-02'},{...base,next:'2026-12-30'}],today),
    {total:5,on:3,off:1,unknown:1,due:2,offers:1,active:3});
});
