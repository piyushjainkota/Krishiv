import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type {MongoClient,Db,ClientSession} from 'mongodb';
import {hash,type Row} from './domain';
export const ACCOUNT_ACTIONS=new Set(['authStatus','accountInfo','listUsers','saveUserAccount','setupAdmin','changePassword']);
const deny=(code:string,message:string):never=>{throw Object.assign(new Error(message),{code});};
const publicUser=(u:Row)=>({id:u.id,name:u.name,username:u.username||'',role:u.role,active:u.active,hasPassword:!!u.passwordHash});
const roles=['admin','supervisor','dispatcher','accountant'];
function username(value:unknown){const result=String(value||'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(result))deny('VALIDATION','Use a username with 3–64 letters, numbers, dots, underscores or hyphens.');return result;}
function password(value:unknown):string{if(typeof value!=='string'||value.length<12||Buffer.byteLength(value)>72)deny('VALIDATION','Use a password of at least 12 characters and at most 72 UTF-8 bytes.');return value as string;}
function equal(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);}
const dummyHash=bcrypt.hashSync('No account uses this generated value '+crypto.randomBytes(20).toString('hex'),12);
export async function accountAction(action:string,payload:Row,token:string,ownerToken:string,client:MongoClient,db:Db):Promise<Row>{
 try{
  if(action==='authStatus'){
   const owner=await db.collection('Users').findOne({id:'owner',active:true},{projection:{passwordHash:1}});
   return {ok:true,data:{nativeLogin:true,setupAvailable:!!owner&&!owner.passwordHash&&(process.env.ADMIN_SETUP_TOKEN||'').length>=32}};
  }
  const findActor=async(session?:ClientSession)=>{
   const record=await db.collection('Sessions').findOne({id:{$in:[token,ownerToken].filter(Boolean).map(hash)},expiresAt:{$gt:new Date().toISOString()}},{session});
   const actor=record&&await db.collection('Users').findOne({id:record.userId,active:true},{session});
   if(!actor)deny('UNAUTHENTICATED','Sign in to manage your account.');return actor!;
  };
  if(action==='accountInfo')return {ok:true,data:publicUser(await findActor())};
  if(action==='listUsers'){const actor=await findActor();if(actor.role!=='admin')deny('FORBIDDEN','Only the admin can manage user logins.');return {ok:true,data:{users:(await db.collection('Users').find({}).sort({name:1}).toArray()).map(publicUser)}};}
  let loginUser:Row|null=null,newHash='',loginName='',actorId='';
  if(action==='login'){
   loginName=username(payload.username);const value=typeof payload.password==='string'&&Buffer.byteLength(payload.password)<=72?payload.password:'';
   loginUser=await db.collection('Users').findOne({username:loginName,active:true});
   const valid=await bcrypt.compare(value,loginUser?.passwordHash||dummyHash);
   if(!valid||!loginUser?.passwordHash)deny('UNAUTHENTICATED','The username or password is incorrect, or this login is disabled.');
  }else if(action==='setupAdmin'){
   const expected=process.env.ADMIN_SETUP_TOKEN||'';
   if(expected.length<32||!equal(String(payload.setupToken||''),expected))deny('FORBIDDEN','The administrator setup key is invalid or setup is unavailable.');
   const owner=await db.collection('Users').findOne({id:'owner',active:true});if(!owner||owner.passwordHash)deny('FORBIDDEN','Administrator setup is already complete or unavailable.');
   loginName=username(payload.username);newHash=await bcrypt.hash(password(payload.password),12);
  }else{
   const actor=await findActor();actorId=String(actor.id);
   if(action==='changePassword'){
    if(!actor.passwordHash||typeof payload.currentPassword!=='string'||Buffer.byteLength(payload.currentPassword)>72||!await bcrypt.compare(payload.currentPassword,actor.passwordHash))deny('UNAUTHENTICATED','Your current password is incorrect.');
    loginUser=actor;newHash=await bcrypt.hash(password(payload.password),12);
   }else if(action==='saveUserAccount'){
    if(actor.role!=='admin')deny('FORBIDDEN','Only the admin can manage user logins.');
    loginName=username(payload.username);if(!String(payload.name||'').trim()||String(payload.name).length>80||!roles.includes(payload.role)||typeof payload.active!=='boolean')deny('VALIDATION','Enter a name, role and active status.');
    if(payload.password)newHash=await bcrypt.hash(password(payload.password),12);
   }else deny('NOT_FOUND','This account action is unavailable.');
  }
  const session=client.startSession();
  try{
   return await session.withTransaction(async()=>{
    await db.collection('Metadata').updateOne({id:'business-write'},{$inc:{revision:1}},{session,upsert:true});
    const audit=async(actor:Row,event:string,target:string,details:Row={})=>db.collection('Audit').insertOne({id:crypto.randomUUID(),at:new Date().toISOString(),actor:actor.name,actorId:actor.id,action:event,target,details},{session});
    const signIn=async(user:Row)=>{
     const next=crypto.randomBytes(48).toString('base64url'),expiresAt=new Date(Date.now()+12*3600000);
     await db.collection('Sessions').insertOne({id:hash(next),userId:user.id,createdAt:new Date().toISOString(),expiresAt:expiresAt.toISOString(),expiresAtDate:expiresAt},{session});await audit(user,'SIGN_IN',user.id);return {ok:true,data:{token:next,user:publicUser(user)}};
    };
    if(action==='login'){
     const user=await db.collection('Users').findOne({id:loginUser!.id,username:loginName,active:true,passwordHash:loginUser!.passwordHash},{session});if(!user)deny('UNAUTHENTICATED','The login changed. Sign in again.');return signIn(user!);
    }
    if(action==='setupAdmin'){
     const owner=await db.collection('Users').findOne({id:'owner',active:true},{session});if(!owner||owner.passwordHash)deny('FORBIDDEN','Administrator setup is already complete or unavailable.');
     if(await db.collection('Users').findOne({username:loginName,id:{$ne:'owner'}},{session}))deny('CONFLICT','That username is already in use.');
     const updated={...owner!,username:loginName,passwordHash:newHash,accountUpdatedAt:new Date().toISOString()};
     await db.collection('Users').updateOne({id:'owner'},{$set:{username:loginName,passwordHash:newHash,accountUpdatedAt:updated.accountUpdatedAt},$unset:{codeHash:''}},{session});await db.collection('Sessions').deleteMany({userId:'owner'},{session});await audit(updated,'ADMIN_LOGIN_CONFIGURED','owner');return signIn(updated);
    }
    const actor=await findActor(session);if(actor.id!==actorId)deny('UNAUTHENTICATED','Sign in again.');
    if(action==='changePassword'){
     if(actor.passwordHash!==loginUser!.passwordHash)deny('CONFLICT','Your password changed. Sign in again.');
     await db.collection('Users').updateOne({id:actor.id},{$set:{passwordHash:newHash,accountUpdatedAt:new Date().toISOString()},$unset:{codeHash:''}},{session});await db.collection('Sessions').deleteMany({userId:actor.id},{session});await audit(actor,'PASSWORD_CHANGED',actor.id);return signIn(actor);
    }
    if(actor.role!=='admin')deny('FORBIDDEN','Only the admin can manage user logins.');
    const id=payload.id?String(payload.id):crypto.randomUUID(),prior=await db.collection('Users').findOne({id},{session});
    if(payload.id&&!prior)deny('NOT_FOUND','User not found.');
    if(id==='owner'&&(actor.id!=='owner'||!payload.active||payload.role!=='admin'))deny('FORBIDDEN','The owner login must remain active with the admin role.');
    if(id===actor.id&&!payload.active)deny('VALIDATION','You cannot disable your own login.');
    if(!prior?.passwordHash&&!newHash)deny('VALIDATION','Set an initial password for this login.');
    if(await db.collection('Users').findOne({username:loginName,id:{$ne:id}},{session}))deny('CONFLICT','That username is already in use.');
    const user={id,name:String(payload.name).trim(),username:loginName,role:payload.role,active:payload.active,accountUpdatedAt:new Date().toISOString(),...(newHash?{passwordHash:newHash}:{})};
    await db.collection('Users').updateOne({id},{$set:user,$setOnInsert:{createdAt:new Date().toISOString()},...(newHash?{$unset:{codeHash:''}}:{})},{session,upsert:true});
    // Password, role, username or access changes invalidate every prior session.
    if(prior&&(newHash||prior.role!==user.role||prior.active!==user.active||prior.username!==loginName))await db.collection('Sessions').deleteMany({userId:id},{session});
    await audit(actor,prior?'USER_LOGIN_UPDATED':'USER_LOGIN_CREATED',id,{name:user.name,username:loginName,role:user.role,active:user.active});return {ok:true,data:{user:publicUser({...prior,...user})}};
   });
  }finally{await session.endSession();}
 }catch(error){const e=error as {code?:string|number;message?:string};return {ok:false,error:{code:e.code===11000?'CONFLICT':typeof e.code==='string'?e.code:'SERVICE_UNAVAILABLE',message:e.code===11000?'That username is already in use.':typeof e.code==='string'?e.message:'Account changes could not finish. Retry after signing in again.'}};}
}
