
const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('js/player/open.js','utf8'),engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8');
const extract=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)};
const guard=new Function('return class X{'+extract(engine,'ganimeIsSeekBlocked(){','async seek(e){')+'}')().prototype.ganimeIsSeekBlocked;
const io={loaderType:0,supportRange:false,httpStatus:200,httpPhase:'media-GET',flags:4};
const base={isLive_:false,isHls:()=>false,isDash:()=>false,ganimeLastIO:io};
for(const [ctx,expected] of [[base,true],[{...base,ganimeLastIO:null},false],[{...base,ganimeLastIO:{...io,supportRange:true,httpStatus:206,flags:5}},false],[{...base,ganimeLastIO:{...io,flags:5}},false],[{...base,ganimeLastIO:{...io,loaderType:1}},false],[{...base,isLive_:true},false],[{...base,isHls:()=>true},false],[{...base,isDash:()=>true},false],[{...base,ganimeLastIO:{...io,httpPhase:'size-GET'}},false],[{...base,ganimeLastIO:{...io,httpStatus:206}},true]])assert.equal(guard.call(ctx),expected);
assert(engine.includes('async seek(e){if(this.ganimeIsSeekBlocked())return -9;if(P.pq'));
const proto=new Function('let ganimeDiagSerial=0;return class X{'+extract(code,'    _isSeekBlocked() {','    get volume()')+'}')().prototype;
const methods=Object.fromEntries(Object.getOwnPropertyNames(proto).filter(k=>k!=='constructor').map(k=>[k,proto[k]]));
async function run(){
const events=[],ctx={...methods,engine:{ganimeIsSeekBlocked:()=>true},_started:true,_diagEvent:(...e)=>events.push(e),emit:e=>events.push([e]),enqueue:()=>{throw Error('must not queue')},_setSeekMask:()=>{throw Error('must not mask')}};
assert.equal(await ctx._coalescedSeek(7333n,'engine-ui'),-9);assert.equal(ctx._seeking,undefined);assert.equal(ctx._queuedSeekMs,undefined);assert.equal(events[0][0],'seek-blocked');assert.equal(events[1][0],'seekblocked');
assert.equal(await ctx._coalescedSeek(96538n,'engine-ui'),-9);assert.equal(events.filter(e=>e[0]==='seekblocked').length,1);
const healthy={...methods,engine:{ganimeIsSeekBlocked:()=>false},_started:true,_diagEvent(){},emit(){},_setSeekMask(){},enqueue:()=>Promise.resolve('queued')};
assert.equal(await healthy._coalescedSeek(334542n), 'queued');assert.equal(healthy._queuedSeekMs,334542n);assert.equal(healthy._seeking,true);
const late={...methods,engine:{ganimeIsSeekBlocked:()=>true},_started:true,_queuedSeekMs:1234n,_seeking:true,_seekStartedAt:10,_seekTargetSec:1.234,_diagEvent(){},emit(){},_setSeekMask(v){assert.equal(v,false)},_scheduleSeekUnmask(){},_nativeSeek(){throw Error('blocked late seek must not invoke')}};
await late._flushQueuedSeeks(late.engine);assert.equal(late._seeking,false);assert.equal(late._seekTargetSec,null);assert.equal(late._queuedSeekMs,null);assert.equal(late._seekStartedAt,0);
const resumeBlock=extract(code,'        const restoreTarget =','        const active =');
const mp={currentTime:4,_isSeekBlocked:()=>true};const owner={_playedBase:7.333};
const rr=new Function('mp','restore',resumeBlock+';return {verifyResume,skip(){resumeSkipped=true;this._playedBase=0}}').call(owner,mp,7.333);
rr.skip.call(owner);owner._resumeGuardCancel();assert.equal(rr.verifyResume(),false);mp.currentTime=7.332;assert.equal(rr.verifyResume(),false);mp.currentTime=7.333;assert.equal(rr.verifyResume(),true);
console.log('PASS seek admission: capability matrix, blocked queue, throttling, range-enabled path, late block, resume preservation');
 const seek=new Function('return class X{'+extract(engine,'async seek(e){if(this.ganimeIsSeekBlocked())','getStreams(){')+'}')().prototype.seek;
 let clears=0;const realEngine={...base,ganimeLastIO:{...io,httpStatus:206},ganimeIsSeekBlocked:guard,status:6,doSeek(){clears++;throw Error('buffer clear forbidden')}};
 assert.equal(await seek.call(realEngine,7333n),-9);assert.equal(realEngine.status,6);assert.equal(clears,0);
 const notices=[],resumeMp={...methods,engine:realEngine,duration:100,_diagEvent:(...v)=>notices.push(v),emit:v=>notices.push([v]),set currentTime(v){clears++}};
 const resumeOwner={movi:resumeMp,_genLive:()=>true,_settings:()=>({privateViewing:false}),_playedBase:7.333,_fetchAniskipOnce(){},_onTracksReady(){}};
 const actualOnMeta=extract(code,'        const onMeta = () => {','        const onErr = () => {');
 const result=new Function('mp','gen','t','ep','let restore=7.333,resumeSkipped=false,seekAttemptedAt=0;const verifyResume=()=>{throw Error("must not seek")};'+actualOnMeta+';onMeta();return {restore,resumeSkipped,seekAttemptedAt}').call(resumeOwner,resumeMp,1,{},1);
 assert.deepEqual(result,{restore:0,resumeSkipped:true,seekAttemptedAt:0});assert.equal(resumeOwner._playedBase,0);assert.equal(clears,0);assert.equal(notices[0][0],'seek-blocked');assert.equal(notices[0][1].initiator,'resume-restore');assert.equal(notices[0][1].code,-9);assert(!notices.some(x=>JSON.stringify(x).includes('-2097152')));console.log('PASS actual blocked 206 resume-restore and engine seek avoid buffer clearing and fatal error');
}
run().catch(e=>{console.error(e);process.exitCode=1});
