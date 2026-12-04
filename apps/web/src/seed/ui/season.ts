// Configured by the authenticated route gate before the original operator screens mount.
export const ACTIVE_SEASON={id:'',code:'',year:'',label:'',emptyStart:false};
export let REPORT_SEASON_LABEL='';
export let AUTH_STORAGE_KEY='krishiv-unified:pending';
export let PROCESSING_PREVIEW_STORAGE_KEY='krishiv-unified:pending:preview';
export let API_BASE='';
export const DEFAULT_BACKUP_DIRECTORY='Download a cloud backup from the workspace';
export function seedHref(module:'intake'|'processing'){
 return (module==='intake'?'/platform':'/processing')+(ACTIVE_SEASON.id?'?season='+encodeURIComponent(ACTIVE_SEASON.id):'');
}
export function configureSeedWorkspace(season:typeof ACTIVE_SEASON){
 Object.assign(ACTIVE_SEASON,season);REPORT_SEASON_LABEL=`${season.code} ${season.year}`;
 AUTH_STORAGE_KEY=`krishiv-unified:${season.id}`;
 PROCESSING_PREVIEW_STORAGE_KEY=`${AUTH_STORAGE_KEY}:preview`;
 API_BASE=`/api/seed-workspace/${encodeURIComponent(season.id)}`;
}
