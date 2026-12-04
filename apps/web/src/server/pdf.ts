import PDFDocument from 'pdfkit';
import path from 'node:path';
import type {Row} from './domain';

/** Draws the approved layout directly. No PDF is written to disk, Drive or MongoDB. */
export async function makePdf(r:Row):Promise<Buffer>{
  const company=r.companySnapshot;if(!company?.name)throw new Error('Issued company snapshot is missing.');
  const doc=new PDFDocument({size:'A4',margins:{top:28,left:28,right:28,bottom:0},bufferPages:true,autoFirstPage:false,info:{Title:'Delivery Challan '+r.number,Author:company.name}});
  const chunks:Buffer[]=[];doc.on('data',chunk=>chunks.push(chunk));
  const result=new Promise<Buffer>((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
  const W=595.28,H=841.89,M=28,CW=W-2*M,teal='#007578',ink='#202b3a',muted='#536070',line='#dde2e8',light='#eff6f6',bottom=H-174;
  let y=0,page=0;
  const text=(s:unknown,x:number,top:number,width:number,size=9,bold=false,color=ink,align:'left'|'right'|'center'='left')=>{
    doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color);
    const value=String(s??'');const height=doc.heightOfString(value,{width,align,lineGap:3});
    doc.text(value,x,top,{width,align,lineGap:3});return height;
  };
  const rule=(top:number,x=M,width=CW,color=line,weight=.6)=>{doc.strokeColor(color).lineWidth(weight).moveTo(x,top).lineTo(x+width,top).stroke();};
  const money=(n:unknown,d=2)=>Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d});
  function newPage(){
    doc.addPage();page++;
    const first=page===1;
    if(first)doc.image(path.join(process.cwd(),'vendor/logo.png'),W-M-138,24,{width:138});
    text('Delivery Challan',M,first?69:29,360,first?26:17,true,teal);
    text('Challan No.: '+(r.number||'Draft'),M,first?111:58,CW,10.5,true);
    text('Date: '+String(r.date).split('-').reverse().join('-'),M,first?130:77,CW,9);
    rule(first?155:99);y=first?175:118;
  }
  const ensure=(height:number)=>{if(y+height>bottom)newPage();};
  newPage();
  if(r.status==='CANCELLED'){
    text('CANCELLED',M,y,CW,14,true,'#b42318');y+=22;
    y+=text(r.cancellationReason,M,y,CW,9,false,'#b42318')+16;
  }
  const c=r.consignee||{},s=r.shipping||{};
  text('Consignee Details:',M,y,CW/2-12,11,true,muted);text('Shipping Details:',M+CW/2+12,y,CW/2-12,11,true,muted);y+=25;
  const start=y;
  let ly=y,ry=y;
  ly+=text(c.name,M,ly,CW/2-15,12,true,teal)+9;
  for(const [label,value]of [['Address',c.address],['State',c.state],['Contact',c.contact],['GSTIN',c.gstin]])ly+=text(label+': '+(value||'-'),M,ly,CW/2-15)+5;
  for(const [label,value]of [['Delivery name',s.name],['Shipping address',s.address],['Location',s.location],['State',s.state],['Contact',s.contact]])ry+=text(label+': '+(value||'-'),M+CW/2+12,ry,CW/2-12)+5;
  y=Math.max(start,ly,ry)+22;
  const widths=[31,135,92,42,70,83,CW-453],headers=['S.No.','Commodity\n(Class)','Lot / Batch No.','Bags','Bag wt.\n(kg)','Quantity\n(Qtl)','Rate\n(Rs/Qtl)'];
  function tableHead(){
    ensure(40);doc.rect(M,y,CW,36).fill(light);let x=M;
    headers.forEach((h,i)=>{text(h,x+5,y+8,widths[i]-10,7.4,true,ink,i>=3?'right':'left');x+=widths[i];});y+=36;
  }
  tableHead();
  r.items.forEach((item:Row,index:number)=>{
    const values=[String(index+1),item.commodity+'\n'+item.seedClass,item.lot,String(item.bags),money(item.bagWeightKg),money(item.quantityQtl,3),item.rate==null?'':money(item.rate)];
    doc.font('Helvetica').fontSize(8);
    const height=Math.max(37,...values.map((value,i)=>doc.heightOfString(value,{width:widths[i]-10,lineGap:3})+20));
    if(y+height>bottom){newPage();tableHead();}
    let x=M;values.forEach((value,i)=>{text(value,x+5,y+10,widths[i]-10,8,false,ink,i>=3?'right':'left');x+=widths[i];});y+=height;rule(y);
  });
  if(y+35>bottom){newPage();tableHead();}
  doc.rect(M,y,CW,34).fill(light);
  text('Total Actual Dispatch',M+5,y+10,widths[0]+widths[1]+widths[2]-10,8.4,true,teal);
  let x=M+widths[0]+widths[1]+widths[2];
  text(r.totalBags,x+5,y+10,widths[3]-10,9,true,teal,'right');x+=widths[3]+widths[4];
  text(money(r.totalQtl,3),x+5,y+10,widths[5]-10,9,true,teal,'right');y+=58;
  const tr=r.transport||{},wb=r.weighbridge||{};
  const logistics=[['Transport name: '+(tr.name||'-'),'Driver name: '+(tr.driverName||'-')],['Vehicle number: '+(tr.vehicle||'-'),'Driver mobile: '+(tr.driverMobile||'-')],['Kanta name: '+(wb.kantaName||'-'),'Weighbridge slip no.: '+(wb.slipNumber||'-')]];
  doc.font('Helvetica').fontSize(9);
  const logisticHeight=Math.max(75,...logistics.map(fields=>fields.reduce((h,value)=>h+doc.heightOfString(value,{width:CW/3-20,lineGap:3})+10,14)));
  ensure(logisticHeight+34);text('Transport & Weighbridge Details:',M,y,CW,11,true,muted);y+=25;
  doc.strokeColor(line).lineWidth(.6).rect(M,y,CW,logisticHeight).stroke();
  logistics.forEach((fields,i)=>{const left=M+i*CW/3;let top=y+12;if(i)doc.moveTo(left,y).lineTo(left,y+logisticHeight).stroke();fields.forEach(value=>{top+=text(value,left+10,top,CW/3-20)+10;});});
  const count=doc.bufferedPageRange().count;
  for(let i=0;i<count;i++){
    doc.switchToPage(i);const signatureY=H-151;
    const signs=[['Prepared By',r.createdBy||''],['Received By / Date',''],['Authorised Partner','For '+company.name]];
    signs.forEach(([label,value],index)=>{const left=M+index*CW/3;rule(signatureY,left,CW/3-24);text(label,left,signatureY+11,CW/3-24,8.5,false,muted);text(value,left,signatureY+25,CW/3-24,8.5,false,muted);});
    rule(H-94,M,CW,teal,2);
    text(company.name,M,H-79,CW,11,true,teal,'center');
    text(company.address,M,H-62,CW,8,false,ink,'center');
    text('Mob: '+company.phone+' | Email: '+company.email,M,H-48,CW,8,false,ink,'center');
    text('Page '+(i+1)+' of '+count,M,H-23,CW,7,false,muted,'right');
  }
  doc.end();return result;
}
