import assert from 'node:assert/strict';
import {join} from 'node:path';
import scheduleAcceptance from './schedule-browser.mjs';
export default async function acceptance({page,browser,origin}){
 const empty={jobs:[],days:{}};
 const request=async (token,body,site=origin)=>fetch(origin+'/api/plan',{
  method:body?'PUT':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),Origin:site,'Content-Type':'application/json','x-lifeos-schedule':'1'},body:body?JSON.stringify(body):undefined
 });
 const api=async body=>request('valid-session',body);
 const get=async()=>{const r=await api();assert.equal(r.status,200);return r.json()};
 assert.equal((await request('')).status,401);
 assert.equal((await request('invalid')).status,401);
 if(process.env.MULTI_USER!=='true') assert.equal((await request('other-session')).status,403);
 assert.equal((await request('valid-session',{revision:0,data:empty},'https://external.example')).status,403);
 const original=await get();
 assert.equal((await api({revision:original.revision,data:{jobs:[{}],days:{}}})).status,400);
 const job={company:'QA Labs',role:'Engineer',stage:'Applied',channel:'Off-campus',applied:'2026-11-21',next:'',note:''};
 assert.equal((await api({revision:original.revision,data:{...empty,jobs:[{...job,applied:'2026-11-20'}]}})).status,400);
 const write={revision:original.revision,data:{...empty,jobs:[job]}};
 assert.equal((await api(write)).status,200);
 assert.equal((await api(write)).status,409);
 assert.equal((await get()).data.jobs[0].company,'QA Labs');
 console.log('PASS: authentication, owner restriction, origin, schema, cutoff, PostgreSQL and conflict detection');
 await page.getByText(/google/i).first().waitFor({timeout:8000});
 const signIn=async p=>{
  await p.addInitScript(()=>localStorage.setItem('lifeos-auth',JSON.stringify({
   access_token:'valid-session',refresh_token:'test-only',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',expires_in:3600,
   user:{id:'11111111-1111-4111-8111-111111111111',email:'owner@example.test',app_metadata:{provider:'google'},user_metadata:{},aud:'authenticated'}
  })));
  await p.goto(origin);p.setDefaultTimeout(12000);
  await p.getByTestId('task-toggle').first().waitFor();
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 };
 const waitForPlan=async predicate=>{
  for(let i=0;i<80;i++){if(predicate((await get()).data))return;await new Promise(done=>setTimeout(done,100))}
  throw Error('Expected change did not reach database');
 };
 if(process.env.MULTI_USER==='true'){
  const other=async body=>request('other-session',body);
  const mine=await get();
  const theirs=await (await other()).json();
  assert.equal(mine.legacy,true);
  assert.equal(theirs.legacy,false);
  assert.deepEqual(theirs.data.jobs,[]);
  const different={jobs:[],days:{'2027-01-03':{memo:'Second account only'}}};
  assert.equal((await other({revision:theirs.revision,data:different})).status,200);
  assert.deepEqual((await (await other()).json()).data,different);
  assert.deepEqual(await get(),mine);
  assert.equal((await api({revision:mine.revision,data:{...empty,days:{'2027-01-01':{custom:[{id:'bad',title:'',done:0,minutes:-1}]}}}})).status,400);
  console.log('PASS: independent Google accounts and invalid task rejection');
 }
 await signIn(page);
 assert.equal(await page.getByTestId('backup-import').count(),0);
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const input=page.getByTestId('backup-import');
 await input.setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...empty,lifeosVersion:1}))});
 await page.getByTestId('restore-preview').waitFor();
 assert.equal((await get()).data.jobs[0].company,'QA Labs');
 await page.getByRole('button',{name:'Close dialog'}).click();
 await page.getByRole('button',{name:'Plan my day',exact:true}).click();
 await page.getByRole('dialog').waitFor();
 await page.getByRole('button',{name:'Close dialog'}).click();
 await page.getByTestId('add-task').first().click();
 await page.getByTestId('task-title').fill('Review project notes');
 await page.getByTestId('save-task').click();
 const items=d=>Object.values(d.days).flatMap(day=>day.custom??[]);
 await waitForPlan(d=>items(d).some(t=>t.title==='Review project notes'));
 await page.getByTestId('custom-toggle').first().click();
 await waitForPlan(d=>items(d).some(t=>t.done));
 await page.getByRole('navigation').getByRole('button',{name:'Weekly plan'}).click();
 await page.getByTestId('add-task').first().waitFor();
 await page.getByText('Review project notes',{exact:true}).first().waitFor();
 await page.getByRole('navigation').getByRole('button',{name:'Daily plan'}).click();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('PASS: mobile task creation and completion reflected in weekly view');
 const shot=async(p,name)=>{if(process.env.CHECK_DIR)await p.screenshot({path:join(process.env.CHECK_DIR,name+'.png')})};
 await shot(page,'mobile');
 await page.getByTestId('task-toggle').first().click();
 await page.getByTestId('day-note').fill('Practice before lunch');
 await waitForPlan(d=>Object.values(d.days).some(day=>day.memo==='Practice before lunch'&&Object.values(day).includes(true)));
 const desktop=await browser.newPage({viewport:{width:1440,height:950}});
 await signIn(desktop);
 assert.equal(await desktop.getByTestId('day-note').inputValue(),'Practice before lunch');
 await shot(desktop,'desktop');
 await page.getByTestId('jobs-tab').first().click();
 await page.getByTestId('new-job').first().click();
 await page.getByTestId('company').fill('Orbit Labs');
 await page.getByTestId('role').fill('Developer');
 await page.getByTestId('save-job').click();
 await waitForPlan(d=>d.jobs.some(j=>j.company==='Orbit Labs'));
 await page.getByText('Orbit Labs',{exact:false}).first().waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await shot(page,'jobs');
 const manifest=await (await fetch(origin+'/manifest.webmanifest')).json();
 assert.equal(manifest.display,'standalone');
 assert(manifest.icons.length>0);
 console.log('PASS: mobile tasks, desktop sync, job creation, responsive layout, install manifest');
 await page.getByText('Orbit Labs',{exact:true}).first().click();
 await page.getByTestId('company').fill('Local draft');
 const remote=await get();
 remote.data.jobs=remote.data.jobs.filter(j=>j.company!=='Orbit Labs');
 assert.equal((await api(remote)).status,200);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.getByText('Application changed',{exact:true}).waitFor();
 assert.equal(await page.getByTestId('company').inputValue(),'Local draft');
 assert.equal(await page.getByTestId('save-job').isEnabled(),false);
 assert.equal((await get()).data.jobs.some(j=>j.company==='Local draft'),false);
 await desktop.route('**/api/plan',r=>r.request().method()==='PUT'?r.fulfill({status:401,json:{error:'expired'}}):r.continue());
 await desktop.getByTestId('day-note').fill('Keep my draft');
 const recover=desktop.getByRole('button',{name:'Download draft'});
 await recover.waitFor();
 const [file]=await Promise.all([desktop.waitForEvent('download'),recover.click()]);
 const copy=JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(),'utf8'));
 assert(Object.values(copy.days).some(d=>d.memo==='Keep my draft'));
 let warned=false;
 desktop.once('dialog',async d=>{warned=/discard/i.test(d.message());await d.dismiss()});
 await desktop.getByRole('button',{name:'Sign out',exact:true}).click();
 assert(warned && await recover.isVisible());
 console.log('PASS: remote deletion preserves form, expired save supports draft export and canceling sign-out');

 const editor=await browser.newPage({viewport:{width:390,height:844}});
 await signIn(editor);
 await editor.getByRole('button',{name:'Edit schedule',exact:true}).click();
 const dialog=editor.getByRole('dialog');
 await dialog.getByRole('button',{name:'Add block',exact:true}).click();
 const title=dialog.getByLabel('Title',{exact:true}).first();
 await title.fill('Unsynced block');
 await dialog.getByLabel('Start',{exact:true}).first().fill('08:30');
 await dialog.getByLabel('Minutes',{exact:true}).first().fill('30');
 const save=dialog.getByRole('button',{name:'Save schedule',exact:true});
 assert(await save.isEnabled());
 const snapshot=await get();
 let expired=false;
 let writes=0;
 await editor.route('**/api/plan',route=>{
  if(route.request().method()==='PUT'){
   writes++;
   return route.fulfill({status:409,json:{error:'unexpected write'}});
  }
  return expired?route.fulfill({status:401,json:{error:'expired'}}):route.fulfill({json:{
   ...snapshot,revision:snapshot.revision+1,
   data:{...snapshot.data,schedule:[{from:'2026-12-01',blocks:[]}]}
  }});
 });
 const poll=()=>editor.evaluate(()=>window.dispatchEvent(new Event('online')));
 await poll();
 await dialog.getByRole('alert').filter({hasText:'The cloud plan changed.'}).waitFor();
 assert.equal(await title.inputValue(),'Unsynced block');
 assert(await save.isDisabled());
 expired=true;
 await poll();
 await dialog.getByRole('alert').filter({hasText:'Your session expired.'}).waitFor();
 assert(await save.isDisabled());
 const [draft]=await Promise.all([editor.waitForEvent('download'),dialog.getByRole('button',{name:'Download draft'}).click()]);
 const recovered=JSON.parse(await (await import('node:fs/promises')).readFile(await draft.path(),'utf8'));
 assert.equal(recovered.blocks[0].title,'Unsynced block');
 let discard=false;
 editor.once('dialog',async d=>{discard=/discard/i.test(d.message());await d.dismiss()});
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 assert(discard && await title.isVisible());
 assert.equal(writes,0);
 assert.deepEqual(await get(),snapshot);
 await editor.close();
 console.log('PASS: stale schedule form blocks saves, survives expiry and warns on discard');
 await scheduleAcceptance({browser,origin});
}
