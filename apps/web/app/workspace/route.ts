import {NextRequest} from 'next/server';
import {forwardToBackend} from '@/server/backend-proxy';
import fs from 'node:fs/promises';
import path from 'node:path';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest) {
  const remote=await forwardToBackend(req);if(remote)return remote;
  let html=await fs.readFile(path.join(process.cwd(),'vendor','workspace.html'),'utf8');
  if(process.env.LOCAL_QA_PREVIEW==='true')html=html.replace('<body>','<body><div style="background:#fff3d2;color:#715000;text-align:center;padding:9px;font:14px Arial">Local test workspace · changes stay on this computer · email disabled.</div>');
  if(process.env.DISPATCH_WRITES_ENABLED!=='true')html=html.replace('<body>','<body><div style="background:#fff3d2;color:#715000;text-align:center;padding:9px;font:14px Arial">Migration preview · dispatch changes are disabled until cutover.</div>');
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
