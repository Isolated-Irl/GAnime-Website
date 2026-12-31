const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;
const queue = [];

function test(name, fn) {
    queue.push({ name, fn });
}

function makeLocalStorage(initial = {}, opts = {}) {
    const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
    return {
        failKeys: new Set(opts.failKeys || []),
        failAll: false,
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) {
            if (this.failAll || this.failKeys.has(k)) {
                const err = new Error('QuotaExceededError');
                err.name = 'QuotaExceededError';
                throw err;
            }
            map.set(k, String(v));
        },
        removeItem(k) { map.delete(k); },
        dump() { return Object.fromEntries(map.entries()); }
    };
}

function createEnv(initial = {}, opts = {}) {
    const ls = makeLocalStorage(initial, opts);
    const toasts = [];
    const tombstones = [];
    const context = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        Date,
        Math,
        JSON,
        Promise,
        Map,
        Set,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        URL,
        URLSearchParams,
        performance: { now: () => 100 },
        localStorage: ls,
        navigator: opts.navigator || { onLine: true, userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 },
        document: opts.document || {
            hidden: false,
            visibilityState: 'visible',
            addEventListener() {},
            getElementById() { return null; },
            querySelectorAll() { return []; },
            querySelector() { return null; },
            createElement() { return { className: '', innerHTML: '', dataset: {}, style: { setProperty() {}, removeProperty() {} }, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, appendChild() {}, setAttribute() {}, remove() {}, querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {} }; }
        },
        window: {},
        location: { hostname: 'ui-fix.ganime-website-preview.pages.dev', reload() {} },
        Config: {
            DATA_VERSION: 2,
            FIREBASE: { apiKey: 'test-key', projectId: 'test-proj' },
            DEFAULT_SETTINGS: { accentId: 'red', websiteCollections: [], libraryViews: {}, libraryLastSource: 'Local' }
        },
        UI: {
            toast(msg, kind) { toasts.push({ msg, kind }); },
            esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
            confirm: async () => true
        },
        Sync: {
            _applying: false,
            _nowTs: () => Date.now(),
            markDirty() {},
            recordDeleted(...args) { tombstones.push(args); return true; },
            pushOnly: async () => ({ status: 'pushed' })
        },
        fetch: opts.fetch || (async () => ({ ok: true, status: 200, json: async () => ({}) })),
        AbortController: opts.AbortController || global.AbortController,
        AbortSignal: opts.AbortSignal !== undefined ? opts.AbortSignal : global.AbortSignal
    };
    context.window = context;
    context.globalThis = context;
    vm.createContext(context);
    return { ctx: context, ls, toasts, tombstones };
}

function load(ctx, rel, exportName) {
    const src = read(rel) + (exportName ? `\nthis.${exportName} = ${exportName};` : '');
    vm.runInContext(src, ctx, { filename: rel });
}

// ---------------------------------------------------------------------------
// 1. Firebase Auth token refresh races & account isolation
// ---------------------------------------------------------------------------
test('FirebaseAuth discards pending refresh after sign-out', async () => {
    const { ctx } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firebase.js', 'FirebaseAuth');
    let resolveRefresh;
    ctx.FirebaseAuth._refresh = () => new Promise(res => { resolveRefresh = res; });
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', email: 'u1@x.com', idToken: 'old', refreshToken: 'r1', expiresAt: Date.now() - 1000 });
    const p = ctx.FirebaseAuth.getValidIdToken();
    ctx.Storage.clearAuthState();
    resolveRefresh({ idToken: 'resurrected', refreshToken: 'r1-new', expiresAt: Date.now() + 3600000 });
    assert.strictEqual(await p, null);
    assert.strictEqual(ctx.Storage.getAuthState().signedIn, false);
});

test('FirebaseAuth discards pending refresh on account switch and isolates promises', async () => {
    const { ctx } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firebase.js', 'FirebaseAuth');
    const pending = {};
    ctx.FirebaseAuth._refresh = (rt) => new Promise(res => { pending[rt] = res; });
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', email: 'u1@x.com', idToken: 'old1', refreshToken: 'r1', expiresAt: Date.now() - 1000 });
    const p1 = ctx.FirebaseAuth.getValidIdToken();
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u2', email: 'u2@x.com', idToken: 'old2', refreshToken: 'r2', expiresAt: Date.now() - 1000 });
    const p2 = ctx.FirebaseAuth.getValidIdToken();
    pending.r2({ idToken: 'fresh-u2', refreshToken: 'r2-new', expiresAt: Date.now() + 3600000 });
    assert.strictEqual(await p2, 'fresh-u2');
    pending.r1({ idToken: 'stale-u1', refreshToken: 'r1-new', expiresAt: Date.now() + 3600000 });
    assert.strictEqual(await p1, null);
    assert.strictEqual(ctx.Storage.getAuthState().uid, 'u2');
    assert.strictEqual(ctx.Storage.getAuthState().idToken, 'fresh-u2');
});

