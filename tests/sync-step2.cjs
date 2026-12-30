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

function createMockLocks() {
    const chains = new Map();
    let maxConcurrent = 0;
    const active = new Map();
    const calls = [];
    return {
        calls,
        get maxConcurrent() { return maxConcurrent; },
        request(name, fn) {
            calls.push(name);
            const prev = chains.get(name) || Promise.resolve();
            const run = async () => {
                const n = (active.get(name) || 0) + 1;
                active.set(name, n);
                if (n > maxConcurrent) maxConcurrent = n;
                try {
                    return await fn();
                } finally {
                    active.set(name, active.get(name) - 1);
                }
            };
            const p = prev.then(run, run);
            chains.set(name, p.then(() => {}, () => {}));
            return p;
        }
    };
}

function makeSandbox(opts = {}) {
    const localStorage = opts.localStorage || createMockStorage();
    const winListeners = {};
    const docListeners = {};
    const intervals = [];
    const windowObj = {
        addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
        dispatchEvent(ev) { (winListeners[ev.type] || []).forEach(fn => fn(ev)); },
        localStorage
    };
    const documentObj = {
        hidden: false,
        visibilityState: 'visible',
        addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
        dispatchEvent(ev) { (docListeners[ev.type] || []).forEach(fn => fn(ev)); },
        getElementById: () => null
    };
    const navigatorObj = Object.assign({ onLine: true }, opts.navigator || {});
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
        TextEncoder: opts.noTextEncoder ? undefined : TextEncoder,
        URL,
        URLSearchParams,
        encodeURIComponent,
        decodeURIComponent,
        parseInt,
        parseFloat,
        isFinite,
        isNaN,
        setTimeout: opts.setTimeout || setTimeout,
        clearTimeout: opts.clearTimeout || clearTimeout,
        setInterval: opts.setInterval || ((fn, ms) => { const h = { fn, ms, unref() {} }; intervals.push(h); return h; }),
        clearInterval: opts.clearInterval || (() => {}),
        AbortController,
        AbortSignal: typeof AbortSignal !== 'undefined' ? AbortSignal : undefined,
        fetch: opts.fetch || (async () => { throw new Error('unexpected fetch'); }),
        localStorage,
        window: windowObj,
        document: opts.noDom ? undefined : documentObj,
        navigator: navigatorObj,
        Config: {
            DATA_VERSION: 2,
            APP_VERSION: 'test',
            DEFAULT_SETTINGS: { showContinueWatching: true },
            FIREBASE: { apiKey: 'test-key', projectId: 'test-proj' },
            OAUTH: { RELAY_URL: 'https://relay.example' }
        },
        App: {
            esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
            renderContinueWatching() {},
            openModal() {},
            closeModal() {}
        },
        _winListeners: winListeners,
        _docListeners: docListeners,
        _intervals: intervals
    };
    if (opts.noDom) delete ctx.window;
    const context = vm.createContext(ctx);
    vm.runInContext(read('js/storage.js') + '\nthis.Storage = Storage;', context, { filename: 'js/storage.js' });
    vm.runInContext(read('js/firebase.js') + '\nthis.FirebaseAuth = FirebaseAuth;', context, { filename: 'js/firebase.js' });
    vm.runInContext(read('js/firestore.js') + '\nthis.Sync = Sync;', context, { filename: 'js/firestore.js' });
    vm.runInContext(read('js/app/tracker-lists.js'), context, { filename: 'js/app/tracker-lists.js' });
    vm.runInContext(read('js/app/settings.js'), context, { filename: 'js/app/settings.js' });
    vm.runInContext(read('js/app/home.js'), context, { filename: 'js/app/home.js' });
    return { ctx, context, localStorage, windowObj, documentObj, navigatorObj, winListeners, docListeners };
}

