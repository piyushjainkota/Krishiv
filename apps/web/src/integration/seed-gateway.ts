import Fastify from 'fastify';
import {registerSeedRoutes} from '../seed/api/modules/seed/seed.routes';

import {checkSeedRequest,READ_POSTS,fail,type seedPolicy} from './policy';
import {withSeedContext} from './seed-context';
import type {Row} from '../server/domain';
let server:ReturnType<typeof makeServer>|undefined;
async function makeServer(){
  const app=Fastify({logger:false,bodyLimit:800000});
  app.setErrorHandler((error,_request,reply)=>{
    const e=error as Error&{statusCode?:number};const message=e.message||'The seed operation could not finish.';
    reply.status(e.statusCode&&e.statusCode<500?e.statusCode:400).send({message:/mongodb|passwordhash|mongodb\+srv|ECONN|ENOENT|E11000|\\/.test(message)?'The operation could not finish. Review the entries and retry.':message});
  });
  await registerSeedRoutes(app);await app.ready();return app;
}
export async function seedRequest(policy:ReturnType<typeof seedPolicy>,actor:Row,method:string,path:string,payload?:unknown,query=''){
  checkSeedRequest(policy,method,path);
  if(!['GET','HEAD'].includes(method)&&!READ_POSTS.has(path)&&process.env.DISPATCH_WRITES_ENABLED!=='true')fail('READ_ONLY','Seed changes are disabled in this preview.',409);
  return withSeedContext(policy,actor,async()=>{
    server||=makeServer();const app=await server;
    const response=await app.inject({method:method as any,url:path+query,...(payload!==undefined?{payload:payload as any,headers:{'content-type':'application/json'}}:{})});
    return {status:response.statusCode,body:response.rawPayload,contentType:String(response.headers['content-type']||'application/json'),disposition:response.headers['content-disposition']?String(response.headers['content-disposition']):undefined};
  });
}
