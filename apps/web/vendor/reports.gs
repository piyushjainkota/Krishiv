/* Reports use canonical challans, never a paged browser snapshot. */
var Reports_ = (function () {
  function access(actor) { role_(actor,['admin','accountant']); }
  function indiaDate(d) { return Utilities.formatDate(d,'Asia/Kolkata','yyyy-MM-dd'); }
  function dayBefore(d) { return indiaDate(new Date(d.getTime()-86400000)); }
  function totals(rows) { return {challans:rows.length,bags:rows.reduce(function(s,c){return s+Number(c.totalBags||0);},0),kg:round_(rows.reduce(function(s,c){return s+Number(c.totalKg||0);},0),3),qtl:round_(rows.reduce(function(s,c){return s+Number(c.totalKg||0);},0)/100,5)}; }
  function ordered(rows) { return rows.sort(function(a,b){return a.date.localeCompare(b.date)||a.number.localeCompare(b.number,undefined,{numeric:true});}); }
  function filters(p) {
    var f={dateFrom:clean_(p.dateFrom,10),dateTo:clean_(p.dateTo,10),season:clean_(p.season,10),fy:clean_(p.fy,7),serialFrom:clean_(p.serialFrom,20),serialTo:clean_(p.serialTo,20)};
    ['dateFrom','dateTo'].forEach(function(k){if(f[k]&&!validDate_(f[k]))fail_('VALIDATION','Enter valid report dates.');});
    if(f.dateFrom&&f.dateTo&&f.dateFrom>f.dateTo)fail_('VALIDATION','Start date must be before the end date.');
    if(f.season&&SEASONS_.indexOf(f.season)<0)fail_('VALIDATION','Choose a valid season.');
    if(f.fy)validSeries_(f.season||'RABI',f.fy);
    ['serialFrom','serialTo'].forEach(function(k){if(f[k]&&!/^[0-9]{1,9}$/.test(f[k]))fail_('VALIDATION','Use positive serial numbers such as 0001.');if(f[k]&&Number(f[k])<1)fail_('VALIDATION','Serial numbers start at 0001.');});
    if((f.serialFrom||f.serialTo)&&(!f.season||!f.fy))fail_('VALIDATION','Select both season and financial year for a challan number range.');
    if(f.serialFrom&&f.serialTo&&Number(f.serialFrom)>Number(f.serialTo))fail_('VALIDATION','Starting challan number must not exceed the ending number.');
    return f;
  }
  function matches(c,f) { var serial=Number(String(c.number||'').split('/').pop());return (!f.dateFrom||c.date>=f.dateFrom)&&(!f.dateTo||c.date<=f.dateTo)&&(!f.season||c.season===f.season)&&(!f.fy||c.fy===f.fy)&&(!f.serialFrom||serial>=Number(f.serialFrom))&&(!f.serialTo||serial<=Number(f.serialTo)); }
  var challanHead=['Challan No.','Challan Date','Consignee','GSTIN','Billing Address','Contact','Shipping Name','Shipping Address','Delivery Location','Total Bags','Net Weight (kg)','Quantity (Qtl)','Vehicle No.','Transport','Driver Name','Driver Mobile','Kanta Name','Weighbridge Slip No.','Issued At (IST)','Prepared By'];
  var itemHead=['Challan No.','Challan Date','Consignee','Commodity','Class','Lot No.','Bags','Bag Weight (kg)','Net Weight (kg)','Quantity (Qtl)','Rate (Rs/Qtl)'];
  function challanRow(c) { var a=c.consignee||{},s=c.shipping||{},t=c.transport||{},w=c.weighbridge||{};return [c.number,c.date,a.name||'',a.gstin||'',a.address||'',a.contact||'',s.name||'',s.address||'',s.location||'',c.totalBags,c.totalKg,c.totalQtl,t.vehicle||'',t.name||'',t.driverName||'',t.driverMobile||'',w.kantaName||'',w.slipNumber||'',c.issuedAt?Utilities.formatDate(new Date(c.issuedAt),'Asia/Kolkata','yyyy-MM-dd HH:mm:ss'):'',c.createdBy||'']; }
  function itemRows(rows) { var result=[itemHead];rows.forEach(function(c){(c.items||[]).forEach(function(i){result.push([c.number,c.date,(c.consignee||{}).name||'',i.commodity,i.seedClass,i.lot,i.bags,i.bagWeightKg,i.quantityKg,i.quantityQtl,i.rate===null||i.rate===undefined?'':i.rate]);});});return result; }
  function sheet(name,rows,widths) { return {name:name,rows:rows,widths:widths||[]}; }
  function brief(c) { return {id:c.id,number:c.number,date:c.date,consignee:(c.consignee||{}).name,bags:c.totalBags,qtl:c.totalQtl,billingStatus:c.billingStatus,invoiceNumber:c.invoiceNumber||''}; }
  function pending(actor,p) {
    access(actor);var f=filters(p),selected=ordered(all_('Challans').filter(function(c){return c.status!=='DRAFT'&&matches(c,f);}));
    var rows=selected.filter(function(c){return c.status==='ISSUED'&&c.billingStatus==='Pending'&&!c.invoiceNumber;});
    var exceptions=selected.filter(function(c){return c.billingStatus==='Conflict'||(c.status==='ISSUED'&&c.billingStatus!=='Verified'&&(c.invoiceNumber||c.billingStatus!=='Pending'));});
    var sum=totals(rows),asOf=now_(),info=[['Report','Pending invoices for preparation in BUSY'],['Generated At (IST)',Utilities.formatDate(new Date(asOf),'Asia/Kolkata','yyyy-MM-dd HH:mm:ss')],['Date basis','Printed challan date; inclusive range'],['Date from',f.dateFrom||'All'],['Date to',f.dateTo||'All'],['Season',f.season||'All'],['Financial year',f.fy||'All'],['Serial from',f.serialFrom||'All'],['Serial to',f.serialTo||'All'],['Pending challans',sum.challans],['Bags',sum.bags],['Quantity (Qtl)',sum.qtl],['Invoice exceptions',exceptions.length],['Use','Prepare invoices only from Pending Challans. Check Invoice Exceptions separately to avoid duplicate bills.'],['Source',database_().getUrl()]];
    return {filters:f,asOf:asOf,summary:sum,exceptionCount:exceptions.length,rows:rows.slice(0,100).map(brief),fileName:'Pending-Invoices-'+indiaDate(new Date())+'.xlsx',sheets:[sheet('Pending Challans',[challanHead].concat(rows.map(challanRow)),[29,15,30,20,45,18,30,45,24,14,18,18,18,26,24,18,24,24,23,24]),sheet('Item Details',itemRows(rows),[29,15,30,30,18,24,12,18,19,19,20]),sheet('Invoice Exceptions',[['Challan No.','Date','Consignee','Status','Billing Status','Invoice No.','Invoice Date','Reason']].concat(exceptions.map(function(c){return [c.number,c.date,(c.consignee||{}).name,c.status,c.billingStatus,c.invoiceNumber||'',c.invoiceDate||'',c.billingConflict||'Invoice entered; verify against BUSY before preparing another invoice.'];})),[29,15,30,16,22,23,16,65]),sheet('Report Info',info,[25,100])]};
  }
  function dailyData(date) {
    if(!validDate_(date))fail_('VALIDATION','Choose a valid issue date.');
    var rows=ordered(all_('Challans').filter(function(c){return c.status==='ISSUED'&&c.issuedAt&&indiaDate(new Date(c.issuedAt))===date;})),groups=Object.create(null);
    rows.forEach(function(c){(c.items||[]).forEach(function(i){var k=Inventory_.key_(i.commodity,i.lot)+'|'+i.seedClass+'|'+i.bagWeightKg;var g=groups[k]||(groups[k]={commodity:i.commodity,seedClass:i.seedClass,lot:i.lot,bagWeightKg:i.bagWeightKg,bags:0,kg:0});g.bags+=i.bags;g.kg=round_(g.kg+Number(i.quantityKg||0),3);});});
    var lots=Object.keys(groups).map(function(k){var g=groups[k];g.qtl=round_(g.kg/100,5);return g;}).sort(function(a,b){return a.commodity.localeCompare(b.commodity)||a.lot.localeCompare(b.lot);});
    return {date:date,rows:rows,lots:lots,summary:totals(rows),asOf:now_()};
  }
  function dailyPreview(actor,p) {
    access(actor);var d=dailyData(clean_(p.date,10)||dayBefore(new Date()));
    return {date:d.date,summary:d.summary,lots:d.lots,rows:d.rows.map(brief),asOf:d.asOf,fileName:'Daily-Dispatch-'+d.date+'.xlsx',sheets:[sheet('Issued Challans',[challanHead].concat(d.rows.map(challanRow))),sheet('Lot Summary',[['Commodity','Class','Lot No.','Bag Weight (kg)','Bags Dispatched','Net Weight (kg)','Quantity (Qtl)']].concat(d.lots.map(function(l){return [l.commodity,l.seedClass,l.lot,l.bagWeightKg,l.bags,l.kg,l.qtl];})),[32,20,25,20,20,20,20]),sheet('Item Details',itemRows(d.rows)),sheet('Report Info',[['Report','Daily dispatch'],['Actual issue date (IST)',d.date],['Challans',d.summary.challans],['Bags',d.summary.bags],['Net Weight (kg)',d.summary.kg],['Quantity (Qtl)',d.summary.qtl],['Included','Currently issued challans, by actual issue date in India. Drafts and cancelled challans are excluded.'],['Generated At',d.asOf],['Source',database_().getUrl()]],[26,100])]};
  }
  function email(d) {
    var sum=d.summary,plain='Krishiv Dispatch — '+d.date+'\n'+sum.challans+' issued challans | '+sum.bags+' bags | '+sum.kg+' kg | '+sum.qtl+' Qtl\n\n';
    plain+='CHALLANS\n'+d.rows.map(function(c){return c.number+' | '+(c.consignee||{}).name+' | '+c.totalBags+' bags | '+c.totalQtl+' Qtl';}).join('\n');
    plain+='\n\nLOT SUMMARY\n'+d.lots.map(function(l){return l.commodity+' | '+l.lot+' | '+l.bags+' bags | '+l.qtl+' Qtl';}).join('\n');
    plain+='\n\nActual issue date in IST. Drafts and cancelled challans are excluded. Totals reflect records at the sending time.';
    var cell=function(v){return '<td style="padding:8px;border-bottom:1px solid #dde6e8">'+escape_(String(v===undefined?'':v))+'</td>';};
    var table=function(headers,rows){return '<table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr>'+headers.map(function(v){return '<th style="text-align:left;padding:8px;background:#eaf4f3">'+escape_(v)+'</th>';}).join('')+'</tr></thead><tbody>'+rows.map(function(r){return '<tr>'+r.map(cell).join('')+'</tr>';}).join('')+'</tbody></table>';};
    var html='<div style="font-family:Arial,sans-serif;color:#243e4b;max-width:900px"><h2>Daily dispatch — '+escape_(d.date)+'</h2><p><strong>'+sum.challans+' challans · '+sum.bags+' bags · '+sum.kg+' kg · '+sum.qtl+' Qtl</strong></p><h3>Issued challans</h3>'+table(['Challan','Printed date','Consignee','Bags','Qtl'],d.rows.map(function(c){return [c.number,c.date,(c.consignee||{}).name,c.totalBags,c.totalQtl];}))+'<h3>Lots dispatched</h3>'+table(['Commodity','Class','Lot','Bag kg','Bags','Net kg','Qtl'],d.lots.map(function(l){return [l.commodity,l.seedClass,l.lot,l.bagWeightKg,l.bags,l.kg,l.qtl];}))+'<p style="color:#61717a;font-size:12px">Actual issue date in IST. Drafts and cancelled challans are excluded. Totals reflect records at the sending time.</p></div>';
    return {to:OWNER_EMAIL_,subject:'Krishiv Dispatch | '+d.date+' | '+sum.challans+' challans, '+sum.bags+' bags',body:plain,htmlBody:html,name:'Krishiv Dispatch'};
  }
  function runAt(at) {
    if(Utilities.formatDate(at,'Asia/Kolkata','HH')!=='08')return {status:'OUTSIDE_SEND_WINDOW'};
    return locked_(function(){
      var cfg=settings_();if(!cfg.dailyEmail||cfg.dailyEmail.enabled!==true)return {status:'DISABLED'};
      var date=dayBefore(at),id='DAILY/'+date,prior=find_('ReportRuns',id);
      if(prior&&['SENT','SKIPPED_NO_ACTIVITY','SENDING','UNCERTAIN'].indexOf(prior.status)>=0)return {status:prior.status,alreadyHandled:true};
      var d=dailyData(date),run={id:id,reportDate:date,recipient:OWNER_EMAIL_,attemptedAt:at.toISOString(),summary:d.summary};
      if(!d.rows.length){run.status='SKIPPED_NO_ACTIVITY';put_('ReportRuns',run);return run;}
      // Failure before send is safe to retry. After a send is attempted, never
      // retry automatically because the delivery outcome may be uncertain.
      if(MailApp.getRemainingDailyQuota()<1){run.status='FAILED';run.reason='Daily email quota unavailable; will retry within the 08:00 hour.';put_('ReportRuns',run);return run;}
      var message=email(d);run.status='SENDING';put_('ReportRuns',run);SpreadsheetApp.flush();
      try{MailApp.sendEmail(message);run.status='SENT';run.sentAt=now_();put_('ReportRuns',run);SpreadsheetApp.flush();}
      catch(e){run.status='UNCERTAIN';run.reason='Delivery was attempted. Check the recipient inbox before any manual resend.';try{put_('ReportRuns',run);}catch(ignored){}console.error('Daily dispatch email outcome uncertain for '+date);}
      return run;
    });
  }
  return {pending_:pending,dailyPreview_:dailyPreview,dailyData_:dailyData,runAt_:runAt};
})();

// Private to Apps Script: not callable through google.script.run by staff.
function dailyDispatchEmail_() { return Reports_.runAt_(new Date()); }

