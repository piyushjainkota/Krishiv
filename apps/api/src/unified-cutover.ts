import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import type {FastifyRequest,FastifyReply,HookHandlerDoneFunction} from 'fastify';
const defaultMarker=fileURLToPath(new URL('../../../unified-cutover.json',import.meta.url));
const readPosts=new Set(['/api/auth/login','/api/seed/reports/preview','/api/seed/reports/export','/api/seed/processing/govt-pv/preview','/api/seed/processing/govt-pv/export','/api/intake/preview-allocation']);
export function createCutoverGuard(marker=defaultMarker){return function unifiedCutover(request:FastifyRequest,reply:FastifyReply,done:HookHandlerDoneFunction){
  if(!existsSync(marker)){done();return;}
  let moved={readOnly:true,url:'https://krishiv-dispatch.netlify.app'};
  try{moved={...moved,...JSON.parse(readFileSync(marker,'utf8'))};}catch{/* A damaged cutover marker must not reopen the old writer. */}
  if(!moved.readOnly){done();return;}
  reply.header('X-Krishiv-Cutover','read-only');
  if(!['GET','HEAD','OPTIONS'].includes(request.method)&&!readPosts.has(request.url.split('?')[0])){
    reply.code(409).send({message:`Seed operations moved to ${moved.url}. This original workspace is read-only.`});return;
  }
  done();
};}
export const unifiedCutover=createCutoverGuard();