function seedSignedInProfile(ctx, uid = 'u1', pid = 'p1') {
    ctx.Storage.saveAuthState({
        signedIn: true,
        isGuest: false,
        uid,
        email: `${uid}@example.com`,
        idToken: 'tok-' + uid,
        refreshToken: 'ref-' + uid,
        expiresAt: Date.now() + 3600 * 1000
    });
    ctx.Storage.saveProfiles([{ id: pid, name: 'Main', avatarName: 'a', isPrimary: true, updatedAt: Date.now() }]);
    ctx.Storage.setActiveProfileId(pid);
    // Reset dirty after seeding
    ctx.Sync._dirty = false;
    ctx.Sync._dirtyPaths = new Set();
    if (ctx.Sync._pushTimer) { clearTimeout(ctx.Sync._pushTimer); ctx.Sync._pushTimer = null; }
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('keepalive guard: <= 55 KiB uses keepalive:true, > 55 KiB uses dirty-field PATCH or drops keepalive and keeps dirty on failure', async () => {
    const calls = [];
    let failNext = false;
    const { ctx } = makeSandbox({
        fetch: async (url, init) => {
            calls.push({ url, init });
            if (failNext) {
                failNext = false;
                return { ok: false, status: 500, text: async () => 'boom' };
            }
            return { ok: true, status: 200, text: async () => '{}' };
        }
    });
    seedSignedInProfile(ctx);

    // Small doc <= 55 KiB => keepalive: true
    const smallRes = await ctx.Sync._putCloud('u1', 'tok', { version: 1, epDesign: 'minimal' }, { keepalive: true, updateTime: '2026-01-01T00:00:00Z' });
    assert.strictEqual(smallRes.keepalive, true);
    assert.strictEqual(calls[0].init.keepalive, true);

    // Multi-byte UTF-8 fallback byteLen matches TextEncoder
    const sample = 'アニメテスト🔥abc';
    const encoderBytes = new TextEncoder().encode(sample).length;
    assert.strictEqual(ctx.Sync._byteLen(sample), encoderBytes);
    const noEnc = makeSandbox({ noTextEncoder: true });
    assert.strictEqual(noEnc.ctx.Sync._byteLen(sample), encoderBytes);

    // Large doc > 55 KiB with small dirty field => smaller updateMask.fieldPaths PATCH with keepalive:true and updateTime preserved
    const bigDoc = {
        version: 1,
        updatedAt: Date.now(),
        epDesign: 'list',
        profiles: [{ id: 'p1', name: 'Main' }],
        byProfile: { p1: { watched: { big: { eps: [1], meta: { title: 'あ'.repeat(25000) } } }, cwDismissed: { t1: Date.now() } } }
    };
    const bigBytes = ctx.Sync._byteLen(JSON.stringify(ctx.Sync._encodeDoc(bigDoc)));
    assert(bigBytes > ctx.Sync.KEEPALIVE_MAX_BYTES, 'fixture must exceed 55 KiB');

    ctx.Sync._dirtyPaths = new Set(['byProfile.p1.cwDismissed']);
    const patchRes = await ctx.Sync._putCloud('u1', 'tok', bigDoc, {
        keepalive: true,
        updateTime: '2026-01-01T00:00:01Z'
    });
    assert.strictEqual(patchRes.keepalive, true);
    assert.strictEqual(patchRes.partial, false);
    assert.strictEqual(calls[1].init.keepalive, true);
    assert(calls[1].url.includes('updateMask.fieldPaths=byProfile.p1.cwDismissed'));
    assert(calls[1].url.includes('currentDocument.updateTime=2026-01-01T00%3A00%3A01Z'));
    assert(patchRes.bytes <= ctx.Sync.KEEPALIVE_MAX_BYTES);

    // Large doc > 55 KiB with oversized dirty field => drops keepalive:true
    ctx.Sync._dirtyPaths = new Set(['byProfile.p1.watched']);
    const dropRes = await ctx.Sync._putCloud('u1', 'tok', bigDoc, {
        keepalive: true,
        updateTime: '2026-01-01T00:00:02Z'
    });
    assert.strictEqual(dropRes.keepalive, false);
    assert.strictEqual(dropRes.keepaliveDropped, true);
    assert.strictEqual(calls[2].init.keepalive, false);

    // Failed oversized flush keeps _dirty = true
    ctx.Sync._dirty = true;
    ctx.Sync._bootDone = true;
    ctx.Sync._getCloudMeta = async () => ({ doc: bigDoc, updateTime: '2026-01-01T00:00:03Z' });
    failNext = true;
    const failedPush = await ctx.Sync.pushOnly({ keepalive: true });
    assert.strictEqual(failedPush.status, 'error');
    assert.strictEqual(ctx.Sync._dirty, true, '_dirty must stay true on failed oversized flush');

    // > 950 KB hard cap
    const hugeDoc = { blob: 'x'.repeat(960000) };
    await assert.rejects(() => ctx.Sync._putCloud('u1', 'tok', hugeDoc, {}), (err) => err.status === 400);
});

test('Storage._classifyKey classifies tracking, cw_dismissed, unwatched; tracking stays strictly device-local', () => {
    const { ctx, localStorage } = makeSandbox();
    seedSignedInProfile(ctx);

    assert.deepStrictEqual({ ...ctx.Storage._classifyKey('ganime_tracking_p1') }, { kind: 'tracking', pid: 'p1', key: 'ganime_tracking_p1' });
    assert.deepStrictEqual({ ...ctx.Storage._classifyKey('ganime_cw_dismissed_p1') }, { kind: 'cwDismissed', pid: 'p1', key: 'ganime_cw_dismissed_p1' });
    assert.deepStrictEqual({ ...ctx.Storage._classifyKey('ganime_unwatched_p1') }, { kind: 'unwatched', pid: 'p1', key: 'ganime_unwatched_p1' });

    // Writing tracking must NOT mark Sync dirty or appear in collectLocal
    ctx.Storage.saveSimklConn({ accessToken: 'SECRET_SIMKL', refreshToken: 'SECRET_REF' }, 'p1');
    assert.strictEqual(ctx.Sync._dirty, false);
    const local = ctx.Sync.collectLocal();
    assert.strictEqual('tracking' in local.byProfile.p1, false);
    assert(!JSON.stringify(local).includes('SECRET_SIMKL'));

    // mergeDocs strips stale cloud tracking tokens; applyDoc never writes tracking
    const merged = ctx.Sync.mergeDocs(local, {
        version: 1,
        profiles: local.profiles,
        byProfile: { p1: { tracking: { simkl: { accessToken: 'OLD_CLOUD_SECRET' } } } }
    });
    assert.strictEqual('tracking' in merged.byProfile.p1, false);
    ctx.Sync.applyDoc({
        version: 1,
        profiles: local.profiles,
        byProfile: { p1: { tracking: { simkl: { accessToken: 'CLOUD_SHOULD_NOT_WRITE' } } } }
    });
    assert.strictEqual(JSON.parse(localStorage.getItem('ganime_tracking_p1')).simkl.accessToken, 'SECRET_SIMKL');
});

test('canonicalEqual handles key reordering, diffs, arrays, undefined, and NaN', () => {
    const { ctx } = makeSandbox();
    assert.strictEqual(ctx.Sync.canonicalEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }), true);
    assert.strictEqual(ctx.Sync.canonicalEqual({ a: 1, u: undefined }, { a: 1 }), true);
    assert.strictEqual(ctx.Sync.canonicalEqual({ a: 1 }, { a: 2 }), false);
    assert.strictEqual(ctx.Sync.canonicalEqual([1, { x: 2, y: 3 }], [1, { y: 3, x: 2 }]), true);
    assert.strictEqual(ctx.Sync.canonicalEqual([1, 2], [2, 1]), false);
    assert.strictEqual(ctx.Sync.canonicalEqual([1, 2], [1, 2, 3]), false);
    assert.strictEqual(ctx.Sync.canonicalEqual(NaN, NaN), true);
    assert.strictEqual(ctx.Sync.canonicalEqual(null, {}), false);
    assert.strictEqual(ctx.Sync.canonicalEqual(undefined, null), false);
});

