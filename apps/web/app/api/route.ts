import {forwardToBackend} from '@/server/backend-proxy';
import {NextRequest,NextResponse} from 'next/server';
import {execute,READ_ACTIONS} from '@/server/mongo';
import {appUrl,cookieOptions,loginRateLimit,sameOrigin,SESSION_COOKIE} from '@/server/auth';
import {makePdf} from '@/server/pdf';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const error=(code:string,message:string,status=400)=>NextResponse.json({ok:false,error:{code,message}},{status});
export async function POST(req:NextRequest){
  const remote=await forwardToBackend(req);if(remote)return remote;
  try{
    if(!sameOrigin(req))return error('FORBIDDEN','Open this request from the dispatch app.',403);
    if(!req.headers.get('content-type')?.startsWith('application/json'))return error('VALIDATION','JSON request required.');
    // Bound streamed bodies before JSON parsing, including requests without Content-Length.
    const reader=req.body?.getReader();if(!reader)return error('VALIDATION','A request is required.');
    const chunks:Uint8Array[]=[];let bytes=0;
    for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>800000){await reader.cancel();return error('LIMIT','The request is too large.',413);}chunks.push(part.value);}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const {action,payload={},token=''}=body;
    if(typeof action!=='string'||typeof token!=='string'||token.length>200||!payload||typeof payload!=='object'||Array.isArray(payload))return error('VALIDATION','Invalid request.');
    if(['login','setupAdmin'].includes(action)&&!await loginRateLimit(req))return error('LIMIT','Too many sign-in attempts. Try again in 15 minutes.',429);
    if(!READ_ACTIONS.has(action)&&!['login','logout','setupAdmin','changePassword'].includes(action)&&process.env.DISPATCH_WRITES_ENABLED!=='true')return error('READ_ONLY','This is a migration preview. Dispatch changes will open after cutover acceptance.',409);
    const result=await execute(action,payload,token,req.cookies.get(SESSION_COOKIE)?.value||'',appUrl());
    if(result?.ok&&action==='pdf'){
      const row=result.data;if(row.status==='DRAFT')return error('VALIDATION','Issue this challan before generating its PDF.');
      const record={...row};delete record.pdfFileId;delete record.pdfUrl;
      result.data={fileName:row.number.replaceAll('/','-')+(row.status==='CANCELLED'?'-CANCELLED':'')+'.pdf',base64:(await makePdf(row)).toString('base64'),mimeType:'application/pdf',record};
    }
    const response=NextResponse.json(result,{headers:{'Cache-Control':'no-store'}});
    if(result?.ok&&['login','setupAdmin','changePassword'].includes(action))response.cookies.set(SESSION_COOKIE,result.data.token,{...cookieOptions(),maxAge:12*3600});
    if(result?.ok&&action==='bootstrap'&&!result.data?.needsLogin&&token&&!req.cookies.get(SESSION_COOKIE)?.value)response.cookies.set(SESSION_COOKIE,token,{...cookieOptions(),maxAge:12*3600});
    if(action==='logout')response.cookies.set(SESSION_COOKIE,'',{...cookieOptions(),maxAge:0});
    return response;
  }catch{
    // Never expose driver errors, URIs, tokens or Google credentials to clients or logs.
    return error('SERVICE_UNAVAILABLE','The operation could not finish. Retry the same request; issued numbers are preserved.',503);
  }
}
