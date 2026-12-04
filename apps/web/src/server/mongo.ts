import {MongoClient, type ClientSession, type Db, type Document} from 'mongodb';
import {createDomain,hash,TABLES,type Row,type Tables} from './domain';
import {ACCOUNT_ACTIONS,accountAction} from './accounts';

let connection:Promise<MongoClient>|undefined;
export async function mongo() {
  if(!process.env.MONGODB_URI)throw new Error('MONGODB_URI has not been configured.');
  connection||=new MongoClient(process.env.MONGODB_URI,{maxPoolSize:5,minPoolSize:0,maxIdleTimeMS:60000,serverSelectionTimeoutMS:8000,connectTimeoutMS:8000}).connect().catch(e=>{connection=undefined;throw e;});
  const client=await connection;return {client,db:client.db(process.env.MONGODB_DB||'krishiv_dispatch')};
}
export async function closeMongo(){if(connection)await (await connection).close();connection=undefined;}
export const READ_ACTIONS=new Set(['authStatus','accountInfo','listUsers','bootstrap','snapshot','getChallan','listChallans','preview','lotModule','previewLotImport','pendingInvoiceReport','dailyReportPreview','reportHistory','previewImport','audit','assistant','pdf','reportCatalog','warehouseReport']);
export const ACTIONS=new Set([...READ_ACTIONS,...ACCOUNT_ACTIONS,'login','logout','saveDraft','issue','cancel','markInvoice','resolveInvoiceException','commitImport','activateSeries','saveSettings','saveMaster','createUser','disableUser','saveLot','receiveLotTags','adjustLotTags','setLotActive','commitLotImport','updateLotPreparation']);
const PUBLIC_TABLES=['Settings','Users','Sessions'];
function tablesFor(action:string,payload:Row={}) {
  if(action==='reportCatalog')return PUBLIC_TABLES;
  if(action==='warehouseReport')return [...PUBLIC_TABLES,'Challans','Lots',...(['lot-activity','activity-log'].includes(payload.report)?['Audit']:[]),...(payload.report==='consignee-master'?['Consignees']:[]),...(payload.report==='product-master'?['Products']:[])];
  if(['login','logout'].includes(action))return PUBLIC_TABLES;
  if(['getChallan','preview','pdf','saveDraft','markInvoice','resolveInvoiceException'].includes(action))return [...PUBLIC_TABLES,'Challans'];
  if(action==='audit')return [...PUBLIC_TABLES,'Audit'];
  if(action==='reportHistory')return [...PUBLIC_TABLES,'ReportRuns'];
  if(['pendingInvoiceReport','dailyReportPreview','assistant','listChallans','previewImport'].includes(action))return [...PUBLIC_TABLES,'Challans'];
  if(['lotModule','saveLot','receiveLotTags','adjustLotTags','setLotActive','previewLotImport','commitLotImport','updateLotPreparation'].includes(action))return [...PUBLIC_TABLES,'Challans','Lots','LotImports'];
  return TABLES.filter(t=>!['Audit','ChallanItems'].includes(t));
}
export async function loadTables(db:Db,session:ClientSession|undefined,names:readonly string[],tokens:string[]=[]) {
  const tables:Tables={};
  // The official driver does not support parallel operations within one transaction.
  for(const name of names){
    const query=name==='Sessions'?{id:{$in:tokens.filter(Boolean).map(hash)}}:{};
    tables[name]=await db.collection(name).find(query,{session,projection:{_id:0,expiresAtDate:0,identityKey:0}}).toArray();
  }
  return tables;
}
export async function flushChanges(db:Db,session:ClientSession,changes:Map<string,Row|null>) {
  const grouped=new Map<string,Document[]>();
  for(const [key,row]of changes){
    const [table,id]=key.split('\0');const ops=grouped.get(table)||[];
    if(row){
      const saved={...row};
      if(table==='Sessions')saved.expiresAtDate=new Date(saved.expiresAt);
      if(table==='Lots')saved.identityKey=String(saved.commodity).trim().replace(/\s+/g,' ').toUpperCase()+'|'+String(saved.lotNo).trim().replace(/\s+/g,' ').toUpperCase();
      ops.push({replaceOne:{filter:{id},replacement:saved,upsert:true}});
    }else ops.push({deleteOne:{filter:{id}}});
    grouped.set(table,ops);
  }
  for(const [table,ops]of grouped)if(ops.length)await db.collection(table).bulkWrite(ops as any,{session,ordered:true});
}
class Rollback extends Error {constructor(public result:Row){super('Domain operation rejected');}}
export async function execute(action:string,payload:Row={},token='',ownerToken='',origin='') {
  if(!ACTIONS.has(action))return {ok:false,error:{code:'NOT_FOUND',message:'This action is not available.'}};
  if(action==='bootstrap'&&!token&&!ownerToken)return {ok:true,data:{needsLogin:true}};
  const {client,db}=await mongo();
  if(ACCOUNT_ACTIONS.has(action)||(action==='login'&&('username' in payload||'password' in payload)))return accountAction(action,payload,token,ownerToken,client,db);
  const session=client.startSession();
  try {
    return await session.withTransaction(async()=>{
      if(!READ_ACTIONS.has(action)){
        // Serializes *all* business writes, including lot receipt/hold/cancel/issue.
        // A transaction retry re-reads both lot usage and serials; no cross-instance lock is used.
        await db.collection('Metadata').updateOne({id:'business-write'},{$inc:{revision:1}},{upsert:true,session});
      }
      const tables=await loadTables(db,session,PUBLIC_TABLES,[token,ownerToken]);
      if(!tables.Settings?.some(r=>r.id==='workspace'))throw new Rollback({ok:false,error:{code:'NOT_READY',message:'The database migration is not ready. Contact the owner.'}});
      const ownerSession=ownerToken&&tables.Sessions?.find(r=>r.id===hash(ownerToken)&&r.userId==='owner'&&r.expiresAt>new Date().toISOString());
      const email=ownerSession?(process.env.OWNER_EMAIL||'piyush.industries.kota@gmail.com'):'';
      const auth=createDomain(tables,email,origin);
      if(action!=='login'){
        try{auth.ctx.actor_(token||ownerToken);}catch(e){if(action==='bootstrap')return {ok:true,data:{needsLogin:true}};throw new Rollback({ok:false,error:{code:'UNAUTHENTICATED',message:'Your session has expired. Sign in again.'}});}
      }
      Object.assign(tables,await loadTables(db,session,tablesFor(action,payload).filter(t=>!PUBLIC_TABLES.includes(t))));
      const domain=createDomain(tables,email,origin);
      const result=domain.api(action,payload,token||ownerToken);
      if(!result.ok)throw new Rollback(result);
      if(action==='logout'&&ownerToken&&ownerToken!==token)domain.ctx.remove_('Sessions',hash(ownerToken));
      if(READ_ACTIONS.has(action)&&domain.changes.size)throw new Error('Read operation attempted to change records.');
      if(domain.changes.size)await flushChanges(db,session,domain.changes);
      return result;
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},readPreference:'primary',maxCommitTimeMS:10000});
  }catch(e){if(e instanceof Rollback)return e.result;throw e;}
  finally{await session.endSession();}
}
export async function ensureIndexes(db:Db) {
  await db.collection('Users').createIndex({username:1},{unique:true,partialFilterExpression:{username:{$type:'string'}}});
  for(const table of [...TABLES,'Metadata','RateLimits'])await db.collection(table).createIndex({id:1},{unique:true});
  await db.collection('Challans').createIndex({number:1},{unique:true,partialFilterExpression:{number:{$gt:''}}});
  await db.collection('Challans').createIndex({status:1,issuedAt:1});
  await db.collection('Challans').createIndex({date:1,number:1});
  await db.collection('SerialReservations').createIndex({challanId:1},{unique:true});
  await db.collection('Lots').createIndex({identityKey:1},{unique:true,partialFilterExpression:{identityKey:{$type:'string'}}});
  await db.collection('Sessions').createIndex({expiresAtDate:1},{expireAfterSeconds:0});
  await db.collection('RateLimits').createIndex({expiresAt:1},{expireAfterSeconds:0});
}
