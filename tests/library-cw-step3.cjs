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
    const localStorage = opts.localStorage || createMockStorage();
    const winListeners = {};
    const elements = {};
    const toasts = [];
    const confirms = [];
    const modals = [];

    const ensureEl = (id) => {
        if (!elements[id]) {
            elements[id] = { id, innerHTML: '', dataset: {}, textContent: '', querySelector: () => null };
        }
        return elements[id];
    };
    ensureEl('homeContinueWatching');
    ensureEl('homeCollections');
    ensureEl('libraryControls');
    ensureEl('libraryGrid');

    const windowObj = {
        addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
        dispatchEvent(ev) { (winListeners[ev.type] || []).forEach(fn => fn(ev)); return true; },
        scrollY: 0,
        scrollTo() {},
        localStorage
    };
    const documentObj = {
        hidden: false,
        visibilityState: 'visible',
        activeElement: null,
        addEventListener() {},
        getElementById: (id) => elements[id] || null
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
        AbortSignal: typeof AbortSignal !== 'undefined' ? AbortSignal : undefined,
        CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
        fetch: opts.fetch || (async () => { throw new Error('unexpected fetch'); }),
        localStorage,
        window: windowObj,
        document: documentObj,
        navigator: { onLine: true },
        confirm: opts.confirm || (() => true),
        prompt: opts.prompt || (() => null),
        Config: {
            DATA_VERSION: 2,
            APP_VERSION: 'test',
            DEFAULT_SETTINGS: { showContinueWatching: true, continueWatchingSource: 'tracked' },
            SAMPLE_TITLES: [],
            FIREBASE: { apiKey: 'test', projectId: 'test-proj' },
            OAUTH: { RELAY_URL: 'https://relay.example' }
        },
        UI: {
            toast(msg, kind, o) { toasts.push({ msg, kind, opts: o }); },
            async confirm(o) { confirms.push(o); return opts.confirmResult !== undefined ? opts.confirmResult : true; }
        },
        App: {
            currentScreen: 'screen-home',
            titleCache: {},
            trackingCache: {},
            trackingLists: null,
            trackingListsProvider: null,
            trackingListsAt: 0,
            LIBRARY_SORTS: [['UPDATED_DESC', 'Last Updated']],
            esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
            _escEp: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
            _sid: (s) => String(s ?? '').replace(/'/g, "\\'"),
            _safeImgUrl: (u) => (u && /^https?:\/\//i.test(u) ? u : ''),
            episodeTotal: (t) => Number((t && (t.eps || t.total)) || 0),
            activeTrackerName: () => opts.activeTracker || 'Local',
            cacheTitles(list) {
                (list || []).forEach(t => { if (t && t.id) this.titleCache[t.id] = { ...(this.titleCache[t.id] || {}), ...t }; });
            },
            titleById(id) { return this.titleCache[id] || { id, title: 'Loading…', isPlaceholder: true }; },
            titleMeta(t) {
                return t ? { title: t.title, poster: t.poster || '', cover: t.cover || '', total: t.eps || t.total || 0, anilistId: t.anilistId || null, malId: t.malId || null, year: t.year || '', hue: t.hue || 210, duration: t.duration || null, nextEp: t.nextEp || null, nextRelease: t.nextRelease || null } : null;
            },
            pushAnilistProgress: async () => ({ attempted: 0, ok: true, results: {} }),
            openModal(html) { modals.push(html); },
            closeModal() {},
            renderDetails() {},
            renderLibrary() {}
        }
    };

    const context = vm.createContext(ctx);
    vm.runInContext(read('js/storage.js') + '\nthis.Storage = Storage;', context, { filename: 'js/storage.js' });
    vm.runInContext(read('js/anilist.js') + '\nthis.AniList = AniList;', context, { filename: 'js/anilist.js' });
    vm.runInContext(read('js/firestore.js') + '\nthis.Sync = Sync;', context, { filename: 'js/firestore.js' });
    vm.runInContext(read('js/tracker/core.js') + '\nthis.Tracker = Tracker;', context, { filename: 'js/tracker/core.js' });
    vm.runInContext(read('js/tracker/progress.js'), context, { filename: 'js/tracker/progress.js' });
    vm.runInContext(read('js/app/library.js'), context, { filename: 'js/app/library.js' });
    vm.runInContext(read('js/app/home.js'), context, { filename: 'js/app/home.js' });

    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't1', refreshToken: 'r1', expiresAt: Date.now() + 3600 * 1000 });
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true, updatedAt: Date.now() }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Tracker._openScope = { uid: 'u1', pid: 'p1' };
    ctx.Tracker._outboxIds = new Set();
    ctx.Tracker.flushOutbox = async () => {};
    return { ctx, localStorage, elements, toasts, confirms, modals, windowObj };
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('_normalizeLibStatus reconciles canonical, display, legacy/lowercase, and unknown->Other counts with All', () => {
    const { ctx } = makeSandbox();
    const cases = [
        ['CURRENT', 'CURRENT'],
        ['Watching', 'CURRENT'],
        ['watching', 'CURRENT'],
        ['COMPLETED', 'COMPLETED'],
        ['Completed', 'COMPLETED'],
        ['completed', 'COMPLETED'],
        ['PLANNING', 'PLANNING'],
        ['Plan to Watch', 'PLANNING'],
        ['plan_to_watch', 'PLANNING'],
        ['plantowatch', 'PLANNING'],
        ['PAUSED', 'PAUSED'],
        ['On Hold', 'PAUSED'],
        ['on_hold', 'PAUSED'],
        ['hold', 'PAUSED'],
        ['paused', 'PAUSED'],
        ['DROPPED', 'DROPPED'],
        ['Dropped', 'DROPPED'],
        ['dropped', 'DROPPED'],
        ['REPEATING', 'REPEATING'],
        ['Rewatching', 'REPEATING'],
        ['repeating', 'REPEATING'],
        ['rewatching', 'REPEATING'],
        ['weird_legacy_status', 'OTHER'],
        ['', null],
        [null, null]
    ];
    for (const [input, expected] of cases) {
        assert.strictEqual(ctx.App._normalizeLibStatus(input), expected, `status ${String(input)}`);
    }

    // Seed mixed legacy/lowercase/unknown local library records
    ctx.Storage.saveLocalLibrary({
        a1: { status: 'watching', meta: { title: 'One' }, updatedAt: 1 },
        a2: { status: 'plan_to_watch', meta: { title: 'Two' }, updatedAt: 2 },
        a3: { status: 'hold', meta: { title: 'Three' }, updatedAt: 3 },
        a4: { status: 'Completed', meta: { title: 'Four' }, updatedAt: 4 },
        a5: { status: 'mystery_bucket', meta: { title: 'Five' }, updatedAt: 5 }
    });
    const local = ctx.App._libLocalRecords();
    assert.strictEqual(local.entries.length, 5, 'must not drop legacy/lowercase/unknown records');
    const localStatuses = ctx.App._libStatusesForEntries(local.entries).filter(p => p[0] !== 'ALL');
    const localSum = localStatuses.reduce((sum, [k]) => sum + local.entries.filter(e => e.status === k).length, 0);
    assert.strictEqual(localSum, local.entries.length, 'Local All === sum(tabs)');
    assert(localStatuses.some(p => p[0] === 'OTHER'), 'Other bucket visible when unknown status present');

    // Remote tracker normalization + All reconciliation
    const remote = ctx.App._libRemoteRecords({
        CURRENT: { entries: [{ status: 'watching', progress: 2, media: { id: 'a10', anilistId: 10, title: 'Ten' } }] },
        LEGACY: { entries: [{ status: 'on_hold', progress: 1, media: { id: 'a11', anilistId: 11, title: 'Eleven' } }] },
        CUSTOM: { entries: [{ status: 'archived_x', progress: 0, media: { id: 'a12', anilistId: 12, title: 'Twelve' } }] }
    });
    const remStatuses = ctx.App._libStatusesForEntries(remote).filter(p => p[0] !== 'ALL');
    const remSum = remStatuses.reduce((sum, [k]) => sum + remote.filter(e => e.status === k).length, 0);
    assert.strictEqual(remSum, remote.length, 'Remote All === sum(tabs)');
    assert.strictEqual(remote.find(e => e.media.id === 'a11').status, 'PAUSED');
    assert.strictEqual(remote.find(e => e.media.id === 'a12').status, 'OTHER');
});

