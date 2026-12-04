  // Lot preparation UI. Existing navigation, billing, reports and challan views
  // retain their original implementations.
  let preparationFilter='all',preparationEdit=null,preparationOperation='',preparationRequest='';
  const packingLabels={OPENING_REQUIRED:'Opening quantities needed',PRINTING_PENDING:'Printing pending',READY_TO_PACK:'Ready to pack',PACKING:'Packing in progress',PACKED:'Packed'};
  Object.assign(lotStates,{PACKING_REVIEW_REQUIRED:'Opening quantities needed',AWAITING_PACKING:'Awaiting packed stock',TAGS_EXHAUSTED:'No tags remaining'});
  function preparationMeter(label,value,target,unknown){
    const ratio=unknown?0:Math.min(100,100*Number(value||0)/Math.max(1,target));
    return '<div class="prep-material"><div class="prep-material-label"><span>'+e(label)+'</span><strong>'+(unknown?'Not recorded':n(value)+' / '+n(target))+'</strong></div><div class="prep-progress" role="progressbar" aria-label="'+e(label)+'" aria-valuemin="0" aria-valuemax="'+target+'" '+(unknown?'aria-valuetext="Not recorded"':'aria-valuenow="'+Math.min(Number(value||0),target)+'" aria-valuetext="'+n(value)+' of '+n(target)+'"')+'><span style="width:'+ratio+'%"></span></div></div>';
  }
  function preparationDispatchLabel(l){
    if(l.status==='AVAILABLE')return n(l.remainingBags)+' bags ready';
    if(l.status==='HOLD')return 'Lot on hold';
    if(l.status==='OVERDRAWN')return 'Review stock balance';
    if(!l.tagsReceived)return 'Waiting for departmental tags';
    if(l.preparationNeedsOpening)return 'Opening quantities needed';
    if(l.status==='EXHAUSTED')return 'All stock dispatched';
    if(l.tagRemainingBags===0)return 'No tags remaining';
    return 'Waiting for packed bags';
  }
  lotCard=function(l){
    const p=l.preparation,unknown=l.preparationNeedsOpening,target=l.packingTargetBags||l.expectedTags;
    const expected=!l.tagsReceived,movable=expected&&l.active!==false&&canManageLots();
    let actions='';
    if(canManageLots()){
      if(unknown)actions=button('Record opening quantities','feature-prep-opening','primary','data-id="'+e(l.id)+'"');
      else{
        if(l.packingStatus==='READY_TO_PACK'&&l.active!==false)actions+=button('Start packing','feature-prep-start','primary','data-id="'+e(l.id)+'"');
        if(p.startedAt&&p.packedBags<target&&l.printingReady&&l.active!==false)actions+=button('Record packed bags','feature-prep-packed','primary','data-id="'+e(l.id)+'"');
        actions+=button('Update printing','feature-prep-printing',l.packingStatus==='PRINTING_PENDING'?'primary':'','data-id="'+e(l.id)+'"');
      }
      if(movable)actions+=button('Receive departmental tags','feature-lot-receive','','data-id="'+e(l.id)+'" data-busy');
    }
    const history=p?'<details class="prep-updates"><summary>Last preparation updates</summary><dl>'+[['Bags',p.bagsUpdatedAt,p.bagsUpdatedBy],['Labels',p.labelsUpdatedAt,p.labelsUpdatedBy],['Packing started',p.startedAt,p.startedBy],['Packed quantity',p.packedUpdatedAt,p.packedUpdatedBy]].filter(r=>r[1]).map(r=>'<div><dt>'+e(r[0])+'</dt><dd>'+e(new Date(r[1]).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' · '+e(r[2]||'')+'</dd></div>').join('')+'</dl></details>':'';
    const options=boardOptions(l).replace('</div></details>',(snapshot.user.role==='admin'&&!unknown?button('Correct preparation counts','feature-prep-correct','small','data-id="'+e(l.id)+'"'):'')+'</div></details>');
    return '<article class="lot-card lot-preparation '+(movable?'can-drag':'')+'" data-board-lot="'+e(l.id)+'" '+(movable?'draggable="true"':'')+' aria-label="Lot '+e(l.lotNo)+'"><div class="lot-card-title"><h3>'+e(l.lotNo)+'</h3>'+(movable?'<span class="lot-grip" aria-hidden="true">'+icon('box')+'</span>':'')+'</div><p class="lot-commodity">'+e(l.commodity)+'</p><p class="lot-meta">'+e(l.seedClass)+' · '+n(l.bagWeightKg,2)+' kg per bag</p><div class="prep-target"><span>Packing target</span><strong>'+n(target)+' bags</strong></div><div class="prep-materials">'+preparationMeter('Bags printed',p?.printedBags,target,unknown)+preparationMeter('Labels printed',p?.printedLabels,target,unknown)+preparationMeter('Bags packed',p?.packedBags,target,unknown)+'</div><div class="prep-tags"><span>Departmental tags</span><strong>'+(l.tagsReceived?n(l.tagsReceived)+' received':'Expected · '+n(l.expectedTags))+'</strong></div><div class="prep-statuses"><div><span>Packing</span><strong class="status '+(l.packingStatus==='PACKED'||l.packingStatus==='READY_TO_PACK'?'verified':'pending')+'">'+e(l.active===false?'On hold':packingLabels[l.packingStatus]||l.packingStatus)+'</strong></div><div><span>Dispatch</span><strong class="status '+(l.status==='AVAILABLE'?'verified':'pending')+'">'+e(preparationDispatchLabel(l))+'</strong></div></div><p class="lot-meta">'+n(l.dispatchedBags)+' bags dispatched'+(!unknown?' · '+n(l.packedRemainingBags)+' packed bags remaining':'')+'</p>'+(l.overdrawnBags||l.packedOverdrawnBags?'<p class="notice error">Review the dispatched quantity against tags and packed stock.</p>':'')+'<div class="prep-actions">'+actions+'</div>'+history+options+'</article>';
  };
  const originalPreparationLotsView=lotsView;
  lotsView=function(){
    const original=lotData;
    if(original&&preparationFilter!=='all')lotData={...original,rows:original.rows.filter(l=>preparationFilter==='awaiting-tags'?l.packingStatus==='PACKED'&&l.tagRemainingBags===0:preparationFilter==='dispatch'?l.status==='AVAILABLE':l.packingStatus===preparationFilter)};
    let html;try{html=originalPreparationLotsView();}finally{lotData=original;}
    const choices=[['all','All preparation stages'],['OPENING_REQUIRED','Opening quantities needed'],['PRINTING_PENDING','Printing pending'],['READY_TO_PACK','Ready to pack'],['PACKING','Packing in progress'],['awaiting-tags','Packed — waiting for tags'],['dispatch','Ready for dispatch']];
    const filter='<div class="prep-toolbar"><div class="field"><label for="lot-preparation-filter">Preparation stage</label><select id="lot-preparation-filter">'+choices.map(([value,label])=>'<option value="'+value+'" '+(preparationFilter===value?'selected':'')+'>'+e(label)+'</option>').join('')+'</select></div><p class="caption muted">Print bags and labels together. Pack the whole lot when both are ready; dispatch waits for received tags.</p></div>';
    if(preparationFilter!=='all')html=html.replace('Add your expected lots','No lots in this stage').replace('Upload the expected lot list or add a lot.','Choose another preparation stage to see the other lots.').replace('No tags received yet','No lots in this stage').replace('Move a lot here when all its departmental tags arrive.','Choose another preparation stage to see the other lots.');
    return html.replace('<div class="lot-board-toolbar">',filter+'<div class="lot-board-toolbar">');
  };
  function preparationDialog(l,operation){
    if(!l)throw new Error('Refresh the board and select this lot again.');
    preparationEdit=l;preparationOperation=operation;preparationRequest=uid();
    const p=l.preparation||{},opening=operation==='opening',correct=operation==='correct',target=l.packingTargetBags||l.expectedTags;
    const titles={opening:'Record opening quantities',printing:'Update printing',labels:'Print labels',bags:'Print bags',start:'Start packing',packed:'Record packed bags',correct:'Correct preparation counts'};
    let content='<div class="lot-receipt-lot"><strong>'+e(l.lotNo)+'</strong><p>'+e(l.commodity)+' · '+e(l.seedClass)+' · '+n(l.bagWeightKg,2)+' kg per bag</p><span>Whole-lot packing target: '+n(target)+' bags</span></div><div id="prep-dialog-error" role="alert"></div>';
    if(operation==='printing'||opening||correct){
      content+='<p class="caption prep-form-help">Enter cumulative usable totals for this lot, including bags and labels already packed or dispatched. These totals replace the displayed counts.</p><div class="form-grid">'+(correct?input('targetBags','Packing target (bags)',target,'number',false,'min="1" step="1" inputmode="numeric"'):'')+input('printedBags','Usable printed bags',opening?'':p.printedBags,'number',false,'min="0" step="1" inputmode="numeric"')+input('printedLabels','Usable printed labels',opening?'':p.printedLabels,'number',false,'min="0" step="1" inputmode="numeric"')+((opening||correct)?input('packedBags','Total bags already packed',opening?'':p.packedBags,'number',false,'min="0" step="1" inputmode="numeric"'):'')+'</div>';
      if(opening)content+='<p class="caption prep-form-help">Enter 0 explicitly where none are ready. '+(l.dispatchedBags?n(l.dispatchedBags)+' previously dispatched bags must be included in each total.':'Opening quantities must reflect the stock you have physically checked.')+'</p>';
      if(correct)content+=input('reason','Reason for correction','','text',false,'maxlength="500"');
    }
    if(operation==='labels'||operation==='bags'){
      const labels=operation==='labels',key=labels?'printedLabels':'printedBags';
      content+='<p class="caption prep-form-help">Enter the actual cumulative usable '+(labels?'labels':'bags')+' printed for this lot. Include quantities already packed or dispatched. Save 0 to record that the printing job has started with no completed output.</p>'+input(key,labels?'Total usable labels printed':'Total usable bags printed',p[key],'number',false,'min="'+Number(p[key]||0)+'" step="1" inputmode="numeric"');
    }
    if(operation==='start')content+='<div class="notice">All '+n(target)+' bags and labels must be printed and checked before starting. Departmental tags may still be pending.</div><div class="prep-dialog-totals"><span>Bags printed: '+n(p.printedBags)+'</span><span>Labels printed: '+n(p.printedLabels)+'</span><span>Departmental tags: '+(l.tagsReceived?n(l.tagsReceived)+' received':'Pending')+'</span></div>';
    if(operation==='packed')content+='<p class="caption prep-form-help">Record the total packed to date, including '+n(p.packedBags)+' already recorded. This does not add tags or issue a challan.</p>'+input('packedBags','Total bags packed to date',p.packedBags,'number',false,'min="'+p.packedBags+'" max="'+target+'" step="1" inputmode="numeric"');
    content+='<label class="prep-confirm"><input id="prep-confirm-counts" type="checkbox"><span>I checked the physical quantities and the matching lot number, commodity, class and bag weight.</span></label>';
    modal(titles[operation],content,button('Cancel','close-modal')+button(operation==='start'?'Confirm start':'Save quantities','feature-prep-save','primary','data-busy'),true);
  }
  const originalPreparationFeatureAction=featureAction;
  featureAction=async function(el){
    const action=el.dataset.action;
    if(!action.startsWith('feature-prep-'))return originalPreparationFeatureAction(el);
    if(action==='feature-prep-save'){
      try{
        await rpc('updateLotPreparation',{...modalValues(),id:preparationEdit.id,version:preparationEdit.version,operation:preparationOperation,requestId:preparationRequest,confirmCounts:document.querySelector('#prep-confirm-counts').checked});
        closeModal();snapshot=await rpc('snapshot');await loadLots();toast('Lot preparation updated. Dispatch availability checked.');
      }catch(err){const out=document.querySelector('#prep-dialog-error');if(out)out.innerHTML='<div class="notice error">'+e(err.message)+'</div>';throw err;}
      return;
    }
    const operation=action.slice('feature-prep-'.length),lot=lotData?.rows.find(row=>row.id===el.dataset.id);
    return preparationDialog(lot,operation);
  };
  document.addEventListener('change',event=>{if(event.target.id==='lot-preparation-filter'){preparationFilter=event.target.value;lotVisible={expected:30,received:30,completed:20};render();}});
