// Diagnostic sanitizer/ring contract checks; run node tests/player-diagnostics.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('js/player/open.js','utf8');
const start=code.indexOf('const GANIME_DIAG_KEY'),end=code.indexOf('function ganimeDiagRecord');
const {ganimeDiagAppend,ganimeDiagClean,ganimeDiagPin}=new Function(code.slice(start,end)+';return {ganimeDiagAppend,ganimeDiagClean,ganimeDiagPin}')();
let ring=[];for(let i=0;i<100;i++)ring=ganimeDiagAppend(ring,{event:'sample',clock:i,source:'https://private.invalid/token',raw:'secret',stats:{bufferReceiveBytes:BigInt(i)}});
assert.equal(ring.length,40);assert.equal(ring[0].clock,60);assert.equal(ring[39].clock,99);assert(!JSON.stringify(ring).includes('private.invalid'));assert(!JSON.stringify(ring).includes('secret'));assert.equal(ring[0].source,'unknown');assert.equal(ring[0].stats.bufferReceiveBytes,60);assert.equal(ganimeDiagClean(Infinity),null);
for(let i=0;i<100;i++)ring=ganimeDiagAppend(ring,{event:'sample',streams:Array(12).fill({codecId:27,width:3840,height:2160,profile:1,level:2,bitDepth:10,bitrate:30000000,channels:2,sampleRate:48000})});
assert(ring.length<=40);assert(JSON.stringify(ring).length<=16384);console.log('PASS diagnostic ring bounds and privacy');

let pins=[];const add=e=>pins=ganimeDiagPin(pins,{session:1,build:'p2diag1',...e});
add({event:'loaded',streams:[{codecId:27,width:1920}],io:{httpPhase:'media-GET',httpStatus:200,supportRange:false,contentRangeNull:true}});
add({event:'resume-state',resumePresent:true,resumeTargetMs:7333});add({event:'seek-request',targetMs:7333,initiator:'resume-restore'});add({event:'seek-request',targetMs:7333,initiator:'adapter'});add({event:'seek-invoke',targetMs:7333});
add({event:'sample',engineSeekId:1,seekTargetMs:7333,seekPhase:'beforeSeek',actualClock:0});assert.equal(pins[0].seeks.length,1);assert.equal(pins[0].seeks[0].engineSeekId,1);
add({event:'seek-settled',targetMs:7333,engineSeekId:1,seekTargetMs:7333,demuxSeek:{seekId:1,targetMs:7333,result:-2097152},innerErr:{targetMs:7333,name:'Error',code:-9},seekPhase:'complete',actualClock:4.009});
for(let i=0;i<100;i++)add({event:'sample',actualClock:10+i,engineSeekId:1,seekTargetMs:7333,demuxSeek:{seekId:1,targetMs:7333,result:-2097152},seekPhase:'complete',io:{httpStatus:200,supportRange:false}});
assert.equal(pins[0].startup.resumeTargetMs,7333);assert.equal(pins[0].startup.streams[0].codecId,27);assert.equal(pins[0].startup.firstIO.contentRangeNull,true);assert.equal(pins[0].seeks[0].state,'failed');assert.equal(pins[0].seeks[0].postClock,4.009);assert.equal(pins[0].seeks[0].innerErr.code,-9);assert.equal(pins[0].seeks[0].initiator,'resume-restore');
add({event:'seek-request',initiator:'adapter',targetMs:313271,engineSeekId:1,seekTargetMs:7333});add({event:'seek-invoke',targetMs:313271});add({event:'sample',engineSeekId:2,seekTargetMs:313271,actualClock:87.235,seekPhase:'demux-return',mseTrace:{phase:'syncToKeyframe',audioPullCount:249,videoPtsMs:313271,audioPtsMs:300000,syncExited:false}});assert.equal(pins[0].seeks.length,2);assert.equal(pins[0].seeks[1].mseTrace.audioPullCount,249);assert.equal(pins[0].seeks[1].mseTrace.syncExited,false);
for(let i=0;i<30;i++)add({event:'seek-request',initiator:'adapter',targetMs:i});assert.equal(pins[0].seeks.length,10);
for(let i=2;i<10;i++)pins=ganimeDiagPin(pins,{event:'open',session:i,build:'p2diag1',source:'https://secret.invalid/token',raw:'secret'});assert.equal(pins.length,3);assert(!JSON.stringify(pins).includes('secret'));assert(JSON.stringify(pins).length<=49152);
console.log('PASS pinned startup, seek retention, pending seek trace, clock, redaction and bounds');

