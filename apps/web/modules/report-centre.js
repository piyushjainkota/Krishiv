  // Read-only reporting UI. Existing BUSY export and daily-email controls remain available.
  let hubCatalog=null,hubReport='packed-stock',hubTab='centre',hubResult=null,hubError='',hubColumns=null;
  const hubEmptyFilters=()=>({query:'',commodity:'',lot:'',consignee:'',transport:'',status:'',billingStatus:'',dateFrom:'',dateTo:'',dateBasis:'issued',season:'',fy:'',serialFrom:'',serialTo:'',groupBy:''});
  let hubFilters=hubEmptyFilters();
  const originalHubNavItems=navItems;
  navItems=function(){const items=originalHubNavItems();if(!items.some(x=>x[0]==='reports'))items.push(['reports','download','Reports']);return items;};
  const originalHubReportsView=reportsView,originalHubLoadReports=loadReports;
  function hubDefinition(){return hubCatalog?.reports.find(x=>x.id===hubReport);}
  function hubTabs(){return '<div class="rh-tabs" role="group" aria-label="Report section">'+button('Report centre','feature-hub-tab',hubTab==='centre'?'selected':'','data-tab="centre" aria-pressed="'+(hubTab==='centre')+'"')+(canBill()?button('Billing & daily email','feature-hub-tab',hubTab==='legacy'?'selected':'','data-tab="legacy" aria-pressed="'+(hubTab==='legacy')+'"'):'')+'</div>';}
  function hubInput(key,label,type='text',placeholder=''){return '<div class="field"><label for="rh-'+key+'">'+e(label)+'</label><input id="rh-'+key+'" type="'+type+'" value="'+e(hubFilters[key])+'" placeholder="'+e(placeholder)+'"></div>';}
  function hubSelect(key,label,options){return '<div class="field"><label for="rh-'+key+'">'+e(label)+'</label><select id="rh-'+key+'">'+options.map(([value,title])=>'<option value="'+e(value)+'" '+(hubFilters[key]===value?'selected':'')+'>'+e(title)+'</option>').join('')+'</select></div>';}
  function hubCapture(){
    for(const key of Object.keys(hubFilters)){const el=document.querySelector('#rh-'+key);if(el)hubFilters[key]=el.value;}
    const boxes=[...document.querySelectorAll('[data-hub-column]')];if(boxes.length)hubColumns=boxes.filter(x=>x.checked).map(x=>x.dataset.hubColumn);
  }
  function hubFiltersView(d){
    const dispatch=['lines','challans','billing'].includes(d.source),stock=d.source==='lots',activity=d.source==='activity';
    let html=hubInput('query','Search all report fields','text','Text contains…');
    if(stock||d.source==='lines'||d.source==='products')html+=hubInput('commodity','Commodity contains');
    if(stock||d.source==='lines')html+=hubInput('lot','Lot number contains');
    if(dispatch||d.source==='consignees')html+=hubInput('consignee','Consignee contains');
    if(dispatch)html+=hubInput('transport','Transport contains');
    if(stock)html+=hubSelect('status','Lot status',[['','All statuses'],['AVAILABLE','Ready for dispatch'],['AWAITING_TAGS','Awaiting tags'],['AWAITING_PACKING','Awaiting packed stock'],['PACKING_REVIEW_REQUIRED','Opening quantities needed'],['HOLD','On hold'],['OVERDRAWN','Review balance'],['EXHAUSTED','Exhausted'],['TAGS_EXHAUSTED','Tags exhausted']]);
    if(d.source==='challans')html+=hubSelect('status','Challan status',[['','All statuses'],['ISSUED','Issued'],['DRAFT','Draft'],['CANCELLED','Cancelled']]);
    if(d.source==='billing')html+=hubSelect('billingStatus','Invoice status',[['','All invoice statuses'],['Pending','Pending'],['Invoice entered','Invoice entered'],['Verified','Verified'],['Conflict','Conflict']]);
    if(d.source==='consignees'||d.source==='products')html+=hubSelect('status','Master status',[['','All'],['Active','Active'],['Inactive','Inactive']]);
    if(d.dated)html+=hubInput('dateFrom','From date','date')+hubInput('dateTo','To date','date');
    if(dispatch)html+=hubSelect('dateBasis','Date basis',[['issued','Actual issue date (IST)'],['printed','Printed challan date'],['cancelled','Cancellation date (IST)']])+hubSelect('season','Season',[['','All seasons'],...snapshot.seasons.map(s=>[s,s])])+hubInput('fy','Financial year','text','2026-27')+hubInput('serialFrom','Challan serial from','text','0001')+hubInput('serialTo','Challan serial to','text','0030');
    const labels={detail:'Detailed rows',date:activity?'Activity date':'Report date',commodity:'Commodity',seedClass:'Class',stage:'Process stage',status:'Status',lot:'Lot / commodity / class / bag weight',consignee:'Consignee',transport:'Transport',vehicle:'Vehicle',billingStatus:'Billing status',ageBand:'Days since issue',actor:'Recorded by',action:'Action'};
    html+=hubSelect('groupBy','Group report by',d.groups.map(g=>[g,labels[g]||g]));
    return '<div class="rh-filter-grid">'+html+'</div><p class="rh-note">'+(stock?'Current recorded balances as of generation time. Date ranges do not reconstruct historical stock.':activity?'Date ranges use the audit event date in IST.':dispatch?'Date and challan serial ranges are inclusive and apply together. Select season and financial year when using serial ranges.':'Current saved master records.')+'</p>';
  }
  function hubResultView(){
    const r=hubResult;if(!r)return '<div class="rh-empty"><h3>Choose a report, then generate it</h3><p>All matching rows are included in Excel. Preview shows the first 100 rows.</p></div>';
    return '<section class="panel"><div class="panel-head"><div><h2>'+e(r.title)+'</h2><p class="rh-note">Generated '+e(datetime(r.asOf))+' · '+n(r.rowCount)+' result rows · '+n(r.detailCount)+' matching detail rows</p></div></div><div class="rh-summary">'+Object.entries(r.summary).map(([label,value])=>'<div><span>'+e(label)+'</span><strong>'+(value===null?'Not recorded':n(value,Number.isInteger(value)?0:3))+'</strong></div>').join('')+'</div><div class="rh-table" tabindex="0" role="region" aria-label="Generated report results"><table><thead><tr>'+r.columns.map(c=>'<th class="'+(c.type==='number'?'numeric':'')+'">'+e(c.label)+'</th>').join('')+'</tr></thead><tbody>'+r.rows.map(row=>'<tr>'+row.map((value,i)=>'<td class="'+(r.columns[i].type==='number'?'numeric':'')+'">'+(value===''||value===null?'—':r.columns[i].type==='number'?(value===null?'Not recorded':n(value,Number.isInteger(value)?0:3)):e(value))+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(!r.rowCount?'<div class="rh-empty"><h3>No records match these filters</h3><p>Adjust the report or filters and generate again.</p></div>':'')+'</div><p class="rh-note rh-result-note">Preview: '+n(r.rows.length)+' of '+n(r.rowCount)+' rows. Blank quantities mean not recorded. Excel includes all results'+(r.groupBy!=='detail'?' and the supporting detail rows':'')+'. Current filters apply when you generate or export again.</p></section>';
  }
  reportsView=function(){
    if(hubTab==='legacy'&&canBill())return hubTabs()+originalHubReportsView();
    const d=hubDefinition();if(!d)return heading('Reports','Warehouse, dispatch and billing reports.')+hubTabs()+'<div class="panel panel-body" role="status">'+(hubError?'<div class="notice error">'+e(hubError)+'</div>'+button('Reload reports','feature-hub-reload'):'Loading the report catalogue…')+'</div>';
    const schema=hubCatalog.schemas[d.source],selected=hubColumns??d.defaultColumns,categories=[...new Set(hubCatalog.reports.map(x=>x.category))];
    return heading('Reports','Choose from '+hubCatalog.reports.length+' reports. Filter, group and select the columns you need.')+hubTabs()+
      '<section class="panel"><div class="panel-body"><div class="field"><label for="rh-report">Report</label><select id="rh-report">'+categories.map(category=>'<optgroup label="'+e(category)+'">'+hubCatalog.reports.filter(x=>x.category===category).map(r=>'<option value="'+r.id+'" '+(r.id===hubReport?'selected':'')+'>'+e(r.title)+'</option>').join('')+'</optgroup>').join('')+'</select></div><p class="rh-description">'+e(d.description)+'</p>'+(hubError?'<div class="notice error" role="alert">'+e(hubError)+'</div>':'')+hubFiltersView(d)+
      '<details class="rh-columns"><summary>Choose columns · '+selected.length+' selected</summary><div class="actions">'+button('Select all','feature-hub-columns','','data-choice="all"')+button('Recommended columns','feature-hub-columns','','data-choice="default"')+'</div><div class="rh-column-grid">'+schema.map(c=>'<label><input type="checkbox" data-hub-column="'+c.id+'" '+(selected.includes(c.id)?'checked':'')+'><span>'+e(c.label)+'</span></label>').join('')+'</div></details>'+
      '<div class="actions rh-report-actions">'+button('Generate report','feature-hub-run','primary','data-busy')+button(icon('download')+'Export Excel','feature-hub-excel','button-icon','data-busy')+button('Export CSV','feature-hub-csv','','data-busy')+button('Reset filters','feature-hub-reset')+'</div><p class="rh-note">Excel preserves lot numbers and includes report information. Grouped workbooks include details. CSV contains the displayed report table. Up to '+n(hubCatalog.maximumRows)+' matching detail rows per report.</p></div></section>'+hubResultView();
  };
  loadReports=async function(){
    try{hubCatalog=await rpc('reportCatalog');if(!hubDefinition())hubReport=hubCatalog.reports[0].id;const d=hubDefinition();if(!hubFilters.groupBy)hubFilters.groupBy=d.group||'detail';if(hubTab==='legacy'&&canBill())return originalHubLoadReports();hubError='';if(view==='reports')render();}
    catch(error){hubError=error.message;if(view==='reports')render();throw error;}
  };
  function hubCsv(report){
    const literal=value=>{if(typeof value==='number')return String(value);let text=String(value??'');if(/^\s*[=+\-@]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
    const data='\uFEFF'+report.sheets[0].rows.map(row=>row.map(literal).join(',')).join('\r\n');
    downloadBlob(new Blob([data],{type:'text/csv;charset=utf-8'}),report.fileName.replace(/\.xlsx$/,'.csv'));toast('CSV report prepared.');
  }
  const originalHubFeatureAction=featureAction;
  featureAction=async function(el){
    const action=el.dataset.action;if(!action.startsWith('feature-hub-'))return originalHubFeatureAction(el);
    if(action==='feature-hub-tab'){hubTab=el.dataset.tab;if(hubTab==='legacy'&&canBill())await originalHubLoadReports();render();return;}
    if(action==='feature-hub-reload')return loadReports();
    if(action==='feature-hub-reset'){hubFilters=hubEmptyFilters();hubFilters.groupBy=hubDefinition().group||'detail';hubColumns=null;hubResult=null;hubError='';render();return;}
    if(action==='feature-hub-columns'){hubCapture();hubColumns=el.dataset.choice==='all'?hubCatalog.schemas[hubDefinition().source].map(c=>c.id):hubDefinition().defaultColumns;render();return;}
    if(['feature-hub-run','feature-hub-excel','feature-hub-csv'].includes(action)){
      hubCapture();hubError='';const requestedReport=hubReport;
      try{const result=await rpc('warehouseReport',{report:requestedReport,...hubFilters,columns:hubColumns??hubDefinition().defaultColumns});if(hubReport===requestedReport)hubResult=result;if(action==='feature-hub-excel')exportWorkbook(result);if(action==='feature-hub-csv')hubCsv(result);render();}
      catch(error){if(hubReport===requestedReport)hubError=error.message;render();throw error;}
    }
  };
  document.addEventListener('change',event=>{
    if(event.target.id!=='rh-report')return;
    hubReport=event.target.value;hubFilters=hubEmptyFilters();hubFilters.groupBy=hubDefinition().group||'detail';
    if(hubReport==='cancelled-challans')hubFilters.dateBasis='cancelled';
    if(hubReport==='challan-register')hubFilters.dateBasis='printed';
    hubColumns=null;hubResult=null;hubError='';render();
  });
