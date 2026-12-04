import test,{before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {mongo,ensureIndexes,execute,closeMongo,loadTables} from '../src/server/mongo';
import {hash,TABLES,type Row,type Tables} from '../src/server/domain';
import {dailyReport} from '../src/server/daily-report';
import {prepareMigration} from '../src/server/migration';
import {syncFinalSource} from '../src/server/cutover';
import {makePdf} from '../src/server/pdf';
import {signed,verified} from '../src/server/auth';
import {encrypt,decrypt} from '../src/server/gmail';

test('final frozen source sync retains cloud sessions and mail settings without reallocating stock or serials',async()=>{
  const l=await lot();await issue(l,20);
  const {client,db}=await mongo(),tables=await loadTables(db,undefined,TABLES);
  const baseline=prepareMigration({tables});await db.collection('Metadata').insertOne({id:'migration',sha256:baseline.sha256,counts:baseline.counts});
  await db.collection('Secrets').insertOne({id:'gmail',ciphertext:'local-test-only'});
  const incoming=structuredClone(tables);incoming.Settings[0].dailyEmail={enabled:false};incoming.Settings[0].migratedToWebAt='2026-11-28T07:00:00Z';
  incoming.Audit.push({id:'local-cutover-event',action:'MIGRATED_TO_WEB'});
  assert.equal((await syncFinalSource(client,db,{tables:incoming}))?.changed,2);
  assert.equal((await syncFinalSource(client,db,{tables:incoming}))?.changed,0);
  assert.ok(await db.collection('Sessions').findOne({id:hash(ownerToken)}));
  assert.equal((await db.collection('Secrets').findOne({id:'gmail'}))?.ciphertext,'local-test-only');
  assert.equal(ok(await api('snapshot')).nextNumber,'RABI/2026-27/0002');assert.equal(ok(await api('snapshot')).availableLots[0].remainingBags,80);
});

test('final source sync refuses drift and an activated production database',async()=>{
  const {client,db}=await mongo(),tables=await loadTables(db,undefined,TABLES);
  const baseline=prepareMigration({tables});await db.collection('Metadata').insertOne({id:'migration',sha256:baseline.sha256});
  const incoming=structuredClone(tables);incoming.Settings[0].dailyEmail={enabled:false};incoming.Settings[0].migratedToWebAt='2026-11-28T07:00:00Z';
  await db.collection('Products').insertOne({id:'local-cloud-edit',name:'Local test'});
  await assert.rejects(syncFinalSource(client,db,{tables:incoming}),/Cloud business records changed/);
  assert.ok(await db.collection('Products').findOne({id:'local-cloud-edit'}));
  await db.collection('Metadata').insertOne({id:'cutover',state:'ACTIVE'});
  await assert.rejects(syncFinalSource(client,db,{tables:incoming}),/Production has been activated/);
});

let replica:MongoMemoryReplSet;
const ownerToken='LOCAL-ONLY-OWNER-SESSION-'+crypto.randomUUID();
const company={name:'KRISHIV AGRI GENETICS LLP',address:'G-374, IPIA ROAD No. 7, KOTA RAJASTHAN (BHARAT)',phone:'98285 16951',email:'piyush.industries.kota@gmail.com'};
const ok=(r:any)=>{assert.equal(r?.ok,true,r?.error?.message);return r.data;};
const api=(action:string,payload:Row={})=>execute(action,payload,'',ownerToken,'http://localhost:3000');
function fixture():Tables{return Object.fromEntries(TABLES.map(t=>[t,t==='Settings'?[{id:'workspace',season:'RABI',fy:'2026-27',inventoryEnabled:true,billingDueHours:24,company}]:t==='Users'?[{id:'owner',name:'Local QA Owner',email:company.email,role:'admin',active:true}]:[]]));}
async function seed(){const {db}=await mongo();for(const name of [...TABLES,'Metadata','RateLimits','Secrets'])await db.collection(name).deleteMany({});for(const [name,rows]of Object.entries(fixture()))if(rows.length)await db.collection(name).insertMany(rows);await db.collection('Sessions').insertOne({id:hash(ownerToken),userId:'owner',expiresAt:new Date(Date.now()+3600000).toISOString()});}
before(async()=>{process.env.AUTH_SECRET='local-test-secret-'.repeat(4);process.env.APP_URL='http://localhost:3000';replica=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});process.env.MONGODB_URI=replica.getUri();process.env.MONGODB_DB='krishiv_isolated_tests';const {db}=await mongo();await ensureIndexes(db);}, {timeout:180000});
beforeEach(seed);
after(async()=>{await closeMongo();if(replica)await replica.stop();});
async function preparation(l:Row,operation:string,values:Row={}){return ok(await api('updateLotPreparation',{id:l.id,version:l.version,requestId:crypto.randomUUID(),operation,confirmCounts:true,...values}));}
async function pack(l:Row,quantity=Number(l.expectedTags)){
  l=await preparation(l,'printing',{printedBags:l.expectedTags,printedLabels:l.expectedTags});
  l=await preparation(l,'start');return preparation(l,'packed',{packedBags:quantity});
}
async function lot(tags=100){let l=ok(await api('saveLot',{lotNo:'QA-LOT',commodity:'Wheat RAJ-4037',seedClass:'Certified',bagWeightKg:40,expectedTags:tags}));assert.equal(ok(await api('snapshot')).availableLots.length,0);l=await pack(l,tags);return ok(await api('receiveLotTags',{id:l.id,tagsReceived:tags,receiptDate:'2026-11-27',receiptReference:'QA received',confirmComplete:true}));}
async function draft(l:Row,bags=20){return ok(await api('saveDraft',{id:crypto.randomUUID(),date:'2026-11-27',consignee:{name:'LOCAL TEST CUSTOMER',address:'Local test address'},shipping:{name:'Local receiver',address:'Local address',location:'Kota'},transport:{name:'QA transport',vehicle:'QA-ONLY',driverMobile:'9000000000'},weighbridge:{kantaName:'QA Kanta',slipNumber:'QA slip'},items:[{lotId:l.id,lot:l.lotNo,commodity:l.commodity,seedClass:l.seedClass,bagWeightKg:l.bagWeightKg,bags,actualKg:'',rate:''}]}));}
async function issue(l:Row,bags=20){const d=await draft(l,bags);return ok(await api('issue',{id:d.id,version:d.version}));}