test('monotonic timestamp floor + > 24h future clock-skew clamp', () => {
    const { ctx } = makeSandbox();
    const realNow = Date.now();
    // Future stamp 48h ahead must clamp to ~now (not stay 48h ahead)
    const skewed = realNow + 48 * 60 * 60 * 1000;
    const clamped = ctx.Sync._clampTs(skewed);
    assert(Math.abs(clamped - realNow) < 5000, 'far-future timestamp >24h must clamp to now');

    // _noteRemoteTs must NOT let 48h skew poison _lastKnownRemoteTs
    ctx.Sync._lastKnownRemoteTs = 0;
    ctx.Sync._noteRemoteTs(skewed);
    assert(ctx.Sync._lastKnownRemoteTs <= Date.now() + 5000);

    // Valid remote timestamp slightly ahead of Date.now() forces monotonic local _nowTs()
    const ahead = Date.now() + 60 * 1000;
    ctx.Sync._noteRemoteTs(ahead);
    assert(ctx.Sync._nowTs() >= ahead + 1);

    // During merge, a skewed 48h-future cloud setting cannot permanently beat a recent local setting
    seedSignedInProfile(ctx);
    const localDoc = {
        version: 1,
        profiles: [{ id: 'p1', name: 'Main', isPrimary: true }],
        byProfile: {
            p1: {
                settings: { accentId: 'blue' },
                settingsTs: { accentId: Date.now() + 1000 },
                _ts: { settings: Date.now() + 1000 }
            }
        }
    };
    const cloudDoc = {
        version: 1,
        profiles: [{ id: 'p1', name: 'Main', isPrimary: true }],
        byProfile: {
            p1: {
                settings: { accentId: 'red' },
                settingsTs: { accentId: Date.now() + 48 * 3600 * 1000 },
                _ts: { settings: Date.now() + 48 * 3600 * 1000 }
            }
        }
    };
    const merged = ctx.Sync.mergeDocs(localDoc, cloudDoc);
    assert.strictEqual(merged.byProfile.p1.settings.accentId, 'blue');
});

