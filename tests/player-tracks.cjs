// Run from repo root: node tests/player-tracks.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const engine=fs.readFileSync('vendor/libmedia-patched/avplayer.js','utf8'),adapter=fs.readFileSync('js/player/open.js','utf8'),tracks=fs.readFileSync('js/player/tracks.js','utf8'),css=fs.readFileSync('js/player/styles-controls.js','utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j)};
const build=(body,deps)=>new Function(...Object.keys(deps),'return class X{'+body+'}')(...Object.values(deps));
const types={f:{15:p=>p%100===4?({0:27,100:86018,200:94230,300:94225}[p-4]??0):({0:0,100:1,200:3,300:3}[p]??-1)}};
const streams=[{id:1,index:0,codecpar:0,codecparProxy:{codecType:0,codecId:27}},{id:2,index:1,codecpar:100,codecparProxy:{codecType:1,codecId:86018},metadata:null},{id:3,index:2,codecpar:200,codecparProxy:{codecType:3,codecId:94230}},{id:4,index:3,codecpar:300,codecparProxy:{codecType:3,codecId:94225},metadata:{title:'English',language:'eng'}}];
const predicates=new Function('s','c','a','return ({'+cut(engine,'hasAudioTrack:function(){','hasPip:function(){').replace(/,$/,'')+'})')(types,{zy:(_,v)=>[27,86018,94230,94225].includes(v)},{KU:[]});
const ve={CHANGING:'changing',CHANGED:'changed'},P={pq(){},R8(){},z3(){}};
function setup(){
 const events=[],calls=[];let selectedAudio=2;
 const renderer={start(){calls.push('start')},stop(){calls.push('stop')},reset(){calls.push('reset')},getDelay(){return 0n},getDemuxerPort(){return{}},setDemuxTask(){},reopenDecoder(){}};
 const Ue={DemuxerThread:{seek:async()=>0,connectStreamTask:{transfer(){return{invoke:async()=>calls.push('connect')}}},changeConnectStream:async()=>{},startDemux:async()=>{}}};
 const Engine=build(cut(engine,'setSubtitleEnable(e){','resize(e,t){')+cut(engine,'async selectSubtitle(e,ganimeExternal=false){','async playNextFrame(){'),{Ue,o:types,ve,P,Ce:0});
 const e=Object.assign(new Engine,{status:6,taskId:'t',subtitleTaskId:'',currentTime:100n,formatContext:{streams:streams.slice()},externalSubtitleTasks:[],selectedSubtitleStream:streams[2],lastSelectedInnerSubtitleStreamIndex:2,subtitleRender:renderer,isHls:()=>false,isDash:()=>false,isCodecIdSupported:()=>true,getStreams:()=>streams.slice(),getSelectedAudioStreamId:()=>selectedAudio,getSelectedSubtitleStreamId(){return this.selectedSubtitleStream?.id??-1},selectAudio:async id=>{selectedAudio=id},fire:n=>events.push(n),createSubtitleRender:async function(s){this.selectedSubtitleStream=s;this.subtitleRender=renderer;calls.push('create')}});
 const meta=new Function(cut(adapter,'function ganimeStreamMeta(s) {','function ganimeShouldUseMSE')+';return ganimeStreamMeta')();
 const Adapter=build(cut(adapter,'    enqueue(action,','    emit(name) {')+cut(adapter,'    _trackFailed(error) {','    disconnectedCallback() {')+cut(adapter,'    async tracks(audio) {',"\n}\n\nif (!customElements.get('ganime-libmedia'))"),{ganimeStreamMeta:meta,ganimeDiagSerial:0,ganimeDiagError:()=>({name:'Error'}),ganimeErrorDiagnostic:()=>({}),console:{warn(){}}});
 const c=Object.assign(new Adapter,{engine:e,_queue:Promise.resolve(),_started:true,_subtitleEnabled:true,_subtitleOff:false,_subtitleChoiceVersion:0,_trackLoading:0,_wantPlay:true,_lastTrackRecover:0,paused:false,_diagEvent(){},emit:n=>events.push(n)});
 return{e,c,events,calls};
}
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.attrs={};this.hidden=false;this.className='';this.classList={add:(...xs)=>{this.className+=' '+xs.join(' ')},remove:(...xs)=>{this.className=this.className.split(' ').filter(x=>!xs.includes(x)).join(' ')},toggle:(x,on)=>on?this.classList.add(x):this.classList.remove(x)}}
 append(...xs){xs.forEach(x=>this.appendChild(x))}appendChild(x){this.children.push(x);x.parent=this;return x}replaceChildren(){this.children=[]}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}contains(x){return this===x||this.children.some(y=>y.contains(x))}setAttribute(k,v){this.attrs[k]=v}addEventListener(n,f){(this.listeners[n]??=[]).push(f)}async dispatch(n,ev={}){for(const f of this.listeners[n]||[])await f({target:this,preventDefault(){},stopPropagation(){},...ev})}
}
async function run(){
 const vm=(list,manifest=[])=>({get:k=>k==='streams'?list:k==='isLive'?false:manifest});
 assert.equal(predicates.hasAudioTrack.call(vm([streams[1]])),true);assert.equal(predicates.hasAudioTrack.call(vm([])),false);assert.equal(predicates.hasAudioTrack.call(vm([],[{}])),true);console.log('PASS single supported audio and manifest rendition');
 assert.equal(predicates.hasSubtitleTrack.call(vm([streams[0]])),false);for(const s of streams.slice(2))assert.equal(predicates.hasSubtitleTrack.call(vm([s])),true);console.log('PASS subtitle predicate ASS/SRT rather than video');
 let q=setup();assert.equal((await q.c.getAudioTracks())[0].label,'Audio 1');assert.equal((await q.c.getSubtitleTracks())[0].label,'Subtitle 1');assert.equal((await q.c.getSubtitleTracks())[1].label,'English · eng');q.c._started=false;q.c._tracksLoaded=true;assert.equal((await q.c.getAudioTracks()).length,1);q.e.isHls=()=>true;q.e.getSubtitleList=async()=>({list:[{lang:'eng'}],selectedIndex:0});q.e.externalSubtitleTasks=[{streamId:4,taskId:'ext'}];assert.deepEqual((await q.c.getSubtitleTracks()).map(x=>x.id),[0,'external:4']);console.log('PASS null metadata, LOADED visibility, manifest plus loaded external list');
 q=setup();await q.c.selectSubtitleTrack(null);assert.equal(q.c._subtitleOff,true);assert.equal(q.e.ganimeSubtitleEnabled,false);assert(q.calls.includes('stop'));const seek=engine.match(/this\.subtitleRender&&\(this\.subtitleRender\.reset\(\),this\.ganimeSubtitleEnabled!==false&&this\.subtitleRender\.start\(\)\);if\(i\.ganimeTransaction\)/);assert(seek,'actual doSeek guard');new Function(seek[0].split(';if(')[0]).call(q.e);assert.equal(q.calls.filter(x=>x==='start').length,0);assert.equal((await q.c.getSubtitleTracks()).some(x=>x.active),false);await q.c.selectSubtitleTrack(3,{manual:false});assert.equal(q.e.ganimeSubtitleEnabled,false);console.log('PASS explicit Off survives seek and auto-selection');
 q=setup();await q.c.selectSubtitleTrack(null);q.e.selectedSubtitleStream=null;q.e.subtitleRender=null;await q.c.selectSubtitleTrack(3);assert(q.calls.includes('create'));assert.equal(q.e.getSelectedSubtitleStreamId(),3);assert.equal(q.e.ganimeSubtitleEnabled,true);assert.equal(q.c._subtitleOff,false);assert.equal((await q.c.getSubtitleTracks())[0].active,true);console.log('PASS Off to embedded creates missing renderer via queue');
 q=setup();q.e.externalSubtitleTasks=[{streamId:4,taskId:'ext'}];const doc=new El('document');doc.createElement=t=>new El(t);const Player={};new Function('Player','document',tracks)(Player,doc);
 const ov=new El(),mp=new El();Object.assign(mp,{_started:true,getAudioTracks:q.c.getAudioTracks.bind(q.c),getSubtitleTracks:q.c.getSubtitleTracks.bind(q.c),selectAudioTrack:q.c.selectAudioTrack.bind(q.c),selectSubtitleTrack:q.c.selectSubtitleTrack.bind(q.c),requests:{signal:{addEventListener(){}}}});
 Object.assign(Player,{movi:mp,_gen:1,_genLive:g=>g===1,_settings:()=>({preferredSubtitleLanguage:'None'}),_audioManual:true,_subManual:true});Player._mountTrackControls(ov,mp,1);await Player._onTracksReady(null,1);const ui=Player._trackUI;assert.equal(ui.root.parent,ov);assert.equal(ui.audio.hidden,false);await ui.audio.dispatch('click');assert.equal(ui.panel.hidden,false);await ui.list.children[0].dispatch('click');assert.equal(ui.panel.hidden,true);assert(q.events.includes('trackschange'));await ui.subs.dispatch('click');assert.equal(ui.list.children.length,3);await ui.list.children[0].dispatch('click');assert.equal(q.c._subtitleOff,true);await ui.subs.dispatch('click');await ov.dispatch('pointerdown',{target:ov});assert.equal(ui.panel.hidden,true);await ui.subs.dispatch('click');await doc.dispatch('keydown',{key:'Escape'});assert.equal(ui.panel.hidden,true);q.e.getStreams=()=>streams.slice(0,3);await Player._onTracksReady(null,1);await ui.subs.dispatch('click');assert.equal(ui.list.children.length,2);assert(adapter.includes("e.on('streamUpdate'")&&adapter.includes("this._mountTrackControls(overlay, mp, gen)"));assert(css.includes('.gp-has-track-controls #moviContainer .avplayer-ui-control-audio-track')&&css.includes('touch-action:pan-y'));console.log('PASS touch overlay selection, external list, outside/Escape close and refreshed options');
 q=setup();q.e.selectAudio=async()=>{throw Error('safari not support switch stream in mse')};await q.c.selectAudioTrack(99);assert(q.events.includes('trackerror'));assert.equal(q.e.status,6);assert.equal(q.e.getSelectedAudioStreamId(),2);assert.equal(q.c._trackLoading,0);await q.c.enqueue(()=>q.events.push('queue-alive'));assert(q.events.includes('queue-alive'));console.log('PASS failed audio switch nonfatal, previous selection and queue preserved');
 // v61 (p2lifecycle1): preserve tracks on getAudioTracks() error, emit/record error, and do not commit _audioManual on failed switch
 q=setup();const doc2=new El('document');doc2.createElement=t=>new El(t);const Player2={};new Function('Player','document',tracks)(Player2,doc2);
 const diag2=[];const ov2=new El(),mp2=new El();
 Object.assign(mp2,{_started:true,emit:n=>mp2.dispatch(n),_diagEvent:(ev,d)=>diag2.push({ev,...d}),getAudioTracks:q.c.getAudioTracks.bind(q.c),getSubtitleTracks:q.c.getSubtitleTracks.bind(q.c),selectAudioTrack:q.c.selectAudioTrack.bind(q.c),selectSubtitleTrack:q.c.selectSubtitleTrack.bind(q.c),requests:{signal:{addEventListener(){}}}});
 Object.assign(Player2,{movi:mp2,_gen:1,_genLive:g=>g===1,_settings:()=>({preferredSubtitleLanguage:'None'}),_audioManual:false,_subManual:true});
 Player2._mountTrackControls(ov2,mp2,1);await Player2._onTracksReady(null,1);const ui2=Player2._trackUI;
 assert.equal(ui2.audio.hidden,false);assert.equal(Player2._moviTracks.audio.length,1);
 mp2.getAudioTracks=async()=>{throw Error('audio enum boom')};
 await Player2._onTracksReady(null,1);
 assert.equal(Player2._moviTracks.audio.length,1);assert.equal(ui2.audio.hidden,false);assert.equal(ui2.status.hidden,false);
 assert(diag2.some(x=>x.ev==='track-failed'&&x.kind==='audio'));
 console.log('PASS getAudioTracks rejection preserves last known tracks and emits/records error');
 mp2.getAudioTracks=q.c.getAudioTracks.bind(q.c);q.e.selectAudio=async()=>{throw Error('switch rejected')};
 await Player2._onTracksReady(null,1);ui2.status.hidden=true;await ui2.audio.dispatch('click');await ui2.list.children[0].dispatch('click');
 assert.equal(Player2._audioManual,false);assert.equal(ui2.status.hidden,false);
 console.log('PASS failed audio menu switch preserves _audioManual=false and shows status');
 // v62 (p2lifecycle2): Ep1->Ep2 Subtitles-Off persistence across embedded disposition:1 and late addon subtitles
 q=setup();const doc3=new El('document');doc3.createElement=t=>new El(t);
 const Player3=new Function('document',fs.readFileSync('js/player.js','utf8')+tracks+';return Player')(doc3);
 const ep1Ov=new El(),ep1Mp=new El();
 Object.assign(ep1Mp,{_started:true,_subtitleOff:false,_subtitleEnabled:true,getAudioTracks:q.c.getAudioTracks.bind(q.c),getSubtitleTracks:q.c.getSubtitleTracks.bind(q.c),selectAudioTrack:q.c.selectAudioTrack.bind(q.c),selectSubtitleTrack:q.c.selectSubtitleTrack.bind(q.c),requests:{signal:{addEventListener(){}}}});
 Object.assign(Player3,{movi:ep1Mp,_gen:1,_genLive:g=>g===1,_settings:()=>({preferredSubtitleLanguage:'English'}),_audioManual:true});
 Player3._mountTrackControls(ep1Ov,ep1Mp,1);await Player3._onTracksReady(null,1);
 await Player3._trackUI.subs.dispatch('click');
 await Player3._trackUI.list.children[0].dispatch('click'); // Off
 assert.equal(Player3._subtitleOff,true);assert.equal(q.c._subtitleOff,true);
 // Ep2 opens with fresh adapter + embedded disposition:1 subtitle + late addon subtitle
 const q2=setup();q2.e.streams=[...streams.slice(0,3),{...streams[3],disposition:1}];q2.c._subtitleOff=true;q2.e.ganimeSubtitleEnabled=false;
 const ep2Ov=new El(),ep2Mp=new El();
 Object.assign(ep2Mp,{_started:true,_subtitleOff:true,_subtitleEnabled:false,getAudioTracks:q2.c.getAudioTracks.bind(q2.c),getSubtitleTracks:q2.c.getSubtitleTracks.bind(q2.c),selectAudioTrack:q2.c.selectAudioTrack.bind(q2.c),selectSubtitleTrack:q2.c.selectSubtitleTrack.bind(q2.c),requests:{signal:{addEventListener(){}}}});
 Object.assign(Player3,{movi:ep2Mp,_gen:2,_genLive:g=>g===2,_subChoice:Player3._subtitleOff?{kind:'off',id:null}:null,_subManual:!!Player3._subtitleOff,_trackAutoReady:false});
 Player3._mountTrackControls(ep2Ov,ep2Mp,2);
 await Player3._onTracksReady(null,2);
 assert.equal(Player3._subtitleOff,true);assert.equal(q2.e.ganimeSubtitleEnabled,false);assert.equal((await q2.c.getSubtitleTracks()).some(x=>x.active),false);
 // Late-arriving addon subtitle in Ep2 must not re-enable subtitles when Off is persisted
 q2.e.formatContext.streams.push({id:5,index:4,codecpar:300,codecparProxy:{codecType:3,codecId:94225},metadata:{title:'Addon EN',language:'eng'}});
 q2.e.externalSubtitleTasks=[{streamId:5,taskId:'addon1'}];
 await Player3._onTracksReady(null,2);
 assert.equal(Player3._subtitleOff,true);assert.equal(q2.e.ganimeSubtitleEnabled,false);assert.equal((await q2.c.getSubtitleTracks()).some(x=>x.active),false);
 // Manual re-selection in Ep2 re-enables subtitles cleanly
 await Player3._trackUI.subs.dispatch('click');
 await Player3._trackUI.list.children[1].dispatch('click');
 assert.equal(Player3._subtitleOff,false);assert.equal(q2.c._subtitleOff,false);assert.equal(q2.e.ganimeSubtitleEnabled,true);
 assert.equal((await q2.c.getSubtitleTracks()).some(x=>x.active),true);
 console.log('PASS Ep1->Ep2 Subtitles-Off persists across embedded defaults and late addon tracks until manually re-enabled');
}
run().catch(e=>{console.error(e);process.exitCode=1});
