import {mongo,loadTables} from './mongo';
import {createDomain,indiaDate,OWNER,type Row} from './domain';
import {sendDailyEmail} from './gmail';
export async function dailyReport(at=new Date(),send:(message:Row)=>Promise<string>=sendDailyEmail){
  if(process.env.DAILY_EMAIL_ENABLED!=='true')return {status:'DISABLED'};
  const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(at);
  if(hour!=='08')return {status:'OUTSIDE_SEND_WINDOW'};
  const date=indiaDate(new Date(at.getTime()-86400000)),id='DAILY/'+date,{client,db}=await mongo();
  const session=client.startSession();let message:Row|undefined;
  try{
    const claim=await session.withTransaction(async()=>{
      message=undefined; // withTransaction may re-run this callback after a write conflict.
      // This journal survives process restarts and competing scheduled executions.
      const prior=await db.collection('ReportRuns').findOne({id},{session});
      if(prior)return {status:prior.status,alreadyHandled:true};
      const tables=await loadTables(db,session,['Settings','Challans']);
      const domain=createDomain(tables),data=domain.ctx.Reports_.dailyData_(date);
      const run={id,reportDate:date,recipient:OWNER,attemptedAt:at.toISOString(),summary:data.summary,status:data.rows.length?'SENDING':'SKIPPED_NO_ACTIVITY'};
      await db.collection('ReportRuns').insertOne(run,{session});
      if(data.rows.length)message=domain.ctx.Reports_.email_(data);
      return run;
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});
    if(!message)return claim;
    try{
      const gmailMessageId=await send(message);
      await db.collection('ReportRuns').updateOne({id,status:'SENDING'},{$set:{status:'SENT',sentAt:new Date().toISOString(),gmailMessageId}});
      return {status:'SENT',reportDate:date};
    }catch{
      await db.collection('ReportRuns').updateOne({id,status:'SENDING'},{$set:{status:'UNCERTAIN',reason:'Delivery was attempted. Check the recipient inbox before any manual resend.'}});
      return {status:'UNCERTAIN',reportDate:date};
    }
  }catch(e){if((e as {code?:number}).code===11000)return {status:'ALREADY_HANDLED'};throw e;}
  finally{await session.endSession();}
}
