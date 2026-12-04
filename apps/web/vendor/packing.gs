/* Lot preparation only. Counts are cumulative usable quantities for this lot.
 * Printed materials and packing can be completed before departmental tags arrive.
 * Issued (not cancelled) challans consume both packed stock and tag availability. */
var Packing_ = (function () {
  var originalBalances=Inventory_.balances_,originalWorkspace=Inventory_.workspace_;
  var originalSave=Inventory_.save_,originalImport=Inventory_.importCommit_,originalPreview=Inventory_.importPreview_;
  var originalDispatch=Inventory_.validateDispatch_;
  function count(value,label,positive) {
    if(value===null||value===undefined||String(value).trim()==='')fail_('VALIDATION','Enter '+label+'. Use 0 when none are ready.');
    var n=Number(value);if(!Number.isSafeInteger(n)||n<(positive?1:0)||n>10000000)fail_('VALIDATION',label+' must be a '+(positive?'positive':'non-negative')+' whole number.');return n;
  }
  function manager(actor) {role_(actor,['admin','supervisor']);}
  function fresh(lot,actor) {return {schemaVersion:1,targetBags:Number(lot.expectedTags),printedBags:0,printedLabels:0,packedBags:0,plannedAt:now_(),plannedBy:actor.name,updatedAt:now_(),updatedBy:actor.name,requests:[]};}
  function enrich(row) {
    var l=JSON.parse(JSON.stringify(row)),p=l.preparation&&l.preparation.schemaVersion===1?l.preparation:null;
    l.tagRemainingBags=Math.max(0,Number(l.tagsReceived||0)-l.dispatchedBags);
    l.preparationNeedsOpening=!p||p.schemaVersion!==1;
    l.packingTargetBags=p?Number(p.targetBags):Number(l.expectedTags);
    l.packedRemainingBags=p?Math.max(0,Number(p.packedBags)-l.dispatchedBags):0;
    l.printingReady=Boolean(p&&p.printedBags>=p.targetBags&&p.printedLabels>=p.targetBags);
    l.packingStatus=!p?'OPENING_REQUIRED':p.packedBags>=p.targetBags?'PACKED':!l.printingReady?'PRINTING_PENDING':p.startedAt?'PACKING':'READY_TO_PACK';
    l.remainingBags=p?Math.min(l.tagRemainingBags,l.packedRemainingBags):0;
    l.packedOverdrawnBags=p?Math.max(0,l.dispatchedBags-p.packedBags):0;
    l.status=l.active===false?'HOLD':l.overdrawnBags||l.packedOverdrawnBags?'OVERDRAWN':!l.tagsReceived?'AWAITING_TAGS':l.tagRemainingBags===0&&(!p||l.packedRemainingBags===0)?'EXHAUSTED':!p?'PACKING_REVIEW_REQUIRED':l.remainingBags>0?'AVAILABLE':l.tagRemainingBags===0?'TAGS_EXHAUSTED':'AWAITING_PACKING';
    return l;
  }
  function balances(lots,challans) {return originalBalances(lots,challans).map(enrich);}
  function one(id) {var l=balances(all_('Lots'),all_('Challans')).find(function(r){return r.id===id;});if(!l)fail_('NOT_FOUND','Lot not found.');return l;}
  function guardPlan(p,old) {
    if(!old||!old.preparation)return;
    var x=old.preparation;if(!x.printedBags&&!x.printedLabels&&!x.packedBags&&!x.startedAt&&!x.labelPrintingStartedAt&&!x.bagPrintingStartedAt)return;
    var norm=function(v){return clean_(v,200).replace(/\s+/g,' ').toUpperCase();};
    if(norm(p.lotNo)!==norm(old.lotNo)||norm(p.commodity)!==norm(old.commodity)||norm(p.seedClass||'Certified')!==norm(old.seedClass)||Number(p.bagWeightKg)!==Number(old.bagWeightKg)||Number(p.expectedTags)!==Number(old.expectedTags))fail_('PREPARATION_LOCKED','Printing has started for this lot. Its lot number, commodity, class, bag weight and original tag plan cannot be changed. Admin can correct the packing target with a reason.');
  }
  function save(actor,p) {
    var old=p.id?find_('Lots',p.id):null;guardPlan(p,old);
    var saved=originalSave(actor,p),l=find_('Lots',saved.id);
    if(!old)l.preparation=fresh(l,actor);
    else if(l.preparation&&Number(l.expectedTags)!==Number(old.expectedTags)&&!l.preparation.printedBags&&!l.preparation.printedLabels&&!l.preparation.packedBags&&!l.preparation.startedAt)l.preparation.targetBags=Number(l.expectedTags);
    if(l.preparation)put_('Lots',l);return one(l.id);
  }
  function preview(actor,p) {
    // Validate print identity in previews as well as commits. The original import
    // retains its existing per-row validation and never resets received tags.
    var result=originalPreview(actor,p),lots=all_('Lots'),extraErrors=0;
    (p.rows||[]).forEach(function(row,index){try{guardPlan(row,lots.find(function(l){return Inventory_.key_(l.commodity,l.lotNo)===Inventory_.key_(row.commodity,row.lotNo);}));}catch(e){result.errors.push({row:index+1,message:e.message});extraErrors++;}});
    result.summary.errors+=extraErrors;return result;
  }
  function commit(actor,p) {
    var lots=all_('Lots'),ids=Object.create(null);lots.forEach(function(l){ids[l.id]=l;});
    (p.rows||[]).forEach(function(row){guardPlan(row,lots.find(function(l){return Inventory_.key_(l.commodity,l.lotNo)===Inventory_.key_(row.commodity,row.lotNo);}));});
    var result=originalImport(actor,p);
    all_('Lots').forEach(function(l){
      if(!ids[l.id]){l.preparation=fresh(l,actor);put_('Lots',l);}
      else if(l.preparation&&Number(l.expectedTags)!==Number(ids[l.id].expectedTags)&&!l.preparation.printedBags&&!l.preparation.printedLabels&&!l.preparation.packedBags&&!l.preparation.startedAt){l.preparation.targetBags=Number(l.expectedTags);put_('Lots',l);}
    });return result;
  }
  function workspace(actor,p) {
    var result=originalWorkspace(actor,Object.assign({},p,{status:''}));
    result.rows=result.rows.map(enrich).filter(function(l){return !p.status||l.status===p.status;});
    var all=balances(all_('Lots'),all_('Challans'));
    result.summary.available=all.filter(function(l){return l.status==='AVAILABLE';}).length;
    result.summary.remainingBags=all.reduce(function(s,l){return s+(l.status==='AVAILABLE'?l.remainingBags:0);},0);
    result.summary.openingRequired=all.filter(function(l){return l.preparationNeedsOpening&&l.status!=='EXHAUSTED';}).length;
    result.summary.readyToPack=all.filter(function(l){return l.packingStatus==='READY_TO_PACK'&&l.active!==false;}).length;
    result.summary.packedAwaitingTags=all.filter(function(l){return l.packingStatus==='PACKED'&&l.tagRemainingBags===0;}).length;
    result.summary.progress=progress(all,all_('Challans'));
    return result;
  }
  function progress(lots,challans) {
    var total={lots:lots.length,targetBags:0,expectedTags:0,printedLabels:0,printedBags:0,tagsReceived:0,packedBags:0,dispatchedBags:0,packedUndispatchedBags:0,openingRequired:0,recordedLots:0,readyBags:0};
    lots.forEach(function(l){
      total.targetBags+=Number(l.packingTargetBags||l.expectedTags||0);total.expectedTags+=Number(l.expectedTags||0);total.tagsReceived+=Number(l.tagsReceived||0);
      if(l.preparationNeedsOpening)total.openingRequired++;
      else{total.recordedLots++;total.packedUndispatchedBags+=Number(l.packedRemainingBags||0);['printedLabels','printedBags','packedBags'].forEach(function(k){total[k]+=Number(l.preparation[k]||0);});}
      if(l.status==='AVAILABLE')total.readyBags+=Number(l.remainingBags||0);
    });
    challans.filter(function(c){return c.status==='ISSUED';}).forEach(function(c){(c.items||[]).forEach(function(i){total.dispatchedBags+=Number(i.bags||0);});});
    return total;
  }
  function validateDispatch(row,excludeId) {
    originalDispatch(row,excludeId);
    var lots=balances(all_('Lots'),all_('Challans').filter(function(c){return c.id!==excludeId;})),wanted=Object.create(null);
    row.items.forEach(function(i){wanted[i.lotId]=(wanted[i.lotId]||0)+Number(i.bags);});
    Object.keys(wanted).forEach(function(id){var l=lots.find(function(x){return x.id===id;});
      if(l.preparationNeedsOpening)fail_('PACKING_OPENING_REQUIRED','Record the actual opening printing and packing quantities for lot '+l.lotNo+' in Lots & tags before dispatch.');
      if(l.packedOverdrawnBags)fail_('PACKING_BALANCE_CONFLICT','Review packed stock for lot '+l.lotNo+'.');
      if(wanted[id]>l.packedRemainingBags)fail_('INSUFFICIENT_PACKED_STOCK','Lot '+l.lotNo+' has '+l.packedRemainingBags+' packed bags remaining; this challan requests '+wanted[id]+'. Record actual packing in Lots & tags.');
    });
  }
  function update(actor,p) {
    manager(actor);var lot=find_('Lots',p.id);if(!lot)fail_('NOT_FOUND','Lot not found.');
    if(lot.preparation&&lot.preparation.schemaVersion!==1)fail_('VALIDATION','This preparation record needs administrator review.');
    var op=clean_(p.operation,20),requestId=requireText_(p.requestId,'Preparation request id',100);
    if(['opening','printing','labels','bags','start','packed','correct'].indexOf(op)<0)fail_('VALIDATION','Choose a valid preparation action.');
    if(op==='correct')role_(actor,['admin']);
    if(p.confirmCounts!==true)fail_('VALIDATION','Confirm the physical quantities and the matching lot number, commodity, class and bag weight.');
    var fingerprint=hash_(JSON.stringify({operation:op,printedBags:p.printedBags,printedLabels:p.printedLabels,packedBags:p.packedBags,targetBags:p.targetBags,reason:p.reason||''}));
    var prior=lot.preparation&&(lot.preparation.requests||[]).find(function(r){return r.id===requestId;});
    if(prior){if(prior.fingerprint!==fingerprint)fail_('CONFLICT','This request was already used with different quantities. Close and reopen the preparation form.');return one(lot.id);}
    if(Number(p.version)!==Number(lot.version))fail_('STALE','This lot changed on another device. Close this form, refresh the board and try again.');
    var before=lot.preparation?JSON.parse(JSON.stringify(lot.preparation)):null,b=one(lot.id),prep=before?JSON.parse(JSON.stringify(before)):fresh(lot,actor),at=now_();
    if(op==='opening'&&before)fail_('CONFLICT','Opening quantities have already been recorded. Use a printing update or ask admin for a correction.');
    if(op!=='opening'&&!before)fail_('PACKING_OPENING_REQUIRED','Record this lot\'s opening quantities first.');
    if(op==='opening'||op==='correct'){
      prep.targetBags=op==='correct'?count(p.targetBags,'packing target',true):Number(lot.expectedTags);
      prep.printedBags=count(p.printedBags,'usable printed bags');prep.printedLabels=count(p.printedLabels,'usable printed labels');prep.packedBags=count(p.packedBags,'packed bags');
      if(op==='opening'){prep.openingRecordedAt=at;prep.openingRecordedBy=actor.name;}
      if(op==='correct')prep.lastCorrectionReason=requireText_(p.reason,'Correction reason',500);
    }
    if(op==='printing'){
      var bags=count(p.printedBags,'usable printed bags'),labels=count(p.printedLabels,'usable printed labels');
      if(bags<prep.printedBags||labels<prep.printedLabels)fail_('VALIDATION','Printing totals cannot decrease here. Ask admin to record a correction with a reason.');
      prep.printedBags=bags;prep.printedLabels=labels;
    }
    if(op==='labels'||op==='bags'){
      var field=op==='labels'?'printedLabels':'printedBags',value=count(p[field],op==='labels'?'usable printed labels':'usable printed bags');
      if(value<prep[field])fail_('VALIDATION','Printing totals cannot decrease here. Ask admin to record a correction with a reason.');
      prep[field]=value;
      var prefix=op==='labels'?'labelPrinting':'bagPrinting';
      if(!prep[prefix+'StartedAt']){prep[prefix+'StartedAt']=at;prep[prefix+'StartedBy']=actor.name;}
    }
    if(op==='start'||op==='packed'){
      if(lot.active===false)fail_('LOT_UNAVAILABLE','Release this lot\'s hold before packing.');
      if(prep.printedBags<prep.targetBags||prep.printedLabels<prep.targetBags)fail_('PRINTING_PENDING','All '+prep.targetBags+' bags and labels must be printed and checked before packing starts or continues. Departmental tags may still be pending.');
      if(op==='start'&&!prep.startedAt){prep.startedAt=at;prep.startedBy=actor.name;}
      if(op==='packed'){
        if(!prep.startedAt)fail_('PACKING_NOT_STARTED','Confirm Start packing before recording packed bags.');
        var packed=count(p.packedBags,'total packed bags');if(packed<prep.packedBags)fail_('VALIDATION','Packed totals cannot decrease here. Ask admin for a correction.');prep.packedBags=packed;
      }
    }
    if(prep.packedBags>prep.printedBags||prep.packedBags>prep.printedLabels)fail_('VALIDATION','Packed bags cannot exceed usable printed bags or labels.');
    if(prep.packedBags<b.dispatchedBags||prep.printedBags<b.dispatchedBags||prep.printedLabels<b.dispatchedBags||prep.targetBags<b.dispatchedBags)fail_('CONFLICT','Quantities cannot be less than the '+b.dispatchedBags+' bags already dispatched. Include previously packed and dispatched bags in cumulative totals.');
    if(prep.packedBags>prep.targetBags)fail_('VALIDATION','Packed bags cannot exceed the packing target.');
    if(prep.packedBags>0&&!prep.startedAt){prep.startedAt=at;prep.startedBy=actor.name;prep.startedFromOpening=op==='opening';}
    if(!before||prep.printedBags!==before.printedBags){prep.bagsUpdatedAt=at;prep.bagsUpdatedBy=actor.name;}
    if(!before||prep.printedLabels!==before.printedLabels){prep.labelsUpdatedAt=at;prep.labelsUpdatedBy=actor.name;}
    if(!before||prep.packedBags!==before.packedBags){prep.packedUpdatedAt=at;prep.packedUpdatedBy=actor.name;}
    prep.updatedAt=at;prep.updatedBy=actor.name;
    prep.requests=(prep.requests||[]).concat([{id:requestId,fingerprint:fingerprint,at:at}]).slice(-20);
    lot.preparation=prep;lot.version=Number(lot.version||0)+1;lot.updatedAt=at;put_('Lots',lot);
    var brief=function(x){return x?{targetBags:x.targetBags,printedBags:x.printedBags,printedLabels:x.printedLabels,packedBags:x.packedBags,startedAt:x.startedAt||null,labelPrintingStartedAt:x.labelPrintingStartedAt||null,bagPrintingStartedAt:x.bagPrintingStartedAt||null}:null;};
    audit_(actor,'LOT_PREPARATION_'+op.toUpperCase(),lot.id,{before:brief(before),after:brief(prep),reason:op==='correct'?prep.lastCorrectionReason:''});
    return one(lot.id);
  }
  Inventory_.balances_=balances;Inventory_.workspace_=workspace;Inventory_.save_=save;
  Inventory_.importPreview_=preview;Inventory_.importCommit_=commit;Inventory_.validateDispatch_=validateDispatch;
  ['receive_','adjust_','setActive_'].forEach(function(name){var original=Inventory_[name];Inventory_[name]=function(actor,p){return enrich(original(actor,p));};});
  return {update_:update,progress_:function(){return progress(balances(all_('Lots'),all_('Challans')),all_('Challans'));}};
})();
// Adds read-only lot progress to the dashboard without changing other metrics.
var originalLotProgressSnapshot_=snapshot_;
snapshot_=function(actor){var result=originalLotProgressSnapshot_(actor);result.lotProgress=Packing_.progress_();return result;};
