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
        seek(ms) { this.currentTime = ms; log.push('seek'); }
        isDash() { return !!this.dash; }
        isHls() { return false; }
        getAudioList() { return {list:[{lang:'en'}, {lang:'ja'}], selectedIndex:0}; }
        getStreams() { return [{id:42, codecpar:{codecType:3}, metadata:{language:'eng'}}]; }
        getSelectedSubtitleStreamId() { return 42; }
        selectAudio(id) { this.audio = id; }
        setSubtitleEnable(value) { this.subtitles = value; }
        destroy() { log.push('destroy'); }
        static stopPipelines() { log.push('stop'); }
    }
    class El {
        constructor() { this.style = {}; this.events = {}; this.children = []; }
        appendChild(child) { this.children.push(child); }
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
    const Adapter = build(Player, El, {createElement:() => new El(), getElementById:() => null},
        {get:() => true}, class { observe() {} disconnect() {} }, () => 1, () => {},
        class { abort() { this.aborted = true; } }, class { constructor(type) { this.type = type; } },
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
        '\nreturn { ganimeShouldUseMSE, ganimeStreamMeta, ganimeVttToSrt, GAnimeAVPlayer };')({}, {userAgent:'Chrome'}, El, {get:() => true}, Player);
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
    mpUrl.remove();
    console.log(count, 'checks passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
