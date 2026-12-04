import {forwardToBackend} from '@/server/backend-proxy';
import crypto from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {dailyReport} from '@/server/daily-report';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
 const remote=await forwardToBackend(req);if(remote)return remote;
 const secret=process.env.CRON_SECRET,actual=Buffer.from(req.headers.get('authorization')||''),expected=Buffer.from(secret?'Bearer '+secret:'');
 if(!secret||actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return NextResponse.json({error:'Unauthorized'},{status:401,headers:{'Cache-Control':'no-store'}});
 try{return NextResponse.json(await dailyReport(),{headers:{'Cache-Control':'no-store'}});}catch{return NextResponse.json({error:'Report could not finish. Check report history before retrying.'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
