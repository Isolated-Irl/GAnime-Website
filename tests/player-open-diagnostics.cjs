// Run from repository root: node tests/player-open-diagnostics.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const adapter=fs.readFileSync('js/player/open.js','utf8'),engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j)};
const secret='https://private.invalid/?token=SECRET',err=name=>Object.assign(Error(secret),{name});
const {ganimeOpenErr,ganimeDiagClean,ganimeDiagPin,ganimeDiagAppend}=new Function(cut(adapter,'const GANIME_DIAG_KEY','function ganimeDiagRecord')+';return {ganimeOpenErr,ganimeDiagClean,ganimeDiagPin,ganimeDiagAppend}')();
const safe=x=>{const v=JSON.stringify(x);for(const k of ['SECRET','private.invalid','https://','token='])assert(!v.includes(k),k)};
let now=0;
class Abort{constructor(){const listeners=[];this.signal={aborted:false,addEventListener:(n,f)=>listeners.push(f)};this.listeners=listeners}abort(){if(this.signal.aborted)return;this.signal.aborted=true;for(const f of this.listeners)f()}}
async function resolver(mode){
 let timer,live=true;const rows=[],parent=new Abort(),url='https://torrentio.strem.fun/resolve/fixture',mp={requests:parent,_diagEvent:(event,data)=>rows.push({event,session:1,build:'p2seek5s2b',...data})};
 const body=cut(adapter,'let playUrl = url;','const episode = ep || 0;');
 const ctx={_genLive:()=>live,movi:mp,currentUrl:url};
 const f=new Function('mp','url','gen','profile','Storage','Config','AbortController','fetch','setTimeout','clearTimeout','GANIME_RESOLVE_TIMEOUT_MS','ganimeDiagNow','ganimeOpenMs','ganimeOpenErr','return (async function(){'+body+'}).call(this)');
 const fetch=async(u,o)=>{now+=13;if(mode==='timeout')timer();if(mode==='close'){live=false;parent.abort()}throw err(mode==='timeout'||mode==='close'?'AbortError':mode)};
 await f.call(ctx,mp,url,1,1,{getActiveProfileId:()=>1},{OAUTH:{RELAY_URL:'https://relay.invalid'}},Abort,fetch,fn=>{timer=fn;return 1},()=>{},1000,()=>now,t=>now-t,ganimeOpenErr);
 const row=rows.find(r=>r.event==='resolution');const pinned=ganimeDiagPin([],row);safe(pinned);return pinned[0].startup;
}
const responses=[],calls=[],sleeps=[];
class Base{constructor(options){this.options={isLive:false,preload:5242880,retryCount:2,retryInterval:.35,...options}}}
const deps={r:{A:(obj,k,v)=>obj[k]=v},s:{A:class{constructor(sec){sleeps.push(sec);return Promise.resolve()}}},a:{nr:-1,NU:-9},n:{__:(obj,fn)=>Object.entries(obj).forEach(([k,v])=>fn(v,k))},o:{z3(){}},l:{A:()=>now},h:{A:Base},c:'loader'};
const Loader=new Function(...Object.keys(deps),'fetch','AbortController','URL','return '+cut(engine,'class d extends h.A{#ganimeFinalUrl=null;constructor(){super(arguments.length>0','},61495:'))(...Object.values(deps),async(u,o)=>{calls.push(o);now+=7;const v=responses.shift();assert(v);if(v instanceof Error)throw v;return v},Abort,URL);
const response=status=>({status,ok:status>=200&&status<300,type:'cors',redirected:false,headers:{get:()=>null}});
const info={url:secret};
async function failedProbe(head){const t=new Loader({});responses.push(head,err('NetworkError'));await t.open(info);return t}
async function ioError(loader,method='read'){
 let reply,port;
 class Port{constructor(){port=this}on(event,fn){this.fn=fn}reply(...args){reply=args}}
 const deps={p:{A:class{constructor(){this.tasks=new Map}}},o:{Ay:Port,S3:'request'},l:{A:class{constructor(){return loader}}},a:{JW:(p,l)=>new Uint8Array(l)},r:{f:{17:()=>0n}},s:{M:{17(){}}},n:{z3(){}},f:'io',u:{LR:-1}};
 const IO=new Function(...Object.keys(deps),'return '+cut(engine,'class m extends p.A{constructor(){super()}async createTask(e){let t;switch(e.type)','async open(e){const t=this.tasks.get(e);if(t)return await t.ioLoader.open')+'}')(...Object.values(deps));
 const io=new IO();await io.createTask({type:0,taskId:'t',rightPort:{},stats:0});await port.fn({method,params:{pointer:0,length:8}});return reply;
}
const snapshot=new Function('Ue','return class X{'+cut(engine,'ganimeNativeMedia(media){','async destroy(){')+'}')({}).prototype.ganimeDiagnosticSnapshot;
async function run(){
 let r=await resolver('TypeError');assert.equal(r.resolution,'failed');assert.equal(r.resolutionErr,'TypeError');assert.equal(r.resolutionElapsedMs,13);assert.equal(r.resolutionAbortReason,null);console.log('PASS resolver failure safe name and elapsed');
 r=await resolver('timeout');assert.equal(r.resolution,'timeout-or-cancel');assert.equal(r.resolutionAbortReason,'timeout');assert.equal(r.resolutionErr,'AbortError');r=await resolver('close');assert.equal(r.resolutionAbortReason,'close');assert.equal(r.resolutionErr,'AbortError');console.log('PASS timeout versus close abort sites');
 for(const status of [403,500,null]){const t=await failedProbe(status===null?err('TypeError'):response(status)),d=t.ganimeRangeDiagnostic();assert.equal(d.headStatus,status);assert.equal(d.headErr,status===null?'TypeError':null);assert.equal(d.headElapsedMs,7);assert.equal(d.sizeProbeErr,'NetworkError');assert.equal(d.sizeProbeElapsedMs,7);assert.equal(d.sizeProbeStatus,null);assert.equal(d.rangeDowngradeReason,'probe-error');safe(d)}console.log('PASS separate HEAD and fallback probe diagnostics');
 r=await resolver(secret);assert.equal(r.resolutionErr,'other');const unknown=await failedProbe(err(secret));assert.equal(unknown.ganimeRangeDiagnostic().headErr,'other');console.log('PASS unknown names collapse to other');
 const t=await failedProbe(response(403));responses.push(err('TypeError'),err('NetworkError'),err('SecurityError'));const reply=await ioError(t);assert.equal(reply[1],-1048573);assert.equal(reply[4].mediaOpenErr,'SecurityError');assert.equal(reply[4].mediaOpenElapsedMs,7);assert.equal(reply[4].mediaOpenAttempt,3);assert.equal(sleeps.slice(-2).join(','),'0.35,0.35');const io=snapshot.call({ganimeLastIO:reply[4],options:{},ganimeNativeMedia:()=>null}).io;assert.equal(io.mediaOpenAttempt,3);assert.equal(io.mediaOpenErr,'SecurityError');assert.equal(io.headStatus,403);const e={session:2,build:'p2seek5s2b',event:'error',code:-1048573,io};assert.equal(ganimeDiagPin([],e)[0].startup.io.mediaOpenAttempt,3);console.log('PASS exhausted media retries through actual IO error reply and engine snapshot');
 safe({ring:ganimeDiagAppend([],e),pins:ganimeDiagPin([],e),raw:t.ganimeRangeDiagnostic(),clean:ganimeDiagClean({resolutionErr:secret,headErr:secret,mediaOpenErr:secret,sizeProbeErr:secret,url:secret,message:secret})});assert(calls.every(x=>x.cache===(x.method==='HEAD'||x.headers?.range==='bytes=0-1'?'no-store':'default')));console.log('PASS exported privacy and unchanged media default cache');
 const rejected=await failedProbe(response(500));rejected.open=async()=>{throw err('TypeError')};const rejection=await ioError(rejected,'open');assert.equal(rejection[0].method,'open');assert.equal(rejection[1],undefined);assert(rejection[2] instanceof Error);assert.equal(rejection[2].message,'Loader exception (TypeError)');assert.deepEqual(rejection[3],[]);assert.equal(rejection[4].headStatus,500);assert.equal(rejection[4].headErr,null);assert.equal(rejection[4].headElapsedMs,7);assert.equal(rejection[4].sizeProbeErr,'NetworkError');assert.equal(rejection[4].sizeProbeElapsedMs,7);safe({meta:rejection[4],error:rejection[2].message});rejected.open=async()=>{throw -1048573};const numeric=await ioError(rejected,'open');assert.equal(numeric[2],-1048573);safe(numeric[4]);console.log('PASS open rejection reply and privacy');
}
run().catch(e=>{console.error(e);process.exitCode=1});
