import test from 'node:test';
import assert from 'node:assert/strict';
import {ApiError} from '../lib/client';
import {extractJob,matches,mergeJob,calendarFile,makeEvent,eventId,addEvent,captureTokenRequest} from '../lib/connections';

test('only allowlisted job fields survive paste, dates are checked and duplicates retain notes',()=>{
  const job=extractJob('Thanks for applying for Data Analyst at QA Labs.\nApplied: 2026-12-21\nprivate link');
  assert.equal(job.role,'Data Analyst');
  assert.equal(job.company,'QA Labs');
  assert.equal(job.stage,'Applied');
  assert.equal(job.note,'');
  const draft=extractJob('Company: QA   labs\nRole: Data analyst\nStage: Interview\nApplied: 2021-01-01\nNext: 2027-02-29');
  assert.equal(draft.applied,'');
  assert.equal(draft.next,'');
  const previous={...job,note:'preserve',next:'2027-02-28'};
  assert.deepEqual(matches([previous],draft),[previous]);
  assert.deepEqual(mergeJob(previous,draft),{...previous,stage:'Interview'});
  assert.equal(extractJob('Hello').stage,'Verify');
});

test('calendar files use stable IDs, UTC times, escaped and byte-folded summaries',async()=>{
  const event=makeEvent('Office; Room, '+ '家'.repeat(75),'2027-01-01T10:00',45);
  const data=await calendarFile(event);
  assert.ok(data.includes('SUMMARY:Office\\; Room\\, '));
  assert.ok(data.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  assert.match(data,/DTSTART:\d{8}T\d{6}Z/);
  assert.equal(Date.parse(event.end.dateTime)-Date.parse(event.start.dateTime),45*60000);
  assert.ok(data.includes('UID:'+await eventId(event)));
  assert.throws(()=>makeEvent('Injected\r\nEND:VEVENT','2027-01-01T10:00',30));
  assert.throws(()=>makeEvent('Call','2027-02-30T10:00',30));
  assert.throws(()=>makeEvent('Call','2027-01-01T10:00',0));
});

test('only app calendar endpoints are used and duplicate events do not trigger another write',async t=>{
  const event=makeEvent('Call','2027-01-01T10:00',45);
  const signal=new AbortController().signal;
  let id='';
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    calls.push(url);
    return calls.length===1?Response.json({id:'test@group.calendar.google.com'}):new Response(null,{status:409});
  });
  await assert.rejects(addEvent('fixture',event,'primary',()=>{},signal));
  assert.equal(calls.length,0);
  assert.match(await addEvent('fixture',event,'',value=>{id=value},signal),/already exists/);
  assert.equal(id,'test@group.calendar.google.com');
  assert.deepEqual(calls,['https://www.googleapis.com/calendar/v3/calendars','https://www.googleapis.com/calendar/v3/calendars/test%40group.calendar.google.com/events']);
});

test('multiple duplicate matches are returned and mergeJob preserves each match channel and note',()=>{
  const first={company:'QA Labs',role:'Data Analyst',stage:'Applied' as const,channel:'On-campus' as const,applied:'2026-12-10',next:'2026-12-20',note:'referral note'};
  const second={company:'qa   labs',role:'data  analyst',stage:'Processing' as const,channel:'Off-campus' as const,applied:'2026-12-12',next:'',note:'portal note'};
  const other={company:'Other Corp',role:'Data Analyst',stage:'Applied' as const,channel:'Unknown' as const,applied:'2026-12-15',next:'',note:'unrelated'};
  const draft=extractJob('Company: QA Labs\nRole: Data Analyst\nStage: Interview\nApplied: 2026-12-01\nNext: 2027-01-10');
  const found=matches([first,second,other],draft);
  assert.deepEqual(found,[first,second]);
  assert.deepEqual(mergeJob(first,draft),{...first,stage:'Interview',applied:'2026-12-01',next:'2027-01-10'});
  assert.deepEqual(mergeJob(second,draft),{...second,stage:'Interview',applied:'2026-12-01',next:'2027-01-10'});
  const blankDateDraft=extractJob('Company: QA Labs\nRole: Data Analyst\nStage: Offer\nApplied: invalid\nNext: 2027-02-30');
  assert.deepEqual(mergeJob(first,blankDateDraft),{...first,stage:'Offer'});
  assert.equal(mergeJob(first,blankDateDraft).channel,'On-campus');
  assert.equal(mergeJob(first,blankDateDraft).note,'referral note');
});

