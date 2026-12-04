import {forwardToBackend} from '@/server/backend-proxy';
import {NextRequest,NextResponse} from 'next/server';
import {integrationActor,integrationConfig,requireSeedMigration} from '@/integration/identity';
import {seedPolicy} from '@/integration/policy';
import {seedRequest} from '@/integration/seed-gateway';
import {sameOrigin} from '@/server/auth';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(req:NextRequest,context:{params:Promise<{season:string;path:string[]}>}){
  const remote=await forwardToBackend(req);if(remote)return remote;
  try{
    const actor=await integrationActor(req),config=await integrationConfig(),{season,path}=await context.params;
    const policy=seedPolicy(config,actor.role,season);await requireSeedMigration(season);
    if(req.method!=='GET'&&!sameOrigin(req))return NextResponse.json({message:'Open this request from the Krishiv app.'},{status:403});
    let payload;if(req.method!=='GET'&&req.method!=='HEAD'){
      if(!req.headers.get('content-type')?.startsWith('application/json'))return NextResponse.json({message:'JSON request required.'},{status:400});
      const reader=req.body?.getReader(),chunks:Uint8Array[]=[];let bytes=0;
      if(reader)for(;;){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.length;if(bytes>800000){await reader.cancel();return NextResponse.json({message:'The request is too large.'},{status:413});}chunks.push(chunk.value);}
      payload=bytes?JSON.parse(Buffer.concat(chunks).toString()):{};
    }
    const result=await seedRequest(policy,actor,req.method,'/'+path.map(encodeURIComponent).join('/'),payload,req.nextUrl.search);
    return new NextResponse(new Uint8Array(result.body),{status:result.status,headers:{'Content-Type':result.contentType,'Cache-Control':'private, no-store',...(result.disposition?{'Content-Disposition':result.disposition}:{})}});
  }catch(error){const e=error as {status?:number;code?:string;message?:string};return NextResponse.json({message:e.code?e.message:'Seed operations are temporarily unavailable. Your saved records are preserved.'},{status:e.status||503,headers:{'Cache-Control':'no-store'}});}
}
export const GET=handle,POST=handle,PUT=handle,DELETE=handle,PATCH=handle;