test('FirebaseAuth discards stale refresh even after signing back into SAME account', async () => {
    const { ctx } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firebase.js', 'FirebaseAuth');
    const resolvers = [];
    ctx.FirebaseAuth._refresh = () => new Promise(res => resolvers.push(res));
    const sess = { signedIn: true, isGuest: false, uid: 'u1', email: 'u1@x.com', idToken: 'old', refreshToken: 'r1', expiresAt: Date.now() - 1000 };
    ctx.Storage.saveAuthState(sess);
    const p1 = ctx.FirebaseAuth.getValidIdToken();
    ctx.Storage.clearAuthState();
    ctx.Storage.saveAuthState({ ...sess, idToken: 'new-login-tok', expiresAt: Date.now() + 3600000 });
    resolvers[0]({ idToken: 'stale-tok', refreshToken: 'r1-stale', expiresAt: Date.now() + 7200000 });
    assert.strictEqual(await p1, null);
    assert.strictEqual(ctx.Storage.getAuthState().idToken, 'new-login-tok');
});

// ---------------------------------------------------------------------------
// 2. Storage quota failure & tombstone ordering
// ---------------------------------------------------------------------------
test('Storage never creates tombstones when local delete/write fails', () => {
    const { ctx, ls, tombstones } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Storage.setLocalStatus('a1', 'Watching', { title: 'Show 1' });
    ctx.Storage.toggleSavedEp('a2', 1, { title: 'Show 2' });
    ctx.Storage.setWatchedEps('a1', [1, 2], { title: 'Show 1' });
    ctx.Storage.saveResume({ id: 'a1', title: 'Show 1', duration: 24 }, 1, 300, 1440);
    ctx.Storage.setUnwatched('a3', true);
    ctx.Storage.toggleMyList('a4');

    tombstones.length = 0;
    ls.failKeys.add('ganime_locallib_p1');
    ls.failKeys.add('ganime_watched_p1');
    ls.failKeys.add('ganime_resume_web_p1');
    ls.failKeys.add('ganime_unwatched_p1');
    ls.failKeys.add('ganime_mylist_p1');

    assert.strictEqual(ctx.Storage.setLocalStatus('a1', null), false);
    assert.strictEqual(ctx.Storage.getLocalEntry('a1').status, 'Watching');
    assert.strictEqual(ctx.Storage.toggleSavedEp('a2', 1), false);
    assert.strictEqual(ctx.Storage.setWatchedEps('a1', [1]), false);
    assert.strictEqual(ctx.Storage.toggleWatched('a1', 1), false);
    assert.strictEqual(ctx.Storage.clearResume('a1'), false);
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a1', title: 'Show 1', duration: 24 }, 1, 0, 1440), false);
    assert.strictEqual(ctx.Storage.setUnwatched('a3', false), false);
    assert.strictEqual(ctx.Storage.toggleMyList('a4'), false);
    assert.strictEqual(ctx.Storage.removeFromLibraryAndReset('a1'), false);
    assert.deepStrictEqual(tombstones, [], 'No tombstones may be created on failed writes');
});

test('Storage.saveSettings rolls back value when settings_ts write fails', () => {
    const { ctx, ls } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    assert.strictEqual(ctx.Storage.saveSettings({ accentId: 'blue' }), true);
    ls.failKeys.add('ganime_settings_ts_p1');
    assert.strictEqual(ctx.Storage.saveSettings({ accentId: 'green' }), false);
    assert.strictEqual(ctx.Storage.getSettings().accentId, 'blue');
});

test('Storage.saveEpDesign handles quota failure without throwing', () => {
    const { ctx, ls } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    ls.failKeys.add('ganime_ep_design');
    assert.strictEqual(ctx.Storage.saveEpDesign('list'), false);
});

// ---------------------------------------------------------------------------
// 3. Profile deletion safety & rollback
// ---------------------------------------------------------------------------
test('Profile deletion rolls back when addon transfer or tombstone write fails', () => {
    const { ctx, ls, tombstones } = createEnv();
    ctx.App = { renderProfiles() {}, openManageProfilesModal() {}, closeModal() {}, showProfilePicker() {}, openAddProfile() {} };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/profiles.js');
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([
        { id: 'p1', name: 'Primary', isPrimary: true, usePrimaryAddons: false },
        { id: 'p2', name: 'Secondary', isPrimary: false, usePrimaryAddons: false }
    ]);
    ctx.Storage.setActiveProfileId('p2');
    ctx.Storage.saveAddons([{ id: 'ad1', manifestUrl: 'https://a.test/manifest.json', enabled: true, addedAt: 1 }], 'p1');
    ctx.Storage.saveAddons([{ id: 'ad2', manifestUrl: 'https://b.test/manifest.json', enabled: true, addedAt: 2 }], 'p2');

    // Case A: addon transfer fails -> profiles rolled back, p1 addons untouched, no tombstone
    ls.failKeys.add('ganime_addons_p2');
    assert.strictEqual(ctx.App._doDeleteProfile('p1'), false);
    assert.strictEqual(ctx.Storage.getProfiles().length, 2);
    assert.strictEqual(ctx.Storage.getProfiles()[0].isPrimary, true);
    assert.strictEqual(ctx.Storage.getAddons('p1').length, 1);
    assert.strictEqual(tombstones.length, 0);

    // Case B: tombstone write fails -> profiles AND p2 addons rolled back
    ls.failKeys.clear();
    ctx.Sync.recordDeleted = () => false;
    assert.strictEqual(ctx.App._doDeleteProfile('p1'), false);
    assert.strictEqual(ctx.Storage.getProfiles().length, 2);
    assert.strictEqual(ctx.Storage.getProfiles()[0].isPrimary, true);
    assert.strictEqual(ctx.Storage.getAddons('p1').length, 1);
    assert.strictEqual(ctx.Storage.getAddons('p2').length, 1);
    assert.strictEqual(ctx.Storage.getAddons('p2')[0].id, 'ad2');
});