test('Canonical CW alias merge deduplicates mal_5114 + a5114, ignores null/0, unions eps, freshest resume, richest meta', () => {
    const { ctx } = makeSandbox({ activeTracker: 'AniList' });
    const now = Date.now();
    // Seed local MAL-keyed watched & resume + AniList-keyed watched & older resume
    ctx.Storage.setWatchedEps('mal_5114', [1, 2], { title: 'Unknown title', malId: 5114, anilistId: 0 });
    ctx.Storage.setWatchedEps('a5114', [2, 3], { title: 'FMAB', poster: 'https://img.example/fmab.jpg', anilistId: 5114, malId: 5114, total: 64 });
    ctx.localStorage.setItem('ganime_resume_web_p1', JSON.stringify({
        mal_5114: { ep: 4, seconds: 500, at: now + 2000, malId: 5114, meta: { title: 'Unknown title', malId: 5114 } },
        a5114: { ep: 3, seconds: 200, at: now, anilistId: 5114, malId: 5114, meta: { title: 'FMAB', poster: 'https://img.example/fmab.jpg', anilistId: 5114 } }
    }));
    // Tracker entry shares AniList/MAL alias
    ctx.App.trackingListsProvider = 'AniList';
    ctx.App.trackingListsAt = now;
    ctx.App.trackingLists = {
        CURRENT: {
            entries: [{
                status: 'CURRENT',
                progress: 5,
                updatedAt: Math.floor(now / 1000),
                media: { id: 'a5114', anilistId: 5114, malId: 5114, title: 'Fullmetal Alchemist: Brotherhood', cover: 'https://img.example/fmab-banner.jpg', eps: 64 }
            }]
        }
    };

    const aliases = ctx.App._cwAliases('a0', { anilistId: 0, malId: null });
    assert(!aliases.includes('a:0') && !aliases.includes('m:0') && !aliases.includes('m:null'), 'must ignore null/0 aliases');

    const entries = ctx.App._buildCwEntries();
    assert.strictEqual(entries.length, 1, 'mal_5114 + a5114 must merge to 1 canonical card');
    assert.deepStrictEqual([...entries[0].eps], [1, 2, 3]);
    assert.strictEqual(entries[0].trackerProgress, 5);
    assert.strictEqual(entries[0].resume.ep, 4, 'freshest resume wins');
    assert.strictEqual(entries[0].meta.title, 'FMAB');
    assert.strictEqual(entries[0].meta.cover, 'https://img.example/fmab-banner.jpg');
});

