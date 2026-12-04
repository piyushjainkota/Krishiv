/* Lot and tag control. Balances derive from canonical issued challans, so an
 * interrupted item-index write cannot make already-dispatched bags available. */
var Inventory_ = (function () {
  function norm(v) { return clean_(v,200).replace(/\s+/g,' ').toUpperCase(); }
  function key(commodity,lotNo) { return norm(commodity)+'|'+norm(lotNo); }
  function integer(v,label,zero) { var n=Number(v);if(!Number.isInteger(n)||n<(zero?0:1)||n>10000000)fail_('VALIDATION',label+' must be a '+(zero?'non-negative':'positive')+' whole number.');return n; }
  function today() { return Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'); }
  function manager(actor) { role_(actor,['admin','supervisor']); }
  function usage(challans) {
    var ids=Object.create(null),legacy=Object.create(null);
    challans.filter(function(c){return c.status==='ISSUED';}).forEach(function(c){(c.items||[]).forEach(function(i){var map=i.lotId?ids:legacy,k=i.lotId||key(i.commodity,i.lot);map[k]=(map[k]||0)+Number(i.bags||0);});});
    return {ids:ids,legacy:legacy};
  }
  function balance(lot,u) {
    var r=JSON.parse(JSON.stringify(lot));r.dispatchedBags=(u.ids[r.id]||0)+(u.legacy[key(r.commodity,r.lotNo)]||0);
    r.remainingBags=Math.max(0,Number(r.tagsReceived||0)-r.dispatchedBags);r.overdrawnBags=Math.max(0,r.dispatchedBags-Number(r.tagsReceived||0));
    r.status=r.active===false?'HOLD':!r.tagsReceived?'AWAITING_TAGS':r.overdrawnBags?'OVERDRAWN':r.remainingBags===0?'EXHAUSTED':'AVAILABLE';return r;
  }
  function balances(lots,challans) { var u=usage(challans);return lots.map(function(l){return balance(l,u);}); }
  function prepare(p,old,lots) {
    var l={id:old?old.id:id_(),lotNo:requireText_(p.lotNo,'Lot number',100),commodity:requireText_(p.commodity,'Commodity',160),seedClass:requireText_(p.seedClass||'Certified','Class',80),bagWeightKg:Number(p.bagWeightKg),expectedTags:integer(p.expectedTags,'Expected tags'),tagsReceived:old?Number(old.tagsReceived||0):0,active:old?old.active!==false:true,createdAt:old?old.createdAt:now_(),createdBy:old?old.createdBy:p.actorName,updatedAt:now_(),version:old?old.version+1:1};
    if(!isFinite(l.bagWeightKg)||l.bagWeightKg<=0||l.bagWeightKg>1000)fail_('VALIDATION','Enter a fixed bag weight greater than zero and no more than 1,000 kg.');
    if(lots.some(function(x){return x.id!==l.id&&key(x.commodity,x.lotNo)===key(l.commodity,l.lotNo);}))fail_('CONFLICT','This commodity and lot number already exist. Use the existing lot.');
    if(old){Object.keys(old).forEach(function(k){if(l[k]===undefined)l[k]=old[k];});if(old.tagsReceived&&(key(old.commodity,old.lotNo)!==key(l.commodity,l.lotNo)||old.seedClass!==l.seedClass||old.bagWeightKg!==l.bagWeightKg||old.expectedTags!==l.expectedTags))fail_('CONFLICT','Lot identity, weight and expected tags are fixed after receipt. Admin can correct the received tag count with a reason.');}
    return l;
  }
  function applyReceipt(l,p,actor,lots) {
    var count=integer(p.tagsReceived,'Received tags'),date=clean_(p.receiptDate,10),ref=requireText_(p.receiptReference,'Receipt reference',120);
    if(!validDate_(date)||date>today())fail_('VALIDATION','Use the actual tag receipt date, today or earlier.');
    if(l.tagsReceived){if(l.tagsReceived===count&&l.receiptDate===date&&norm(l.receiptReference)===norm(ref))return {lot:l,duplicate:true};fail_('CONFLICT','This lot already has a full tag receipt. Do not add its tags again; ask admin to record a correction.');}
    if(p.confirmComplete!==true)fail_('VALIDATION','Confirm that all departmental tags for this lot have actually been received.');
    if(count!==l.expectedTags&&p.confirmDifference!==true)fail_('VALIDATION','Received tags differ from the plan. Review and confirm the actual full-lot count.');
    l=JSON.parse(JSON.stringify(l));l.tagsReceived=count;l.receiptDate=date;l.receiptReference=ref;l.receivedBy=actor.name;l.receivedAt=now_();l.updatedAt=now_();l.version=(l.version||0)+1;return {lot:l,duplicate:false};
  }
  function workspace(actor,p) {
    var rows=balances(all_('Lots'),all_('Challans')),q=norm(p.query||''),state=clean_(p.status,30);
    var filtered=rows.filter(function(l){return (!state||l.status===state)&&(!q||norm(l.lotNo+' '+l.commodity+' '+l.seedClass).indexOf(q)>=0);}).sort(function(a,b){return b.updatedAt.localeCompare(a.updatedAt);});
    return {rows:filtered,canManage:['admin','supervisor'].indexOf(actor.role)>=0,canCorrect:actor.role==='admin',enabled:settings_().inventoryEnabled===true,summary:{planned:rows.length,awaiting:rows.filter(function(l){return l.status==='AWAITING_TAGS';}).length,available:rows.filter(function(l){return l.status==='AVAILABLE';}).length,remainingBags:rows.reduce(function(s,l){return s+(l.status==='AVAILABLE'?l.remainingBags:0);},0),overdrawn:rows.filter(function(l){return l.status==='OVERDRAWN';}).length},refreshedAt:now_()};
  }
  function save(actor,p) {
    manager(actor);var lots=all_('Lots'),old=p.id?lots.find(function(l){return l.id===p.id;}):null;
    if(p.id&&!old)fail_('NOT_FOUND','Lot not found.');if(old&&Number(p.version)!==old.version)fail_('STALE','This lot changed on another device. Refresh it.');
    var l=prepare(Object.assign({},p,{actorName:actor.name}),old,lots);put_('Lots',l);audit_(actor,old?'LOT_PLAN_UPDATED':'LOT_PLANNED',l.id,{lotNo:l.lotNo,expectedTags:l.expectedTags});return balance(l,usage(all_('Challans')));
  }
  function receive(actor,p) {
    manager(actor);var l=find_('Lots',p.id);if(!l)fail_('NOT_FOUND','Lot not found.');
    var result=applyReceipt(l,p,actor,all_('Lots'));if(!result.duplicate){put_('Lots',result.lot);audit_(actor,'LOT_TAGS_RECEIVED',l.id,{tags:result.lot.tagsReceived,receipt:result.lot.receiptReference,date:result.lot.receiptDate});}
    return balance(result.lot,usage(all_('Challans')));
  }
  function adjust(actor,p) {
    role_(actor,['admin']);var l=find_('Lots',p.id);if(!l||!l.tagsReceived)fail_('VALIDATION','Receive this lot before correcting its tag count.');
    var count=integer(p.tagsReceived,'Corrected received tag count'),reason=requireText_(p.reason,'Correction reason',500),u=usage(all_('Challans')),b=balance(l,u);
    if(count<b.dispatchedBags)fail_('CONFLICT','The corrected tag count cannot be less than the '+b.dispatchedBags+' bags already dispatched.');
    var before=l.tagsReceived;l.tagsReceived=count;l.version++;l.updatedAt=now_();put_('Lots',l);audit_(actor,'LOT_TAG_COUNT_CORRECTED',l.id,{before:before,after:count,reason:reason});return balance(l,u);
  }
  function setActive(actor,p) {manager(actor);if(typeof p.active!=='boolean')fail_('VALIDATION','Choose whether to hold or release the lot.');var l=find_('Lots',p.id);if(!l)fail_('NOT_FOUND','Lot not found.');var reason=requireText_(p.reason,'Hold / release reason',500);l.active=p.active===true;l.updatedAt=now_();l.version++;put_('Lots',l);audit_(actor,l.active?'LOT_HOLD_RELEASED':'LOT_PUT_ON_HOLD',l.id,{reason:reason});return balance(l,usage(all_('Challans')));}
  function validateDispatch(row,excludeId) {
    var lots=balances(all_('Lots'),all_('Challans').filter(function(c){return c.id!==excludeId;})),wanted=Object.create(null);
    row.items.forEach(function(i){var l=lots.find(function(x){return x.id===i.lotId;});if(!l)fail_('LOT_REQUIRED','Choose a received lot from the list for every item.');
      if(l.status!=='AVAILABLE')fail_('LOT_UNAVAILABLE','Lot '+l.lotNo+' is awaiting tags, on hold or exhausted. Refresh and choose an available lot.');
      if(norm(i.lot)!==norm(l.lotNo)||norm(i.commodity)!==norm(l.commodity)||norm(i.seedClass)!==norm(l.seedClass)||Number(i.bagWeightKg)!==l.bagWeightKg)fail_('LOT_MISMATCH','Item details must match the selected lot, including its fixed bag weight. Reselect the lot.');
      wanted[l.id]=(wanted[l.id]||0)+i.bags;
    });
    Object.keys(wanted).forEach(function(id){var l=lots.find(function(x){return x.id===id;});if(wanted[id]>l.remainingBags)fail_('INSUFFICIENT_TAGS','Lot '+l.lotNo+' has '+l.remainingBags+' bags available against received tags; this challan requests '+wanted[id]+'.');});
  }
  function importPlan(actor,p) {
    manager(actor);if(!Array.isArray(p.rows)||!p.rows.length||p.rows.length>1000)fail_('VALIDATION','Import between one and 1,000 lots at a time.');
    var lots=all_('Lots'),seen=Object.create(null),ops=[],errors=[],u=usage(all_('Challans'));
    p.rows.forEach(function(r,index){try{
      if(p.expectedOnly===true&&Number(r.tagsReceived||0)!==0)fail_('VALIDATION','Upload expected lots without received tags. Move each lot to Received tags when the department supplies its tags.');
      var k=key(r.commodity,r.lotNo);if(seen[k])fail_('VALIDATION','The same lot appears more than once in this file.');seen[k]=true;
      var old=lots.find(function(l){return key(l.commodity,l.lotNo)===k;})||null;
      var candidate=prepare(Object.assign({},r,{actorName:actor.name}),old,lots);
      var hasReceipt=clean_(r.tagsReceived,30)!==''&&Number(r.tagsReceived)!==0,duplicate=false;
      if(hasReceipt){var received=applyReceipt(candidate,Object.assign({},r,{confirmComplete:true,confirmDifference:p.confirmDifference===true}),actor,lots);candidate=received.lot;duplicate=received.duplicate;}
      var unchanged=Boolean(old&&['lotNo','commodity','seedClass','bagWeightKg','expectedTags','tagsReceived','receiptDate','receiptReference'].every(function(f){return (old[f]||'')===(candidate[f]||'');}));
      if(unchanged)candidate=old;
      ops.push({row:index+1,lot:candidate,isNew:!old,received:hasReceipt&&!duplicate&&!unchanged,unchanged:unchanged,balance:balance(candidate,u)});
    }catch(e){errors.push({row:index+1,message:e.code?e.message:'Invalid lot row.'});}});
    return {operations:ops,errors:errors,summary:{rows:p.rows.length,newLots:ops.filter(function(o){return o.isNew;}).length,receipts:ops.filter(function(o){return o.received;}).length,unchanged:ops.filter(function(o){return o.unchanged;}).length,errors:errors.length}};
  }
  function importPreview(actor,p) {var plan=importPlan(actor,p);return {summary:plan.summary,errors:plan.errors.slice(0,100),rows:plan.operations.map(function(o){return {row:o.row,lotNo:o.lot.lotNo,commodity:o.lot.commodity,expectedTags:o.lot.expectedTags,tagsReceived:o.lot.tagsReceived,status:o.balance.status,remainingBags:o.balance.remainingBags,unchanged:o.unchanged};})};}
  function writeLots(lots) {
    var fields=['id','lotNo','commodity','seedClass','bagWeightKg','expectedTags','tagsReceived','receiptDate','receiptReference','active'];
    var values=lots.map(function(l){var json=JSON.stringify(l);if(json.length>45000)fail_('LIMIT','A lot record is too large.');return fields.map(function(k){return sheetCell_(l[k]);}).concat([json]);});
    if(values.length){var sh=database_().getSheetByName('Lots');ensureRows_(sh,values.length+1);sh.getRange(2,1,values.length,TABLES_.Lots.length).setValues(values);}
  }
  function importCommit(actor,p) {
    manager(actor);var requestId=requireText_(p.requestId,'Import request id',100),prior=find_('LotImports',requestId);if(prior)return prior.summary;
    var plan=importPlan(actor,p);if(plan.errors.length)fail_('VALIDATION','Correct all lot import errors before applying this file.');
    if(plan.summary.receipts&&p.confirmComplete!==true)fail_('VALIDATION','Confirm that all tags for the received lots have actually arrived.');
    var lots=all_('Lots');plan.operations.forEach(function(o){if(o.unchanged)return;o.lot.lastImportId=requestId;var index=lots.findIndex(function(l){return l.id===o.lot.id;});if(index<0)lots.push(o.lot);else lots[index]=o.lot;});
    if(plan.operations.some(function(o){return !o.unchanged;}))writeLots(lots);
    var result=Object.assign({},plan.summary,{importedAt:now_()});put_('LotImports',{id:requestId,fileName:clean_(p.fileName,200),importedAt:result.importedAt,importedBy:actor.name,summary:result});audit_(actor,'LOTS_IMPORTED',requestId,result);return result;
  }
  return {key_:key,balances_:balances,workspace_:workspace,save_:save,receive_:receive,adjust_:adjust,setActive_:setActive,validateDispatch_:validateDispatch,importPreview_:importPreview,importCommit_:importCommit};
})();

// Run once as the verified business owner after reviewing Google's new scopes.
function setupExpansionWorkspace() {
  if(activeEmail_()!==OWNER_EMAIL_)fail_('FORBIDDEN','Run expansion setup with the business Google account.');
  var resources=install_();
  var quota=MailApp.getRemainingDailyQuota(); // Validates send-only email authorisation without sending a test email.
  var existing=ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='dailyDispatchEmail_';});
  var trigger=existing[0]||ScriptApp.newTrigger('dailyDispatchEmail_').timeBased().everyMinutes(5).create();
  existing.slice(1).forEach(function(t){ScriptApp.deleteTrigger(t);});
  locked_(function(){var cfg=settings_();cfg.inventoryEnabled=true;cfg.expansionVersion=1;cfg.dailyEmail={enabled:true,recipient:OWNER_EMAIL_,hour:8,minute:0,timeZone:'Asia/Kolkata',triggerId:trigger.getUniqueId(),activatedAt:now_()};put_('Settings',cfg);audit_({id:'owner',name:'Piyush Industries'},'EXPANSION_ACTIVATED','workspace',{inventory:true,recipient:OWNER_EMAIL_,time:'08:00 Asia/Kolkata'});});
  var result={databaseUrl:resources.databaseUrl,inventoryEnabled:true,recipient:OWNER_EMAIL_,time:'08:00 IST, first scheduler check after 08:00',remainingEmailRecipients:quota};console.log(JSON.stringify(result));return result;
}
