/* Krishiv Dispatch. Google Sheets is the record store; Google Drive stores PDFs.
 * api() and doGet() serve the client; setupWorkspace() requires the business owner.
 * All implementation helpers end in underscore.
 * Serial allocation is protected by a script lock and a durable reservation ledger.
 */
var OWNER_EMAIL_ = 'piyush.industries.kota@gmail.com';
var PDF_LAYOUT_VERSION_ = '2026-11-26-footer-v3';
var SEASONS_ = ['RABI', 'KHARIF', 'ZAID'];
var TABLES_ = {
  Settings: ['Id', 'Data'],
  Users: ['Id', 'Name', 'Role', 'Active', 'Data'],
  Sessions: ['Id', 'UserId', 'ExpiresAt', 'Data'],
  Consignees: ['Id', 'Name', 'GSTIN', 'Contact', 'Data'],
  Products: ['Id', 'Name', 'Class', 'Data'],
  Lots: ['Id', 'LotNo', 'Commodity', 'Class', 'BagWeightKg', 'ExpectedTags', 'TagsReceived', 'ReceiptDate', 'ReceiptReference', 'Active', 'Data'],
  LotImports: ['Id', 'FileName', 'ImportedAt', 'ImportedBy', 'Data'],
  ReportRuns: ['Id', 'ReportDate', 'Status', 'Recipient', 'SentAt', 'Data'],
  Counters: ['Id', 'LastSerial', 'Data'],
  SerialReservations: ['Id', 'Series', 'Serial', 'ChallanId', 'Status', 'Data'],
  Challans: ['Id', 'Number', 'Season', 'FY', 'Date', 'Status', 'BillingStatus', 'Consignee', 'Bags', 'QuantityKg', 'QuantityQtl', 'InvoiceNumber', 'InvoiceDate', 'CreatedBy', 'UpdatedAt', 'Data'],
  ChallanItems: ['Id', 'ChallanId', 'ChallanNumber', 'Commodity', 'Class', 'Lot', 'Bags', 'BagWeightKg', 'QuantityKg', 'QuantityQtl', 'OptionalRatePerQtl', 'Data'],
  Imports: ['Id', 'FileName', 'ImportedAt', 'ImportedBy', 'Data'],
  Audit: ['Id', 'At', 'Actor', 'Action', 'Target', 'Data']
};

function doGet() {
  if(PropertiesService.getScriptProperties().getProperty('MIGRATED_TO_WEB')==='true')return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="font:18px Arial;padding:32px;line-height:1.6"><h1>Krishiv Dispatch has moved</h1><p>Use the new web app for all delivery challans, lots and billing.</p><p><a href="https://krishiv-dispatch.netlify.app/" target="_top">Open Krishiv Dispatch</a></p><p>The earlier records have been retained.</p></body></html>').setTitle('Krishiv Dispatch has moved');
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Krishiv Dispatch')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setupWorkspace() {
  if(activeEmail_()!==OWNER_EMAIL_)fail_('FORBIDDEN','Run setup while signed in to the business Google account.');
  var result=install_();console.log(JSON.stringify(result));return result;
}

// Owner-run setup check. Creates a clearly marked draft PDF without touching
// challans, invoices, serial reservations or counters.
function verifyPdfPagination() { return {preview:verifyPdfSetup(),pagination:verifyPdfSetup(40)}; }

function verifyPdfSetup(lineCount) {
  if(activeEmail_()!==OWNER_EMAIL_)fail_('FORBIDDEN','Only the signed-in business owner can run this setup check.');
  var row=normaliseDraft_({date:Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),
    consignee:{name:'SYSTEM SETUP TEST',address:'Draft preview only - not a dispatch.',state:'Rajasthan'},
    shipping:{name:'SYSTEM SETUP TEST',address:'Draft preview only - not a dispatch.',location:'Kota',state:'Rajasthan'},
    transport:{name:'TEST ONLY',vehicle:'TEST ONLY',driverName:'TEST ONLY',driverMobile:'TEST ONLY'},
    weighbridge:{kantaName:'TEST Kanta',slipNumber:'TEST-SLIP'},
    items:[{commodity:'Wheat RAJ-4037',seedClass:'Certified',lot:'TEST-LOT-01',bags:20,bagWeightKg:40,actualKg:'',rate:''},
      {commodity:'Wheat RAJ-4037',seedClass:'Certified',lot:'TEST-LOT-02',bags:5,bagWeightKg:40,actualKg:'',rate:3600}]},true);
  if(lineCount===40){var base=JSON.parse(JSON.stringify(row.items[0]));row.items=Array.from({length:40},function(_,i){var item=JSON.parse(JSON.stringify(base));item.lot='TEST-LOT-'+String(i+1).padStart(2,'0');return item;});row=normaliseDraft_(row,true);}
  row.status='DRAFT';row.createdBy='System setup check';
  var blob=HtmlService.createHtmlOutput(pdfHtml_(row,settings_())).getAs(MimeType.PDF).setName('SETUP-CHECK-'+(lineCount===40?'40-LINES-':'')+'DRAFT-NOT-FOR-DISPATCH.pdf');
  var file=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('PDF_FOLDER_ID')).createFile(blob);
  var result={fileId:file.getId(),pdfUrl:file.getUrl(),serialAllocated:false,itemCount:row.items.length};
  console.log(JSON.stringify(result));return result;
}