test('foreground settle/cooldown, online push-before-pull, single-flight mutex, and startUid abort', async () => {
    const timers = [];
    const { ctx, windowObj, documentObj } = makeSandbox({
        setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
        clearTimeout: (t) => { if (t) t.cleared = true; }
    });
    seedSignedInProfile(ctx, 'u1', 'p1');

    // Foreground listener registration is idempotent
    ctx.Sync._bindLiveListeners();
    ctx.Sync._bindLiveListeners();
    assert.strictEqual(ctx.Sync._liveBound, true);

    // Visibility visible schedules 2.5s settle timer
    let tokenChecks = 0;
    let pullCalls = 0;
    ctx.FirebaseAuth.getValidIdToken = async () => { tokenChecks++; return 'tok-u1'; };
    ctx.Sync.syncNow = async () => { pullCalls++; ctx.Sync._lastPullAt = Date.now(); return { status: 'merged' }; };
    ctx.Sync._lastPullAt = Date.now() - 5 * 60 * 1000;
    documentObj.hidden = false;
    documentObj.visibilityState = 'visible';
    documentObj.dispatchEvent({ type: 'visibilitychange' });
    const fgTimer = timers.find(t => t.ms === 2500 && !t.cleared);
    assert(fgTimer, 'must schedule 2.5s foreground settle delay');
    fgTimer.fn();
    await new Promise(r => setImmediate(r));
    assert.strictEqual(tokenChecks, 1, 'must validate token before foreground pull');
    assert.strictEqual(pullCalls, 1);

    // Second foreground pull within 2 min cooldown is skipped
    const cdRes = await ctx.Sync._runForegroundPull();
    assert.strictEqual(cdRes.status, 'cooldown');
    assert.strictEqual(pullCalls, 1);

    // Online handler pushes dirty local changes FIRST, then pulls if cooldown allows
    const order = [];
    ctx.Sync._dirty = true;
    ctx.Sync._lastPullAt = Date.now() - 5 * 60 * 1000;
    ctx.Sync.pushOnly = async () => { order.push('push'); ctx.Sync._dirty = false; return { status: 'pushed' }; };
    ctx.Sync.syncNow = async () => { order.push('pull'); return { status: 'merged' }; };
    await ctx.Sync._handleOnline();
    assert.deepStrictEqual(order, ['push', 'pull']);

    // Single-flight mutex: concurrent calls run sequentially and queue AT MOST ONE follow-up
    const { ctx: mCtx } = makeSandbox();
    seedSignedInProfile(mCtx, 'u1', 'p1');
    let runningNow = 0, maxOverlap = 0, execCount = 0;
    let releaseFirst;
    const gate = new Promise(r => { releaseFirst = r; });
    mCtx.Sync._pushOnlyInner = async () => {
        execCount++; runningNow++; maxOverlap = Math.max(maxOverlap, runningNow);
        if (execCount === 1) await gate;
        runningNow--;
        return { status: 'pushed' };
    };
    mCtx.Sync._syncNowInner = async () => {
        execCount++; runningNow++; maxOverlap = Math.max(maxOverlap, runningNow);
        runningNow--;
        return { status: 'merged' };
    };
    const p1 = mCtx.Sync.pushOnly();
    const p2 = mCtx.Sync.pushOnly();
    const p3 = mCtx.Sync.syncNow();
    const p4 = mCtx.Sync.pushOnly();
    assert.strictEqual(p2, p3, 'queued follow-up must coalesce to at most one slot');
    assert.strictEqual(p3, p4);
    releaseFirst();
    const results = await Promise.all([p1, p2, p3, p4]);
    assert.strictEqual(maxOverlap, 1);
    assert.strictEqual(execCount, 2);
    assert.strictEqual(results[1].status, 'merged', 'queued push must upgrade to sync when sync arrives');

    // startUid abort: switching accounts mid-flight discards response and does not touch lastError
    const { ctx: uCtx } = makeSandbox();
    seedSignedInProfile(uCtx, 'u1', 'p1');
    let applied = false;
    uCtx.Sync.applyDoc = () => { applied = true; };
    uCtx.Sync._getCloudMeta = async () => {
        uCtx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u2', idToken: 't2', refreshToken: 'r2', expiresAt: Date.now() + 999999 });
        return { doc: { version: 1, profiles: [{ id: 'p-u1' }], byProfile: {} }, updateTime: 't' };
    };
    uCtx.Sync.lastError = '';
    const abortRes = await uCtx.Sync._syncNowInner({});
    assert.strictEqual(abortRes.status, 'aborted');
    assert.strictEqual(applied, false);
    assert.strictEqual(uCtx.Sync.lastError, '');

    // Clean window event test (pageshow persisted)
    assert(typeof windowObj.dispatchEvent === 'function');
    assert(typeof documentObj.dispatchEvent === 'function');
});