test('unwatched suppresses tracker-only progress for BOTH legacy 1 and ms timestamp', () => {
    const { ctx } = makeSandbox({ activeTracker: 'AniList' });
    const now = Date.now();
    ctx.App.trackingListsProvider = 'AniList';
    ctx.App.trackingListsAt = now;
    ctx.App.trackingLists = {
        CURRENT: {
            entries: [
                { status: 'CURRENT', progress: 3, updatedAt: Math.floor((now - 5000) / 1000), media: { id: 'a101', anilistId: 101, title: 'Legacy Blocked', eps: 12 } },
                { status: 'CURRENT', progress: 4, updatedAt: Math.floor((now - 5000) / 1000), media: { id: 'a102', anilistId: 102, title: 'Timestamp Blocked', eps: 12 } },
                { status: 'CURRENT', progress: 5, updatedAt: Math.floor((now + 10000) / 1000), media: { id: 'a103', anilistId: 103, title: 'Timestamp Revived', eps: 12 } }
            ]
        }
    };
    ctx.localStorage.setItem('ganime_unwatched_p1', JSON.stringify({
        a101: 1,            // legacy 1 flag
        a102: now,          // newer than tracker updatedAt
        a103: now - 1000    // older than tracker updatedAt
    }));
    const entries = ctx.App._buildCwEntries();
    const ids = entries.map(e => e.id);
    assert(!ids.includes('a101'), 'legacy 1 must suppress tracker-only progress');
    assert(!ids.includes('a102'), 'newer ms unwatched must suppress older tracker progress');
    assert(ids.includes('a103'), 'tracker updatedAt > unwatchedAt must show');
});

