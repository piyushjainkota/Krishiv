import crypto from 'node:crypto';
import {TABLES,OWNER,type Row,type Tables} from './domain';
export function prepareMigration(raw:unknown){
  const source=(raw as {tables?:Tables})?.tables;if(!source||typeof source!=='object')throw new Error('Expected a canonical export with a tables object.');
  const errors:string[]=[],warnings:string[]=[],tables:Tables={};
  for(const table of TABLES){
    if(!Array.isArray(source[table])){errors.push('Missing table '+table);continue;}
    const seen=new Set<string>();
    tables[table]=source[table].map((input:Row)=>{
      const row=structuredClone(input);
      if(typeof row.id!=='string'||!row.id||seen.has(row.id))errors.push(table+': missing or duplicate record ID');
      seen.add(row.id);delete row._id;
      if(table==='Challans')for(const field of ['pdfFileId','pdfUrl','pdfGeneratedAt','pdfLayoutVersion'])delete row[field];
      if(table==='Lots')row.identityKey=String(row.commodity).trim().replace(/\s+/g,' ').toUpperCase()+'|'+String(row.lotNo).trim().replace(/\s+/g,' ').toUpperCase();
      return row;
    });
  }
  if(errors.length)throw new Error(errors.join('\n'));
  const settings=tables.Settings.find(r=>r.id==='workspace'),owner=tables.Users.find(r=>r.id==='owner');
  if(!settings||!['RABI','KHARIF','ZAID'].includes(settings.season)||!/^20\d\d-\d\d$/.test(settings.fy))errors.push('Missing or invalid active series.');
  if(!owner||owner.email?.toLowerCase()!==OWNER||owner.role!=='admin'||owner.active!==true)errors.push('Business owner identity does not match.');
  const issued=new Map<string,Row>(),max=new Map<string,number>();
  for(const row of tables.Challans){
    if(!['DRAFT','ISSUED','CANCELLED'].includes(row.status))errors.push('Invalid challan status '+row.id);
    if(row.status==='DRAFT'){if(row.number)errors.push('Draft has an issued number '+row.id);continue;}
    const match=/^(RABI|KHARIF|ZAID)\/(20\d{2}-\d{2})\/(\d{4,})$/.exec(row.number||'');
    if(!match||row.season!==match[1]||row.fy!==match[2]){errors.push('Invalid challan number '+row.id);continue;}
    if(issued.has(row.number))errors.push('Duplicate challan number '+row.number);issued.set(row.number,row);
    const series=match[1]+'/'+match[2];max.set(series,Math.max(max.get(series)||0,Number(match[3])));
    if(!row.companySnapshot?.name)errors.push('Company snapshot missing for '+row.number);
    if(!Array.isArray(row.items)||!row.items.length)errors.push('Items missing for '+row.number);
    else{
      const bags=row.items.reduce((s:number,i:Row)=>s+Number(i.bags),0),kg=row.items.reduce((s:number,i:Row)=>s+Number(i.quantityKg),0);
      if(bags!==row.totalBags||Math.abs(kg-row.totalKg)>.001||Math.abs(kg/100-row.totalQtl)>.00001)errors.push('Quantity totals disagree for '+row.number);
    }
  }
  for(const reservation of tables.SerialReservations){
    max.set(reservation.series,Math.max(max.get(reservation.series)||0,reservation.serial));
    const row=tables.Challans.find(c=>c.id===reservation.challanId);
    if(!row)errors.push('Reservation references a missing challan '+reservation.id);
    else if(row.status!=='DRAFT'&&row.number!==reservation.id)errors.push('Reservation disagrees with challan '+reservation.id);
    if(reservation.status==='RESERVED')warnings.push('Unfinished reservation retained: '+reservation.id);
  }
  for(const [series,last]of max){if(Number(tables.Counters.find(r=>r.id===series)?.lastSerial||0)<last)errors.push('Counter behind existing reservations/challans: '+series);}
  const invoices=new Map<string,string>();
  for(const row of tables.Challans)if(row.invoiceNumber&&row.status!=='DRAFT'){if(invoices.has(row.invoiceNumber)&&invoices.get(row.invoiceNumber)!==row.id)warnings.push('Existing invoice conflict: '+row.invoiceNumber);invoices.set(row.invoiceNumber,row.id);}
  if(errors.length)throw new Error(errors.join('\n'));
  // Require fresh sign-in after a host change. Staff code hashes and roles are retained exactly.
  tables.Sessions=[];
  const counts=Object.fromEntries(TABLES.map(t=>[t,tables[t].length]));
  const sha256=crypto.createHash('sha256').update(JSON.stringify(tables)).digest('hex');
  return {tables,counts,sha256,warnings,activeSeries:settings!.season+'/'+settings!.fy,maxSerials:Object.fromEntries(max)};
}
