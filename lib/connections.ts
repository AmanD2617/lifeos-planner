import {z} from 'zod';
import {
  CAPTURE_TOKEN_ENDPOINT,
  extractJobFromEmail,
  type CaptureTokenCreated,
  type CaptureTokenStatus,
} from './capture';
import {ApiError, parseRetryAfter} from './client';
import {type Job} from './contract';

const captureTokenStatusSchema=z.object({
  configured:z.boolean(),
  createdAt:z.string().nullable(),
});

const captureTokenCreatedSchema=z.object({
  token:z.string().min(1),
  createdAt:z.string(),
});

async function throwCaptureApiError(response:Response):Promise<never> {
  const retryAfterSec=parseRetryAfter(response.headers?.get?.('Retry-After'));
  let code:string|undefined;
  try {
    const payload=await response.json();
    if(payload&&typeof payload==='object'&&typeof payload.code==='string'&&/^[a-z0-9_]{1,64}$/.test(payload.code)) {
      code=payload.code;
    }
  } catch {
    // Non-JSON error bodies still map cleanly to status and Retry-After.
  }
  throw new ApiError(response.status,{code,retryAfterSec});
}

export function captureTokenRequest(getToken:()=>Promise<string>,signal:AbortSignal) {
  const send=async(method:'GET'|'POST'|'DELETE'):Promise<Response>=>{
    const response=await fetch(CAPTURE_TOKEN_ENDPOINT,{
      method,
      cache:'no-store',
      signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
      headers:{Authorization:'Bearer '+await getToken()},
    });
    if(!response.ok)await throwCaptureApiError(response);
    return response;
  };
  return {
    async status():Promise<CaptureTokenStatus> {
      const response=await send('GET');
      return captureTokenStatusSchema.parse(await response.json());
    },
    async rotate():Promise<CaptureTokenCreated> {
      const response=await send('POST');
      return captureTokenCreatedSchema.parse(await response.json());
    },
    async revoke():Promise<void> {
      await send('DELETE');
    },
  };
}

export function extractJob(text:string):Job {
  return extractJobFromEmail('',text);
}

export function matches(jobs:Job[],draft:Job){
  const key=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
  return jobs.filter(j=>key(j.company)===key(draft.company)&&key(j.role)===key(draft.role));
}

export function mergeJob(previous:Job,draft:Job):Job {
  return {...previous,stage:draft.stage,applied:draft.applied||previous.applied,next:draft.next||previous.next};
}

export function makeEvent(title:string,start:string,minutes:number){
  const at=new Date(start);
  if(!title.trim()||title.length>256||Array.from(title).some(c=>c.charCodeAt(0)<32)||!Number.isInteger(minutes)||minutes<1||minutes>1440||
    !z.iso.datetime({local:true,precision:-1}).safeParse(start).success||!Number.isFinite(+at)||
    new Date(+at-at.getTimezoneOffset()*60000).toISOString().slice(0,16)!==start)throw Error('Invalid event');
  return {summary:title.trim(),start:{dateTime:at.toISOString()},end:{dateTime:new Date(+at+minutes*60000).toISOString()}};
}

type EventData=ReturnType<typeof makeEvent>;
export async function eventId(event:EventData){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(event)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function calendarFile(event:EventData){
  const stamp=(s:string)=>s.replace(/[-:]/g,'').split('.')[0]+'Z';
  const escape=(s:string)=>s.replace(/[\\;,]/g,'\\$&');
  function fold(line:string){
    let result='',size=0;
    const encoder=new TextEncoder();
    for(const c of line){
      const n=encoder.encode(c).length;
      if(size+n>75){result+='\r\n ';size=1}
      result+=c;size+=n;
    }
    return result;
  }
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//LifeOS//Planner//EN','BEGIN:VEVENT',
    'UID:'+await eventId(event)+'@lifeos.invalid','DTSTAMP:'+stamp(new Date().toISOString()),
    'DTSTART:'+stamp(event.start.dateTime),'DTEND:'+stamp(event.end.dateTime),
    'SUMMARY:'+escape(event.summary),'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n');
}

export const scope='https://www.googleapis.com/auth/calendar.app.created';
type GIS={initTokenClient:(options:{
  client_id:string;scope:string;include_granted_scopes:false;prompt:string;
  callback:(response:{access_token?:string;scope?:string})=>void;error_callback:()=>void
})=>{requestAccessToken:()=>void}};
function sdk(){
  return (window as Window & {google?:{accounts?:{oauth2?:GIS}}}).google?.accounts?.oauth2;
}

export function loadCalendar(){
  if(sdk())return Promise.resolve();
  return new Promise<void>((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.onload=()=>sdk()?resolve():reject();
    script.onerror=()=>reject();
    document.head.append(script);
  });
}

export function consent(clientId:string){
  return new Promise<string>((resolve,reject)=>{
    const fail=()=>reject(new Error('Access unavailable'));
    const api=sdk();
    if(!api)return fail();
    api.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,prompt:'select_account',
      callback:response=>response.access_token&&response.scope?.split(' ').includes(scope)?resolve(response.access_token):fail(),
      error_callback:fail}).requestAccessToken();
  });
}

export async function addEvent(token:string,event:EventData,calendar:string,created:(id:string)=>void,signal:AbortSignal){
  const post=(path:string,data:unknown)=>fetch('https://www.googleapis.com/calendar/v3/calendars'+path,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(data),credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
  });
  const id=await eventId(event);
  if(!calendar){
    const result=await post('',{summary:'LifeOS'});
    if(!result.ok)throw Error('Calendar unavailable');
    calendar=z.object({id:z.string().min(1)}).parse(await result.json()).id;
    created(calendar);
  }
  if(!/^[\w.-]+@group\.calendar\.google\.com$/.test(calendar))throw Error('Invalid calendar');
  const response=await post('/'+encodeURIComponent(calendar)+'/events',{...event,id});
  if(response.status===409)return 'An event with this ID already exists. Check Google Calendar.';
  if(!response.ok)throw Error('Event unavailable');
  return 'Event added to Google Calendar.';
}