function install_() {
  if (String(Session.getEffectiveUser().getEmail()).toLowerCase() !== OWNER_EMAIL_) throw new Error('Only the business account can install this workspace.');
  return locked_(function () {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('DATABASE_ID')) {
      if(PRESET_DATABASE_ID_)props.setProperty('DATABASE_ID',PRESET_DATABASE_ID_);
      else {
        var db = SpreadsheetApp.create('Krishiv Dispatch - Database');
        db.setSpreadsheetTimeZone('Asia/Kolkata');
        props.setProperty('DATABASE_ID', db.getId());
      }
    }
    var ss = database_();
    ss.setSpreadsheetTimeZone('Asia/Kolkata');
    var firstSheet = ss.getSheetByName('Sheet1');
    if (firstSheet && firstSheet.getLastRow() === 0 && !ss.getSheetByName('Settings')) firstSheet.setName('Settings');
    Object.keys(TABLES_).forEach(function (name) {
      var sh = ss.getSheetByName(name) || ss.insertSheet(name);
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, TABLES_[name].length).setValues([TABLES_[name]]);
        sh.getRange(1, 1, 1, TABLES_[name].length).setBackground('#007578').setFontColor('#ffffff').setFontWeight('bold');
        sh.setFrozenRows(1);
        sh.setColumnWidths(1, TABLES_[name].length, 150);
        sh.setColumnWidth(TABLES_[name].length, 380);
      }
    });
    if (!props.getProperty('PDF_FOLDER_ID')) props.setProperty('PDF_FOLDER_ID', PRESET_PDF_FOLDER_ID_||DriveApp.createFolder('Krishiv Dispatch PDFs').getId());
    if (!find_('Settings', 'workspace')) {
      put_('Settings', {
        id: 'workspace', season: 'RABI', fy: '2026-27', billingDueHours: 24,
        company: {name:'KRISHIV AGRI GENETICS LLP',address:'G-374, IPIA ROAD No. 7, KOTA RAJASTHAN (BHARAT)',phone:'98285 16951',email:OWNER_EMAIL_},
        installedAt: now_(), lastImportAt: null
      });
    } else {var existingCfg=settings_();if(!existingCfg.installedAt){existingCfg.installedAt=now_();put_('Settings',existingCfg);}}
    if (!find_('Users', 'owner')) put_('Users', {id:'owner', name:'Piyush Industries', role:'admin',active:true,email:OWNER_EMAIL_,createdAt:now_()});
    if (!find_('Consignees','piyush-industries')) put_('Consignees',{id:'piyush-industries',name:'PIYUSH INDUSTRIES',address:'G-372-A, I.P.I.A., ROAD NO. 7, KOTA (RAJ)',state:'Rajasthan',contact:'9414176451',gstin:'08AAEFP0762E1ZG',active:true});
    if (!find_('Products','wheat-raj-4037')) put_('Products',{id:'wheat-raj-4037',name:'Wheat RAJ-4037',seedClass:'Certified',active:true});
    audit_({id:'owner',name:'Piyush Industries'},'WORKSPACE_READY','workspace',{});
    return {databaseUrl:ss.getUrl(),pdfFolderUrl:'https://drive.google.com/drive/folders/'+props.getProperty('PDF_FOLDER_ID')};
  });
}

function api(action, payload, token) {
  try {
    payload = payload || {};
    if (JSON.stringify(payload).length > 700000) fail_('LIMIT','The request is too large. Import fewer rows.');
    if (action === 'bootstrap' && !PropertiesService.getScriptProperties().getProperty('DATABASE_ID')) {
      return ok_({needsSetup:true,ownerSignedIn:activeEmail_()===OWNER_EMAIL_});
    }
    if (action === 'initialize') {
      if (activeEmail_() !== OWNER_EMAIL_) fail_('FORBIDDEN','Sign in to the business Google account to initialise the workspace.');
      install_();
      return ok_(snapshot_(actor_(token)));
    }
    if (action === 'login') return ok_(login_(payload));
    if (action === 'bootstrap') {
      var bootstrapActor;
      try { bootstrapActor = actor_(token); } catch (e) { return ok_({needsLogin:true}); }
      return ok_(snapshot_(bootstrapActor));
    }
    var user = actor_(token);
    if (action === 'snapshot') return ok_(snapshot_(user));
    if (action === 'lotModule') return ok_(Inventory_.workspace_(user,payload));
    if (action === 'saveLot') return ok_(locked_(function(){return Inventory_.save_(user,payload);}));
    if (action === 'receiveLotTags') return ok_(locked_(function(){return Inventory_.receive_(user,payload);}));
    if (action === 'adjustLotTags') return ok_(locked_(function(){return Inventory_.adjust_(user,payload);}));
    if (action === 'setLotActive') return ok_(locked_(function(){return Inventory_.setActive_(user,payload);}));
    if (action === 'previewLotImport') return ok_(Inventory_.importPreview_(user,payload));
    if (action === 'commitLotImport') return ok_(locked_(function(){return Inventory_.importCommit_(user,payload);}));
    if (action === 'pendingInvoiceReport') return ok_(Reports_.pending_(user,payload));
    if (action === 'dailyReportPreview') return ok_(Reports_.dailyPreview_(user,payload));
    if (action === 'reportHistory') {role_(user,['admin','accountant']);return ok_(all_('ReportRuns').slice(-40).reverse());}
    if (action === 'getChallan') return ok_(readChallan_(payload.id));
    if (action === 'listChallans') return ok_(listChallans_(payload));
    if (action === 'preview') { var previewRow=readChallan_(payload.id);return ok_(pdfHtml_(previewRow,{company:previewRow.companySnapshot||settings_().company})); }
    if (action === 'saveDraft') return ok_(locked_(function(){return saveDraft_(user,payload);}));
    if (action === 'issue') return ok_(locked_(function(){return issue_(user,payload);}));
    if (action === 'cancel') return ok_(locked_(function(){return cancel_(user,payload);}));
    if (action === 'pdf') return ok_(locked_(function(){return pdf_(user,payload);}));
    if (action === 'markInvoice') return ok_(locked_(function(){return markInvoice_(user,payload);}));
    if (action === 'resolveInvoiceException') return ok_(locked_(function(){return resolveInvoiceException_(user,payload);}));
    if (action === 'previewImport') { role_(user,['admin','accountant']); return ok_(planImport_(payload)); }
    if (action === 'commitImport') return ok_(locked_(function(){return commitImport_(user,payload);}));
    if (action === 'activateSeries') return ok_(locked_(function(){return activateSeries_(user,payload);}));
    if (action === 'saveSettings') return ok_(locked_(function(){return saveSettings_(user,payload);}));
    if (action === 'saveMaster') return ok_(locked_(function(){return saveMaster_(user,payload);}));
    if (action === 'createUser') return ok_(locked_(function(){return createUser_(user,payload);}));
    if (action === 'disableUser') return ok_(locked_(function(){return disableUser_(user,payload);}));
    if (action === 'audit') { role_(user,['admin']); return ok_(all_('Audit').slice(-150).reverse()); }
    if (action === 'assistant') return ok_(assistant_(payload));
    if (action === 'logout') { if(token) remove_('Sessions',hash_(String(token))); return ok_({loggedOut:true}); }
    fail_('NOT_FOUND','This action is not available.');
  } catch (e) {
    console.error('API action failed: '+action+' ['+(e.code || 'SERVER_ERROR')+']');
    return {ok:false,error:{code:e.code || 'SERVER_ERROR',message:e.code?e.message:'The operation could not finish. Refresh and retry; an issued number will be preserved.'}};
  }
}

