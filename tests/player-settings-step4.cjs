'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(String(k), String(v)); },
        removeItem: (k) => { map.delete(k); },
        key: (i) => Array.from(map.keys())[i] || null,
        get length() { return map.size; },
        clear: () => { map.clear(); },
        _dump: () => Object.fromEntries(map.entries())
    };
}

function makeSandbox(opts = {}) {
    const localStorage = createMockStorage();
    const headChildren = [];
    const elements = {};
    const aniskipBtn = { id: 'aniskipBtn', style: { display: '' }, textContent: '', onclick: null };
    elements.aniskipBtn = aniskipBtn;

    const documentObj = {
        readyState: 'complete',
        hidden: false,
        visibilityState: 'visible',
        documentElement: { style: { setProperty() {}, removeProperty() {} } },
        body: { classList: { toggle() {}, add() {}, remove() {} }, dataset: {} },
        head: { appendChild(el) { headChildren.push(el); if (el.id) elements[el.id] = el; } },
        createElement(tag) {
            const el = {
                tagName: tag.toUpperCase(),
                id: '',
                textContent: '',
                attrs: {},
                setAttribute(k, v) { this.attrs[k] = String(v); },
                getAttribute(k) { return this.attrs[k]; }
            };
            return el;
        },
        getElementById: (id) => elements[id] || null,
        addEventListener() {}
    };
    const windowObj = {
        localStorage,
        addEventListener() {},
        dispatchEvent() {},
        AudioContext: undefined,
        webkitAudioContext: undefined
    };
    const ctx = {
        console,
        Date,
        Math,
        JSON,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Set,
        Map,
        RegExp,
        Error,
        Promise,
        URL,
        URLSearchParams,
        encodeURIComponent,
        decodeURIComponent,
        parseInt,
        parseFloat,
        isFinite,
        isNaN,
        setTimeout,
        clearTimeout,
        AbortController,
        localStorage,
        window: windowObj,
        document: documentObj,
        navigator: Object.assign({ onLine: true, language: 'en-US' }, opts.navigator || {}),
        fetch: opts.fetch || (async () => { throw new Error('unexpected fetch'); }),
        Player: {
            _gen: 1,
            _genLive: (g) => g === 1,
            _settings() { return ctx.Storage.getSettings(); },
            _langName: (c) => ({ en: 'English', eng: 'English', ja: 'Japanese', jpn: 'Japanese', hi: 'Hindi', hin: 'Hindi', es: 'Spanish', spa: 'Spanish' }[String(c || '').toLowerCase()] || c || 'Unknown'),
            _langCode: (c) => String(c || '').slice(0, 2).toLowerCase(),
            _showMsg() {},
            _moviVideo: () => null,
            _appliedAudio: null,
            _appliedSub: undefined,
            movi: null
        },
        App: {
            esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
            marked: [],
            markWatchedEp(tid, ep) { this.marked.push({ tid, ep }); return true; },
            applyTheme() {},
            renderContinueWatching() {},
            renderHero() {},
            homeStopHero() {},
            renderCollections() {},
            renderRails() {},
            titleMeta: (t) => (t ? { title: t.title, total: t.eps || 0, duration: t.duration || null } : null),
            resolveAddonIds: async () => ({ tt: 'tt1', kitsu: null, anilist: 1, mal: 1 }),
            streamIdsFor: () => ['tt1:1:1']
        },
        Tracker: {
            getProviderSummary: () => ({ needsAuth: 1, providerNeedsAuth: false, authReason: '', pausedUntil: 0, pauseReason: '', failedPermanent: 0, failedItems: [], heldMismatch: 0 })
        },
        Sync: {
            getLast: () => ({ at: Date.now(), status: 'synced', detail: 'ok' }),
            getPayloadSizeBytes: () => 42000
        }
    };
    const context = vm.createContext(ctx);
    vm.runInContext(read('js/config.js') + '\nthis.Config = Config;', context, { filename: 'js/config.js' });
    vm.runInContext(read('js/storage.js') + '\nthis.Storage = Storage;', context, { filename: 'js/storage.js' });
    if (opts.realSync) {
        vm.runInContext(read('js/firestore.js') + '\nthis.Sync = Sync;', context, { filename: 'js/firestore.js' });
    }
    vm.runInContext(read('js/player-plus.js') + '\nthis.PlayerPlus = PlayerPlus;', context, { filename: 'js/player-plus.js' });
    vm.runInContext(read('js/player/progress.js'), context, { filename: 'js/player/progress.js' });
    vm.runInContext(read('js/player/tracks.js'), context, { filename: 'js/player/tracks.js' });
    vm.runInContext(read('js/player/subtitles.js'), context, { filename: 'js/player/subtitles.js' });
    vm.runInContext(read('js/app/theme-dialogs.js'), context, { filename: 'js/app/theme-dialogs.js' });
    vm.runInContext(read('js/app/settings.js'), context, { filename: 'js/app/settings.js' });

    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', email: 'u1@example.com', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 999999 });
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true, updatedAt: Date.now() }]);
    ctx.Storage.setActiveProfileId('p1');
    return { ctx, localStorage, elements, aniskipBtn };
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('watchedThreshold clamps safely (50-100, default 85) and drives progress.js & open.js consistently', () => {
    const { ctx } = makeSandbox();
    // Unset / invalid fall back to 85
    assert.strictEqual(ctx.Storage.getWatchedThreshold({}), 85);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 'bad' }), 85);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 0 }), 85);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: -10 }), 85);
    // Clamping bounds
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 20 }), 50);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 150 }), 100);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 70 }), 70);
    assert.strictEqual(ctx.Storage.getWatchedThreshold({ watchedThreshold: 95 }), 95);

    // Custom 70% threshold marks at 700/1000
    ctx.Storage.updateSetting('watchedThreshold', 70);
    ctx.Player.movi = { currentTime: 705, duration: 1000, playbackRate: 1 };
    ctx.Player._playedBase = 700;
    ctx.Player._playedSecs = 0;
    ctx.Player._autoMarked = false;
    ctx.Player._lastTickCur = 704;
    ctx.App.marked = [];
    ctx.Player._onTimeUpdate({ id: 'a1', type: 'TV' }, 1, ctx.Storage.getSettings(), false, 1);
    assert.strictEqual(ctx.App.marked.length, 1, '70% custom threshold must auto-mark at 705/1000');

    // Custom 95% threshold does NOT mark at 860/1000, DOES mark at 955/1000
    ctx.Storage.updateSetting('watchedThreshold', 95);
    ctx.Player.movi = { currentTime: 860, duration: 1000, playbackRate: 1 };
    ctx.Player._playedBase = 860;
    ctx.Player._autoMarked = false;
    ctx.Player._lastTickCur = 859;
    ctx.App.marked = [];
    ctx.Player._onTimeUpdate({ id: 'a1', type: 'TV' }, 2, ctx.Storage.getSettings(), false, 1);
    assert.strictEqual(ctx.App.marked.length, 0, '95% threshold must not mark at 86%');
    ctx.Player.movi.currentTime = 955;
    ctx.Player._playedBase = 955;
    ctx.Player._lastTickCur = 954;
    ctx.Player._onTimeUpdate({ id: 'a1', type: 'TV' }, 2, ctx.Storage.getSettings(), false, 1);
    assert.strictEqual(ctx.App.marked.length, 1, '95% threshold must mark at 95.5%');

    // open.js has no hardcoded 0.85 resume clear and uses Storage.getWatchedThreshold + forwards mp.duration
    const openSrc = read('js/player/open.js');
    assert(!openSrc.includes('seconds >= mp.duration * 0.85'), 'hardcoded 0.85 must be removed from open.js');
    assert(openSrc.includes('Storage.getWatchedThreshold(curSettings)'));
    assert(openSrc.includes('Storage.saveResume(resumeMetaTitle, episode, seconds, mp.duration)'));
    assert(openSrc.includes('Storage.saveResume(resumeMetaTitle, episode, 0, mp.duration)'));
    assert(openSrc.includes('PlayerPlus.applySubtitleCSS?.()'));
});

