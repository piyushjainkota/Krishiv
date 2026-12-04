import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {BSON,ObjectId} from 'mongodb';
import {applySnapshot} from '../scripts/seed-cloud-migration';
import {mongo,closeMongo} from '../src/server/mongo';
import {DEFAULT_CONFIG} from '../src/integration/policy';
let replica:MongoMemoryReplSet;
const id=new ObjectId(),date=new Date('2026-11-01T01:23:45Z');
const encode=(value:unknown)=>BSON.EJSON.stringify(value,{relaxed:false});
const tables={registrations:[{_id:id,id:'seed-reg',season:'KHARIF',year:'2026',cropRegistrationCode:'QA-1',createdAt:date}],users:[{_id:new ObjectId(),name:'Old seed user',email:'admin',role:'ADMIN',passwordHash:'LOCAL-TEST-ONLY',isActive:true}]};
const snapshot={format:'krishiv-seed-migration-v1',snapshots:[{id:'khareef-2026',tables,indexes:{},sha256:crypto.createHash('sha256').update(encode(tables)).digest('hex')}]};
before(async()=>{replica=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});process.env.MONGODB_URI=replica.getUri();process.env.MONGODB_DB='seed_migration_local_test';},{timeout:180000});
after(async()=>{await closeMongo();await replica.stop();});
test('seed migration preserves BSON identifiers and dates, disables old identities and keeps dispatch untouched',async()=>{
  const {client,db}=await mongo();await db.collection('Challans').insertOne({id:'existing',number:'RABI/2026-27/0001',status:'ISSUED'});
  await applySnapshot(snapshot);const target=client.db(DEFAULT_CONFIG.seasons[0].database),reg=await target.collection('registrations').findOne({id:'seed-reg'});
  assert.ok(reg?._id.equals(id));assert.equal(reg?.createdAt.toISOString(),date.toISOString());assert.equal(reg?.seasonKey,'KHARIF::2026');assert.equal(await target.collection('users').countDocuments(),0);
  const legacy=await target.collection('legacyseedusers').findOne({email:'admin'});assert.equal(legacy?.isActive,false);assert.equal(legacy?.passwordHash,undefined);assert.equal(await db.collection('Challans').countDocuments(),1);
});
test('replaying a completed migration retains newer cloud entries and rejects a changed source checksum',async()=>{
  const {client}=await mongo(),target=client.db(DEFAULT_CONFIG.seasons[0].database);await target.collection('registrations').insertOne({id:'later-cloud-entry'});await applySnapshot(snapshot);assert.equal(await target.collection('registrations').countDocuments(),2);
  const changed={...snapshot,snapshots:[{...snapshot.snapshots[0],sha256:'changed'}]};await assert.rejects(applySnapshot(changed),/validation failed/);assert.equal(await target.collection('registrations').countDocuments(),2);
});