function ok_(value) { return {ok:true,data:value}; }
function fail_(code,message) { var e=new Error(message); e.code=code; throw e; }
function now_() { return new Date().toISOString(); }
function id_() { return Utilities.getUuid(); }
function hash_(s) { return 'h_'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8)); }
function activeEmail_() { try{return String(Session.getActiveUser().getEmail()||'').toLowerCase();}catch(e){return '';} }
function locked_(fn) { var lock=LockService.getScriptLock(); lock.waitLock(30000); try{if(PropertiesService.getScriptProperties().getProperty('MIGRATED_TO_WEB')==='true')fail_('MOVED','Krishiv Dispatch has moved. Use https://krishiv-dispatch.netlify.app/ for dispatch changes.');return fn();}finally{SpreadsheetApp.flush();lock.releaseLock();} }

// Owner-run cutover: closes the old writer under the same lock as issuing,
// retains all records, and removes only this app's former daily-mail trigger.
function completeWebMigration() {
  if(activeEmail_()!==OWNER_EMAIL_)fail_('FORBIDDEN','Only the business owner can complete the web migration.');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var props=PropertiesService.getScriptProperties(),already=props.getProperty('MIGRATED_TO_WEB')==='true';
    props.setProperty('MIGRATED_TO_WEB','true');
    var cfg=settings_();cfg.dailyEmail=Object.assign({},cfg.dailyEmail||{},{enabled:false});
    cfg.migratedToWebAt=cfg.migratedToWebAt||now_();cfg.migratedToWebUrl='https://krishiv-dispatch.netlify.app/';put_('Settings',cfg);
    ScriptApp.getProjectTriggers().forEach(function(t){if(t.getHandlerFunction()==='dailyDispatchEmail_')ScriptApp.deleteTrigger(t);});
    if(!already)audit_({id:'owner',name:'Piyush Industries'},'MIGRATED_TO_WEB','workspace',{url:cfg.migratedToWebUrl});
    var result={oldDispatchWritesEnabled:false,oldDailyEmailEnabled:false,newUrl:cfg.migratedToWebUrl,recordsRetained:true};console.log(JSON.stringify(result));return result;
  }finally{SpreadsheetApp.flush();lock.releaseLock();}
}
function database_() { var id=PropertiesService.getScriptProperties().getProperty('DATABASE_ID'); if(!id) fail_('NOT_READY','Initialise the Google workspace first.'); return SpreadsheetApp.openById(id); }
function all_(table) {
  var sh=database_().getSheetByName(table); if(!sh || sh.getLastRow()<2)return [];
  return sh.getRange(2,TABLES_[table].length,sh.getLastRow()-1,1).getValues().map(function(r){return r[0]?JSON.parse(r[0]):null;}).filter(Boolean);
}
function find_(table,id) { return all_(table).find(function(r){return r.id===id;}) || null; }
function sheetCell_(s) { if(s===null || s===undefined)return ''; if(typeof s==='string' && /^[=+\-@\t\r]/.test(s))return "'"+s; return s; }
function put_(table,row) {
  var sh=database_().getSheetByName(table), headers=TABLES_[table];
  var json=JSON.stringify(row); if(json.length>45000)fail_('LIMIT','This record is too large. Use fewer item lines.');
  var mapping={Id:row.id,Name:row.name,Role:row.role,Active:row.active,UserId:row.userId,ExpiresAt:row.expiresAt,LastSerial:row.lastSerial,Series:row.series,Serial:row.serial,ChallanId:row.challanId,Status:row.status,Number:row.number,Season:row.season,FY:row.fy,Date:row.date,BillingStatus:row.billingStatus,Consignee:row.consignee&&row.consignee.name,Bags:row.totalBags,QuantityKg:row.totalKg,QuantityQtl:row.totalQtl,InvoiceNumber:row.invoiceNumber,InvoiceDate:row.invoiceDate,CreatedBy:row.createdBy,UpdatedAt:row.updatedAt,ChallanNumber:row.challanNumber,Commodity:row.commodity,Class:row.seedClass,Lot:row.lot,BagWeightKg:row.bagWeightKg,OptionalRatePerQtl:row.rate,GSTIN:row.gstin,Contact:row.contact,FileName:row.fileName,ImportedAt:row.importedAt,ImportedBy:row.importedBy,At:row.at,Actor:row.actor,Action:row.action,Target:row.target,Data:json};
  if(table==='ChallanItems'){mapping.Bags=row.bags;mapping.QuantityKg=row.quantityKg;mapping.QuantityQtl=row.quantityQtl;}
  Object.assign(mapping,{LotNo:row.lotNo,ExpectedTags:row.expectedTags,TagsReceived:row.tagsReceived,ReceiptDate:row.receiptDate,ReceiptReference:row.receiptReference,ReportDate:row.reportDate,Recipient:row.recipient,SentAt:row.sentAt});
  var values=headers.map(function(h){return sheetCell_(mapping[h]);});
  var ids=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,1).getValues().map(function(r){return r[0];}):[];
  var i=ids.indexOf(row.id),targetRow=i<0?sh.getLastRow()+1:i+2;ensureRows_(sh,targetRow);sh.getRange(targetRow,1,1,headers.length).setValues([values]);
  return row;
}
function ensureRows_(sheet,lastRow) {var max=sheet.getMaxRows();if(lastRow>max)sheet.insertRowsAfter(max,Math.max(100,lastRow-max));}
function remove_(table,id) { var sh=database_().getSheetByName(table);if(sh.getLastRow()<2)return;var ids=sh.getRange(2,1,sh.getLastRow()-1,1).getValues().map(function(r){return r[0];});var i=ids.indexOf(id);if(i>=0)sh.deleteRow(i+2); }
function audit_(user,action,target,detail) { put_('Audit',{id:id_(),at:now_(),actor:user.name || user.id,actorId:user.id,action:action,target:target,detail:detail || {}}); }
function role_(user,roles) { if(roles.indexOf(user.role)<0)fail_('FORBIDDEN','Your role cannot perform this action.'); }
function clean_(value,max) { return String(value===undefined || value===null?'':value).trim().slice(0,max || 250); }
function requireText_(v,label,max) { var s=clean_(v,max); if(!s)fail_('VALIDATION',label+' is required.'); return s; }
function round_(n,p) { var f=Math.pow(10,p);return Math.round((n+Number.EPSILON)*f)/f; }
function validDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !isNaN(Date.parse(s+'T12:00:00Z')) && new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s; }
function settings_() { return find_('Settings','workspace'); }
function seriesKey_(season,fy) { return season+'/'+fy; }
function validSeries_(season,fy) {
  if(SEASONS_.indexOf(season)<0)fail_('VALIDATION','Choose RABI, KHARIF or ZAID.');
  var m=/^(20\d{2})-(\d{2})$/.exec(fy); if(!m || ((Number(m[1])+1)%100)!==Number(m[2]))fail_('VALIDATION','Use a financial year such as 2026-27.');
}

