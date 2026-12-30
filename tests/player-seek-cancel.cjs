// Run from repository root: node tests/player-seek-cancel.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8');
const mse=fs.readFileSync('vendor/libmedia-patched/773.avplayer.js','utf8');
const adapter=fs.readFileSync('js/player/open.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j)};
const build=(s,deps)=>new Function(...Object.keys(deps),'return '+s)(...Object.values(deps));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};
const tick=async()=>{for(let i=0;i<32;i++)await Promise.resolve()};
async function bounded(p){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture stalled')),2000)})])}finally{clearTimeout(timer)}}
const CANCEL=-1048572;
class Controller{
 constructor(){const callbacks=[];this.signal={aborted:false,addEventListener(name,fn){if(name==='abort')callbacks.push(fn)}};this.callbacks=callbacks}
 abort(){if(this.signal.aborted)return;this.signal.aborted=true;for(const f of this.callbacks)f()}
}
function pair(log){
 const make=()=>({pending:new Set,closed:false,on(event,fn){this.fn=fn},notify(event,data){log.push({event,data})},destroy(){this.closed=true;for(const r of this.pending)r.reject(Error('closed'));this.pending.clear()},
 request(method,params,transfers,metadata){const d=deferred(),r={method,params,resolve:d.resolve,reject:d.reject,metadata,owner:this};if(this.closed)return Promise.reject(Error('closed'));this.pending.add(r);Promise.resolve().then(()=>{if(this.peer.closed)throw Error('closed');return this.peer.fn(r)}).catch(e=>{this.pending.delete(r);r.reject(e)});return d.promise},
 reply(r,value,error,transfers,metadata){r.owner.pending.delete(r);log.push({method:r.method,value});if(error)r.reject(error);else{r.metadata?.(metadata);r.resolve(value)}}});
 const a=make(),b=make();a.peer=b;b.peer=a;return[a,b]
}
class Pipeline{constructor(){this.tasks=new Map}}
class Loop{
 constructor(fn){this.fn=fn;this.started=false;this.work=null}
 start(){this.started=true}
 stop(){this.started=false}
 isStarted(){return this.started}
 resetInterval(){}
 emptyTask(){}
 destroy(){this.stop()}
 async stopBeforeNextTick(){if(this.work)await this.work;this.stop()}
 tick(){const p=Promise.resolve().then(()=>this.fn());this.work=p;p.then(()=>{if(this.work===p)this.work=null},()=>{if(this.work===p)this.work=null});return p}
}
const assign={A:(obj,key,value)=>obj[key]=value};
const Reader=build(cut(engine,'class l{constructor(){let e=arguments.length>0&&void 0!==arguments[0]?arguments[0]:1048576','},3389:'),{r:assign,s:{h2:m=>{throw Error(m)}},a:{},n:{A:class{constructor(){return Promise.resolve()}}},o:'reader'});
async function setup(initialMode){
 const log=[],released=[],mseReleased=[],errors=[],requests=[],readReplies=[];let mode=initialMode,entered=deferred(),abortCount=0,reader,loader,produceLate=false;
 const bodyByte=()=>({done:false,value:new Uint8Array([42])});
 const stall=(signal,kind)=>{const d=deferred();entered.resolve(kind);const reject=()=>{abortCount++;d.reject(Object.assign(Error('intentional fixture abort'),{name:'AbortError'}))};if(signal.aborted)reject();else signal.addEventListener('abort',reject);return d.promise};
 const fetch=async(url,opts)=>{requests.push(opts);const head=opts.method==='HEAD';if(!head&&mode==='headers')return stall(opts.signal,'headers');const range=/bytes=(\d+)-(\d+)/.exec(opts.headers.range||'');return{ok:true,status:head?200:206,redirected:false,type:'cors',headers:{get:key=>key.toLowerCase()==='content-length'?'50000000':key.toLowerCase()==='accept-ranges'?'bytes':key.toLowerCase()==='content-range'&&range?'bytes '+range[1]+'-'+range[2]+'/50000000':null},body:{cancel:async()=>{},getReader:()=>({read:async()=>mode==='body'?stall(opts.signal,'body'):bodyByte(),cancel:async()=>{}})}}};
 const Fetch=build(cut(engine,'class d extends h.A{#ganimeFinalUrl=null;constructor(){','},61495:'),{r:assign,s:{A:class{constructor(){return Promise.resolve()}}},a:{nr:-1,NU:-9},n:{__:(o,f)=>Object.entries(o).forEach(([k,v])=>f(v,k))},o:{z3:(...v)=>errors.push(v)},l:{A:()=>0},h:{A:class{constructor(options){this.options=options}}},c:'loader',fetch,AbortController:Controller});
 loader=new Fetch({isLive:false,preload:5242880,retryCount:2,retryInterval:.35});
 const [ioPort,demuxPort]=pair(log),[audioPort,demuxAudio]=pair(log),[videoPort,demuxVideo]=pair(log);
 const Port=function(p){return p};
 const IO=build(cut(engine,'class m extends p.A{constructor(){super()}async createTask(e){let t;switch(e.type)','},74169:'),{p:{A:Pipeline},o:{Ay:Port,S3:'request'},l:{A:class{constructor(){return loader}}},a:{JW:(p,l)=>new Uint8Array(reader.buffer.buffer,p,l)},r:{f:{17:()=>0n}},s:{M:{17(){}}},n:{z3:(...v)=>errors.push(v),R8:(...v)=>errors.push(v),Yz(){}},f:'io',u:{LR:-1}});
 const io=new IO();await io.createTask({type:0,taskId:'t',rightPort:ioPort,stats:0,info:{url:'https://fixture.invalid/media'},range:{from:0,to:-1}});
 let nextPacket=1000,packetStream=new Map;
 const pool={alloc(){return nextPacket+=1000},release(p){assert(!released.includes(p),'duplicate demux release');released.push(p)}};
 const fmt={streams:[{index:0,codecpar:{codecType:1},disposition:0},{index:1,codecpar:{codecType:0},disposition:0}],destroy:async()=>{}};
 const B={async Cj(f,p){try{const data=await f.ioReader.readBuffer(1);assert.equal(data[0],42)}catch(e){readReplies.push(f.ioReader.error);if(produceLate){packetStream.set(p,1);return 0}return f.ioReader.error}packetStream.set(p,1);return 0},
 async jF(f,stream,target){assert.equal(f.ioReader.error,0);assert.equal(f.ioReader.pointer,0);assert.equal(f.ioReader.endPointer,0);assert.equal(loader.aborted,false);assert.equal(loader.startBytes,Number(f.ioReader.getPos()));await f.ioReader.seek(target,true,false);return target}};
 const Demux=build(cut(engine,'class O extends U.A{constructor(){super()}createTask(e){let t,i;','},34181:'),{U:{A:Pipeline},E:{Ay:Port,S3:'request'},c:{sY:()=>1,Eb(){}},l:{gR:-1},w:{A:class{}},C:{A:class{constructor(){return new Reader(8)}}},R:{A:class{}},L:{Xv:()=>fmt},_:{A:{wasmBaseSupported:false}},m:{A:class{constructor(){return pool}}},a:{A:()=>0},s:{A:0},T:{ai:v=>typeof v==='number'},b:{lW(){throw Error('unexpected transferred-buffer write')}},B,D:{A:Loop},S:{Yz(){},pq(){},R8:(...v)=>errors.push(v),z3:(...v)=>errors.push(v),h2:(...v)=>errors.push(v)},$:'demux',M:{A:()=>false},n:{f:{15:p=>packetStream.get(p-32),17:()=>1234n}},I:{__:(a,f)=>a.forEach(f)},P:{T9:(a,b)=>a>b?a:b},u:{Mr:v=>v},g:{i0:{num:1,den:1000}}});
 const demux=new Demux(),control={notify(event,data){log.push({event,data})},destroy(){}};
 demux.createTask({taskId:'t',leftPort:demuxPort,controlPort:control,flags:4,isLive:false,stats:0,bufferLength:8});
 const task=demux.tasks.get('t');reader=task.ioReader;
 await demuxPort.request('open',{},[],m=>{assert.equal(m.loaderType,0);assert.equal(m.supportRange,true);reader.ganimeFetchIO=true});
 await demux.connectStreamTask('t',0,demuxAudio);await demux.connectStreamTask('t',1,demuxVideo);await demux.startDemux('t',false,10);
 const worker=build('class X{'+cut(mse,'ganimeTrace(t,patch','getSourceOpenHandler(t)')+cut(mse,'async beforeSeek(t){','async setPlayRate(t,e)')+cut(mse,'async unregisterTask(t){','}},77416:')+'}',{g:{Dh:-1n},R:{bX(){}},A:{A:{safari:false}},B:{A:{ios:false}},T:{Yz(){}},$:'mse'});
 const stream=(port)=>({pullIPC:port,frontPacket:0,backPacket:0,loop:{stop(){},destroy(){}},bufferQueue:{flush(){}},track:{reset(){}},enableRawMpeg:true,pullQueue:{queue:[]},oformatContext:{destroy:async()=>{}}});
 const mt={taskId:'t',audio:stream(audioPort),video:stream(videoPort),controlIPCPort:control,avpacketPool:{release(p){assert(!mseReleased.includes(p),'duplicate MSE release');mseReleased.push(p)}}};
 const w=Object.assign(new worker(),{tasks:new Map([['t',mt]]),pullAVPacketInternal:(t,p)=>p.request('pull')});
 async function cancel(which,late=false){
  mode=which;produceLate=late;entered=deferred();
  const epoch=w.ganimeEpoch(mt),pulls=[mt.audio,mt.video].map(s=>w.ganimeRawPull(mt,s,epoch).then(v=>v,e=>e.name));
  await tick();assert.equal(task.cacheRequests.size,2);
  const oldWork=task.loop.tick();assert.equal(await bounded(entered.promise),which);assert.equal(mt.ganimePendingPulls.size,2);
  const originalPosition=reader.getPos(),start=Date.now();await bounded(w.beforeSeek('t'));await bounded(oldWork);
  assert.equal((await Promise.all(pulls)).join(','),'AbortError,AbortError');
  assert(Date.now()-start<6000);assert.equal(mt.ganimeTrace.drainAbortIssued,true);assert.equal(mt.ganimeTrace.drainAbortSettled,true);assert.equal(mt.ganimeTrace.pendingPullCount,0);
  assert.equal(mt.ganimeTrace.beforeSeekStep,'beforeSeek-return');assert.equal(task.demuxEnded,false);assert.equal(task.cacheRequests.size,0);assert.equal(mt.ganimePendingPulls.size,0);
  assert.equal(reader.getPos(),originalPosition);assert.equal(reader.error,CANCEL);assert.equal(loader.aborted,true);assert.equal(readReplies.at(-1),CANCEL);
  assert(log.filter(x=>x.method==='pull').slice(-2).every(x=>x.value===CANCEL));assert.equal(audioPort.closed,false);assert.equal(videoPort.closed,false);assert.equal(task.ganimeDemuxWork,null);assert.equal(io.tasks.get('t').ganimeIOWork,null);
  assert(!log.some(x=>x.event==='demuxError'));assert.equal(errors.length,0);assert.equal(loader.retryCount,0);
 }
 async function seek(target){
  mode='normal';produceLate=false;
  const ret=await bounded(demux.seek('t',BigInt(target),8,1));assert.equal(ret,1234n);
  assert.equal(task.ganimeSeekCancel,null);assert.equal(reader.ganimeSeekCancel,null);assert.equal(io.tasks.get('t').ganimeSeekCancel,null);assert.equal(reader.error,0);assert.equal(loader.aborted,false);
  assert.equal(reader.getPos(),BigInt(target+1));assert.equal(loader.startBytes,target);assert.equal(requests.at(-1).headers.range,'bytes='+target+'-'+(target+5242879));
  const p=await bounded(videoPort.request('pull'));assert(p>0);pool.release(p);assert.equal(task.cacheRequests.size,0);
 }
 return{cancel,seek,log,released,mseReleased,w,mt,task,loader,reader,io,demux,audioPort,videoPort,get abortCount(){return abortCount},close:async()=>{await w.unregisterTask('t');await demux.unregisterTask('t');await io.unregisterTask('t');assert.equal(w.tasks.size+demux.tasks.size+io.tasks.size,0);assert(audioPort.closed&&videoPort.closed);assert.equal(errors.length,0)}};
}
async function run(){
 const q=await setup('headers');await q.cancel('headers');assert.equal(q.abortCount,1);assert.equal(q.released.length,1);
 console.log('PASS stalled fetch headers interrupted; both actual pull RPCs settle without EOF/network error');
 await q.seek(2000);console.log('PASS immediate demux seek rearms loader, clears reader buffer and reads from target');
 await q.cancel('body',true);assert.equal(q.abortCount,2);assert.equal(q.released.length,3);assert.equal(new Set(q.released).size,q.released.length);
 console.log('PASS stalled body read interrupted; late successful old demux packet released once');
 await q.seek(4000);await q.close();assert.equal(q.reader.getPos(),4001n);await tick();assert.equal(q.reader.getPos(),4001n);
 console.log('PASS repeat cancellation, seek and unchanged unregister paths leave no stale IO writes or live task');
 const {ganimeDiagPin}=new Function(cut(adapter,'const GANIME_DIAG_KEY','function ganimeDiagRecord')+';return {ganimeDiagPin}')();const pins=ganimeDiagPin([],{session:1,build:'p2seek5s2b',event:'sample',mseTrace:{drainAbortIssued:true,drainAbortSettled:true,pendingPullCount:0}});assert.equal(pins[0].startup.mseTrace.drainAbortIssued,true);assert.equal(pins[0].startup.mseTrace.drainAbortSettled,true);
 console.log('PASS privacy-safe cancellation fields retained');
}
run().catch(e=>{console.error(e);process.exitCode=1});
