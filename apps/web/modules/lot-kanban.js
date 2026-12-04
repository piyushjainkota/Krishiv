  // A derived workflow board. Moving a card opens the existing validated form;

  // column position never writes quantities or changes dispatch eligibility.

  let lotBoardStage='expected',lotBoardFilter='all',lotBoardDrag='';

  const lotBoardLimits={expected:12,labels:12,bags:12,tags:12,packing:12,dispatch:12,completed:12};

  const lotBoardStages=[

    {id:'expected',title:'Expected lot',help:'Plan received; prepare the lot',empty:'No expected lots'},

    {id:'labels',title:'Printing labels',help:'One usable label per bag',empty:'No label printing pending'},

    {id:'bags',title:'Printing bags',help:'Lot-specific printed bags',empty:'No bag printing pending'},

    {id:'tags',title:'Departmental tags',help:'Confirm the full-lot receipt',empty:'No tag receipts pending'},

    {id:'packing',title:'Bags packed',help:'Record actual packing progress',empty:'No packing pending'},

    {id:'dispatch',title:'Dispatch',help:'Packed stock with received tags',empty:'No lots ready to dispatch'}

  ];

  function lotPreparationStage(l){

    const p=l.preparation,target=Number(l.packingTargetBags||l.expectedTags);

    if(l.preparationNeedsOpening||!p)return 'expected';

    if(!p.labelPrintingStartedAt&&!p.bagPrintingStartedAt&&!p.printedLabels&&!p.printedBags&&!p.packedBags)return 'expected';

    if(p.printedLabels<target)return 'labels';

    if(p.printedBags<target)return 'bags';

    if(!l.tagsReceived||l.tagRemainingBags===0&&l.status!=='EXHAUSTED')return 'tags';

    if(p.packedBags<target)return 'packing';

    return 'dispatch';

  }

  function lotKanbanOperation(l,target){

    if(!canManageLots()||l.active===false||l.status==='EXHAUSTED')return '';

    if(l.preparationNeedsOpening)return target==='labels'?'opening':'';

    const current=lotPreparationStage(l);

    if(current==='expected'&&target==='labels')return 'labels';

    if(current==='labels'&&target==='bags')return 'labels';

    if(current==='bags'&&target==='tags')return 'bags';

    if(current==='tags'&&target==='packing'&&!l.tagsReceived)return 'receive';

    if(current==='packing'&&target==='dispatch')return l.preparation.startedAt?'packed':'start';

    return '';

  }

  function lotKanbanOpen(l,operation){

    if(!l)throw new Error('Refresh the board and select the lot again.');

    if(operation==='dispatch'){

      if(l.status!=='AVAILABLE'||snapshot.user.role==='accountant')throw new Error('This lot is not available for dispatch.');

      startForm();return;

    }

    if(operation==='receive')return receiveDialog(l);

    return preparationDialog(l,operation);

  }

  function lotKanbanPrimary(l){

    if(l.active===false||l.status==='EXHAUSTED')return null;

    const stage=lotPreparationStage(l);

    if(stage==='dispatch'&&l.status==='AVAILABLE'&&snapshot.user.role!=='accountant')return ['Create challan','dispatch'];

    if(!canManageLots())return null;

    if(l.preparationNeedsOpening)return ['Record opening quantities','opening'];

    if(stage==='expected')return ['Start label printing','labels'];

    if(stage==='labels')return ['Update labels printed','labels'];

    if(stage==='bags')return ['Update bags printed','bags'];

    if(stage==='tags'&&!l.tagsReceived)return ['Receive departmental tags','receive'];

    if(stage==='packing')return l.preparation.startedAt?['Record packed bags','packed']:['Start packing','start'];

    return null;

  }

  function lotProgressPanel(progress,context='board'){

    if(!progress)return '';

    const p=progress,unknown=p.openingRequired>0&&p.recordedLots===0;

    const cells=[

      ['Expected bags',p.targetBags,p.targetBags,false,'planned'],

      ['Labels printed',p.printedLabels,p.targetBags,unknown,'labels'],

      ['Bags printed',p.printedBags,p.targetBags,unknown,'bags'],

      ['Tags received',p.tagsReceived,p.expectedTags,false,'tags'],

      ['Bags packed',p.packedBags,p.targetBags,unknown,'packing'],
      ['Packed, not dispatched',p.packedUndispatchedBags,p.packedBags,unknown,'packed-stock'],

      ['Bags dispatched',p.dispatchedBags,p.targetBags,false,'dispatch']

    ];

    return '<section class="lp-dashboard" aria-label="Lot process progress"><div class="lp-dashboard-heading"><div><h2>Lot process progress</h2><p>All lots · cumulative recorded quantities</p></div>'+ (context==='home'?button('Open process board','nav','small','data-view="lots"'):'')+'</div><div class="lp-totals">'+cells.map(([label,value,target,missing,id])=>{

      const ratio=Math.max(0,Math.min(100,100*Number(value||0)/Math.max(1,Number(target||0))));

      return '<article class="lp-total lp-total-'+id+'" aria-label="'+e(label)+'"><span>'+e(label)+'</span><strong>'+(missing?'—':n(value))+'</strong><small>'+(missing?'Opening quantities pending':id==='planned'?n(p.lots)+' lots':id==='packed-stock'?'Current packed stock':n(target)+' '+(id==='tags'?'tags expected':'bags planned'))+'</small><div class="lp-total-track" role="progressbar" aria-label="'+e(label)+'" aria-valuemin="0" aria-valuemax="100" '+(missing?'aria-valuetext="Not recorded"':'aria-valuenow="'+ratio+'" aria-valuetext="'+n(value)+' recorded"')+'><span style="width:'+(id==='planned'?100:ratio)+'%"></span></div></article>';

    }).join('')+'</div>'+(p.openingRequired?'<p class="lp-data-note">'+n(p.openingRequired)+' lots need opening quantities. Printing and packing totals exclude unrecorded quantities.</p>':'')+'<p class="lp-data-note">'+n(p.readyBags)+' packed bags currently available for dispatch. Cancelled challans are excluded from dispatched totals.</p></section>';

  }

  const originalLotProgressHomeView=homeView;

  homeView=function(){return originalLotProgressHomeView().replace('<div class="two-col">',lotProgressPanel(snapshot.lotProgress,'home')+'<div class="two-col">');};

  lotCard=function(l){

    const p=l.preparation,unknown=l.preparationNeedsOpening,target=l.packingTargetBags||l.expectedTags;

    const primary=lotKanbanPrimary(l),manageable=canManageLots();

    const movable=manageable&&l.active!==false&&l.status!=='EXHAUSTED'&&lotPreparationStage(l)!=='dispatch';

    const action=(label,operation,style='')=>button(label,'feature-kb-open',style,'data-id="'+e(l.id)+'" data-operation="'+operation+'"');

    let options='';

    if(manageable){

      if(unknown&&primary?.[1]!=='opening')options+=action('Record opening quantities','opening');

      if(!unknown&&primary?.[1]!=='printing')options+=action('Update printing','printing');

      if(!l.tagsReceived)options+=button('Edit expected lot','feature-lot-edit','','data-id="'+e(l.id)+'"');

      options+=button(l.active===false?'Release hold':'Hold lot','feature-lot-hold','','data-id="'+e(l.id)+'"');

      if(snapshot.user.role==='admin'){

        if(l.tagsReceived)options+=button('Correct tag count','feature-lot-correct','','data-id="'+e(l.id)+'"');

        if(!unknown)options+=action('Correct preparation counts','correct');

      }

    }

    const history=p?[['Bags printed',p.bagsUpdatedAt,p.bagsUpdatedBy],['Labels printed',p.labelsUpdatedAt,p.labelsUpdatedBy],['Packing started',p.startedAt,p.startedBy],['Bags packed',p.packedUpdatedAt,p.packedUpdatedBy]].filter(r=>r[1]).map(r=>'<div><dt>'+e(r[0])+'</dt><dd>'+e(new Date(r[1]).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' · '+e(r[2]||'')+'</dd></div>').join(''):'';

    const state=l.active===false?'<span class="kb-flag kb-flag-warn">On hold</span>':l.status==='OVERDRAWN'?'<span class="kb-flag kb-flag-warn">Review balance</span>':unknown?'<span class="kb-flag">Opening needed</span>':'';

    let secondary='';

    if(manageable&&l.active!==false){

      if(!l.tagsReceived&&primary?.[1]!=='receive')secondary+=action('Receive tags','receive');

      if(!unknown&&l.printingReady&&p.packedBags<target&&lotPreparationStage(l)==='tags')secondary+=action(p.startedAt?'Record packed bags':'Start packing',p.startedAt?'packed':'start');

    }

    if(l.status==='AVAILABLE'&&snapshot.user.role!=='accountant'&&primary?.[1]!=='dispatch')secondary+=action('Create challan','dispatch');

    return '<article class="kb-card" data-kanban-lot="'+e(l.id)+'" '+(movable?'draggable="true"':'')+' aria-label="Lot '+e(l.lotNo)+'"><header class="kb-card-heading"><h3>'+e(l.lotNo)+'</h3>'+(movable?'<span class="kb-grip" title="Drag to the next process column" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" stroke-width="3"/></svg></span>':'')+'</header><p class="kb-product">'+e(l.commodity)+'</p><p class="kb-meta">'+e(l.seedClass)+' · '+n(l.bagWeightKg,2)+' kg/bag</p>'+state+'<div class="kb-target"><span>Lot target</span><strong>'+n(target)+' bags</strong></div><div class="kb-materials">'+preparationMeter('Labels printed',p?.printedLabels,target,unknown)+preparationMeter('Bags printed',p?.printedBags,target,unknown)+preparationMeter('Bags packed',p?.packedBags,target,unknown)+'</div><div class="kb-tag-row"><span>Dept. tags</span><strong class="'+(l.tagsReceived?'kb-tag-received':'kb-tag-pending')+'">'+(l.tagsReceived?n(l.tagsReceived)+' received':'Pending · '+n(l.expectedTags))+'</strong></div><div class="kb-dispatch '+(l.status==='AVAILABLE'?'kb-dispatch-ready':'')+'">'+icon(l.status==='AVAILABLE'?'check':'clock')+'<span>'+e(preparationDispatchLabel(l))+'</span></div>'+(primary?'<div class="kb-card-action">'+action(primary[0],primary[1],'primary')+'</div>':'')+(secondary?'<div class="kb-card-secondary">'+secondary+'</div>':'')+'<details class="kb-details"><summary>Details & actions</summary><dl><div><dt>Dispatched</dt><dd>'+n(l.dispatchedBags)+' bags</dd></div><div><dt>Packed stock remaining</dt><dd>'+(unknown?'Not recorded':n(l.packedRemainingBags)+' bags')+'</dd></div>'+(l.receiptDate?'<div><dt>Tags received on</dt><dd>'+e(date(l.receiptDate))+'</dd></div>':'')+history+'</dl>'+(options?'<div class="kb-more-actions">'+options+'</div>':'')+'</details></article>';

  };

  function lotKanbanColumn(stage,rows){

    const target=rows.reduce((sum,l)=>sum+Number(l.packingTargetBags||l.expectedTags||0),0);

    return '<section class="kb-column kb-stage-'+stage.id+(lotBoardStage===stage.id?' kb-mobile-selected':'')+'" data-kanban-column="'+stage.id+'" aria-labelledby="kb-title-'+stage.id+'"><header class="kb-column-header"><div class="kb-column-title"><h2 id="kb-title-'+stage.id+'">'+e(stage.title)+'</h2><span class="kb-count">'+n(rows.length)+'</span></div><p>'+e(stage.help)+'</p><span class="kb-column-total">'+n(target)+' bags planned</span></header><div class="kb-column-body">'+(rows.length?rows.slice(0,lotBoardLimits[stage.id]).map(lotCard).join(''):'<div class="kb-empty">'+icon('box')+'<h3>'+e(stage.empty)+'</h3><p>Lots appear here as their confirmed progress changes.</p></div>')+(rows.length>lotBoardLimits[stage.id]?button('Show '+Math.min(12,rows.length-lotBoardLimits[stage.id])+' more lots','feature-kb-more','','data-stage="'+stage.id+'"'):'')+'</div></section>';

  }

  lotsView=function(){

    const all=lotData?.rows||[],stages=lotBoardStages;

    const matches=l=>lotBoardFilter==='opening'?l.preparationNeedsOpening:lotBoardFilter==='dispatch'?l.status==='AVAILABLE':lotBoardFilter==='waiting-tags'?l.packingStatus==='PACKED'&&!l.tagRemainingBags:lotBoardFilter==='hold'?l.active===false||l.status==='OVERDRAWN':true;

    const filtered=all.filter(matches),active=filtered.filter(l=>l.status!=='EXHAUSTED'),completed=filtered.filter(l=>l.status==='EXHAUSTED');

    const groups=Object.fromEntries(stages.map(stage=>[stage.id,active.filter(l=>lotPreparationStage(l)===stage.id)]));

    return heading('Lots & tags','Expected lot · Labels · Bags · Departmental tags · Packing · Dispatch',canManageLots()?button('Add lot','feature-lot-new')+button(icon('plus')+'Upload expected lots','feature-lot-upload','primary button-icon'):'')+

      (snapshot.inventoryEnabled?'':'<div class="notice warn">Lot control is awaiting owner activation.</div>')+

      '<section class="kb-workspace" aria-label="Lot process Kanban board">'+lotProgressPanel(lotData?.summary?.progress||snapshot.lotProgress)+

      '<div class="kb-controls"><strong class="kb-process-label">Process board</strong><div class="kb-search"><input id="lot-search" aria-label="Search lots" placeholder="Search lot or commodity" value="'+e(lotQuery)+'">'+button(icon('search'),'feature-lot-search','button-icon','aria-label="Search lots" data-busy')+'</div><div class="kb-filter"><label class="sr-only" for="lot-board-filter">Filter lots</label><select id="lot-board-filter">'+[['all','All lots'],['opening','Opening quantities needed'],['dispatch','Ready for dispatch'],['waiting-tags','Packed, waiting for tags'],['hold','On hold or needs review']].map(([value,label])=>'<option value="'+value+'" '+(lotBoardFilter===value?'selected':'')+'>'+e(label)+'</option>').join('')+'</select></div></div>'+

      '<p class="kb-help">'+(lotQuery?n(all.length)+' matching lots. ':'')+'Packing may start before tags arrive. A packed lot stays in Departmental tags until receipt. Dispatch uses received tags and actual packed stock.<span class="kb-drag-help"> Drag to the next column or use the card button; confirm actual quantities.</span></p>'+

      (lotData?'<div class="kb-mobile-stages" role="group" aria-label="Choose process column">'+stages.map(s=>button(e(s.title)+' <span>'+groups[s.id].length+'</span>','feature-kb-stage',lotBoardStage===s.id?'selected':'','data-stage="'+s.id+'" aria-pressed="'+(lotBoardStage===s.id)+'"')).join('')+'</div>'+

      '<div class="kb-scroll" tabindex="0" role="region" aria-label="Lot process columns"><div class="kb-board">'+stages.map(stage=>lotKanbanColumn(stage,groups[stage.id])).join('')+'</div></div><div id="kb-board-message" class="sr-only" role="status" aria-live="polite"></div>'+

      (completed.length?'<details class="kb-completed"><summary>Dispatched lots <span class="kb-count">'+completed.length+'</span></summary><p>All stock dispatched. Cancellation restores availability automatically.</p><div class="kb-completed-grid">'+completed.slice(0,lotBoardLimits.completed).map(lotCard).join('')+'</div>'+(completed.length>lotBoardLimits.completed?button('Show more dispatched lots','feature-kb-more','','data-stage="completed"'):'')+'</details>':''):

      '<div class="panel panel-body" role="status">Loading your process board…</div>')+'</section>';

  };

  const originalKanbanFeatureAction=featureAction;

  featureAction=async function(el){

    const a=el.dataset.action;

    if(a==='feature-kb-stage'){lotBoardStage=el.dataset.stage;render();document.querySelector('#kb-title-'+lotBoardStage)?.scrollIntoView({block:'nearest'});return;}

    if(a==='feature-kb-more'){const stage=el.dataset.stage;if(Object.hasOwn(lotBoardLimits,stage))lotBoardLimits[stage]+=12;render();return;}

    if(a==='feature-kb-open')return lotKanbanOpen(lotData?.rows.find(l=>l.id===el.dataset.id),el.dataset.operation);

    if(a==='feature-lot-search')Object.keys(lotBoardLimits).forEach(key=>lotBoardLimits[key]=12);

    const result=await originalKanbanFeatureAction(el);

    if(['feature-prep-save','feature-lot-receive-save'].includes(a)&&!document.querySelector('.modal')){

      const updated=lotData?.rows.find(l=>l.id===(a==='feature-prep-save'?preparationEdit?.id:lotEdit?.id));

      if(updated){lotBoardStage=lotPreparationStage(updated);render();}

    }

    return result;

  };

  document.addEventListener('change',event=>{if(event.target.id==='lot-board-filter'){lotBoardFilter=event.target.value;render();}});

  function clearLotKanbanDrag(){lotBoardDrag='';document.querySelectorAll('.kb-dragging,.kb-drop-ready').forEach(el=>el.classList.remove('kb-dragging','kb-drop-ready'));}

  document.addEventListener('dragstart',event=>{

    const card=event.target.closest('[data-kanban-lot][draggable="true"]');

    if(!card||event.target.closest('button,summary,input,select'))return;

    const l=lotData?.rows.find(row=>row.id===card.dataset.kanbanLot);

    if(!l||!canManageLots()||l.active===false){event.preventDefault();return;}

    lotBoardDrag=l.id;event.dataTransfer.setData('text/plain',l.id);event.dataTransfer.effectAllowed='move';card.classList.add('kb-dragging');

    document.querySelector('#kb-board-message').textContent='Move '+l.lotNo+' to the next column. Quantities must be confirmed.';

  });

  document.addEventListener('dragover',event=>{

    const column=event.target.closest('[data-kanban-column]'),l=lotData?.rows.find(row=>row.id===lotBoardDrag);

    if(!column||!l)return;

    event.preventDefault();const allowed=!!lotKanbanOperation(l,column.dataset.kanbanColumn);

    event.dataTransfer.dropEffect=allowed?'move':'none';column.classList.toggle('kb-drop-ready',allowed);

  });

  document.addEventListener('dragleave',event=>{const column=event.target.closest('[data-kanban-column]');if(column&&!column.contains(event.relatedTarget))column.classList.remove('kb-drop-ready');});

  document.addEventListener('drop',event=>{

    const column=event.target.closest('[data-kanban-column]'),l=lotData?.rows.find(row=>row.id===lotBoardDrag);

    if(!column||!l)return;

    event.preventDefault();const operation=lotKanbanOperation(l,column.dataset.kanbanColumn);clearLotKanbanDrag();

    if(operation)run(()=>lotKanbanOpen(l,operation));

    else toast('Use the next preparation step. Corrections are available in Details & actions.',true);

  });

  document.addEventListener('dragend',clearLotKanbanDrag);

