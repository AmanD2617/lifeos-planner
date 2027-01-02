import type {Day, Job, PersonalTask, Plan} from './contract';
import {scheduleAt, scheduleRows} from './schedule';

export function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}

export function localDate(key: string) {
  return new Date(key+'T12:00:00');
}

export function shift(key: string, days: number) {
  const date = localDate(key);
  date.setDate(date.getDate()+days);
  return dateKey(date);
}

export function weekDays(key: string) {
  const offset = (localDate(key).getDay()+6)%7;
  return Array.from({length:7}, (_, i) => shift(key,i-offset));
}

export function formatDate(key:string, options:Intl.DateTimeFormatOptions = {day:'numeric', month:'short'}) {
  return localDate(key).toLocaleDateString('en-GB',options);
}

export const weeks = [
  {
    start:'2026-12-29', end:'2027-01-03', title:'Arrays & React fundamentals',
    code:'Build a searchable job list with controlled inputs and derived state.',
    interview:'Prepare a 60-second introduction and a story about a project you shipped.',
    community:'Shortlist two GSoC organisations and read their contribution guides.',
    agency:'Choose a niche for Nidanos and write a one-paragraph service offer.',
    blog:'Explain how a hash map removes a nested loop.',
    problems:['Two Sum','Valid Anagram','Contains Duplicate','Move Zeroes','Valid Palindrome','Best Time to Buy and Sell Stock'],
  },
  {
    start:'2027-01-04', end:'2027-01-10', title:'Sliding windows & data fetching',
    code:'Fetch live data in React. Add retries, cancellation, loading and empty states.',
    interview:'Explain closures, promises and the event loop using a small program.',
    community:'Run one potential GSoC project locally and reproduce a reported issue.',
    agency:'Publish a Nidanos portfolio page with a clear contact form.',
    blog:'Show how to avoid stale responses in a React search field.',
    problems:['Maximum Average Subarray I','Longest Substring Without Repeating Characters','Minimum Size Subarray Sum','Permutation in String','Find All Anagrams in a String','Longest Repeating Character Replacement','Minimum Window Substring'],
  },
  {
    start:'2027-01-11', end:'2027-01-17', title:'Stacks, lists & Next.js routing',
    code:'Move your project to the Next.js App Router and add a dynamic detail route.',
    interview:'Walk through a request from browser to server and explain HTTP status codes.',
    community:'Ask a focused question and submit a small documentation fix.',
    agency:'Research five businesses and write a specific pitch for each.',
    blog:'Compare a server component with a client component from your app.',
    problems:['Valid Parentheses','Min Stack','Daily Temperatures','Reverse Linked List','Merge Two Sorted Lists','Linked List Cycle','Remove Nth Node From End of List'],
  },
  {
    start:'2027-01-18', end:'2027-01-24', title:'Trees & persistent data',
    code:'Persist project data with a typed route handler, validation and error feedback.',
    interview:'Practice SQL joins and describe when an index helps a query.',
    community:'Agree on scope with a maintainer and add a regression test.',
    agency:'Follow up on pitches and prepare a one-page project proposal.',
    blog:'Draw a tree traversal and explain your choice of stack or queue.',
    problems:['Maximum Depth of Binary Tree','Invert Binary Tree','Same Tree','Balanced Binary Tree','Binary Tree Level Order Traversal','Validate Binary Search Tree','Lowest Common Ancestor of a Binary Search Tree'],
  },
  {
    start:'2027-01-25', end:'2027-01-31', title:'Timed practice & portfolio launch',
    code:'Test the main user journey, review mobile accessibility and publish a project demo.',
    interview:'Run a mock interview and prepare concise answers to the hardest questions.',
    community:'Respond to review comments and draft a GSoC project outline.',
    agency:'Review the Nidanos pipeline and schedule the next client calls.',
    blog:'Publish a project retrospective with a demo and three lessons.',
    problems:['Binary Search','Search Insert Position','Climbing Stairs','House Robber','Number of Islands','Course Schedule','Merge Intervals'],
  },
];

export function weekIndex(key:string) {
  return weeks.findIndex(w => key>=w.start && key<=w.end);
}

export const books = ['Philosopher’s Stone','Chamber of Secrets','Prisoner of Azkaban'];
const chapterCounts = [17,18,22];
function chapter(n:number) {
  let i=0;
  while(n>chapterCounts[i]) n-=chapterCounts[i++];
  return {book:i,n};
}

// Chapter targets stay valid across editions with different page counts.
export function reading(key:string) {
  const index = weekIndex(key);
  if(index===-1) return 'Read a chapter and record your page.';
  const day = (Date.parse(key)-Date.parse(weeks[0].start))/86400000;
  const count = chapterCounts.reduce((a,b)=>a+b);
  const length = (Date.parse(weeks[4].end)-Date.parse(weeks[0].start))/86400000+1;
  const a=chapter(Math.floor(day*count/length)+1);
  const b=chapter(Math.floor((day+1)*count/length));
  if(a.book!==b.book) return books[a.book]+' ch. '+a.n+' + '+books[b.book]+' ch. '+b.n;
  return books[a.book]+' · Ch. '+a.n+(a.n===b.n?'':'–'+b.n);
}