async function planned(tags=100){return ok(await api('saveLot',{lotNo:'QA-LOT',commodity:'Wheat RAJ-4037',seedClass:'Certified',bagWeightKg:40,expectedTags:tags}));}
const prepPayload=(l:Row,operation:string,values:Row={})=>({id:l.id,version:l.version,operation,requestId:crypto.randomUUID(),confirmCounts:true,...values});

test('labels and bags have separate audited printing actions, including zero-output job starts',async()=>{
  let l=await planned();
  l=await preparation(l,'labels',{printedLabels:0});
  assert.ok(l.preparation.labelPrintingStartedAt);assert.equal(l.preparation.printedBags,0);assert.equal(l.preparation.printedLabels,0);
  const edited=await api('saveLot',{...l,lotNo:'CHANGED-AFTER-PRINT-START'});
  assert.equal(edited?.error.code,'PREPARATION_LOCKED');
  l=await preparation(l,'labels',{printedLabels:100});
  assert.equal(l.preparation.printedLabels,100);assert.equal(l.preparation.printedBags,0);
  l=await preparation(l,'bags',{printedBags:100});
  assert.ok(l.preparation.bagPrintingStartedAt);assert.equal(l.preparation.printedLabels,100);
  const decreased=await api('updateLotPreparation',prepPayload(l,'labels',{printedLabels:99}));assert.equal(decreased?.ok,false);
  l=await preparation(l,'start');l=await preparation(l,'packed',{packedBags:40});
  assert.equal(l.preparation.packedBags,40);assert.equal(l.tagsReceived,0);assert.equal(l.remainingBags,0);
});