// ---------------------------------------------------------------------------
// 4. Cloud sync partial-write failure handling
// ---------------------------------------------------------------------------
test('Sync.applyDoc and _syncNowInner report errors on partial storage failure', async () => {
    const { ctx, ls } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firestore.js', 'Sync');
    ctx.FirebaseAuth = { getValidIdToken: async () => 'tok' };
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    const cloudDoc = {
        version: 2,
        profiles: [{ id: 'p1', name: 'Cloud', isPrimary: true }],
        byProfile: { p1: { settings: { accentId: 'blue' }, watched: { a1: { eps: [1] } }, locallib: {}, mylist: [], addons: [] } },
        deleted: {}
    };
    ls.failKeys.add('ganime_watched_p1');
    const applyRes = ctx.Sync.applyDoc(cloudDoc);
    assert.strictEqual(applyRes.ok, false);
    assert(applyRes.failures.some(f => f.startsWith('watched:')));

    ctx.Sync._getCloudMeta = async () => ({ doc: cloudDoc, updateTime: 't1' });
    const syncRes = await ctx.Sync._syncNowInner({});
    assert.strictEqual(syncRes.status, 'error');
    assert.strictEqual(ctx.Sync._dirty, true);
});

// ---------------------------------------------------------------------------
// 5. Background addon healing isolation
// ---------------------------------------------------------------------------
test('Background addon healing does not leak across profiles or overwrite newer enabled/addedAt', async () => {
    const { ctx } = createEnv();
    ctx.App = { esc: v => String(v || '') };
    let resolveFetch;
    ctx.Addons = { fetchManifest: () => new Promise(res => { resolveFetch = res; }) };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/addon-manager.js');
    load(ctx, 'js/app/streams.js');
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([
        { id: 'p1', name: 'A', isPrimary: true, usePrimaryAddons: false },
        { id: 'p2', name: 'B', isPrimary: false, usePrimaryAddons: false }
    ]);
    const url = 'https://addon.example/manifest.json';
    ctx.Storage.saveAddons([{ id: 'x', name: 'X', manifestUrl: url, enabled: true, addedAt: 1, idPrefixes: [] }], 'p1');
    ctx.Storage.saveAddons([{ id: 'x', name: 'X', manifestUrl: url, enabled: false, addedAt: 2, idPrefixes: [] }], 'p2');

    ctx.Storage.setActiveProfileId('p1');
    ctx.App._healAddonsInBackground(ctx.Storage.getAddons('p1'));
    // Switch to Profile B before Profile A's fetch completes
    ctx.Storage.setActiveProfileId('p2');
    resolveFetch({ id: 'x', name: 'X-Healed', manifestUrl: url, idPrefixes: ['tt'] });
    await new Promise(r => setTimeout(r, 20));

    const p2Addon = ctx.Storage.getAddons('p2')[0];
    assert.strictEqual(p2Addon.enabled, false);
    assert.strictEqual(p2Addon.addedAt, 2);
    assert.strictEqual(p2Addon.name, 'X');

    // Now test same-profile live enabled flag preservation
    ctx.Storage.setActiveProfileId('p1');
    ctx.App._healAddonsInBackground(ctx.Storage.getAddons('p1'));
    const cur = ctx.Storage.getAddons('p1');
    cur[0].enabled = false;
    ctx.Storage.saveAddons(cur, 'p1');
    resolveFetch({ id: 'x', name: 'X-Healed', manifestUrl: url, idPrefixes: ['tt'] });
    await new Promise(r => setTimeout(r, 20));
    const p1Addon = ctx.Storage.getAddons('p1')[0];
    assert.strictEqual(p1Addon.enabled, false, 'Live enabled toggle must survive healing');
    assert.strictEqual(p1Addon.idPrefixes[0], 'tt');
});

