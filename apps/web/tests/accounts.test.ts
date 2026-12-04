import test,{before,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {NextRequest} from 'next/server';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {mongo,ensureIndexes,closeMongo,execute} from '../src/server/mongo';
import {hash} from '../src/server/domain';
import {POST} from '../app/api/route';
const ownerToken='OWNER-QA-'+crypto.randomUUID(),setupToken='LOCAL-SETUP-'+crypto.randomBytes(32).toString('hex'),password='Local-first-password-123';
let replica:MongoMemoryReplSet;
before(async()=>{replica=await MongoMemoryReplSet.create({replSet:{count:1}});process.env.MONGODB_URI=replica.getUri();process.env.MONGODB_DB='native_accounts_qa';process.env.APP_URL='http://localhost:3000';process.env.AUTH_SECRET='local-accounts-test-secret-'.repeat(3);process.env.ADMIN_SETUP_TOKEN=setupToken;process.env.DISPATCH_WRITES_ENABLED='true';await ensureIndexes((await mongo()).db);},{timeout:180000});
beforeEach(async()=>{const {db}=await mongo();for(const name of ['Users','Sessions','Audit','RateLimits','Metadata','Settings'])await db.collection(name).deleteMany({});await db.collection('Users').insertOne({id:'owner',name:'Local Owner',role:'admin',active:true});await db.collection('Sessions').insertOne({id:hash(ownerToken),userId:'owner',expiresAt:new Date(Date.now()+3600000).toISOString()});await db.collection('Settings').insertOne({id:'workspace',season:'RABI',fy:'2026-27',company:{name:'LOCAL QA'}});});
after(async()=>{await closeMongo();await replica.stop();});
const api=(action:string,payload:Record<string,unknown>={},token=ownerToken)=>execute(action,payload,'',token);
const ok=(value:any)=>{assert.equal(value.ok,true,value.error?.message);return value.data;};
test('first owner setup requires a private key, hashes the password, establishes a secure session and cannot run twice',async()=>{
 assert.equal((await api('setupAdmin',{setupToken:'wrong',username:'owner',password},''))?.error.code,'FORBIDDEN');
 const req=new NextRequest('http://localhost:3000/api',{method:'POST',headers:{origin:'http://localhost:3000','content-type':'application/json'},body:JSON.stringify({action:'setupAdmin',payload:{setupToken,username:'Owner.QA',password}})});
 const response=await POST(req),data=ok(await response.json());assert.ok(response.headers.get('set-cookie')?.includes('HttpOnly'));assert.ok(data.token);
 const {db}=await mongo(),owner=await db.collection('Users').findOne({id:'owner'});assert.equal(owner?.username,'owner.qa');assert.notEqual(owner?.passwordHash,password);assert.match(String(owner?.passwordHash),/^\$2[aby]\$/);assert.equal(await db.collection('Users').countDocuments(),1);
 assert.equal((await api('setupAdmin',{setupToken,username:'replacement',password},''))?.error.code,'FORBIDDEN');assert.equal(ok(await api('authStatus',{},'')).setupAvailable,false);
 assert.equal(JSON.stringify(await api('accountInfo',{},data.token)).includes('passwordHash'),false);
});
test('admin creates a login; username login is case-insensitive and rejects bad passwords and duplicate names',async()=>{
 const user=ok(await api('saveUserAccount',{name:'Local Supervisor',username:'Supervisor.QA',password,role:'supervisor',active:true})).user;
 assert.equal((await api('login',{username:'supervisor.qa',password:'incorrect'},''))?.error.code,'UNAUTHENTICATED');
 const login=ok(await api('login',{username:'SUPERVISOR.QA',password},''));assert.equal(ok(await api('accountInfo',{},login.token)).id,user.id);
 assert.equal((await api('saveUserAccount',{name:'Duplicate',username:'supervisor.qa',password,role:'dispatcher',active:true}))?.error.code,'CONFLICT');
 assert.equal((await api('saveUserAccount',{name:'Unauthorized',username:'forbidden',password,role:'admin',active:true},login.token))?.error.code,'FORBIDDEN');
 const list=ok(await api('listUsers')).users;assert.equal(list.find((u:any)=>u.id===user.id).username,'supervisor.qa');assert.equal(JSON.stringify(list).includes('passwordHash'),false);
});
test('reset, role change and disabling revoke the affected login sessions immediately',async()=>{
 const user=ok(await api('saveUserAccount',{name:'Local Staff',username:'staff.qa',password,role:'dispatcher',active:true})).user;
 const first=ok(await api('login',{username:'staff.qa',password},'')).token;
 ok(await api('saveUserAccount',{...user,password:'Updated-password-123',role:'accountant'}));assert.equal((await api('accountInfo',{},first))?.error.code,'UNAUTHENTICATED');
 const second=ok(await api('login',{username:'staff.qa',password:'Updated-password-123'},'')).token;
 ok(await api('saveUserAccount',{...user,role:'accountant',active:false,password:''}));assert.equal((await api('accountInfo',{},second))?.error.code,'UNAUTHENTICATED');assert.equal((await api('login',{username:'staff.qa',password:'Updated-password-123'},''))?.error.code,'UNAUTHENTICATED');
});
test('changing a password requires the current one, revokes other sessions and preserves the owner role',async()=>{
 const owner=ok(await api('setupAdmin',{setupToken,username:'owner.qa',password},''));
 const other=ok(await api('login',{username:'owner.qa',password},'')).token;
 assert.equal((await api('changePassword',{currentPassword:'wrong',password:'New-owner-password-123'},owner.token))?.error.code,'UNAUTHENTICATED');
 const changed=ok(await api('changePassword',{currentPassword:password,password:'New-owner-password-123'},owner.token));assert.equal((await api('accountInfo',{},other))?.error.code,'UNAUTHENTICATED');assert.equal(ok(await api('accountInfo',{},changed.token)).id,'owner');
 assert.equal((await api('saveUserAccount',{id:'owner',name:'Owner',username:'owner.qa',password:'',role:'dispatcher',active:true},changed.token))?.error.code,'FORBIDDEN');
});
test('short and overlong passwords are rejected and anonymous visitors cannot manage accounts',async()=>{
 for(const pwd of ['short','a'.repeat(73)])assert.equal((await api('setupAdmin',{setupToken,username:'owner',password:pwd},''))?.error.code,'VALIDATION');
 assert.equal((await api('listUsers',{},''))?.error.code,'UNAUTHENTICATED');assert.equal((await api('saveUserAccount',{name:'Anonymous',username:'anon',password,role:'admin',active:true},''))?.error.code,'UNAUTHENTICATED');
});
test('assigning a password to a legacy staff account invalidates its old access code',async()=>{
 const code='LOCAL-LEGACY-'+crypto.randomBytes(32).toString('hex'),{db}=await mongo();await db.collection('Users').insertOne({id:'legacy',name:'Legacy staff',role:'dispatcher',active:true,codeHash:hash(code)});
 assert.equal((await api('login',{code},''))?.ok,true);
 ok(await api('saveUserAccount',{id:'legacy',name:'Legacy staff',username:'legacy.staff',password,role:'dispatcher',active:true}));assert.equal((await db.collection('Users').findOne({id:'legacy'}))?.codeHash,undefined);assert.equal((await api('login',{code},''))?.ok,false);assert.equal((await api('login',{username:'legacy.staff',password},''))?.ok,true);
});
