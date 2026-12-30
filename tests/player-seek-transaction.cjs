// Isolated public seek transaction regressions.
const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('js/player/open.js','utf8'),engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)};
const {ganimeDiagPin,ganimeDiagError}=new Function(cut(code,'const GANIME_DIAG_KEY','function ganimeDiagShow')+';return {ganimeDiagPin,ganimeDiagError}')();
const methods=new Function('ganimeDiagError','let ganimeDiagSerial=0;return class X{'+cut(code,'    _isSeekBlocked() {','    get volume()')+'}')(ganimeDiagError).prototype;
const fail=new Function('ganimeIsTrackError','ganimeDiagError','ganimeFriendlyFailure','ganimeErrorDiagnostic','ganimeActiveBuild','ganimeMediaCapabilities','return class X{'+cut(code,'    fail(error, diagnostic) {','    set currentTime(')+'}')(()=>false,ganimeDiagError,()=>'',()=>({}),()=> 'p2seek5s2b',()=>({})).prototype;
function setup(){
 let pins=[],events=[],finish,rej;const native={currentTime:4009n,ganimeDiagnosticSnapshot:()=>({seekId:0}),ganimeCancelSeek(){this.cancelled=true}};
 const c=Object.create(methods);Object.assign(c,{engine:native,_started:true,_queuedSeekMs:null,_setSeekMask(){},_scheduleSeekUnmask(){},_clearTimers(){},_diagSample(){},_releaseEngine(){this.engine=null},emit:e=>events.push(e),enqueue:f=>Promise.resolve().then(()=>f(native)),_diagEvent:(event,data={})=>{const snap=native.ganimeDiagnosticSnapshot();pins=ganimeDiagPin(pins,{session:1,build:'p2seek5s2b',event,...data,actualClock:Number(native.currentTime)/1000,engineSeekId:snap.seekId,seekTargetMs:snap.seekTargetMs,seekPhase:snap.seekPhase,demuxSeek:snap.demuxSeek});},_nativeSeek:()=>new Promise((r,j)=>{finish=r;rej=j}),fail:fail.fail});
 Object.defineProperty(c,'currentTime',Object.getOwnPropertyDescriptor(fail,'currentTime'));
 return {c,native,events,get pins(){return pins},resolve:()=>finish(),reject:e=>rej(e)};
}
async function run(){
 const t=setup(),p=t.c._coalescedSeek(20232n,'engine-ui');await Promise.resolve();
 t.native.ganimeDiagnosticSnapshot=()=>({seekId:1,seekTargetMs:20232,seekPhase:'demux-return',demuxSeek:{seekId:1,targetMs:20232,result:20020}});
 t.c.fail(Object.assign(Error('Timed out buffering seek position'),{name:'TimeoutError'}),{phase:'Seeking'});
 assert.equal(t.pins[0].seeks[0].state,'timed-out');assert.equal(t.c.currentTime,4.009);assert.equal(t.c._seekInFlight,false);assert.equal(t.native.cancelled,true);
 t.native.ganimeDiagnosticSnapshot=()=>({seekId:1,seekTargetMs:20232,seekPhase:'complete',demuxSeek:{seekId:1,targetMs:20232,result:20020}});
 t.c._onEngineSeeked(t.native);t.c._diagEvent('seeked',{targetMs:20232});t.c._diagEvent('seek-settled',{targetMs:20232});t.resolve();await p;
 assert.equal(t.pins[0].seeks[0].state,'timed-out');assert.equal(t.events.includes('seeked'),false);
 console.log('PASS watchdog timeout remains terminal after late event and promise');
 const n=setup(),np=n.c._coalescedSeek(7333n);await Promise.resolve();
 n.native.ganimeDiagnosticSnapshot=()=>({seekId:1,seekTargetMs:7333,seekPhase:'failed',demuxSeek:{seekId:1,targetMs:7333,result:-2097152}});
 n.reject(Object.assign(Error('Demux seek failed, ret: -2097152'),{code:-2097152}));await np;
 assert.equal(n.pins[0].seeks[0].state,'failed');assert.equal(n.pins[0].seeks[0].demuxRet,-2097152);assert.equal(n.c.currentTime,4.009);assert.equal(n.events.includes('seeked'),false);
 console.log('PASS negative demux failure preserves real pre-seek clock');
 const h=setup(),hp=h.c._coalescedSeek(10000n);await Promise.resolve();h.native.currentTime=10000n;
 h.native.ganimeDiagnosticSnapshot=()=>({seekId:1,seekTargetMs:10000,seekPhase:'complete',demuxSeek:{seekId:1,targetMs:10000,result:9999}});
 h.c._onEngineSeeked(h.native);assert.equal(h.pins[0].seeks[0].state,'invoked');h.resolve();await hp;assert.equal(h.pins[0].seeks[0].state,'completed');assert.equal(h.events.includes('seeked'),true);assert.equal(h.c.currentTime,10);
 const x=setup(),xp=x.c._coalescedSeek(20000n);await Promise.resolve();x.c._terminateSeeks('cancelled');x.c.engine={currentTime:0n};x.c._onEngineSeeked(x.native);x.resolve();await xp;assert.equal(x.pins[0].seeks[0].state,'cancelled');assert.equal(x.events.includes('seeked'),false);
 console.log('PASS healthy completion, event alone insufficient, old-engine cancellation');
 const z=setup(),zp=z.c._coalescedSeek(10000n);z.c._coalescedSeek(10000n);await Promise.resolve();
 z.native.ganimeDiagnosticSnapshot=()=>({seekId:1,seekTargetMs:10000,seekPhase:'complete',demuxSeek:{seekId:1,targetMs:10000,result:10000}});
 z.c._onEngineSeeked(z.native);z.resolve();await zp;
 assert.equal(z.pins[0].seeks[0].state,'cancelled');assert.equal(z.pins[0].seeks[1].state,'completed');
 console.log('PASS repeated-target superseded request remains cancelled');
 // Actual public seek and doSeek, not merely adapter mocks.
 const calls=[],Ue={MSEThread:{beforeSeek:async()=>calls.push('before'),afterSeek:async()=>{throw Error('unexpected afterSeek')}},DemuxerThread:{seek:async()=>-2097152n}},K={Dh:-1n},P={pq(){},R8(){},z3(){}},ve={SEEKING:'seeking',SEEKED:'seeked',PLAYED:'played'};
 const proto=new Function('Ue','K','P','ve','Ce','b','x','return class X{'+cut(engine,'ganimeEmitSeekDiagnostic(event)','getStreams(){')+'}')(Ue,K,P,ve,0,{A:{safari:false}},{A:{ios:false}}).prototype;
 const ctx=Object.assign(Object.create(proto),{useMSE:true,taskId:1,isDash:()=>false,isHls:()=>false,isLive_:false,video:{currentTime:4.009},formatContext:{streams:[{}]},status:6,fire:e=>calls.push(e)});
 let error;try{await ctx.seek(7333n)}catch(e){error=e}
 assert.equal(error?.code,-2097152);assert.equal(ctx.video.currentTime,4.009);assert.equal(calls.join(),'seeking,before');assert.equal(ctx.status,9);assert.equal(ctx.ganimeNativeSeekPhase,'failed');
 console.log('PASS engine negative seek: no afterSeek, no SEEKED, no clock write');
 await p23c();
}
run().catch(e=>{console.error(e);process.exitCode=1});