function actor_(token) {
  if(activeEmail_()===OWNER_EMAIL_) { var owner=find_('Users','owner');if(owner && owner.active)return owner; }
  if(!token || String(token).length>200)fail_('UNAUTHENTICATED','Sign in with your staff access code.');
  var session=find_('Sessions',hash_(token));
  if(!session || session.expiresAt<now_())fail_('UNAUTHENTICATED','Your session has expired. Sign in again.');
  var user=find_('Users',session.userId); if(!user || !user.active)fail_('UNAUTHENTICATED','This access has been disabled. Contact your admin.');
  return user;
}
function login_(p) {
  return locked_(function(){
    var code=clean_(p.code,200);if(code.length<30)fail_('UNAUTHENTICATED','Use the complete access code supplied by your admin.');
    var digest=hash_(code), user=all_('Users').find(function(u){return u.active && u.codeHash===digest;});
    if(!user)fail_('UNAUTHENTICATED','This access code is invalid or disabled. Contact your admin.');
    var token=id_()+id_();
    put_('Sessions',{id:hash_(token),userId:user.id,createdAt:now_(),expiresAt:new Date(Date.now()+12*3600000).toISOString()});
    audit_(user,'SIGN_IN',user.id,{});return {token:token};
  });
}
function createUser_(actor,p) {
  role_(actor,['admin']);var name=requireText_(p.name,'Staff name',80), role=clean_(p.role,30);
  if(['dispatcher','supervisor','accountant','admin'].indexOf(role)<0)fail_('VALIDATION','Choose a valid staff role.');
  var code='KAG-'+id_()+id_();var user={id:id_(),name:name,role:role,active:true,codeHash:hash_(code),createdAt:now_()};
  put_('Users',user);audit_(actor,'STAFF_ACCESS_CREATED',user.id,{name:name,role:role});
  return {user:publicUser_(user),accessCode:code};
}
function disableUser_(actor,p) { role_(actor,['admin']);if(p.id==='owner')fail_('VALIDATION','The business owner cannot be disabled.');var u=find_('Users',p.id);if(!u)fail_('NOT_FOUND','Staff member not found.');u.active=false;put_('Users',u);audit_(actor,'STAFF_ACCESS_DISABLED',u.id,{});return publicUser_(u); }
function publicUser_(u) { return {id:u.id,name:u.name,role:u.role,active:u.active}; }