// ---------------------------------------------------------------------------
// 6. Sources stable identity, sorting, filters, pinning, Last Used, Play Best, External player
// ---------------------------------------------------------------------------
function makeFakeEl(tag = 'div') {
    const attrs = {};
    const children = [];
    const classes = new Set();
    let _innerHTML = '';
    const el = {
        tagName: tag.toUpperCase(),
        dataset: {},
        style: {},
        children,
        parentElement: null,
        isConnected: true,
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)),
            remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
            contains: x => classes.has(x)
        },
        get className() { return [...classes].join(' '); },
        set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        appendChild(ch) {
            if (ch.parentElement && ch.parentElement.children) {
                const i = ch.parentElement.children.indexOf(ch);
                if (i >= 0) ch.parentElement.children.splice(i, 1);
            }
            ch.parentElement = el;
            children.push(ch);
            return ch;
        },
        insertBefore(ch, ref) {
            const idx = children.indexOf(ref);
            ch.parentElement = el;
            if (idx >= 0) children.splice(idx, 0, ch); else children.push(ch);
            return ch;
        },
        remove() {
            if (el.parentElement) {
                const i = el.parentElement.children.indexOf(el);
                if (i >= 0) el.parentElement.children.splice(i, 1);
                el.parentElement = null;
            }
            el.isConnected = false;
        },
        closest() { return null; },
        querySelectorAll(sel) {
            const out = [];
            const walk = node => {
                for (const c of node.children) {
                    if (matchesSimple(c, sel)) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        get innerHTML() { return _innerHTML; },
        set innerHTML(html) {
            _innerHTML = String(html || '');
            children.length = 0;
            // Parse stream-group / stream-card shells for identity reconciliation test
            const cardRe = /<div class="stream-card[^"]*" data-source-index="(\d+)" data-stream-key="([^"]*)" onclick="([^"]*)">/g;
            let m;
            const grpRe = /<div class="stream-group([^"]*)" data-group-idx="([^"]*)" data-stream-sig="([^"]*)">/g;
            const groups = [];
            while ((m = grpRe.exec(_innerHTML)) !== null) {
                const g = makeFakeEl('div');
                g.className = 'stream-group' + m[1];
                g.dataset.groupIdx = m[2];
                g.dataset.streamSig = m[3];
                const head = makeFakeEl('div');
                head.className = 'stream-group-head';
                g.appendChild(head);
                groups.push(g);
            }
            if (groups.length === 1) {
                while ((m = cardRe.exec(_innerHTML)) !== null) {
                    const c = makeFakeEl('div');
                    c.className = 'stream-card';
                    c.dataset.sourceIndex = m[1];
                    c.dataset.streamKey = m[2];
                    c.setAttribute('onclick', m[3]);
                    groups[0].appendChild(c);
                }
                groups[0].parentElement = el;
                children.push(groups[0]);
            } else if (!groups.length && _innerHTML.includes('stream-card')) {
                while ((m = cardRe.exec(_innerHTML)) !== null) {
                    const c = makeFakeEl('div');
                    c.className = 'stream-card';
                    c.dataset.sourceIndex = m[1];
                    c.dataset.streamKey = m[2];
                    c.setAttribute('onclick', m[3]);
                    c.parentElement = el;
                    children.push(c);
                }
            }
        }
    };
    return el;
}

function matchesSimple(el, sel) {
    if (sel === '.stream-card') return el.classList.contains('stream-card');
    if (sel === '.stream-card[data-stream-key]') return el.classList.contains('stream-card') && 'streamKey' in el.dataset;
    if (sel === '.stream-group') return el.classList.contains('stream-group');
    if (sel === '.stream-group[data-group-idx]') return el.classList.contains('stream-group') && 'groupIdx' in el.dataset;
    const gm = /^\.stream-group\[data-group-idx="([^"]+)"\]$/.exec(sel);
    if (gm) return el.classList.contains('stream-group') && el.dataset.groupIdx === gm[1];
    if (sel === '.stream-group-head') return el.classList.contains('stream-group-head');
    if (sel === '#streamList') return el.id === 'streamList';
    if (sel === 'p.text-secondary') return el.tagName === 'P' && el.classList.contains('text-secondary');
    return false;
}

test('Sources incremental reconciliation maps cards by stable stream key after sorting & late addon arrival', () => {
    const streamListEl = makeFakeEl('div');
    streamListEl.id = 'streamList';
    const box = makeFakeEl('div');
    box.id = 'screen-streams';
    const doc = {
        hidden: false,
        visibilityState: 'visible',
        addEventListener() {},
        getElementById(id) { return id === 'screen-streams' ? box : (id === 'streamList' ? streamListEl : null); },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement: tag => makeFakeEl(tag)
    };
    const { ctx } = createEnv({}, { document: doc });
    ctx.App = {
        esc: v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'),
        _escEp: v => String(v ?? ''),
        titleById: () => ({ id: 'a1', title: 'Test Anime', type: 'TV', poster: '' }),
        _safeImgUrl: u => u || '',
        openPopover(opts) { ctx._lastPopover = opts; }
    };
    let externalPicked = '';
    ctx.PlayerPlus = { openExternalPicker: url => { externalPicked = url; } };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/streams.js');
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');

    const streamA = { name: 'AddonB\n1080p', title: 'Big Release\n👤 50 💾 2.0 GB ⚙ SubsPlease', url: 'https://v.test/A.mp4' };
    const streamB = { name: 'AddonB\n720p', title: 'Small AAC Release\n👤 10 💾 0.4 GB ⚙ SubsPlease', url: 'https://v.test/B.mp4' };
    const lateStream = { name: 'AddonA\n1080p', title: 'Late AAC\n👤 99 💾 1.0 GB ⚙ Erai-raws', url: 'https://v.test/L.mp4' };

    ctx.App.streamsState = {
        titleId: 'a1', episode: 1, tab: 'all', supportedOnly: false, loading: true, flat: [],
        addons: [{ name: 'AddonA' }, { name: 'AddonB' }],
        groups: [{ idx: 1, addon: { name: 'AddonB', logo: '' }, streams: [streamA, streamB], done: true }]
    };

    // Initial render
    ctx.App.renderStreams();
    // Simulate incremental container with existing streamList
    box.children.length = 0;
    streamListEl.innerHTML = '';
    const gEl = makeFakeEl('div');
    gEl.className = 'stream-group';
    gEl.dataset.groupIdx = '1';
    const cardA = makeFakeEl('div'); cardA.className = 'stream-card'; cardA.dataset.sourceIndex = '0'; cardA.dataset.streamKey = 'url:https://v.test/A.mp4';
    const cardB = makeFakeEl('div'); cardB.className = 'stream-card'; cardB.dataset.sourceIndex = '1'; cardB.dataset.streamKey = 'url:https://v.test/B.mp4';
    const head = makeFakeEl('div'); head.className = 'stream-group-head';
    gEl.appendChild(head); gEl.appendChild(cardA); gEl.appendChild(cardB);
    streamListEl.appendChild(gEl);
    box.appendChild(streamListEl);
    box.dataset.renderKey = 'a1|1|all|0|1';

    // User sorts by smallest (B comes before A) AND late AddonA arrives at idx 0
    ctx.App.streamsState.groups.push({ idx: 0, addon: { name: 'AddonA', logo: '' }, streams: [lateStream], done: true });
    ctx.App.setStreamSort('smallest');

    // Verify exact stream-key -> st.flat index binding!
    const idxA = Number(cardA.dataset.sourceIndex);
    const idxB = Number(cardB.dataset.sourceIndex);
    assert.strictEqual(ctx.App.streamsState.flat[idxA].stream.url, 'https://v.test/A.mp4', 'Card A must STILL point to stream A');
    assert.strictEqual(ctx.App.streamsState.flat[idxB].stream.url, 'https://v.test/B.mp4', 'Card B must STILL point to stream B');
    assert(idxB < idxA, 'Smallest sort must place B before A');

    // Best match restores original ranked order (A before B)
    ctx.App.setStreamSort('best');
    assert(Number(cardA.dataset.sourceIndex) < Number(cardB.dataset.sourceIndex), 'Best match must restore A before B');

    // Filtered Play Best honors active filter chip
    ctx.App.toggleStreamFilterChip('720p');
    let played = '';
    ctx.Player = { open: url => { played = url; } };
    ctx.App.playBestStream();
    assert.strictEqual(played, 'https://v.test/B.mp4', 'Play Best must respect active 720p filter');

    // openSourceActions offers External player for the exact stream
    ctx.App.openSourceActions({ currentTarget: { closest: () => cardB } });
    const ext = ctx._lastPopover.items.find(x => x.label === 'External player');
    assert(ext, 'External player action must exist in openSourceActions popover');
    ext.onClick();
    assert.strictEqual(externalPicked, 'https://v.test/B.mp4');
});