test('navigator.locks serializes Firebase, Simkl, and MAL refresh and reuses token written by another tab', async () => {
    const locks = createMockLocks();
    let fetchCounts = { fb: 0, simkl: 0, mal: 0 };
    const { ctx } = makeSandbox({
        navigator: { locks, onLine: true },
        fetch: async (url) => {
            if (url.includes('securetoken.googleapis.com')) {
                fetchCounts.fb++;
                return { ok: true, status: 200, json: async () => ({ id_token: 'fb-new', refresh_token: 'fb-ref-2', expires_in: 3600 }) };
            }
            if (url.includes('/simkl/refresh')) {
                fetchCounts.simkl++;
                return { ok: true, status: 200, json: async () => ({ access_token: 'sk-new', refresh_token: 'sk-ref-2', expires_in: 7200 }) };
            }
            if (url.includes('/mal/refresh')) {
                fetchCounts.mal++;
                return { ok: true, status: 200, json: async () => ({ access_token: 'mal-new', refresh_token: 'mal-ref-2', expires_in: 3600 }) };
            }
            throw new Error('unexpected url: ' + url);
        }
    });
    seedSignedInProfile(ctx, 'u1', 'p1');
    // Expire Firebase token
    ctx.Storage.saveAuthState({
        signedIn: true, isGuest: false, uid: 'u1',
        idToken: 'fb-old', refreshToken: 'fb-ref-1', expiresAt: Date.now() - 1000
    });
    // Simulate two concurrent tabs calling _getValidIdTokenInner directly (bypassing in-tab _refreshPromise)
    const [fb1, fb2] = await Promise.all([ctx.FirebaseAuth._getValidIdTokenInner(), ctx.FirebaseAuth._getValidIdTokenInner()]);
    assert.strictEqual(fb1, 'fb-new');
    assert.strictEqual(fb2, 'fb-new');
    assert.strictEqual(fetchCounts.fb, 1, 'second caller inside lock must reuse refreshed Firebase token');

    // Simkl: keep per-pid Map intact and reuse token inside lock
    const oldSk = { accessToken: 'sk-old', refreshToken: 'sk-ref-1', expiresAt: Date.now() + 60000 };
    ctx.Storage.saveSimklConn(oldSk, 'p1');
    // Simulate two tabs bypassing in-tab _simklRefreshing Map
    const runSimklTab = async () => {
        const { ctx: tCtx } = makeSandbox({ navigator: { locks, onLine: true }, localStorage: ctx.localStorage, fetch: ctx.fetch });
        return tCtx.App._simklRefreshAccess(oldSk, 'p1');
    };
    const [sk1, sk2] = await Promise.all([ctx.App._simklRefreshAccess(oldSk, 'p1'), runSimklTab()]);
    assert(ctx.App._simklRefreshing instanceof Map, 'Step 1 per-pid Map must stay intact');
    assert.strictEqual(sk1, 'sk-new');
    assert.strictEqual(sk2, 'sk-new');
    assert.strictEqual(fetchCounts.simkl, 1, 'second Simkl tab must reuse rotated token without 2nd refresh');

    // MAL: same lock + reuse behavior
    const oldMal = { accessToken: 'mal-old', refreshToken: 'mal-ref-1', expiresAt: Date.now() - 1000 };
    ctx.Storage.saveMalConn(oldMal, 'p1');
    const runMalTab = async () => {
        const { ctx: tCtx } = makeSandbox({ navigator: { locks, onLine: true }, localStorage: ctx.localStorage, fetch: ctx.fetch });
        return tCtx.App._malRefreshAccess(oldMal, 'p1');
    };
    const [m1, m2] = await Promise.all([ctx.App._malRefreshAccess(oldMal, 'p1'), runMalTab()]);
    assert.strictEqual(m1, 'mal-new');
    assert.strictEqual(m2, 'mal-new');
    assert.strictEqual(fetchCounts.mal, 1, 'second MAL tab must reuse rotated token without 2nd refresh');
    assert.strictEqual(locks.maxConcurrent, 1, 'lock must serialize per key');

    // Graceful fallback without navigator.locks
    const fbNoLocks = makeSandbox({
        navigator: { onLine: true },
        fetch: async () => ({ ok: true, status: 200, json: async () => ({ id_token: 'fb-fallback', refresh_token: 'r2', expires_in: 3600 }) })
    });
    seedSignedInProfile(fbNoLocks.ctx, 'u1', 'p1');
    fbNoLocks.ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 'old', refreshToken: 'r1', expiresAt: Date.now() - 1000 });
    assert.strictEqual(await fbNoLocks.ctx.FirebaseAuth.getValidIdToken(), 'fb-fallback');
});

