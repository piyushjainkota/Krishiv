import {forwardToBackend} from '@/server/backend-proxy';
import {NextRequest,NextResponse} from 'next/server';
import crypto from 'node:crypto';
import {integrationActor,integrationConfig,requireSeedMigration} from '@/integration/identity';
import {seedPolicy,fail,validateSettings} from '@/integration/policy';
import {handoffCandidates,changeHandoff} from '@/integration/handoff';
import {mongo} from '@/server/mongo';
import {sameOrigin} from '@/server/auth';
import {readIntegrationJson} from '@/integration/request';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(req:NextRequest,context:{params:Promise<{action:string}>}){
  const remote=await forwardToBackend(req);if(remote)return remote;
  try{
    const actor=await integrationActor(req),config=await integrationConfig(),{action}=await context.params,{client,db}=await mongo();
    const seasonId=req.nextUrl.searchParams.get('season')||config.currentSeasonId;
    if(req.method==='GET'&&action==='identity')return NextResponse.json({user:{id:actor.id,name:actor.name,role:String(actor.role).toUpperCase()}},{headers:{'Cache-Control':'private, no-store'}});
    if(req.method==='GET'&&action==='session'){
      const policy=seedPolicy(config,actor.role,seasonId);
      const migration=await db.collection('SeedMigrations').findOne({id:seasonId,state:'READY'},{projection:{_id:0,sourceChecksum:0,source:0}});
      const counts=migration?{registrations:await client.db(policy.season.database).collection('registrations').countDocuments(),receipts:await client.db(policy.season.database).collection('receipts').countDocuments(),lots:await client.db(policy.season.database).collection('lots').countDocuments()}:null;
      return NextResponse.json({user:{id:actor.id,name:actor.name,role:String(actor.role).toUpperCase()},seedUser:{name:actor.name,email:actor.email||`staff:${actor.id}`,role:policy.seedRole},permissions:policy.permissions,season:{id:policy.season.id,code:policy.season.code,year:policy.season.year,label:policy.season.label},historical:policy.historical,readOnly:policy.readOnly,ready:!!migration,counts,seasons:config.seasons.map(({id,label})=>({id,label,current:id===config.currentSeasonId})),currentSeasonId:config.currentSeasonId,handoffMode:config.handoffMode,...(String(actor.role).toUpperCase()==='ADMIN'?{settings:{version:config.version,currentSeasonId:config.currentSeasonId,handoffMode:config.handoffMode,access:config.access}}:{})},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(req.method==='GET'&&action==='candidates')return NextResponse.json({rows:await handoffCandidates(actor,seasonId)},{headers:{'Cache-Control':'no-store'}});
    if(req.method==='GET'&&action==='backup'){
      if(String(actor.role).toUpperCase()!=='ADMIN')fail('FORBIDDEN','Only the admin can export a season backup.',403);
      const policy=seedPolicy(config,actor.role,seasonId);await requireSeedMigration(seasonId);
      const source=client.db(policy.season.database),tables:Record<string,unknown[]>={};
      for(const item of await source.listCollections({},{nameOnly:true}).toArray())if(!item.name.startsWith('system.')&&!['users','sessions','secrets'].includes(item.name.toLowerCase()))tables[item.name]=await source.collection(item.name).find({}).toArray();
      const body=JSON.stringify({format:'krishiv-seed-cloud-v1',season:policy.season,at:new Date().toISOString(),tables});
      if(Buffer.byteLength(body)>4_000_000)fail('LIMIT','This season backup needs a database export. Contact the admin.');
      return new NextResponse(body,{headers:{'Content-Type':'application/json','Content-Disposition':`attachment; filename="krishiv-${seasonId}-backup.json"`,'Cache-Control':'no-store'}});
    }
    if(req.method==='POST'||req.method==='PUT'){
      if(!sameOrigin(req))fail('FORBIDDEN','Open this request from the Krishiv app.',403);
      const payload=await readIntegrationJson(req);
      if(action==='handoff'&&req.method==='POST')return NextResponse.json(await changeHandoff(actor,payload),{headers:{'Cache-Control':'no-store'}});
      if(action==='settings'&&req.method==='PUT'){
        if(String(actor.role).toUpperCase()!=='ADMIN')fail('FORBIDDEN','Only the admin can change integration settings.',403);
        if(process.env.DISPATCH_WRITES_ENABLED!=='true')fail('READ_ONLY','Workspace setting changes are disabled in this preview.',409);
        const next=validateSettings(config,payload);
        await requireSeedMigration(next.currentSeasonId);
        const session=client.startSession();try{await session.withTransaction(async()=>{
          await db.collection('Metadata').updateOne({id:'business-write'},{$inc:{revision:1}},{upsert:true,session});
          const result=await db.collection('IntegrationSettings').replaceOne({id:'workspace',version:config.version},next,{upsert:false,session});
          if(!result.matchedCount)fail('CONFLICT','Settings changed or migration is incomplete. Reload before saving.',409);
          await db.collection('Audit').insertOne({id:crypto.randomUUID(),at:new Date().toISOString(),actor:actor.name,actorId:actor.id,action:'INTEGRATION_SETTINGS_CHANGED',target:'workspace',details:{currentSeasonId:next.currentSeasonId,handoffMode:next.handoffMode,access:next.access}},{session});
        });}finally{await session.endSession();}
        return NextResponse.json({ok:true},{headers:{'Cache-Control':'no-store'}});
      }
    }
    fail('NOT_FOUND','This workspace action is unavailable.',404);
  }catch(error){const e=error as {status?:number;code?:string;message?:string};return NextResponse.json({code:e.code||'SERVICE_UNAVAILABLE',message:e.code?e.message:'The workspace could not finish this request. Saved records are preserved.'},{status:e.status||503,headers:{'Cache-Control':'no-store'}});}
}
export const GET=handle,POST=handle,PUT=handle;
