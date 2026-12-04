import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {BSON} from 'mongodb';
import {mongo,closeMongo} from '../src/server/mongo';
import {integrationConfig} from '../src/integration/identity';
import {seedPolicy} from '../src/integration/policy';
import {seedRequest} from '../src/integration/seed-gateway';
import {closeSeedConnections} from '../src/integration/seed-context';
const digest=(value:unknown)=>crypto.createHash('sha256').update(BSON.EJSON.stringify(value,{relaxed:false})).digest('hex');
try{
  const {client,db}=await mongo(),config=await integrationConfig();
  const actor=await db.collection('Users').findOne({id:'owner',active:true},{projection:{_id:0}});if(!actor)throw new Error('Active owner missing.');
  const seasons=[];
  for(const season of config.seasons){
    const policy=seedPolicy(config,actor.role,season.id),migration=await db.collection('SeedMigrations').findOne({id:season.id,state:'READY'});if(!migration)throw new Error('Migration incomplete.');
    const target=client.db(season.database),before:Record<string,unknown[]>={};
    for(const name of Object.keys(migration.counts))before[name]=await target.collection(name).find({}).sort({_id:1}).toArray();
    if(digest(before)!==migration.targetChecksum)throw new Error('Cloud seed records changed after import. Review before attributing changes to this release.');
    for(const path of ['/api/seed/bootstrap/core','/api/seed/bootstrap/operations','/api/seed/processing/master-lots']){
      const result=await seedRequest(policy,actor,'GET',path);if(result.status!==200)throw new Error('Cloud seed read failed.');
    }
    const after:Record<string,unknown[]>={};for(const name of Object.keys(migration.counts))after[name]=await target.collection(name).find({}).sort({_id:1}).toArray();
    if(digest(after)!==migration.targetChecksum)throw new Error('A cloud seed read modified migrated data.');
    seasons.push({id:season.id,current:!policy.historical,readOnly:policy.readOnly,registrations:before.registrations.length,receipts:before.receipts.length,lots:before.lots.length,targetChecksum:migration.targetChecksum,sourceChecksum:migration.sourceChecksum,serviceReadsPassed:true,recordsUnchangedAfterReads:true});
  }
  const rows={Lots:await db.collection('Lots').find({},{projection:{_id:0,identityKey:0}}).sort({id:1}).toArray(),Challans:await db.collection('Challans').find({},{projection:{_id:0,identityKey:0}}).sort({id:1}).toArray()};
  const sha256=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex'),baseline=JSON.parse(await fs.readFile('private/combined-dispatch-baseline.json','utf8'));
  if(sha256!==baseline.sha256)throw new Error('Dispatch changed since baseline. Review legitimate entries before attributing changes to this release.');
  const output={verifiedAt:new Date().toISOString(),currentSeasonId:config.currentSeasonId,handoffMode:config.handoffMode,seasons,dispatch:{lots:rows.Lots.length,challans:rows.Challans.length,sha256,recordsUnchanged:true},productionTestRecordsCreated:false};
  await fs.writeFile('private/combined-cloud-verification.json',JSON.stringify(output,null,2));console.log(JSON.stringify(output,null,2));
}catch(error){await fs.writeFile('private/combined-verification-error.txt',String((error as Error).stack||error));console.error('Combined cloud verification stopped. Details saved privately.');process.exitCode=1;}
finally{await closeSeedConnections();await closeMongo();}
