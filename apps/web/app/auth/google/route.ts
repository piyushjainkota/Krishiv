import crypto from 'node:crypto';
import {NextResponse} from 'next/server';
import {NextRequest} from 'next/server';
import {cookieOptions,googleClient,OAUTH_COOKIE,SESSION_COOKIE,signed} from '@/server/auth';
import {execute} from '@/server/mongo';
export const runtime='nodejs';
export async function GET(req:NextRequest){
  if(process.env.GOOGLE_LOGIN_ENABLED!=='true')return new Response('Use your in-app username and password.',{status:404});
  try {
    const mail=req.nextUrl.searchParams.get('connect')==='gmail';
    if(mail){const owner=await execute('snapshot',{},'',req.cookies.get(SESSION_COOKIE)?.value||'');if(!owner?.ok||owner.data.user.id!=='owner')return new Response('Sign in as the business owner before connecting daily email.',{status:403});}
    const state=crypto.randomBytes(24).toString('base64url'),verifier=crypto.randomBytes(32).toString('base64url');
    const url=googleClient().generateAuthUrl({scope:['openid','email',...(mail?['https://www.googleapis.com/auth/gmail.send']:[])],state,code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256' as any,prompt:mail?'consent':'select_account',...(mail?{access_type:'offline'}:{})});
    const response=NextResponse.redirect(url);
    response.cookies.set(OAUTH_COOKIE,signed({state,verifier,mail,expires:Date.now()+600000}),{...cookieOptions(),maxAge:600});return response;
  }catch{return new Response('Owner Google sign-in is not configured yet. The owner must add the Google OAuth settings.',{status:503});}
}
