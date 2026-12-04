import http from 'node:http';
import crypto from 'node:crypto';
import {NextRequest} from 'next/server';
import {POST as dispatch} from '../../app/api/route';
import {GET as integrationGet,POST as integrationPost,PUT as integrationPut} from '../../app/api/integration/[action]/route';
import {GET as seedGet,POST as seedPost,PUT as seedPut,DELETE as seedDelete,PATCH as seedPatch} from '../../app/api/seed-workspace/[season]/[...path]/route';
import {GET as workspace} from '../../app/workspace/route';
import {GET as daily} from '../../app/api/cron/daily-report/route';
const equal=(a:string,b:string)=>{const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&crypto.timingSafeEqual(left,right);};
export function createBackendServer(){
 return http.createServer(async(incoming,outgoing)=>{
  const reply=(status:number,message:string)=>{outgoing.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});outgoing.end(JSON.stringify({message}));};
  try{
   const path=new URL(incoming.url||'/','http://backend.local').pathname;
   if(path==='/healthz'&&incoming.method==='GET'){reply(200,'ok');return;}
   const key=process.env.API_PROXY_SECRET||'';
   if(key.length<32||!equal(String(incoming.headers['x-krishiv-proxy-key']||''),key)){reply(401,'Unauthorized');return;}
   if(process.env.API_ROLE!=='backend'){reply(503,'Backend configuration is incomplete.');return;}
   if(path.startsWith('/auth/')){reply(404,'Use your in-app username and password.');return;}
   const parts=path.split('/').filter(Boolean),method=incoming.method||'GET',chunks:Buffer[]=[];let bytes=0;
   for await(const chunk of incoming){bytes+=chunk.length;if(bytes>800000){reply(413,'The request is too large.');return;}chunks.push(Buffer.from(chunk));}
   const headers=new Headers();for(const [name,value]of Object.entries(incoming.headers))if(value&&!['host','connection','transfer-encoding','content-length'].includes(name))headers.set(name,Array.isArray(value)?value.join(','):value);
   const body=Buffer.concat(chunks),request=new NextRequest(new URL(incoming.url||'/',process.env.APP_URL),{method,headers,...(!['GET','HEAD'].includes(method)&&body.length?{body:new Uint8Array(body)}:{})});
   let response:Response|undefined;
   if(path==='/api'&&method==='POST')response=await dispatch(request);
   else if(path==='/workspace'&&method==='GET')response=await workspace(request);
   else if(path==='/api/cron/daily-report'&&method==='GET')response=await daily(request);
   else if(parts[0]==='api'&&parts[1]==='integration'&&parts.length===3){const handler=({GET:integrationGet,POST:integrationPost,PUT:integrationPut} as Record<string,typeof integrationGet>)[method];if(handler)response=await handler(request,{params:Promise.resolve({action:decodeURIComponent(parts[2])})});}
   else if(parts[0]==='api'&&parts[1]==='seed-workspace'&&parts.length>=4){const handler=({GET:seedGet,POST:seedPost,PUT:seedPut,DELETE:seedDelete,PATCH:seedPatch} as Record<string,typeof seedGet>)[method];if(handler)response=await handler(request,{params:Promise.resolve({season:decodeURIComponent(parts[2]),path:parts.slice(3).map(decodeURIComponent)})});}
   if(!response){reply(404,'Endpoint unavailable.');return;}
   const responseHeaders:Record<string,string|string[]>={};response.headers.forEach((value,name)=>{if(name!=='set-cookie')responseHeaders[name]=value;});const cookies=response.headers.getSetCookie();if(cookies.length)responseHeaders['set-cookie']=cookies;
   outgoing.writeHead(response.status,responseHeaders);outgoing.end(Buffer.from(await response.arrayBuffer()));
  }catch{if(!outgoing.headersSent)reply(503,'The backend could not finish this request. Saved records are preserved.');else outgoing.end();}
 });
}
