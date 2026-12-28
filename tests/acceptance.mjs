import assert from 'node:assert/strict';
import {join} from 'node:path';
export default async function acceptance({page,browser,origin}){
 const empty={jobs:[],days:{}};
 const request=async (token,body,site=origin)=>fetch(origin+'/api/plan',{
  method:body?'PUT':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),Origin:site,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined
 });
 const api=async body=>request('valid-session',body);
 const get=async()=>{const r=await api();assert.equal(r.status,200);return r.json()};
 assert.equal((await request('')).status,401);
 assert.equal((await request('invalid')).status,401);
 assert.equal((await request('other-session')).status,403);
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
 await signIn(page);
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
}