test('canonical defaults & live wiring: preferredAudioLanguage, subtitleOffset, subtitleSize, swipeToSeek, aniskipEnabled, preferredLanguagesOnly, audio/sub live hooks', async () => {
    const { ctx, elements, aniskipBtn } = makeSandbox({
        navigator: { language: 'hi-IN' },
        fetch: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                subtitles: [
                    { url: 'https://sub.example/en.vtt', lang: 'eng' },
                    { url: 'https://sub.example/es.vtt', lang: 'spa' }
                ]
            })
        })
    });

    // Canonical defaults
    assert.strictEqual(ctx.Config.DEFAULT_SETTINGS.preferredAudioLanguage, 'Japanese');
    assert.strictEqual(ctx.Config.DEFAULT_SETTINGS.subtitleOffset, 0);

    // preferredAudioLanguage: default Japanese selects ja; explicit 'Device language' resolves navigator.language (hi-IN)
    const audioPicked = [];
    ctx.Player._applyAudioTrack = (tr) => { audioPicked.push(tr.lang); };
    ctx.Player._applySubtitleTrack = () => {};
    ctx.Player._autoSelectTracks({
        audio: [{ id: 1, lang: 'eng', name: 'English', active: true }, { id: 2, lang: 'jpn', name: 'Japanese', active: false }, { id: 3, lang: 'hin', name: 'Hindi', active: false }],
        subs: []
    });
    assert.deepStrictEqual(audioPicked, ['jpn']);
    audioPicked.length = 0;
    ctx.Storage.updateSetting('preferredAudioLanguage', 'Device language');
    ctx.Player._autoSelectTracks({
        audio: [{ id: 1, lang: 'eng', name: 'English', active: true }, { id: 2, lang: 'jpn', name: 'Japanese', active: false }, { id: 3, lang: 'hin', name: 'Hindi', active: false }],
        subs: []
    });
    assert.deepStrictEqual(audioPicked, ['hin']);

    // subtitleSize (10..36) & subtitleOffset (0..120) applied live via App.updateSetting -> PlayerPlus.applySubtitleCSS
    ctx.App.updateSetting('subtitleSize', 10);
    ctx.App.updateSetting('subtitleOffset', 48);
    const css = elements.gaSubPlusCSS.textContent;
    assert(css.includes('font-size: 10px !important;'), 'subtitleSize=10 must be honored');
    assert(css.includes('--ga-sub-offset: 48px;'), 'subtitleOffset CSS var wired');
    assert(css.includes('padding-bottom: 48px !important;'), 'ASS-box offset wired');
    assert(css.includes('margin-bottom: 48px !important;'), 'avplayer-ui-subtitle offset wired');

    // nightMode / volumeBoost live hook in App.updateSetting
    let audioApplied = 0;
    ctx.PlayerPlus.applyAudioSettings = () => { audioApplied++; };
    ctx.App.updateSetting('nightMode', 'Medium');
    ctx.App.updateSetting('volumeBoost', 150);
    assert.strictEqual(audioApplied, 2);

    // aniskipEnabled live toggle off immediately hides #aniskipBtn (even while paused) & blocks auto-skip
    ctx.Player._skipIntervals = [{ kind: 'op', type: 'Skip Intro', start: 10, end: 90 }];
    ctx.Player.movi = { currentTime: 20, duration: 1400, playbackRate: 1 };
    ctx.Storage.updateSetting('aniskipEnabled', true);
    ctx.Storage.updateSetting('aniskipAutoOp', true);
    ctx.Player._autoSkippedKeys = new Set();
    aniskipBtn.style.display = 'block';
    ctx.App.updateSetting('aniskipEnabled', false);
    assert.strictEqual(aniskipBtn.style.display, 'none', 'toggling aniskipEnabled off must hide button immediately even while paused');
    ctx.Player._onTimeUpdate({ id: 'a1', type: 'TV' }, 1, ctx.Storage.getSettings(), false, 1);
    assert.strictEqual(aniskipBtn.style.display, 'none');
    assert.strictEqual(ctx.Player.movi.currentTime, 20, 'disabled aniskipEnabled must not auto-skip');

    // swipeToSeek checked in styles-controls.js
    const scSrc = read('js/player/styles-controls.js');
    assert(scSrc.includes('this._settings().swipeToSeek !== false && Math.abs(dx) > Math.abs(dy) * 1.25'), 'swipeToSeek gate must be wired');

    // preferredLanguagesOnly filters BOTH _streamSubs AND appended track elements
    ctx.Storage.saveAddons([{ id: 'sub1', name: 'Sub', enabled: true, resources: ['subtitles'], types: ['anime'], manifestUrl: 'https://sub.example/manifest.json' }]);
    ctx.Storage.updateSetting('preferredSubtitleLanguage', 'English');
    ctx.Storage.updateSetting('preferredLanguagesOnly', true);
    const appended = [];
    ctx.Player.movi = {
        requests: { signal: { aborted: false, addEventListener() {}, removeEventListener() {} } },
        appendChild(el) { appended.push(el.src); }
    };
    ctx.Player._streamSubs = [];
    await ctx.Player.loadAddonSubs({ id: 'a1', type: 'TV', anilistId: 1, malId: 1 }, 1, 1);
    assert.deepStrictEqual(appended, ['https://sub.example/en.vtt'], 'preferredLanguagesOnly must prevent non-preferred tracks from being appended');
});