function normaliseDraft_(p,strict) {
  var d={date:clean_(p.date,10),consignee:{},shipping:{},transport:{},weighbridge:{},items:[]};
  ['name','address','state','contact','gstin'].forEach(function(k){d.consignee[k]=clean_((p.consignee||{})[k],k==='address'?500:160);});
  ['name','address','location','state','contact'].forEach(function(k){d.shipping[k]=clean_((p.shipping||{})[k],k==='address'?500:160);});
  ['name','vehicle','driverName','driverMobile'].forEach(function(k){d.transport[k]=clean_((p.transport||{})[k],160);});
  ['kantaName','slipNumber'].forEach(function(k){d.weighbridge[k]=clean_((p.weighbridge||{})[k],160);});
  if(!Array.isArray(p.items) || p.items.length>50)fail_('VALIDATION','Use between one and 50 item lines.');
  d.items=p.items.map(function(row,i){
    var bags=Number(row.bags),bagWeight=Number(row.bagWeightKg), entered=clean_(row.actualKg,40), actual=entered===''?null:Number(entered),rate=clean_(row.rate,40);
    if((rate!==''&&!isFinite(Number(rate)))||(entered!==''&&!isFinite(actual)))fail_('VALIDATION','Item '+(i+1)+' contains a non-numeric weight or rate.');
    var line={id:clean_(row.id,80)||id_(),lotId:clean_(row.lotId,80),commodity:clean_(row.commodity,160),seedClass:clean_(row.seedClass,80),lot:clean_(row.lot,100),bags:isFinite(bags)?bags:0,bagWeightKg:isFinite(bagWeight)?bagWeight:0,actualKg:actual,rate:rate===''?null:Number(rate)};
    line.quantityKg=round_(actual===null?line.bags*line.bagWeightKg:actual,3);line.quantityQtl=round_(line.quantityKg/100,5);
    line.weightDifferenceKg=actual===null?0:round_(actual-line.bags*line.bagWeightKg,3);
    if(strict){
      requireText_(line.commodity,'Item '+(i+1)+' commodity');requireText_(line.lot,'Item '+(i+1)+' lot / batch');
      if(!Number.isInteger(bags)||bags<1||bags>100000)fail_('VALIDATION','Item '+(i+1)+' bags must be a positive whole number.');
      if(!isFinite(bagWeight)||bagWeight<=0||bagWeight>1000)fail_('VALIDATION','Item '+(i+1)+' bag weight must be greater than zero.');
      if(actual!==null && (!isFinite(actual)||actual<=0))fail_('VALIDATION','Item '+(i+1)+' actual weight must be greater than zero.');
      if(rate!=='' && (!isFinite(line.rate)||line.rate<0))fail_('VALIDATION','Item '+(i+1)+' rate must be zero or greater, or left blank.');
    }
    return line;
  });
  d.totalBags=d.items.reduce(function(s,l){return s+l.bags;},0);d.totalKg=round_(d.items.reduce(function(s,l){return s+l.quantityKg;},0),3);d.totalQtl=round_(d.totalKg/100,5);
  d.weightReview=d.items.some(function(l){return Math.abs(l.weightDifferenceKg)>0.001;});
  if(strict){
    if(!validDate_(d.date))fail_('VALIDATION','Enter a valid challan date.');
    requireText_(d.consignee.name,'Consignee name');requireText_(d.consignee.address,'Consignee address');
    requireText_(d.shipping.name,'Shipping name');requireText_(d.shipping.address,'Shipping address');requireText_(d.shipping.location,'Shipping location');
    requireText_(d.transport.name,'Transport name');requireText_(d.transport.vehicle,'Vehicle number');requireText_(d.transport.driverMobile,'Driver mobile');
    if(d.items.length<1)fail_('VALIDATION','Add at least one item.');
    if(d.weightReview && !p.confirmWeightDifference)fail_('VALIDATION','Review and confirm actual weights that differ from the bag calculation.');
  }
  d.confirmWeightDifference=Boolean(p.confirmWeightDifference);
  return d;
}
function readChallan_(id) { var row=find_('Challans',clean_(id,80));if(!row)fail_('NOT_FOUND','Challan not found.');return row; }
function editable_(actor,row) { role_(actor,['admin','dispatcher','supervisor']);if(row.status!=='DRAFT')fail_('CONFLICT','Issued challans are fixed. Cancel with a reason and create a new draft for corrections.');if(actor.role!=='admin' && row.createdById!==actor.id)fail_('FORBIDDEN','You can edit only your own drafts.'); }
function saveDraft_(actor,p) {
  role_(actor,['admin','dispatcher','supervisor']);var id=clean_(p.id,80)||id_(),old=find_('Challans',id),cfg=settings_();
  if(old){editable_(actor,old);if(Number(p.version)!==old.version)fail_('STALE','This draft changed on another device. Refresh before editing.');}
  var row=normaliseDraft_(p,false);
  row.id=id;row.number='';row.status='DRAFT';row.billingStatus='Pending';row.season=old?old.season:cfg.season;row.fy=old?old.fy:cfg.fy;
  row.createdAt=old?old.createdAt:now_();row.createdBy=old?old.createdBy:actor.name;row.createdById=old?old.createdById:actor.id;row.updatedAt=now_();row.version=old?old.version+1:1;
  put_('Challans',row);audit_(actor,'DRAFT_SAVED',id,{version:row.version});return row;
}
function issue_(actor,p) {
  role_(actor,['admin','dispatcher','supervisor']);var row=readChallan_(p.id);
  if(row.status==='ISSUED'){
    var existingReservation=find_('SerialReservations',row.number);
    if(existingReservation&&existingReservation.status==='RESERVED'){existingReservation.status='ISSUED';put_('SerialReservations',existingReservation);}
    syncItems_(row);
    return row; // Idempotent retry also repairs interrupted materialised item rows.
  }
  editable_(actor,row);if(Number(p.version)!==row.version)fail_('STALE','This draft changed. Refresh it before issuing.');
  var cfg=settings_();
  if(row.season!==cfg.season || row.fy!==cfg.fy)fail_('SERIES_CHANGED','The admin changed the active series. Copy this draft into the active series before issuing.');
  validSeries_(row.season,row.fy);
  var checked=normaliseDraft_(row,true);var series=seriesKey_(row.season,row.fy);
  if(cfg.inventoryEnabled===true)Inventory_.validateDispatch_(checked,row.id);
  var reservations=all_('SerialReservations');var reservation=reservations.find(function(r){return r.challanId===row.id;});
  if(!reservation){
    var counter=find_('Counters',series),max=counter?counter.lastSerial:0;
    reservations.filter(function(r){return r.series===series;}).forEach(function(r){max=Math.max(max,r.serial);});
    reservation={id:series+'/'+String(max+1).padStart(4,'0'),series:series,serial:max+1,challanId:row.id,status:'RESERVED',reservedAt:now_()};
    put_('SerialReservations',reservation);SpreadsheetApp.flush();
  }
  var currentCounter=find_('Counters',series);
  put_('Counters',{id:series,lastSerial:Math.max(reservation.serial,currentCounter?currentCounter.lastSerial:0),updatedAt:now_()});
  Object.keys(checked).forEach(function(k){row[k]=checked[k];});
  row.number=reservation.id;row.status='ISSUED';row.issuedAt=now_();row.issuedBy=actor.name;row.updatedAt=now_();row.version+=1;row.billingStatus='Pending';
  row.companySnapshot=JSON.parse(JSON.stringify(cfg.company));
  put_('Challans',row);SpreadsheetApp.flush();
  reservation.status='ISSUED';put_('SerialReservations',reservation);
  syncItems_(row);audit_(actor,'CHALLAN_ISSUED',row.id,{number:row.number,weightReview:row.weightReview});return row;
}
function syncItems_(row) { row.items.forEach(function(line,i){var r=JSON.parse(JSON.stringify(line));r.id=row.id+':'+i;r.challanId=row.id;r.challanNumber=row.number;put_('ChallanItems',r);}); }
function cancel_(actor,p) {
  role_(actor,['admin']);var row=readChallan_(p.id);if(row.status==='CANCELLED'){var oldReservation=find_('SerialReservations',row.number);if(oldReservation&&oldReservation.status!=='CANCELLED'){oldReservation.status='CANCELLED';put_('SerialReservations',oldReservation);}return row;}
  if(row.status!=='ISSUED')fail_('VALIDATION','Only issued challans can be cancelled.');
  row.cancellationReason=requireText_(p.reason,'Cancellation reason',500);row.status='CANCELLED';row.cancelledAt=now_();row.cancelledBy=actor.name;row.updatedAt=now_();row.version+=1;
  if(row.invoiceNumber){row.billingStatus='Conflict';row.billingConflict='An invoice is linked to this cancelled challan. Confirm its treatment in BUSY and record the resolution.';}row.pdfFileId='';row.pdfUrl='';put_('Challans',row);
  var res=find_('SerialReservations',row.number);if(res){res.status='CANCELLED';put_('SerialReservations',res);}
  audit_(actor,'CHALLAN_CANCELLED',row.id,{number:row.number,reason:row.cancellationReason});return row;
}
function activateSeries_(actor,p) {
  role_(actor,['admin']);var season=clean_(p.season,10),fy=clean_(p.fy,7);validSeries_(season,fy);
  var cfg=settings_(),before={season:cfg.season,fy:cfg.fy};cfg.season=season;cfg.fy=fy;put_('Settings',cfg);
  audit_(actor,'ACTIVE_SERIES_CHANGED','workspace',{before:before,after:{season:season,fy:fy}});return snapshot_(actor);
}
function saveSettings_(actor,p) {
  role_(actor,['admin']);var cfg=settings_();var hours=Number(p.billingDueHours);
  if(!isFinite(hours)||hours<1||hours>720)fail_('VALIDATION','Billing target must be between 1 and 720 hours.');cfg.billingDueHours=hours;
  if(p.company){['name','address','phone','email'].forEach(function(k){cfg.company[k]=requireText_(p.company[k],'Company '+k,k==='address'?500:160);});}
  put_('Settings',cfg);audit_(actor,'SETTINGS_UPDATED','workspace',{});return snapshot_(actor);
}
function saveMaster_(actor,p) {
  role_(actor,['admin','accountant']);var type=p.type;if(type!=='Consignees'&&type!=='Products')fail_('VALIDATION','Choose a valid master list.');
  var row={id:clean_(p.id,80)||id_(),name:requireText_(p.name,'Name',160),active:p.active!==false};
  if(type==='Consignees'){['address','state','contact','gstin'].forEach(function(k){row[k]=clean_(p[k],k==='address'?500:160);});}
  else row.seedClass=clean_(p.seedClass,80);
  put_(type,row);audit_(actor,'MASTER_SAVED',row.id,{type:type,name:row.name});return row;
}

