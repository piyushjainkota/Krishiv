import crypto from 'node:crypto';
import {googleClient} from './auth';
import {mongo} from './mongo';
import {OWNER,type Row} from './domain';
function key(){if(!process.env.AUTH_SECRET||process.env.AUTH_SECRET.length<32)throw new Error('Encryption key unavailable');return crypto.createHash('sha256').update(process.env.AUTH_SECRET).digest();}
export function encrypt(value:string){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv),body=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),body].map(b=>b.toString('base64url')).join('.');}
export function decrypt(value:string){const [iv,tag,body]=value.split('.').map(s=>Buffer.from(s,'base64url'));const cipher=crypto.createDecipheriv('aes-256-gcm',key(),iv);cipher.setAuthTag(tag);return Buffer.concat([cipher.update(body),cipher.final()]).toString('utf8');}
export async function saveGmailToken(token:string){const {db}=await mongo();await db.collection('Secrets').updateOne({id:'gmail'},{$set:{ciphertext:encrypt(token),updatedAt:new Date().toISOString(),email:OWNER}},{upsert:true});}
export async function sendDailyEmail(message:Row){
  const {db}=await mongo();let refresh=process.env.GMAIL_REFRESH_TOKEN;
  if(!refresh){const secret=await db.collection('Secrets').findOne({id:'gmail'});if(secret)refresh=decrypt(secret.ciphertext);}
  if(!refresh)throw new Error('Gmail authorization is missing.');
  const client=googleClient();client.setCredentials({refresh_token:refresh});
  const {token}=await client.getAccessToken();if(!token)throw new Error('Gmail token unavailable');
  const boundary='krishiv-'+crypto.randomBytes(18).toString('hex');
  const encode=(s:string)=>Buffer.from(s).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
  const raw=['From: Krishiv Dispatch <'+OWNER+'>','To: '+OWNER,'Subject: =?UTF-8?B?'+Buffer.from(message.subject).toString('base64')+'?=','MIME-Version: 1.0','Content-Type: multipart/alternative; boundary="'+boundary+'"','','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(message.body),'--'+boundary,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(message.htmlBody),'--'+boundary+'--',''].join('\r\n');
  const response=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({raw:Buffer.from(raw).toString('base64url')}),signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error('Gmail did not acknowledge delivery.');
  const sent=await response.json();return sent.id as string;
}
