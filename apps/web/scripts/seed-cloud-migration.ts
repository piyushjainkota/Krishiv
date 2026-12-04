import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {MongoClient,BSON,type Document} from 'mongodb';
import {mongo,closeMongo} from '../src/server/mongo';
import {DEFAULT_CONFIG} from '../src/integration/policy';
const snapshotPath=path.resolve('private/seed-source-snapshot.ejson.json');
const sources=[{id:'khareef-2026',database:'krishiv_seed_khareef_2026'},{id:'rabi-2025-26',database:'krishiv_seed'}];
const encode=(value:unknown)=>BSON.EJSON.stringify(value,{relaxed:false});
const checksum=(value:unknown)=>crypto.createHash('sha256').update(encode(value)).digest('hex');
export async function captureSources(){
  const source=new MongoClient(process.env.SEED_SOURCE_URI||'mongodb://127.0.0.1:27017',{serverSelectionTimeoutMS:5000,maxPoolSize:2});
  try{
    await source.connect();const snapshots=[];
    for(const spec of sources){
      const db=source.db(spec.database),tables:Record<string,Document[]>={},indexes:Record<string,Document[]>={};
      for(const item of (await db.listCollections({},{nameOnly:true}).toArray()).sort((a,b)=>a.name.localeCompare(b.name))){
        if(item.name.startsWith('system.'))continue;
        tables[item.name]=await db.collection(item.name).find({}).sort({_id:1}).toArray();
        indexes[item.name]=await db.collection(item.name).listIndexes().toArray();
      }
      snapshots.push({...spec,tables,indexes,sha256:checksum(tables)});
    }
    return {format:'krishiv-seed-migration-v1',capturedAt:new Date().toISOString(),snapshots};
  }finally{await source.close();}
}
function targetTables(tables:Record<string,Document[]>){
  const copy=BSON.EJSON.parse(encode(tables)) as Record<string,Document[]>;delete copy.users;
  copy.legacyseedusers=(tables.users||[]).map(u=>({_id:u._id,name:u.name,email:u.email,role:u.role,isActive:false,originalActive:u.isActive}));
  // Compatibility fields are explicit migration output, never changed by viewing a season.
  const registrations=new Map((copy.registrations||[]).map(r=>[r.id,r]));
  for(const r of copy.registrations||[])r.seasonKey=`${r.season}::${r.year}`;
  for(const r of copy.receipts||[]){const reg=registrations.get(r.cropRegistrationId);if(reg){r.season??=reg.season;r.year??=reg.year;r.seasonKey??=`${reg.season}::${reg.year}`;r.receiptSequenceNo??=Number(r.receiptNo)||0;}}
  return copy;
}
export async function applySnapshot(snapshot:any){
  if(snapshot.format!=='krishiv-seed-migration-v1')throw new Error('Invalid seed snapshot.');
  const {client,db}=await mongo();
  for(const table of ['IntegrationSettings','SeedMigrations','SeedReleases','SeedLotLinks'])await db.collection(table).createIndex({id:1},{unique:true});
  await db.collection('SeedLotLinks').createIndex({dispatchLotId:1},{unique:true});
  for(const spec of snapshot.snapshots){
    const season=DEFAULT_CONFIG.seasons.find(x=>x.id===spec.id);if(!season||checksum(spec.tables)!==spec.sha256)throw new Error('Seed source validation failed.');
    const target=client.db(season.database),data=targetTables(BSON.EJSON.parse(encode(spec.tables)));
    const prior=await db.collection('SeedMigrations').findOne({id:season.id});
    if(prior){if(prior.sourceChecksum!==spec.sha256||prior.state!=='READY')throw new Error('A different seed migration is already recorded. Review before continuing.');continue;}
    for(const col of await target.listCollections({},{nameOnly:true}).toArray())if(await target.collection(col.name).countDocuments())throw new Error('Seed target is not empty. Existing cloud records were preserved.');
    for(const [name,rows]of Object.entries(data)){
      await target.createCollection(name).catch((e:any)=>{if(e.codeName!=='NamespaceExists')throw e;});
      for(const index of spec.indexes[name]||[]){if(index.name==='_id_')continue;const {key,name:indexName,unique,sparse,partialFilterExpression,expireAfterSeconds}=index;await target.collection(name).createIndex(key,{name:indexName,...(unique?{unique:true}:{}),...(sparse?{sparse:true}:{}),...(partialFilterExpression?{partialFilterExpression}:{}),...(expireAfterSeconds!==undefined?{expireAfterSeconds}:{})});}
    }
    const session=client.startSession();
    try{await session.withTransaction(async()=>{
      if(await db.collection('SeedMigrations').findOne({id:season.id},{session}))throw new Error('Migration was started concurrently. Reload its status.');
      for(const [name,rows]of Object.entries(data)){if(await target.collection(name).countDocuments({},{session}))throw new Error('Cloud seed records changed. Migration stopped.');if(rows.length)await target.collection(name).insertMany(rows,{session});}
      await db.collection('SeedMigrations').insertOne({id:season.id,state:'READY',at:new Date().toISOString(),sourceChecksum:spec.sha256,targetChecksum:checksum(data),counts:Object.fromEntries(Object.entries(data).map(([name,rows])=>[name,rows.length]))},{session});
      await db.collection('IntegrationSettings').updateOne({id:'workspace'},{$setOnInsert:DEFAULT_CONFIG},{upsert:true,session});
    });}finally{await session.endSession();}
    const actual:Record<string,Document[]>={};for(const name of Object.keys(data))actual[name]=await target.collection(name).find({}).sort({_id:1}).toArray();
    // Newly created legacy-user rows preserve their original ObjectIds for stable ordering.
    if(checksum(actual)!==checksum(data))throw new Error('The cloud seed checksum differs from the prepared migration.');
  }
}
async function main(){
  if(process.argv.includes('--capture')){
    const snapshot=await captureSources();await fs.writeFile(snapshotPath,encode(snapshot),{flag:'wx'});
    console.log(JSON.stringify({captured:true,seasons:snapshot.snapshots.map(s=>({id:s.id,sha256:s.sha256,counts:Object.fromEntries(Object.entries(s.tables).map(([n,r])=>[n,r.length]))}))},null,2));return;
  }
  const snapshot=BSON.EJSON.parse(await fs.readFile(snapshotPath,'utf8'));
  if(process.argv.includes('--apply')){
    const live=await captureSources();if(live.snapshots.some((s:any)=>snapshot.snapshots.find((x:any)=>x.id===s.id)?.sha256!==s.sha256))throw new Error('The original seed records changed after capture. Capture and review a fresh snapshot.');
    await applySnapshot(snapshot);console.log('Cloud seed migration applied and reconciled.');
  }else console.log(JSON.stringify({dryRun:true,seasons:snapshot.snapshots.map((s:any)=>({id:s.id,sha256:s.sha256,collections:Object.keys(s.tables).length,documents:Object.values(s.tables).reduce((n:number,r:any)=>n+r.length,0)}))},null,2));
}
if(process.argv[1]?.endsWith('seed-cloud-migration.ts'))main().catch(async error=>{await fs.writeFile('private/seed-migration-error.txt',String(error?.stack||error));console.error('Seed migration stopped. No existing business records were replaced. Details are saved in the private reconciliation log.');process.exitCode=1;}).finally(closeMongo);