function markInvoice_(actor,p) {
  role_(actor,['admin','accountant']);var row=readChallan_(p.id);if(row.status!=='ISSUED')fail_('VALIDATION','Only an issued challan can be billed.');
  var invoice=requireText_(p.invoiceNumber,'Invoice number',100),date=clean_(p.invoiceDate,10);
  if(!validDate_(date))fail_('VALIDATION','Enter a valid invoice date.');
  if(row.billingStatus==='Verified'&&(row.invoiceNumber!==invoice||row.invoiceDate!==date))fail_('CONFLICT','This invoice was verified from BUSY. Resolve changes through a new BUSY import.');
  if(all_('Challans').some(function(c){return c.id!==row.id&&c.invoiceNumber===invoice&&c.status!=='DRAFT';}))fail_('CONFLICT','This invoice number is already linked to another challan.');
  row.invoiceNumber=invoice;row.invoiceDate=date;row.billingStatus=row.billingStatus==='Verified'?'Verified':'Invoice entered';row.updatedAt=now_();put_('Challans',row);
  audit_(actor,'INVOICE_RECORDED',row.id,{invoiceNumber:invoice,status:row.billingStatus});return row;
}
function resolveInvoiceException_(actor,p) {
  role_(actor,['admin','accountant']);var row=readChallan_(p.id);
  if(row.status!=='CANCELLED'||row.billingStatus!=='Conflict')fail_('VALIDATION','This action is for an invoice linked to a cancelled challan.');
  row.invoiceResolution=requireText_(p.resolution,'Resolution and BUSY reference',500);
  row.billingStatus='Resolved';row.billingConflict='';row.invoiceResolutionBy=actor.name;row.invoiceResolutionAt=now_();row.updatedAt=now_();put_('Challans',row);
  audit_(actor,'CANCELLED_INVOICE_RESOLVED',row.id,{invoiceNumber:row.invoiceNumber,resolution:row.invoiceResolution});return row;
}
function importRows_(p) {
  if(!Array.isArray(p.rows)||!p.rows.length||p.rows.length>5000)fail_('VALIDATION','Import between one and 5,000 invoice rows.');
  return p.rows.map(function(r,i){var challan=clean_(r.challanNumber,100).toUpperCase(),invoice=clean_(r.invoiceNumber,100),date=clean_(r.invoiceDate,10);return {row:i+1,challanNumber:challan,invoiceNumber:invoice,invoiceDate:date};});
}
function planImport_(p) {
  var rows=importRows_(p),challans=all_('Challans'),groups=Object.create(null),bad=[];
  rows.forEach(function(r){
    if(!r.challanNumber||!r.invoiceNumber||!validDate_(r.invoiceDate)){bad.push({row:r.row,reason:'Challan number, invoice number and a valid invoice date are required.'});return;}
    if(!groups[r.challanNumber])groups[r.challanNumber]=[];groups[r.challanNumber].push(r);
  });
  var invoiceOwners=Object.create(null);
  Object.keys(groups).forEach(function(n){groups[n].forEach(function(r){if(!invoiceOwners[r.invoiceNumber])invoiceOwners[r.invoiceNumber]=Object.create(null);invoiceOwners[r.invoiceNumber][n]=true;});});
  var matched=[],conflicts=[],unknown=[];
  Object.keys(groups).forEach(function(n){
    var rs=groups[n],unique=Object.create(null);rs.forEach(function(r){unique[r.invoiceNumber+'|'+r.invoiceDate]=true;});
    var c=challans.find(function(x){return x.number===n;});if(!c){unknown.push({challanNumber:n,reason:'No issued challan with this complete number exists.'});return;}
    var first=rs[0],other=challans.find(function(x){return x.id!==c.id&&x.invoiceNumber===first.invoiceNumber&&x.status!=='DRAFT';});
    var reason='';
    if(c.status==='CANCELLED')reason='An invoice references a cancelled challan.';
    else if(Object.keys(unique).length>1)reason='Multiple invoice numbers or dates reference one challan.';
    else if(Object.keys(invoiceOwners[first.invoiceNumber]).length>1||other)reason='One invoice number references more than one challan.';
    else if(c.invoiceNumber&&(c.invoiceNumber!==first.invoiceNumber||c.invoiceDate!==first.invoiceDate))reason='The import disagrees with the invoice already recorded.';
    if(reason)conflicts.push({id:c.id,challanNumber:n,reason:reason});
    else matched.push({id:c.id,challanNumber:n,invoiceNumber:first.invoiceNumber,invoiceDate:first.invoiceDate});
  });
  return {matched:matched,conflicts:conflicts,unknown:unknown,invalid:bad,totalRows:rows.length,uniqueChallans:Object.keys(groups).length};
}
function commitImport_(actor,p) {
  role_(actor,['admin','accountant']);var requestId=requireText_(p.requestId,'Import request id',100),prior=find_('Imports',requestId);if(prior)return prior.summary;
  var plan=planImport_(p),at=now_();
  plan.matched.forEach(function(m){var c=readChallan_(m.id);c.invoiceNumber=m.invoiceNumber;c.invoiceDate=m.invoiceDate;c.billingStatus='Verified';c.verifiedAt=at;c.verifiedImportId=requestId;c.updatedAt=at;put_('Challans',c);});
  plan.conflicts.forEach(function(m){var c=readChallan_(m.id);c.billingStatus='Conflict';c.billingConflict=m.reason;c.updatedAt=at;put_('Challans',c);});
  var summary={verified:plan.matched.length,conflicts:plan.conflicts.length,unknown:plan.unknown.length,invalid:plan.invalid.length,importedAt:at};
  put_('Imports',{id:requestId,fileName:clean_(p.fileName,200),importedAt:at,importedBy:actor.name,summary:summary,unknown:plan.unknown.slice(0,100),invalid:plan.invalid.slice(0,100)});
  var cfg=settings_();cfg.lastImportAt=at;put_('Settings',cfg);audit_(actor,'BUSY_IMPORT',requestId,summary);return summary;
}