test('dashboard progress counts recorded output globally, excludes unknown opening stock and reverses cancelled dispatch',async()=>{
  let l=await planned();l=await pack(l,60);
  l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:100,receiptDate:'2026-11-27',receiptReference:'QA full receipt',confirmComplete:true}));
  const {db}=await mongo();
  await db.collection('Lots').insertOne({...l,id:'old-unrecorded',lotNo:'OLD-UNKNOWN',expectedTags:50,tagsReceived:0,preparation:undefined});
  const issued=await issue(l,20),progress=ok(await api('snapshot')).lotProgress;
  assert.equal(progress.targetBags,150);assert.equal(progress.printedLabels,100);assert.equal(progress.printedBags,100);assert.equal(progress.packedBags,60);
  assert.equal(progress.tagsReceived,100);assert.equal(progress.dispatchedBags,20);assert.equal(progress.readyBags,40);assert.equal(progress.openingRequired,1);assert.equal(progress.recordedLots,1);
  const filtered=ok(await api('lotModule',{query:'NO-MATCH'}));assert.equal(filtered.rows.length,0);assert.deepEqual(filtered.summary.progress,progress);
  ok(await api('cancel',{id:issued.id,reason:'Local return check'}));
  const after=ok(await api('snapshot')).lotProgress;assert.equal(after.dispatchedBags,0);assert.equal(after.readyBags,60);assert.equal(after.printedLabels,100);assert.equal(after.packedBags,60);
});

test('tag receipt alone does not unlock a lot that has not been packed',async()=>{
  let l=await planned();assert.equal(l.preparation.printedBags,0);assert.equal(l.preparation.printedLabels,0);assert.equal(l.preparation.targetBags,100);
  l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:100,receiptDate:'2026-11-27',receiptReference:'Local receipt',confirmComplete:true}));
  assert.equal(l.remainingBags,0);assert.equal(l.status,'AWAITING_PACKING');
  assert.equal(ok(await api('snapshot')).availableLots.length,0);
  const d=await draft(l,1);assert.equal((await api('issue',{id:d.id,version:d.version}))?.error.code,'INSUFFICIENT_PACKED_STOCK');
  assert.equal(ok(await api('snapshot')).nextNumber,'RABI/2026-27/0001');
});

test('packed not dispatched is a per-lot balance, including held and untagged stock, not a subtraction of global totals',async()=>{
  const l=await lot(),issued=await issue(l,20),{db}=await mongo();
  await db.collection('Lots').updateOne({id:l.id},{$set:{active:false}});
  await db.collection('Lots').insertOne({...l,id:'no-tags-packed',lotNo:'UNTAGGED',tagsReceived:0,preparation:{...l.preparation,packedBags:60}});
  const original=await db.collection('Challans').findOne({id:issued.id});
  await db.collection('Challans').insertOne({...original,_id:undefined,id:'historic-unmapped',number:'RABI/2026-27/0999',items:[{...original!.items[0],lotId:'historic',lot:'HISTORY',bags:7}],totalBags:7,totalKg:280,totalQtl:2.8});
  const p=ok(await api('snapshot')).lotProgress;
  assert.equal(p.packedUndispatchedBags,140);assert.equal(p.readyBags,0);assert.notEqual(p.packedBags-p.dispatchedBags,p.packedUndispatchedBags);
  const r=ok(await api('warehouseReport',{report:'packed-stock'}));assert.equal(r.detailCount,2);assert.equal(r.summary['Packed not dispatched'],140);
  ok(await api('cancel',{id:issued.id,reason:'Local stock return'}));
  assert.equal(ok(await api('snapshot')).lotProgress.packedUndispatchedBags,160);
});

