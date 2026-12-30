// Run from the repository root with node tests/player-adapter.cjs
// Dependency-free contract tests. No decoder, browser or network involved.
const { readFileSync } = require('node:fs');
const read = name => readFileSync('js/player/' + name + '.js', 'utf8');

async function test() {
    let count = 0;
    function check(value, name) {
        if (!value) throw Error(name);
        console.log('PASS', name);
        count++;
    }
    const log = [];
    let loadGate;
    class Engine {
        constructor(options) {
            this.options = options;
            this.events = {};
            this.currentTime = 420n;
            this.mse = true;
            log.push('init');
        }
        on(name, callback) { this.events[name] = callback; }
        load() { log.push('load'); return loadGate; }
        async play() {
            log.push('play');
            this.events.resume();
            this.events.played();
            await Promise.resolve();
            log.push('played');
        }
        pause() { log.push('pause'); this.events.paused(); }
        resume() { log.push('resume'); this.suspended = false; }
        isSuspended() { return !!this.suspended; }
        isMSE() { return this.mse; }
        getDuration() { return 120000n; }
        getPlaybackRate() { return 1.5; }
        getVolume() { return 0.75; }
        seek(ms) { this.currentTime = ms; log.push('seek'); this.events.seeked(); }
        isDash() { return !!this.dash; }
        isHls() { return false; }
        getAudioList() { return {list:[{lang:'en'}, {lang:'ja'}], selectedIndex:0}; }
        getSubtitleList() { return {list:[], selectedIndex:-1}; }
        getStreams() { return [{id:42, codecpar:{codecType:3}, metadata:{language:'eng'}}]; }
        getSelectedAudioStreamId() { return -1; }
        getSelectedSubtitleStreamId() { return 42; }
        selectAudio(id) { this.audio = id; }
        setSubtitleEnable(value) { this.subtitles = value; }
        destroy() { log.push('destroy'); }
        static stopPipelines() { log.push('stop'); }
    }
    class El {
        constructor() { this.style = {}; this.events = {}; this.children = []; }
        appendChild(child) { this.children.push(child); }
        append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
        getAttribute() { return 'fixture.mp4'; }
        querySelectorAll() { return []; }
        addEventListener(name, fn) { this.events[name] = fn; }
        dispatchEvent(event) { this.events[event.type]?.(); }
        remove() { this.removed = true; this.disconnectedCallback?.(); }
        click() { this.events.click({stopPropagation() {}}); }
    }
    const Player = {_settings:() => ({preferredAudioLanguage:'Japanese'}), _genLive:() => true};
    let marks = 0;
    const build = new Function('Player','HTMLElement','document','customElements','MutationObserver',
        'setInterval','clearInterval','AbortController','Event','Engine','App',
        read('open') + read('tracks') + read('progress') +
        '\nganimeAVPlayerPromise = Promise.resolve(Engine); return GAnimeAVPlayer;');
    const Adapter = build(Player, El, Object.assign(new El(), {createElement:() => new El(), getElementById:() => null}),
        {get:() => true}, class { observe() {} disconnect() {} }, () => 1, () => {},
        class extends AbortController { get aborted() { return this.signal.aborted; } }, class { constructor(type) { this.type = type; } },
        Engine, {markWatchedEp() { marks++; }});
    const mp = Player.movi = new Adapter();
    await mp.load();
    check(log.join() === 'init,load', 'open does not autoplay');
    mp.addEventListener('loadedmetadata', () => { mp.currentTime = 12.345; });
    mp._tapButton.click();
    await mp._queue;
    await mp._queue;
    const engine = mp.engine;
    check(log.join() === 'init,load,play,played,seek', 'resume seek waits for play');
    check(engine.currentTime === 12345n && mp.duration === 120 && mp.currentTime === 12.345, 'milliseconds round trip');
    check(mp._tapButton.textContent === 'Tap to enable audio' && !mp._tapButton.removed, 'MSE resume survives played');
    mp._tapButton.click();
    await mp._queue;
    check(log.at(-1) === 'resume', 'MSE unmute uses resume');
    engine.mse = false;
    engine.suspended = true;
    engine.events.resume();
    mp._tapButton.click();
    await mp._queue;
    check(!engine.suspended && mp._tapButton.removed, 'decoder interruption recovery');
    check(mp.playbackRate === 1.5 && mp.volume === 0.75, 'native control readback');
    await mp.pause();
    check(mp.paused, 'pause event');
    await mp.play();
    check(!mp.paused, 'play after pause');
    check((await mp.getSubtitleTracks())[0].id === 42, 'embedded stream ID');
    await mp.selectSubtitleTrack(null);
    check(engine.subtitles === false, 'subtitle off');
    engine.dash = true;
    Player._autoSelectTracks(await Player._collectTracks());
    await mp._queue;
    check(engine.audio === 1, 'manifest index and two-letter language preference');
    engine.currentTime = 119000n;
    Player._playedSecs = 118;
    Player._onTimeUpdate({demo:true}, 1, {}, true);
    check(!marks, 'demo cannot mark watched');
    Player._onTimeUpdate({id:1}, 1, {}, true);
    check(marks === 1, 'positive watched control');
    mp.remove();
    let release;
    loadGate = new Promise(resolve => { release = resolve; });
    const waiting = new Adapter();
    const pending = waiting.load();
    for (let i = 0; i < 50 && log.at(-1) !== 'load'; i++) await Promise.resolve();
    check(log.at(-1) === 'load', 'pending load started');
    waiting.remove();
    const replacement = new Adapter();
    const opened = replacement.load();
    release();
    await Promise.all([pending, opened]);
    check(waiting.requests.aborted && !waiting._tapButton, 'close during load');
    check(log.slice(-6).join() === 'init,load,destroy,stop,init,load', 'replacement waits for teardown');
    replacement.remove();
    // Run the real open/close glue with controlled storage and DOM boundaries.
    const overlay = new El();
    overlay.classList = {add() {}, remove() {}, toggle() {}};
    overlay.removeEventListener = () => {};
    const container = new El();
    const doc = {
        getElementById:id => ({playerOverlay:overlay, moviContainer:container})[id],
        createElement:tag => tag === 'ganime-libmedia' ? new Adapter() : new El(),
        addEventListener() {}, removeEventListener() {}
    };
    const title = {id:'fixture', demo:true};
    const saves = [];
    const prefs = {autoFullscreen:false};
    const storage = {
        getActiveProfileId:() => 1, getAddons:() => [],
        resumePositions:() => ({}), saveResume:(t, ep, seconds) => saves.push(seconds)
    };
    const app = {streamsState:{titleId:title.id, episode:1}, titleById:() => title};
    Object.assign(Player, {
        _gen:0, _claimGen() { return ++this._gen; }, _genLive(gen) { return gen === this._gen; },
        _settings:() => prefs, ensureStyles() {}, _nativeFsAvailable:() => true,
        _wakeTopBar() {}, _setPseudoFs() {}
    });
    El.prototype.setAttribute = function () {};
    new Function('Player','document','window','Storage','App','customElements','HTMLElement',
        'clearInterval','clearTimeout',read('open') + read('subtitles') + read('teardown'))(
        Player, doc, {}, storage, app, {get:() => true}, El, () => {}, () => {});
    Player._restoreLayout = () => {};
    async function session(seconds) {
        await Player.open('https://example.invalid/fixture.mp4', 'Fixture', {});
        const current = Player.movi;
        await current._loading;
        await current.play();
        current.engine.currentTime = BigInt(seconds * 1000);
        return current;
    }
    const demo = await session(110);
    demo.engine.events.time();
    demo.engine.events.ended();
    Player.close();
    check(!saves.length && marks === 1, 'demo end and close leave progress untouched');
    title.demo = false;
    const real = await session(12);
    const staleTime = real.engine.events.time;
    Player.close();
    check(saves.join() === '12', 'close flushes resume before invalidation');
    prefs.privateViewing = true;
    await session(17);
    staleTime();
    Player.close();
    check(saves.join() === '12', 'private viewing suppresses resume');
    // Regression checks for runtime Libmedia codecparProxy layout, MSE routing, VTT->SRT, and 'None' sub pref
    const utils = new Function('window', 'navigator', 'HTMLElement', 'customElements', 'Player',
        read('open') + read('tracks') +
        '\nreturn { ganimeShouldUseMSE, ganimeStreamMeta, ganimeVttToSrt, ganimeSourceOpenTimeoutMs, ganimeIsIOSDevice, ganimeNativeRoute, ganimeFriendlyFailure, ganimeVodPreloadBytes, ganimeIsTrackError, ganimeNativeFallbackEnabled, ganimeErrorDiagnostic, ganimeFormatPlayerError, ganimeShouldAutoRetry, ganimeBlockedSeekMessage, ganimeMediaCapabilities, ganimeLibmediaUrl, ganimeProbeMessage, GANIME_LIBMEDIA_BUILD, GAnimeAVPlayer };')({}, {userAgent:'Chrome'}, El, {get:() => true}, Player);
    check(utils.ganimeStreamMeta({codecpar: 12345, mediaType: 'Audio', codecparProxy: {codecType: 1, codecId: 86018}}).type === 1, 'codecparProxy audio detection when codecpar is pointer');
    check(!utils.ganimeShouldUseMSE([{mediaType:'Video',codecparProxy:{codecType:0,codecId:167}},{mediaType:'Audio',codecparProxy:{codecType:1,codecId:86076}}], 'clip.webm'), 'WebM/VP9/Opus routes to decoder');
    check(!utils.ganimeShouldUseMSE([{mediaType:'Video',codecparProxy:{codecType:0,codecId:27}},{mediaType:'Audio',codecparProxy:{codecType:1,codecId:86056}}], 'movie.mkv'), 'EAC3 routes to decoder');
    check(utils.ganimeShouldUseMSE([{mediaType:'Video',codecparProxy:{codecType:0,codecId:27}},{mediaType:'Audio',codecparProxy:{codecType:1,codecId:86018}}], 'movie.mp4'), 'H264+AAC MP4 uses MSE');
    const srtOut = utils.ganimeVttToSrt('WEBVTT\n\n01:02.345 --> 01:05.5 align:middle\n<i>Hi</i> cue');
    check(srtOut.includes('1\n00:01:02,345 --> 00:01:05,500\nHi cue'), 'WebVTT normalizes to SRT');
    let autoSubOff = null;
    const prevSelect = Player.movi;
    Player.movi = { selectSubtitleTrack(id) { autoSubOff = id; } };
    Player._subManual = false;
    Player._settings = () => ({ preferredSubtitleLanguage: 'None' });
    Player._autoSelectTracks({ audio: [], subs: [{ id: 3, lang: 'eng', active: true }] });
    check(autoSubOff === null, 'preferredSubtitleLanguage None disables active embedded sub');
    // P0/P1 contract checks: VOD preload window, retryInterval in seconds, no speculative pre-failure CORS fetch, coalesced repeated seeks
    let fetchCalled = 0;
    const preCorsBuild = new Function('Player','HTMLElement','document','customElements','MutationObserver',
        'setInterval','clearInterval','AbortController','Event','Engine','App','fetch',
        read('open') + read('tracks') + read('progress') +
        '\nganimeAVPlayerPromise = Promise.resolve(Engine); return GAnimeAVPlayer;');
    let recordedLoadOpts = null;
    class InspectEngine extends Engine {
        load(src, opts) { recordedLoadOpts = opts; return super.load(src, opts); }
    }
    const PreAdapter = preCorsBuild(Player, El, {createElement:() => new El(), getElementById:() => null},
        {get:() => true}, class { observe() {} disconnect() {} }, () => 1, () => {},
        class { abort() { this.aborted = true; } }, class { constructor(type) { this.type = type; } },
        InspectEngine, {markWatchedEp() {}}, () => { fetchCalled++; return Promise.reject(Error('no fetch')); });
    const mpUrl = new PreAdapter();
    mpUrl.getAttribute = () => 'https://cdn.example.invalid/movie.mkv';
    loadGate = Promise.resolve();
    await mpUrl.load();
    check(fetchCalled === 0, 'no speculative CORS probe before failure');
    check(recordedLoadOpts?.ioLoaderOptions?.retryInterval < 5, 'IOLoader retryInterval configured in seconds');
    check(recordedLoadOpts?.ioLoaderOptions?.preload >= 10 * 1024 * 1024, 'direct VOD preload tuned >=10MB');
    mpUrl._tapButton.click();
    await mpUrl._queue;
    const seekLog = [];
    mpUrl._nativeSeek = async ms => { seekLog.push(Number(ms)); mpUrl.engine.currentTime = ms; };
    mpUrl.currentTime = 10;
    mpUrl.currentTime = 20;
    mpUrl.currentTime = 30;
    check(mpUrl.currentTime === 30, 'coalesced seek exposes latest target immediately');
    await mpUrl._queue;
    check(seekLog.length === 1 && seekLog[0] === 30000, 'repeated synchronous seeks coalesce to final target');
    check(utils.ganimeSourceOpenTimeoutMs({name:'AIOStreams\n2160p',description:'file 💾 14.25 GB'}, '') === 60000, 'big 2160p stream gets 60s open timeout');
    check(utils.ganimeSourceOpenTimeoutMs({name:'Meteor\n1080p',description:'file 💾 1.3 GB'}, '') === 18000, 'normal stream keeps 18s open timeout');
    check(utils.ganimeSourceOpenTimeoutMs({name:'X\n1440p',description:''}, '') === 45000, '1440p stream gets 45s open timeout');
    mpUrl.remove();
    const ipad = {userAgent:'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', platform:'iPad', maxTouchPoints:5};
    const ipadDesktopUA = {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', platform:'MacIntel', maxTouchPoints:5};
    const desktop = {userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36', platform:'Win32', maxTouchPoints:0};
    check(utils.ganimeIsIOSDevice(ipad) && utils.ganimeIsIOSDevice(ipadDesktopUA) && !utils.ganimeIsIOSDevice(desktop), 'iPad detection incl desktop-UA MacIntel+touch');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/ep4.mp4', {name:'Meteor\n1080p [ANi] Baha MP4'}, ipad, '?ganimeNativeFallback=on') === 'native', 'iOS MP4 Meteor routes native');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/master.m3u8', {name:'PenguPlay HLS'}, ipad, '?ganimeNativeFallback=on') === 'native', 'iOS HLS routes native');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/ep4.mkv', {name:'Meteor\n1080p MKV'}, ipad) === 'libmedia', 'iOS MKV tries Libmedia first, no pre-play block');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/ep4.mp4', {name:'AV1 1080p'}, ipad) === 'libmedia', 'iOS AV1 tries Libmedia first');
    check(utils.ganimeVodPreloadBytes(ipad) === 5 * 1024 * 1024, 'iOS preload back to 5MB');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/ep4.mkv', {name:'Meteor MKV'}, desktop) === 'libmedia', 'desktop MKV stays Libmedia');
    const friendly = utils.ganimeFriendlyFailure(new Error('[packages/avplayer/src/AVPlayer.ts][line 1897] [fatal]: open stream failed, ret: -2007152, taskId: abc'), 'Opening media source');
    check(!/ret:|taskId|AVPlayer\.ts/.test(friendly), 'raw AVPlayer error hidden from user');
    check(utils.ganimeIsTrackError(new Error('Subtitle load failed')) && utils.ganimeIsTrackError('selectAudio failed') && !utils.ganimeIsTrackError(new Error('open stream failed, ret: -2')), 'track error classifier');
    // Track failure after playback started: non-fatal + auto-resume
    const Adapter2 = utils.GAnimeAVPlayer;
    const mpT = new Adapter2();
    let trackErrs = 0, resumePlays = 0;
    mpT.addEventListener('trackerror', () => trackErrs++);
    mpT._started = true; mpT._wantPlay = true; mpT.paused = true; mpT._pausedAt = Date.now();
    mpT.engine = { async play() { resumePlays++; mpT.paused = false; } };
    mpT._trackFailed(new Error('Subtitle load failed'));
    await mpT._queue;
    check(trackErrs === 1 && resumePlays === 1 && !mpT._failed && !mpT.paused, 'track failure non-fatal, playback resumes');
    // Audio select failure restores previous track, stays alive
    const restored = [];
    let selectedAudio = 1;
    mpT.engine = {
        getSelectedAudioStreamId: () => selectedAudio,
        async selectAudio(id) {
            selectedAudio = id;
            if (id === 9) throw Error('selectAudio track failed');
            restored.push(id);
        },
        async play() { resumePlays++; },
    };
    mpT.paused = false; mpT._lastTrackRecover = 0;
    await mpT.selectAudioTrack(9);
    check(restored.join() === '1' && !mpT._failed && trackErrs === 2, 'audio select failure restores previous, non-fatal');
    // External subtitle auto-load cap: addon batch cannot queue dozens
    const mpS = new Adapter2();
    mpS._started = true;
    let extLoads = 0;
    mpS.engine = { async loadExternalSubtitle() { extLoads++; return 0; } };
    mpS._prepareSubtitleInput = async input => input; // network stubbed; queue sequencing under test
    mpS.querySelectorAll = () => Array.from({length:6}, (_, i) => ({src:'https://subs.example.invalid/' + i + '.srt', srclang:'en', label:'English ' + i}));
    mpS.addSubtitles();
    await new Promise(r => setTimeout(r, 10));
    await mpS._queue;
    check(extLoads === 3, 'external subtitle auto-load capped at 3, rest lazy');
    check(!utils.ganimeNativeFallbackEnabled('') && !utils.ganimeNativeFallbackEnabled('?ganimeNativeFallback=off') && utils.ganimeNativeFallbackEnabled('?ganimeNativeFallback=on'), 'native fallback OFF by default, explicit flag only');
    check(utils.ganimeNativeRoute('https://cdn.example.invalid/ep4.mp4', {name:'Meteor MP4'}, ipad) === 'libmedia', 'iOS MP4 stays Libmedia while native isolated');
    const diag = utils.ganimeErrorDiagnostic(new Error('open stream failed, ret: -2007152, taskId: abc'), 'Opening');
    check(diag.ret === '-2007152' && diag.raw.includes('taskId: abc'), 'original Libmedia ret/taskId preserved in diagnostic');
    const caps = utils.ganimeMediaCapabilities({MediaSource:{isTypeSupported:t=>t.includes('avc1')}, ManagedMediaSource:{isTypeSupported:()=>true}, VideoDecoder:function(){}, crossOriginIsolated:false});
    check(caps.mse && caps.managedMediaSource && caps.h264AacMp4 && caps.webCodecsVideo && !caps.crossOriginIsolated, 'Safari MSE/MMS capability detection');
    check(utils.ganimeLibmediaUrl('').includes('vendor/libmedia-patched/avplayer.js'), 'default engine is patched Libmedia vendored build');
    check(utils.ganimeLibmediaUrl('?ganimeLibmedia=v140').includes('@libmedia/avplayer-ui@1.4.0'), 'original v1.4.0 retained as baseline switch only');
    check(utils.GANIME_LIBMEDIA_BUILD.includes('pr77'), 'patched build marker names upstream PRs');
    check(/one small range worked/.test(utils.ganimeProbeMessage('range',206,'application/octet-stream')), '206 probe not treated as transfer proof');
    check(/does not prove CORS/.test(utils.ganimeProbeMessage('opaque-head')), 'opaque HEAD not classified as CORS proof');
    // Failed sources must remain selected until a user explicitly changes them.
    const openCode = read('open');
    const onError = openCode.slice(openCode.indexOf('const onErr = () => {'), openCode.indexOf('// A single abort signal removes'));
    const errUi = openCode.slice(openCode.indexOf('const renderErrorCard ='), openCode.indexOf('// A single abort signal removes'));
    check(!/this\._fallbackTimer|ganimeRankFallbackCandidates|tryNextFallbackStream/.test(onError) &&
        !/this\.open\s*\((?!\s*url\s*,\s*label\s*,\s*streamObj)/.test(onError), 'failure handler cannot automatically open a different source');
    check(errUi.includes('Player.open(Player.currentUrl') && errUi.includes('Player.toggleSources()'), 'manual Retry and Sources remain available');
    check(!read('panels-sources').includes('ganimeHostFailure'), 'manual source list not reordered by failed hosts');
    const reliability = new Function('HTMLElement','customElements','Player', read('open') +
        '\nreturn {ganimeEngineStats,ganimeCounterAdvanced,ganimeExtendDeadline,ganimeActiveBuild};')(El,{get:()=>true},{});
    const stats = reliability.ganimeEngineStats({getStats:()=>({bufferReceiveBytes:1024n,videoFrameDecodeCount:3n})});
    check(stats.bufferReceiveBytes === 1024 && stats.videoFrameDecodeCount === 3, 'public engine byte/frame counters normalized');
    check(reliability.ganimeCounterAdvanced({bufferReceiveBytes:100},stats,['bufferReceiveBytes']), 'decoder path detects network progress');
    check(!reliability.ganimeCounterAdvanced({},stats,['bufferReceiveBytes']), 'missing counter is not fake progress');
    check(reliability.ganimeExtendDeadline(18000,36000,1000,18000)===18000, 'early progress cannot shorten deadline');
    check(reliability.ganimeExtendDeadline(18000,36000,16000,18000)===25000, 'late progress extends deadline');
    check(reliability.ganimeExtendDeadline(34000,36000,35000,18000)===36000, 'deadline extension respects hard cap');
    check(reliability.ganimeActiveBuild('?ganimeLibmedia=v140')==='published-1.4.0', 'baseline errors report actual engine build');
    // v61 (p2lifecycle1) regressions: native closed race, play() closed guard, sync media quiesce, transactional selectAudio
    const nativeUtils = new Function('HTMLElement','customElements','Player','document','AbortController','Event','MutationObserver',
        read('open') + '\nreturn { GAnimeNativePlayer, GAnimeAVPlayer };')(
        El, {get:() => true}, Player,
        {createElement: () => { const v = new El(); v.attrs = {}; v.setAttribute = (k, val) => { v.attrs[k] = val; }; v.getAttribute = k => v.attrs[k] || ''; v.removeAttribute = k => { delete v.attrs[k]; }; v.pause = () => { v.paused = true; }; v.load = () => { v.loaded = (v.loaded || 0) + 1; }; v.play = () => { v.played = (v.played || 0) + 1; return v.playPromise || Promise.resolve(); }; return v; }, getElementById: () => null},
        class extends AbortController { get aborted() { return this.signal.aborted; } },
        class { constructor(type) { this.type = type; } },
        class { observe() {} disconnect() {} }
    );
    const npRace = new nativeUtils.GAnimeNativePlayer();
    npRace.getAttribute = () => 'https://cdn.example.invalid/ep1.mp4';
    const npLoad = npRace.load();
    npRace.disconnectedCallback();
    await npLoad;
    check(!npRace._video, 'native closed before load microtask does not create or load video');
    const npPlayClosed = new nativeUtils.GAnimeNativePlayer();
    const pv = npPlayClosed._ensureVideo();
    npPlayClosed.disconnectedCallback();
    await npPlayClosed.play();
    check(!pv.played && !npPlayClosed._tapButton, 'native play() on closed instance is a no-op');
    const mpPlayGuard = new nativeUtils.GAnimeAVPlayer();
    let enginePlayCalls = 0, playResolve;
    mpPlayGuard._loading = Promise.resolve();
    mpPlayGuard.engine = { play: () => { enginePlayCalls++; return new Promise(r => { playResolve = r; }); }, isMSE: () => false, isSuspended: () => true, ganimeUpdatePlayIntent() {} };
    const queuedPlay = mpPlayGuard.play();
    mpPlayGuard.disconnectedCallback();
    if (playResolve) playResolve();
    await queuedPlay;
    check(enginePlayCalls === 0 && !mpPlayGuard._tapButton, 'GAnimeAVPlayer.play() skips engine.play() after close');
    const mpSync = new nativeUtils.GAnimeAVPlayer();
    const childVid = { paused: false, muted: false, srcObject: { id: 1 }, attrs: { src: 'blob:1' }, pause() { this.paused = true; }, removeAttribute(k) { delete this.attrs[k]; }, load() { this.reloaded = true; } };
    const childAud = { paused: false, muted: false, srcObject: null, attrs: { src: 'blob:2' }, pause() { this.paused = true; }, removeAttribute(k) { delete this.attrs[k]; }, load() { this.reloaded = true; } };
    mpSync.querySelectorAll = sel => sel === 'video, audio' ? [childVid, childAud] : [];
    mpSync.disconnectedCallback();
    check(childVid.paused && childVid.muted && childVid.srcObject === null && !childVid.attrs.src && childVid.reloaded, 'disconnectedCallback synchronously pauses, mutes, clears and reloads video');
    check(childAud.paused && childAud.muted && !childAud.attrs.src && childAud.reloaded, 'disconnectedCallback synchronously pauses, mutes, clears and reloads audio');
    // Real AVPlayer.selectAudio mid-switch failure + rollback without short-circuit + status restored
    const engineSrc = readFileSync('vendor/libmedia-patched/avplayer.js', 'utf8');
    const saStart = engineSrc.lastIndexOf('async selectAudio(e,t){');
    const saEnd = engineSrc.indexOf('async selectSubtitle(e,ganimeExternal=false){', saStart);
    let failReopenIds = new Set([9]);
    const demuxCalls = [], reopenCalls = [];
    const mockUe = {
        audioContext: { state: 'running' },
        AudioDecoderThread: {
            async beforeReopenDecoder() {},
            async reopenDecoder(taskId, cp) {
                reopenCalls.push(cp.id);
                if (failReopenIds.has(cp.id)) throw Error('decoder reopen failed');
            }
        },
        DemuxerThread: { async changeConnectStream(taskId, toIdx, fromIdx) { demuxCalls.push([toIdx, fromIdx]); } },
        AudioRenderThread: { async fakePlay() {} }
    };
    const mockO = { f: { 15: p => p % 100 === 4 ? (p < 100 ? 86018 : 86076) : 1 } };
    const RealSA = new Function('Ue','o','P','Ce','ve','b','xe','Z','j','k','Ee',
        'return class X{' + engineSrc.slice(saStart, saEnd) + 'getSelectedAudioStreamId(){return this.selectedAudioStream?this.selectedAudioStream.id:-1}}')(
        mockUe, mockO, { pq() {}, R8() {}, h2(m) { throw Error(m); } }, 0,
        { CHANGING: 'changing', CHANGED: 'changed' }, { A: { safari: false } },
        { A: () => ({ isTypeSupported: () => true }) }, { A: () => '' }, { Wu: cp => ({ id: cp < 100 ? 1 : 9 }) }, { zy: () => true }, []
    );
    const s1 = { id: 1, index: 0, codecpar: 0 }, s9 = { id: 9, index: 1, codecpar: 100 };
    const realEng = Object.assign(new RealSA(), {
        taskId: 't1', status: 6, lastStatus: 4, useMSE: false, audioEnded: false,
        selectedAudioStream: s1, formatContext: { streams: [s1, s9] },
        isHls: () => false, isDash: () => false, fire() {}, getResource: async () => ({})
    });
    const mpRB = new nativeUtils.GAnimeAVPlayer();
    const diagEvents = [];
    mpRB._diagEvent = (ev, d) => diagEvents.push({ ev, ...d });
    mpRB._started = true; mpRB.engine = realEng;
    const rbOk1 = await mpRB.selectAudioTrack(9);
    check(rbOk1 === false && realEng.status === 6 && realEng.getSelectedAudioStreamId() === 1 && !realEng.ganimeAudioDirty, 'partial selectAudio failure restores status!=10 and rolls back even though getter kept prev=1');
    check(demuxCalls.map(x => x.join('->')).join(',') === '1->0,0->1' && reopenCalls.join(',') === '9,1', 'rollback re-connects and reopens stream 1 from dirty stream 9');
    diagEvents.length = 0; failReopenIds = new Set([9, 1]);
    const rbOk2 = await mpRB.selectAudioTrack(9);
    const failedEvents = diagEvents.filter(x => x.ev === 'track-failed');
    check(rbOk2 === false && realEng.status === 6 && failedEvents.length >= 2, 'rollback failure emits explicit track-failed diagnostic and preserves status=6');
    // v62 (p2lifecycle2): progress-aware _withProgressTimeout, stopped -1048573 openStream guard, Beta tier labels & 8K iOS guard
    const mpProg = new nativeUtils.GAnimeAVPlayer();
    let ticks = 0;
    const slowPass = await mpProg._withProgressTimeout(
        new Promise(r => setTimeout(() => r('ok'), 220)),
        120,
        'Timed out',
        () => ++ticks
    );
    check(slowPass === 'ok' && ticks >= 2, 'progress-aware _withProgressTimeout lets progressing load pass beyond base budget');
    let stallErr = null;
    try {
        await mpProg._withProgressTimeout(new Promise(() => {}), 80, 'Timed out stalled', () => 'constant');
    } catch (e) { stallErr = e; }
    check(stallErr && stallErr.name === 'TimeoutError', 'stalled load with unchanged probe still triggers TimeoutError');
    const mpStoppedErr = new nativeUtils.GAnimeAVPlayer();
    let failCount = 0;
    mpStoppedErr._diagEvent = ev => { if (ev === 'error') failCount++; };
    mpStoppedErr.engine = { stopPending: true, ganimeRecoveryClosed: false, status: 0 };
    mpStoppedErr._onEngineError(mpStoppedErr.engine, new Error('open stream failed, ret: -1048573'));
    mpStoppedErr.fail(new Error('open stream failed, ret: -1048573'));
    check(failCount === 0 && !mpStoppedErr._failed, 'stopped-engine -1048573 does not record error milestone or fail');
    const idxOpen = engineSrc.indexOf('openStream(this.taskId,n)');
    const openStreamSlice = engineSrc.slice(idxOpen, idxOpen + 600);
    const idxGuard = openStreamSlice.indexOf('this.ganimeRecoveryClosed||this.stopPending||0===this.status');
    const idxFatal = openStreamSlice.indexOf('open stream failed');
    check(idxOpen >= 0 && idxGuard > 0 && idxGuard < idxFatal, 'AVPlayer.load checks stopped/closed BEFORE throwing open stream failed');
    const streamsCode = readFileSync('js/app/streams.js', 'utf8');
    const AppMock = { esc: s => String(s), _escEp: s => String(s) };
    new Function('App', 'Storage', streamsCode)(AppMock, { getSettings: () => ({}) });
    check(AppMock.isStreamHiddenForDevice({ name: 'AIO\n8K', title: 'Movie 4320p' }, ipad) === true, '8K stream hidden on low-RAM iOS');
    check(AppMock.isStreamHiddenForDevice({ name: 'AIO\n8K', title: 'Movie 4320p' }, desktop) === false, '8K stream kept on desktop');
    check(AppMock.isStreamHiddenForDevice({ name: 'AIO\n1080p', title: 'Movie 1080p' }, ipad) === false, '1080p kept on iOS');
    const stMock = { flat: [], titleId: 't1' };
    const card2160 = AppMock.streamCardHTML({ name: 'AIO' }, { name: 'AIO\n2160p', url: 'https://x.invalid/4k.mkv', title: '2160p AAC' }, stMock);
    const card1440 = AppMock.streamCardHTML({ name: 'AIO' }, { name: 'AIO\n1440p', url: 'https://x.invalid/2k.mkv', title: '1440p AAC' }, stMock);
    const card1080 = AppMock.streamCardHTML({ name: 'AIO' }, { name: 'AIO\n1080p', url: 'https://x.invalid/hd.mkv', title: '1080p AAC' }, stMock);
    check(card2160.includes('>Beta<') && card1440.includes('>Beta<') && !card1080.includes('>Beta<'), 'Beta badge shown on 1440p/2160p and 1080p stays clean');
    // v63 (p2ui1): Smoked Cinema Glass zero-blur, exact diagnostic error mapping, 1x transient auto-retry, fullscreen & orientation tolerance
    const scCode = read('styles-controls');
    const epCss = readFileSync('css/enhanced-player.css', 'utf8');
    check(!/backdrop-filter\s*:\s*blur/i.test(scCode) && !/backdrop-filter\s*:\s*blur/i.test(epCss), 'zero backdrop-filter blur rules in player overlay CSS');
    const fmt403 = utils.ganimeFormatPlayerError({ name: 'Error' }, { io: { httpStatus: 403, httpPhase: 'media-GET' } });
    check(fmt403.tag === 'HTTP 403' && fmt403.headline.includes('403'), 'exact HTTP 403 diagnostic headline and tag');
    const fmtNet = utils.ganimeFormatPlayerError({ name: 'TypeError' }, { io: { headErr: 'TypeError' } });
    check(fmtNet.tag === 'TypeError · HEAD' && fmtNet.headline.includes('HEAD'), 'exact TypeError stage formatting');
    const fmtTo = utils.ganimeFormatPlayerError({ name: 'TimeoutError', elapsed: 15200 }, { io: { ioTimeoutPhase: 'media-open', mediaOpenElapsedMs: 15200 } });
    check(fmtTo.tag.includes('Timeout · media-open') && fmtTo.headline.includes('media-open 15s'), 'exact timeout phase formatting');
    const fmtEof = utils.ganimeFormatPlayerError({ code: -1048573, ret: '-1048573' }, {});
    check(fmtEof.tag === 'AVPlayer -1048573' && fmtEof.headline.includes('-1048573'), 'exact AVPlayer -1048573 formatting');
    const fmtDec = utils.ganimeFormatPlayerError({ name: 'MediaDecodeError', nativeErrorCode: 3 }, {});
    check(fmtDec.tag === 'MEDIA_ERR_DECODE (3)', 'exact native MediaDecodeError formatting');
    check(utils.ganimeBlockedSeekMessage({ contentRangeNull: true }, 'adapter').includes('Content-Range'), 'blocked seek explains missing Content-Range');
    check(utils.ganimeBlockedSeekMessage({ rangeDowngradeReason: 'probe-200' }, 'adapter').includes('HTTP 200'), 'blocked seek explains probe-200');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'Error' }, snap: { io: { httpStatus: 503 } } }).retry === true, 'retries once on HTTP 503');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'TypeError' }, snap: { io: { headErr: 'TypeError' } } }).retry === true, 'retries once on startup TypeError');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'TimeoutError' }, snap: { io: { ioTimeoutPhase: 'media-open', ioStallRetryCount: 0 } } }).retry === true, 'retries once on startup TimeoutError');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { code: -1048573 }, snap: {} }).retry === true, 'retries once on non-aborted startup -1048573');
    check(utils.ganimeShouldAutoRetry({ count: 1, diag: { name: 'TimeoutError' }, snap: {} }).retry === false, 'does not retry past 1x cap');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'Error' }, snap: { io: { httpStatus: 403 } } }).retry === false, 'skips auto-retry on HTTP 403');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'Error' }, snap: { io: { sizeProbeStatus: 404 } } }).retry === false, 'skips auto-retry on HTTP 404');
    check(utils.ganimeShouldAutoRetry({ count: 0, diag: { name: 'MediaDecodeError', nativeErrorCode: 3 }, snap: {} }).retry === false, 'skips auto-retry on codec error');
    check(utils.ganimeShouldAutoRetry({ count: 0, started: true, diag: { name: 'TimeoutError' }, snap: {} }).retry === false, 'skips auto-retry once already playing');
    check(utils.ganimeShouldAutoRetry({ count: 0, closed: true, diag: { name: 'TimeoutError' }, snap: {} }).retry === false, 'skips auto-retry when closed');
    check(utils.ganimeShouldAutoRetry({ count: 0, engine: { stopPending: true }, diag: { code: -1048573 }, snap: {} }).retry === false, 'skips auto-retry when engine stopPending');
    let fsPseudo = false, unlocked = false, lockedRejected = false;
    const fsOv = { classList: { _s: new Set(), toggle(k, v) { v ? this._s.add(k) : this._s.delete(k); }, contains(k) { return this._s.has(k); }, remove(k) { this._s.delete(k); } }, style: { setProperty() {}, removeProperty() {} } };
    const fsDoc = {
        fullscreenElement: null, webkitFullscreenElement: null,
        documentElement: { classList: { toggle() {} } },
        getElementById: id => id === 'playerOverlay' ? fsOv : null,
        addEventListener() {}, removeEventListener() {}
    };
    const fsScreen = { orientation: { lock: () => { lockedRejected = true; return Promise.reject(Error('not supported')); }, unlock: () => { unlocked = true; } } };
    const fsPlayer = { movi: null, _escLabel: s => String(s) };
    new Function('Player', 'document', 'window', 'screen', 'navigator', 'localStorage', 'clearTimeout', scCode)(
        fsPlayer, fsDoc, { visualViewport: null, addEventListener() {} }, fsScreen, { userAgent: 'iPhone', maxTouchPoints: 5 },
        { getItem: () => null, setItem() {} }, () => {}
    );
    await fsPlayer._enterFullscreen();
    fsPseudo = fsOv.classList.contains('gp-pseudo-fs');
    await fsPlayer._exitFullscreen();
    check(fsPseudo && !fsOv.classList.contains('gp-pseudo-fs') && lockedRejected && unlocked, 'fullscreen falls back to pseudo-fullscreen and tolerates orientation.lock rejection');
    let clearedId = null, unlockCalled = false;
    const tdPlayer = {
        _autoRetryTimer: 4242, _idleTimer: null, _msgTimer: null, _srcPoll: null,
        _claimGen() {}, _genLive: () => false, _setPseudoFs() {}, _unlockOrientation() { unlockCalled = true; },
        movi: { remove() {} }
    };
    new Function('Player', 'document', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'setTimeout', read('teardown'))(
        tdPlayer, { fullscreenElement: null, webkitFullscreenElement: null, getElementById: () => null },
        id => { if (id === 4242) clearedId = id; }, () => {}, () => {}, () => {}
    );
    tdPlayer.close();
    check(clearedId === 4242 && tdPlayer._autoRetryTimer === null && unlockCalled, 'Player.close cancels pending auto-retry timer and unlocks orientation');
    // v64 (p2ui2): Meteor 4320p & low-RAM iOS guard, fullscreen portal & zero-blur modal CSS, retry subtitle & network phrasing, mute toast, loaded->play handoff & playStartSkipReason
    const meteorStream = { name: 'Meteor\n2160p', url: 'https://x.invalid/ep1_4320p.mkv', title: 'Show_4320p_HEVC.mkv' };
    check(AppMock._streamResolution(meteorStream) === 4320, 'Meteor underscore 4320p filename classifies as 4320 not 2160');
    check(AppMock.isStreamHiddenForDevice(meteorStream, ipad) === true && AppMock.isStreamHiddenForDevice(meteorStream, desktop) === false, 'Meteor 4320p hidden on low-RAM iOS and kept on desktop');
    const card4320 = AppMock.streamCardHTML({ name: 'Meteor' }, meteorStream, stMock);
    check(card4320.includes('>4320p<') && !card4320.includes('>2160p<') && card4320.includes('>Beta<'), 'Meteor 4320p card shows 4320p + Beta badge and never 2160p');
    const fmtNetGeneric = utils.ganimeFormatPlayerError({ name: 'TypeError' }, {});
    check(fmtNetGeneric.headline === 'Network or CORS request blocked.' && !fmtNetGeneric.headline.includes('during network') && fmtNetGeneric.tag === 'TypeError · Network', 'clean generic network TypeError phrasing');
    check(scCode.includes('#playerOverlay .ga-dialog-backdrop') && scCode.includes('#playerOverlay .ga-toast') && scCode.includes('--gp-pop-bg: #0e1016'), 'player modal/toast zero-blur styles and opaque Smoked popups present');
    check(openCode.includes("clearRetrySub();") && openCode.includes("if (document.getElementById('gaDialogBackdrop')) return;"), 'retry subtitle cleared cleanly and Escape/shortcut guarded behind modal');
    const uiSrc = readFileSync('js/ui-core.js', 'utf8');
    const mkPortalEl = tag => {
        const node = { tagName: tag.toUpperCase(), style: {}, children: [], className: '', attributes: {}, _cls: new Set(), parentNode: null };
        node.classList = { toggle(k, v) { v === undefined ? (this._s.has(k) ? this._s.delete(k) : this._s.add(k)) : (v ? this._s.add(k) : this._s.delete(k)); }, add(k) { this._s.add(k); }, remove(k) { this._s.delete(k); }, contains(k) { return this._s.has(k); }, _s: node._cls };
        node.setAttribute = (k, v) => { node.attributes[k] = v; };
        node.appendChild = c => { c.parentNode = node; node.children.push(c); return c; };
        node.prepend = c => { c.parentNode = node; node.children.unshift(c); return c; };
        node.querySelector = sel => sel === '.ga-toast-x' ? { addEventListener() {} } : null;
        node.addEventListener = (ev, fn) => { node._ev = node._ev || {}; node._ev[ev] = fn; };
        node.remove = () => { if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(x => x !== node); node.parentNode = null; };
        return node;
    };
    const fsOvTarget = mkPortalEl('div');
    const portalBody = mkPortalEl('body');
    const docListeners = [];
    const portalDoc = {
        readyState: 'loading',
        fullscreenElement: fsOvTarget, webkitFullscreenElement: null, body: portalBody,
        createElement: mkPortalEl,
        getElementById: id => {
            const find = n => n.id === id ? n : (n.children || []).map(find).find(Boolean) || null;
            return find(fsOvTarget) || find(portalBody) || (id === 'playerOverlay' ? fsOvTarget : null);
        },
        addEventListener: (ev, fn, cap) => docListeners.push({ ev, fn, cap }),
        removeEventListener() {}
    };
    const UIBox = new Function('document', 'navigator', 'window', 'requestAnimationFrame', 'setTimeout', uiSrc + '\nreturn UI;')(
        portalDoc, { userAgent: 'Chrome', maxTouchPoints: 0 }, { matchMedia: () => ({ matches: false }), addEventListener() {} }, () => {}, () => {}
    );
    const dlg = UIBox._customModal('<p>Ext</p>');
    const toastEl = UIBox.toast('Copied', 'success');
    check(dlg.wrap.parentNode === fsOvTarget && dlg.wrap.classList.contains('ga-in-player') && toastEl.parentNode.parentNode === fsOvTarget, 'modals and toasts portal inside fullscreenElement with ga-in-player');
    let muteMsg = '';
    const mutePlayer = { movi: { muted: false }, _showMsg(m) { muteMsg = m; }, _syncGlassControls() {} };
    new Function('Player', 'document', 'localStorage', read('transport'))(mutePlayer, { getElementById: () => null }, { setItem() {} });
    mutePlayer.toggleMute();
    const firstMuteMsg = muteMsg;
    mutePlayer.toggleMute();
    check(firstMuteMsg === 'Muted' && muteMsg === 'Unmuted', 'toggleMute shows Muted/Unmuted feedback');
    const apPlayer = { _settings: () => ({ preferredAudioLanguage: 'Japanese', preferredSubtitleLanguage: 'None' }), _genLive: () => true };
    let ePlays = 0, nextPlayReject = null;
    class AutoEngine extends Engine {
        play() {
            ePlays++;
            if (nextPlayReject) { const err = nextPlayReject; nextPlayReject = null; return Promise.reject(err); }
            return super.play();
        }
    }
    const ApAdapter = build(apPlayer, El, Object.assign(new El(), { createElement: () => new El(), getElementById: () => null }),
        { get: () => true }, class { observe() {} disconnect() {} }, () => 1, () => {},
        class extends AbortController { get aborted() { return this.signal.aborted; } }, class { constructor(type) { this.type = type; } },
        AutoEngine, { markWatchedEp() {} });
    const mpAuto = new ApAdapter();
    mpAuto.load();
    mpAuto.play();
    await mpAuto._queue;
    check(ePlays === 1 && !mpAuto._playStartSkipReason, 'loaded->play handoff runs e.play() automatically when play() queued');
    const mpPaused = new ApAdapter();
    mpPaused.load();
    mpPaused.play();
    mpPaused.pause();
    await mpPaused._queue;
    check(ePlays === 1 && mpPaused._playStartSkipReason === 'user-paused' && mpPaused._tapButton?.textContent === 'Tap to play', 'explicit user pause before loaded skips auto e.play() and records user-paused');
    const mpBlocked = new ApAdapter();
    nextPlayReject = Object.assign(new Error('NotAllowed'), { name: 'NotAllowedError' });
    mpBlocked.load();
    mpBlocked.play();
    await mpBlocked._queue;
    check(ePlays === 2 && mpBlocked._playStartSkipReason === 'not-allowed' && mpBlocked._tapButton?.textContent === 'Tap to play', 'NotAllowedError records playStartSkipReason=not-allowed and shows Tap to play');
    // v65 (p2ui3): controls stay visible while buffering/paused + 5s idle + button tap guard, Streams card wrap & exit sync, PiP return lifecycle, UI polish, live buffering speed pill
    const mhCss = readFileSync('css/material-home.css', 'utf8');
    check(mhCss.includes('overflow-wrap:anywhere;word-break:break-word') && mhCss.includes('"badges badges" "play play"'), 'Streams Binge badge wraps cleanly and never overlaps Play pill');
    const ppSrc = readFileSync('js/player-plus.js', 'utf8');
    check(ppSrc.includes('ga-dlg-x') && ppSrc.includes('x1="4" y1="21" x2="4" y2="14"') && !scCode.includes('background: var(--gp-pill-bg); border: var(--gp-border); box-shadow: var(--gp-shadow);') && scCode.includes('rgba(16, 19, 26, 0.86)'), 'center buttons darkened, SubTools uses sliders icon, Shortcuts has X close');
    let syncStreamsCalled = 0;
    const removedProps = [];
    const tdOv = { classList: { add() {}, remove() {}, contains: () => false }, style: { removeProperty() {} }, contains: () => false, innerHTML: 'x' };
    const tdDoc2 = {
        fullscreenElement: null, webkitFullscreenElement: null, pictureInPictureElement: null,
        documentElement: { classList: { remove() {} }, style: { removeProperty: k => removedProps.push('de:' + k) } },
        body: { offsetHeight: 1, style: { removeProperty: k => removedProps.push('body:' + k) } },
        getElementById: id => id === 'playerOverlay' ? tdOv : null
    };
    const tdExitPlayer = {
        _gen: 1, _genLive: g => g === tdExitPlayer._gen, _claimGen() { return ++this._gen; }, _setPseudoFs() {}, _unlockOrientation() {},
        _stopBufSpeedSampler() {}, currentUrl: 'https://x.invalid/v.mp4', movi: { remove() {} }
    };
    new Function('Player', 'document', 'App', 'window', 'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'clearInterval', 'Event', read('teardown'))(
        tdExitPlayer, tdDoc2, { syncStreamsLayout() { syncStreamsCalled++; } },
        { dispatchEvent() {}, scrollTo() {} }, fn => fn(), () => {}, () => {}, () => {}, class { constructor(t) { this.type = t; } }
    );
    tdExitPlayer.close();
    check(syncStreamsCalled === 1 && removedProps.includes('body:overflow') && removedProps.includes('de:overflow'), 'Player.close restores scroll lock and syncs Streams layout');
    const idleCls = new Set(['gp-buffering']);
    const topCls = new Set();
    const ctlOv = {
        classList: {
            add(k) { idleCls.add(k); },
            remove(...ks) { ks.forEach(k => idleCls.delete(k)); },
            contains(k) { return idleCls.has(k); }
        },
        style: { setProperty() {}, removeProperty() {}, pointerEvents: 'none' },
        querySelector: s => s === '.gp-movi-top' ? { classList: { add(k) { topCls.add(k); }, remove(k) { topCls.delete(k); } } } : null,
        addEventListener(ev, fn) { ctlOv._ev[ev + (this._cap ? ':cap' : '')] = fn; },
        _ev: {}
    };
    const origAddEv = ctlOv.addEventListener;
    ctlOv.addEventListener = (ev, fn, opts) => { ctlOv._ev[ev + (opts?.capture ? ':cap' : '')] = fn; };
    const ctlGestEv = {};
    const ctlGest = { addEventListener(ev, fn) { ctlGestEv[ev] = fn; }, getBoundingClientRect: () => ({ left: 0, width: 1000 }) };
    const bufEl = { textContent: '' };
    const timers = [];
    const clearedTimers = [];
    const intervals = [];
    const clearedIntervals = [];
    const ctlDoc = {
        fullscreenElement: null, webkitFullscreenElement: null,
        getElementById: id => id === 'playerOverlay' ? ctlOv : id === 'gpGestureLayer' ? ctlGest : id === 'gpBufSpeed' ? bufEl : null,
        addEventListener() {}, removeEventListener() {}
    };
    const ctlPlayer = {
        _escLabel: s => String(s),
        _settings: () => ({ doubleTapSeek: false }),
        _syncGlassControls() {},
        movi: { _started: true, paused: false, duration: 100, currentTime: 5, engine: { getStats: () => ({ bufferReceiveBytes: 0 }) }, requests: { signal: { aborted: false, addEventListener() {} } }, querySelectorAll: () => [] }
    };
    new Function('Player', 'document', 'window', 'screen', 'navigator', 'localStorage', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', scCode)(
        ctlPlayer, ctlDoc, { visualViewport: null, addEventListener() {} }, {}, { userAgent: 'Android', maxTouchPoints: 5 },
        { getItem: () => null, setItem() {} },
        (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms, cleared: false }); return id; },
        id => { clearedTimers.push(id); const t = timers.find(x => x.id === id); if (t) t.cleared = true; },
        (fn, ms) => { const id = intervals.length + 1; intervals.push({ id, fn, ms, cleared: false }); return id; },
        id => { clearedIntervals.push(id); const it = intervals.find(x => x.id === id); if (it) it.cleared = true; }
    );
    ctlPlayer._wakeTopBar();
    check(!idleCls.has('gp-controls-idle') && timers.length === 0, 'controls stay visible without scheduling idle hide while buffering');
    ctlPlayer._toggleHudVisibility();
    check(!idleCls.has('gp-controls-idle'), 'toggleHudVisibility does not hide controls while buffering');
    idleCls.delete('gp-buffering');
    ctlPlayer._wakeTopBar();
    const activeIdleTimer = timers.at(-1);
    check(activeIdleTimer && activeIdleTimer.ms === 5000 && !idleCls.has('gp-controls-idle'), '5s idle timer scheduled only during active unbuffered playback');
    ctlPlayer._bindGlassControls(ctlPlayer.movi);
    const fakeBtnTarget = { closest: sel => sel.includes('button') ? {} : null };
    ctlGestEv.pointerdown({ button: 0, clientX: 500, clientY: 200, pointerId: 1, target: fakeBtnTarget });
    ctlGestEv.pointerup({ clientX: 500, clientY: 200, pointerId: 1, target: fakeBtnTarget });
    check(!idleCls.has('gp-controls-idle'), 'button/control target tap does not toggle controls closed');
    activeIdleTimer.fn();
    check(idleCls.has('gp-controls-idle'), '5s idle timer hides controls after active unbuffered playback');
    idleCls.delete('gp-controls-idle');
    const timersBeforePause = timers.length;
    ctlPlayer.movi.paused = true;
    ctlPlayer._wakeTopBar();
    check(!idleCls.has('gp-controls-idle') && timers.length === timersBeforePause && ctlPlayer._idleTimer === null, 'paused player keeps controls visible without hiding');
    check(
        ctlPlayer._formatBufSpeed(0, { hasBytes: false, stalledMs: 500 }) === 'Connecting…' &&
        ctlPlayer._formatBufSpeed(0, { hasBytes: true, stalledMs: 2600 }) === '0 KB/s · Stalled' &&
        ctlPlayer._formatBufSpeed(512, { hasBytes: true, stalledMs: 0 }) === '↓ 512 B/s' &&
        ctlPlayer._formatBufSpeed(420 * 1024, { hasBytes: true, stalledMs: 0 }) === '↓ 420 KB/s' &&
        ctlPlayer._formatBufSpeed(2.4 * 1024 * 1024, { hasBytes: true, stalledMs: 0 }) === '↓ 2.4 MB/s',
        'buffering speed formatter formats Connecting, Stalled, B/s, KB/s, and MB/s cleanly'
    );
    idleCls.add('gp-buffering');
    ctlPlayer._startBufSpeedSampler(ctlPlayer.movi);
    const samplerId = intervals.at(-1)?.id;
    ctlPlayer._stopBufSpeedSampler();
    check(samplerId && clearedIntervals.includes(samplerId) && ctlPlayer._bufSpeedTimer === null, 'buffering speed sampler clears interval cleanly on stop');
    let pipVideoPaused = true, pipCloseCount = 0, pipDestroyCount = 0;
    const pipListeners = {};
    const pipVideo = {
        style: {}, paused: true,
        addEventListener(ev, fn) { pipListeners[ev] = fn; }
    };
    const pipMp = {
        paused: false, _wantPlay: true, _closed: false, _failed: false, _started: true,
        engine: { status: 6, ganimeUpdatePlayIntent() {}, pause() {}, getStats: () => ({}) },
        requests: { signal: { aborted: false } },
        emit() {},
        querySelector: s => s === 'video' ? pipVideo : null,
        querySelectorAll: () => [pipVideo]
    };
    ctlPlayer.movi = pipMp;
    ctlPlayer.close = () => { pipCloseCount++; };
    ctlPlayer.destroyInstance = () => { pipDestroyCount++; };
    ctlPlayer._bindPiPListeners(pipMp, pipVideo);
    idleCls.add('gp-controls-idle');
    pipListeners.enterpictureinpicture();
    check(ctlPlayer._inPiP === true, 'enterpictureinpicture marks _inPiP true');
    pipVideo.paused = pipVideoPaused;
    pipListeners.leavepictureinpicture();
    check(
        ctlPlayer._inPiP === false &&
        pipCloseCount === 0 && pipDestroyCount === 0 &&
        pipMp.paused === true && pipMp._wantPlay === false &&
        !idleCls.has('gp-controls-idle') && ctlOv.style.pointerEvents === '' &&
        pipVideo.style.width === '100%' && pipVideo.style.height === '100%',
        'leavepictureinpicture restores controls, sizing, and paused state without closing player'
    );
    // v66 (p2ui4): idle-hide during active playback, solid opaque Sources, jumpEpisode heading sync, narrow title pill, playStartSkipReason stability & SF-Symbol skip SVGs
    check(
        scCode.includes('.gp-src-back {\n                position: absolute; inset: 0; z-index: 110; background: rgba(0,0,0,0.82);') &&
        scCode.includes('#playerOverlay .gp-track-panel {\n                pointer-events: auto; background: #0e1016;') &&
        scCode.includes('.gp-movi-pop {\n                position: absolute; left: 50%; bottom: calc(var(--gp-pad-bot) + 88px); z-index: 70;\n                width: 360px; max-width: 92vw; max-height: 62vh; overflow-y: auto;\n                background: #0e1016;') &&
        scCode.includes('.gp-src {\n                position: relative; z-index: 1;') &&
        scCode.includes('background: #0e1016; background: var(--gp-pop-bg);'),
        'Sources, popups, and track panel use solid #0e1016 above error card with deepened backdrop'
    );
    check(
        scCode.includes('width: 100%; max-width: 100%; box-sizing: border-box; overflow: hidden;') &&
        scCode.includes('flex: 1 1 0%; overflow: hidden; pointer-events: none;') &&
        scCode.includes('.gp-title-pill { padding: 6px 10px; max-width: 100%; }'),
        'narrow top bar and title pill CSS constrain flex/overflow cleanly without left clipping'
    );
    let narrowTitleCls = new Set(['is-overflowing']);
    const narrowTitleEl = {
        dataset: { rawTitle: 'Very Long Anime Series Title That Must Truncate' },
        textContent: '', innerHTML: '', scrollWidth: 400, clientWidth: 110,
        classList: { add(k) { narrowTitleCls.add(k); }, remove(k) { narrowTitleCls.delete(k); }, contains(k) { return narrowTitleCls.has(k); } }
    };
    const narrowScPlayer = { _escLabel: s => String(s) };
    new Function('Player', 'document', 'window', scCode)(
        narrowScPlayer,
        { getElementById: id => id === 'gpTitleMain' ? narrowTitleEl : null },
        { innerWidth: 500, addEventListener() {} }
    );
    narrowScPlayer._syncTitleMarquee();
    check(!narrowTitleCls.has('is-overflowing'), 'narrow <=599px viewport truncates title with ellipsis instead of left-scrolling marquee');

    // SF-Symbol skip 5/10/30 icons: 30x30 SVG with centered numeral, mirrored forward arrow only, no hanging span
    const rw10 = ctlPlayer._svgSeekBack(10), ff30 = ctlPlayer._svgSeekFwd(30);
    check(
        rw10.includes('viewBox="0 0 24 24" width="30" height="30"') &&
        rw10.includes('class="gp-seek-arrow"') &&
        rw10.includes('<text id="gpRwNum"') && rw10.includes('>10</text>') &&
        ff30.includes('transform="translate(24,0) scale(-1,1)"') &&
        ff30.includes('<text id="gpFfNum"') && ff30.includes('>30</text>') &&
        !openCode.includes('gp-seek-num') && !openCode.includes('<span id="gpRwNum"') && !openCode.includes('<span id="gpFfNum"'),
        'SF-Symbol skip SVGs render dynamic numeral dead-center inside 30x30 SVG with no hanging label span'
    );

    // timeupdate ready() must NOT reset idle timer during unbuffered playback, and zero-delta mousemove must not keep bar awake
    check(
        openCode.includes('const wasBuffering = !!overlay.classList?.contains?.(\'gp-buffering\');') &&
        openCode.includes('if (wasBuffering) this._wakeTopBar?.();') &&
        !openCode.includes("overlay.addEventListener('pointerdown', this._moveHandler"),
        'ready() wakes controls only when transitioning out of gp-buffering and drops competing overlay pointerdown handler'
    );
    {
        const idleOvCls = new Set();
        const idleEv = {};
        const idleTimers = [];
        let wakeCalls = 0;
        const fakeTitleEl = { dataset: { rawTitle: 'Show' }, textContent: 'Show', classList: { add() {}, remove() {} }, scrollWidth: 40, clientWidth: 100 };
        const fakeMsg = { classList: { add() {}, remove() {}, contains: () => false }, innerHTML: '' };
        const fakeMp = {
            _started: true, paused: false, _closed: false, _failed: false, currentTime: 10, duration: 100,
            playbackRate: 1, volume: 1, requests: { signal: { aborted: false, addEventListener() {} } },
            _ev: {}, addEventListener(n, f) { (this._ev[n] = this._ev[n] || []).push(f); },
            getAttribute: () => 'https://x.invalid/v.mp4', setAttribute() {}, load() {}, play() {}, appendChild() {}, querySelectorAll: () => [],
            engine: { ganimeDiagnosticSnapshot: () => ({}), getStats: () => ({ bufferReceiveBytes: 0 }) }
        };
        const fakeOv = {
            classList: {
                add(...ks) { ks.forEach(k => idleOvCls.add(k)); },
                remove(...ks) { ks.forEach(k => idleOvCls.delete(k)); },
                toggle(k, f) { f === undefined ? (idleOvCls.has(k) ? idleOvCls.delete(k) : idleOvCls.add(k)) : (f ? idleOvCls.add(k) : idleOvCls.delete(k)); },
                contains: k => idleOvCls.has(k)
            },
            style: { setProperty() {}, removeProperty() {} },
            querySelector: () => null,
            addEventListener(n, f) { (idleEv[n] = idleEv[n] || []).push(f); },
            removeEventListener() {}
        };
        const fakeDoc = {
            hidden: false, fullscreenElement: null, webkitFullscreenElement: null, documentElement: { classList: { toggle() {}, remove() {} }, style: { removeProperty() {} } },
            body: { style: { removeProperty() {} } },
            getElementById: id => id === 'playerOverlay' ? fakeOv : id === 'moviContainer' ? { appendChild() {}, clientWidth: 1280, clientHeight: 720 } : id === 'gpTitleMain' ? fakeTitleEl : id === 'playerMsg' ? fakeMsg : null,
            createElement: tag => tag === 'ganime-libmedia' ? fakeMp : { style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, querySelectorAll: () => [] },
            addEventListener() {}, removeEventListener() {}
        };
        const idleSandbox = {
            _gen: 1, _genLive: g => g === idleSandbox._gen, _claimGen: () => ++idleSandbox._gen,
            destroyInstance() {}, ensureStyles() {}, _settings: () => ({ autoFullscreen: false }), _escLabel: s => String(s),
            _savedFitIndex: () => 0, _applyFitMode() {}, _mountTrackControls() {}, _bindGlassControls() {}, _syncGlassControls() {},
            _startBufSpeedSampler() {}, _stopBufSpeedSampler() {}, _bindPiPListeners() {}, _onTimeUpdate() {}, _onTracksReady() {},
            _fetchAniskipOnce() {}, loadAddonSubs() {}, _mergeSubs() {}, _normalizeSubs: () => [], _makeTrackEl: () => ({}),
            _wakeTopBar() {
                wakeCalls++;
                if (idleSandbox._idleT) clearTimeout(idleSandbox._idleT);
                idleOvCls.delete('gp-controls-idle');
                if (!idleOvCls.has('gp-buffering') && fakeMp._started && !fakeMp.paused) {
                    const id = idleTimers.length + 1;
                    idleTimers.push({ id, cleared: false, fn: () => { if (!idleOvCls.has('gp-buffering') && !fakeMp.paused) idleOvCls.add('gp-controls-idle'); } });
                    idleSandbox._idleT = id;
                }
            }
        };
        const noopStorage = { getActiveProfileId: () => 'p1', resumePositions: () => ({}), saveResume() {} };
        const clearT = id => { const t = idleTimers.find(x => x.id === id); if (t) t.cleared = true; };
        const openSrcTail = openCode.slice(openCode.indexOf('// Player feature module'));
        new Function('Player', 'Storage', 'document', 'window', 'navigator', 'clearTimeout', 'clearInterval', 'ganimeNativeRoute', 'ganimeSourceOpenTimeoutMs', 'ganimeDiagNow', 'ganimeFormatPlayerError', 'ganimeShouldAutoRetry', 'ganimeProbeMessage', 'ganimeBlockedSeekMessage', 'PlayerPlus', 'App', openSrcTail)(
            idleSandbox, noopStorage, fakeDoc, { scrollY: 0 }, { userAgent: 'Chrome' }, clearT, () => {}, () => 'libmedia', () => 18000, () => 0, () => ({}), () => ({ retry: false }), () => '', () => '', undefined, undefined
        );
        await idleSandbox.open('https://x.invalid/v.mp4', 'Show · Episode 1', {});
        // Playback begins: playing fires -> clears gp-buffering -> starts 5s timer
        (fakeMp._ev.playing || []).forEach(fn => fn());
        const wakesAfterPlay = wakeCalls;
        const activeT = idleTimers.at(-1);
        // Simulate 4Hz timeupdates during active unbuffered playback
        (fakeMp._ev.timeupdate || []).forEach(fn => fn());
        (fakeMp._ev.timeupdate || []).forEach(fn => fn());
        (fakeMp._ev.timeupdate || []).forEach(fn => fn());
        // Simulate stationary cursor duplicate mousemove
        (idleEv.mousemove || []).forEach(fn => fn({ type: 'mousemove', clientX: 200, clientY: 200 }));
        const wakesAfterDupMove1 = wakeCalls;
        (idleEv.mousemove || []).forEach(fn => fn({ type: 'mousemove', clientX: 200, clientY: 200 }));
        check(
            wakeCalls === wakesAfterDupMove1 &&
            wakesAfterPlay === wakesAfterDupMove1 - 1 &&
            !activeT.cleared,
            'unbuffered timeupdate and zero-delta mousemove do not reset the 5s idle timer'
        );
        activeT.fn();
        check(idleOvCls.has('gp-controls-idle'), '5s idle timer hides controls cleanly during active playback');
    }

    // Sources popup heading updates from Ep6 -> Ep7 after jumpEpisode
    {
        const srcBack = { innerHTML: '', classList: { add() {}, remove() {} }, querySelector: () => null };
        const epSt = { titleId: 't1', episode: 6, groups: [{ addon: { uid: 'a1', name: 'AddonA' }, idx: 0, streams: [{ url: 'https://x.invalid/ep6.mp4', name: 'AddonA\n1080p' }] }], addons: [{ uid: 'a1', name: 'AddonA' }], flat: [] };
        let streamsRenderedCount = 0;
        const epApp = {
            streamsState: epSt,
            titleById: () => ({ id: 't1', title: 'Test Anime', type: 'TV', eps: 12 }),
            isUpcomingEp: () => false,
            resolveAddonIds: async () => ({}),
            streamIdsFor: () => ['t1:7'],
            isStreamHiddenForDevice: () => false,
            isStreamSupported: () => true,
            renderStreams() { streamsRenderedCount++; },
            persistRoute() {}, syncHash() {}
        };
        const epPlayer = {
            _gen: 1, _genLive: g => g === epPlayer._gen,
            currentUrl: 'https://x.invalid/ep6.mp4', currentLabel: 'Test Anime · Episode 6',
            _escLabel: s => String(s), closeEpisodes() {}, _showMsg() {}, _wakeTopBar() {},
            async open(url, label, streamObj) { this._gen++; this.currentUrl = url; this.currentLabel = label; this._streamObj = streamObj; }
        };
        const epDoc = { getElementById: id => id === 'gpSrcBack' ? srcBack : null };
        new Function('Player', 'App', 'Storage', 'Addons', 'document', read('panels-sources') + '\n' + read('transport'))(
            epPlayer, epApp,
            { getAddons: () => [{ uid: 'a1', name: 'AddonA', enabled: true, resources: ['stream'], types: ['series'] }] },
            { getStreams: async () => [{ url: 'https://x.invalid/ep7.mp4', name: 'AddonA\n1080p' }] },
            epDoc
        );
        epPlayer.openSources();
        const ep6Html = srcBack.innerHTML;
        await epPlayer.jumpEpisode(7);
        epPlayer.openSources();
        const ep7Html = srcBack.innerHTML;
        check(
            ep6Html.includes('Sources · Episode 6') &&
            ep7Html.includes('Sources · Episode 7') &&
            !ep7Html.includes('Episode 6') &&
            streamsRenderedCount === 1,
            'Sources popup heading and Streams state update cleanly from Episode 6 to Episode 7 after jumpEpisode'
        );
    }

    // startup.playStartSkipReason stays unset after played + mid-playback user pause
    {
        const diagSaved = {};
        const diagStore = {
            getItem: k => Object.prototype.hasOwnProperty.call(diagSaved, k) ? diagSaved[k] : null,
            setItem: (k, v) => { diagSaved[k] = String(v); },
            removeItem: k => { delete diagSaved[k]; }
        };
        const fakeEng = {
            status: 6, ganimePlayRecovery: {}, ganimeDiagnosticSnapshot: () => ({ io: {} }),
            ganimeUpdatePlayIntent() {}, ganimeRecordHealthyPlay() {}, isMSE: () => true, isSuspended: () => false,
            getDuration: () => 120000, getStreams: () => [], getSelectedSubtitleStreamId: () => -1, getStats: () => ({}),
            setVolume() {}, setPlaybackRate() {}, setSubtitleEnable() {},
            on(n, f) { (this._ev = this._ev || {})[n] = f; },
            load: async () => {},
            play: async () => { fakeEng._ev.played?.(); },
            pause: async () => { fakeEng.ganimePlayRecovery.playSkipReason = 'user-paused'; fakeEng._ev.paused?.(); }
        };
        const diagEnv = new Function('window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'customElements', 'Event',
            openCode.slice(0, openCode.indexOf('// Player feature module')) +
            '\nreturn { GAnimeAVPlayer, ganimeDiagReport, ganimeDiagClear };')(
            { matchMedia: () => ({ matches: false }), location: { search: '' } },
            { createElement: () => ({ style: {}, inert: false, appendChild() {} }), getElementById: () => null },
            { userAgent: 'Chrome' },
            diagStore,
            class { constructor() { this.style = {}; this._ev = {}; } dispatchEvent(e) { (this._ev[e.type] || []).forEach(fn => fn()); } addEventListener(t, f) { (this._ev[t] = this._ev[t] || []).push(f); } getAttribute() { return 'https://x.invalid/v.mp4'; } appendChild() {} querySelectorAll() { return []; } },
            { get: () => true, define() {} },
            class { constructor(t) { this.type = t; } }
        );
        diagEnv.ganimeDiagClear();
        const dMp = new diagEnv.GAnimeAVPlayer();
        dMp.engine = fakeEng;
        dMp._loading = Promise.resolve();
        dMp._openTimeoutMs = 200;
        dMp._phase = 'Playback';
        dMp.enqueue = fn => Promise.resolve().then(() => fn(fakeEng));
        dMp.watchPlayback = () => {};
        dMp.addSubtitles = () => {};
        dMp._diagSample('loaded');
        fakeEng.on('played', () => {
            dMp._playStartSettled = true;
            dMp._diagSample('played');
            dMp._started = true;
            dMp.paused = false;
        });
        await dMp.play();
        fakeEng.ganimePlayRecovery.playSkipReason = 'user-paused';
        await dMp.pause();
        dMp._diagSample('sample');
        const rep = diagEnv.ganimeDiagReport();
        check(
            dMp._playStartSettled === true &&
            rep.sessions.length === 1 &&
            rep.sessions[0].startup.playStartSkipReason == null,
            'startup.playStartSkipReason remains unset after played + mid-playback pause'
        );
    }

    // v67 (p2ui5): Android Brave touch tap-disappear fix, listener dedupe, mouse wake, __gpHudTrace cap, iPadOS FS & non-overlapping popups
    {
        const makeCls = (initial = []) => {
            const set = new Set(initial);
            return {
                contains: c => set.has(c),
                add: (...cs) => cs.forEach(c => set.add(c)),
                remove: (...cs) => cs.forEach(c => set.delete(c)),
                toggle: (c, on) => on === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (on ? set.add(c) : set.delete(c), !!on)
            };
        };
        const makeEl = (initial = []) => {
            const ev = {};
            const el = {
                classList: makeCls(initial),
                style: { setProperty() {}, removeProperty() {} },
                dataset: {},
                innerHTML: '',
                textContent: '',
                closest: () => null,
                querySelector: () => topEl,
                querySelectorAll: () => [],
                getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
                addEventListener(type, fn, opts) {
                    const arr = ev[type] = ev[type] || [];
                    arr.push({ fn, capture: !!(opts === true || opts?.capture), signal: opts?.signal || null });
                },
                removeEventListener(type, fn) {
                    if (!ev[type]) return;
                    ev[type] = ev[type].filter(x => x.fn !== fn);
                },
                emit(type, payload = {}) {
                    const list = (ev[type] || []).slice();
                    list.forEach(({ fn, signal }) => { if (!signal?.aborted) fn({ type, stopPropagation() {}, preventDefault() {}, ...payload }); });
                }
            };
            return el;
        };
        const topEl = makeEl();
        const ovEl = makeEl(['gp-controls-idle']);
        const gestEl = makeEl();
        const seekEl = makeEl();
        let nowMs = 10000;
        const timers = [];
        let nextTid = 1;
        const fakeDate = Object.assign(function() { return nowMs; }, { now: () => nowMs });
        const fakeSetTimeout = (fn, ms) => {
            const id = nextTid++;
            timers.push({ id, fn, at: nowMs + (ms || 0), cleared: false });
            return id;
        };
        const fakeClearTimeout = id => {
            const t = timers.find(x => x.id === id);
            if (t) t.cleared = true;
        };
        const flushTimers = toMs => {
            nowMs = Math.max(nowMs, toMs);
            let progressed = true;
            while (progressed) {
                progressed = false;
                timers.sort((a, b) => a.at - b.at);
                for (const t of timers) {
                    if (!t.cleared && t.at <= nowMs) {
                        t.cleared = true;
                        progressed = true;
                        t.fn();
                        break;
                    }
                }
            }
        };
        const g = { addEventListener() {}, removeEventListener() {} };
        const doc = {
            fullscreenElement: null,
            webkitFullscreenElement: null,
            documentElement: makeEl(),
            head: { appendChild(s) { doc._css = s.textContent; } },
            getElementById: id => id === 'playerOverlay' ? ovEl : id === 'gpGestureLayer' ? gestEl : id === 'gpSeekWrap' ? seekEl : id === 'playerMsg' ? null : id === 'gaDialogBackdrop' ? null : null,
            createElement: () => makeEl(),
            addEventListener() {}, removeEventListener() {}
        };
        const hudCalls = [];
        const fakePlus = { showHud(text, side) { hudCalls.push({ text, side }); } };
        let curUA = 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36';
        const p = {
            _settings: () => ({ doubleTapSeek: true, autoFullscreen: true, seekInterval: 5 }),
            _escLabel: s => String(s),
            _syncViewportLayout() {}, _syncGlassControls() {}, _bindViewportListeners() {}, _bindPiPListeners() {},
            _showMsg(m) { hudCalls.push({ msg: m }); },
            movi: {
                _started: true, paused: false, duration: 120, currentTime: 10, volume: 1, playbackRate: 1,
                requests: new AbortController(),
                _isSeekBlocked: () => false, _blockSeekIfUnsupported: () => false,
                engine: { isMSE: () => true, isSuspended: () => false }
            }
        };
        const setupFn = new Function(
            'Player', 'PlayerPlus', 'document', 'window', 'globalThis', 'navigator', 'Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'localStorage', 'App', 'Storage',
            read('styles-controls') + '\n' + read('transport')
        );
        setupFn(
            p, fakePlus, doc, g, g, { get userAgent() { return curUA; }, platform: '', maxTouchPoints: 5 },
            fakeDate, fakeSetTimeout, fakeClearTimeout, () => 1, () => {},
            { getItem: () => null, setItem() {} },
            { streamsState: {}, titleById: () => null }, { getActiveProfileId: () => 'p1', resumePositions: () => ({}) }
        );
        p.ensureStyles();
        // Wire _moveHandler and _touchTrackHandler matching Player.open()
        const touchTrack = ev => { if (ev?.type === 'touchstart' || (ev?.pointerType && ev.pointerType !== 'mouse')) p._lastNonMouseAt = nowMs; };
        ovEl.addEventListener('pointerdown', touchTrack, { capture: true });
        ovEl.addEventListener('touchstart', touchTrack, { capture: true });
        let lx = -1, ly = -1;
        const moveH = ev => {
            if (ev?.type === 'pointermove' && ev.pointerType && ev.pointerType !== 'mouse') return;
            if (nowMs - (p._lastNonMouseAt || 0) < 800) return;
            if (nowMs - (p._lastHudToggleAt || 0) < 400) return;
            if (ev.clientX === lx && ev.clientY === ly) return;
            lx = ev.clientX; ly = ev.clientY;
            p._wakeTopBar(false, 'wake:mouse');
        };
        ovEl.addEventListener('mousemove', moveH);
        ovEl.addEventListener('pointermove', moveH);
        p._bindGlassControls(p.movi);

        // 1. Hidden HUD -> touch pointerdown -> 2px touch pointermove -> synthetic mousemove -> pointerup -> synthetic click -> stays visible then hides at 5000ms
        ovEl.emit('pointerdown', { pointerType: 'touch', clientX: 60, clientY: 120, pointerId: 1, target: gestEl });
        gestEl.emit('pointerdown', { pointerType: 'touch', clientX: 60, clientY: 120, pointerId: 1, target: gestEl });
        nowMs += 20;
        gestEl.emit('pointermove', { pointerType: 'touch', clientX: 62, clientY: 121, pointerId: 1, target: gestEl });
        ovEl.emit('pointermove', { pointerType: 'touch', clientX: 62, clientY: 121, target: gestEl });
        nowMs += 15;
        ovEl.emit('mousemove', { clientX: 62, clientY: 121, target: gestEl });
        gestEl.emit('pointerup', { pointerType: 'touch', clientX: 62, clientY: 121, pointerId: 1, target: gestEl });
        nowMs += 15;
        ovEl.emit('click', { clientX: 62, clientY: 121, target: gestEl });
        flushTimers(nowMs + 250);
        check(!ovEl.classList.contains('gp-controls-idle'), 'touch tap on left edge shows HUD and ignores synthetic mousemove jitter');
        const showAt = nowMs;
        flushTimers(showAt + 4900);
        check(!ovEl.classList.contains('gp-controls-idle'), 'touch-revealed HUD remains visible before 5000ms');
        flushTimers(showAt + 5200);
        check(ovEl.classList.contains('gp-controls-idle'), 'touch-revealed HUD auto-hides after 5000ms');

        // 2. Repeated _bindGlassControls() (3x) -> single tap toggles state once (no duplicate listeners)
        p._bindGlassControls(p.movi);
        p._bindGlassControls(p.movi);
        p._bindGlassControls(p.movi);
        nowMs += 1000;
        ovEl.emit('pointerdown', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 2, target: gestEl });
        gestEl.emit('pointerdown', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 2, target: gestEl });
        nowMs += 15;
        gestEl.emit('pointerup', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 2, target: gestEl });
        check(!ovEl.classList.contains('gp-controls-idle'), 'repeated _bindGlassControls() does not double-toggle HUD on single tap');

        // 3. Visible HUD -> single touch tap on blank video -> hides cleanly and ignores trailing synthetic mousemove
        nowMs += 500;
        ovEl.emit('pointerdown', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 3, target: gestEl });
        gestEl.emit('pointerdown', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 3, target: gestEl });
        nowMs += 15;
        gestEl.emit('pointerup', { pointerType: 'touch', clientX: 200, clientY: 150, pointerId: 3, target: gestEl });
        nowMs += 40;
        ovEl.emit('mousemove', { clientX: 200, clientY: 150, target: gestEl });
        nowMs += 400;
        ovEl.emit('mousemove', { clientX: 201, clientY: 150, target: gestEl });
        check(ovEl.classList.contains('gp-controls-idle'), 'visible HUD hides cleanly on touch tap and ignores trailing synthetic mousemove');

        // 4. Desktop mouse pointermove / mousemove still wakes HUD and auto-hides after 5000ms
        nowMs += 1200;
        ovEl.emit('pointermove', { pointerType: 'mouse', clientX: 120, clientY: 180, target: gestEl });
        check(!ovEl.classList.contains('gp-controls-idle'), 'desktop pointerType=mouse wakes hidden HUD');
        flushTimers(nowMs + 5050);
        check(ovEl.classList.contains('gp-controls-idle'), 'desktop mouse-woken HUD auto-hides after 5000ms');
        nowMs += 200;
        ovEl.emit('mousemove', { clientX: 260, clientY: 190, target: gestEl });
        check(!ovEl.classList.contains('gp-controls-idle'), 'desktop mousemove wakes hidden HUD');
        flushTimers(nowMs + 5050);
        check(ovEl.classList.contains('gp-controls-idle'), 'desktop mousemove-woken HUD auto-hides after 5000ms');

        // 5. __gpHudTrace caps cleanly at 8 entries
        for (let i = 0; i < 12; i++) p._traceHud('wake:mouse', 'burst-' + i);
        check(Array.isArray(g.__gpHudTrace) && g.__gpHudTrace.length === 8 && g.__gpHudTrace[0].src === 'burst-4' && g.__gpHudTrace[7].src === 'burst-11',
            '__gpHudTrace ring buffer caps cleanly at 8 entries');

        // 6. iPadOS Safari: gp-ios-el-fs clears .gp-top-left and cleans up on exit; side-aligned seek HUD; no auto-FS on iOS; audio prompt guards & CSS
        curUA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
        doc.webkitFullscreenElement = ovEl;
        p._syncIosElFs();
        check(ovEl.classList.contains('gp-ios-el-fs'), 'iPadOS element fullscreen applies gp-ios-el-fs');
        doc.webkitFullscreenElement = null;
        p._syncIosElFs();
        check(!ovEl.classList.contains('gp-ios-el-fs'), 'exiting iPadOS element fullscreen clears gp-ios-el-fs');
        hudCalls.length = 0;
        p.seekBy(5);
        p.seekBy(-5);
        check(
            hudCalls.length === 2 && hudCalls[0].side === 'right' && hudCalls[1].side === 'left' && !hudCalls.some(c => c.msg),
            'seekBy routes +5s/-5s to left/right HUD instead of lower-center #playerMsg'
        );
        check(
            doc._css.includes('.gp-start.gp-start-audio') &&
            !doc._css.includes('padding-left: 112px') &&
            !doc._css.includes('padding-left: 104px') &&
            doc._css.includes('#playerOverlay.gp-ios-el-fs #gpPipBtn') &&
            doc._css.includes('#playerOverlay.gp-ios-el-fs #gpFsBtn') &&
            doc._css.includes('@media (hover: none) and (pointer: coarse)') &&
            doc._css.includes('#gpHelpBtn'),
            'CSS reverts top-left shift, hides duplicate PiP and Exit pills in iPadOS FS, keeps top audio pill and coarse-pointer help hide'
        );

        // open.js checks: iPadOS synchronous element FS re-enabled, no auto iOS hint, running AudioContext / unmuted MSE skip Tap to enable audio
        check(
            openCode.includes('settings.autoFullscreen !== false && !document.fullscreenElement && !document.webkitFullscreenElement') &&
            !openCode.includes('this._maybeShowIosHint();'),
            'Player.open re-enables synchronous element fullscreen on iPadOS and skips iOS hint popup'
        );
        const aCtxEnv = new Function('window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'customElements', 'Event',
            openCode.slice(0, openCode.indexOf('// Player feature module')) +
            '\nreturn { GAnimeAVPlayer, ganimeDiagReport, ganimeDiagClear, ganimeParseSeason };')(
            { matchMedia: () => ({ matches: false }), location: { search: '' } },
            { createElement: () => makeEl(), getElementById: () => null },
            { userAgent: curUA },
            { getItem: () => null, setItem() {}, removeItem() {} },
            class { constructor() { this.style = {}; this._ev = {}; } appendChild() {} querySelector() { return null; } querySelectorAll() { return []; } },
            { get: () => true, define() {} },
            class { constructor(t) { this.type = t; } }
        );
        const aMp = new aCtxEnv.GAnimeAVPlayer();
        aMp.engine = {
            constructor: class Eng { static audioContext = { state: 'running' }; },
            isMSE: () => true, isSuspended: () => false,
            video: { muted: false, paused: false },
            ganimeDiagnosticSnapshot: () => ({ audioState: 'running' })
        };
        aMp._resumeRequested = true;
        check(aMp._needsAudioResumePrompt(aMp.engine) === false, 'unmuted playing native-mse does not show Tap to enable audio');
        aMp.engine.video.muted = true;
        check(aMp._needsAudioResumePrompt(aMp.engine) === true, 'muted fallback native-mse with resume request still shows Tap to enable audio');
        aMp.engine.isMSE = () => false;
        aMp.engine.isSuspended = () => true;
        aMp.engine.constructor = class Eng2 {};
        check(aMp._needsAudioResumePrompt(aMp.engine) === false, 'non-MSE with audioState running skips Tap to enable audio');
        aMp.engine.ganimeDiagnosticSnapshot = () => ({ audioState: 'suspended' });
        check(aMp._needsAudioResumePrompt(aMp.engine) === true, 'non-MSE suspended AudioContext shows Tap to enable audio');
        aMp.promptResume();
        check(aMp._tapButton?.className === 'gp-start gp-start-audio' && aMp._tapButton?._tapKind === 'audio', 'audio resume button uses non-center gp-start-audio style');
        const diagWithTrace = aCtxEnv.ganimeDiagReport();
        check(Array.isArray(diagWithTrace.hudTrace) && diagWithTrace.build === 'p2ui7', 'ganimeDiagReport reports p2ui7 and hudTrace array');
    }

    // v68 (p2ui6): iPadOS YouTube-like FS launch/close, icon-only #gpFsBtn, retry primed audio/video preservation, audio diag fields & season parser
    {
        // 1. iPadOS element FS launch synchronous (and safe if rejected); native X exit closes player, #gpFsBtn exit keeps player inline
        const makeCls = (initial = []) => {
            const set = new Set(initial);
            return {
                contains: c => set.has(c),
                add: (...cs) => cs.forEach(c => set.add(c)),
                remove: (...cs) => cs.forEach(c => set.delete(c)),
                toggle: (c, on) => on === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (on ? set.add(c) : set.delete(c), !!on)
            };
        };
        const fsEv = {};
        let closeCalls = 0;
        let reqFsCalls = 0;
        const fsBtn = {
            innerHTML: '', title: '', hidden: false,
            attrs: {},
            setAttribute(k, v) { this.attrs[k] = v; }
        };
        const fsOv = {
            classList: makeCls(),
            style: { setProperty() {}, removeProperty() {} },
            webkitRequestFullscreen() { reqFsCalls++; return Promise.reject(new Error('denied')); }
        };
        const fsDoc = {
            fullscreenElement: null,
            webkitFullscreenElement: null,
            documentElement: { classList: makeCls() },
            getElementById: id => id === 'playerOverlay' ? fsOv : id === 'gpFsBtn' ? fsBtn : null,
            addEventListener(type, fn) { (fsEv[type] = fsEv[type] || []).push(fn); }
        };
        const fsWin = { addEventListener() {}, removeEventListener() {} };
        const fsPlayer = {
            currentUrl: 'https://x.invalid/ep.mp4',
            _settings: () => ({ autoFullscreen: true }),
            _escLabel: s => String(s),
            _syncTitleMarquee() {},
            close() { closeCalls++; this.currentUrl = ''; }
        };
        new Function('Player', 'document', 'window', 'navigator', 'setTimeout', 'clearTimeout', 'localStorage', read('styles-controls'))(
            fsPlayer, fsDoc, fsWin,
            { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1', platform: 'MacIntel', maxTouchPoints: 5 },
            fn => { return 1; }, () => {}, { getItem: () => null, setItem() {} }
        );
        await fsPlayer._enterFullscreen();
        check(reqFsCalls === 1, 'iPadOS _enterFullscreen invokes webkitRequestFullscreen synchronously without throwing on rejection');

        // Icon-only #gpFsBtn & hidden on iOS when FS active
        fsDoc.webkitFullscreenElement = fsOv;
        fsPlayer._syncIosElFs();
        fsPlayer._syncFsBtn();
        check(
            fsBtn.hidden === true &&
            !fsBtn.innerHTML.includes('Exit') &&
            !fsBtn.innerHTML.includes('Full') &&
            fsBtn.attrs['aria-label'] === 'Exit fullscreen',
            'iPadOS hides #gpFsBtn in FS and renders icon-only label without Exit text'
        );

        // Safari native X exit closes player back to Sources
        fsPlayer._bindViewportListeners({ requests: new AbortController() });
        fsDoc.webkitFullscreenElement = null;
        (fsEv.webkitfullscreenchange || []).forEach(fn => fn());
        check(closeCalls === 1, 'exiting element fullscreen via Safari native X calls Player.close()');

        // Explicit #gpFsBtn exit leaves player open inline
        fsPlayer.currentUrl = 'https://x.invalid/ep2.mp4';
        fsDoc.webkitFullscreenElement = fsOv;
        (fsEv.webkitfullscreenchange || []).forEach(fn => fn());
        fsDoc.webkitFullscreenElement = null;
        await fsPlayer._exitFullscreen({ fromFsBtn: true });
        (fsEv.webkitfullscreenchange || []).forEach(fn => fn());
        check(closeCalls === 1 && fsPlayer.currentUrl === 'https://x.invalid/ep2.mp4', 'exiting fullscreen via #gpFsBtn keeps player open inline');

        // 2. Internal 1x auto-retry preserves _primedAudioCtx and _primedVideo; final close() disposes them; audioSession fails safely & diag fields populate
        let ctxClosed = 0, ctxResumed = 0, silentStarted = 0;
        const fakeCtx = {
            state: 'suspended',
            destination: {},
            resume() { ctxResumed++; this.state = 'running'; return Promise.resolve(); },
            close() { ctxClosed++; this.state = 'closed'; return Promise.resolve(); },
            createBuffer: () => ({}),
            createBufferSource() { return { connect() {}, start() { silentStarted++; } }; }
        };
        const primedV = { playsInline: false, muted: false, paused: false, setAttribute() {}, load() {}, pause() {}, removeAttribute() {} };
        const tdStore = {};
        const tdPlayer = {
            _gen: 1, _claimGen() { return ++this._gen; }, _genLive: g => g === tdPlayer._gen,
            _stopBufSpeedSampler() {}, _setPseudoFs() {}, _unlockOrientation() {}, _restoreLayout() {},
            _primedAudioCtx: fakeCtx, _primedVideo: primedV,
            movi: { _preservePrimedMedia: false, remove() { this.removed = true; } }
        };
        const tdDoc = { fullscreenElement: null, webkitFullscreenElement: null, getElementById: () => null, removeEventListener() {} };
        new Function('Player', 'document', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'setTimeout', read('teardown'))(tdPlayer, tdDoc, () => {}, () => {}, () => {}, () => 1);
        // Auto-retry teardown preserves primed media
        tdPlayer.destroyInstance({ preservePrimedMedia: true });
        check(
            tdPlayer._primedAudioCtx === fakeCtx &&
            tdPlayer._primedVideo === primedV &&
            ctxClosed === 0 &&
            tdPlayer.movi === null,
            'destroyInstance({ preservePrimedMedia: true }) keeps _primedAudioCtx and _primedVideo alive across auto-retry'
        );
        // Final close() disposes primed media
        tdPlayer.close();
        check(tdPlayer._primedAudioCtx === null && tdPlayer._primedVideo === null && ctxClosed === 1, 'final Player.close() closes _primedAudioCtx and clears _primedVideo');

        // Silent 1-sample buffer unlock + audioSession safe failure + startup diag fields
        const saved = {};
        const uEnv = new Function('window', 'document', 'navigator', 'localStorage', 'Player', 'HTMLElement', 'customElements', 'Event',
            openCode.slice(0, openCode.indexOf('// Player feature module')) +
            '\nreturn { GAnimeAVPlayer, ganimeDiagReport, ganimeDiagClear, ganimeParseSeason };')(
            { matchMedia: () => ({ matches: false }), location: { search: '' }, AudioContext: class { constructor() { return fakeCtx; } } },
            { createElement: () => ({ playsInline: false, muted: false, style: {}, setAttribute() {}, load() {}, appendChild() {} }), getElementById: () => null },
            { userAgent: 'iPad', get audioSession() { throw new Error('unsupported'); } },
            { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = String(v); }, removeItem: k => { delete saved[k]; } },
            tdPlayer,
            class { constructor() { this.style = {}; this._ev = {}; } appendChild() {} querySelector() { return null; } querySelectorAll() { return []; } },
            { get: () => true, define() {} },
            class { constructor(t) { this.type = t; } }
        );
        uEnv.ganimeDiagClear();
        fakeCtx.state = 'suspended';
        fakeCtx._gaSilentPrimed = false;
        const uMp = new uEnv.GAnimeAVPlayer();
        uMp._retryMeta = { autoRetryAttempt: 1, autoRetryReason: 'transient-timeout' };
        uMp._primedReusedOnRetry = true;
        class EngBase { static audioContext = fakeCtx; }
        uMp.engine = {
            constructor: class Eng3 extends EngBase {},
            isMSE: () => true, isSuspended: () => false,
            video: { muted: false, paused: false },
            getStreams: () => [], getStats: () => ({}),
            ganimeDiagnosticSnapshot: () => ({ audioState: 'running', io: {} })
        };
        uMp._unlockAudioFromGesture();
        check(
            tdPlayer._audioSessionSet === false &&
            silentStarted === 1 &&
            ctxResumed === 1 &&
            fakeCtx.state === 'running',
            '_unlockAudioFromGesture handles unsupported audioSession safely, resumes AudioContext, and plays 1-sample silent buffer'
        );
        uMp._diagEvent('open', { audioCtxStateAtOpen: 'running', audioSessionSet: false, primedReusedOnRetry: true });
        uMp._diagSample('loaded');
        uMp._diagSample('played');
        const uRep = uEnv.ganimeDiagReport();
        const stDiag = uRep.sessions[0]?.startup || {};
        check(
            stDiag.audioCtxStateAtOpen === 'running' &&
            stDiag.audioCtxStateAtLoaded === 'running' &&
            stDiag.audioCtxStateAtPlay === 'running' &&
            stDiag.videoMutedAtPlay === false &&
            stDiag.audioSessionSet === false &&
            stDiag.primedReusedOnRetry === true,
            'startup diagnostics populate audioCtxStateAtOpen/Loaded/Play, videoMutedAtPlay, audioSessionSet, and primedReusedOnRetry'
        );

        // 3. Season label parser fixes hardcoded S1 · E{ep}
        check(
            uEnv.ganimeParseSeason({ title: 'Black Clover Season 2' }, null, 'Black Clover Season 2 · Episode 7') === 2 &&
            uEnv.ganimeParseSeason({ title: 'Attack on Titan 3rd Season' }, null, '') === 3 &&
            uEnv.ganimeParseSeason({ title: 'Jujutsu Kaisen' }, { name: 'Torrentio\nS02E05 1080p' }, '') === 2 &&
            uEnv.ganimeParseSeason({ title: 'Demon Slayer' }, null, 'Demon Slayer · Episode 1') === 1,
            'ganimeParseSeason extracts Season 2 / 3rd Season / S02E05 and falls back to 1 when absent'
        );

        // v69 (p2ui7): Subtitle lift above bottom controls when visible and reset when idle/locked
        let subCss = '';
        const subDoc = {
            getElementById: () => null,
            createElement: () => ({}),
            head: { appendChild(el) { subCss = el.textContent; } }
        };
        const subP = {};
        new Function('Player', 'document', read('styles-controls'))(subP, subDoc);
        subP.ensureStyles();
        check(
            subCss.includes('--gp-bottom-ctrl-h: calc(var(--gp-pad-bot) + 78px)') &&
            subCss.includes('--gp-sub-lift: min(var(--gp-bottom-ctrl-h), 24dvh)') &&
            subCss.includes('#playerOverlay.gp-controls-idle,\n            #playerOverlay.gp-locked {\n                --gp-sub-lift: 0px;') &&
            subCss.includes('#playerOverlay:not(.gp-controls-idle):not(.gp-locked) .ASS-box .ASS-dialogue[style*="--ass-align-v: 100%"]') &&
            subCss.includes('#playerOverlay.gp-controls-idle .ASS-box .ASS-dialogue[style*="--ass-align-v: 100%"]') &&
            subCss.includes('#playerOverlay:not(.gp-controls-idle):not(.gp-locked) video::-webkit-media-text-track-container') &&
            subCss.includes('#playerOverlay.gp-controls-idle video::-webkit-media-text-track-container') &&
            subCss.includes('#playerOverlay .ASS-box .ASS-dialogue, #playerOverlay video::-webkit-media-text-track-container { transition: none !important; }'),
            'subtitle lift applies above bottom controls under :not(.gp-controls-idle) and resets cleanly under .gp-controls-idle/.gp-locked'
        );
    }

    console.log(count, 'checks passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