let blocked=[];const blockAdd=e=>blocked=ganimeDiagPin(blocked,{session:100,build:'p2seek1',...e});
blockAdd({event:'seek-blocked',targetMs:7333,initiator:'resume-restore',ret:-9,actualClock:0});
assert.equal(blocked[0].seeks[0].state,'blocked');assert.equal(blocked[0].seeks[0].ret,-9);assert.equal(blocked[0].seeks[0].initiator,'resume-restore');assert.equal(blocked[0].seeks[0].engineSeekId,undefined);
blockAdd({event:'seek-request',targetMs:10000,initiator:'engine-ui'});
blockAdd({event:'seek-blocked',targetMs:10000,initiator:'adapter',actualClock:4,engineSeekId:3,seekTargetMs:9000,seekPhase:'complete'});
assert.equal(blocked[0].seeks.length,2);assert.equal(blocked[0].seeks[1].state,'blocked');assert.equal(blocked[0].seeks[1].initiator,'engine-ui');assert.equal(blocked[0].seeks[1].engineSeekId,undefined);
console.log('PASS blocked seeks pinned without false engine association');

// Preserve classified error milestones across the following unclassified snapshot.
let errors=[];const errorAdd=e=>errors=ganimeDiagPin(errors,{session:200,build:'p2seek5s2b',...e});
const milestone=()=>errors[0].startup.milestones.find(m=>m.event==='error');
errorAdd({event:'error',elapsed:6057,name:'TimeoutError',code:null});
errorAdd({event:'error',elapsed:6058,name:null,code:null,mseTrace:{beforeSeekStep:'drain-timeout',pendingPullCount:2}});
assert.equal(milestone().name,'TimeoutError');assert.equal(milestone().code,null);assert.equal(errors[0].startup.mseTrace.beforeSeekStep,'drain-timeout');
errorAdd({event:'error',elapsed:6059});assert.equal(milestone().name,'TimeoutError');
errorAdd({event:'error',elapsed:6060,code:-9});assert.equal(milestone().code,-9);
errorAdd({event:'error',elapsed:6061});assert.equal(milestone().code,-9);
errorAdd({event:'error',elapsed:6062,name:'MediaDecodeError',code:3,nativeErrorCode:3,errorOrigin:'native-media'});
errorAdd({event:'error',elapsed:6063});errorAdd({event:'error',elapsed:6064,name:'TimeoutError'});
assert.equal(milestone().name,'MediaDecodeError');assert.equal(milestone().code,3);assert.equal(milestone().nativeErrorCode,3);assert.equal(milestone().errorOrigin,'native-media');
console.log('PASS classified timeout/numeric/native error milestones survive unclassified snapshots; native priority preserved');

// v61 (p2lifecycle1): cross-tab clear sync, protected ring cap (20), boolean clear return & stall-sample pause
const fullEnd=code.indexOf('function ganimeDiagShow');
const diagSlice=code.slice(start,fullEnd)+';return {ganimeDiagAppend,ganimeDiagReport,ganimeDiagClear,ganimeDiagRecord,ganimeDiagRead,ganimeDiagReadPinned}';
const store={};
const sharedLS={getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const tabA=new Function('localStorage',diagSlice)(sharedLS);
const tabB=new Function('localStorage',diagSlice)(sharedLS);
tabA.ganimeDiagRecord({event:'open',session:101,build:'p2seek5s2a'});
tabA.ganimeDiagRecord({event:'error',session:101,build:'p2seek5s2a',name:'TimeoutError'});
assert.equal(tabB.ganimeDiagReport().sessions.length,1);
tabB.ganimeDiagRecord({event:'sample',session:101,build:'p2seek5s2a',clock:1});
assert.equal(tabA.ganimeDiagClear(),true);
assert.deepEqual(tabB.ganimeDiagReport().sessions,[]);
assert.deepEqual(tabB.ganimeDiagReport().samples,[]);
tabB.ganimeDiagRecord({event:'open',session:999,build:'p2lifecycle1'});
const afterResync=tabB.ganimeDiagReport();
assert.deepEqual(afterResync.sessions.map(s=>s.session),[999]);
assert(!afterResync.samples.some(s=>s.build==='p2seek5s2a'));
console.log('PASS cross-tab clear prevents resurrection of stale p2seek5s2a records');

let starved=[];for(let i=0;i<40;i++)starved=ganimeDiagAppend(starved,{event:'seek-timeout',session:10+i,build:'p2seek5s2a'});
starved=ganimeDiagAppend(starved,{event:'open',session:500,build:'p2lifecycle1'});
assert(starved.length<=40);
assert(starved.filter(x=>x.event==='seek-timeout').length<=20);
assert(starved.some(x=>x.event==='open'&&x.build==='p2lifecycle1'));
console.log('PASS protected-ring eviction caps old seek-timeouts and retains new open event');

assert.equal(tabA.ganimeDiagClear(),true);
tabA.ganimeDiagRecord({event:'sample',session:777,build:'p2lifecycle1'});
assert.equal(tabA.ganimeDiagReport().samples.length,0);
tabA.ganimeDiagRecord({event:'open',session:777,build:'p2lifecycle1'});
assert.equal(tabA.ganimeDiagReport().samples.length,1);
const brokenLS={getItem:()=>null,setItem(){throw Error('quota')},removeItem(){throw Error('denied')}};
const tabBroken=new Function('localStorage',diagSlice)(brokenLS);
assert.equal(tabBroken.ganimeDiagClear(),false);
console.log('PASS ganimeDiagClear boolean return and sample pause until next lifecycle event');