test('report actions are read-only and operational staff cannot access billing reports',async()=>{
  const l=await lot();await issue(l,10);const {db}=await mongo(),beforeRevision=(await db.collection('Metadata').findOne({id:'business-write'}))!.revision,beforeAudit=await db.collection('Audit').countDocuments();
  assert.equal(ok(await api('reportCatalog')).reports.length,30);
  assert.equal(ok(await api('warehouseReport',{report:'dispatch-register'})).detailCount,1);
  assert.equal((await db.collection('Metadata').findOne({id:'business-write'}))!.revision,beforeRevision);assert.equal(await db.collection('Audit').countDocuments(),beforeAudit);
  const session='LOCAL-REPORT-DISPATCHER';await db.collection('Users').insertOne({id:'report-dispatcher',name:'Dispatch',role:'dispatcher',active:true});await db.collection('Sessions').insertOne({id:hash(session),userId:'report-dispatcher',expiresAt:new Date(Date.now()+3600000).toISOString()});
  assert.equal((await execute('warehouseReport',{report:'invoice-register'},session))?.error.code,'FORBIDDEN');
  assert.equal((await execute('warehouseReport',{report:'packed-stock'},session))?.ok,true);
});

test('whole-lot printing is required for packing; packing can finish before tags arrive',async()=>{
  let l=await planned();l=await preparation(l,'printing',{printedBags:100,printedLabels:99});
  assert.equal((await api('updateLotPreparation',prepPayload(l,'start')))?.error.code,'PRINTING_PENDING');
  l=await preparation(l,'printing',{printedBags:100,printedLabels:100});
  assert.equal((await api('updateLotPreparation',prepPayload(l,'packed',{packedBags:40})))?.error.code,'PACKING_NOT_STARTED');
  l=await preparation(l,'start');l=await preparation(l,'packed',{packedBags:40});
  assert.equal(l.tagsReceived,0);assert.equal(ok(await api('snapshot')).availableLots.length,0);
  l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:100,receiptDate:'2026-11-27',receiptReference:'Local receipt',confirmComplete:true}));
  assert.equal(ok(await api('snapshot')).availableLots[0].remainingBags,40);
  await issue(l,40);let balance=ok(await api('lotModule')).rows[0];assert.equal(balance.status,'AWAITING_PACKING');assert.equal(balance.tagRemainingBags,60);
  balance=await preparation(balance,'packed',{packedBags:100});assert.equal(balance.remainingBags,60);
});

test('competing challans cannot consume the same packed bags even when more tags are available',async()=>{
  let l=await planned();l=await pack(l,40);l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:100,receiptDate:'2026-11-27',receiptReference:'Local receipt',confirmComplete:true}));
  const a=await draft(l,30),b=await draft(l,30);
  const results=await Promise.all([api('issue',{id:a.id,version:a.version}),api('issue',{id:b.id,version:b.version})]);
  assert.equal(results.filter(r=>r?.ok).length,1);assert.equal(results.find(r=>!r?.ok)?.error.code,'INSUFFICIENT_PACKED_STOCK');
  assert.equal(ok(await api('snapshot')).availableLots[0].remainingBags,10);
});

test('existing lots require explicit physical opening counts and never infer packed stock from tags',async()=>{
  let l=await planned();const {db}=await mongo();await db.collection('Lots').updateOne({id:l.id},{$unset:{preparation:''}});
  l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:100,receiptDate:'2026-11-27',receiptReference:'Legacy local receipt',confirmComplete:true}));
  assert.equal(ok(await api('snapshot')).availableLots.length,0);assert.equal(ok(await api('lotModule')).rows[0].preparationNeedsOpening,true);
  assert.equal((await api('updateLotPreparation',prepPayload(l,'opening',{printedBags:100,printedLabels:'',packedBags:20})))?.error.code,'VALIDATION');
  assert.equal((await api('updateLotPreparation',prepPayload(l,'opening',{printedBags:100,printedLabels:100,packedBags:20,confirmCounts:false})))?.error.code,'VALIDATION');
  l=await preparation(l,'opening',{printedBags:100,printedLabels:100,packedBags:20});
  assert.equal(l.remainingBags,20);assert.equal(l.preparationNeedsOpening,false);
  assert.equal((await api('updateLotPreparation',prepPayload(l,'opening',{printedBags:100,printedLabels:100,packedBags:100})))?.error.code,'CONFLICT');
});