test('short-clip guard: <15s skipped, <121s skipped for normal/unknown, allowed for <=5 min short-form & demo fixture', () => {
    const { ctx } = makeSandbox();
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'ganime_demo', demo: true }, 5, 60), true, 'demo exempted');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'x1', isDemoFixture: true }, 2, 100), true, 'isDemoFixture exempted');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a1', duration: 24 }, 10, 1440), false, '<15s with known duration skipped');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a1', duration: 3 }, 10, 180), false, '<15s broken clip skipped even for short-form');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a2', duration: 3 }, 60, 180), true, '<121s allowed for <=5 min short-form anime');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a3', expectedEpMinutes: 5 }, 45, 300), true, 'expectedEpMinutes <= 5 allowed');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a4', duration: 24 }, 90, 1440), false, '<121s skipped for >=10 min episode');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a5' }, 90, 0), false, '<121s skipped when expected duration unknown');
    assert.strictEqual(ctx.Storage.shouldTrackClip({ id: 'a5' }, 130, 0), true, '>=121s allowed when duration unknown');

    // saveResume enforces guard
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a4', title: 'Normal', duration: 24 }, 1, 90, 1440), false);
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a2', title: 'Short', duration: 3 }, 1, 60, 180), true);
});

test('rewatch (REPEATING) keeps active resume visible; unaired next-ep gate hides future airingAt and fails open when stale/missing', () => {
    const { ctx } = makeSandbox();
    const now = Date.now();
    // Completed title in REPEATING with active resume stays visible
    ctx.Storage.setLocalStatus('a201', 'Rewatching', { title: 'Rewatch Show', total: 12, anilistId: 201 });
    ctx.Storage.setWatchedEps('a201', [1,2,3,4,5,6,7,8,9,10,11,12], { title: 'Rewatch Show', total: 12, anilistId: 201 });
    ctx.Storage.saveResume({ id: 'a201', title: 'Rewatch Show', duration: 24, anilistId: 201, eps: 12 }, 3, 400, 1440);

    // Unaired next episode (next = 4, nextEp = 4, airingAt in future) -> held out
    ctx.Storage.setWatchedEps('a202', [1, 2, 3], {
        title: 'Airing Soon', total: 12, anilistId: 202,
        nextEp: 4, nextRelease: new Date(now + 2 * 3600 * 1000).toISOString()
    });
    // Stale airing metadata (airingAt in past) -> fail open
    ctx.Storage.setWatchedEps('a203', [1, 2, 3], {
        title: 'Aired Already', total: 12, anilistId: 203,
        nextEp: 4, nextRelease: new Date(now - 2 * 3600 * 1000).toISOString()
    });
    // Missing airing metadata -> fail open
    ctx.Storage.setWatchedEps('a204', [1, 2, 3], { title: 'No Airing Info', total: 12, anilistId: 204 });

    const ids = ctx.App._buildCwEntries().map(e => e.id);
    assert(ids.includes('a201'), 'REPEATING rewatch must remain visible');
    assert(!ids.includes('a202'), 'unaired future next episode must be held out of active CW');
    assert(ids.includes('a203'), 'stale airing metadata must fail open');
    assert(ids.includes('a204'), 'missing airing metadata must fail open');
});