function summary_(r) {
  var keys=['id','number','season','fy','date','status','billingStatus','totalBags','totalKg','totalQtl','invoiceNumber','invoiceDate','pdfFileId','createdBy','createdById','createdAt','issuedAt','updatedAt','version','weightReview','billingConflict'];
  var o={};keys.forEach(function(k){o[k]=r[k];});o.consigneeName=r.consignee.name;o.vehicle=r.transport.vehicle;return o;
}
function listChallans_(p) {
  var query=clean_(p.query,150).toLowerCase(),status=clean_(p.status,30),page=Math.max(0,Math.min(10000,Number(p.page)||0));
  var rows=all_('Challans').filter(function(r){
    if(p.billing && r.status!=='ISSUED'&&!(r.status==='CANCELLED'&&r.billingStatus==='Conflict'))return false;
    if(status && (status==='DRAFT'||status==='CANCELLED'?r.status!==status:(r.status==='DRAFT'||r.billingStatus!==status)))return false;
    return !query || [r.number,r.consignee.name,r.transport.vehicle,r.season,r.fy].join(' ').toLowerCase().indexOf(query)>=0;
  }).sort(function(a,b){return b.updatedAt.localeCompare(a.updatedAt);});
  return {rows:rows.slice(page*40,page*40+40).map(summary_),total:rows.length,page:page};
}
function snapshot_(actor) {
  var cfg=settings_(),rows=all_('Challans'),reservations=all_('SerialReservations'),series=seriesKey_(cfg.season,cfg.fy),counter=find_('Counters',series),max=counter?counter.lastSerial:0;
  reservations.filter(function(r){return r.series===series;}).forEach(function(r){max=Math.max(max,r.serial);});
  var result={user:publicUser_(actor),settings:cfg,seasons:SEASONS_,nextNumber:series+'/'+String(max+1).padStart(4,'0'),challans:rows.map(summary_).sort(function(a,b){return b.updatedAt.localeCompare(a.updatedAt);}).slice(0,1000),totalRecords:rows.length,consignees:all_('Consignees'),products:all_('Products'),refreshedAt:now_(),imports:all_('Imports').slice(-10).reverse(),reservations:reservations.filter(function(r){return r.status==='RESERVED';})};
  result.inventoryEnabled=cfg.inventoryEnabled===true;
  result.availableLots=Inventory_.balances_(all_('Lots'),rows).filter(function(l){return l.status==='AVAILABLE';});
  result.reportSchedule=cfg.dailyEmail||{enabled:false,recipient:OWNER_EMAIL_,hour:8,minute:0,timeZone:'Asia/Kolkata'};
  var today=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');
  result.metrics={todayIssued:rows.filter(function(r){return r.status==='ISSUED'&&r.date===today;}).length,pending:rows.filter(function(r){return r.status==='ISSUED'&&r.billingStatus!=='Verified';}).length,conflicts:rows.filter(function(r){return r.billingStatus==='Conflict';}).length,missingPdf:rows.filter(function(r){return r.status==='ISSUED'&&!r.pdfFileId;}).length};
  if(actor.role==='admin'){result.users=all_('Users').map(publicUser_);result.databaseUrl=database_().getUrl();result.pdfFolderUrl='https://drive.google.com/drive/folders/'+PropertiesService.getScriptProperties().getProperty('PDF_FOLDER_ID');}
  return result;
}
function assistant_(p) {
  var q=clean_(p.question,300).toLowerCase(),cfg=settings_(),rows=all_('Challans'),issued=rows.filter(function(r){return r.status==='ISSUED';}),pending=issued.filter(function(r){return r.billingStatus!=='Verified';});
  var conflict=rows.filter(function(r){return r.billingStatus==='Conflict';}),pdf=issued.filter(function(r){return !r.pdfFileId;}),overdue=pending.filter(function(r){return Date.now()-Date.parse(r.issuedAt)>cfg.billingDueHours*3600000;});
  var answer;
  if(/serial|number|season|series/.test(q))answer='The active series is '+seriesKey_(cfg.season,cfg.fy)+'. Each season and FY has its own shared counter. Only admin can change the active series. Cancelled numbers are retained.';
  else if(/bag|weight|quantity|total/.test(q))answer=issued.length+' issued challans contain '+issued.reduce(function(s,r){return s+r.totalBags;},0)+' bags and '+round_(issued.reduce(function(s,r){return s+r.totalQtl;},0),3)+' Qtl. Cancelled challans and drafts are excluded.';
  else answer=pending.length+' issued challans await BUSY verification; '+overdue.length+' exceed the '+cfg.billingDueHours+'-hour billing target. '+conflict.length+' invoice conflicts and '+pdf.length+' missing PDFs need attention. '+(cfg.lastImportAt?'Latest BUSY import: '+cfg.lastImportAt+'.':'No BUSY invoice report has been imported yet.');
  return {answer:answer,source:'Saved challans and imported invoice records',asOf:now_(),pending:pending.map(summary_).slice(0,20),conflicts:conflict.map(summary_).slice(0,20),missingPdf:pdf.map(summary_).slice(0,20)};
}

