import {seedContext} from '../../integration/seed-context';
export const config={
  get mongodbUri(){return process.env.MONGODB_URI||'';},
  get mongodbDatabase(){return seedContext().policy.season.database;},
  get season(){return {...seedContext().policy.season,locked:true};},
  seedDefaultMasters:false,
  enableDiscrepancyWorkflow:true,
  workspaceRoot:process.cwd(),backupRoot:'',importAdminPassword:'',
  requestBodyLimitBytes:800000,loginRateLimitMax:20
};
