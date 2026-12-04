import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {reportCatalog,warehouseReport} from './report-hub';

export type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;
export const TABLES=['Settings','Users','Sessions','Consignees','Products','Lots','LotImports','ReportRuns','Counters','SerialReservations','Challans','ChallanItems','Imports','Audit'] as const;
export const OWNER=process.env.OWNER_EMAIL||'piyush.industries.kota@gmail.com';
export const hash=(s:string)=>'h_'+crypto.createHash('sha256').update(s).digest('base64url');
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
let source:string;
function code() {
  if(source)return source;
  const dir=path.join(process.cwd(),'vendor');
  let inventory=fs.readFileSync(path.join(dir,'inventory.gs'),'utf8');
  // Bulk imports use the same canonical record writer as individual lot edits.
  inventory=inventory.replace(/function writeLots\(lots\) \{[\s\S]*?\n  \}/,'function writeLots(lots) { lots.forEach(function(l){put_("Lots",l);}); }');
  let reports=fs.readFileSync(path.join(dir,'reports.gs'),'utf8').replace('return {pending_:pending,','return {email_:email,pending_:pending,');
  source=fs.readFileSync(path.join(dir,'domain.gs'),'utf8')+'\n'+inventory+'\n'+reports+'\n'+fs.readFileSync(path.join(dir,'packing.gs'),'utf8');
  return source;
}
export function indiaDate(d:Date) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
}
export function createDomain(input:Tables,ownerEmail='',origin='') {
  const tables:Tables=clone(input),changes=new Map<string,Row|null>();
  for(const table of TABLES)tables[table]||=[];
  const put=(table:string,row:Row)=>{
    if(!TABLES.includes(table as any)||!row.id)throw new Error('Invalid canonical record');
    if(JSON.stringify(row).length>45000)throw Object.assign(new Error('This record is too large.'),{code:'LIMIT'});
    const stored=clone(row),index=tables[table].findIndex(r=>r.id===row.id);
    if(index<0)tables[table].push(stored);else tables[table][index]=stored;
    changes.set(table+'\0'+row.id,stored);return clone(stored);
  };
  const ctx:Row={
    console:{log(){},error(){}},Date,Math,JSON,Intl,
    OWNER_EMAIL_:OWNER,
    PropertiesService:{getScriptProperties:()=>({getProperty:(k:string)=>k==='DATABASE_ID'?'mongodb':null})},
    Session:{getActiveUser:()=>({getEmail:()=>ownerEmail})},
    SpreadsheetApp:{flush(){}},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    Utilities:{
      getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
      computeDigest:(_:unknown,s:string)=>[...crypto.createHash('sha256').update(s).digest()],
      base64EncodeWebSafe:(v:number[])=>Buffer.from(v).toString('base64url'),
      formatDate:(d:Date,_tz:string,f:string)=>{
        const day=indiaDate(d),time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d);
        return f==='HH'?time.slice(0,2):f==='yyyy-MM-dd HH:mm:ss'?day+' '+time:day;
      }
    }
  };
  vm.createContext(ctx,{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(code(),ctx,{timeout:2000,filename:'dispatch-domain.js'});
  ctx.OWNER_EMAIL_=OWNER;
  ctx.LOGO_DATA_='data:image/png;base64,'+fs.readFileSync(path.join(process.cwd(),'vendor/logo.png')).toString('base64');
  ctx.all_=(table:string)=>clone(tables[table]||[]);
  ctx.find_=(table:string,id:string)=>clone(tables[table]?.find(r=>r.id===id)||null);
  ctx.put_=put;
  ctx.remove_=(table:string,id:string)=>{tables[table]=tables[table].filter(r=>r.id!==id);changes.set(table+'\0'+id,null);};
  ctx.database_=()=>({getUrl:()=>origin||'MongoDB Atlas — Krishiv Dispatch'});
  ctx.locked_=(fn:()=>unknown)=>fn(); // MongoDB owns the outer transaction and write serialization.
  // Apps Script may retain Base64 '=' padding; Node base64url omits it.
  // Match both representations while preserving every migrated staff hash exactly.
  ctx.login_=(p:Row)=>{
    const code=ctx.clean_(p.code,200);if(code.length<30)ctx.fail_('UNAUTHENTICATED','Use the complete access code supplied by your admin.');
    const digest=hash(code).replace(/=+$/,'');
    const user=ctx.all_('Users').find((u:Row)=>{
      const candidate=String(u.codeHash||'').replace(/=+$/,'');
      return u.active&&!u.passwordHash&&candidate.length===digest.length&&crypto.timingSafeEqual(Buffer.from(candidate),Buffer.from(digest));
    });
    if(!user)ctx.fail_('UNAUTHENTICATED','This access code is invalid or disabled. Contact your admin.');
    const token=crypto.randomBytes(48).toString('base64url');
    put('Sessions',{id:hash(token),userId:user.id,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+12*3600000).toISOString()});
    ctx.audit_(user,'SIGN_IN',user.id,{});return {token};
  };
  ctx.install_=()=>{throw new Error('Use the authenticated setup CLI.');};
  const snapshot=ctx.snapshot_;
  ctx.snapshot_=(actor:Row)=>{
    const data=snapshot(actor);data.metrics.missingPdf=0;delete data.pdfFolderUrl;
    data.reportSchedule={...data.reportSchedule,enabled:process.env.DAILY_EMAIL_ENABLED==='true',provider:process.env.API_ROLE==='backend'?'Render via website scheduler':'Vercel',hour:8,minute:0,timeZone:'Asia/Kolkata'};
    data.storage={database:'MongoDB Atlas',pdf:'on-demand'};return data;
  };
  const assistant=ctx.assistant_;
  ctx.assistant_=(p:Row)=>{
    const result=assistant(p);result.answer=result.answer.replace(/\d+ missing PDFs need attention\./,'PDFs can be generated whenever required.');result.missingPdf=[];return result;
  };
  return {ctx,tables,changes,api:(action:string,payload:Row={},token='')=>{
    if(action==='reportCatalog'||action==='warehouseReport'){
      try{const actor=ctx.actor_(token);return {ok:true,data:clone(action==='reportCatalog'?reportCatalog(actor):warehouseReport(tables,actor,payload,ctx.Inventory_.balances_(ctx.all_('Lots'),ctx.all_('Challans'))))};}
      catch(e){const failure=e as {code?:string;message?:string};return {ok:false,error:{code:failure.code||'SERVER_ERROR',message:failure.code?failure.message:'The report could not finish. Narrow the filters and retry.'}};}
    }
    if(action==='updateLotPreparation'){
      try{return {ok:true,data:clone(ctx.Packing_.update_(ctx.actor_(token),payload))};}
      catch(e){const failure=e as {code?:string;message?:string};return {ok:false,error:{code:failure.code||'SERVER_ERROR',message:failure.code?failure.message:'The preparation update could not finish. Refresh and retry.'}};}
    }
    if(action==='pdf'){
      try{ctx.actor_(token);const row=ctx.readChallan_(payload.id);if(row.status==='DRAFT')return {ok:false,error:{code:'VALIDATION',message:'Issue this challan before generating its PDF.'}};return {ok:true,data:clone(row)};}
      catch{return {ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in again to download this challan.'}};}
    }
    return clone(ctx.api(action,payload,token));
  }};
}
