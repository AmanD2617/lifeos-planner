import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const origin='http://127.0.0.1:35497';
const auth=createServer((req,res)=>{
 res.setHeader('Content-Type','application/json');
 res.setHeader('Access-Control-Allow-Origin',origin);
 res.setHeader('Access-Control-Allow-Headers','*');
 if(req.method==='OPTIONS')return res.end();
 const id=req.headers.authorization==='Bearer valid-session'?'owner':req.headers.authorization==='Bearer other-session'?'other':'';
 if(!id||!req.url.startsWith('/auth/v1/user')){res.statusCode=401;return res.end(JSON.stringify({message:'Unauthorized'}))}
 res.end(JSON.stringify({id:id==='owner'?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222',email:id+'@example.test',email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'google'},user_metadata:{},aud:'authenticated',role:'authenticated'}))
});
await new Promise(resolve=>auth.listen(35498,'127.0.0.1',resolve));
let browser,app;
try{
 app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','35497'],{stdio:'inherit'});
 for(let i=0;i<120;i++){
  if(app.exitCode!==null)throw Error('Next failed to start');
  try{if((await fetch(origin)).ok)break}catch{}
  await delay(250)
 }
 browser=await chromium.launch({channel:process.env.E2E_CHANNEL||'msedge',headless:true,args:['--disable-background-networking']});
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 assert.equal((await page.goto(origin)).status(),200);
 await page.locator('main').first().waitFor({timeout:10000});
 assert.ok((await page.locator('body').innerText()).includes('LifeOS'));
 console.log('PASS: production entry point loads in mobile browser');
 if(existsSync('tests/acceptance.mjs'))await (await import('./acceptance.mjs')).default({page,browser,origin});
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app?.kill();auth.closeAllConnections();auth.close()}
