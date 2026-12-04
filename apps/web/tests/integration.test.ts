import test,{before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {NextRequest} from 'next/server';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {mongo,ensureIndexes,closeMongo,execute} from '../src/server/mongo';
import {hash,type Row} from '../src/server/domain';
import {DEFAULT_CONFIG,seedPolicy,checkSeedRequest,validateSettings} from '../src/integration/policy';
import {integrationActor} from '../src/integration/identity';
import {seedRequest} from '../src/integration/seed-gateway';
import {closeSeedConnections} from '../src/integration/seed-context';
import {handoffCandidates,changeHandoff} from '../src/integration/handoff';
import {GET as integrationGet,PUT as integrationPut} from '../app/api/integration/[action]/route';
import {POST as dispatchPost} from '../app/api/route';
import {GET as seedGet,POST as seedPost} from '../app/api/seed-workspace/[season]/[...path]/route';
import * as XLSX from 'xlsx';
const admin={id:'owner',name:'Local integration admin',email:'piyush.industries.kota@gmail.com',role:'admin',active:true};
const supervisor={id:'supervisor',name:'Local supervisor',role:'supervisor',active:true};
const viewer={id:'dispatcher',name:'Local dispatcher',role:'dispatcher',active:true};
const token='LOCAL-INTEGRATION-'+crypto.randomUUID();
let replica:MongoMemoryReplSet;
const current=DEFAULT_CONFIG.seasons[0],historical=DEFAULT_CONFIG.seasons[1];
const req=(url:string,method='GET',payload?:unknown,cookie=token)=>new NextRequest('http://localhost:3000'+url,{method,headers:{...(cookie?{cookie:'krishiv-owner='+cookie}:{}),...(method!=='GET'?{'Content-Type':'application/json',origin:'http://localhost:3000'}:{})},...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
before(async()=>{replica=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});process.env.MONGODB_URI=replica.getUri();process.env.MONGODB_DB='integration_dispatch_test';process.env.APP_URL='http://localhost:3000';process.env.AUTH_SECRET='integration-test-secret-'.repeat(4);process.env.DISPATCH_WRITES_ENABLED='true';const {db}=await mongo();await ensureIndexes(db);await db.collection('SeedLotLinks').createIndex({id:1},{unique:true});await db.collection('SeedLotLinks').createIndex({dispatchLotId:1},{unique:true});await db.collection('SeedReleases').createIndex({id:1},{unique:true});},{timeout:180000});
beforeEach(async()=>{
  const {client,db}=await mongo();for(const name of (await db.listCollections().toArray()).map(c=>c.name))await db.collection(name).deleteMany({});
  await db.collection('Settings').insertOne({id:'workspace',season:'RABI',fy:'2026-27',inventoryEnabled:true,billingDueHours:24,company:{name:'LOCAL QA'}});
  await db.collection('Users').insertMany([admin,supervisor,viewer]);await db.collection('Sessions').insertOne({id:hash(token),userId:'owner',expiresAt:new Date(Date.now()+3600000).toISOString()});await db.collection('IntegrationSettings').insertOne(structuredClone(DEFAULT_CONFIG));
  for(const season of DEFAULT_CONFIG.seasons){const seed=client.db(season.database);for(const name of(await seed.listCollections().toArray()).map(c=>c.name))await seed.collection(name).deleteMany({});await db.collection('SeedMigrations').insertOne({id:season.id,state:'READY'});await seed.collection('registrations').insertOne({id:'reg-'+season.id,cropRegistrationCode:'REG-1',season:season.code,year:season.year,seasonKey:season.code+'::'+season.year,farmerName:'Local fixture farmer',crop:'MAIZE',variety:'TEST',classStage:'Certified',status:'ACTIVE',allowedIntakeQtl:100,balanceQtl:90,totalReceivedQtl:10,sourceRowNumber:1});}
  const seed=client.db(current.database);await seed.collection('godowns').insertOne({id:'godown',name:'LOCAL QA GODOWN'});
  await seed.collection('lots').insertOne({id:'source-lot',lotCode:'SYS-1',lotNo:1,cropRegistrationId:'reg-'+current.id,godownId:'godown',godownName:'LOCAL QA GODOWN',stackId:'stack',stackNo:'1',currentQtyQtl:10,status:'OPEN'});
  await seed.collection('receipts').insertOne({id:'receipt',receiptNo:'1',receiptDate:'2026-11-01',season:current.code,year:current.year,seasonKey:current.code+'::'+current.year,cropRegistrationId:'reg-'+current.id,lines:[{godownId:'godown',stackNo:'1',noOfBags:25,netWeightQtl:10,qtyQtl:10,allocations:[{lotId:'source-lot',lotCode:'SYS-1',qtyQtl:10}]}]});
  await seed.collection('processinggovtlotmappings').insertOne({id:'mapping',systemLotNo:'SYS-1',govtLotNo:'TAG-1',regCode:'REG-1',netQtyQtl:10,bags:25,godownName:'LOCAL QA GODOWN',stackNo:'1'});
});
after(async()=>{await closeSeedConnections();await closeMongo();await replica.stop();});
async function candidate(){const rows=await handoffCandidates(admin,current.id);assert.equal(rows.length,1);return rows[0];}
function plan(row:Row){return {operation:'approve',seasonId:current.id,key:row.key,sourceHash:row.sourceHash,plannedBags:20,bagWeightKg:40,confirmPlan:true};}
test('shared session authenticates owner and staff, rejects expired or disabled identities',async()=>{
  assert.equal((await integrationActor(req('/api/integration/session'))).id,'owner');
  const {db}=await mongo();await db.collection('Sessions').insertOne({id:hash('STAFF-QA'),userId:viewer.id,expiresAt:new Date(Date.now()+3600000).toISOString()});
  assert.equal((await integrationActor(req('/api/integration/session','GET',undefined,'STAFF-QA'))).id,viewer.id);
  await db.collection('Users').updateOne({id:viewer.id},{$set:{active:false}});await assert.rejects(integrationActor(req('/api/integration/session','GET',undefined,'STAFF-QA')),/session expired/);
  await assert.rejects(integrationActor(req('/api/integration/session','GET',undefined,'')),/Sign in/);
});

test('public visitors cannot read seed, stock, reports, identities or backups without signing in',async()=>{
  for(const action of ['identity','session','candidates','backup']){
    const response=await integrationGet(req('/api/integration/'+action,'GET',undefined,''),{params:Promise.resolve({action})});
    assert.equal(response.status,401,action);const body=await response.json();assert.equal(body.code,'UNAUTHENTICATED');assert.equal(body.user,undefined);assert.equal(body.rows,undefined);assert.equal(body.tables,undefined);
  }
  const seed=await seedGet(req('/api/seed-workspace/'+current.id+'/api/seed/bootstrap/core','GET',undefined,''),{params:Promise.resolve({season:current.id,path:['api','seed','bootstrap','core']})});assert.equal(seed.status,401);
  for(const action of ['snapshot','lotModule','pendingInvoiceReport','pdf']){
    const response=await dispatchPost(req('/api','POST',{action,payload:{}},'')),body=await response.json();assert.equal(body.ok,false,action);assert.equal(body.error.code,'UNAUTHENTICATED');assert.equal(body.data,undefined);
  }
});

test('cross-site requests cannot change stock, integration settings or seed records even with a valid cookie',async()=>{
  const foreign=(url:string,payload:unknown,method='POST')=>new NextRequest('http://localhost:3000'+url,{method,headers:{cookie:'krishiv-owner='+token,origin:'https://unrelated.invalid','sec-fetch-site':'cross-site','content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await dispatchPost(foreign('/api',{action:'saveLot',payload:{lotNo:'FORBIDDEN'}}))).status,403);
  assert.equal((await integrationPut(foreign('/api/integration/settings',{...DEFAULT_CONFIG,handoffMode:'AUTOMATIC'},'PUT'),{params:Promise.resolve({action:'settings'})})).status,403);
  assert.equal((await seedPost(foreign('/api/seed-workspace/'+current.id+'/api/seed/masters/godowns',{name:'FORBIDDEN'}),{params:Promise.resolve({season:current.id,path:['api','seed','masters','godowns']})})).status,403);
  const {client,db}=await mongo();assert.equal(await db.collection('Lots').countDocuments(),0);assert.equal(await db.collection('Counters').countDocuments(),0);assert.equal((await db.collection('IntegrationSettings').findOne({id:'workspace'}))?.version,1);assert.equal(await client.db(current.database).collection('godowns').countDocuments(),1);
});

test('warehouse identity remains available when seed permission is disabled',async()=>{
  const {db}=await mongo();await db.collection('IntegrationSettings').updateOne({id:'workspace'},{$set:{'access.DISPATCHER':'NONE'}});
  await db.collection('Sessions').insertOne({id:hash('NO-SEED-QA'),userId:viewer.id,expiresAt:new Date(Date.now()+3600000).toISOString()});
  const response=await integrationGet(req('/api/integration/identity','GET',undefined,'NO-SEED-QA'),{params:Promise.resolve({action:'identity'})});
  assert.equal(response.status,200);assert.equal((await response.json()).user.role,'DISPATCHER');
  const denied=await integrationGet(req('/api/integration/session','GET',undefined,'NO-SEED-QA'),{params:Promise.resolve({action:'session'})});assert.equal(denied.status,403);
});
test('staff sign-in establishes the shared HTTP-only cookie without changing the owner identity',async()=>{
  const code='LOCAL-QA-CODE-'+crypto.randomBytes(32).toString('hex'),{db}=await mongo();await db.collection('Users').updateOne({id:viewer.id},{$set:{codeHash:hash(code)}});
  const response=await dispatchPost(req('/api','POST',{action:'login',payload:{code}},''));const body=await response.json();assert.equal(body.ok,true,body.error?.message);const cookie=response.cookies.get('krishiv-owner');assert.ok(cookie?.value);assert.ok(response.headers.get('set-cookie')?.includes('HttpOnly'));assert.equal((await integrationActor(req('/api/integration/session','GET',undefined,cookie!.value))).id,viewer.id);
});
test('current season loads by default; historical data is returned only for an explicit selected season',async()=>{
  const response=await integrationGet(req('/api/integration/session'),{params:Promise.resolve({action:'session'})}),body=await response.json();assert.equal(body.season.id,current.id);assert.equal(body.historical,false);assert.equal(body.counts.lots,1);assert.equal(body.seasons.length,2);
  const old=await integrationGet(req('/api/integration/session?season='+historical.id),{params:Promise.resolve({action:'session'})}),archive=await old.json();assert.equal(archive.historical,true);assert.equal(archive.readOnly,true);assert.equal(archive.counts.lots,0);
});
test('concurrent seed requests retain their selected database and season without creating password users',async()=>{
  const responses=await Promise.all(Array.from({length:8},(_,i)=>seedRequest(seedPolicy(DEFAULT_CONFIG,'admin',i%2?historical.id:current.id),admin,'GET','/api/seed/bootstrap/core')));
  for(let i=0;i<responses.length;i++){assert.equal(responses[i].status,200,responses[i].body.toString());const body=JSON.parse(responses[i].body.toString());assert.equal(body.registrations.length,1);assert.equal(body.registrations[0].id,'reg-'+(i%2?historical.id:current.id));assert.equal(body.season.id,i%2?historical.id:current.id);}
  const {client}=await mongo();for(const season of DEFAULT_CONFIG.seasons)assert.equal(await client.db(season.database).collection('users').countDocuments(),0);
});
test('history and viewers reject writes, while report POSTs remain permitted',async()=>{
  const policy=seedPolicy(DEFAULT_CONFIG,'admin',historical.id);assert.throws(()=>checkSeedRequest(policy,'POST','/api/seed/intake/receipts'),/Historical/);assert.doesNotThrow(()=>checkSeedRequest(policy,'POST','/api/seed/reports/preview'));
  assert.throws(()=>checkSeedRequest(seedPolicy(DEFAULT_CONFIG,'dispatcher',current.id),'POST','/api/seed/masters/godowns'),/view-only/);
  assert.throws(()=>checkSeedRequest(policy,'POST','/api/auth/login'),/unavailable/);assert.throws(()=>checkSeedRequest(policy,'POST','/api/seed/database/restore'),/cloud backup/);
});
test('current seed write uses shared supervisor identity and remains isolated from historical masters',async()=>{
  const result=await seedRequest(seedPolicy(DEFAULT_CONFIG,'supervisor',current.id),supervisor,'POST','/api/seed/masters/godowns',{name:'NEW QA GODOWN'});assert.equal(result.status,403,result.body.toString());
  assert.equal(await (await mongo()).client.db(current.database).collection('godowns').countDocuments(),1,'A forbidden write must not create a godown.');
  const allowed=await seedRequest(seedPolicy(DEFAULT_CONFIG,'admin',current.id),admin,'POST','/api/seed/masters/godowns',{name:'NEW QA GODOWN'});assert.equal(allowed.status,200,allowed.body.toString());
  const {client}=await mongo();assert.equal(await client.db(historical.database).collection('godowns').countDocuments(),0);assert.equal(await client.db(current.database).collection('godowns').countDocuments(),2);
});
test('manual transfer requires plan approval, creates zero-stock Expected lot and does not allocate challan serials',async()=>{
  const row=await candidate(),{db}=await mongo();assert.equal((await changeHandoff(admin,plan(row)))?.status,'APPROVED');assert.equal(await db.collection('Lots').countDocuments(),0);
  const result=await changeHandoff(supervisor,{operation:'send',seasonId:current.id,key:row.key});assert.equal(result?.status,'LINKED');const lot=await db.collection('Lots').findOne({id:result!.dispatchLotId});assert.equal(lot?.tagsReceived,0);assert.equal(lot?.expectedTags,20);assert.equal(lot?.preparation.packedBags,0);assert.equal(await db.collection('Counters').countDocuments(),0);assert.equal(await db.collection('Challans').countDocuments(),0);
  const state=await execute('snapshot',{},'',token);assert.equal(state.ok,true);assert.equal(state.data.availableLots.length,0);
});
test('automatic mode transfers only after an approved bag plan; repeated and concurrent sends remain idempotent',async()=>{
  const {db}=await mongo();await db.collection('IntegrationSettings').updateOne({id:'workspace'},{$set:{handoffMode:'AUTOMATIC'}});const row=await candidate();
  assert.equal(await db.collection('Lots').countDocuments(),0);const result=await changeHandoff(admin,plan(row));assert.equal(result?.status,'LINKED');
  const repeats=await Promise.all([changeHandoff(admin,plan(row)),changeHandoff(supervisor,{operation:'send',seasonId:current.id,key:row.key})]);assert.ok(repeats.every(x=>x?.alreadyLinked));assert.equal(await db.collection('Lots').countDocuments(),1);assert.equal(await db.collection('SeedLotLinks').countDocuments(),1);
});
test('changed source, oversized bags, unapproved plans and unauthorized staff cannot create dispatch stock',async()=>{
  const row=await candidate();await assert.rejects(changeHandoff(viewer,plan(row)),/supervisor or admin/);await assert.rejects(changeHandoff(admin,{...plan(row),plannedBags:26}),/exceeds/);await assert.rejects(changeHandoff(admin,{operation:'send',seasonId:current.id,key:row.key}),/Approve/);
  await changeHandoff(admin,plan(row));const {client,db}=await mongo();await client.db(current.database).collection('registrations').updateOne({cropRegistrationCode:'REG-1'},{$set:{variety:'CHANGED'}});await assert.rejects(changeHandoff(admin,{operation:'send',seasonId:current.id,key:row.key}),/source may have changed/);assert.equal(await db.collection('Lots').countDocuments(),0);
});
test('admin can change future transfer policy and seed role access with an optimistic version guard',async()=>{
  const next=validateSettings(structuredClone(DEFAULT_CONFIG),{...DEFAULT_CONFIG,handoffMode:'AUTOMATIC',access:{...DEFAULT_CONFIG.access,DISPATCHER:'USER'}});assert.equal(next.handoffMode,'AUTOMATIC');assert.equal(next.version,2);assert.equal(next.access.ADMIN,'ADMIN');assert.throws(()=>validateSettings(next,DEFAULT_CONFIG),/Settings changed/);
  const response=await integrationPut(req('/api/integration/settings','PUT',{...DEFAULT_CONFIG,handoffMode:'AUTOMATIC'}),{params:Promise.resolve({action:'settings'})});assert.equal(response.status,200);const {db}=await mongo();assert.equal((await db.collection('IntegrationSettings').findOne({id:'workspace'}))?.version,2);assert.equal(await db.collection('Counters').countDocuments(),0);
});
test('seed intake writes and report export remain functional after schema and dependency upgrades',async()=>{
  const result=await seedRequest(seedPolicy(DEFAULT_CONFIG,'supervisor',current.id),supervisor,'POST','/api/seed/intake/receipts',{receiptDate:'2026-11-02',cropRegistrationId:'reg-'+current.id,lines:[{id:'new-qa-line',godownId:'godown',stackNo:'2',grossWeightQtl:4.1,noOfBags:10,weightPerBagKg:40,netWeightQtl:4,moisturePercent:0,vehicleNo:'LOCAL-QA',remarks:''}]});
  assert.equal(result.status,200,result.body.toString());const {client,db}=await mongo(),seed=client.db(current.database);assert.equal(await seed.collection('receipts').countDocuments(),2);assert.equal(await seed.collection('lots').countDocuments(),2);assert.equal(await db.collection('Lots').countDocuments(),0);
  const exported=await seedRequest(seedPolicy(DEFAULT_CONFIG,'admin',current.id),admin,'POST','/api/seed/reports/export',{reportType:'REGISTRATION_PENDING_RECEIVED'});assert.equal(exported.status,200,exported.body.toString());assert.ok(exported.disposition?.includes('.xlsx'));assert.equal(exported.body.subarray(0,2).toString(),'PK');const workbook=XLSX.read(exported.body,{type:'buffer'});assert.ok(workbook.SheetNames.length>0);
});
