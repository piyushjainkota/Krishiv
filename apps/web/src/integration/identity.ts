import type {NextRequest} from 'next/server';
import {mongo,loadTables} from '../server/mongo';
import {createDomain,type Row} from '../server/domain';
import {SESSION_COOKIE} from '../server/auth';
import {DEFAULT_CONFIG,fail,type IntegrationConfig} from './policy';
export async function integrationConfig():Promise<IntegrationConfig>{
  const {db}=await mongo();const row=await db.collection('IntegrationSettings').findOne({id:'workspace'},{projection:{_id:0}});
  return row?row as unknown as IntegrationConfig:structuredClone(DEFAULT_CONFIG);
}
export async function integrationActor(req:NextRequest):Promise<Row>{
  const token=req.cookies.get(SESSION_COOKIE)?.value||'';if(!token)fail('UNAUTHENTICATED','Sign in to the Krishiv workspace.',401);
  const {db}=await mongo(),tables=await loadTables(db,undefined,['Settings','Users','Sessions'],[token]);
  try{return JSON.parse(JSON.stringify(createDomain(tables).ctx.actor_(token)));}catch{fail('UNAUTHENTICATED','Your session expired. Sign in again.',401);}
}
export async function requireSeedMigration(seasonId:string){
  const {db}=await mongo();const migration=await db.collection('SeedMigrations').findOne({id:seasonId,state:'READY'});
  if(!migration)fail('NOT_READY','This season has not completed cloud migration. Your original records remain available on the original system.',409);
  return migration;
}
