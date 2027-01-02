import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export default async function scheduleAcceptance({browser,origin}) {
  if(process.env.MULTI_USER!=='true') return;
  const request = async (token, body, aware=true) => fetch(origin+'/api/plan',{
    method:body?'PUT':'GET',
    headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json',
      ...(aware?{'x-lifeos-schedule':'1'}:{})},
    body:body&&JSON.stringify(body),
  });
  const other = async () => (await request('other-session')).json();
  const owner = async () => (await request('valid-session')).json();
  const before = await owner();
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  await page.addInitScript(()=>localStorage.setItem('lifeos-auth', JSON.stringify({
    access_token:'other-session',refresh_token:'test-only',expires_at:Math.floor(Date.now()/1000)+3600,
    token_type:'bearer',expires_in:3600,user:{id:'22222222-2222-4222-8222-222222222222',
    email:'other@example.test',app_metadata:{provider:'google'},user_metadata:{},aud:'authenticated'}
  })));
  const button = name => page.getByRole('button',{name,exact:true}).first();
  const waitFor = async predicate => {
    for(let i=0;i<50;i++){
      const state=await other();
      if(predicate(state.data))return state;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    throw Error('Private schedule did not round-trip');
  };
  await page.goto(origin);
  await button('Regular').waitFor();
  await button('Edit schedule').click();
  await button('Add block').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title',{exact:true}).first().fill('Independent practice');
  await dialog.getByLabel('Start',{exact:true}).first().fill('08:30');
  await dialog.getByLabel('Minutes',{exact:true}).first().fill('60');
  await dialog.getByLabel('Include in Light',{exact:true}).first().check();
  await dialog.getByLabel('Light minutes',{exact:true}).first().fill('25');
  await button('Save schedule').click();
  const saved=await waitFor(p=>p.schedule?.[0]?.blocks[0]?.light?.minutes===25);
  const day=saved.data.schedule[0].from;
  const id=saved.data.schedule[0].blocks[0].id;
  assert.equal((await request('invalid',saved)).status,401);
  assert.equal((await request('other-session',{...saved,data:{...saved.data,schedule:undefined}},false)).status,409);
  assert.equal((await request('other-session',{...saved,revision:0})).status,409);
  await page.getByTestId('task-toggle').first().check();
  await waitFor(p=>p.days[day]?.scheduleDone?.includes(id));
  await button('Light').click();
  await waitFor(p=>p.days[day]?.mode==='Light');
  await page.reload();
  await page.getByText('Independent practice',{exact:true}).first().waitFor();
  assert.equal(await button('Light').getAttribute('aria-pressed'),'true');
  assert(await page.getByTestId('task-toggle').first().isChecked());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await button('Regular').click();
  await waitFor(p=>p.days[day]?.mode==='Regular');
  assert(await page.getByTestId('task-toggle').first().isChecked());
  assert.deepEqual(await owner(),before);
  console.log('PASS: non-owner editor, mode persistence, independent completion, stale clients and isolation');

  await page.route('**/api/plan',r=>r.request().method()==='PUT'?
    r.fulfill({status:401,json:{error:'expired'}}):r.continue());
  await button('Light').click();
  const recover=button('Download draft');
  await recover.waitFor();
  const [file]=await Promise.all([page.waitForEvent('download'),recover.click()]);
  const copy=JSON.parse(await readFile(await file.path(),'utf8'));
  assert.equal(copy.schedule[0].blocks[0].id,id);
  assert.equal(copy.days[day].mode,'Light');
  assert.equal((await other()).data.days[day].mode,'Regular');
  await page.close();
  console.log('PASS: expired save preserves schedule, local mode and cloud revision');
}