test('Unknown titles collapse into Needs cleanup (N), ganime_meta_cache_v1 LRU caps at 300, local_<digits> never queried', async () => {
    const fetchedBodies = [];
    const { ctx, elements } = makeSandbox({
        fetch: async (url, init) => {
            fetchedBodies.push(init.body);
            return {
                ok: true,
                status: 200,
                headers: { get: () => null },
                json: async () => ({
                    data: {
                        Page: {
                            media: [{ id: 777, idMal: 888, title: { english: 'Backfilled Hero' }, episodes: 12 }]
                        }
                    }
                })
            };
        }
    });

    // LRU cap test (305 entries -> capped at 300, oldest evicted)
    for (let i = 1; i <= 305; i++) {
        ctx.Storage.putCachedMeta('k' + i, { id: 'k' + i, title: 'Title ' + i });
    }
    const cache = ctx.Storage.getMetaCache();
    assert.strictEqual(cache.order.length, 300);
    assert.strictEqual(ctx.Storage.getCachedMeta('k1'), null);
    assert(ctx.Storage.getCachedMeta('k305'));

    // Seed unresolved a777 + unresolved local_99999
    ctx.Storage.setWatchedEps('a777', [1], {});
    ctx.Storage.setWatchedEps('local_99999', [1], {});
    ctx.App.renderContinueWatching();
    const html1 = elements.homeContinueWatching.innerHTML;
    assert(html1.includes('Needs cleanup (2)'), 'unresolved entries collapse into Needs cleanup (2)');
    assert(!html1.includes('Unknown title'), 'main CW row must not dump blank Unknown title cards');

    // Wait for single-flight backfill
    if (ctx.App._cwBackfillInFlight) await ctx.App._cwBackfillInFlight;
    assert(fetchedBodies.length >= 1);
    assert(fetchedBodies.every(b => !b.includes('99999')), 'local_<digits> must NEVER be queried on AniList');
    assert(ctx.Storage.getCachedMeta('a777').data.title === 'Backfilled Hero');

    // After backfill, a777 renders resolved and local_99999 stays in Needs cleanup (1)
    ctx.App.renderContinueWatching();
    const html2 = elements.homeContinueWatching.innerHTML;
    assert(html2.includes('Backfilled Hero'));
    assert(html2.includes('Needs cleanup (1)'));
    ctx.App.toggleCwCleanup();
    assert(elements.homeContinueWatching.innerHTML.includes('local_99999'));
    assert(elements.homeContinueWatching.innerHTML.includes('ID type unconfirmed'));
});