// ---------------------------------------------------------------------------
// 7. Collection deletion race
// ---------------------------------------------------------------------------
test('deleteCollection preserves concurrent cloud addition and respects scope', async () => {
    const { ctx } = createEnv();
    let resolveConfirm;
    ctx.UI.confirm = () => new Promise(res => { resolveConfirm = res; });
    ctx.App = {
        esc: v => String(v || ''),
        updateSetting(k, v) { return ctx.Storage.updateSetting(k, v) !== false; },
        renderCollections() {},
        collectionPicker() {},
        openModal() {}
    };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/home.js');
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Storage.updateSetting('websiteCollections', [
        { id: 'cA', name: 'A', order: 0, updatedAt: 1, items: [] },
        { id: 'cB', name: 'B', order: 1, updatedAt: 1, items: [] }
    ]);

    const delP = ctx.App.deleteCollection(0, false);
    // Cloud adds C while confirm dialog is open
    ctx.Storage.updateSetting('websiteCollections', [
        { id: 'cA', name: 'A', order: 0, updatedAt: 1, items: [] },
        { id: 'cB', name: 'B', order: 1, updatedAt: 1, items: [] },
        { id: 'cC', name: 'C', order: 2, updatedAt: 2, items: [] }
    ]);
    resolveConfirm(true);
    assert.strictEqual(await delP, true);
    const ids = ctx.Storage.getSettings().websiteCollections.map(c => c.id);
    assert.deepStrictEqual(ids, ['cB', 'cC'], 'Collection C must NOT be lost');

    // Account switch mid-confirm cancels deletion
    ctx.UI.confirm = () => new Promise(res => { resolveConfirm = res; });
    const delP2 = ctx.App.deleteCollection(0, false);
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u-other', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 999999 });
    resolveConfirm(true);
    assert.strictEqual(await delP2, false);
});

// ---------------------------------------------------------------------------
// 8. Search stale request invalidation, Safari testAddons, Backup validation, SW, Library
// ---------------------------------------------------------------------------
test('Search renderSearchSections invalidates pending request ID', async () => {
    const resultsEl = { innerHTML: '' };
    const { ctx } = createEnv({}, {
        document: {
            getElementById: id => id === 'searchResults' ? resultsEl : null,
            addEventListener() {},
            querySelector() { return null; },
            querySelectorAll() { return []; }
        }
    });
    ctx.App = {
        closeSearchSort() {},
        _searchFilters() { return { q: 'naruto', genres: [], tags: [] }; },
        _browseReqId: 0
    };
    let rejectBrowse = null;
    load(ctx, 'js/app/search.js');
    ctx.App._cachedBrowse = () => new Promise((_, rej) => { rejectBrowse = rej; });
    ctx.App.searchState = { q: 'naruto', genres: [], tags: [], year: '', season: '', format: '', status: '', country: '' };
    ctx.App.searchTimer = null;

    const p = ctx.App.runBrowse();
    await new Promise(r => setTimeout(r, 0));
    ctx.App.searchState.q = '';
    await ctx.App.renderSearchSections();
    const afterClear = resultsEl.innerHTML;
    assert(afterClear.includes('Find your next anime'));
    assert(typeof rejectBrowse === 'function', '_cachedBrowse must have been called');
    rejectBrowse(new Error('network down'));
    await p;
    assert.strictEqual(resultsEl.innerHTML, afterClear, 'Stale error must not overwrite empty search screen');
});

