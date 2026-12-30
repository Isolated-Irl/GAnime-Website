// Run from repository root: node tests/player-mse-generation.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const mse=fs.readFileSync('vendor/libmedia-patched/773.avplayer.js','utf8');
const adapter=fs.readFileSync('js/player/open.js','utf8');
const engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j)};
const NOPTS=-9223372036854775808n;
const mem=new Map(),tb=new Map(),get=p=>mem.get(p)??0n;
const s={f:{17:get,15:p=>Number(get(p)),20:()=>0,25:()=>0}},c={M:{17:(p,v)=>mem.set(p,v),15:(p,v)=>mem.set(p,BigInt(v))}};
const g={Dh:NOPTS,i0:{num:1,den:1000}},r={o9:'ptr'};
const timebase=v=>typeof v==='number'?(tb.get(v)||g.i0):v;
const m={Mr:(value,from,to)=>{const x=timebase(from),y=timebase(to);return value*BigInt(x.num)*BigInt(y.den)/(BigInt(x.den)*BigInt(y.num))}};
const a={Mr:(to,from)=>tb.set(to,timebase(from))};
const l={rU:()=>0,fQ:()=>false},D={jk:(a,b)=>a<b?a:b};
const T={R8(){},Yz(){}},P={mW:()=>false},I={mW:()=>false},C={A:()=>0},A={A:{safari:false}},B={A:{ios:false}},R={bX(){}};
const deps={s,c,g,r,m,a,l,D,T,P,I,C,A,B,R,$:'test'};
const proto=new Function(...Object.keys(deps),'return class X{'+cut(mse,'ganimeTrace(t,patch','getSourceOpenHandler(t)')+cut(mse,'async pullAVPacket(t,e,','writeAVPacket(t,e)')+cut(mse,'swap(t,e){','createLoop(t,e)')+cut(mse,'async beforeSeek(t){','async setPlayRate(t,e)')+'}')(...Object.values(deps)).prototype;
let id=10000;
function packet(pts,flags=0){const p=id;id+=1000;mem.set(p+8,BigInt(pts));mem.set(p+16,BigInt(pts));mem.set(p+36,BigInt(flags));tb.set(p+72,g.i0);return p}
function setup(){
 const released=[],stopped=[],notifications=[],pending=[];
 function stream(type,codecpar,timebase){
  mem.set(codecpar+4,BigInt(type==='audio'?86018:27));mem.set(codecpar+144,1024n);
  tb.set(timebase.ptr,timebase);
  return {type,codecpar,frontPacket:0,backPacket:0,frontBuffered:false,packetEnded:false,ended:false,startTimestamp:0n,loop:{stop(){stopped.push(type)}},enableRawMpeg:true,bufferQueue:{flush(){}},track:{reset(){}},pullQueue:{queue:[],ended:false,frameCount:NOPTS,lastPTS:0n,lastDTS:0n,diff:0n,useSampleRateTimeBase:type==='audio'},oformatContext:{streams:[{timeBase:timebase}]},pullIPC:{type}};
 }
 const t={taskId:'t',audio:stream('audio',1000,{num:1,den:48000,ptr:6001}),video:stream('video',2000,{num:1,den:1000,ptr:6002}),avpacketPool:{release(p){assert(p>0);assert(!released.includes(p));released.push(p)}},controlIPCPort:{notify(event,data){notifications.push({event,data})}}};
 const p=Object.assign(Object.create(proto),{tasks:new Map([['t',t]]),pullAVPacketInternal:async(task,port)=>new Promise(resolve=>pending.push({kind:port.type,resolve}))});
 return {p,t,released,stopped,notifications,pending};
}
const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
async function run(){
 // Old swap starts a real asynchronous pull; seek resets before it resolves.
 const q=setup(),{p,t}=q; t.audio.frontPacket=packet(721900);t.audio.frontBuffered=true;t.audio.pullQueue.frameCount=34651200n;
 assert.equal(p.swap(t.audio,t),true);assert.equal(q.pending.length,1);
 const old=packet(721920),before=p.beforeSeek('t');await tick();
 assert.equal(q.stopped.slice(0,2).join(','),'audio,video');assert.equal(t.audio.pullQueue.frameCount,NOPTS);assert.equal(t.audio.frontBuffered,false);assert.equal(t.audio.backPacket,0);
 q.pending[0].resolve(old);await before;await tick();
 assert.equal(q.released.filter(x=>x===old).length,1);assert.equal(t.audio.pullQueue.frameCount,NOPTS);assert.equal(t.audio.frontBuffered,false);assert.equal(t.ganimeTrace.stalePullsDropped,1);
 console.log('PASS stale 721920 ms pull released once after reset; neither frameCount nor front slots poisoned');
 // Healthy new sync: actual sample-rate rewrite and raw evidence.
 const video=packet(908908,1),audio=packet(908920);
 p.pullAVPacketInternal=async(task,port)=>port.type==='video'?video:audio;
 assert.equal(await p.syncToKeyframe(t),true);
 assert.equal(t.audio.pullQueue.frameCount,43628160n);assert.equal(t.ganimeTrace.firstRawAudioDtsMs,908920);assert.equal(t.ganimeTrace.firstRawAudioPtsMs,908920);assert.equal(t.ganimeTrace.firstAudioPtsMs,908920);assert.equal(t.ganimeTrace.audioPtsMs,908920);assert.equal(t.ganimeTrace.videoPtsMs,908908);assert.equal(t.ganimeTrace.audioPullCount,1);assert.equal(t.ganimeTrace.syncExitReason,'matched');assert.equal(t.ganimeTrace.syncExited,true);
 console.log('PASS healthy post-seek seed 908920 ms and matched keyframe');
 // Legitimate long alignment must not fail at an arbitrary low pull limit.
 const long=setup();let count=0;long.p.pullAVPacketInternal=async(task,port)=>port.type==='video'?packet(20020,1):packet(3200+Math.floor(count++*1024/48));
 await long.p.syncToKeyframe(long.t);assert(long.t.ganimeTrace.audioPullCount>=789);assert(long.t.ganimeTrace.syncExited);assert.equal(long.t.ganimeTrace.syncExitReason,'matched');
 console.log('PASS long AAC alignment (>=789 pulls) remains supported');
 // Cancel while waiting on audio: the sync must reject without resolving the request.
 const x=setup();const xx=x.p.syncToKeyframe(x.t).then(()=>null,e=>e);await tick();assert.equal(x.pending[0].kind,'video');const vp=packet(908908,1);x.pending[0].resolve(vp);await tick();assert.equal(x.pending[1].kind,'audio');
 await x.p.ganimeCancelSeek('t');const err=await xx;assert.equal(err.name,'AbortError');assert.equal(x.t.ganimeTrace.syncExitReason,'cancelled');assert.equal(x.t.ganimeTrace.syncExited,false);assert.equal(x.released.filter(z=>z===vp).length,1);
 const ap=packet(721920);x.pending[1].resolve(ap);await tick();assert.equal(x.released.filter(z=>z===ap).length,1);assert.equal(x.t.audio.pullQueue.frameCount,NOPTS);
 console.log('PASS cancellation exits pending sync immediately; late packet released once');
 // Timeout and budget checks use virtual elapsed time; pending wait timer separately tested.
 const y=setup();let now=0;y.p.ganimeNow=()=>now;const yp=y.p.syncToKeyframe(y.t).then(()=>null,e=>e);await tick();now=20001;const p1=packet(908908,1);y.pending[0].resolve(p1);const ye=await yp;assert.equal(ye.name,'TimeoutError');assert.equal(y.t.ganimeTrace.syncExitReason,'timeout');assert.equal(y.released.filter(z=>z===p1).length,1);
 const z=setup(),ep=z.p.ganimeEpoch(z.t);let be;try{z.p.ganimeBudget(z.t,ep,{deadline:z.p.ganimeNow()+1000,pulls:32768})}catch(e){be=e}assert.equal(be.ganimeReason,'budget');assert.equal(z.t.ganimeTrace.syncExitReason,'budget');
 console.log('PASS elapsed deadline and generous 32768-pull budget');
 const timer=setup(),token=timer.p.ganimeEpoch(timer.t);const tw=timer.p.ganimeWait(timer.t,token,new Promise(()=>{}),{deadline:timer.p.ganimeNow()+5}).then(()=>null,e=>e);
 assert.equal((await tw).name,'TimeoutError');assert.equal(timer.t.ganimeTrace.syncExitReason,'timeout');
 console.log('PASS deadline interrupts an unresolved packet wait');
 const broken=setup(),brokenEpoch=broken.p.ganimeEpoch(broken.t);broken.p.ganimeAbort=()=>{throw Error('cleanup')};const rejected=broken.p.ganimeWait(broken.t,brokenEpoch,new Promise(()=>{}),{deadline:broken.p.ganimeNow()+5}).then(()=>null,e=>e);assert.equal((await rejected).name,'TimeoutError');assert.equal(brokenEpoch.waiters.size,0);
 const drained=setup();drained.t.ganimePendingPulls=new Set([new Promise(()=>{})]);let nowDrain=0;drained.p.ganimeNow=()=>nowDrain;const origWait=drained.p.ganimeWait;drained.p.ganimeWait=function(t,ep,p,w){nowDrain=w.deadline;return origWait.call(this,t,ep,p,w)};const failDrain=await drained.p.beforeSeek('t');assert.equal(failDrain.ganimeSeekFailure,'timeout');assert.equal(failDrain.trace.beforeSeekStep,'drain-timeout');assert.equal(failDrain.trace.pendingPullCount,1);assert.equal(failDrain.trace.beforeSeekElapsedMs,6000);assert(drained.notifications.some(n=>n.data.seekDiagnostic==='seek-timeout'));assert.equal(drained.t.ganimeTrace.audioSbUpdating,false);assert.equal(drained.t.ganimeTrace.videoSbUpdating,false);
 assert.equal(q.notifications.filter(n=>n.data.seekDiagnostic==='seek-step').map(n=>n.data.trace.beforeSeekStep).slice(0,9).join(','),'loops-stopped,generation-advanced,slots-released,audio-flush,audio-reset,video-flush,video-reset,drain-start,drain-complete');assert.equal(q.notifications.filter(n=>n.data.trace.beforeSeekStep==='beforeSeek-return').length>0,true);
 console.log('PASS timeout cleanup throw still rejects; beforeSeek steps and forced drain timeout');
 // Validate new privacy-safe evidence survives sanitizer and old terminal states remain immutable.
 const {ganimeDiagClean,ganimeDiagPin}=new Function(cut(adapter,'const GANIME_DIAG_KEY','function ganimeDiagRecord')+';return {ganimeDiagClean,ganimeDiagPin}')();
 const trace=ganimeDiagClean({mseTrace:{...t.ganimeTrace,url:'https://secret.invalid/token'}});
 assert.equal(trace.mseTrace.firstRawAudioDtsMs,908920);assert.equal(trace.mseTrace.syncExitReason,'matched');assert.equal(trace.mseTrace.url,undefined);assert.equal(trace.mseTrace.stalePullsDropped,1);
 let pins=[];const add=e=>pins=ganimeDiagPin(pins,{session:1,build:'p2seek2',...e});
 add({event:'seek-request',op:1,targetMs:500});add({event:'seek-invoke',op:1,targetMs:500,expectedEngineSeekId:1});add({event:'seeked',engineSeekId:1,seekTargetMs:500,seekPhase:'complete'});
 assert.equal(pins[0].seeks[0].state,'invoked');add({event:'seek-terminal',op:1,targetMs:500,state:'timed-out'});assert.equal(pins[0].seeks[0].state,'timed-out');
 const bridge=new Function('Ue','return class X{'+cut(engine,'ganimeCheckMSE(result)','ganimeCheckSeek(t)')+'}')({MSEThread:{ganimeCancelSeek:id=>{assert.equal(id,'t');return Promise.resolve()}}}).prototype;
 const owner=Object.assign(Object.create(bridge),{useMSE:true,taskId:'t',ganimePublicSeek:{cancelled:false}});owner.ganimeCancelSeek();assert(owner.ganimePublicSeek.cancelled);
 let failure;try{owner.ganimeCheckMSE({ganimeSeekFailure:'timeout',trace:{firstRawAudioDtsMs:721920}})}catch(e){failure=e}assert.equal(failure.name,'TimeoutError');assert.equal(owner.ganimeLastMSE.firstRawAudioDtsMs,721920);assert.equal(owner.ganimeLastMSE.syncExitReason,'timeout');
 console.log('PASS diagnostics, prior terminal semantics and worker cancellation/failure bridge');
}
run().catch(e=>{console.error(e);process.exitCode=1});
