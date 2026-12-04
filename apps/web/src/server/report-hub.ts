import type {Row,Tables} from './domain';

type Column={id:string;label:string;type:'text'|'number';sum?:boolean};
type Source='lots'|'lines'|'challans'|'billing'|'activity'|'consignees'|'products';
type Definition={id:string;title:string;category:string;source:Source;description:string;roles?:string[];group?:string;columns?:string[]};
const c=(id:string,label:string,type:'text'|'number'='text',sum=false):Column=>({id,label,type,sum});
const quantities=[c('target','Target bags','number',true),c('labels','Labels printed','number',true),c('bagsPrinted','Bags printed','number',true),c('packed','Bags packed','number',true),c('dispatched','Bags dispatched','number',true),c('packedStock','Packed not dispatched','number',true),c('ready','Ready for dispatch','number',true),c('tags','Tags received','number',true),c('tagsRemaining','Tags remaining','number',true),c('tagGap','Packed bags without tags','number',true),c('labelsPending','Labels pending','number',true),c('bagsPending','Bags printing pending','number',true),c('packingPending','Bags to pack','number',true)];
const schemas:Record<Source,Column[]>={
  lots:[c('lot','Lot number'),c('commodity','Commodity'),c('seedClass','Class'),c('bagWeight','Bag weight (kg)','number'),c('expectedTags','Expected tags','number',true),...quantities,c('opening','Opening quantities'),c('status','Lot status'),c('stage','Process stage'),c('hold','On hold'),c('tagsDate','Tag receipt date'),c('tagReference','Tag reference'),c('updated','Updated at (IST)'),c('reason','Review reason')],
  lines:[c('number','Challan number'),c('date','Report date'),c('printedDate','Challan date'),c('issuedDate','Actual issue date (IST)'),c('season','Season'),c('fy','Financial year'),c('consignee','Consignee'),c('commodity','Commodity'),c('seedClass','Class'),c('lot','Lot number'),c('bags','Bags','number',true),c('bagWeight','Bag weight (kg)','number'),c('kg','Net weight (kg)','number',true),c('qtl','Quantity (Qtl)','number',true),c('nominalKg','Nominal weight (kg)','number',true),c('varianceKg','Recorded weight variance (kg)','number',true),c('actualRecorded','Actual weight recorded'),c('vehicle','Vehicle'),c('transport','Transport'),c('delivery','Delivery location'),c('preparedBy','Prepared by'),c('status','Challan status')],
  challans:[c('number','Challan number'),c('date','Report date'),c('printedDate','Challan date'),c('issuedDate','Actual issue date (IST)'),c('cancelledDate','Cancellation date (IST)'),c('season','Season'),c('fy','Financial year'),c('consignee','Consignee'),c('bags','Bags','number',true),c('kg','Net weight (kg)','number',true),c('qtl','Quantity (Qtl)','number',true),c('vehicle','Vehicle'),c('transport','Transport'),c('delivery','Delivery location'),c('preparedBy','Prepared by'),c('status','Challan status'),c('reason','Cancellation reason')],
  billing:[],
  activity:[c('date','Activity date (IST)'),c('at','Activity at (IST)'),c('actor','Recorded by'),c('action','Action'),c('target','Record ID'),c('reason','Reason'),c('beforeLabels','Labels before','number'),c('afterLabels','Labels after','number'),c('beforeBags','Printed bags before','number'),c('afterBags','Printed bags after','number'),c('beforePacked','Packed before','number'),c('afterPacked','Packed after','number')],
  consignees:[c('name','Consignee'),c('gstin','GSTIN'),c('address','Billing address'),c('state','State'),c('contact','Contact'),c('status','Status')],
  products:[c('commodity','Commodity'),c('seedClass','Class'),c('status','Status')]
};
schemas.billing=[...schemas.challans,c('billingStatus','Billing status'),c('invoice','Invoice number'),c('invoiceDate','Invoice date'),c('ageDays','Days since issue','number'),c('ageBand','Age band'),c('billingReason','Invoice review reason')];
const financial=['admin','accountant'],managers=['admin','supervisor'];
const defs:Definition[]=[
  {id:'lot-register',title:'Complete lot register',category:'Lots & stock',source:'lots',description:'Every lot with current printing, packing, tags and stock balances.'},
  {id:'packed-stock',title:'Packed but not dispatched',category:'Lots & stock',source:'lots',description:'Recorded packed stock still in the warehouse, including held lots and pending tags.',columns:['lot','commodity','bagWeight','packed','dispatched','packedStock','ready','tagsRemaining','hold','reason']},
  {id:'ready-stock',title:'Ready for dispatch',category:'Lots & stock',source:'lots',description:'Active lots with both received tag cover and remaining packed stock.'},
  {id:'packed-tags',title:'Packed stock waiting for tags',category:'Lots & stock',source:'lots',description:'Packed bags exceeding remaining received tags; held stock is identified separately.'},
  {id:'label-printing',title:'Labels printing progress',category:'Printing & packing',source:'lots',description:'Labels completed and pending for every lot.',columns:['lot','commodity','target','labels','labelsPending','packed','opening','stage','updated']},
  {id:'bag-printing',title:'Bags printing progress',category:'Printing & packing',source:'lots',description:'Lot-specific bags printed and still to print.',columns:['lot','commodity','target','bagsPrinted','bagsPending','packed','opening','stage','updated']},
  {id:'packing-pending',title:'Packing balance',category:'Printing & packing',source:'lots',description:'Unpacked planned bags, with printing readiness and unknown quantities visible.'},
  {id:'tags-register',title:'Departmental tag register',category:'Tags',source:'lots',description:'Expected and received tags, receipt references and remaining cover.',columns:['lot','commodity','expectedTags','tags','tagsRemaining','tagGap','tagsDate','tagReference','status']},
  {id:'tags-pending',title:'Tags not yet received',category:'Tags',source:'lots',description:'Expected lots without a confirmed full-lot departmental tag receipt.'},
  {id:'held-lots',title:'Lots on hold',category:'Exceptions',source:'lots',description:'Held lots and their recorded stock balances.'},
  {id:'stock-exceptions',title:'Stock and preparation exceptions',category:'Exceptions',source:'lots',description:'Missing opening quantities, held lots, balance conflicts and packed stock lacking tags.'},
  {id:'completed-lots',title:'Exhausted lot stock',category:'Lots & stock',source:'lots',description:'Lots whose current received and packed balances have been fully dispatched.'},
  {id:'dispatch-register',title:'Dispatch item register',category:'Dispatch',source:'lines',description:'Every item line on currently issued challans.'},
  {id:'daily-dispatch',title:'Date-wise dispatch',category:'Dispatch',source:'lines',group:'date',description:'Dispatch bags and weight grouped by the selected report date.'},
  {id:'commodity-dispatch',title:'Commodity-wise dispatch',category:'Dispatch',source:'lines',group:'commodity',description:'Dispatched bags and weight by commodity.'},
  {id:'lot-dispatch',title:'Lot-wise dispatch',category:'Dispatch',source:'lines',group:'lot',description:'Lot totals retain commodity, class and bag weight identity.'},
  {id:'consignee-dispatch',title:'Consignee-wise dispatch',category:'Dispatch',source:'lines',group:'consignee',description:'Dispatched quantities by consignee.'},
  {id:'transport-dispatch',title:'Transport-wise dispatch',category:'Dispatch',source:'lines',group:'transport',description:'Dispatched quantities by transport.'},
  {id:'vehicle-dispatch',title:'Vehicle-wise dispatch',category:'Dispatch',source:'lines',group:'vehicle',description:'Dispatched quantities by vehicle number.'},
  {id:'weight-variance',title:'Dispatch weight variance',category:'Dispatch',source:'lines',description:'Recorded actual net weight compared with bags multiplied by fixed bag weight.',columns:['number','date','consignee','commodity','lot','bags','bagWeight','nominalKg','kg','varianceKg','actualRecorded']},
  {id:'challan-register',title:'All challans',category:'Dispatch',source:'challans',description:'Issued, draft and cancelled challans; drafts have no issued number.'},
  {id:'cancelled-challans',title:'Cancelled challans',category:'Dispatch',source:'challans',description:'Cancelled challans and recorded cancellation reasons.'},
  {id:'pending-invoices',title:'Pending invoices',category:'Billing',source:'billing',roles:financial,description:'Issued challans with no recorded invoice; original BUSY workbook remains in Billing & daily email.'},
  {id:'invoice-register',title:'Invoice and verification register',category:'Billing',source:'billing',roles:financial,description:'Recorded invoice references and BUSY verification status.'},
  {id:'invoice-exceptions',title:'Invoice exceptions',category:'Billing',source:'billing',roles:financial,description:'Conflicts, including cancelled challans with invoice conflicts, and manual invoice entries needing verification.',columns:['number','date','consignee','status','billingStatus','invoice','invoiceDate','billingReason','bags','qtl']},
  {id:'billing-ageing',title:'Unverified billing ageing',category:'Billing',source:'billing',roles:financial,group:'ageBand',description:'Unverified issued challans grouped by days since issue; no payment or receivable amount is assumed.'},
  {id:'lot-activity',title:'Lot preparation activity',category:'Activity',source:'activity',roles:managers,description:'Dated lot audit events with recorded before/after quantities.'},
  {id:'activity-log',title:'Business activity log',category:'Activity',source:'activity',roles:['admin'],description:'Audit timestamps, actions and reasons. Credentials and raw audit payloads are excluded.'},
  {id:'consignee-master',title:'Consignee master list',category:'Master lists',source:'consignees',roles:financial,description:'Saved billing details and active status.'},
  {id:'product-master',title:'Product master list',category:'Master lists',source:'products',roles:financial,description:'Saved commodities, classes and active status.'}
];
function fail(code:string,message:string):never{throw Object.assign(new Error(message),{code});}
function text(v:any){return String(v??'').trim();}
const norm=(v:any)=>text(v).replace(/\s+/g,' ').toUpperCase();
const includes=(v:any,q:any)=>!text(q)||norm(v).includes(norm(q));
const num=(v:any)=>Number.isFinite(Number(v))?Number(v):0;
const round=(v:number)=>Math.round((v+Number.EPSILON)*100000)/100000;
function day(value:any){if(!value)return '';const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);}
function timestamp(value:any){if(!value)return '';const d=new Date(value);return Number.isFinite(d.getTime())?day(d)+' '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d):'';}
function allowed(actor:Row,d:Definition){return ['admin','supervisor','dispatcher','accountant'].includes(actor.role)&&(!d.roles||d.roles.includes(actor.role));}
const defaultCols=(d:Definition)=>d.columns||({lots:['lot','commodity','bagWeight','target','labels','bagsPrinted','tags','packed','dispatched','packedStock','ready','stage'],lines:['number','date','consignee','commodity','lot','bags','bagWeight','kg','qtl','vehicle','transport'],challans:['number','date','consignee','bags','kg','qtl','status','vehicle'],billing:['number','date','consignee','bags','qtl','billingStatus','invoice','invoiceDate','ageDays'],activity:['at','actor','action','target','reason','beforeLabels','afterLabels','beforeBags','afterBags','beforePacked','afterPacked'],consignees:['name','gstin','address','state','contact','status'],products:['commodity','seedClass','status']})[d.source];
function groups(source:Source){return source==='lots'?['detail','commodity','seedClass','stage','status']:source==='lines'?['detail','date','commodity','lot','consignee','transport','vehicle']:source==='challans'?['detail','date','consignee','transport','vehicle','status']:source==='billing'?['detail','date','consignee','billingStatus','ageBand']:source==='activity'?['detail','date','actor','action']:['detail','status'];}
export function reportCatalog(actor:Row){
  if(!['admin','supervisor','dispatcher','accountant'].includes(actor.role))fail('FORBIDDEN','Your role cannot access reports.');
  const reports=defs.filter(d=>allowed(actor,d)).map(d=>({...d,dated:['lines','challans','billing','activity'].includes(d.source),defaultColumns:defaultCols(d),groups:groups(d.source)}));
  return {reports,schemas,maximumRows:5000};
}
function stage(l:Row){const p=l.preparation,t=l.packingTargetBags;if(l.preparationNeedsOpening||!p)return 'Expected lot';if(!p.labelPrintingStartedAt&&!p.bagPrintingStartedAt&&!p.printedLabels&&!p.printedBags&&!p.packedBags)return 'Expected lot';if(p.printedLabels<t)return 'Printing labels';if(p.printedBags<t)return 'Printing bags';if(!l.tagsReceived||l.tagRemainingBags===0&&l.status!=='EXHAUSTED')return 'Departmental tags';return p.packedBags<t?'Bags packed':'Dispatch';}
function lotRows(lots:Row[]){
  return lots.map(l=>{const p=l.preparation,known=!l.preparationNeedsOpening,target=num(l.packingTargetBags||l.expectedTags),reasons=[];
    if(!known)reasons.push('Opening quantities not recorded');if(l.active===false)reasons.push('Lot on hold');if(l.overdrawnBags||l.packedOverdrawnBags)reasons.push('Dispatched quantity exceeds recorded stock or tags');
    const gap=known?Math.max(0,num(l.packedRemainingBags)-num(l.tagRemainingBags)):null;if(gap)reasons.push('Packed bags need departmental tag cover');
    return {id:l.id,lot:l.lotNo,commodity:l.commodity,seedClass:l.seedClass,bagWeight:num(l.bagWeightKg),expectedTags:num(l.expectedTags),target,labels:known?num(p.printedLabels):null,bagsPrinted:known?num(p.printedBags):null,packed:known?num(p.packedBags):null,dispatched:num(l.dispatchedBags),packedStock:known?num(l.packedRemainingBags):null,ready:known?(l.status==='AVAILABLE'?num(l.remainingBags):0):null,tags:num(l.tagsReceived),tagsRemaining:num(l.tagRemainingBags),tagGap:gap,labelsPending:known?Math.max(0,target-num(p.printedLabels)):null,bagsPending:known?Math.max(0,target-num(p.printedBags)):null,packingPending:known?Math.max(0,target-num(p.packedBags)):null,opening:known?'Recorded':'Not recorded',status:l.status,stage:stage(l),hold:l.active===false?'Yes':'No',tagsDate:l.receiptDate||'',tagReference:l.receiptReference||'',updated:timestamp(l.updatedAt),reason:reasons.join('; ')};
  });
}
function challanRows(challans:Row[],basis:string,asOf:string){
  return challans.map(x=>{const age=x.issuedAt?Math.max(0,Math.floor((Date.parse(asOf)-Date.parse(day(x.issuedAt)))/86400000)):null;
    return {id:x.id,number:x.number||'Draft',date:basis==='printed'?x.date||'':basis==='cancelled'?day(x.cancelledAt):day(x.issuedAt),printedDate:x.date||'',issuedDate:day(x.issuedAt),cancelledDate:day(x.cancelledAt),season:x.season||'',fy:x.fy||'',consignee:x.consignee?.name||'',bags:num(x.totalBags),kg:num(x.totalKg),qtl:round(num(x.totalKg)/100),vehicle:x.transport?.vehicle||'',transport:x.transport?.name||'',delivery:x.shipping?.location||'',preparedBy:x.createdBy||'',status:x.status,reason:x.cancelReason||x.cancellationReason||'',billingStatus:x.billingStatus||'',invoice:x.invoiceNumber||'',invoiceDate:x.invoiceDate||'',ageDays:age,ageBand:age===null?'No issue date':age<=1?'0-1 days':age<=3?'2-3 days':age<=7?'4-7 days':age<=15?'8-15 days':age<=30?'16-30 days':'31+ days',billingReason:x.billingConflict||'',_items:x.items||[]};
  });
}
function validate(p:Row,dated:boolean){
  const f={dateFrom:text(p.dateFrom),dateTo:text(p.dateTo),dateBasis:text(p.dateBasis)||'issued',season:text(p.season),fy:text(p.fy),serialFrom:text(p.serialFrom),serialTo:text(p.serialTo),query:text(p.query),commodity:text(p.commodity),lot:text(p.lot),consignee:text(p.consignee),transport:text(p.transport),status:text(p.status),billingStatus:text(p.billingStatus)};
  for(const value of [f.dateFrom,f.dateTo])if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))fail('VALIDATION','Enter valid report dates.');
  if(f.dateFrom&&f.dateTo&&f.dateFrom>f.dateTo)fail('VALIDATION','Start date must not exceed end date.');
  if(!dated&&(f.dateFrom||f.dateTo||f.season||f.fy||f.serialFrom||f.serialTo))fail('VALIDATION','This is a current snapshot report. Date and challan-series filters apply to dispatch reports, not historical stock balances.');
  if(!['issued','printed','cancelled'].includes(f.dateBasis))fail('VALIDATION','Choose an actual issue, printed challan or cancellation date basis.');
  if(f.season&&!['RABI','KHARIF','ZAID'].includes(f.season))fail('VALIDATION','Choose a valid season.');
  if(f.fy&&!/^\d{4}-\d{2}$/.test(f.fy))fail('VALIDATION','Use financial year 2026-27.');
  if(f.fy&&Number(f.fy.slice(-2))!==(Number(f.fy.slice(0,4))+1)%100)fail('VALIDATION','Financial year must end in the following year.');
  if((f.serialFrom||f.serialTo)&&(!f.season||!f.fy))fail('VALIDATION','Select season and financial year for challan number ranges.');
  for(const value of [f.serialFrom,f.serialTo])if(value&&(!/^\d{1,9}$/.test(value)||Number(value)<1))fail('VALIDATION','Challan serials start at 0001.');
  if(f.serialFrom&&f.serialTo&&Number(f.serialFrom)>Number(f.serialTo))fail('VALIDATION','Starting challan serial must not exceed the ending serial.');
  return f;
}
export function warehouseReport(tables:Tables,actor:Row,p:Row,lots:Row[]){
  const d=defs.find(d=>d.id===p.report);if(!d)fail('VALIDATION','Choose a report from the report centre.');if(!allowed(actor,d))fail('FORBIDDEN','Your role cannot access this report.');
  const dated=['lines','challans','billing','activity'].includes(d.source),f=validate({...p,dateBasis:p.dateBasis||(d.id==='cancelled-challans'?'cancelled':d.id==='challan-register'?'printed':'issued')},dated),asOf=new Date().toISOString(),today=day(asOf);
  if(['challans','billing'].includes(d.source)&&(f.lot||f.commodity))fail('VALIDATION','Use Dispatch item register for lot or commodity quantity filters.');
  if(d.source==='activity'&&(f.season||f.fy||f.serialFrom||f.serialTo))fail('VALIDATION','Activity reports use event dates, not challan series.');
  let rows:Row[]=[];
  if(d.source==='lots'){
    rows=lotRows(lots).filter(r=>d.id==='packed-stock'?num(r.packedStock)>0:d.id==='ready-stock'?num(r.ready)>0:d.id==='packed-tags'?num(r.tagGap)>0:d.id==='packing-pending'?r.packingPending===null||r.packingPending>0:d.id==='tags-pending'?r.tags===0:d.id==='held-lots'?r.hold==='Yes':d.id==='stock-exceptions'?!!r.reason:d.id==='completed-lots'?r.status==='EXHAUSTED':true);
  }else if(['lines','challans','billing'].includes(d.source)){
    let source=(tables.Challans||[]).filter(x=>d.id==='challan-register'?true:d.id==='cancelled-challans'?x.status==='CANCELLED':d.id==='invoice-exceptions'?x.status!=='DRAFT':x.status==='ISSUED');
    if(d.id==='pending-invoices')source=source.filter(x=>x.billingStatus==='Pending'&&!x.invoiceNumber);
    if(d.id==='invoice-exceptions')source=source.filter(x=>x.billingStatus==='Conflict'||x.status==='ISSUED'&&x.billingStatus!=='Verified'&&(x.invoiceNumber||x.billingStatus!=='Pending'));
    if(d.id==='billing-ageing')source=source.filter(x=>x.billingStatus!=='Verified');
    rows=challanRows(source,f.dateBasis,today);
    if(d.source==='lines')rows=rows.flatMap(r=>r._items.map((i:Row)=>{const actual=i.actualKg!==''&&i.actualKg!==undefined&&i.actualKg!==null,nominal=num(i.bags)*num(i.bagWeightKg),kg=num(i.quantityKg??(actual?i.actualKg:nominal));return {...r,commodity:i.commodity||'',seedClass:i.seedClass||'',lot:i.lot||'',bags:num(i.bags),bagWeight:num(i.bagWeightKg),kg,qtl:round(kg/100),nominalKg:round(nominal),varianceKg:actual?round(kg-nominal):null,actualRecorded:actual?'Yes':'No'};}));
  }else if(d.source==='activity'){
    rows=(tables.Audit||[]).filter(x=>d.id!=='lot-activity'||/^LOT/.test(x.action)).map(x=>({date:day(x.at),at:timestamp(x.at),actor:x.actor||'',action:x.action||'',target:x.target||'',reason:text(x.detail?.reason),beforeLabels:x.detail?.before?.printedLabels??null,afterLabels:x.detail?.after?.printedLabels??null,beforeBags:x.detail?.before?.printedBags??null,afterBags:x.detail?.after?.printedBags??null,beforePacked:x.detail?.before?.packedBags??null,afterPacked:x.detail?.after?.packedBags??null}));
  }else if(d.source==='consignees')rows=(tables.Consignees||[]).map(x=>({name:x.name||'',gstin:x.gstin||'',address:x.address||'',state:x.state||'',contact:x.contact||'',status:x.active===false?'Inactive':'Active'}));
  else rows=(tables.Products||[]).map(x=>({commodity:x.name||'',seedClass:x.seedClass||'',status:x.active===false?'Inactive':'Active'}));
  rows=rows.filter(r=>{const serial=Number(String(r.number||'').split('/').pop());return (!f.dateFrom||!!r.date&&r.date>=f.dateFrom)&&(!f.dateTo||!!r.date&&r.date<=f.dateTo)&&(!f.season||r.season===f.season)&&(!f.fy||r.fy===f.fy)&&(!f.serialFrom||serial>=Number(f.serialFrom))&&(!f.serialTo||serial<=Number(f.serialTo))&&includes(r.commodity,f.commodity)&&includes(r.lot,f.lot)&&includes(r.consignee??r.name,f.consignee)&&includes(r.transport,f.transport)&&(!f.status||r.status===f.status)&&(!f.billingStatus||r.billingStatus===f.billingStatus)&&includes(Object.entries(r).filter(([key])=>!key.startsWith('_')).map(([,v])=>v??'').join(' '),f.query);});
  rows.sort((a,b)=>text(a.date||a.lot||a.name||a.commodity||a.at).localeCompare(text(b.date||b.lot||b.name||b.commodity||b.at))||text(a.number).localeCompare(text(b.number),undefined,{numeric:true}));
  if(rows.length>5000)fail('LIMIT','More than 5,000 rows match. Narrow the filters before previewing or exporting.');
  const available=schemas[d.source],selected=p.columns===undefined?defaultCols(d):p.columns;
  if(!Array.isArray(selected)||!selected.length||selected.length>available.length||new Set(selected).size!==selected.length||selected.some(key=>!available.some(c=>c.id===key)))fail('VALIDATION','Choose at least one valid report column.');
  const columns=selected.map((key:string)=>available.find(c=>c.id===key)!);
  const group=text(p.groupBy)||d.group||'detail';if(!groups(d.source).includes(group))fail('VALIDATION','Choose a supported grouping for this report.');
  const sum=(key:string,input=rows)=>{const values=input.map(r=>r[key]).filter(x=>typeof x==='number');return values.length?round(values.reduce((a,b)=>a+b,0)):null;};
  const details=rows.map(r=>columns.map(c=>r[c.id]??'')),headers=columns.map(c=>c.label);
  let outputColumns=columns,outputRows=details;
  if(group!=='detail'){
    const grouped=new Map<string,Row[]>();
    rows.forEach(r=>{const identity=group==='lot'?[r.lot,r.commodity,r.seedClass,r.bagWeight]:[r[group]??'Not recorded'];const key=JSON.stringify(identity);grouped.set(key,[...(grouped.get(key)||[]),r]);});
    const measures=columns.filter(c=>c.sum),groupLabel=available.find(c=>c.id===group)?.label||group;
    outputColumns=[c(group,groupLabel),...(group==='lot'?[c('commodity','Commodity'),c('seedClass','Class'),c('bagWeight','Bag weight (kg)','number')]:[]),c('records','Records','number'),...measures];
    outputRows=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,list])=>[...JSON.parse(key),list.length,...measures.map(c=>sum(c.id,list)??'')]);
  }
  const summary=d.source==='lots'?{Lots:rows.length,'Packed not dispatched':rows.length?sum('packedStock'):0,'Ready bags':rows.length?sum('ready'):0,'Opening quantities needed':rows.filter(r=>r.opening==='Not recorded').length}:['lines','challans','billing'].includes(d.source)?{Records:rows.length,Bags:sum('bags')??0,'Quantity (Qtl)':sum('qtl')??0}:{Records:rows.length};
  const info=[['Field','Value'],['Report',d.title],['Generated at (IST)',timestamp(asOf)],['Scope',dated?(d.source==='activity'?'Audit event date (IST)':f.dateBasis==='issued'?'Actual issue date (IST)':f.dateBasis==='cancelled'?'Cancellation date (IST)':'Printed challan date'):'Current recorded snapshot; not a historical stock valuation'],['Matching detail rows',rows.length],['Grouping',group],...Object.entries(f).filter(([,v])=>v).map(([k,v])=>[k,v]),['Unknown quantities','Blank cells mean not recorded. They are excluded from totals.'],['Stock rule','Packed not dispatched is summed per lot; pending tags and held stock are included. Ready bags require received tags and an active, valid balance.'],['Dispatch rule','Dispatch datasets exclude drafts and cancelled challans except explicitly named registers. No payment, receivable or tax amount is assumed.']];
  const sheets:Array<{name:string;rows:any[][];widths:number[]}>=[{name:'Report',rows:[outputColumns.map(c=>c.label),...outputRows],widths:[]}];
  if(group!=='detail')sheets.push({name:'Details',rows:[headers,...details],widths:[]});
  sheets.push({name:'Report Info',rows:info,widths:[32,100]});
  const result={report:d.id,title:d.title,asOf,filters:f,groupBy:group,columns:outputColumns,rows:outputRows.slice(0,100),rowCount:outputRows.length,detailCount:rows.length,summary,fileName:d.id+'-'+today+'.xlsx',sheets};
  if(Buffer.byteLength(JSON.stringify(result),'utf8')>4_000_000)fail('LIMIT','This export is too large. Narrow the filters or choose fewer columns.');
  return result;
}