function escape_(s) { return String(s===null||s===undefined?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function format_(n,p) { return Number(n).toLocaleString('en-IN',{minimumFractionDigits:p,maximumFractionDigits:p}); }
function pdfHtml_(row,cfg) {
  var esc=escape_,rate=true,logo=LOGO_DATA_;
  var rows=row.items.map(function(i,k){return '<tr><td>'+(k+1)+'</td><td>'+esc(i.commodity)+'<small>'+esc(i.seedClass)+'</small></td><td>'+esc(i.lot)+'</td><td class="num">'+esc(i.bags)+'</td><td class="num">'+format_(i.bagWeightKg,2)+'</td><td class="num">'+format_(i.quantityQtl,3)+'</td>'+(rate?'<td class="num">'+(i.rate===null?'':format_(i.rate,2))+'</td>':'')+'</tr>';}).join('');
  var info=function(label,value){return '<div class="field"><b>'+label+':</b> '+esc(value||'-')+'</div>';};
  var date=String(row.date).split('-').reverse().join('-');
  return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:10pt Arial,sans-serif;color:#202b3a;margin:0}header{height:170px;border-bottom:1px solid #dde2e8;position:relative;margin-bottom:22px}h1{color:#007578;font-size:27pt;padding-top:32px;margin:0}.logo{position:absolute;right:0;top:0;width:184px}.ref{text-align:left;position:absolute;left:0;top:100px;font-size:10pt;line-height:1.6;white-space:nowrap}.ref strong{font-size:12pt}.columns{display:table;width:100%;table-layout:fixed;margin-bottom:24px}.column{display:table-cell;width:50%;vertical-align:top;padding-right:16px}.column:last-child{padding-right:0;padding-left:12px}h2{font-size:12pt;color:#536070;margin:0 0 12px}.name{font-size:14pt;color:#007578;font-weight:bold;margin-bottom:10px}.field{line-height:1.6;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:9pt;margin-top:12px;table-layout:fixed}thead{display:table-header-group}th{background:#eff6f6;text-align:left;padding:10px 5px;font-size:8pt}td{border-bottom:1px solid #dde2e8;padding:12px 5px;vertical-align:top;overflow-wrap:anywhere}tr{page-break-inside:avoid}.num{text-align:right}small{display:block;color:#536070;margin-top:4px;font-size:8pt}.total td{background:#f8fafa;font-weight:bold;color:#007578}.logistics{margin-top:26px;page-break-inside:avoid}.grid{display:table;width:100%;border:1px solid #dde2e8}.grid>div{display:table-cell;width:33.33%;padding:12px;border-right:1px solid #dde2e8;line-height:1.5}.grid b{font-size:9pt;color:#536070}.print-layout{width:100%;border-collapse:collapse;margin:0;table-layout:fixed;font-size:inherit}.print-layout>tbody>tr>td,.print-layout>tfoot>tr>td{padding:0;border:0}.print-layout>tbody>tr{page-break-inside:auto}.print-layout>tfoot{display:table-footer-group}.footer-space{height:42mm}.document-footer{position:fixed;left:0;right:0;bottom:0;height:38mm}.signatures{display:table;width:100%;margin:0 0 18px;page-break-inside:avoid}.signatures>div{display:table-cell;width:33%;padding-right:24px;font-size:9pt;color:#536070}.signatures span{display:block;border-top:1px solid #dde2e8;padding-top:9px}.footer{border-top:3px solid #007578;color:#202b3a;text-align:center;padding:14px 8px;font-size:8pt;line-height:1.6;page-break-inside:avoid}.footer b{font-size:11pt;color:#007578}.cancel{color:#b42318;font-size:14pt;font-weight:bold;margin:12px 0}.cancel small{color:#b42318}.preview{color:#536070;font-size:9pt;margin-bottom:12px}</style></head><body><table class="print-layout"><tbody><tr><td>'+
    (row.status==='DRAFT'?'<div class="preview">DRAFT PREVIEW - NO SERIAL NUMBER ASSIGNED</div>':'')+
    '<header><img class="logo" src="'+logo+'"><h1>Delivery Challan</h1><div class="ref"><div><b>Challan No.:</b> <strong>'+esc(row.number||'Draft')+'</strong></div><div><b>Date:</b> '+esc(date)+'</div></div></header>'+
    (row.status==='CANCELLED'?'<div class="cancel">CANCELLED<small>'+esc(row.cancellationReason)+'</small></div>':'')+
    '<div class="columns"><div class="column"><h2>Consignee Details:</h2><div class="name">'+esc(row.consignee.name)+'</div>'+info('Address',row.consignee.address)+info('State',row.consignee.state)+info('Contact',row.consignee.contact)+info('GSTIN',row.consignee.gstin)+'</div><div class="column"><h2>Shipping Details:</h2>'+info('Delivery name',row.shipping.name)+info('Shipping address',row.shipping.address)+info('Location',row.shipping.location)+info('State',row.shipping.state)+info('Contact',row.shipping.contact)+'</div></div>'+
    '<table><thead><tr><th style="width:6%">S.No.</th><th style="width:25%">Commodity (Class)</th><th style="width:17%">Lot / Batch No.</th><th class="num" style="width:8%">Bags</th><th class="num" style="width:14%">Bag wt. (kg)</th><th class="num" style="width:16%">Quantity (Qtl)</th>'+(rate?'<th class="num" style="width:14%">Rate (Rs/Qtl)</th>':'')+'</tr></thead><tbody>'+rows+'<tr class="total"><td colspan="3">Total Actual Dispatch</td><td class="num">'+row.totalBags+'</td><td></td><td class="num">'+format_(row.totalQtl,3)+'</td>'+(rate?'<td></td>':'')+'</tr></tbody></table>'+
    '<div class="logistics"><h2>Transport &amp; Weighbridge Details:</h2><div class="grid"><div>'+info('Transport name',row.transport.name)+info('Driver name',row.transport.driverName)+'</div><div>'+info('Vehicle number',row.transport.vehicle)+info('Driver mobile',row.transport.driverMobile)+'</div><div>'+info('Kanta name',row.weighbridge.kantaName)+info('Weighbridge slip no.',row.weighbridge.slipNumber)+'</div></div></div>'+
    '</td></tr></tbody><tfoot><tr><td><div class="footer-space"></div></td></tr></tfoot></table><footer class="document-footer"><div class="signatures"><div><span>Prepared By</span>'+esc(row.createdBy||'')+'</div><div><span>Received By / Date</span></div><div><span>Authorised Partner</span>For '+esc(cfg.company.name)+'</div></div>'+
    '<div class="footer"><b>'+esc(cfg.company.name)+'</b><br>'+esc(cfg.company.address)+'<br>Mob: '+esc(cfg.company.phone)+' | Email: '+esc(cfg.company.email)+'</div></footer></body></html>';
}
function pdf_(actor,p) {
  var row=readChallan_(p.id),cfg=settings_(),file;
  if(row.companySnapshot)cfg={company:row.companySnapshot};
  if(row.status==='DRAFT')fail_('VALIDATION','Issue this challan before generating its PDF.');
  if(row.pdfFileId && row.pdfLayoutVersion===PDF_LAYOUT_VERSION_){try{file=DriveApp.getFileById(row.pdfFileId);if(file.isTrashed())file=null;}catch(e){file=null;}}
  if(!file){
    var blob=HtmlService.createHtmlOutput(pdfHtml_(row,cfg)).getAs(MimeType.PDF).setName(row.number.replace(/\//g,'-')+(row.status==='CANCELLED'?'-CANCELLED':'')+'.pdf');
    file=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('PDF_FOLDER_ID')).createFile(blob);
    row.pdfFileId=file.getId();row.pdfUrl=file.getUrl();row.pdfGeneratedAt=now_();row.pdfLayoutVersion=PDF_LAYOUT_VERSION_;put_('Challans',row);syncItems_(row);audit_(actor,'PDF_GENERATED',row.id,{fileId:file.getId(),layoutVersion:PDF_LAYOUT_VERSION_});
  }
  syncItems_(row);
  return {fileName:file.getName(),base64:Utilities.base64Encode(file.getBlob().getBytes()),mimeType:'application/pdf',record:row};
}