test('opening and corrections retain historical dispatch quantities as a minimum',async()=>{
  let l=await lot();await issue(l,20);const {db}=await mongo();await db.collection('Lots').updateOne({id:l.id},{$unset:{preparation:''}});
  l=ok(await api('lotModule')).rows[0];
  assert.equal((await api('updateLotPreparation',prepPayload(l,'opening',{printedBags:100,printedLabels:100,packedBags:19})))?.error.code,'CONFLICT');
  l=await preparation(l,'opening',{printedBags:100,printedLabels:100,packedBags:30});assert.equal(l.remainingBags,10);
  assert.equal((await api('updateLotPreparation',prepPayload(l,'correct',{targetBags:100,printedBags:100,printedLabels:100,packedBags:19,reason:'Local review'})))?.error.code,'CONFLICT');
});

test('preparation retries are idempotent, payload changes conflict, and stale forms cannot overwrite updates',async()=>{
  const l=await planned(),payload=prepPayload(l,'printing',{printedBags:100,printedLabels:100});
  const first=ok(await api('updateLotPreparation',payload)),{db}=await mongo(),countBefore=await db.collection('Audit').countDocuments({});
  const retry=ok(await api('updateLotPreparation',payload));assert.equal(retry.version,first.version);assert.equal(await db.collection('Audit').countDocuments({}),countBefore);
  assert.equal((await api('updateLotPreparation',{...payload,printedLabels:99}))?.error.code,'CONFLICT');
  assert.equal((await api('updateLotPreparation',prepPayload(l,'start')))?.error.code,'STALE');
  const updates=await Promise.all([api('updateLotPreparation',prepPayload(first,'printing',{printedBags:110,printedLabels:100})),api('updateLotPreparation',prepPayload(first,'printing',{printedBags:120,printedLabels:100}))]);
  assert.equal(updates.filter(r=>r?.ok).length,1);assert.equal(updates.find(r=>!r?.ok)?.error.code,'STALE');
});

test('printed lot identity is locked and re-uploading its plan retains preparation progress',async()=>{
  let l=await planned();l=await preparation(l,'printing',{printedBags:30,printedLabels:40});
  const row={lotNo:l.lotNo,commodity:l.commodity,seedClass:l.seedClass,bagWeightKg:40,expectedTags:100};
  assert.equal((await api('saveLot',{...row,id:l.id,version:l.version,bagWeightKg:20}))?.error.code,'PREPARATION_LOCKED');
  assert.equal(ok(await api('previewLotImport',{rows:[{...row,expectedTags:101}],expectedOnly:true})).summary.errors,1);
  assert.equal((await api('commitLotImport',{requestId:'local-changed-plan',rows:[{...row,expectedTags:101}],expectedOnly:true}))?.error.code,'PREPARATION_LOCKED');
  ok(await api('commitLotImport',{requestId:'local-same-plan',rows:[row],expectedOnly:true}));
  ok(await api('commitLotImport',{requestId:'local-same-plan',rows:[row],expectedOnly:true}));
  const current=ok(await api('lotModule')).rows[0];assert.deepEqual(current.preparation,l.preparation);assert.equal(current.tagsReceived,0);
});

