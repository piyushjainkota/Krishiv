// Isolated synthetic QA only. No Atlas connection, real records, Gmail or OAuth keys.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {mongo,ensureIndexes,execute,closeMongo} from '../src/server/mongo';
import {hash} from '../src/server/domain';
import {DEFAULT_CONFIG} from '../src/integration/policy';
const replica=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});
const port=process.env.KRISHIV_QA_PORT||'3003';
process.env.MONGODB_URI=replica.getUri();process.env.MONGODB_DB='krishiv_local_qa';process.env.APP_URL='http://localhost:'+port;
process.env.AUTH_SECRET=crypto.randomBytes(48).toString('hex');process.env.DISPATCH_WRITES_ENABLED='true';process.env.DAILY_EMAIL_ENABLED='false';process.env.LOCAL_QA_PREVIEW='true';
process.env.API_ROLE='local';process.env.GOOGLE_LOGIN_ENABLED='false';
delete process.env.GOOGLE_CLIENT_SECRET;delete process.env.GMAIL_REFRESH_TOKEN;delete process.env.VERCEL;
const {client,db}=await mongo();await ensureIndexes(db);
const code='LOCAL-QA-'+crypto.randomBytes(32).toString('hex'),token=crypto.randomBytes(48).toString('hex'),username='qa-owner',password='Local-QA-'+crypto.randomBytes(18).toString('hex');
await db.collection('Settings').insertOne({id:'workspace',season:'RABI',fy:'2026-27',inventoryEnabled:true,billingDueHours:24,company:{name:'KRISHIV AGRI GENETICS LLP',address:'Local QA only',phone:'9000000000',email:'piyush.industries.kota@gmail.com'}});
await db.collection('Users').insertOne({id:'owner',name:'Local QA Owner',email:'piyush.industries.kota@gmail.com',role:'admin',active:true,codeHash:hash(code),username,passwordHash:await bcrypt.hash(password,12)});
await db.collection('Sessions').insertOne({id:hash(token),userId:'owner',expiresAt:new Date(Date.now()+3600000).toISOString()});
await db.collection('IntegrationSettings').insertOne(structuredClone(DEFAULT_CONFIG));
for(const season of DEFAULT_CONFIG.seasons){
 await db.collection('SeedMigrations').insertOne({id:season.id,state:'READY'});
 await client.db(season.database).collection('registrations').insertOne({id:'reg-'+season.id,cropRegistrationCode:'LOCAL-REG-1',season:season.code,year:season.year,seasonKey:season.code+'::'+season.year,farmerName:'Local sample farmer',fatherName:'Local sample parent',village:'Sample village',district:'Kota',crop:'SOYABEAN',variety:'LOCAL',classStage:'Certified',status:'ACTIVE',certifiedAreaHa:1,expectedYieldQtl:100,allowedIntakeQtl:100,balanceQtl:100,totalReceivedQtl:0,sourceRowNumber:1});
}
const seed=client.db(DEFAULT_CONFIG.seasons[0].database);
await seed.collection('godowns').insertOne({id:'qa-godown',name:'Local sample godown'});
await seed.collection('lots').insertOne({id:'qa-source-lot',lotCode:'LOCAL-LOT-1',lotNo:1,cropRegistrationId:'reg-'+DEFAULT_CONFIG.seasons[0].id,godownId:'qa-godown',godownName:'Local sample godown',stackId:'qa-stack',stackNo:'1',currentQtyQtl:10,status:'OPEN'});
await seed.collection('receipts').insertOne({id:'qa-receipt',receiptNo:'1',receiptDate:'2026-12-04',season:DEFAULT_CONFIG.seasons[0].code,year:DEFAULT_CONFIG.seasons[0].year,seasonKey:DEFAULT_CONFIG.seasons[0].code+'::'+DEFAULT_CONFIG.seasons[0].year,cropRegistrationId:'reg-'+DEFAULT_CONFIG.seasons[0].id,lines:[{godownId:'qa-godown',stackNo:'1',noOfBags:25,netWeightQtl:10,qtyQtl:10,allocations:[{lotId:'qa-source-lot',lotCode:'LOCAL-LOT-1',qtyQtl:10}]}]});
await seed.collection('processinggovtlotmappings').insertOne({id:'qa-mapping',systemLotNo:'LOCAL-LOT-1',govtLotNo:'LOCAL-DEPT-1',regCode:'LOCAL-REG-1',netQtyQtl:10,bags:25,godownName:'Local sample godown',stackNo:'1'});
for(let i=1;i<=6;i++){
 const r=await execute('saveLot',{lotNo:'LOCAL-BOARD-'+i,commodity:'Wheat LOCAL',seedClass:'Certified',bagWeightKg:40,expectedTags:100},'',token);if(!r?.ok)throw new Error('Local fixture failed');
 let lot=r.data;
 const prep=async(operation:string,values:Record<string,unknown>={})=>{const r=await execute('updateLotPreparation',{id:lot.id,version:lot.version,requestId:crypto.randomUUID(),operation,confirmCounts:true,...values},'',token);if(!r?.ok)throw new Error(r?.error?.message);lot=r.data;};
 if(i>=2)await prep('labels',{printedLabels:i===2?30:100});
 if(i>=3)await prep('bags',{printedBags:i===3?40:100});
 if(i>=4){await prep('start');await prep('packed',{packedBags:i===4?50:100});}
 if(i>=5){const r=await execute('receiveLotTags',{id:lot.id,tagsReceived:100,receiptDate:'2026-12-04',receiptReference:'Local QA only',confirmComplete:true},'',token);if(!r?.ok)throw new Error(r?.error?.message);}
}
await fs.mkdir('private',{recursive:true});await fs.writeFile('private/local-qa-auth.json',JSON.stringify({code,token,port,username,password}));
const require=createRequire(import.meta.url);
const split=process.argv.includes('--split'),children:ReturnType<typeof spawn>[]=[];
let frontendEnv={...process.env};
if(split){
 const backendPort=String(Number(port)+1),proxySecret=crypto.randomBytes(48).toString('hex');
 children.push(spawn(process.execPath,['dist/backend.cjs'],{cwd:process.cwd(),env:{...process.env,PORT:backendPort,API_ROLE:'backend',API_PROXY_SECRET:proxySecret},stdio:'inherit',windowsHide:true}));
 frontendEnv={...process.env,API_ROLE:'gateway',RENDER_API_URL:'http://127.0.0.1:'+backendPort,API_PROXY_SECRET:proxySecret};
 for(const key of ['MONGODB_URI','MONGODB_DB','AUTH_SECRET','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GMAIL_REFRESH_TOKEN'])delete frontendEnv[key];
}
const child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),process.argv.includes('--dev')?'dev':'start','--hostname','127.0.0.1','--port',port],{cwd:process.cwd(),env:frontendEnv,stdio:'inherit',windowsHide:true});children.push(child);
console.log('Isolated original-site preview at http://localhost:'+port+'/platform. Credentials saved privately. Email disabled.');
let stopping=false;async function stop(){if(stopping)return;stopping=true;for(const child of children)child.kill();await closeMongo();await replica.stop();}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());child.on('exit',()=>void stop());
