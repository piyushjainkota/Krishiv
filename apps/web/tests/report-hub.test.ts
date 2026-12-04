import test from 'node:test';
import assert from 'node:assert/strict';
import {reportCatalog,warehouseReport} from '../src/server/report-hub';
const admin={role:'admin'},dispatcher={role:'dispatcher'},supervisor={role:'supervisor'};
const prep={schemaVersion:1,targetBags:100,printedLabels:100,printedBags:100,packedBags:60,startedAt:'2026-12-01T00:00:00Z'};
const lot=(p:any={})=>({id:'l',lotNo:'0001',commodity:'Wheat',seedClass:'Certified',bagWeightKg:40,expectedTags:100,packingTargetBags:100,preparation:prep,preparationNeedsOpening:false,dispatchedBags:20,packedRemainingBags:40,tagsReceived:100,tagRemainingBags:80,remainingBags:40,status:'AVAILABLE',active:true,...p});
const line=(p:any={})=>({commodity:'Wheat',seedClass:'Certified',lot:'0001',bags:2,bagWeightKg:40,quantityKg:80,quantityQtl:.8,actualKg:'',...p});
const challan=(p:any={})=>({id:'c',number:'RABI/2026-27/0001',season:'RABI',fy:'2026-27',status:'ISSUED',date:'2026-11-30',issuedAt:'2026-12-01T18:31:00Z',consignee:{name:'Test'},transport:{vehicle:'RJ20',name:'Road'},totalBags:2,totalKg:80,items:[line()],billingStatus:'Pending',...p});
const report=(id:string,p:any={},lots:any[]=[],challans:any[]=[],extra:any={})=>warehouseReport({Challans:challans,...extra},admin,{report:id,...p},lots);

