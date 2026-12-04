import type {NextRequest} from 'next/server';
import {fail} from './policy';
export async function readIntegrationJson(req:NextRequest,limit=12000){
  if(!req.headers.get('content-type')?.startsWith('application/json'))fail('VALIDATION','JSON request required.');
  const reader=req.body?.getReader(),chunks:Uint8Array[]=[];let bytes=0;
  if(reader)for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>limit){await reader.cancel();fail('LIMIT','This request is too large.',413);}chunks.push(part.value);}
  try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))fail('VALIDATION','An object is required.');return value;}
  catch(e){if((e as {code?:string}).code)throw e;fail('VALIDATION','Enter a valid JSON request.');}
}