test('PLANNING auto-promotes to CURRENT on first episode watched; DROPPED & PAUSED untouched; REPEATING kept on completion', () => {
    const { ctx } = makeSandbox();
    ctx.Storage.setLocalStatus('a301', 'Plan to Watch', { title: 'Planned', total: 12 });
    ctx.Storage.setLocalStatus('a302', 'Dropped', { title: 'Dropped Show', total: 12 });
    ctx.Storage.setLocalStatus('a303', 'On Hold', { title: 'Paused Show', total: 12 });
    ctx.Storage.setLocalStatus('a304', 'Rewatching', { title: 'Rewatch Show', total: 12 });

    ctx.Tracker.setProgress({ id: 'a301', title: 'Planned', eps: 12 }, 1, undefined, { push: false });
    ctx.Tracker.setProgress({ id: 'a302', title: 'Dropped Show', eps: 12 }, 2, undefined, { push: false });
    ctx.Tracker.setProgress({ id: 'a303', title: 'Paused Show', eps: 12 }, 2, undefined, { push: false });
    ctx.Tracker.setProgress({ id: 'a304', title: 'Rewatch Show', eps: 12 }, 12, undefined, { push: false });

    assert.strictEqual(ctx.Storage.getLocalEntry('a301').status, 'Watching');
    assert.strictEqual(ctx.Storage.getLocalEntry('a302').status, 'Dropped');
    assert.strictEqual(ctx.Storage.getLocalEntry('a303').status, 'On Hold');
    assert.strictEqual(ctx.Storage.getLocalEntry('a304').status, 'Rewatching');

    // _funnelDecision also auto-promotes PLANNING -> CURRENT and preserves REPEATING
    assert.strictEqual(ctx.Tracker._funnelDecision('AniList', { id: 'a301', eps: 12 }, 1, { loaded: true, entry: { progress: 0, status: 'PLANNING' } }, false).status, 'CURRENT');
    assert.strictEqual(ctx.Tracker._funnelDecision('AniList', { id: 'a304', eps: 12 }, 12, { loaded: true, entry: { progress: 11, status: 'REPEATING' } }, false).status, 'REPEATING');
    assert.strictEqual(ctx.Tracker._funnelDecision('AniList', { id: 'a302', eps: 12 }, 3, { loaded: true, entry: { progress: 2, status: 'DROPPED' } }, false).status, 'DROPPED');
});

test('websiteCollections slims legacy snapshots, seeds meta cache, and supports rename/delete/reorder', async () => {
    const { ctx } = makeSandbox({ confirmResult: true });
    // Legacy full title snapshot in settings
    ctx.Storage.updateSetting('websiteCollections', [
        { name: 'Favorites', items: [{ id: 'a501', anilistId: 501, malId: 601, title: 'Legacy Title', poster: 'https://img.example/p.jpg', synopsis: 'huge synopsis text...' }] },
        { name: 'Watchlist', items: [] }
    ]);
    const slim = ctx.App._collectionsNormalized({ seedCache: true });
    assert.strictEqual(slim.length, 2);
    assert.deepStrictEqual(Object.keys(slim[0].items[0]).sort(), ['addedAt', 'anilistId', 'k', 'malId']);
    assert.strictEqual(ctx.Storage.getCachedMeta('a501').data.title, 'Legacy Title');

    // collectLocal preserves legacy snapshots until user edits (no silent boot overwrite/loop for older clients)
    const collected = ctx.Sync.collectLocal();
    const legacyItem = collected.byProfile.p1.settings.websiteCollections[0].items[0];
    assert.strictEqual(legacyItem.title, 'Legacy Title');

    // Deterministic _slimCollections (missing timestamps default to 0, not Date.now())
    const s1 = ctx.Storage._slimCollections([{ name: 'Det', items: [{ id: 'a1' }] }]);
    const s2 = ctx.Storage._slimCollections([{ name: 'Det', items: [{ id: 'a1' }] }]);
    assert.strictEqual(s1[0].updatedAt, 0);
    assert.strictEqual(s1[0].items[0].addedAt, 0);
    assert.strictEqual(ctx.Sync.canonicalEqual(s1, s2), true);

    // Rename, reorder, delete — user edit writes slim refs cleanly
    assert.strictEqual(ctx.App.renameCollection(0, 'Top Picks', null), true);
    const savedColItem = ctx.Storage.getSettings().websiteCollections[0].items[0];
    assert.strictEqual('synopsis' in savedColItem, false);
    assert.strictEqual('title' in savedColItem, false);
    assert.strictEqual(ctx.App._collectionsNormalized()[0].name, 'Top Picks');
    assert.strictEqual(ctx.App.moveCollection(0, 1, null), true);
    assert.strictEqual(ctx.App._collectionsNormalized()[1].name, 'Top Picks');
    assert.strictEqual(await ctx.App.deleteCollection(0, null), true);
    assert.strictEqual(ctx.App._collectionsNormalized().length, 1);
    assert.strictEqual(ctx.App._collectionsNormalized()[0].name, 'Top Picks');
});

