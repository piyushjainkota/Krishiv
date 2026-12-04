import {AsyncLocalStorage} from 'node:async_hooks';
import mongoose,{type Connection,type Schema} from 'mongoose';
import type {Row} from '../server/domain';
import type {seedPolicy} from './policy';
export type SeedContext={policy:ReturnType<typeof seedPolicy>;actor:Row;connection:Connection};
const contexts=new AsyncLocalStorage<SeedContext>();
let pool:Promise<Connection>|undefined;
export function seedContext(){const value=contexts.getStore();if(!value)throw new Error('Seed request context is required.');return value;}
export async function seedConnection(database:string){
  if(!process.env.MONGODB_URI)throw new Error('MongoDB is not configured.');
  pool||=mongoose.createConnection(process.env.MONGODB_URI,{dbName:process.env.MONGODB_DB||'krishiv_dispatch',maxPoolSize:3,minPoolSize:0,maxIdleTimeMS:60000,serverSelectionTimeoutMS:8000,autoIndex:false,autoCreate:false}).asPromise().catch(e=>{pool=undefined;throw e;});
  return (await pool).useDb(database,{useCache:true});
}
export async function closeSeedConnections(){if(pool)await(await pool).close();pool=undefined;}
export async function withSeedContext<T>(policy:SeedContext['policy'],actor:Row,fn:()=>T|Promise<T>):Promise<T>{
  const connection=await seedConnection(policy.season.database);return contexts.run({policy,actor,connection},fn);
}
// Keep the original schema inference while resolving models from the selected season
// on every request. Concurrent requests never change a global database pointer.
export const scopedModel:typeof mongoose.model=((name:string,schema:Schema)=>new Proxy(function(){},{
  get(_target,key){const connection=seedContext().connection;const model=connection.models[name]||connection.model(name,schema);const value=(model as any)[key];return typeof value==='function'?value.bind(model):value;},
  construct(_target,args){const connection=seedContext().connection;const model=connection.models[name]||connection.model(name,schema);return new model(...args);}
})) as typeof mongoose.model;
export function seedMongoose(){return seedContext().connection;}
