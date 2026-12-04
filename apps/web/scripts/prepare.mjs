import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd(),source=path.resolve(root,'../app');
fs.mkdirSync(path.join(root,'vendor'),{recursive:true});
fs.mkdirSync(path.join(root,'public/vendor'),{recursive:true});
// Sources are copied into this independent project once; later deploys need no legacy checkout.
for(const [from,to] of [['Code.gs','domain.gs'],['modules/Inventory.gs','inventory.gs'],['modules/Reports.gs','reports.gs'],['build/Index.html','workspace.source.html']]){
  if(fs.existsSync(path.join(source,from)))fs.copyFileSync(path.join(source,from),path.join(root,'vendor',to));
  else if(!fs.existsSync(path.join(root,'vendor',to)))throw new Error('Missing application source: '+to);
}
for(const [from,to] of [['krishiv-logo.png','vendor/logo.png'],['xlsx-0.20.3.min.js','public/vendor/xlsx.js']]){
  if(fs.existsSync(path.join(source,'assets',from)))fs.copyFileSync(path.join(source,'assets',from),path.join(root,to));
}
let html=fs.readFileSync(path.join(root,'vendor/workspace.source.html'),'utf8');
fs.copyFileSync(path.join(root,'modules/packing-domain.gs'),path.join(root,'vendor/packing.gs'));
html=html.replace(/<script src="https:\/\/cdn.sheetjs.com[^>]+><\/script>/,'<script src="/vendor/xlsx.js" defer></script>');
html=html.replace('Create the business-owned Google Sheets database and private PDF folder.','The database is being prepared. Contact the owner.');
html=html.replace('Challans and item lines are stored in Google Sheets. Generated PDFs stay in the business Drive folder.','Challans, lots and invoices are stored in MongoDB Atlas. PDFs are generated when downloaded.');
html=html.replace(/<p><a href="'\+e\(snapshot.databaseUrl\)[\s\S]*?Open PDF folder<\/a><\/p>/,"<p>PDF files are generated on demand and are not stored.</p>");
html=html.replace("metric('PDFs to generate',m.missingPdf??missing.length,'download','Issued records without a saved PDF','challans')","metric('PDFs available',issued.length,'download','Generate whenever required','challans')");
html=html.replace("'+button('Create Google workspace'", "'+button('Contact owner'");
html=html.replace("<form id=\"login-form\">",'<a class="primary" href="/auth/google" target="_top" style="display:block;text-align:center;text-decoration:none;padding:13px;border-radius:8px">Owner Google sign-in</a><form id="login-form">');
html=html.replace('Records are stored in Google Sheets','Records are stored in MongoDB Atlas');
html=html.replace('Google checks every five minutes during the 8 AM hour.','The cloud scheduler runs daily at 8 AM IST.');
html=html.replace('<p>PDF files are generated on demand and are not stored.</p>','<p>PDF files are generated on demand and are not stored.</p><p><a href="/auth/google?connect=gmail" target="_top">Connect owner Gmail for daily reports</a></p>');
// Session cookies are sent only to our origin; logout also clears the owner cookie.
html=html.replace("fetch('/api',{method:'POST',", "fetch('/api',{credentials:'same-origin',method:'POST',");
const packingClient=['packing-client.js','lot-kanban.js','report-centre.js'].map(file=>fs.readFileSync(path.join(root,'modules',file),'utf8')).join('\n');
const packingStyles=['packing.css','lot-kanban.css','compact-process.css','report-centre.css'].map(file=>fs.readFileSync(path.join(root,'modules',file),'utf8')).join('\n');
const bootMarker=html.lastIndexOf('  boot();');
if(bootMarker<0||!html.includes('</style>'))throw new Error('Lot preparation injection markers are missing.');
html=html.slice(0,bootMarker)+packingClient+'\n'+html.slice(bootMarker);
html=html.replace('</style>',packingStyles+'\n</style>');
// The requested compact layout keeps a 9pt/12px floor, including inherited styles.
html=html.replace(/<style>([\s\S]*?)<\/style>/,(match,styles)=>'<style>'+styles.replace(/font-size\s*:\s*([^;}]+)/g,(declaration,size)=>size.includes('max(')?declaration:'font-size:max(12px,'+size.trim()+')')+'</style>');
fs.writeFileSync(path.join(root,'vendor/workspace.html'),html);
console.log('Prepared approved dispatch interface and business modules.');