test('extractJob handles Assessment stage, Follow-up header and rejects pre-cutoff dates',()=>{
  const parsed=extractJob('Company: Northwind\nRole: Backend Engineer\nWe invite you to the technical assessment.\nApplied: 2026-11-20\nFollow-up: 2027-01-15');
  assert.equal(parsed.company,'Northwind');
  assert.equal(parsed.role,'Backend Engineer');
  assert.equal(parsed.stage,'Assessment');
  assert.equal(parsed.applied,'');
  assert.equal(parsed.next,'2027-01-15');
  assert.throws(()=>makeEvent('Focus\x07Block','2027-01-01T10:00',30));
  assert.throws(()=>makeEvent('Focus','2027-01-01T10:00',1441));
});

test('extractJob delegates to extractJobFromEmail for structured campus placement tables',()=>{
  const parsed=extractJob(
    'Dear Students,\nCompany\nCloudKeeper\nRole: DevOps\nStatus: Resume Shortlisting\nCareer Development Cell',
  );
  assert.equal(parsed.company,'CloudKeeper');
  assert.equal(parsed.role,'DevOps');
  assert.equal(parsed.channel,'On-campus');
  assert.equal(parsed.stage,'Processing');
});

test('captureTokenRequest sends exact GET/POST/DELETE requests with Bearer auth and no-store',async t=>{
  const recorded:Array<{url:string;method?:string;cache?:RequestCache;auth?:string|null}>=[];
  t.mock.method(globalThis,'fetch',async(input:string|URL|Request,init?:RequestInit)=>{
    const headers=new Headers(init?.headers);
    recorded.push({
      url:String(input),
      method:init?.method,
      cache:init?.cache,
      auth:headers.get('Authorization'),
    });
    if(init?.method==='GET')return Response.json({configured:true,createdAt:'2027-01-02T10:00:00.000Z'});
    if(init?.method==='POST')return Response.json({token:'lifeos_cap_'+'A'.repeat(43),createdAt:'2027-01-02T11:00:00.000Z'});
    return new Response(null,{status:204});
  });

  const api=captureTokenRequest(async()=>'session-jwt-123',new AbortController().signal);
  const status=await api.status();
  assert.deepEqual(status,{configured:true,createdAt:'2027-01-02T10:00:00.000Z'});

  const created=await api.rotate();
  assert.equal(created.token,'lifeos_cap_'+'A'.repeat(43));
  assert.equal(created.createdAt,'2027-01-02T11:00:00.000Z');

  await api.revoke();

  assert.deepEqual(recorded,[
    {url:'/api/capture/token',method:'GET',cache:'no-store',auth:'Bearer session-jwt-123'},
    {url:'/api/capture/token',method:'POST',cache:'no-store',auth:'Bearer session-jwt-123'},
    {url:'/api/capture/token',method:'DELETE',cache:'no-store',auth:'Bearer session-jwt-123'},
  ]);
});

test('captureTokenRequest maps non-OK responses to ApiError with code and Retry-After',async t=>{
  let call=0;
  t.mock.method(globalThis,'fetch',async()=>{
    call+=1;
    if(call===1){
      return new Response(JSON.stringify({error:'Unauthorized',code:'session_expired'}),{
        status:401,
        headers:{'Content-Type':'application/json'},
      });
    }
    if(call===2){
      return new Response(JSON.stringify({error:'Rate limited',code:'rate_limited'}),{
        status:429,
        headers:{'Content-Type':'application/json','Retry-After':'15'},
      });
    }
    return new Response('Internal Error',{status:500});
  });

  const api=captureTokenRequest(async()=>'session-jwt-123',new AbortController().signal);
  await assert.rejects(
    ()=>api.status(),
    (err:unknown)=>err instanceof ApiError&&err.status===401&&err.code==='session_expired',
  );
  await assert.rejects(
    ()=>api.rotate(),
    (err:unknown)=>err instanceof ApiError&&err.status===429&&err.code==='rate_limited'&&err.retryAfterSec===15,
  );
  await assert.rejects(
    ()=>api.revoke(),
    (err:unknown)=>err instanceof ApiError&&err.status===500&&err.code===undefined,
  );
});



