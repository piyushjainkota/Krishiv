import test from 'node:test';
import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {forwardToBackend} from '../src/server/backend-proxy';
import {createBackendServer} from '../src/server/render-api';
test('the Render service rejects direct access; the website forwards the private bridge key, cookies and binary replies',async()=>{
 const original={...process.env};process.env.API_ROLE='backend';process.env.API_PROXY_SECRET='local-backend-proxy-key-'.repeat(3);process.env.APP_URL='https://krishivseed.vercel.app';
 const server=createBackendServer();await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert.ok(address&&typeof address==='object');const url='http://127.0.0.1:'+address.port;
 try{
  assert.equal((await fetch(url+'/healthz')).status,200);assert.equal((await fetch(url+'/api/integration/session')).status,401);
  process.env.API_ROLE='gateway';process.env.RENDER_API_URL=url;
  const originalFetch=globalThis.fetch;let captured:RequestInit|undefined;
  globalThis.fetch=(async(_url:any,options?:RequestInit)=>{captured=options;return new Response(new Uint8Array([80,75,1,2]),{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','content-disposition':'attachment; filename=qa.xlsx','set-cookie':'krishiv-owner=qa-token; Path=/; HttpOnly; Secure; SameSite=Lax'}});}) as typeof fetch;
  try{
   const response=await forwardToBackend(new NextRequest('https://krishivseed.vercel.app/api/integration/backup',{headers:{cookie:'krishiv-owner=existing-token','x-krishiv-client-ip':'forged'}}));assert.equal(response?.status,200);assert.deepEqual([...new Uint8Array(await response!.arrayBuffer())],[80,75,1,2]);assert.match(response!.headers.get('set-cookie')||'',/HttpOnly/);assert.equal(new Headers(captured?.headers).get('x-krishiv-proxy-key'),process.env.API_PROXY_SECRET);assert.equal(new Headers(captured?.headers).get('cookie'),'krishiv-owner=existing-token');assert.equal(new Headers(captured?.headers).get('x-krishiv-client-ip'),'local');
  }finally{globalThis.fetch=originalFetch;}
  const foreign=await forwardToBackend(new NextRequest('https://krishivseed.vercel.app/api',{method:'POST',headers:{origin:'https://unrelated.invalid','content-type':'application/json'},body:'{}'}));assert.equal(foreign?.status,403);
  process.env.RENDER_API_URL='http://untrusted.invalid';assert.equal((await forwardToBackend(new NextRequest('https://krishivseed.vercel.app/api')))?.status,503);
 }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));process.env=original;}
});
