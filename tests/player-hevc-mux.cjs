// Run from repository root: node tests/player-hevc-mux.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8'),mse=fs.readFileSync('vendor/libmedia-patched/773.avplayer.js','utf8'),adapter=fs.readFileSync('js/player/open.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j)};
const HVC1=0x68766331,HEV1=0x68657631,AVC1=0x61766331,mem=new Map(),get=k=>mem.get(k)??0;
let supports=['hvc1','hev1'];const seen=[];
const isTypeSupported=mime=>{seen.push(mime);return supports.some(tag=>mime.includes('codecs="'+tag))};
const mimeOf=p=>get(p+4)===173?'video/mp4; codecs="hev1.2.4.L150.B0"':'video/mp4; codecs="avc1.640028"';
const r={f:{15:get,8:get,20:get}},i=id=>id===63674?{s3:p=>get(p)}:{A:()=>({isTypeSupported})};
const api=new Function('r','i','o',cut(engine,'function ganimeHevcConfig(data)','},43931:')+';return {ganimeHevcConfig,ganimeHevcSample,ganimeHevcMSE}')(r,i,mimeOf);
const nal=(type,value=7)=>Uint8Array.from([type*2,1,value,128]);
const ps=[nal(32),nal(33),nal(34)],frame=nal(19),other=nal(33,9);
function config(sets=ps,lengthSize=4){const out=new Uint8Array(23+sets.reduce((n,v)=>n+5+v.length,0));out[0]=1;out[21]=lengthSize-1;out[22]=sets.length;let p=23;for(const v of sets){out.set([v[0]>>>1,0,1,0,v.length],p);p+=5;out.set(v,p);p+=v.length}return out}
function payload(nals,annex=false){const out=new Uint8Array(nals.reduce((n,v)=>n+4+v.length,0));let p=0;for(const v of nals){out.set(annex?[0,0,0,1]:[0,0,0,v.length],p);p+=4;out.set(v,p);p+=v.length}return out}
function codec(id=173,tag=0,data=config()){const ptr=100,src=200;mem.set(ptr,id===86018||id===86056?1:0);mem.set(ptr+4,id);mem.set(src+8,tag);mem.set(ptr+8,tag);mem.set(ptr+12,data?300:0);mem.set(ptr+16,data?.length??0);mem.set(300,data);return{codecId:id,codecTag:tag,ptr,extradata:data?300:0,extradataSize:data?.length??0}}
const mdeps={s:r,r:{o9:'ptr'},b:{A:()=> 'audio/mp4; codecs="mp4a.40.2"'},v:{A:mimeOf,...api},f:{JS:()=>false},L:{A:()=>({isTypeSupported})},V:{A:t=>t==='hvc1'?HVC1:HEV1},T:{h2(){throw Error('invalid')}},$:'mse',a:{s3:p=>get(p)},R:{bX(){},ho(){},bx(){}},W:{A:class{constructor(options){this.options=options}}}};
const proto=new Function(...Object.keys(mdeps),'return class X{'+cut(mse,'getMimeType(t){','mixExtradata(t,e,i)')+'}')(...Object.values(mdeps)).prototype;
function setup(cp){const stream={codecpar:cp,metadata:{},sideData:{}},events=[],p=Object.assign(Object.create(proto),{ganimeTrace(){}}),track={codecpar:200,oformatContext:{streams:[stream],oformat:{options:{},destroy(){}}},bufferQueue:{size:0},track:{changeMimeType(mime){events.push(mime)}}},task={taskId:'t',video:track,controlIPCPort:{notify(...args){events.push(args)}}};const mime=p.createSourceBuffer({addSourceBuffer:m=>m},cp.ptr,track,task);return{p,stream,track,task,mime,events}}
const box=new Function('U','a','s','return '+cut(mse,'function y(t,e){if(t.codecTag)','function S(t,e,i)'))({A:n=>String.fromCharCode(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255)},{o9:'ptr'},{JS:()=>false});
const hvcc=new Function('a','r','s','return '+cut(mse,'function n(t,e,i){let n;if(i.fragment&&e.ganimeHevcPolicy','},9981:'))({s3:p=>get(p)},{},{Bs:()=>false});
const write=new Function('ganimeHevc','b','s','return class X{'+cut(mse,'writeTrackData(t,e,i,a){','writeAVPacket(t,e){')+'}') (api,{iI:p=>get(p+24)},{f:{15:get}}).prototype.writeTrackData;
function written(q,data){const writes=[];mem.set(524,data);mem.set(528,data.length);const n=write.call({context:{fragment:true}},{writeBuffer:b=>writes.push(b)},500,0,q.stream);assert.equal(n,writes[0].length);return writes[0]}
function run(){
 let q=setup(codec());assert(q.mime.includes('hvc1.2'));assert.equal(box(q.stream.codecpar,{}),'hvc1');assert.equal(q.track.ganimeHevcDiag.hevcExtHasPs,true);assert.equal(q.track.ganimeHevcDiag.hevcStripInbandPs,true);
 const emitted=[];hvcc({writeUint32(){},writeString(){},writeBuffer:b=>emitted.push(b)},q.stream,{fragment:true});assert.equal(emitted.length,1);assert(emitted[0][23]&128);assert.equal(config()[23]&128,0);
 const mixed=payload([...ps,frame]);assert.equal(Array.from(written(q,mixed)).join(','),Array.from(payload([frame])).join(','));assert.equal(Array.from(api.ganimeHevcSample(payload([...ps,frame],true),q.stream.ganimeHevcPolicy.config,true)).join(','),Array.from(payload([frame],true)).join(','));
 console.log('PASS default supported hvc1 MIME and actual box, complete hvcC, matching PS stripped from sample bytes/size');
 supports=['hev1'];q=setup(codec());assert(q.mime.includes('hev1.2'));assert.equal(box(q.stream.codecpar,{}),'hev1');assert.equal(q.track.ganimeHevcDiag.hevcStripInbandPs,false);assert.equal(written(q,mixed),mixed);
 supports=['hvc1','hev1'];q=setup(codec(173,HEV1));assert(q.mime.includes('hev1.2'));assert.equal(box(q.stream.codecpar,{}),'hev1');assert.equal(written(q,mixed),mixed);
 console.log('PASS unsupported hvc1 and explicit hev1 use aligned fallback and retain sample bytes');
 for(const data of [null,config(ps.slice(1)),config(ps,2),config().slice(0,-1)]){q=setup(codec(173,0,data));assert(q.mime.includes('hev1.2'));assert.equal(written(q,mixed),mixed)}
 console.log('PASS absent/incomplete/truncated/non-four-byte extradata safely stays hev1');
 q=setup(codec());const changed=payload([other,frame]);mem.set(524,600);mem.set(600,changed);mem.set(528,changed.length);mem.set(536,0);assert(q.p.ganimeHevcPacket(q.track,500));assert.equal(q.track.ganimeHevcKeepInband,true);assert(q.events[0].includes('hev1.2'));assert.equal(written(q,changed),changed);
 console.log('PASS unknown in-band PS switches to hev1 before writing rather than discarding');
 supports=['hvc1'];q=setup(codec());mem.set(524,600);mem.set(528,changed.length);assert.equal(q.p.ganimeHevcPacket(q.track,500),false);assert.equal(q.events[0][0],'ganimeMSEFailure');assert.equal(q.stream.ganimeHevcPolicy.tag,'hvc1');
 console.log('PASS unknown PS without hev1 support produces existing MSE failure, no corrupt sample');
 supports=['hvc1','hev1'];for(const id of [27,86018,86056]){const cp=codec(id,id===27?AVC1:0,null);q=setup(cp);assert.equal(q.stream.ganimeHevcPolicy,undefined);assert.equal(cp.codecTag,id===27?AVC1:0);assert.equal(written(q,mixed),mixed);assert.equal(q.track.ganimeHevcDiag,undefined)}
 console.log('PASS non-HEVC H264/AAC/EAC3 retain original tags, sample bytes and MIME path');
 q=setup(codec());const {ganimeDiagPin,ganimeDiagAppend}=new Function(cut(adapter,'const GANIME_DIAG_KEY','function ganimeDiagRecord')+';return {ganimeDiagPin,ganimeDiagAppend}')();const e={session:1,build:'p2seek5s2b',event:'sample',mseTrace:{hevcMux:q.track.ganimeHevcDiag}};const ring=ganimeDiagAppend([],e);let pins=ganimeDiagPin([],e);pins=ganimeDiagPin(pins,{...e,mseTrace:{phase:'beforeSeek'}});assert.equal(ring[0].mseTrace.hevcMux.hevcMimeTag,'hvc1');assert.equal(pins[0].startup.hevcMux.hevcBoxTag,'hvc1');assert(!JSON.stringify(ring).includes('extradata'));
 console.log('PASS HEVC diagnostics survive seek trace replacement with no raw extradata');
}
try{run()}catch(e){console.error(e);process.exitCode=1}
