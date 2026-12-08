import assert from 'node:assert/strict';
import { test,mock } from 'node:test';
let tokenHash, updates=0,disconnected=0;
const id='a7fed0b9-57f4-4626-8775-f5c614d7135b';
const noOp={upsert:async()=>({id})};
const db={user:noOp,camera:noOp,tag:noOp,subsystem:noOp,$disconnect:async()=>{disconnected++;},
robot:{upsert:async({update,create})=>{assert.equal(Object.hasOwn(update,'deviceTokenHash'),false);assert.equal(Object.hasOwn(create,'deviceTokenHash'),false);return {id,code:'AEGIRON-01'};},findUnique:async()=>({id,deviceTokenHash:tokenHash}),updateMany:async({data,where})=>{assert.equal(where.deviceTokenHash,tokenHash);tokenHash=data.deviceTokenHash;updates++;return {count:1};}},$transaction:async fn=>fn(db)};
mock.module('../src/config/database.js',{namedExports:{prisma:db}});
mock.module('../src/utils/password.js',{namedExports:{hashPassword:async()=> 'synthetic-password-hash'}});
const {hashDeviceToken}=await import('../src/services/device-auth.service.js');
test('ordinary seeding cannot rotate an existing device token, including stale explicit env',async(t)=>{
 process.env.ADMIN_USERNAME='synthetic_admin';process.env.ADMIN_PASSWORD='Synthetic-only-password';process.env.ADMIN_DISPLAY_NAME='Synthetic Admin';delete process.env.ROOT_USERNAME;
 const output=[];for(const name of ['log','info','error'])t.mock.method(console,name,(...args)=>output.push(args));
 const token='synthetic-new-device-token';const old='synthetic-existing-device-token';tokenHash=hashDeviceToken(old);
 for(const [supplied,expectedExit,expectedUpdates]of [[null,undefined,0],[old,undefined,0],[token,1,0]]){
  if(supplied)process.env.ROBOT_DEVICE_TOKEN=supplied;else delete process.env.ROBOT_DEVICE_TOKEN;
  process.exitCode=undefined;await import(`../src/scripts/seed.js?seed-case=${supplied??'absent'}`);
  assert.equal(tokenHash,hashDeviceToken(old));assert.equal(process.exitCode,expectedExit);assert.equal(updates,expectedUpdates);
 }
 tokenHash=null;process.env.ROBOT_DEVICE_TOKEN=token;process.exitCode=undefined;
 await import('../src/scripts/seed.js?seed-case=initial');assert.equal(updates,1);assert.equal(tokenHash,hashDeviceToken(token));
 assert.equal(disconnected,4);assert.equal(JSON.stringify(output).includes(token),false);assert.equal(JSON.stringify(output).includes(old),false);
 process.exitCode=undefined;delete process.env.ROBOT_DEVICE_TOKEN;
});