export function tasks(key:string, mode:Day['mode']='Regular') {
  const week=weeks[weekIndex(key)];
  const problem=week?.problems[(Date.parse(key)-Date.parse(week.start))/86400000];
  const light=mode==='Light';
  const list=[
    {id:0,title:'Job search', detail:light?'Follow up on one application.':'Tailor your CV and apply to two SDE roles.',minutes:light?10:30},
    {id:1,title:'DSA on LeetCode', detail: (light?'Review ':'Solve ')+(problem || 'a problem from your revision list')+'.',minutes:light?20:60},
    {id:2,title:'React & Next.js', detail:light?'Make one small project improvement.':week?.code || 'Build and test one project feature.',minutes:light?20:60},
    {id:3,title:'Interview prep',detail:week?.interview || 'Practice a technical answer out loud.',minutes:25},
    {id:4,title:'LinkedIn',detail:'Connect with an alumnus and ask about their team.',minutes:10},
    {id:5,title:'GitHub & GSoC',detail:week?.community || 'Contribute to an open source project.',minutes:30},
    {id:6,title:'Nidanos',detail:week?.agency || 'Review client leads and pending work.',minutes:30},
    {id:7,title:'Workout',detail:light?'Take a walk or stretch.':'Alternate strength and cardio. Recover as needed.',minutes:light?10:30},
    {id:8,title:'Harry Potter',detail:reading(key),minutes:light?15:35},
    {id:9,title:'Technical blog',detail:week?.blog || 'Draft a post about what you learned.',minutes:20},
  ];
  return light?list.filter(item=>[0,1,2,7,8].includes(item.id)):list;
}

// Numeric completions belong exclusively to the original presets. Even an
// empty edition overrides those presets from its effective date onward.
function focusTasks(key:string, day:Day, legacy:boolean, plan?:Plan) {
  const preset = plan && scheduleAt(plan,key)
    ? scheduleRows(plan,key,day).filter(row => row.kind === 'focus')
    : legacy ? tasks(key,day.mode).map(task => ({...task, done:!!day[task.id]})) : [];
  return [...preset,...(day.custom??[])];
}

export function progress(key:string,day:Day={},legacy=true,plan?:Plan) {
  const list=focusTasks(key,day,legacy,plan);
  const archived=day.archivedDone??0;
  const total=list.length+archived;
  const done=list.filter(item=>item.done).length+archived;
  return {done,total,percent:total?Math.round(100*done/total):0};
}

export function plannedMinutes(key:string,day:Day={},legacy=true,plan?:Plan) {
  return focusTasks(key,day,legacy,plan).reduce((n,t)=>n+t.minutes,day.archivedMinutes??0);
}

export function completedMinutes(key:string,day:Day={},legacy=true,plan?:Plan) {
  return focusTasks(key,day,legacy,plan).reduce((n,t)=>n+(t.done?t.minutes:0),day.archivedMinutes??0);
}

export type TaskSelection={date:string;original?:PersonalTask};
export const dailyLimit=100;

export function taskChanged(plan:Plan,{date,original}:TaskSelection) {
  if(!original)return false;
  const current=plan.days[date]?.custom?.find(task=>task.id===original.id);
  return !current || current.title!==original.title || current.minutes!==original.minutes || current.done!==original.done
    || current.completedAt!==original.completedAt || current.priority!==original.priority
    || current.deadline!==original.deadline || current.pinned!==original.pinned;
}

// Rebase a single edit on the latest plan, including updates to other tasks and notes.
export function changeTask(plan:Plan,selection:TaskSelection,date:string,next:PersonalTask|null):Plan|null {
  const {date:source,original}=selection;
  if(taskChanged(plan,selection)||(!original&&!next))return null;
  const days={...plan.days};
  const list=days[source]?.custom??[];
  if(original){
    if(next&&next.id!==original.id)return null;
    if(next&&source===date){
      days[source]={...days[source],custom:list.map(t=>t.id===original.id?next:t)};
      return {...plan,days};
    }
    days[source]={...days[source],custom:list.filter(t=>t.id!==original.id)};
  }
  if(next){
    const target=days[date]?.custom??[];
    if(target.length>=dailyLimit||target.some(t=>t.id===next.id))return null;
    days[date]={...days[date],custom:[...target,next]};
  }
  return {...plan,days};
}

export function due(job:Job,today:string) {
  return !['Verify','Closed','Offer'].includes(job.stage) && !!job.next && job.next<=today;
}

export function stats(jobs:Job[],today:string) {
  const verified=jobs.filter(j=>j.stage!=='Verify');
  return {
    total:verified.length,
    on:verified.filter(j=>j.channel==='On-campus').length,
    off:verified.filter(j=>j.channel==='Off-campus').length,
    unknown:verified.filter(j=>j.channel==='Unknown').length,
    due:verified.filter(j=>due(j,today)).length,
    offers:verified.filter(j=>j.stage==='Offer').length,
    active:verified.filter(j=>j.stage!=='Closed'&&j.stage!=='Offer').length,
  };
}

export function pagePace(key:string, pages?:string) {
  const daysLeft=(Date.parse(weeks[weeks.length-1].end)-Date.parse(key))/86400000+1;
  if(!pages || !/^\d+$/.test(pages.trim()) || !Number.isSafeInteger(Number(pages)) || daysLeft<1)return null;
  return Math.ceil(Number(pages)/daysLeft);
}
