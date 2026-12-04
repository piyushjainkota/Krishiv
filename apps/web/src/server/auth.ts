import crypto from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import type {NextRequest} from 'next/server';
import {mongo} from './mongo';
import {hash,OWNER} from './domain';

export const SESSION_COOKIE='krishiv-owner';
export const OAUTH_COOKIE='krishiv-oauth';
export function appUrl(){const value=process.env.APP_URL;if(!value)throw new Error('APP_URL is required.');return new URL(value).origin;}
export const cookieOptions=()=>({httpOnly:true,secure:appUrl().startsWith('https:'),sameSite:'lax' as const,path:'/'});
function secret(){const key=process.env.AUTH_SECRET;if(!key||key.length<32)throw new Error('AUTH_SECRET must contain at least 32 characters.');return key;}
export function signed(value:unknown){const body=Buffer.from(JSON.stringify(value)).toString('base64url');return body+'.'+crypto.createHmac('sha256',secret()).update(body).digest('base64url');}
export function verified(value:string){
  const [body,sig]=value.split('.');if(!body||!sig)throw new Error('Invalid state');
  const expected=crypto.createHmac('sha256',secret()).update(body).digest(),actual=Buffer.from(sig,'base64url');
  if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))throw new Error('Invalid state');
  const data=JSON.parse(Buffer.from(body,'base64url').toString());if(!data.expires||data.expires<Date.now())throw new Error('Expired state');return data;
}
export function googleClient(){
  if(!process.env.GOOGLE_CLIENT_ID||!process.env.GOOGLE_CLIENT_SECRET)throw new Error('Google sign-in has not been configured.');
  return new OAuth2Client(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET,appUrl()+'/auth/google/callback');
}
export async function createOwnerSession(idToken:string) {
  const ticket=await googleClient().verifyIdToken({idToken,audience:process.env.GOOGLE_CLIENT_ID});
  const identity=ticket.getPayload();
  if(!identity?.email_verified||identity.email?.toLowerCase()!==OWNER)throw new Error('Only the configured business owner can use this sign-in.');
  const {db}=await mongo();const owner=await db.collection('Users').findOne({id:'owner',active:true});
  if(!owner)throw new Error('The owner record has not been migrated.');
  const token=crypto.randomBytes(48).toString('base64url'),expiry=new Date(Date.now()+12*3600000);
  await db.collection('Sessions').insertOne({id:hash(token),userId:'owner',createdAt:new Date().toISOString(),expiresAt:expiry.toISOString(),expiresAtDate:expiry});
  return token;
}
export function sameOrigin(req:NextRequest){
  const origin=req.headers.get('origin');
  return origin===appUrl()&&req.headers.get('sec-fetch-site')!=='cross-site';
}
export async function loginRateLimit(req:NextRequest) {
  // Hosting supplies the trusted client-IP header. Do not store raw IP addresses.
  const ip=process.env.API_ROLE==='backend'?(req.headers.get('x-krishiv-client-ip')||'unknown'):process.env.VERCEL==='1'?(req.headers.get('x-vercel-forwarded-for')||'unknown'):'local';
  const bucket=Math.floor(Date.now()/900000);
  const id=crypto.createHmac('sha256',secret()).update(ip+'|'+bucket).digest('hex');
  const {db}=await mongo();
  const row=await db.collection('RateLimits').findOneAndUpdate({id},{$inc:{attempts:1},$setOnInsert:{expiresAt:new Date((bucket+2)*900000)}},{upsert:true,returnDocument:'after'});
  return Number(row?.attempts)<=20;
}