test('testAddons works on Safari < 16 without AbortSignal.timeout', async () => {
    const { ctx } = createEnv({}, {
        AbortSignal: undefined,
        fetch: async () => ({ ok: true, status: 200 })
    });
    ctx.Config.ACCENT_PRESETS = [{ id: 'red', color: '#e11d48', secondary: '#fb7185' }];
    const out = { innerHTML: '' };
    ctx.UI.bestOnAccent = () => '#ffffff';
    ctx.UI._customModal = () => ({ wrap: { querySelector: sel => sel === '#gaAddonResults' ? out : { addEventListener() {} } }, close() {} });
    ctx.addEventListener = () => {};
    ctx.document.documentElement = { style: { setProperty() {}, removeProperty() {} } };
    ctx.document.body = { classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, prepend() {}, append() {}, appendChild() {} };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/enhancements.js', 'GAnimePlus');
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Storage.saveAddons([{ id: 'a1', name: 'Test', manifestUrl: 'https://t.test/manifest.json', enabled: true }], 'p1');
    await ctx.GAnimePlus.testAddons();
    assert(out.innerHTML.includes('✓'), 'Healthy addon must succeed without AbortSignal.timeout');
});

test('ui-core _validateBackupRecord rejects malformed inner records', () => {
    const { ctx } = createEnv();
    ctx.addEventListener = () => {};
    ctx.document.body = { classList: { toggle() {}, add() {}, remove() {} }, prepend() {}, append() {}, appendChild() {} };
    load(ctx, 'js/ui-core.js', 'UI');
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_profiles_u1', 'ganime_profiles_u1', [{ id: 'p1', name: 'Ok', isPrimary: true }]), true);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_profiles_u1', 'ganime_profiles_u1', [{ id: 'p1', isPrimary: 'yes' }]), false);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_addons_p1', 'ganime_profiles_u1', [{ enabled: true }]), false);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_watched_p1', 'ganime_profiles_u1', { a1: { eps: ['bad'] } }), false);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_resume_web_p1', 'ganime_profiles_u1', { a1: { ep: null, seconds: 100 } }), false);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_resume_web_p1', 'ganime_profiles_u1', { a1: { ep: 1, seconds: 120 } }), true);
    assert.strictEqual(ctx.UI._validateBackupRecord('ganime_settings_ts_p1', 'ganime_profiles_u1', { accentId: 'bad' }), false);
});