test('report catalogue contains 30 types and enforces financial and activity roles',()=>{
  assert.equal(reportCatalog(admin).reports.length,30);
  const ids=reportCatalog(dispatcher).reports.map(x=>x.id);assert.ok(ids.includes('packed-stock'));assert.ok(!ids.includes('pending-invoices'));assert.ok(!ids.includes('activity-log'));
  assert.ok(reportCatalog(supervisor).reports.some(x=>x.id==='lot-activity'));
  assert.throws(()=>warehouseReport({},dispatcher,{report:'pending-invoices'},[]),{code:'FORBIDDEN'});
  assert.throws(()=>warehouseReport({},supervisor,{report:'activity-log'},[]),{code:'FORBIDDEN'});
});
test('packed stock includes holds and pending tags but ready stock respects both controls',()=>{
  const lots=[lot({id:'held',active:false,status:'HOLD',remainingBags:0}),lot({id:'tags',tagsReceived:0,tagRemainingBags:0,remainingBags:0,status:'AWAITING_TAGS'})];
  const packed=report('packed-stock',{},lots);assert.equal(packed.detailCount,2);assert.equal(packed.summary['Packed not dispatched'],80);assert.equal(packed.summary['Ready bags'],0);
  assert.equal(report('ready-stock',{},lots).detailCount,0);assert.equal(report('packed-tags',{},lots).detailCount,1);assert.equal(report('held-lots',{},lots).detailCount,1);
});
test('unknown stock remains blank rather than zero, including wholly unknown grouped totals',()=>{
  const old=lot({preparation:null,preparationNeedsOpening:true,packedRemainingBags:0});
  const r=report('lot-register',{columns:['lot','packedStock','labels']},[old]);assert.deepEqual(r.rows,[['0001','','']]);assert.equal(r.summary['Opening quantities needed'],1);
  const g=report('lot-register',{groupBy:'commodity',columns:['commodity','packedStock']},[old]);assert.equal(g.rows[0].at(-1),'');
});
test('actual issue dates use IST and inclusive dates and serial filters apply together',()=>{
  const rows=[challan(),challan({id:'b',number:'RABI/2026-27/0002',issuedAt:'2026-12-02T18:31:00Z'})];
  const p={dateFrom:'2026-12-02',dateTo:'2026-12-02',dateBasis:'issued',season:'RABI',fy:'2026-27',serialFrom:'0001',serialTo:'0001'};
  const r=report('dispatch-register',p,[],rows);assert.equal(r.detailCount,1);assert.equal(r.rows[0][1],'2026-12-02');assert.equal(r.summary.Bags,2);
  assert.equal(report('dispatch-register',{...p,dateBasis:'printed'},[],rows).detailCount,0);
});
test('lot grouping retains commodity, class and bag weight identity and numeric totals',()=>{
  const r=report('lot-dispatch',{columns:['lot','bags','kg','qtl']},[],[challan({items:[line(),line({commodity:'Rice'}),line({seedClass:'Foundation'}),line({bagWeightKg:20,quantityKg:40})]})]);
  assert.equal(r.rowCount,4);assert.equal(r.detailCount,4);assert.equal(r.sheets[1].name,'Details');assert.equal(r.summary.Bags,8);assert.equal(r.summary['Quantity (Qtl)'],2.8);assert.equal(typeof r.rows[0].at(-1),'number');
});
test('drafts and cancellations are excluded from dispatch; explicit registers retain them',()=>{
  const rows=[challan(),challan({id:'draft',number:'',status:'DRAFT',issuedAt:''}),challan({id:'cancelled',status:'CANCELLED',cancelledAt:'2026-12-02T00:00:00Z'})];
  assert.equal(report('dispatch-register',{},[],rows).detailCount,1);assert.equal(report('challan-register',{},[],rows).detailCount,3);assert.equal(report('cancelled-challans',{dateBasis:'cancelled',dateFrom:'2026-12-02',dateTo:'2026-12-02'},[],rows).detailCount,1);
});
test('invoice exceptions retain cancellation conflicts without treating them as active dispatch',()=>{
  const rows=[challan({id:'cancel-invoiced',status:'CANCELLED',billingStatus:'Conflict',invoiceNumber:'INV-001',billingConflict:'Invoice exists on a cancelled challan'}),challan({id:'cancel-no-invoice',status:'CANCELLED',billingStatus:'Pending'}),challan({id:'manual',billingStatus:'Invoice entered',invoiceNumber:'INV-002'})];
  const r=report('invoice-exceptions',{},[],rows);assert.equal(r.detailCount,2);assert.ok(r.columns.some(c=>c.id==='status'));assert.ok(JSON.stringify(r.rows).includes('CANCELLED'));assert.ok(JSON.stringify(r.rows).includes('INV-001'));
  assert.equal(report('dispatch-register',{},[],rows).detailCount,1);
});
test('activity exports include safe quantities and reasons, never arbitrary audit payloads',()=>{
  const Audit=[{id:'a',at:'2026-12-02T00:00:00Z',actor:'Admin',action:'LOT_PREPARATION_PACKED',target:'l',detail:{before:{packedBags:5},after:{packedBags:10},reason:'Count verified',code:'DO-NOT-EXPORT-SECRET'}}];
  const r=report('lot-activity',{},[],[],{Audit});assert.equal(r.detailCount,1);assert.ok(JSON.stringify(r.sheets).includes('Count verified'));assert.ok(!JSON.stringify(r.sheets).includes('DO-NOT-EXPORT-SECRET'));
});
test('empty, malformed, unsupported and oversized reports are handled explicitly',()=>{
  const r=report('packed-stock');assert.equal(r.rowCount,0);assert.equal(r.sheets[0].rows.length,1);
  assert.throws(()=>report('lot-register',{dateFrom:'2026-12-01'}),{code:'VALIDATION'});
  assert.throws(()=>report('dispatch-register',{dateFrom:'2026-02-30'}),{code:'VALIDATION'});
  assert.throws(()=>report('dispatch-register',{serialFrom:'0001'}),{code:'VALIDATION'});
  assert.throws(()=>report('lot-register',{columns:['constructor']}),{code:'VALIDATION'});
  assert.throws(()=>report('lot-register',{columns:[]}),{code:'VALIDATION'});
  assert.throws(()=>report('lot-register',{},Array.from({length:5001},(_,i)=>lot({id:String(i)}))),{code:'LIMIT'});
});
test('missing actual weights stay unknown while recorded variances calculate correctly',()=>{
  const r=report('weight-variance',{},[],[challan({items:[line(),line({actualKg:79,quantityKg:79})]})]);
  const variance=r.columns.findIndex(c=>c.id==='varianceKg');assert.equal(r.rows[0][variance],'');assert.equal(r.rows[1][variance],-1);
});
test('preview caps at 100 while export retains every selected row and literal lot text',()=>{
  const lots=Array.from({length:105},(_,i)=>lot({id:String(i),lotNo:i?'LOT-'+i:'=literal-lot'}));
  const r=report('lot-register',{columns:['lot','packedStock']},lots);assert.equal(r.rows.length,100);assert.equal(r.rowCount,105);assert.equal(r.sheets[0].rows.length,106);assert.ok(r.sheets[0].rows.some(row=>row[0]==='=literal-lot'));
});