test('supervisors can record preparation; only admin can reduce or correct quantities',async()=>{
  const l=await planned(),staff=ok(await api('createUser',{name:'Local supervisor',role:'supervisor'})),login=ok(await execute('login',{code:staff.accessCode}));
  const updated=ok(await execute('updateLotPreparation',prepPayload(l,'printing',{printedBags:100,printedLabels:100}),login.token));
  assert.equal((await execute('updateLotPreparation',prepPayload(updated,'correct',{targetBags:100,printedBags:90,printedLabels:90,packedBags:0,reason:'Local correction'}),login.token))?.error.code,'FORBIDDEN');
  assert.equal((await api('updateLotPreparation',prepPayload(updated,'printing',{printedBags:99,printedLabels:100})))?.error.code,'VALIDATION');
  const dispatcher=ok(await api('createUser',{name:'Local dispatcher',role:'dispatcher'})),dispatchLogin=ok(await execute('login',{code:dispatcher.accessCode}));
  assert.equal((await execute('updateLotPreparation',prepPayload(updated,'start'),dispatchLogin.token))?.error.code,'FORBIDDEN');
});

test('cancellation restores dispatch stock without adding printed materials or packed quantities',async()=>{
  const l=await lot(),issued=await issue(l,20),before=ok(await api('lotModule')).rows[0].preparation;
  ok(await api('cancel',{id:issued.id,reason:'Local cancellation'}));ok(await api('cancel',{id:issued.id,reason:'Local retry'}));
  const after=ok(await api('lotModule')).rows[0];assert.deepEqual(after.preparation,before);assert.equal(after.remainingBags,100);assert.equal(after.packedRemainingBags,100);assert.equal(after.tagRemainingBags,100);
});

test('holds and quantity validation cannot be bypassed through preparation actions',async()=>{
  let l=await planned();
  for(const invalid of [-1,1.5,'',10000001])assert.equal((await api('updateLotPreparation',prepPayload(l,'printing',{printedBags:invalid,printedLabels:100})))?.error.code,'VALIDATION');
  l=await preparation(l,'printing',{printedBags:100,printedLabels:100});
  ok(await api('setLotActive',{id:l.id,active:false,reason:'Local hold'}));l=ok(await api('lotModule')).rows[0];
  assert.equal((await api('updateLotPreparation',prepPayload(l,'start')))?.error.code,'LOT_UNAVAILABLE');
  ok(await api('setLotActive',{id:l.id,active:true,reason:'Local release'}));l=ok(await api('lotModule')).rows[0];l=await preparation(l,'start');
  assert.equal((await api('updateLotPreparation',prepPayload(l,'packed',{packedBags:101})))?.error.code,'VALIDATION');
});