async function p23c(){
 const phases=[],timers=[],Ue={MSEThread:{beforeSeek:async()=>0,afterSeek:async()=>10},DemuxerThread:{seek:async()=>10000n}},K={Dh:-1n},P={Yz(){},z3(){}},b={A:{safari:false}},x={A:{ios:false}};
 const proto=new Function('Ue','K','P','Ce','b','x','setTimeout','clearTimeout','return class X{'+cut(engine,'ganimeEmitSeekDiagnostic(event)','ganimeIsSeekBlocked(){')+'ganimeCheckMSE(result){return result}}')(Ue,K,P,0,b,x,(fn,ms)=>{const t={fn,ms};timers.push(t);return t},t=>{if(t)t.cleared=true}).prototype;
 const setup=()=>Object.assign(Object.create(proto),{useMSE:true,taskId:1,isDash:()=>false,isHls:()=>false,video:{currentTime:4},ganimeSeekDiagnostic(event){phases.push({event,phase:this.ganimeNativeSeekPhase,step:this.ganimeBeforeSeekStep??this.ganimeLastMSE?.beforeSeekStep})}});
 const h=setup();await h.doSeek(10000n,0);assert.equal(phases.map(p=>p.step).join(','),'beforeSeek-rpc-return,demux-invoke,demux-return,complete');assert.equal(timers[0].ms,10000);assert(timers[0].cleared);
 console.log('PASS healthy RPC return, demux invoke, demux return and complete');
 for(const safari of [false,true]){
  phases.length=0;b.A.safari=safari;const c=setup();Ue.MSEThread.beforeSeek=()=>{c.ganimeLastMSE={beforeSeekStep:'audio-reset'};return new Promise(()=>{})};
  const p=c.doSeek(10000n,0).then(()=>null,e=>e);const t=timers.at(-1);assert.equal(t.ms,safari?20000:10000);assert(t.ms<28000);t.fn();assert.equal((await p).name,'TimeoutError');assert.equal(phases.at(-1).event,'seek-timeout');assert.equal(phases.at(-1).step,'audio-reset');assert.equal(c.ganimeNativeSeekPhase,'beforeSeek');assert(t.cleared);
 }
 console.log('PASS stuck beforeSeek RPC bounded at 10s/20s with worker step preserved');
 phases.length=0;b.A.safari=false;Ue.MSEThread.beforeSeek=async()=>0;Ue.DemuxerThread.seek=()=>new Promise(()=>{});const d=setup();void d.doSeek(10000n,0);for(let i=0;i<10;i++)await Promise.resolve();assert.equal(d.ganimeNativeSeekPhase,'demux-invoke');assert.equal(d.ganimeBeforeSeekStep,'demux-invoke');assert.equal(d.ganimeLastDemuxSeek,null);
 console.log('PASS stuck demux stays demux-invoke');
 const {ganimeDiagAppend,ganimeDiagPin,ganimeDiagClean}=new Function(cut(code,'const GANIME_DIAG_KEY','function ganimeDiagRecord')+';return {ganimeDiagAppend,ganimeDiagPin,ganimeDiagClean}')();
 const event={session:1,build:'p2seek5s2b',event:'seek-timeout',engineSeekId:1,seekTargetMs:10000,seekPhase:'beforeSeek',beforeSeekStep:'drain-timeout',mseTrace:{pendingPullCount:1,beforeSeekElapsedMs:6000,audioSbUpdating:true,videoSbUpdating:false,sbResetErr:'InvalidStateError',url:'secret'}};
 let ring=ganimeDiagAppend([],event);for(let i=0;i<100;i++)ring=ganimeDiagAppend(ring,{event:'sample',clock:i});assert.equal(ring[0].event,'seek-timeout');assert.equal(ring.length,40);assert.equal(ganimeDiagClean(event).mseTrace.url,undefined);
 let pins=ganimeDiagPin([],{session:1,build:'p2seek5s2b',event:'seek-request',op:1,targetMs:10000});pins=ganimeDiagPin(pins,{session:1,build:'p2seek5s2b',event:'seek-invoke',op:1,targetMs:10000,expectedEngineSeekId:1});pins=ganimeDiagPin(pins,event);assert.equal(pins[0].seeks[0].timeoutEvents[0].mseTrace.sbResetErr,'InvalidStateError');assert.equal(pins[0].seeks[0].beforeSeekStep,'drain-timeout');
 console.log('PASS forced timeout survives sample ring eviction and is pinned with safe fields');
}