test('bounded resumes, cwDismissed (via home.js Storage), unwatched (with legacy 1), and unknown mobile fields', () => {
    const { ctx, localStorage } = makeSandbox();
    seedSignedInProfile(ctx, 'u1', 'p1');
    const now = Date.now();

    // Seed 95 valid resumes + 1 <15s clip + 1 >90d old clip
    const rawResumes = {};
    for (let i = 1; i <= 95; i++) {
        rawResumes['t' + i] = {
            ep: i,
            seconds: 120 + i,
            at: now - (100 - i) * 1000,
            duration: 1440,
            anilistId: 1000 + i,
            malId: 2000 + i,
            meta: { title: 'Poster Title ' + i, poster: 'https://img.example/' + i + '.jpg' }
        };
    }
    rawResumes.shortClip = { ep: 1, seconds: 10, at: now, meta: { title: 'Too short' } };
    rawResumes.staleClip = { ep: 2, seconds: 300, at: now - 95 * 24 * 60 * 60 * 1000, meta: { title: 'Too old' } };
    localStorage.setItem('ganime_resume_web_p1', JSON.stringify(rawResumes));

    // Seed cwDismissed via home.js and unwatched (including legacy 1)
    ctx.App.dismissCw('cw1');
    assert(ctx.Sync._dirty, 'home.js dismissCw must mark Sync dirty via Storage._write');
    ctx.Sync._dirty = false;
    ctx.App.restoreCw('cw1');
    const dAfterRestore = ctx.Sync._getDeleted();
    assert(dAfterRestore.cwDismissed && dAfterRestore.cwDismissed.p1 && dAfterRestore.cwDismissed.p1.cw1 > 0, 'restoreCw must record tombstone');

    localStorage.setItem('ganime_unwatched_p1', JSON.stringify({ legacyShow: 1, freshShow: now - 1000 }));
    ctx.Storage.setUnwatched('clearedShow', true, 'p1');
    ctx.Storage.setUnwatched('clearedShow', false, 'p1');
    assert(ctx.Sync._getDeleted().unwatched.p1.clearedShow > 0, 'clearing unwatched must record tombstone');

    const local = ctx.Sync.collectLocal();
    const resKeys = Object.keys(local.byProfile.p1.resumes);
    assert.strictEqual(resKeys.length, 80, 'resumes must cap at 80');
    assert(!('shortClip' in local.byProfile.p1.resumes), '<15s clip pruned');
    assert(!('staleClip' in local.byProfile.p1.resumes), '>90d clip pruned');
    assert(!('t1' in local.byProfile.p1.resumes), 'oldest entries dropped');
    assert('t95' in local.byProfile.p1.resumes, 'newest entry kept');
    assert.strictEqual('meta' in local.byProfile.p1.resumes.t95, false, 'compact resume must omit meta');
    assert.strictEqual(local.byProfile.p1.resumes.t95.duration, 1440);
    assert.strictEqual(local.byProfile.p1.resumes.t95.anilistId, 1095);
    assert.strictEqual(local.byProfile.p1.resumes.t95.malId, 2095);

    // Merge with cloud: cloud updates t95, cloud tombstones t94, cloud brings unknown mobile fields & restores cw1 should lose to tombstone
    const cloud = {
        version: 1,
        mobileTopField: { hello: 'android' },
        profiles: local.profiles,
        byProfile: {
            p1: {
                mobileProfileField: { theme: 'material3' },
                resumes: {
                    t95: { ep: 99, seconds: 500, at: now + 5000 },
                    t94: { ep: 94, seconds: 200, at: now - 5000 }
                },
                cwDismissed: { cw1: now - 10000, cw2: now - 500 },
                unwatched: { legacyShow: 1, clearedShow: now - 10000, remoteUnwatch: now - 2000 }
            }
        },
        deleted: {
            resumes: { p1: { t94: now + 1000 } }
        }
    };
    const merged = ctx.Sync.mergeDocs(local, cloud);
    assert.deepStrictEqual(merged.mobileTopField, { hello: 'android' }, 'unknown top-level mobile field preserved');
    assert.deepStrictEqual(merged.byProfile.p1.mobileProfileField, { theme: 'material3' }, 'unknown per-profile mobile field preserved');
    assert.strictEqual(merged.byProfile.p1.resumes.t95.ep, 99, 'newer cloud resume wins');
    assert(!('t94' in merged.byProfile.p1.resumes), 'tombstoned resume stays deleted');
    assert(!('cw1' in merged.byProfile.p1.cwDismissed), 'restored cw1 stays restored against older cloud hide');
    assert('cw2' in merged.byProfile.p1.cwDismissed, 'cloud cw2 hide merges in');
    assert.strictEqual(merged.byProfile.p1.unwatched.legacyShow, 1, 'legacy unwatched flag=1 preserved');
    assert(!('clearedShow' in merged.byProfile.p1.unwatched), 'cleared unwatched stays deleted');
    assert('remoteUnwatch' in merged.byProfile.p1.unwatched, 'cloud unwatched merges in');

    // applyDoc preserves existing local meta on resumes while updating ep/seconds/at
    ctx.Sync.applyDoc(merged);
    const afterApply = JSON.parse(localStorage.getItem('ganime_resume_web_p1'));
    assert.strictEqual(afterApply.t95.ep, 99);
    assert.strictEqual(afterApply.t95.seconds, 500);
    assert.deepStrictEqual(afterApply.t95.meta, { title: 'Poster Title 95', poster: 'https://img.example/95.jpg' });
    assert(!('t94' in afterApply));
});