test('concurrent dispatches cannot exceed received tags and failed issue consumes no serial',async()=>{
  const l=await lot(),a=await draft(l,60),b=await draft(l,60);
  const results=await Promise.all([api('issue',{id:a.id,version:a.version}),api('issue',{id:b.id,version:b.version})]);
  assert.equal(results.filter(r=>r?.ok).length,1);assert.equal(results.find(r=>!r?.ok)?.error.code,'INSUFFICIENT_TAGS');
  const snap=ok(await api('snapshot'));assert.equal(snap.nextNumber,'RABI/2026-27/0002');assert.equal(snap.availableLots[0].remainingBags,40);
  const {db}=await mongo();assert.equal(await db.collection('SerialReservations').countDocuments({}),1);
});
test('simultaneous retry of the same draft allocates exactly one serial',async()=>{
  const l=await lot(),d=await draft(l,10);
  const results=await Promise.all(Array.from({length:5},()=>api('issue',{id:d.id,version:d.version})));
  assert.deepEqual(new Set(results.map(r=>ok(r).number)),new Set(['RABI/2026-27/0001']));
  assert.equal(ok(await api('snapshot')).availableLots[0].remainingBags,90);
});
test('exhausted lots disappear; cancellation restores bags once and does not reuse numbers',async()=>{
  const l=await lot(10),r=await issue(l,10);assert.equal(ok(await api('snapshot')).availableLots.length,0);
  await api('cancel',{id:r.id,reason:'QA cancellation'});await api('cancel',{id:r.id,reason:'QA retry'});
  const snap=ok(await api('snapshot'));assert.equal(snap.availableLots[0].remainingBags,10);assert.equal(snap.nextNumber,'RABI/2026-27/0002');
});
test('draft version conflict and returning seasons preserve shared counters',async()=>{
  const l=await lot(),d=await draft(l);const {db}=await mongo();await db.collection('Challans').updateOne({id:d.id},{$inc:{version:1}});
  assert.equal((await api('issue',{id:d.id,version:d.version}))?.error.code,'STALE');
  assert.equal((await issue(l)).number,'RABI/2026-27/0001');await api('activateSeries',{season:'KHARIF',fy:'2026-27'});assert.equal((await issue(l)).number,'KHARIF/2026-27/0001');await api('activateSeries',{season:'RABI',fy:'2026-27'});assert.equal(ok(await api('snapshot')).nextNumber,'RABI/2026-27/0002');
});
test('staff codes remain usable and disabled staff lose existing sessions',async()=>{
  const staff=ok(await api('createUser',{name:'QA dispatcher',role:'dispatcher'}));const login=ok(await execute('login',{code:staff.accessCode}));
  assert.equal(ok(await execute('snapshot',{},login.token)).user.role,'dispatcher');
  assert.equal((await execute('activateSeries',{season:'ZAID',fy:'2026-27'},login.token))?.error.code,'FORBIDDEN');
  await api('disableUser',{id:staff.user.id});assert.equal((await execute('snapshot',{},login.token))?.error.code,'UNAUTHENTICATED');
});
test('sign-out revokes both staff and owner sessions when both are present',async()=>{
  const staff=ok(await api('createUser',{name:'QA accountant',role:'accountant'}));const login=ok(await execute('login',{code:staff.accessCode}));
  ok(await execute('logout',{},login.token,ownerToken));
  assert.equal((await execute('snapshot',{},login.token))?.error.code,'UNAUTHENTICATED');
  assert.equal((await execute('snapshot',{},'',ownerToken))?.error.code,'UNAUTHENTICATED');
});
test('migrated Apps Script padded Base64 staff hashes still authenticate without changing the hash',async()=>{
  const code='QA-LEGACY-CODE-'+crypto.randomUUID(),padded=hash(code)+'=',{db}=await mongo();
  await db.collection('Users').insertOne({id:'legacy-user',name:'Legacy QA staff',role:'dispatcher',active:true,codeHash:padded});
  const login=ok(await execute('login',{code}));assert.equal(ok(await execute('snapshot',{},login.token)).user.id,'legacy-user');
  assert.equal((await db.collection('Users').findOne({id:'legacy-user'}))?.codeHash,padded);
});
test('pending invoice export combines inclusive dates and series ranges and excludes entered invoices',async()=>{
  const l=await lot(),one=await issue(l),two=await issue(l);await api('markInvoice',{id:one.id,invoiceNumber:'QA-INV',invoiceDate:'2026-11-27'});
  const report=ok(await api('pendingInvoiceReport',{dateFrom:'2026-11-27',dateTo:'2026-11-27',season:'RABI',fy:'2026-27',serialFrom:'0001',serialTo:'0002'}));
  assert.equal(report.summary.challans,1);assert.equal(report.rows[0].number,two.number);assert.equal(report.exceptionCount,1);assert.equal(report.sheets[0].rows[1][9],20);
});
test('expected lot upload never receives tags and repeat upload preserves receipt and stock',async()=>{
  const rows=[{lotNo:'QA-LOT',commodity:'Wheat RAJ-4037',seedClass:'Certified',bagWeightKg:40,expectedTags:100}];
  ok(await api('commitLotImport',{requestId:'qa-import',rows,expectedOnly:true}));assert.equal(ok(await api('snapshot')).availableLots.length,0);
  let l=ok(await api('lotModule')).rows[0];l=await pack(l,90);l=ok(await api('receiveLotTags',{id:l.id,tagsReceived:90,receiptDate:'2026-11-27',receiptReference:'QA received',confirmComplete:true,confirmDifference:true}));await issue(l,20);
  ok(await api('commitLotImport',{requestId:'qa-import-2',rows,expectedOnly:true}));assert.equal(ok(await api('snapshot')).availableLots[0].remainingBags,70);
});
test('daily email claims once across concurrent executions and counts actual issue day',async()=>{
  const l=await lot(),r=await issue(l);const {db}=await mongo();await db.collection('Challans').updateOne({id:r.id},{$set:{date:'2026-11-01',issuedAt:'2026-11-27T10:00:00Z'}});
  process.env.DAILY_EMAIL_ENABLED='true';const sent:Row[]=[];const send=async(m:Row)=>{sent.push(m);return 'qa-message';};
  await Promise.all(Array.from({length:3},()=>dailyReport(new Date('2026-11-28T02:30:00Z'),send)));
  assert.equal(sent.length,1);assert.match(sent[0].body,/20 bags/);assert.match(sent[0].subject,/2026-11-27/);assert.equal((await db.collection('ReportRuns').findOne({id:'DAILY/2026-11-27'}))?.status,'SENT');
});
test('empty days send no mail; uncertain delivery is never automatically sent again',async()=>{
  process.env.DAILY_EMAIL_ENABLED='true';let count=0;const send=async()=>{count++;throw new Error('QA timeout after attempted delivery');};
  assert.equal((await dailyReport(new Date('2026-11-28T02:30:00Z'),send))?.status,'SKIPPED_NO_ACTIVITY');assert.equal(count,0);
  const {db}=await mongo();await db.collection('ReportRuns').deleteMany({});const l=await lot(),r=await issue(l);await db.collection('Challans').updateOne({id:r.id},{$set:{issuedAt:'2026-11-27T10:00:00Z'}});
  assert.equal((await dailyReport(new Date('2026-11-28T02:30:00Z'),send))?.status,'UNCERTAIN');await dailyReport(new Date('2026-11-28T02:35:00Z'),send);assert.equal(count,1);
});
test('migration rejects regressed counters and preserves staff hashes without carrying active sessions',async()=>{
  const l=await lot();await issue(l);const {db}=await mongo();const tables:Tables={};for(const t of TABLES)tables[t]=await db.collection(t).find({},{projection:{_id:0}}).toArray();
  const prepared=prepareMigration({tables});assert.equal(prepared.tables.Sessions.length,0);assert.equal(prepared.maxSerials['RABI/2026-27'],1);
  tables.Counters[0].lastSerial=0;assert.throws(()=>prepareMigration({tables}),/Counter behind/);
});
test('OAuth state and stored email tokens reject tampering',()=>{
  const state=signed({expires:Date.now()+100000,state:'qa'});assert.equal(verified(state).state,'qa');assert.throws(()=>verified(state+'x'));
  const value=encrypt('qa-refresh-token');assert.equal(decrypt(value),'qa-refresh-token');assert.throws(()=>decrypt(value.slice(0,-2)+'aa'));
});
test('on-demand PDF generation makes no database or PDF storage changes',async()=>{
  const l=await lot(),r=await issue(l),{db}=await mongo();const before=await db.collection('Challans').findOne({id:r.id});
  const pdf=await makePdf(r);assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length>10000);
  const after=await db.collection('Challans').findOne({id:r.id});assert.deepEqual(before,after);
  await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/challan-one-page.pdf',pdf);
  const multi={...r,items:Array.from({length:40},(_,i)=>({...r.items[0],lot:'QA-LOT-'+String(i+1).padStart(2,'0')})),totalBags:800,totalKg:32000,totalQtl:320};
  await fs.writeFile('test-results/challan-multi-page.pdf',await makePdf(multi));
});