test('removeFromLibraryAndReset records tombstones for all synced buckets and manual checkmarks bypass clip guard', () => {
    const { ctx } = makeSandbox();
    const id = 'a812';
    ctx.Storage.setLocalStatus(id, 'Watching', { title: 'Remove Me', total: 12 });
    ctx.Storage.setWatchedEps(id, [1, 2], { title: 'Remove Me', total: 12 });
    ctx.Storage.saveResume({ id, title: 'Remove Me', duration: 24 }, 3, 300, 1440);
    ctx.Storage.setUnwatched(id, true, 'p1');
    ctx.App.dismissCw(id);
    ctx.Storage.toggleMyList(id, 'p1');

    ctx.Storage.removeFromLibraryAndReset(id, 'p1');
    const del = ctx.Sync._getDeleted();
    assert(del.resumes && del.resumes.p1 && del.resumes.p1[id] > 0, 'resumes tombstone recorded');
    assert(del.watched && del.watched.p1 && del.watched.p1[id] && del.watched.p1[id][1] > 0 && del.watched.p1[id][2] > 0, 'watched tombstones recorded');
    assert(del.locallib && del.locallib.p1 && del.locallib.p1[id] > 0, 'locallib tombstone recorded');
    assert(del.unwatched && del.unwatched.p1 && del.unwatched.p1[id] > 0, 'unwatched tombstone recorded');
    assert(del.cwDismissed && del.cwDismissed.p1 && del.cwDismissed.p1[id] > 0, 'cwDismissed tombstone recorded');
    assert(del.mylist && del.mylist.p1 && del.mylist.p1[id] > 0, 'mylist tombstone recorded');
    assert(!ctx.Storage.getMyList('p1').includes(id));
    assert(!(id in ctx.App._cwDismissed()));

    // Manual episode checkmark (no opts.seconds) is never blocked by shouldTrackClip
    ctx.Tracker.setProgress({ id: 'a813', title: 'Unknown Dur' }, 1, undefined, { epsSet: [1], push: false });
    assert.deepStrictEqual([...ctx.Storage.getWatched('p1').a813.eps], [1]);
});

test('ganime-cw-dirty refreshes CW, Hide triggers Undo toast, and SW is ganime-shell-v73', () => {
    const { ctx, elements, toasts } = makeSandbox();
    let renders = 0;
    const orig = ctx.App.renderContinueWatching.bind(ctx.App);
    ctx.App.renderContinueWatching = function () { renders++; return orig(); };
    ctx.App.renderContinueWatching();
    const before = renders;
    ctx.Storage.saveResume({ id: 'a900', title: 'Live Show', duration: 24 }, 1, 200, 1440);
    assert(renders > before, 'ganime-cw-dirty must trigger CW re-render without js/player/* edits');

    // Hide shows ~4s Undo toast wired to restoreCw
    ctx.App.dismissCw('a900');
    assert(toasts.some(t => t.msg.includes('Hidden from Continue Watching') && t.opts && t.opts.actionLabel === 'Undo' && t.opts.duration === 4000));
    const undoToast = toasts.find(t => t.opts && t.opts.actionLabel === 'Undo');
    undoToast.opts.onAction();
    assert(!('a900' in ctx.App._cwDismissed()));

    // SW version check (>= v73)
    const sw = read('sw.js');
    const swMatch = sw.match(/const CACHE = 'ganime-shell-v(\d+)';/);
    assert(swMatch && Number(swMatch[1]) >= 73, 'sw.js must be ganime-shell-v73 or newer');
    assert(sw.includes("'/app-oauth'"));
    assert(sw.includes("'/app-oauth.html'"));
    assert(sw.includes("'/.well-known/'"));
    assert(elements.homeContinueWatching.innerHTML.includes('Live Show'));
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
    console.log(`\nALL ${tests.length}/${tests.length} library-cw-step3 tests passed.`);
})();