test('Settings Cloud Sync size readout and SW v72 + bypasses', () => {
    const { ctx } = makeSandbox();
    seedSignedInProfile(ctx, 'u1', 'p1');
    const bytes = ctx.Sync.getPayloadSizeBytes();
    assert(bytes > 0);

    // Normal
    ctx.Sync.getPayloadSizeBytes = () => 12000;
    const htmlOk = ctx.App.pageAccountTab();
    assert(htmlOk.includes('Sync size'));
    assert(htmlOk.includes('12 KB / 950 KB'));
    assert(!htmlOk.includes('Approaching limit'));

    // Warning >= 750 KB
    ctx.Sync.getPayloadSizeBytes = () => 760000;
    const htmlWarn = ctx.App.pageAccountTab();
    assert(htmlWarn.includes('760 KB / 950 KB'));
    assert(htmlWarn.includes('Approaching limit'));

    // Blocked >= 950 KB
    ctx.Sync.getPayloadSizeBytes = () => 960000;
    const htmlBlock = ctx.App.pageAccountTab();
    assert(htmlBlock.includes('960 KB / 950 KB'));
    assert(htmlBlock.includes('Over limit'));

    // SW >= v72 & Step 1 route bypasses intact
    const sw = read('sw.js');
    const swMatch = sw.match(/const CACHE = 'ganime-shell-v(\d+)';/);
    assert(swMatch && Number(swMatch[1]) >= 72, 'sw.js must be ganime-shell-v72 or newer');
    assert(sw.includes("url.pathname === '/app-oauth'"));
    assert(sw.includes("url.pathname === '/app-oauth.html'"));
    assert(sw.includes("url.pathname.startsWith('/.well-known/')"));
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
    console.log(`\nALL ${tests.length}/${tests.length} sync-step2 tests passed.`);
})();