test('Enhancements hero swipe bound once, no duplicate countdown chip, Library no dupes, Credits & SW v78', () => {
    const enh = read('js/enhancements.js');
    assert(enh.includes("hero.dataset.swipeBound !== '1'"), 'hero swipe listeners must be guarded');
    assert(!enh.includes('ga-air-chip'), 'duplicate airing countdown chip must be removed');
    assert(!enh.includes('const origRenderStreams'), 'stale renderStreams wrapper must be removed');

    const lib = read('js/app/library.js');
    assert.strictEqual((lib.match(/^\s*setLibrarySort\s*\(/gm) || []).length, 1, 'duplicate setLibrarySort must be removed');
    assert.strictEqual((lib.match(/^\s*toggleLibrarySortMenu\s*\(/gm) || []).length, 1, 'duplicate toggleLibrarySortMenu must be removed');

    const settings = read('js/app/settings.js');
    assert(settings.includes('Libmedia (patched)'), 'Credits must identify patched Libmedia as active engine');
    assert(settings.includes('movi-player by MrUjjwalG'), 'Historical movi-player credit must remain');

    const sw = read('sw.js');
    assert(sw.includes("const CACHE = 'ganime-shell-v79';"), 'SW must be ganime-shell-v79');
    assert(sw.includes("k.startsWith('ganime-shell-') && k !== CACHE"), 'SW activate must delete only ganime-shell-* caches');
    assert(!/\.then\(\(\) => self\.skipWaiting\(\)\)\s*\.catch\(\(\) => \{\}\)/.test(sw), 'SW install must not silently swallow precache failures');
});

// ---------------------------------------------------------------------------
// 9. Follow-up patch regressions: tombstone rollback, meta failures, partial multi-store, DOM churn
// ---------------------------------------------------------------------------
test('Successful local deletion rolls back when Sync.recordDeleted returns false or throws', async () => {
    const { ctx, toasts } = createEnv();
    ctx.App = { esc: v => String(v || ''), addonStatus(m) { toasts.push({ msg: m, kind: 'status' }); }, openSettingsPage() {}, settingsPage: 'addons', renderContinueWatching() {} };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/addon-manager.js');
    load(ctx, 'js/app/home.js');
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Storage.saveAddons([{ id: 'ad1', name: 'Addon1', manifestUrl: 'https://a.test/manifest.json', enabled: true, addedAt: 1 }], 'p1');
    ctx.Storage.setLocalStatus('a1', 'Watching', { title: 'Show 1' });
    ctx.Storage.toggleSavedEp('a2', 1, { title: 'Show 2' });
    ctx.Storage.setWatchedEps('a1', [1, 2, 3], { title: 'Show 1' });
    ctx.Storage.saveResume({ id: 'a1', title: 'Show 1', duration: 24 }, 1, 300, 1440);
    ctx.Storage.setUnwatched('a3', true);
    ctx.Storage.toggleMyList('a4');
    ctx.Storage._write('ganime_cw_dismissed_p1', { a5: Date.now() });

    // Mode A: recordDeleted returns false
    ctx.Sync.recordDeleted = () => false;
    assert.strictEqual(await ctx.App.removeAddon(0), false);
    assert.strictEqual(ctx.Storage.getAddons('p1').length, 1, 'addon must roll back when tombstone returns false');
    assert.strictEqual(ctx.Storage.setLocalStatus('a1', null), false);
    assert.strictEqual(ctx.Storage.getLocalEntry('a1').status, 'Watching');
    assert.strictEqual(ctx.Storage.toggleSavedEp('a2', 1), false);
    assert.deepStrictEqual(ctx.Storage.getLocalEntry('a2').savedEps, [1]);
    assert.strictEqual(ctx.Storage.setWatchedEps('a1', [1]), false);
    assert.deepStrictEqual(ctx.Storage.getWatched('p1').a1.eps, [1, 2, 3]);
    assert.strictEqual(ctx.Storage.toggleWatched('a1', 2), false);
    assert.deepStrictEqual(ctx.Storage.getWatched('p1').a1.eps, [1, 2, 3]);
    assert.strictEqual(ctx.Storage.clearResume('a1'), false);
    assert.strictEqual(ctx.Storage.resumePositions('p1').a1.seconds, 300);
    assert.strictEqual(ctx.Storage.saveResume({ id: 'a1', title: 'Show 1', duration: 24 }, 1, 0, 1440), false);
    assert.strictEqual(ctx.Storage.resumePositions('p1').a1.seconds, 300);
    assert.strictEqual(ctx.Storage.setUnwatched('a3', false), false);
    assert(ctx.Storage.getUnwatched('p1').a3);
    assert.strictEqual(ctx.Storage.toggleMyList('a4'), false);
    assert(ctx.Storage.getMyList('p1').includes('a4'));
    assert.strictEqual(ctx.App.restoreCw('a5'), false);
    assert(ctx.App._cwDismissed().a5);

    // Mode B: recordDeleted throws
    ctx.Sync.recordDeleted = () => { throw new Error('disk full'); };
    assert.strictEqual(await ctx.App.removeAddon(0), false);
    assert.strictEqual(ctx.Storage.getAddons('p1').length, 1, 'addon must roll back when tombstone throws');
    assert.strictEqual(ctx.Storage.setLocalStatus('a1', null), false);
    assert.strictEqual(ctx.Storage.getLocalEntry('a1').status, 'Watching');
    assert.strictEqual(ctx.App.restoreCw('a5'), false);
    assert(ctx.App._cwDismissed().a5);
});

test('Partial multi-store deletion rolls back only failed store + its partial tombstones and warns caller', async () => {
    const { ctx, ls, toasts } = createEnv();
    ctx.App = { esc: v => String(v || ''), renderContinueWatching() {}, renderLibrary() {}, currentScreen: 'screen-home' };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firestore.js', 'Sync');
    load(ctx, 'js/app/home.js');
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');
    ctx.Storage.setLocalStatus('a9', 'Watching', { title: 'Partial' });
    ctx.Storage.saveResume({ id: 'a9', title: 'Partial', duration: 24 }, 1, 240, 1440);
    ctx.Storage.setWatchedEps('a9', [1, 2], { title: 'Partial' });

    // Succeed on resumes + watched ep 1, FAIL on watched ep 2, succeed on locallib
    const origRec = ctx.Sync.recordDeleted.bind(ctx.Sync);
    ctx.Sync.recordDeleted = (kind, pid, key, subkey) => {
        if (kind === 'watched' && subkey === 2) return false;
        return origRec(kind, pid, key, subkey);
    };

    const ok = await ctx.App.cwRemoveTitle('a9');
    assert.strictEqual(ok, false, 'cwRemoveTitle must report partial failure');
    assert(toasts.some(t => /Some data could not be removed/.test(t.msg)), 'cwRemoveTitle must toast warning');
    assert.strictEqual(ctx.Storage.resumePositions('p1').a9, undefined, 'succeeded resume delete remains deleted');
    assert.strictEqual(ctx.Storage.getLocalEntry('a9'), null, 'succeeded locallib delete remains deleted');
    assert.deepStrictEqual(ctx.Storage.getWatched('p1').a9.eps, [1, 2], 'failed watched delete must roll back completely');
    const del = JSON.parse(ls.getItem('ganime_deleted_u1') || '{}');
    assert(del.resumes && del.resumes.p1 && del.resumes.p1.a9, 'resume tombstone must remain');
    assert(del.locallib && del.locallib.p1 && del.locallib.p1.a9, 'locallib tombstone must remain');
    assert(!(del.watched && del.watched.p1 && del.watched.p1.a9 && del.watched.p1.a9[1]), 'partial watched ep 1 tombstone must be rolled back');
});

test('_saveMeta/_touchMeta failures propagate through applyDoc, _pushOnlyInner, and _syncNowInner', async () => {
    const { ctx, ls } = createEnv();
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/firestore.js', 'Sync');
    ctx.FirebaseAuth = { getValidIdToken: async () => 'tok' };
    ctx.Storage.saveAuthState({ signedIn: true, isGuest: false, uid: 'u1', idToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 });
    ctx.Storage.saveProfiles([
        { id: 'p1', name: 'Dup', isPrimary: true },
        { id: 'p2', name: 'Dup', isPrimary: true }
    ]);
    ctx.Storage.setActiveProfileId('p1');

    ls.failKeys.add('ganime_sync_meta_u1');
    assert.strictEqual(ctx.Sync._saveMeta({ profiles: 123, byProfile: {} }), false);
    assert.strictEqual(ctx.Sync._touchMeta('p1', 'watched', 123), false);

    const applyRes = ctx.Sync.applyDoc({
        version: 2,
        _profilesTs: 999,
        profiles: [{ id: 'p1', name: 'Main', isPrimary: true }],
        byProfile: { p1: { settings: {}, watched: {}, locallib: {}, mylist: [], addons: [], _ts: { watched: 888 } } },
        deleted: {}
    });
    assert.strictEqual(applyRes.ok, false);
    assert(applyRes.failures.includes('meta:p1:watched'));
    assert(applyRes.failures.includes('meta:profiles'));

    // Both _pushOnlyInner and _syncNowInner must catch applyDoc(local) failure after _normalizeProfiles
    ctx.Sync._getCloudMeta = async () => ({ doc: null, updateTime: null });
    ctx.Sync._normalizeProfiles = () => true;
    ctx.Sync.applyDoc = () => ({ ok: false, failures: ['meta:profiles'] });
    const pushRes = await ctx.Sync._pushOnlyInner({});
    assert.strictEqual(pushRes.status, 'error');
    assert.strictEqual(ctx.Sync._dirty, true);
    const syncRes = await ctx.Sync._syncNowInner({});
    assert.strictEqual(syncRes.status, 'error');
    assert.strictEqual(ctx.Sync._dirty, true);
});

test('Sources incremental render skips redundant appendChild on unchanged card/group nodes', () => {
    const streamListEl = makeFakeEl('div');
    streamListEl.id = 'streamList';
    const box = makeFakeEl('div');
    box.id = 'screen-streams';
    const doc = {
        hidden: false,
        visibilityState: 'visible',
        addEventListener() {},
        getElementById(id) { return id === 'screen-streams' ? box : (id === 'streamList' ? streamListEl : null); },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement: tag => makeFakeEl(tag)
    };
    const { ctx } = createEnv({}, { document: doc });
    ctx.App = {
        esc: v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'),
        _escEp: v => String(v ?? ''),
        titleById: () => ({ id: 'a1', title: 'Test Anime', type: 'TV', poster: '' }),
        _safeImgUrl: u => u || ''
    };
    load(ctx, 'js/storage.js', 'Storage');
    load(ctx, 'js/app/streams.js');
    ctx.Storage.saveProfiles([{ id: 'p1', name: 'Main', isPrimary: true }]);
    ctx.Storage.setActiveProfileId('p1');

    const sA = { name: 'AddonA\n1080p', title: 'A\n👤 50 💾 2.0 GB ⚙ SubsPlease', url: 'https://v.test/A.mp4' };
    const sB = { name: 'AddonA\n720p', title: 'B\n👤 10 💾 0.4 GB ⚙ SubsPlease', url: 'https://v.test/B.mp4' };
    ctx.App.streamsState = {
        titleId: 'a1', episode: 1, tab: 'all', supportedOnly: false, loading: true, flat: [],
        addons: [{ name: 'AddonA' }],
        groups: [{ idx: 0, addon: { name: 'AddonA', logo: '' }, streams: [sA, sB], done: false }]
    };

    const gEl = makeFakeEl('div');
    gEl.className = 'stream-group';
    gEl.dataset.groupIdx = '0';
    const cardA = makeFakeEl('div'); cardA.className = 'stream-card'; cardA.dataset.sourceIndex = '0'; cardA.dataset.streamKey = 'url:https://v.test/A.mp4';
    const cardB = makeFakeEl('div'); cardB.className = 'stream-card'; cardB.dataset.sourceIndex = '1'; cardB.dataset.streamKey = 'url:https://v.test/B.mp4';
    const head = makeFakeEl('div'); head.className = 'stream-group-head';
    gEl.appendChild(head); gEl.appendChild(cardA); gEl.appendChild(cardB);
    streamListEl.appendChild(gEl);
    box.appendChild(streamListEl);
    box.dataset.renderKey = 'a1|1|all|0|1';

    let groupAppends = 0, cardAppends = 0;
    const origListAppend = streamListEl.appendChild.bind(streamListEl);
    const origGroupAppend = gEl.appendChild.bind(gEl);
    streamListEl.appendChild = ch => { groupAppends++; return origListAppend(ch); };
    gEl.appendChild = ch => { cardAppends++; return origGroupAppend(ch); };

    ctx.App.streamsState.groups[0].done = true;
    ctx.App.renderStreams();
    assert.strictEqual(groupAppends, 0, 'Unchanged group node must not be re-appended');
    assert.strictEqual(cardAppends, 0, 'Unchanged card nodes must not be re-appended');
});

(async () => {
    for (const t of queue) {
        try {
            await t.fn();
            passed++;
            console.log('PASS:', t.name);
        } catch (err) {
            failed++;
            console.error('FAIL:', t.name, '\n ', err && err.stack || err);
        }
    }
    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})();
