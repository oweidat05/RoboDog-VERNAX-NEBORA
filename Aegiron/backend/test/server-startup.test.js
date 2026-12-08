import assert from 'node:assert/strict';
import {test,mock} from 'node:test';
let enabled=false, events=[],boundCallback,purgeGate,smtpGate;
const server={address:()=>({address:'::',family:'IPv6',port:41234}),close:cb=>{events.push('http.close');cb();}};
const monitor={start:()=>events.push('monitor.start'),stop:async()=>events.push('monitor.stop')};
mock.module('../src/app.js',{namedExports:{app:{listen:(_port,_host,cb)=>{boundCallback=cb;return server;}}}});
mock.module('../src/config/database.js',{namedExports:{prisma:{$disconnect:async()=>events.push('prisma.disconnect')}}});
mock.module('../src/config/local-health-monitor.js',{namedExports:{readLocalHealthMonitorConfig:()=>({enabled,timeoutMs:1000,intervalMs:5000})}});
mock.module('../src/config/local-health-database.js',{namedExports:{createLocalHealthDatabase:()=>({prisma:{},disconnect:async()=>events.push('health.disconnect')})}});
mock.module('../src/services/local-health-monitor.js',{namedExports:{createLocalHealthMonitor:options=>{assert.equal(options.healthUrl,'http://[::1]:41234/api/health');return monitor;}}});
mock.module('../src/services/system-status.service.js',{namedExports:{createRobotSystemStatusSnapshot:async()=>{}}});
mock.module('../src/services/auth.service.js',{namedExports:{purgeExpiredDeletedUsers:async()=>{events.push('purge');await purgeGate;}}});
mock.module('../src/utils/email.js',{namedExports:{verifySmtpDelivery:async()=>{events.push('smtp.verify');await smtpGate;}}});
for(const monitorEnabled of [false,true])test(`startup tasks and ordered shutdown with monitor enabled=${monitorEnabled}`,async(t)=>{
 enabled=monitorEnabled;events=[];
 const beforeInt=process.listeners('SIGINT'),beforeTerm=process.listeners('SIGTERM');
 t.after(()=>{for(const [signal,before]of[['SIGINT',beforeInt],['SIGTERM',beforeTerm]])for(const fn of process.listeners(signal))if(!before.includes(fn))process.removeListener(signal,fn);});
 await import(`../src/server.js?monitor=${monitorEnabled}`);boundCallback();
 assert.deepEqual(events,monitorEnabled?['purge','smtp.verify','monitor.start']:['purge','smtp.verify']);
 const stop=process.listeners('SIGTERM').find(fn=>!beforeTerm.includes(fn));stop();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events.slice(2+(monitorEnabled?1:0)),monitorEnabled?['monitor.stop','health.disconnect','http.close','prisma.disconnect']:['http.close','prisma.disconnect']);
 stop();await new Promise(resolve=>setImmediate(resolve));assert.equal(events.filter(x=>x==='http.close').length,1);
});

test('shutdown drains pending startup jobs before disconnecting the application pool',async(t)=>{
 enabled=false;events=[];let releasePurge,releaseSmtp;
 purgeGate=new Promise(resolve=>releasePurge=resolve);smtpGate=new Promise(resolve=>releaseSmtp=resolve);
 const beforeInt=process.listeners('SIGINT'),beforeTerm=process.listeners('SIGTERM');
 t.after(()=>{for(const [signal,before]of[['SIGINT',beforeInt],['SIGTERM',beforeTerm]])for(const fn of process.listeners(signal))if(!before.includes(fn))process.removeListener(signal,fn);});
 await import('../src/server.js?startup=delayed');boundCallback();
 process.listeners('SIGTERM').find(fn=>!beforeTerm.includes(fn))();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(events.includes('http.close'),true);assert.equal(events.includes('prisma.disconnect'),false);
 releasePurge();await new Promise(resolve=>setImmediate(resolve));assert.equal(events.includes('prisma.disconnect'),false);
 releaseSmtp();await new Promise(resolve=>setImmediate(resolve));assert.equal(events.at(-1),'prisma.disconnect');
 purgeGate=undefined;smtpGate=undefined;
});
