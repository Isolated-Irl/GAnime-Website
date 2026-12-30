// Run from repository root: node tests/player-native-error.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8'),code=fs.readFileSync('js/player/open.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j)};
const {ganimeDiagError,ganimeDiagPin,ganimeDiagAppend}=new Function(cut(code,'const GANIME_DIAG_KEY','function ganimeDiagShow')+';return {ganimeDiagError,ganimeDiagPin,ganimeDiagAppend}')();
class Media {constructor(){this.error=null;this.onerror=null;this.currentTime=0}}
const Ue={},P={pq(){},R8(){}},ve={ERROR:'error'},K={Dh:-1n};
const proto=new Function('HTMLVideoElement','Ue','P','Ce','ve','K','return class X{'+cut(engine,'ganimeClearNativeError(){','async replayTo(')+cut(engine,'async stop(){this.ganimeRecoveryClosed=true;','setPlaybackRate(e)')+cut(engine,'onError(e){this.ganimeCancelDeferredRecovery?.("closed");this.fire(ve.ERROR,[e])}','static async detectHDR()')+'}')(Media,Ue,P,0,ve,K).prototype;
const adapter=new Function('ganimeDiagError','ganimeIsTrackError','ganimeFriendlyFailure','ganimeErrorDiagnostic','ganimeActiveBuild','ganimeMediaCapabilities','return class X{'+cut(code,'    _onEngineError(engine,error)','    set currentTime(')+'}')(ganimeDiagError,e=>/subtitle/i.test(e?.message||''),()=>'',(e,phase)=>({phase,raw:e.message,name:e.name,code:e.code}),()=> 'p2seek5s2b',()=>({})).prototype;
function setup(status,audioOnly=false){
 const media=new Media(),events=[],forwarded=[],samples=[];let ring=[],pins=[],clear=0,released=0,tracks=0;
 const record=(event,data={})=>{const e={event,session:1,build:'p2seek5s2b',...data};ring=ganimeDiagAppend(ring,e);pins=ganimeDiagPin(pins,e)};
 const e=Object.assign(Object.create(proto),{status,useMSE:true,video:audioOnly?null:media,audio:audioOnly?media:null,fire(name,args){assert.equal(name,'error');forwarded.push(args[0]);c._onEngineError(e,args[0])}});
 const c=Object.assign(Object.create(adapter),{engine:e,_phase:status===5?'Starting playback':'Playback',_started:status===6,_terminateSeeks(){},_clearTimers(){clear++},_setSeekMask(){},_diagEvent:record,_diagSample(event){samples.push(event);record(event)},_releaseEngine(){released++;this.engine=null},_trackFailed(){tracks++},emit:name=>events.push(name)});
 e.handleTimeupdate(media);
 return {e,c,media,events,forwarded,record,samples,get pins(){return pins},get ring(){return ring},get cleared(){return clear},get released(){return released},get tracks(){return tracks}};
}
async function run(){
 for(const status of [5,6]){
  const q=setup(status);q.media.error={code:3,message:'https://example.invalid/video?token=SECRET'};
  const handler=q.media.onerror;handler();handler();q.e.ganimeCheckNativeMediaError();
  assert.equal(q.forwarded.length,1);assert.equal(q.forwarded[0].name,'MediaDecodeError');assert.equal(q.forwarded[0].message,'MediaDecodeError');
  assert.equal(q.c._failed,true);assert.equal(q.cleared,1);assert.equal(q.released,1);assert.equal(q.events.join(','),'error');
  assert.equal(q.c.lastDiagnostic.nativeErrorCode,3);assert.equal(q.c.lastDiagnostic.errorOrigin,'native-media');
  const milestone=()=>q.pins[0].startup.milestones.find(x=>x.event==='error');
  assert.equal(milestone().nativeErrorCode,3);assert.equal(milestone().errorOrigin,'native-media');
  for(let i=0;i<100;i++)q.record('sample',{clock:i});
  assert.equal(milestone().nativeErrorCode,3);assert(q.ring.some(x=>x.event==='error'&&x.nativeErrorCode===3));
  assert(!JSON.stringify({ring:q.ring,pins:q.pins}).includes('SECRET'));
  console.log('PASS decode error at status '+status+' immediately fails once and survives ring pressure');
 }
 for(const code of [2,4]){
  const q=setup(5,true);q.media.error={code,message:'private'};assert.equal(q.e.ganimeCheckNativeMediaError(),true);assert.equal(q.events.join(','),'error');assert.equal(q.c.lastDiagnostic.nativeErrorCode,code);
 }
 console.log('PASS silent native network/source errors detected by shared check, including audio-only');
 const benign=setup(6);benign.media.error={code:1};assert.equal(benign.media.onerror(),false);benign.media.error=null;assert.equal(benign.e.ganimeCheckNativeMediaError(),false);benign.c._onEngineError(benign.e,Error('Subtitle load failed'));assert.equal(benign.tracks,1);assert.equal(benign.c._failed,undefined);
 const notAllowed=Object.assign(new Error('play permission'),{name:'NotAllowedError',code:3});assert.equal(ganimeDiagError(notAllowed).errorOrigin,undefined);
 const play=new Function('GANIME_PLAY_START_TIMEOUT_MS','return class X{'+cut(code,'    play() {','    pause() {')+'}')(18000).prototype.play;
 let tap=0,failed=0;await play.call({_loading:true,paused:true,_started:false,_diagEvent(){},emit(){},_withProgressTimeout:p=>p,requireTap(){tap++},fail(){failed++},enqueue:async(fn,onError)=>{try{await fn({play:()=>Promise.reject(notAllowed)})}catch(e){onError(e)}}});
 assert.equal(tap,1);assert.equal(failed,0);
 console.log('PASS autoplay NotAllowedError, buffering, abort code 1 and track error stay non-native');
 // Exercise actual stop entry before its first asynchronous unregister completes.
 const old=setup(5),stale=old.media.onerror;let unblock;Ue.MSEThread={unregisterTask:()=>new Promise(r=>{unblock=r})};Object.assign(old.e,{externalSubtitleTasks:[],options:{container:{removeChild(){}}},isMediaStreamMode:()=>false,statsController:{stop(){}},changingStreamPending:[],fire(name,args){if(name==='error'){old.forwarded.push(args[0]);old.c._onEngineError(old.e,args[0])}}});
 const stopping=old.e.stop();assert.equal(old.media.onerror,null);old.media.error={code:3};assert.equal(stale(),false);assert.equal(old.forwarded.length,0);unblock();await stopping;delete Ue.MSEThread;
 const fresh=new Media();old.e.status=5;old.e.video=fresh;old.e.handleTimeupdate(fresh);old.c.engine=old.e;assert.equal(stale(),false);assert.equal(old.forwarded.length,0);
 const first=fresh.onerror;old.e.handleTimeupdate(fresh);fresh.error={code:3};assert.equal(first(),false);assert.equal(fresh.onerror(),true);assert.equal(old.forwarded.length,1);
 console.log('PASS stale callback ignored during teardown, after reopen, and after same-element rebind');
 assert(code.includes("e.on('error', error => this._onEngineError(e,error))"));
 assert(code.includes('this.engine?.ganimeCheckNativeMediaError?.()'));
 assert(engine.indexOf('this.handleTimeupdate(this.video||this.audio),A.A.workerMSE')>=0);
 console.log('PASS production error listener and silent-error check wired');
}
run().catch(e=>{console.error(e);process.exitCode=1});
