import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Test the actual browser module with DOM/event boundaries, without a network or database.
function board(role='admin'){
  const listeners:Record<string,Function>={},opened:any[]=[],messages:string[]=[];
  let calls=0,rendered=0;
  const root={textContent:''};
  const context=vm.createContext({
    snapshot:{user:{role},inventoryEnabled:true},lotData:{rows:[]},lotQuery:'',
    lotCard:()=>'',lotsView:()=>'',homeView:()=>'<div class="two-col"></div>',startForm:()=>opened.push({operation:'dispatch'}),featureAction:async()=>{calls++;},
    canManageLots:()=>['admin','supervisor'].includes(role),
    e:(v:any)=>String(v??'').replace(/[&<>"']/g,(c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)),
    n:(v:any)=>String(v??0),date:(v:any)=>v,icon:()=>'<svg></svg>',
    button:(label:string,action:string,classes:string,attrs:string)=>`<button data-action="${action}" class="${classes}" ${attrs}>${label}</button>`,
    heading:(title:string,subtitle:string,actions:string)=>`<h1>${title}</h1><p>${subtitle}</p>${actions}`,
    preparationMeter:(label:string,value:any)=>`<span>${label}: ${value??'unknown'}</span>`,
    preparationDispatchLabel:(l:any)=>l.status==='AVAILABLE'?`${l.remainingBags} bags ready`:'Waiting for tags',
    preparationDialog:(l:any,operation:string)=>opened.push({id:l.id,operation}),
    receiveDialog:(l:any)=>opened.push({id:l.id,operation:'receive'}),
    render:()=>{rendered++;},run:(fn:Function)=>fn(),toast:(m:string)=>messages.push(m),
    document:{addEventListener:(event:string,fn:Function)=>{listeners[event]=fn;},querySelector:()=>root,querySelectorAll:()=>[]},
    console,Date
  });
  vm.runInContext(fs.readFileSync('modules/lot-kanban.js','utf8'),context);
  return {context,listeners,opened,messages,calls:()=>calls,rendered:()=>rendered};
}
const lot=(changes:Record<string,any>={})=>({id:'local-lot',lotNo:'QA-LOT',commodity:'Wheat',seedClass:'Certified',bagWeightKg:40,expectedTags:100,packingTargetBags:100,tagsReceived:0,remainingBags:0,tagRemainingBags:0,dispatchedBags:0,packedRemainingBags:0,active:true,status:'AWAITING_TAGS',packingStatus:'PRINTING_PENDING',preparationNeedsOpening:false,preparation:{printedBags:0,printedLabels:0,packedBags:0},...changes});


const printed={printedBags:100,printedLabels:100,packedBags:0};
test('one process board uses actual quantities and the first unfinished step',()=>{
  const b=board(),rows=[
    lot({id:'opening',preparationNeedsOpening:true}),lot({id:'expected'}),
    lot({id:'labels',preparation:{...printed,printedLabels:40,printedBags:0}}),
    lot({id:'bags',preparation:{...printed,printedBags:20}}),
    lot({id:'tags',preparation:{...printed,packedBags:100}}),
    lot({id:'packing',tagsReceived:100,tagRemainingBags:100,preparation:{...printed,packedBags:20,startedAt:'local'},status:'AVAILABLE',remainingBags:20}),
    lot({id:'dispatch',tagsReceived:100,tagRemainingBags:100,preparation:{...printed,packedBags:100},status:'AVAILABLE',remainingBags:100}),
    lot({id:'done',status:'EXHAUSTED',preparation:{...printed,packedBags:100}})
  ];
  b.context.lotData={rows};
  assert.equal(vm.runInContext('lotPreparationStage(lotData.rows[4])',b.context),'tags');
  assert.equal(vm.runInContext('lotPreparationStage(lotData.rows[5])',b.context),'packing');
  const before=JSON.stringify(rows),html=vm.runInContext('lotsView()',b.context);
  for(const stage of ['expected','labels','bags','tags','packing','dispatch'])assert.ok(html.includes('data-kanban-column="'+stage+'"'));
  assert.ok(html.includes('Dispatched lots'));assert.ok(html.includes('20 bags ready'));assert.ok(html.includes('Record opening quantities'));
  assert.equal(JSON.stringify(rows),before);
});
test('starting a zero-output printing job and dropping a card require forms without inventing counts',()=>{
  const b=board(),row=lot();b.context.lotData={rows:[row]};vm.runInContext("lotBoardDrag='local-lot'",b.context);
  const before=JSON.stringify(row);let prevented=false;
  b.listeners.drop({target:{closest:()=>({dataset:{kanbanColumn:'labels'}})},preventDefault:()=>{prevented=true;}});
  assert.ok(prevented);assert.deepEqual(b.opened,[{id:'local-lot',operation:'labels'}]);
  assert.equal(b.calls(),0);assert.equal(JSON.stringify(row),before);assert.equal(vm.runInContext('lotBoardDrag',b.context),'');
  b.context.row=lot({preparation:{printedBags:0,printedLabels:0,packedBags:0,labelPrintingStartedAt:'local'}});
  assert.equal(vm.runInContext('lotPreparationStage(row)',b.context),'labels');
});
test('packing remains available before tags while the lot stays in its earliest unfinished step',()=>{
  const b=board();b.context.row=lot({preparation:printed,printingReady:true});
  const html=vm.runInContext('lotCard(row)',b.context);
  assert.ok(html.includes('Receive departmental tags'));assert.ok(html.includes('Start packing'));
  assert.equal(vm.runInContext('lotPreparationStage(row)',b.context),'tags');
  b.context.row=lot({preparation:{...printed,packedBags:50,startedAt:'local'},printingReady:true});
  assert.ok(vm.runInContext('lotCard(row)',b.context).includes('Record packed bags'));
  assert.equal(vm.runInContext('lotPreparationStage(row)',b.context),'tags');
});
test('process moves reject skipped stages, reverse moves, held lots and unauthorized roles',()=>{
  for(const role of ['admin','supervisor','dispatcher']){
    const b=board(role);b.context.row=lot();
    assert.equal(vm.runInContext("lotKanbanOperation(row,'dispatch')",b.context),'');
    b.context.row=lot({active:false,preparation:printed});
    assert.equal(vm.runInContext("lotKanbanOperation(row,'packing')",b.context),'');
    b.context.row=lot({preparation:{...printed,printedLabels:50}});
    assert.equal(vm.runInContext("lotKanbanOperation(row,'expected')",b.context),'');
    assert.equal(vm.runInContext("lotKanbanOperation(row,'bags')",b.context),role==='dispatcher'?'':'labels');
    b.context.row=lot({preparation:printed});
    assert.equal(vm.runInContext("lotKanbanOperation(row,'packing')",b.context),role==='dispatcher'?'':'receive');
  }
});
test('dashboard totals stay global during search and unknown opening stock is explicitly missing',()=>{
  const b=board(),progress={lots:5,targetBags:500,expectedTags:500,printedLabels:100,printedBags:80,tagsReceived:300,packedBags:60,dispatchedBags:20,readyBags:40,recordedLots:2,openingRequired:3};
  b.context.snapshot.lotProgress=progress;b.context.lotData={rows:[],summary:{progress}};b.context.lotQuery='no-match';
  const html=vm.runInContext('lotsView()',b.context),home=vm.runInContext('homeView()',b.context);
  for(const label of ['Labels printed','Bags printed','Tags received','Bags packed','Bags dispatched']){assert.ok(html.includes(label));assert.ok(home.includes(label));}
  assert.ok(html.includes('100'));assert.ok(html.includes('3 lots need opening quantities'));
  b.context.snapshot.lotProgress={...progress,recordedLots:0,openingRequired:5,printedLabels:0,printedBags:0,packedBags:0};
  const unknown=vm.runInContext("lotProgressPanel(snapshot.lotProgress)",b.context);
  assert.ok(unknown.includes('aria-valuetext="Not recorded"'));assert.ok(unknown.includes('Opening quantities pending'));
});
test('filtering and pagination retain canonical records and unrelated actions still delegate',async()=>{
  const b=board();b.context.lotData={rows:[lot(),lot({id:'dispatch',status:'AVAILABLE',remainingBags:10}),lot({id:'held',active:false})]};
  const before=JSON.stringify(b.context.lotData);vm.runInContext("lotBoardFilter='dispatch'",b.context);
  const html=vm.runInContext('lotsView()',b.context);assert.ok(html.includes('data-kanban-lot="dispatch"'));assert.ok(!html.includes('data-kanban-lot="held"'));
  assert.equal(JSON.stringify(b.context.lotData),before);
  await vm.runInContext("featureAction({dataset:{action:'feature-kb-more',stage:'labels'}})",b.context);
  assert.equal(vm.runInContext('lotBoardLimits.labels',b.context),24);
  await vm.runInContext("featureAction({dataset:{action:'unrelated-report-action'}})",b.context);
  assert.equal(b.calls(),1);assert.equal(JSON.stringify(b.context.lotData),before);
});
