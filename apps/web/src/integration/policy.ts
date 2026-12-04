export type SeedAccess = 'NONE'|'VIEWER'|'USER'|'MANAGER'|'ADMIN';
export type Season = {id:string;label:string;code:string;year:string;database:string};
export type IntegrationConfig = {id:string;version:number;currentSeasonId:string;handoffMode:'MANUAL'|'AUTOMATIC';access:Record<string,SeedAccess>;seasons:Season[]};
export const DEFAULT_CONFIG:IntegrationConfig = {
  id:'workspace',version:1,currentSeasonId:'khareef-2026',handoffMode:'MANUAL',
  access:{ADMIN:'ADMIN',SUPERVISOR:'MANAGER',DISPATCHER:'VIEWER',ACCOUNTANT:'VIEWER'},
  seasons:[
    {id:'khareef-2026',label:'Khareef 2026',code:'KHARIF',year:'2026',database:'krishiv_seed_khareef_2026'},
    {id:'rabi-2025-26',label:'Rabi 2025-26',code:'RABI',year:'2025-26',database:'krishiv_seed_archive_rabi_2025_26'}
  ]
};
export const PERMISSIONS = {
  ADMIN:{canEntry:true,canEdit:true,canDelete:true,canImport:true,canValidate:true,canVoucher:true,canShift:true,canMaintenance:false},
  MANAGER:{canEntry:true,canEdit:true,canDelete:false,canImport:false,canValidate:false,canVoucher:true,canShift:true,canMaintenance:false},
  USER:{canEntry:true,canEdit:false,canDelete:false,canImport:false,canValidate:false,canVoucher:false,canShift:false,canMaintenance:false}
};
export const READ_POSTS=new Set(['/api/seed/reports/preview','/api/seed/reports/export','/api/seed/processing/govt-pv/preview','/api/seed/processing/govt-pv/export','/api/intake/preview-allocation']);
export function fail(code:string,message:string,status=400):never{throw Object.assign(new Error(message),{code,status});}
export function seedPolicy(config:IntegrationConfig,role:string,seasonId:string){
  const season=config.seasons.find(s=>s.id===seasonId);if(!season)fail('NOT_FOUND','This season is not configured.',404);
  const access=config.access[String(role).toUpperCase()]||'NONE';if(access==='NONE')fail('FORBIDDEN','You do not have access to seed operations.',403);
  const historical=seasonId!==config.currentSeasonId,readOnly=historical||access==='VIEWER';
  const seedRole=access==='VIEWER'?'USER':access as 'ADMIN'|'MANAGER'|'USER';
  const permissions={...PERMISSIONS[seedRole]};if(readOnly)for(const key of Object.keys(permissions))permissions[key as keyof typeof permissions]=false;
  return {season:season!,access,seedRole,historical,readOnly,permissions};
}
export function checkSeedRequest(policy:ReturnType<typeof seedPolicy>,method:string,path:string){
  if(!path.startsWith('/api/seed/')&&!path.startsWith('/api/intake/'))fail('NOT_FOUND','This seed endpoint is unavailable.',404);
  if(path.startsWith('/api/seed/database/'))fail('VALIDATION','Use the cloud backup download in the combined workspace. Local backup folders are retained on the original computer.');
  if(policy.readOnly&&!['GET','HEAD'].includes(method)&&!READ_POSTS.has(path))fail('READ_ONLY',policy.historical?'Historical seasons are available for viewing and reports.':'Your seed access is view-only.',403);
}
export function validateSettings(current:IntegrationConfig,payload:any){
  if(payload.version!==current.version)fail('CONFLICT','Settings changed. Reload before saving.',409);
  if(!['MANUAL','AUTOMATIC'].includes(payload.handoffMode))fail('VALIDATION','Choose a lot hand-off mode.');
  if(!current.seasons.some(s=>s.id===payload.currentSeasonId))fail('VALIDATION','Select a configured current season.');
  const access={...current.access};for(const role of ['SUPERVISOR','DISPATCHER','ACCOUNTANT']){
    const value=payload.access?.[role]??access[role];if(!['NONE','VIEWER','USER','MANAGER'].includes(value))fail('VALIDATION','Choose a valid seed role.');access[role]=value;
  }access.ADMIN='ADMIN';
  return {...current,version:current.version+1,currentSeasonId:payload.currentSeasonId,handoffMode:payload.handoffMode,access};
}