test('short-clip guard metadata forwarding via Storage.saveResume', () => {
    const { ctx } = makeSandbox();
    // < 15s broken clip rejected
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a10', title: 'Normal', expectedEpMinutes: 24 }, 1, 10, 1440), false);
    // < 121s standard anime rejected
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a10', title: 'Normal', expectedEpMinutes: 24 }, 1, 90, 1440), false);
    // < 121s short-form (<= 5 min) accepted
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a11', title: 'Short', expectedEpMinutes: 3 }, 1, 60, 180), true);
    // Demo fixture accepted even at 5s
    assert.strictEqual(ctx.Storage.saveResume({ id: 'ganime_demo', demo: true, isDemoFixture: true, title: 'Demo' }, 1, 5, 60), true);
});

test('orphaned defaults cleaned, Step 1/2 settings lines intact, ganime_player_fit_v1 stays local, SW v74 + bypasses', () => {
    const { ctx, localStorage } = makeSandbox({ realSync: true });
    for (const dead of [
        'secondarySubtitleLanguage', 'stripSDH', 'useForcedSubtitles',
        'miniPlayer', 'includeWatchedRandom', 'seekBarThumbnails', 'movieRecommendations',
        'bufferMin', 'bufferMax', 'bufferStart', 'bufferAfterStall', 'bufferBack', 'bufferTargetSize'
    ]) {
        assert.strictEqual(dead in ctx.Config.DEFAULT_SETTINGS, false, `orphaned default ${dead} should be removed`);
    }

    // Step 1 tracker status + Step 2 Sync size line remain intact in settings.js
    const accountHtml = ctx.App.pageAccountTab();
    assert(accountHtml.includes('Cloud Sync'));
    assert(accountHtml.includes('Sync size'));
    const trackingHtml = ctx.App.pageTracking();
    assert(trackingHtml.includes('waiting — reconnect to send'), 'Step 1 _trackerStatusHTML must stay intact');

    // ganime_player_fit_v1 stays strictly device-local (excluded from Sync.collectLocal & markDirty)
    localStorage.setItem('ganime_player_fit_v1', 'cover');
    const col = ctx.Sync.collectLocal();
    assert(!JSON.stringify(col).includes('ganime_player_fit_v1'));
    assert(!JSON.stringify(col).includes('"cover"'));
    ctx.Sync._dirty = false;
    ctx.Sync.markDirty('ganime_player_fit_v1');
    assert.strictEqual(ctx.Sync._dirty, false);

    // SW v74 & Step 1 bypasses intact
    const sw = read('sw.js');
    const swMatch = sw.match(/const CACHE = 'ganime-shell-v(\d+)';/);
    assert(swMatch && Number(swMatch[1]) >= 74, 'sw.js must be ganime-shell-v74 or newer');
    assert(sw.includes("'/app-oauth'"));
    assert(sw.includes("'/app-oauth.html'"));
    assert(sw.includes("'/.well-known/'"));
});

(async () => {
    let failed = 0;
    for (const t of tests) {
        try {
            await t.fn();
            console.log('PASS:', t.name);
        } catch (err) {
            failed++;
            console.error('FAIL:', t.name);
            console.error(err);
        }
    }
    if (failed) {
        console.error(`\n${failed}/${tests.length} failed.`);
        process.exit(1);
    }
    console.log(`\nALL ${tests.length}/${tests.length} player-settings-step4 tests passed.`);
})();
