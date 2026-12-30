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
        clear: () => { map.clear(); },
        _dump: () => Object.fromEntries(map.entries())
    };
}

function makeSandbox(opts = {}) {
    const localStorage = createMockStorage();
    const sessionStorage = createMockStorage();
    const modals = [];
    const toasts = [];
    const location = Object.assign({
        origin: 'https://ganime.pages.dev',
        protocol: 'https:',
        href: 'https://ganime.pages.dev/',
        pathname: '/',
        search: '',
        hash: '',
        replace(u) { this._replaced = u; }
    }, opts.location || {});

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
        URLSearchParams,
        encodeURIComponent,
        decodeURIComponent,
        parseInt,
        isNaN,
        isFinite,
        setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 1000 && t && typeof t.unref === 'function') t.unref(); return t; },
        clearTimeout,
        AbortController,
        localStorage,
        sessionStorage,
        navigator: { userAgent: opts.ua || 'Mozilla/5.0' },
        location,
        window: null,
        document: {
            visibilityState: 'visible',
            addEventListener() {},
            getElementById: () => null
        },
        fetch: opts.fetch || (async () => { throw new Error('unexpected fetch'); }),
        Config: {
            OAUTH: {
                ANILIST_CLIENT_ID: 'al-default',
                SIMKL_CLIENT_ID: 'sk-default',
                MAL_CLIENT_ID: 'mal-default',
                RELAY_URL: 'https://relay.example.test'
            }
        },
        UI: { toast: (m, t) => toasts.push({ m, t }) },
        App: {
            currentScreen: 'screen-home',
            _escEp: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
            esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
            openModal: (html) => modals.push(html),
            closeModal: () => {},
            renderLibrary: () => {},
            renderSettings: () => {},
            _landAfterOAuth: () => {},
            _stashOAuthReturn: () => {},
            cacheTitles: () => {},
            _libState: () => ({}),
            _libConnected: () => true,
            _libConn: () => null,
            _libContext: () => 'ctx'
        },
        _modals: modals,
        _toasts: toasts,
        _localStorage: localStorage,
        _sessionStorage: sessionStorage
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    return ctx;
}

function loadScripts(ctx, files) {
    for (const f of files) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    vm.runInContext(`
        if (typeof Storage !== 'undefined') this.Storage = Storage;
        if (typeof AniList !== 'undefined') this.AniList = AniList;
        if (typeof Trackers !== 'undefined') this.Trackers = Trackers;
        if (typeof Tracker !== 'undefined') this.Tracker = Tracker;
    `, ctx);
}

let passed = 0;
async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
}

