import {NextRequest,NextResponse} from 'next/server';
const unavailable=()=>NextResponse.json({ok:false,error:{code:'BACKEND_UNAVAILABLE',message:'The backend is starting or unavailable. Wait a moment and retry the same request.'},message:'The backend is starting or unavailable. Wait a moment and retry.'},{status:503,headers:{'Cache-Control':'no-store'}});
/** Keeps browser requests and session cookies on the website's origin. */
export async function forwardToBackend(req:NextRequest):Promise<NextResponse|null>{
 if(process.env.API_ROLE!=='gateway')return null;
 try{
  const target=new URL(process.env.RENDER_API_URL||''),key=process.env.API_PROXY_SECRET||'';
  if(key.length<32||target.username||target.password||target.pathname!=='/'||target.search||target.hash)throw new Error('Invalid backend settings');
  const local=['localhost','127.0.0.1','[::1]'].includes(target.hostname)&&process.env.VERCEL!=='1';
  if(target.protocol!=='https:'&&!(local&&target.protocol==='http:'))throw new Error('HTTPS backend required');
  if(!['GET','HEAD'].includes(req.method)&&(req.headers.get('origin')!==process.env.APP_URL||req.headers.get('sec-fetch-site')==='cross-site'))return NextResponse.json({ok:false,error:{code:'FORBIDDEN',message:'Open this request from the Krishiv website.'},message:'Open this request from the Krishiv website.'},{status:403});
  const headers=new Headers({'x-krishiv-proxy-key':key});
  for(const name of ['cookie','content-type','origin','sec-fetch-site','authorization']){const value=req.headers.get(name);if(value)headers.set(name,value);}
  // The browser cannot choose this header. Vercel replaces its trusted client-IP header.
  headers.set('x-krishiv-client-ip',process.env.VERCEL==='1'?(req.headers.get('x-vercel-forwarded-for')||'unknown'):'local');
  let body:Buffer|undefined;
  if(!['GET','HEAD'].includes(req.method)){
   const reader=req.body?.getReader(),chunks:Uint8Array[]=[];let bytes=0;
   if(reader)for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>800000){await reader.cancel();return NextResponse.json({ok:false,error:{code:'LIMIT',message:'The request is too large.'},message:'The request is too large.'},{status:413});}chunks.push(part.value);}
   body=Buffer.concat(chunks);
  }
  const response=await fetch(new URL(req.nextUrl.pathname+req.nextUrl.search,target),{method:req.method,headers,body:body?new Uint8Array(body):undefined,redirect:'manual',cache:'no-store',signal:AbortSignal.any([req.signal,AbortSignal.timeout(90000)])});
  const outgoing=new Headers({'Cache-Control':'private, no-store'});
  for(const name of ['content-type','content-disposition','location']){const value=response.headers.get(name);if(value)outgoing.set(name,value);}
  for(const cookie of response.headers.getSetCookie())outgoing.append('set-cookie',cookie);
  return new NextResponse(response.body,{status:response.status,headers:outgoing});
 }catch{return unavailable();}
}
