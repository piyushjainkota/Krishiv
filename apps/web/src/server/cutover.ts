import type {Db,MongoClient} from 'mongodb';
import {TABLES} from './domain';
import {loadTables} from './mongo';
import {prepareMigration} from './migration';

export async function syncFinalSource(client:MongoClient,db:Db,raw:unknown){
  const incoming=prepareMigration(raw);
  const settings=incoming.tables.Settings.find(row=>row.id==='workspace');
  if(!settings?.migratedToWebAt||settings.dailyEmail?.enabled!==false)throw new Error('Stop the old writer and email before final synchronization.');
  const session=client.startSession();
  try{
    return await session.withTransaction(async()=>{
      await db.collection('Metadata').updateOne({id:'business-write'},{$inc:{revision:1}},{session,upsert:true});
      const marker=await db.collection('Metadata').findOne({id:'migration'},{session});
      const cutover=await db.collection('Metadata').findOne({id:'cutover'},{session});
      if(cutover?.state==='ACTIVE')throw new Error('Production has been activated; final synchronization is closed.');
      const current=prepareMigration({tables:await loadTables(db,session,TABLES)});
      if(!marker?.sha256||current.sha256!==marker.sha256)throw new Error('Cloud business records changed after import; nothing will be overwritten.');
      for(const table of TABLES){
        if(table==='Sessions')continue;
        const incomingIds=new Set(incoming.tables[table].map(row=>row.id));
        if(current.tables[table].some(row=>!incomingIds.has(row.id)))throw new Error('Final source omits existing cloud records: '+table);
      }
      let changed=0;
      for(const table of TABLES){
        if(table==='Sessions')continue;
        const currentById=new Map(current.tables[table].map(row=>[row.id,row]));
        const operations=incoming.tables[table].filter(row=>JSON.stringify(currentById.get(row.id))!==JSON.stringify(row)).map(row=>({replaceOne:{filter:{id:row.id},replacement:row,upsert:true}}));
        if(operations.length)await db.collection(table).bulkWrite(operations,{session,ordered:true});
        changed+=operations.length;
      }
      const verified=prepareMigration({tables:await loadTables(db,session,TABLES)});
      if(verified.sha256!==incoming.sha256)throw new Error('Final source reconciliation failed; the transaction will be rolled back.');
      if(marker.sha256!==incoming.sha256){
        const {_id,...history}=marker;
        await db.collection('Metadata').updateOne({id:'migration-history/'+marker.sha256},{$setOnInsert:{...history,id:'migration-history/'+marker.sha256,archivedAt:new Date().toISOString()}},{session,upsert:true});
      }
      await db.collection('Metadata').updateOne({id:'migration'},{$set:{sha256:incoming.sha256,counts:incoming.counts,finalSyncAt:new Date().toISOString(),source:'Google Sheets final frozen snapshot'}},{session});
      await db.collection('Metadata').updateOne({id:'cutover'},{$set:{state:'READY',oldWriterClosed:true,oldEmailStopped:true,sourceDigest:incoming.sha256,checkedAt:new Date().toISOString()}},{session,upsert:true});
      return {changed,counts:incoming.counts,sha256:incoming.sha256,activeSeries:incoming.activeSeries};
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});
  }finally{await session.endSession();}
}