(async () => {
    // 1. _oauthRedirect() + non-prod origin guard
    await test('_oauthRedirect pinned to https://ganime.pages.dev/app-oauth?provider=<p>', async () => {
        const ctx = makeSandbox({ location: { origin: 'http://localhost:8080', protocol: 'http:' } });
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/app/tracker-connections.js']);
        assert.strictEqual(ctx.App._oauthRedirect('anilist'), 'https://ganime.pages.dev/app-oauth?provider=anilist');
        assert.strictEqual(ctx.App._oauthRedirect('mal'), 'https://ganime.pages.dev/app-oauth?provider=mal');
        assert.strictEqual(ctx.App._oauthRedirect('simkl'), 'https://ganime.pages.dev/app-oauth?provider=simkl');
        assert.strictEqual(ctx.App._canUseBrowserOAuth(), false);
        const startHref = ctx.location.href;
        ctx.App.connectAnilistOneClick();
        assert.strictEqual(ctx.location.href, startHref);
        assert.ok(ctx._modals.length === 1 && ctx._modals[0].includes('ganime.pages.dev'));
    });

    // 2. app-oauth.html routing logic (real inline script)
    await test('app-oauth.html routes app_* / web_* / missing / invalid / XSS safely', async () => {
        const html = read('app-oauth.html');
        const m = html.match(/<script>([\s\S]*?)<\/script>/);
        assert.ok(m, 'inline script exists in app-oauth.html');
        assert.ok(html.includes('name="referrer" content="no-referrer"'));
        assert.ok(html.includes('name="robots" content="noindex"'));
        assert.ok(!/innerHTML/.test(m[1]), 'no innerHTML in app-oauth.html');
        assert.ok(!/<script[^>]+src=/.test(html), 'zero external scripts in app-oauth.html');

        const ctx = makeSandbox();
        const mkEl = () => ({ textContent: '', className: '', attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); } });
        ctx.document = {
            visibilityState: 'visible',
            addEventListener() {},
            getElementById: () => mkEl(),
            createElement: () => mkEl()
        };
        vm.runInContext(m[1], ctx, { filename: 'app-oauth.html' });
        const resolve = ctx.window.__resolveAppOAuthRoute;
        assert.strictEqual(typeof resolve, 'function');

        // Android app_* preserves query + hash (AniList implicit token)
        const android = resolve(
            { search: '?provider=anilist', hash: '#access_token=abc.def.ghi&state=app_123&token_type=Bearer' },
            'Mozilla/5.0 (Linux; Android 14)'
        );
        assert.strictEqual(android.mode, 'app');
        assert.strictEqual(android.isAndroid, true);
        assert.ok(android.targetUrl.startsWith('intent://oauth?provider=anilist#access_token=abc.def.ghi&state=app_123'));
        assert.ok(android.targetUrl.includes('scheme=ganime;package=com.isolated.ganime;end'));
        assert.strictEqual(android.fallbackUrl, 'ganime://oauth?provider=anilist#access_token=abc.def.ghi&state=app_123&token_type=Bearer');

        // iOS app_* uses plain ganime://oauth (NO intent://)
        const ios = resolve(
            { search: '?provider=simkl&code=xyz&state=app_999', hash: '' },
            'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'
        );
        assert.strictEqual(ios.mode, 'app');
        assert.strictEqual(ios.isAndroid, false);
        assert.strictEqual(ios.targetUrl, 'ganime://oauth?provider=simkl&code=xyz&state=app_999');
        assert.ok(!ios.targetUrl.includes('intent://'));

        // web_* redirects to /?provider=... preserving query & hash
        const web = resolve(
            { search: '?provider=mal&code=c1&state=web_abc', hash: '#frag=1' },
            'Mozilla/5.0'
        );
        assert.strictEqual(web.mode, 'web');
        assert.strictEqual(web.targetUrl, '/?provider=mal&code=c1&state=web_abc#frag=1');

        // missing state redirects to web
        const noState = resolve(
            { search: '?provider=anilist', hash: '#access_token=t1' },
            'Mozilla/5.0'
        );
        assert.strictEqual(noState.mode, 'web');
        assert.strictEqual(noState.targetUrl, '/?provider=anilist#access_token=t1');

        // invalid provider / XSS rejected
        const xss = resolve(
            { search: '?provider=' + encodeURIComponent('<script>alert(1)</script>'), hash: '' },
            'Mozilla/5.0'
        );
        assert.strictEqual(xss.mode, 'invalid');
        assert.strictEqual(resolve({ search: '?code=123', hash: '' }, '').mode, 'invalid');
    });

    // 3. web_ CSRF state prefix + missing/mismatched state error modal
    await test('web_ CSRF state round-trip and missing/mismatch error modal', async () => {
        const ctx = makeSandbox();
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/app/tracker-connections.js']);
        ctx.Storage.getActiveProfileId = () => 'p1';
        ctx.App.connectAnilistOneClick();
        const saved = JSON.parse(ctx._sessionStorage.getItem('ganime_oauth_anilist'));
        assert.ok(saved && saved.state && saved.state.startsWith('web_'));
        assert.ok(ctx.location.href.includes('state=' + encodeURIComponent(saved.state)));

        // Missing/mismatched state on Simkl code flow shows error modal and does NOT fetch
        ctx._sessionStorage.clear();
        await ctx.App._finishOAuthCodeFlow('simkl', 'badcode', 'web_wrong');
        assert.ok(ctx._modals.length >= 1);
        assert.ok(ctx._modals[ctx._modals.length - 1].includes('same tab'));
    });

    // 4. Per-pid _simklRefreshing isolation + onCursor targetPid/account guard
    await test('Per-pid _simklRefreshing Map isolation + onCursor targetPid/account guard', async () => {
        const calls = [];
        const resolvers = {};
        const fetchMock = async (url, init) => {
            const body = JSON.parse(init.body || '{}');
            const rt = body.refresh_token;
            calls.push({ url, rt });
            return new Promise((resolve) => {
                resolvers[rt] = resolve;
            });
        };
        const ctx = makeSandbox({ fetch: fetchMock });
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/tracker/core.js', 'js/tracker/outbox.js', 'js/app/tracker-lists.js']);
        ctx.Storage.saveSimklConn({ clientId: 'sk', accessToken: 'oldA', refreshToken: 'rtA', user: { id: 'u1', name: 'A' } }, 'pA');
        ctx.Storage.saveSimklConn({ clientId: 'sk', accessToken: 'oldB', refreshToken: 'rtB', user: { id: 'u2', name: 'B' } }, 'pB');

        const pA1 = ctx.App._simklRefreshAccess(ctx.Storage.getSimklConn('pA'), 'pA');
        const pA2 = ctx.App._simklRefreshAccess(ctx.Storage.getSimklConn('pA'), 'pA');
        const pB1 = ctx.App._simklRefreshAccess(ctx.Storage.getSimklConn('pB'), 'pB');
        assert.strictEqual(ctx.App._simklRefreshing instanceof ctx.Map, true, '_simklRefreshing is a Map');
        assert.strictEqual(ctx.App._simklRefreshing.size, 2, 'two distinct pid flights');
        assert.strictEqual(calls.filter(c => c.rt === 'rtA').length, 1, 'same pid shares single fetch');
        assert.strictEqual(calls.filter(c => c.rt === 'rtB').length, 1, 'different pid runs independently');
        assert.strictEqual(calls.length, 2);

        resolvers.rtA({ ok: true, status: 200, json: async () => ({ access_token: 'newA', refresh_token: 'rtA2', expires_in: 7200, scope: 'public' }) });
        resolvers.rtB({ ok: true, status: 200, json: async () => ({ access_token: 'newB', refresh_token: 'rtB2', expires_in: 7200, scope: 'public' }) });
        assert.strictEqual(await pA1, 'newA');
        assert.strictEqual(await pA2, 'newA');
        assert.strictEqual(await pB1, 'newB');
        assert.strictEqual(ctx.Storage.getSimklConn('pA').scope, 'public');
        assert.strictEqual(ctx.Storage.getSimklConn('pB').accessToken, 'newB');

        // onCursor targetPid guard + account-change guard
        let capturedOpts = null;
        ctx.App.activeTrackerName = () => 'Simkl';
        ctx.Storage.getActiveProfileId = () => 'pA';
        ctx.Trackers.simklLists = async (cid, tok, onDone, opts) => {
            capturedOpts = opts;
            // Switch active profile to pB mid-flight and invoke onCursor
            ctx.Storage.getActiveProfileId = () => 'pB';
            opts.onCursor('cursor-for-pA');
            // Change pA account ID mid-flight and ensure cursor does NOT overwrite new account
            ctx.Storage.saveSimklConn({ clientId: 'sk', accessToken: 'newA2', user: { id: 'u999', name: 'Other' } }, 'pA');
            opts.onCursor('stale-cursor-should-skip');
            return { CURRENT: { name: 'CURRENT', entries: [] } };
        };
        ctx.Tracker._applyPendingOverlay = () => {};
        ctx.Tracker._reconcileFetched = () => {};
        await ctx.App.fetchTrackingLists(true);
        assert.ok(capturedOpts);
        assert.strictEqual(ctx.Storage.getSimklConn('pA').simklActivitiesAt, undefined, 'changed account cursor skipped');
        assert.notStrictEqual(ctx.Storage.getSimklConn('pB').simklActivitiesAt, 'cursor-for-pA', 'pB never polluted');
    });

    // 5. Outbox state machine & provider-aware error classifier
    await test('Outbox classifies 401/403/400/404/409/412/429/GraphQL correctly', async () => {
        const ctx = makeSandbox();
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/tracker/core.js', 'js/tracker/outbox.js']);
        ctx.Storage.getActiveProfileId = () => 'p1';
        ctx.Tracker._openScope = { uid: 'guest', pid: 'p1' };

        // 401 Simkl V1 & V2
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 401, error: 'user_token_failed' } }).kind, 'needs-auth');
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 401, error: 'invalid_token' } }).kind, 'needs-auth');
        // 403 insufficient_scope / oauth2_token_required
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 403, error: 'insufficient_scope' } }).kind, 'needs-auth');
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 403, error: 'oauth2_token_required' } }).kind, 'needs-auth');
        // 400 / 404
        assert.strictEqual(ctx.Tracker.classifyError('AniList', { status: 400, message: 'bad' }).kind, 'failed-permanent');
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 404, error: 'not_found' } }).kind, 'failed-permanent');
        // 409 already_watched
        assert.strictEqual(ctx.Tracker.classifyError('Simkl', { simkl: { status: 409, error: 'already_watched' } }).kind, 'idempotent-success');
        // Simkl 429 rate_limit IGNORES Retry-After (e.g. 86400s daily reset)
        const rl = ctx.Tracker.classifyError('Simkl', { simkl: { status: 429, error: 'rate_limit', retryAfter: '86400' } });
        assert.strictEqual(rl.kind, 'transient');
        assert.strictEqual(rl.retryMs, 2000);
        assert.strictEqual(rl.ignoreRetryAfter, true);
        // Simkl 429 user_limit_exceeded honors Retry-After clamped 60s..24h
        const ul = ctx.Tracker.classifyError('Simkl', { simkl: { status: 429, error: 'user_limit_exceeded', retryAfter: '3600' } });
        assert.strictEqual(ul.kind, 'provider-pause');
        assert.ok(ul.pauseMs > 3500 * 1000 && ul.pauseMs <= 3600 * 1000);
        // Simkl 429 fallback when no Retry-After
        const ulFallback = ctx.Tracker.classifyError('Simkl', { simkl: { status: 429, error: 'app_limit_exceeded' } });
        assert.strictEqual(ulFallback.kind, 'provider-pause');
        assert.ok(ulFallback.pauseMs >= 14 * 60 * 1000 && ulFallback.pauseMs <= 15 * 60 * 1000);
        // Simkl 412 client_id_failed
        const s412 = ctx.Tracker.classifyError('Simkl', { simkl: { status: 412, error: 'client_id_failed' } });
        assert.strictEqual(s412.kind, 'provider-pause');
        assert.ok(s412.pausedUntil > Date.now() + 14 * 60 * 1000);
        // AniList / MAL 429 Retry-After clamp 1..300s
        const al429 = ctx.Tracker.classifyError('AniList', { status: 429, retryAfter: '9999' });
        assert.strictEqual(al429.kind, 'provider-pause');
        assert.ok(al429.pauseMs <= 300 * 1000 && al429.pauseMs >= 299 * 1000);
        const mal429 = ctx.Tracker.classifyError('MyAnimeList', { status: 429 });
        assert.strictEqual(mal429.kind, 'provider-pause');
        assert.ok(mal429.pauseMs >= 59 * 1000 && mal429.pauseMs <= 60 * 1000);
        // AniList HTTP-200 GraphQL errors[]
        const g429 = ctx.AniList._gwParseGqlError({ errors: [{ message: 'Too Many Requests.' }] }, 200);
        assert.strictEqual(g429.status, 429);
        assert.strictEqual(ctx.Tracker.classifyError('AniList', g429).kind, 'provider-pause');
        const g401 = ctx.AniList._gwParseGqlError({ errors: [{ message: 'Invalid token' }] }, 200);
        assert.strictEqual(g401.status, 401);
        assert.strictEqual(ctx.Tracker.classifyError('AniList', g401).kind, 'needs-auth');
        const g404 = ctx.AniList._gwParseGqlError({ errors: [{ message: 'Not Found.', status: 404 }] }, 200);
        assert.strictEqual(g404.status, 404);
        assert.strictEqual(ctx.Tracker.classifyError('AniList', g404).kind, 'failed-permanent');

        // Enqueue 409 does not store an item
        const eq409 = await ctx.Tracker.enqueueOutbox({ id: 'a1', title: 'X' }, 1, 'CURRENT', 'Simkl', 'already', { error: { simkl: { status: 409, error: 'already_watched' } } });
        assert.strictEqual(eq409, null);

        // Enqueue 401 keeps item in needs-auth & syncIndicatorHTML says reconnect to send
        await ctx.Tracker.enqueueOutbox({ id: 'a2', title: 'Y' }, 2, 'CURRENT', 'Simkl', 'expired', { error: { simkl: { status: 401, error: 'invalid_token' } } });
        await ctx.Tracker._refreshOutboxMirror();
        const html = ctx.Tracker.syncIndicatorHTML();
        assert.ok(html.includes('waiting — reconnect to send'), 'needs-auth notice visible: ' + html);
    });

    // 6. Batched Simkl partial not_found.shows isolation
    await test('Simkl batch queue dequeues succeeded shows and isolates not_found.shows', async () => {
        const ctx = makeSandbox({
            fetch: async () => ({
                ok: true,
                status: 200,
                headers: { get: () => null },
                json: async () => ({ not_found: { shows: [{ title: 'Ghost Show', ids: { mal: 999999 } }] } })
            })
        });
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js']);
        ctx.Trackers._simklPostGapMs = 0;
        ctx.Trackers._simklBatchWindowMs = 5;
        const pGood = ctx.Trackers.simklSaveProgress('sk', 'tok', { title: 'Good Show', malId: 123 }, 1, 'CURRENT');
        const pBad = ctx.Trackers.simklSaveProgress('sk', 'tok', { title: 'Ghost Show', malId: 999999 }, 1, 'CURRENT');
        await pGood;
        let badErr = null;
        try { await pBad; } catch (e) { badErr = e; }
        assert.ok(badErr && badErr.simkl && badErr.simkl.status === 404 && badErr.simkl.error === 'not_found');
    });

    // 7. Account-mismatch hold
    await test('Account-mismatch guard holds old-account queue and lets new-account items flush', async () => {
        const ctx = makeSandbox();
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/tracker/core.js', 'js/tracker/outbox.js', 'js/app/tracker-lists.js']);
        ctx.Storage.getActiveProfileId = () => 'p1';
        ctx.Tracker._openScope = { uid: 'guest', pid: 'p1' };
        ctx.Tracker._knownEntryAsync = async () => ({ loaded: true, exists: false, progress: 0, status: null });
        ctx.Tracker._funnelDecision = (prov, t, prog) => ({ action: 'push', progress: prog, status: 'CURRENT' });
        ctx.Tracker._updateCachedEntries = () => {};
        ctx.Tracker._clearPending = () => {};
        const flushedIds = [];
        ctx.Storage.saveAnilistConn({ accessToken: 'tokB', user: { id: 200, name: 'Bob' } }, 'p1');
        ctx.AniList.saveProgress = async (tok, alId, prog) => {
            flushedIds.push(alId);
            return { SaveMediaListEntry: { progress: prog, status: 'CURRENT' } };
        };

        // Seed old-account item (100 / Alice) and legacy untagged item
        await ctx.Tracker.enqueueOutbox({ id: 'old1', anilistId: 111, title: 'Old Show' }, 3, 'CURRENT', 'AniList', 'net', { accountId: '100', username: 'Alice', due: true });
        await ctx.Tracker.enqueueOutbox({ id: 'leg1', anilistId: 222, title: 'Legacy Show' }, 1, 'CURRENT', 'AniList', 'net', { accountId: '', username: '', due: true });

        // Reconnect as Bob (200) replacing Alice (100)
        await ctx.Tracker.onProviderConnected('AniList', { accountId: '200', username: 'Bob' }, { accountId: '100', username: 'Alice' }, 'p1');
        const afterHold = await ctx.Tracker._obAll();
        assert.strictEqual(afterHold.length, 2, 'old items must not be silently dropped');
        afterHold.forEach(x => assert.strictEqual(x.status, 'held-account-mismatch'));
        assert.strictEqual(flushedIds.length, 0, 'old items must NOT flush into new account');

        // New item under Bob flushes normally
        await ctx.Tracker.enqueueOutbox({ id: 'new1', anilistId: 333, title: 'Bob Show' }, 2, 'CURRENT', 'AniList', 'net', { accountId: '200', username: 'Bob', due: true });
        await ctx.Tracker.flushOutbox(true);
        assert.deepStrictEqual(flushedIds, [333], 'only Bob item flushed');

        // Discard removes held items only
        await ctx.Tracker.discardHeldOutbox('AniList');
        const afterDiscard = await ctx.Tracker._obAll();
        assert.strictEqual(afterDiscard.length, 0);
        ctx.Tracker._clearOutboxTick();
    });

    // 8. Disconnect cleanup
    await test('Disconnect clears all auth fields and preserves only custom clientId', async () => {
        const ctx = makeSandbox();
        loadScripts(ctx, ['js/storage.js', 'js/anilist.js', 'js/tracker/core.js', 'js/tracker/outbox.js', 'js/app/tracker-connections.js']);
        ctx.Storage.getActiveProfileId = () => 'p1';
        ctx.Tracker._openScope = { uid: 'guest', pid: 'p1' };

        // Default clientId -> entry fully removed on disconnect
        ctx.Storage.saveSimklConn({ clientId: 'sk-default', accessToken: 't', refreshToken: 'r', expiresAt: 999, scope: 'public', user: { id: 1, name: 'A' }, simklActivitiesAt: 'c1', needsReconnect: true }, 'p1');
        ctx.App.simklDisconnect();
        assert.strictEqual(ctx.Storage.getSimklConn('p1'), null);

        // Custom clientId -> preserved with ALL auth fields stripped
        ctx.Storage.saveSimklConn({ clientId: 'custom-sk-id', accessToken: 't', refreshToken: 'r', expiresAt: 999, scope: 'public', user: { id: 1, name: 'A' }, simklActivitiesAt: 'c1', needsReconnect: true }, 'p1');
        ctx.App.simklDisconnect();
        const cleaned = ctx.Storage.getSimklConn('p1');
        assert.strictEqual(cleaned.clientId, 'custom-sk-id');
        assert.strictEqual(cleaned.accessToken, undefined);
        assert.strictEqual(cleaned.refreshToken, undefined);
        assert.strictEqual(cleaned.expiresAt, undefined);
        assert.strictEqual(cleaned.scope, undefined);
        assert.strictEqual(cleaned.user, undefined);
        assert.strictEqual(cleaned.simklActivitiesAt, undefined);
    });

    // 9. SW cache bump and bypass check
    await test('sw.js is >= ganime-shell-v71 and bypasses /app-oauth & /.well-known/', async () => {
        const sw = read('sw.js');
        const m = sw.match(/const CACHE = 'ganime-shell-v(\d+)';/);
        assert.ok(m && Number(m[1]) >= 71, 'expected ganime-shell-v71 or newer');
        assert.ok(sw.includes("'/app-oauth'"));
        assert.ok(sw.includes("'/app-oauth.html'"));
        assert.ok(sw.includes("'/.well-known/'"));
    });

    console.log(`\nALL ${passed}/${passed} tracker-step1 checks passed.`);
})().catch((err) => {
    console.error('FAIL:', err);
    process.exit(1);
});
