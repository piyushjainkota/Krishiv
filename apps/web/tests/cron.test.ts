import test from 'node:test';
import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {GET} from '../app/api/cron/daily-report/route';
test('daily report endpoint requires the configured bearer secret and respects disabled email',async()=>{
 process.env.CRON_SECRET='isolated-test-only-cron-secret';process.env.DAILY_EMAIL_ENABLED='false';
 const unauth=await GET(new NextRequest('http://localhost/api/cron/daily-report'));assert.equal(unauth.status,401);
 const wrong=await GET(new NextRequest('http://localhost/api/cron/daily-report',{headers:{authorization:'Bearer wrong'}}));assert.equal(wrong.status,401);
 const valid=await GET(new NextRequest('http://localhost/api/cron/daily-report',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}}));assert.equal(valid.status,200);assert.equal((await valid.json()).status,'DISABLED');
});
