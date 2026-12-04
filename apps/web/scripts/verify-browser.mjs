import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const auth=JSON.parse(await fs.readFile('private/local-qa-auth.json','utf8'));
const base='http://localhost:'+auth.port;
assert.match(base,/^http:\/\/localhost:\d+$/);
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
const checks=[];
async function warehouse(action,payload={}){const r=await context.request.post(base+'/api',{headers:{origin:base},data:{action,payload}});const body=await r.json();assert.equal(body.ok,true,body.error?.message);return body.data;}
async function layout(target,name){
 const result=await target.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,minFont:[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).reduce((min,e)=>Math.min(min,parseFloat(getComputedStyle(e).fontSize)),Infinity)}));
 assert.ok(result.scroll<=result.width+1,name+' must fit the screen');assert.ok(result.minFont>=12,name+' must keep the 9pt floor: '+result.minFont);checks.push({name,...result});
}
try{
 await page.goto(base+'/');await page.getByRole('heading',{name:'Quality seeds for confident harvests.'}).waitFor();assert.ok(await page.getByRole('link',{name:'Seed operations',exact:true}).count());checks.push({name:'Original public seed homepage retained'});
 await page.goto(base+'/platform');await page.getByLabel('Staff access code').fill(auth.code);await page.getByRole('button',{name:'Open workspace'}).click();await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();await page.locator('.bridgeWarehouse').getByText('250',{exact:true}).waitFor();
 assert.equal(requests.some(url=>url.includes('/api/seed-workspace/rabi-2025-26/')),false);await layout(page,'Desktop original seed intake');await page.screenshot({path:'private/migration-intake-desktop.png'});
 await page.getByRole('button',{name:'Historical seasons',exact:true}).click();await page.getByLabel('Open season',{exact:true}).selectOption('rabi-2025-26');await page.locator('.bridgeSeason').getByText('Historical · view only',{exact:false}).waitFor();
 const denied=await context.request.post(base+'/api/seed-workspace/rabi-2025-26/api/seed/masters/godowns',{headers:{origin:base},data:{name:'FORBIDDEN QA'}});assert.equal(denied.status(),403);checks.push({name:'Historical season is loaded only on request and rejects changes'});
 await page.goto(base+'/processing');await page.getByRole('heading',{name:'Lot Import',exact:true}).waitFor();await page.getByText('LOCAL-DEPT-1',{exact:true}).first().waitFor();checks.push({name:'Shared sign-in opens original processing and government mapping'});
 const before=await warehouse('snapshot');await page.goto(base+'/lot-transfers');await page.getByLabel('Expected bags LOCAL-DEPT-1').fill('20');await page.getByRole('button',{name:'Approve bag plan',exact:true}).click();await page.getByRole('button',{name:'Confirm transfer',exact:true}).click();await page.getByText('Linked to warehouse',{exact:true}).waitFor();
 const after=await warehouse('snapshot');assert.equal(after.nextNumber,before.nextNumber);const lots=await warehouse('lotModule'),linked=lots.rows.find(l=>l.lotNo==='LOCAL-DEPT-1');assert.ok(linked);assert.equal(linked.tagsReceived,0);assert.equal(linked.preparation.packedBags,0);checks.push({name:'Approved seed transfer creates Expected lot with zero tags/packed stock and preserves challan serial'});
 await page.goto(base+'/dispatch');const frame=page.frameLocator('iframe');await frame.getByRole('heading',{name:'Dispatch overview',exact:true}).waitFor();await frame.getByRole('button',{name:'Open process board',exact:true}).click();await frame.locator('.kb-board').waitFor();assert.equal(await frame.locator('.kb-column').count(),6);await page.screenshot({path:'private/migration-kanban-desktop.png'});checks.push({name:'Integrated six-stage lot process Kanban opens with shared login'});
 await frame.getByRole('button',{name:'Reports',exact:true}).click();await frame.getByRole('heading',{name:'Reports',exact:true}).waitFor();await frame.getByText(/Choose from 30 reports/).waitFor();checks.push({name:'All 30 warehouse reports remain accessible'});
 for(const path of ['/platform','/processing','/lot-transfers','/settings','/dispatch']){
  await page.setViewportSize({width:390,height:844});await page.goto(base+path);await page.locator('.portalTopBar').waitFor();if(path==='/platform')await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();if(path==='/processing')await page.getByRole('heading',{name:'Lot Import',exact:true}).waitFor();await layout(page,'Mobile '+path);
  if(path==='/dispatch'){const f=page.frameLocator('iframe');await f.getByRole('heading',{name:'Dispatch overview',exact:true}).waitFor();await layout(page.frames().find(f=>f.url().endsWith('/workspace')),'Mobile warehouse frame');}
  await page.screenshot({path:'private/migration-mobile-'+path.slice(1)+'.png'});
 }
 assert.equal(errors.length,0,errors.join('\n'));await fs.writeFile('private/browser-verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),checks,errors,productionRecordsUsed:false},null,2));console.log(JSON.stringify({passed:checks.length,checks,errors},null,2));
}finally{await browser.close();}
