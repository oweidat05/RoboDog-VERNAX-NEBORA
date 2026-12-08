import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
const ROBOT='a7fed0b9-57f4-4626-8775-f5c614d7135b';
const TOKEN='synthetic-merge-device-token';
let robot, writes=[], audits=[], calls=0;
const db={robot:{findUnique:async()=>{calls++;return robot;},updateMany:async({where,data})=>{if(robot.deviceTokenHash!==where.deviceTokenHash)return {count:0};robot={...robot,...data};return {count:1};}},auditLog:{create:async({data})=>{audits.push(data);return data;}},$transaction:async fn=>fn(db)};
mock.module('../src/config/database.js',{namedExports:{prisma:db}});
mock.module('../src/services/telemetry.service.js',{namedExports:{
getLatestRobotTelemetry:async()=>{},getRobotTelemetryHistory:async()=>{},getRobotTelemetrySamples:async()=>{},
createRobotTelemetrySample:async(id,payload)=>{writes.push({id,payload});return {telemetry:{id:46},wasCreated:true};},
}});
const {hashDeviceToken,assertRobotDeviceToken,provisionRobotDeviceToken}=await import('../src/services/device-auth.service.js');
const {createRobotTelemetrySample}=await import('../src/controllers/telemetry.controller.js');
const {clientIpFromRequest}=await import('../src/services/audit.service.js');
async function ingest({token,source='esp32',auth,id=ROBOT}={}){
 const request={params:{robotId:id},body:{source,messageId:'synthetic1'},auth,headers:{'x-forwarded-for':'spoof'},ip:'127.0.0.1',get:key=>key==='x-device-token'?token:undefined};
 let status,body,error;const response={status(code){status=code;return this;},json(value){body=value;return this;}};
 await createRobotTelemetrySample(request,response,e=>error=e);
 return {status:error?.status??status,body,error};
}
test('device credentials bind the robot and source without operator impersonation',async()=>{
 robot={id:ROBOT,deviceTokenHash:hashDeviceToken(TOKEN)};
 const admin={user:{id:'synthetic-admin',role:'ADMIN',mustChangePassword:false}};
 assert.equal((await ingest({token:TOKEN})).status,201);
 assert.equal(audits.at(-1).actorUserId,null);
 assert.equal((await ingest({token:TOKEN,auth:admin})).status,201);
 assert.equal(audits.at(-1).actorUserId,null);
 const n=writes.length;
 assert.equal((await ingest({token:TOKEN,source:'slam-laptop'})).status,403);
 assert.equal((await ingest({auth:admin})).status,403);
 assert.equal((await ingest()).status,401);
 assert.equal((await ingest({token:'wrong-synthetic-token'})).status,401);
 assert.equal(writes.length,n);
 assert.equal((await ingest({auth:admin,source:'slam-laptop'})).status,201);
 assert.equal(audits.at(-1).actorUserId,'synthetic-admin');
});
test('invalid device robot ID is rejected before Prisma and missing robot returns404',async()=>{
 calls=0; await assert.rejects(assertRobotDeviceToken('invalid',TOKEN),e=>e.status===400);assert.equal(calls,0);
 robot=null; await assert.rejects(assertRobotDeviceToken(ROBOT,TOKEN),e=>e.status===404);
});
test('provisioning is idempotent, requires explicit rotation and does not expose tokens',async()=>{
 robot={id:ROBOT,deviceTokenHash:null};
 assert.deepEqual(await provisionRobotDeviceToken(ROBOT,TOKEN),{changed:true});
 assert.deepEqual(await provisionRobotDeviceToken(ROBOT,TOKEN),{changed:false});
 const before=robot.deviceTokenHash;
 await assert.rejects(provisionRobotDeviceToken(ROBOT,'different-synthetic-token'),e=>e.status===409);
 assert.equal(robot.deviceTokenHash,before);
 assert.deepEqual(await provisionRobotDeviceToken(ROBOT,'different-synthetic-token',{allowRotation:true}),{changed:true});
 assert.notEqual(robot.deviceTokenHash,before);
});
test('audit IP obeys Express trust policy instead of caller forwarding headers',()=>{
 assert.equal(clientIpFromRequest({ip:'127.0.0.1',headers:{'x-forwarded-for':'203.0.113.99'}}),'127.0.0.1');
 assert.equal(clientIpFromRequest({socket:{remoteAddress:'::1'},headers:{'x-forwarded-for':'203.0.113.99'}}),'::1');
});
