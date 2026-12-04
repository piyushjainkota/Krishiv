import crypto from 'node:crypto';
import {mongo,loadTables,flushChanges} from '../server/mongo';
import {createDomain,type Row} from '../server/domain';
import {SeedService} from '../seed/api/modules/seed/seed.service';
import {integrationConfig,requireSeedMigration} from './identity';
import {withSeedContext} from './seed-context';
import {seedPolicy,fail} from './policy';
const norm=(v:unknown)=>String(v||'').trim().replace(/\s+/g,' ').toUpperCase();
export const sourceFingerprint=(row:Row)=>crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex');
export async function handoffCandidates(actor:Row,seasonId:string){
  const config=await integrationConfig(),policy=seedPolicy(config,actor.role,seasonId);await requireSeedMigration(seasonId);
  const {client,db}=await mongo();
  const rows=await withSeedContext(policy,actor,()=>new SeedService().listProcessingMasterLots());
  const registrations=await client.db(policy.season.database).collection('registrations').find({},{projection:{id:1,cropRegistrationCode:1,crop:1,variety:1,classStage:1}}).toArray();
  const releases=await db.collection('SeedReleases').find({seasonId},{projection:{_id:0}}).toArray();
  const linked=await db.collection('SeedLotLinks').find({seasonId},{projection:{_id:0}}).toArray();
  return rows.map((r:any)=>{
    const registration=registrations.find(x=>x.cropRegistrationCode===r.regCode);
    const source={seasonId,systemLotNo:r.systemLotNo,govtLotNo:r.govtLotNo,registrationId:registration?.id||'',regCode:r.regCode,commodity:[registration?.crop,registration?.variety].filter(Boolean).join(' '),seedClass:registration?.classStage||'',sourceNetQtl:Number(r.netWeightQtl),sourceBags:Number(r.bags),godown:r.godownName,stack:r.stackNumber};
    const key=crypto.createHash('sha256').update(seasonId+'|'+r.systemLotNo).digest('hex');
    return {...source,key,sourceHash:sourceFingerprint(source),release:releases.find(x=>x.id===key)||null,link:linked.find(x=>x.id===key)||null};
  });
}
export function validatePlan(candidate:Row,payload:Row){
  const bags=Number(payload.plannedBags),weight=Number(payload.bagWeightKg);
  if(!Number.isSafeInteger(bags)||bags<=0||bags>1_000_000)fail('VALIDATION','Enter a positive whole number of expected bags.');
  if(!Number.isFinite(weight)||weight<=0||weight>1000)fail('VALIDATION','Enter the fixed bag weight in kg.');
  if(!candidate.registrationId||!candidate.commodity||!candidate.seedClass)fail('VALIDATION','Complete the seed registration crop, variety and class before transfer.');
  if(!Number.isFinite(Number(candidate.sourceNetQtl))||Number(candidate.sourceNetQtl)<=0)fail('VALIDATION','The source lot quantity must be recorded before transfer.');
  if(bags*weight>Number(candidate.sourceNetQtl)*100+0.001)fail('VALIDATION','Planned bag weight exceeds this source lot quantity. Review the processing plan.');
  if(payload.sourceHash!==candidate.sourceHash)fail('CONFLICT','The seed lot changed. Reload and review the plan.',409);
  if(payload.confirmPlan!==true)fail('VALIDATION','Confirm the expected bags and fixed bag weight.');
  return {plannedBags:bags,bagWeightKg:weight};
}
export async function changeHandoff(actor:Row,payload:Row){
  if(!['ADMIN','SUPERVISOR'].includes(String(actor.role).toUpperCase()))fail('FORBIDDEN','A supervisor or admin must confirm lot transfers.',403);
  if(process.env.DISPATCH_WRITES_ENABLED!=='true')fail('READ_ONLY','Lot transfer changes are disabled in this preview.',409);
  const config=await integrationConfig();if(payload.seasonId!==config.currentSeasonId)fail('READ_ONLY','Historical seasons are view-only.',403);
  const candidates=await handoffCandidates(actor,payload.seasonId),candidate=candidates.find(c=>c.key===payload.key);
  if(!candidate)fail('NOT_FOUND','This mapped seed lot is no longer available. Reload the transfer list.',404);
  if(!['approve','send'].includes(payload.operation))fail('VALIDATION','Choose a valid lot transfer action.');
  const {client,db}=await mongo(),session=client.startSession();
  try{return await session.withTransaction(async()=>{
    await db.collection('Metadata').updateOne({id:'business-write'},{$inc:{revision:1}},{upsert:true,session});
    const liveConfig=await db.collection('IntegrationSettings').findOne({id:'workspace'},{session});
    if(liveConfig&&(liveConfig.version!==config.version||liveConfig.currentSeasonId!==payload.seasonId))fail('CONFLICT','Workspace settings changed. Reload before transferring.',409);
    const existing=await db.collection('SeedLotLinks').findOne({id:candidate!.key},{session});
    if(existing)return {status:'LINKED',dispatchLotId:existing.dispatchLotId,alreadyLinked:true};
    let release:Row|null=await db.collection('SeedReleases').findOne({id:candidate!.key},{session});
    if(payload.operation==='approve'){
      const plan=validatePlan(candidate!,payload);
      release={id:candidate!.key,seasonId:payload.seasonId,sourceHash:candidate!.sourceHash,source:candidate,...plan,status:'APPROVED',approvedBy:actor.id,approvedAt:new Date().toISOString()};
      delete release.source.release;delete release.source.link;
      await db.collection('SeedReleases').replaceOne({id:candidate!.key},release,{upsert:true,session});
      await db.collection('Audit').insertOne({id:crypto.randomUUID(),at:new Date().toISOString(),actor:actor.name,actorId:actor.id,action:'SEED_PLAN_APPROVED',target:candidate!.key,details:{seasonId:payload.seasonId,plannedBags:plan.plannedBags,bagWeightKg:plan.bagWeightKg}},{session});
      if(config.handoffMode==='MANUAL')return {status:'APPROVED',message:'Plan approved. Confirm transfer to create the Expected lot.'};
    }
    if(!release||release.sourceHash!==candidate!.sourceHash)fail('CONFLICT','Approve the current lot plan before transferring. The source may have changed.',409);
    const tables=await loadTables(db,session,['Settings','Users','Lots','Challans']);
    const domain=createDomain(tables),ctx=domain.ctx;
    const matches=tables.Lots.filter(r=>norm(r.lotNo)===norm(candidate!.govtLotNo)&&norm(r.commodity)===norm(candidate!.commodity));
    if(matches.length>1)fail('CONFLICT','Multiple dispatch lots match this lot. Ask the admin to reconcile them.',409);
    let dispatchLot=matches[0];
    if(dispatchLot){
      if(norm(dispatchLot.seedClass)!==norm(candidate!.seedClass)||Number(dispatchLot.bagWeightKg)!==release.bagWeightKg||Number(dispatchLot.expectedTags)!==release.plannedBags)fail('CONFLICT','An existing dispatch lot has a different class, bag weight or expected bag count. Review it before linking.',409);
      const otherLink=await db.collection('SeedLotLinks').findOne({dispatchLotId:dispatchLot.id},{session});if(otherLink)fail('CONFLICT','This dispatch lot is already linked to another seed lot.',409);
    }else{
      dispatchLot=ctx.Inventory_.save_(actor,{lotNo:candidate!.govtLotNo,commodity:candidate!.commodity,seedClass:candidate!.seedClass,bagWeightKg:release.bagWeightKg,expectedTags:release.plannedBags});
      // New hand-offs are expected plans only. No tags, printed items or packed
      // stock are inferred from raw intake or government lot-number assignment.
    }
    await flushChanges(db,session,domain.changes);
    const link={id:candidate!.key,seasonId:payload.seasonId,systemLotNo:candidate!.systemLotNo,governmentLotNo:candidate!.govtLotNo,registrationId:candidate!.registrationId,dispatchLotId:dispatchLot.id,sourceHash:candidate!.sourceHash,linkedBy:actor.id,linkedAt:new Date().toISOString()};
    await db.collection('SeedLotLinks').insertOne(link,{session});
    await db.collection('SeedReleases').updateOne({id:candidate!.key},{$set:{status:'LINKED',dispatchLotId:dispatchLot.id}},{session});
    await db.collection('Audit').insertOne({id:crypto.randomUUID(),at:new Date().toISOString(),actor:actor.name,actorId:actor.id,action:'SEED_LOT_LINKED',target:dispatchLot.id,details:link},{session});
    return {status:'LINKED',dispatchLotId:dispatchLot.id,alreadyLinked:false};
  });}finally{await session.endSession();}
}
