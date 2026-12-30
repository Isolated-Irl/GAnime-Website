// App feature module — loaded in index.html order.
Object.assign(App, {
    /* The stored implicit-grant token (1-year life; AniList
       has no refresh tokens — expiry means reconnecting). */
    async anilistAccessToken(pid) {
        const conn = Storage.getAnilistConn(pid);
        if (!conn || !conn.accessToken) return null;
        if (conn.expiresAt && Date.now() > conn.expiresAt) return null;
        return conn.accessToken;
    },

    /* The user's AniList lists, cached for a minute. */
    trackingLists: null,
    trackingListsProvider: null,
    trackingListsAt: 0,
    trackingError: '',
    /* Tracker layer Phase 2: a background refresh that fails while
       a list is on screen must not wipe it — it shows a small
       "couldn't refresh" chip instead. trackingError stays the
       full-page error for when nothing is displayed at all. */
    trackingRefreshError: '',
    trackingFetch: null,
    /* Per-provider memory: each tracker tab keeps its own last
       load, so switching tabs shows instantly instead of
       refetching (the displayed slot above still holds only the
       current tab — everything else reads it unchanged). */
    trackingCache: {},
    /* Tracker layer Phase 5: unconfirmed local marks, keyed by
       title id: {progress, status, at, lowered, anilistId,
       malId}. They ride on top of fetched lists until the push
       confirms or 10 minutes pass. _postMarkTimer is the
       debounced post-mark refresh (800ms, cooldown-free). */
    _pendingProgress: {},
    _postMarkTimer: 0,
    /* Tracker layer Phase 3: background hydration state. A fetch
       that started a hydration task marks its provider in flight
       until onDone (or a fetch failure) clears it; retry rounds
       count per list load and cap at 3. */
    _hydrationInFlight: {},
    _hydrationRounds: {},
    libraryFilter: 'ALL',
    librarySort: 'UPDATED_DESC',
    LIBRARY_SORTS: [
        ['UPDATED_DESC', 'Last Updated'],
        ['COMPLETED_DESC', 'Recently Finished'],
        ['ADDED_DESC', 'Last Added'],
        ['PROGRESS_DESC', 'Progress'],
        ['SCORE_DESC', 'Your Score'],
        ['AVG_SCORE_DESC', 'Average Score'],
        ['TITLE_ASC', 'Title (A-Z)'],
        ['YEAR_DESC', 'Release Year']
    ],

    /* MAL lists through the relay (no terminal paste): the one-tap
       token rides to the worker, which asks MAL's API and hands the
       list back. 401 once -> refresh the token via the relay and
       retry once. Any other failure returns null, and the caller
       falls back to the last pasted cache, then the paste message. */
    /* Relay POST wrapper shared by the MAL read + write paths:
       always { ok, status, data }, never throws — a dead relay is
       a null/failure, never a crash (the local save is the truth). */
    _trackerTimeoutSignal(ms) {
        try {
            if (typeof FirebaseAuth !== 'undefined' && FirebaseAuth._createTimeoutSignal) return FirebaseAuth._createTimeoutSignal(ms);
        } catch (e) {}
        const c = new AbortController();
        setTimeout(() => { try { c.abort(); } catch (e) {} }, ms);
        return c.signal;
    },

    async _malRelayPost(path, body) {
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        if (!relay) return { ok: false, status: 0, data: {}, retryAfter: null, rateLimitRemaining: null };
        try {
            const res = await fetch(relay + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: this._trackerTimeoutSignal(12000) });
            const headerGet = (name) => {
                try { return (res.headers && typeof res.headers.get === 'function') ? res.headers.get(name) : null; } catch (e) { return null; }
            };
            const data = await res.json().catch(() => ({}));
            const rlRemRaw = headerGet('X-RateLimit-Remaining');
            const rateLimitRemaining = (rlRemRaw !== null && rlRemRaw !== '' && !isNaN(Number(rlRemRaw))) ? Number(rlRemRaw) : null;
            return { ok: res.ok, status: res.status, data, retryAfter: headerGet('Retry-After'), rateLimitRemaining };
        } catch (e) { return { ok: false, status: 0, data: {}, retryAfter: null, rateLimitRemaining: null }; }
    },

    async _withTrackerRefreshLock(name, fn) {
        try {
            if (typeof navigator !== 'undefined' && navigator && navigator.locks && typeof navigator.locks.request === 'function') {
                return await navigator.locks.request(name, fn);
            }
        } catch (e) {
            if (!e || e.name === 'SecurityError' || e.name === 'NotSupportedError') return await fn();
            throw e;
        }
        return await fn();
    },

    /* MAL token refresh via the relay (secret stays in the worker).
       Saves the new tokens and returns the new access token, or null. */
    async _malRefreshAccess(mal, pid) {
        if (!mal || !mal.refreshToken) return null;
        /* Item 11: single-flight per profile — MAL rotates the
           refresh token, parallel refreshes invalidate each
           other. Different profiles refresh independently. */
        this._malRefreshing = this._malRefreshing || {};
        const key = pid || '__active__';
        if (this._malRefreshing[key]) return this._malRefreshing[key];
        const run = (async () => {
            try {
                return await this._withTrackerRefreshLock('ganime-refresh-mal-' + key, async () => {
                    /* Re-read stored token inside the lock: reuse if another tab already refreshed. */
                    const latest = Storage.getMalConn(pid);
                    if (!latest || !latest.refreshToken) return null;
                    const rotated = !!(latest.accessToken && latest.accessToken !== mal.accessToken);
                    const renewed = !!(latest.accessToken && latest.expiresAt && latest.expiresAt > Date.now() + 60000 && (!mal.expiresAt || latest.expiresAt > mal.expiresAt));
                    if (rotated || renewed) return latest.accessToken;
                    const ref = await this._malRelayPost('/mal/refresh', { refresh_token: latest.refreshToken });
                    if (!ref.ok || !ref.data.access_token) return null;
                    const token = ref.data.access_token;
                    const fresh = Storage.getMalConn(pid) || latest;
                    Storage.saveMalConn({ ...fresh, accessToken: token, refreshToken: ref.data.refresh_token || fresh.refreshToken, expiresAt: ref.data.expires_in ? Date.now() + ref.data.expires_in * 1000 : 0 }, pid);
                    return token;
                });
            } finally { delete this._malRefreshing[key]; }
        })();
        this._malRefreshing[key] = run;
        return run;
    },

    /* Simkl Phase 2: per-pid single-flight token refresh (Map).
       Simkl rotates the refresh token, so parallel refreshes
       for the same profile share one flight while distinct
       profiles refresh independently. Returns fresh token,
       null on a dead refresh (marks needsReconnect + prompts
       once per session), or false if relay returns 404. */
    async _simklRefreshAccess(sk, pid) {
        if (!sk || !sk.refreshToken) return null;
        if (!(this._simklRefreshing instanceof Map)) this._simklRefreshing = new Map();
        const key = pid || '__active__';
        if (this._simklRefreshing.has(key)) return this._simklRefreshing.get(key);
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        const run = (async () => {
            try {
                return await this._withTrackerRefreshLock('ganime-refresh-simkl-' + key, async () => {
                    /* Re-read stored token inside the lock: critical for Simkl AUTH V2
                       rotating refresh tokens when multiple tabs wake up together. */
                    const latest = Storage.getSimklConn(pid);
                    if (!latest || !latest.refreshToken) return null;
                    const stillValid = !latest.expiresAt || (latest.expiresAt - Date.now() >= 3600 * 1000);
                    const rotated = !!(latest.accessToken && latest.accessToken !== sk.accessToken && stillValid);
                    const renewed = !!(latest.accessToken && latest.expiresAt && (latest.expiresAt - Date.now() >= 3600 * 1000) && (!sk.expiresAt || latest.expiresAt > sk.expiresAt));
                    const rfRotated = !!(latest.refreshToken !== sk.refreshToken && latest.accessToken && !latest.needsReconnect);
                    if (rotated || renewed || rfRotated) return latest.accessToken;
                    try {
                        const res = await fetch(relay + '/simkl/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: latest.refreshToken }), signal: this._trackerTimeoutSignal(12000) });
                        const data = await res.json().catch(() => ({}));
                        if (res.status === 404) return false;
                        if (!res.ok || !data.access_token) throw new Error((data && (data.error_description || data.error)) || 'Simkl refresh failed');
                        const fresh = Storage.getSimklConn(pid) || latest;
                        Storage.saveSimklConn({ ...fresh, accessToken: data.access_token, refreshToken: data.refresh_token || fresh.refreshToken, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : fresh.expiresAt || 0, scope: (data.scope != null && data.scope !== '') ? String(data.scope) : (fresh.scope || ''), needsReconnect: false }, pid);
                        return data.access_token;
                    } catch (e) {
                        const cur = Storage.getSimklConn(pid) || latest;
                        Storage.saveSimklConn({ ...cur, needsReconnect: true }, pid);
                        this._simklReconnectPrompt();
                        return null;
                    }
                });
            } finally {
                if (this._simklRefreshing instanceof Map && this._simklRefreshing.get(key) === run) {
                    this._simklRefreshing.delete(key);
                }
            }
        })();
        this._simklRefreshing.set(key, run);
        return run;
    },

    /* Simkl Phase 2: the reconnect prompt — once per session, so
       a background refresh failure never spams modals. */
    _simklReconnectPrompt() {
        if (this._simklReconnectPrompted) return;
        this._simklReconnectPrompted = true;
        try {
            if (typeof this.openModal === 'function') {
                this.openModal(`<h3 class="modal-title">Simkl needs reconnect</h3><p class="text-secondary">Your Simkl login expired and could not be renewed. Disconnect and reconnect Simkl in Settings → Tracking to keep syncing.</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
            }
        } catch (e2) { /* boot too early for a modal: the flag still shows in Settings */ }
    },

    /* Simkl Phase 2: proactive refresh — fast path stays sync. */
    _simklFreshToken(sk, pid) {
        if (!sk || !sk.accessToken) return null;
        if (sk.expiresAt && sk.expiresAt - Date.now() < 3600 * 1000) {
            return this._simklRefreshAccess(sk, pid);
        }
        return sk.accessToken;
    },

    /* Simkl Phase 2: proactive refresh first, then one 401 retry
       (handling both V1 user_token_failed and V2 invalid_token). */
    async _simklCall(sk, fn, pid) {
        let token = this._simklFreshToken(sk, pid);
        if (token && typeof token.then === 'function') token = await token;
        if (token === false) token = sk.accessToken; // relay too old: stored token, no flag
        if (!token) {
            const err = new Error('Simkl needs reconnect');
            err.simkl = { status: 401, error: 'invalid_token', message: 'Simkl needs reconnect' };
            throw err;
        }
        try {
            return await fn(token);
        } catch (e) {
            const s = e && e.simkl;
            const isAuth401 = !!(s && s.status === 401 && (!s.error || s.error === 'user_token_failed' || s.error === 'invalid_token'));
            if (isAuth401) {
                const fresh = await this._simklRefreshAccess(Storage.getSimklConn(pid) || sk, pid);
                if (fresh && fresh !== false) return await fn(fresh);
            }
            throw e;
        }
    },

    async _fetchMalListsViaRelay(onDone,pid) {
        const mal = Storage.getMalConn(pid);
        if (!mal || !mal.accessToken) return null;
        let token = mal.accessToken;
        let r = await this._malRelayPost('/mal/list', { access_token: token });
        if (!r.ok && r.status === 401) {
            const fresh = await this._malRefreshAccess(mal,pid);
            if (fresh) { token = fresh; r = await this._malRelayPost('/mal/list', { access_token: token }); }
        }
        if (!r.ok || !Array.isArray(r.data.data)) return null;
        const lists = await Trackers.malParseListJson(r.data.data, onDone);
        /* Fill in @name on the first relay load (login alone can't:
           MAL's name lookup needs this relay). Re-read first so a
           refresh-save above isn't clobbered. */
        const fresh = Storage.getMalConn(pid) || mal;
        if (!fresh.user) {
            const me = await this._malRelayPost('/mal/me', { access_token: token });
            if (me.ok && me.data.name) Storage.saveMalConn({ ...fresh, user: { id: me.data.id || '', name: me.data.name, avatar: (me.data.picture || '') } },pid);
        }
        return lists;
    },

    async _fetchLibraryProvider(force,provider){
        const pid=Storage.getActiveProfileId(),context=this._libContext(),st=this._libState(provider),cacheScope=this.trackingCache;
        const initial=this._libConn(provider);
        const alive=()=>this._libContextKey===context&&Storage.getActiveProfileId()===pid&&this._libState(provider)===st&&this._libConnected(provider)&&this.trackingCache===cacheScope;
        const ram=this.trackingCache[provider];
        if(!force&&ram?.lists&&Date.now()-ram.at<60000)return ram.lists;
        let lists=null,cached=false,storedAt=0;
        // Do not reconcile or push progress just because a user browses a library.
        if(provider==='AniList'){
            const token=await this.anilistAccessToken(pid);
            if(token&&initial?.user&&alive())lists=await AniList.myLists(token,initial.user.id);
        }else if(provider==='Simkl'&&initial?.accessToken){
            lists=await this._simklCall(initial,tok=>Trackers.simklLists(initial.clientId,tok,()=>{}, {force:true,cachedLists:null}),pid);
        }else if(provider==='MyAnimeList'){
            if(initial?.accessToken)lists=await this._fetchMalListsViaRelay(()=>{},pid);
            if(!lists&&typeof TrackStore!=='undefined'){
                const stored=await TrackStore.getList(provider,pid);
                if(stored){lists=TrackStore.expandLists(stored.lists);storedAt=stored.at||0;cached=true;}
            }
        }
        if(!alive()||!lists)return null;
        if(!cached){
            const media=Object.values(lists).flatMap(g=>(g.entries||[]).map(e=>e.media).filter(Boolean));
            this.cacheTitles(media);
            if(typeof TrackStore!=='undefined')await TrackStore.putList(provider,pid,lists);
            if(!alive())return null;
        }
        Tracker._applyPendingOverlay(lists);
        this.trackingCache[provider]={lists,at:cached?storedAt:Date.now(),cached};
        this._hydrationRounds[provider]=0;
        return lists;
    },

    async fetchTrackingLists(force,libraryProvider) {
        if(libraryProvider)return this._fetchLibraryProvider(force,libraryProvider);
        const active = this.activeTrackerName();
        if (active === 'Local') return null;
        if (!force && this.trackingLists && this.trackingListsProvider === active && Date.now() - this.trackingListsAt < 60000) return this.trackingLists;
        /* Reuse an in-flight fetch only when it is for the same
           provider: a tab switch mid-flight used to wait on the
           wrong provider's answer (and force was ignored, so a
           connect-time refresh could return a stale fetch). */
        const profileId = Storage.getActiveProfileId();
        if (!force && this.trackingFetch && this.trackingFetchProvider === active && this.trackingFetchProfile === profileId) return this.trackingFetch;
        this.trackingFetchProfile = profileId;
        this.trackingFetchProvider = active;
        /* A fetch that's actually starting clears the previous
           provider's error (placed after the guards, so a cached
           return or an in-flight fetch never wipes anything). */
        this.trackingError = '';
        this.trackingRefreshError = '';
        this.trackingFetch = (async () => {
            try {
                let lists = null;
                /* True when the list came from TrackStore (slim,
                   expanded) rather than a fresh fetch — those must
                   not feed cacheTitles (see the MAL branch). */
                let listsFromStore = false;
                if (active === 'AniList') {
                    const token = await this.anilistAccessToken();
                    const fresh = Storage.getAnilistConn();
                    if (token && fresh && fresh.user) lists = await AniList.myLists(token, fresh.user.id);
                    else if (fresh && fresh.accessToken) this.trackingError = 'AniList session expired — reconnect in Settings → Tracking.';
                } else if (active === 'Simkl') {
                    const targetPid = profileId;
                    const sk = Storage.getSimklConn(targetPid);
                    const startAccountId = (Storage.getTrackerAccount ? Storage.getTrackerAccount('Simkl', targetPid).accountId : ((sk && sk.user && sk.user.id != null) ? String(sk.user.id) : '')) || '';
                    if (sk && sk.accessToken) {
                        /* Phase 3: fallback cards render now; the
                           background hydration upgrades them via
                           onDone (clears the in-flight flag too). */
                        this._hydrationInFlight['Simkl'] = true;
                        /* Simkl Phase 5: delta sync — a stored list
                           + cursor costs one small activities call
                           when nothing changed, and a date_from
                           merge when it did. RAM first; on a fresh
                           tab the TrackStore list seeds the merge.
                           Force (post-mark refresh) still takes
                           the full download, per the spec. */
                        let cachedLists = (this.trackingCache['Simkl'] || {}).lists || null;
                        if (!cachedLists && typeof TrackStore !== 'undefined') {
                            try {
                                const stored = await TrackStore.getList('Simkl', targetPid);
                                if (stored) cachedLists = TrackStore.expandLists(stored.lists);
                            } catch (e) {}
                        }
                        lists = await this._simklCall(sk, tok => Trackers.simklLists(sk.clientId, tok, (byMal, pending) => this._onHydrationDone('Simkl', byMal, pending), {
                            cursor: sk.simklActivitiesAt || null,
                            cachedLists: cachedLists,
                            force: !!force,
                            onCursor: (c) => {
                                const fresh = Storage.getSimklConn(targetPid);
                                if (!fresh || !fresh.accessToken) return;
                                const curAccountId = (Storage.getTrackerAccount ? Storage.getTrackerAccount('Simkl', targetPid).accountId : ((fresh.user && fresh.user.id != null) ? String(fresh.user.id) : '')) || '';
                                if (startAccountId !== curAccountId) return;
                                if (fresh.accessToken !== sk.accessToken && !fresh.refreshToken && !sk.refreshToken) return;
                                Storage.saveSimklConn({ ...fresh, simklActivitiesAt: c }, targetPid);
                            }
                        }), targetPid);
                    }
                } else if (active === 'MyAnimeList') {
                    const mal = Storage.getMalConn();
                    const pid = Storage.getActiveProfileId();
                    /* Tracker layer Phase 1: the persisted list
                       lives in TrackStore (slim), never in the
                       token blob. A TrackStore fallback is expanded
                       back to renderer-ready entries. */
                    const readStoredList = async () => {
                        if (typeof TrackStore === 'undefined') return null;
                        const stored = await TrackStore.getList('MyAnimeList', pid).catch(() => null);
                        if (!stored) return null;
                        listsFromStore = true;
                        return TrackStore.expandLists(stored.lists);
                    };
                    if (mal && mal.accessToken) {
                        /* One-tap token: load fresh through the relay,
                           no paste needed. A failed relay load keeps
                           the last good persisted list instead of
                           erroring. Phase 3: same background
                           hydration as Simkl; a null relay result
                           means no task started, so clear the flag
                           here (the success path clears via onDone). */
                        this._hydrationInFlight['MyAnimeList'] = true;
                        lists = await this._fetchMalListsViaRelay((byMal, pending) => this._onHydrationDone('MyAnimeList', byMal, pending));
                        if (lists) {
                            const fresh = Storage.getMalConn();
                            if (fresh && !fresh.hasList) Storage.saveMalConn({ ...fresh, hasList: true });
                        } else {
                            this._hydrationInFlight['MyAnimeList'] = false;
                            lists = await readStoredList();
                        }
                    } else {
                        /* No token (paste-only): the persisted list
                           is the only source. */
                        lists = await readStoredList();
                    }
                }
                if (Storage.getActiveProfileId() !== profileId) return null;
                if (lists) {
                    /* Phase 3: a fresh list resets the hydration
                       retry budget — its fallback cards get 3 new
                       rounds if they still need hydrating. */
                    this._hydrationRounds[active] = 0;
                    /* One batched cache write, not one per entry:
                       cacheTitles re-serializes the whole title cache
                       and hits sessionStorage on every call, so 500
                       entries meant 500 synchronous writes (seconds
                       of frozen UI on a phone). Same merge, one save.
                       Skipped for TrackStore fallbacks (thin media
                       must not overwrite good cached titles). */
                    if (!listsFromStore) {
                        const allMedia = [];
                        Object.values(lists).forEach(g => (g.entries || []).forEach(e => { if (e && e.media) allMedia.push(e.media); }));
                        this.cacheTitles(allMedia);
                    }
                    /* Per-provider memory: every loaded list is kept
                       under its own provider. The displayed slot
                       only takes the result when this fetch is still
                       for the current tab — a tab switched mid-flight
                       must not be clobbered by the old tab's late
                       answer (the map keeps the late data anyway). */
                    const now = Date.now();
                    this.trackingCache[active] = { lists, at: now, cached:listsFromStore };
                    /* Tracker layer Phase 2: persist EVERY
                       provider's list after a successful fetch
                       (Phase 1 only did MAL). Skipped for
                       TrackStore fallbacks — the data came from
                       the store, no need to write it back. */
                    if (!listsFromStore && typeof TrackStore !== 'undefined') {
                        try { await TrackStore.putList(active, profileId, lists); } catch (e) {}
                        if (Storage.getActiveProfileId() !== profileId) return null;
                    }
                    /* Tracker layer Phase 5: unconfirmed local
                       marks ride on top of every fetched list
                       (pending overlay), and the two-way
                       reconcile pulls remote progress up /
                       re-pushes local progress that is ahead —
                       never silently lowering, never letting a
                       stale fetch jump the bar back. Reconcile
                       runs on fresh fetches only, never on store
                       snapshots (those aren't remote data). */
                    Tracker._applyPendingOverlay(lists);
                    if (!listsFromStore) Tracker._reconcileFetched(lists, active);
                    if (this.activeTrackerName() === active) {
                        this.trackingLists = lists;
                        this.trackingListsProvider = active;
                        this.trackingListsAt = now;
                    }
                    this.trackingError = '';
                    this.trackingRefreshError = '';
                } else if (!this.trackingLists) {
                    if (!this.trackingError) this.trackingError = active === 'MyAnimeList'
                        ? 'MAL lists load from the paste sync in Settings → Tracking (MAL does not answer browsers).'
                        : 'Could not load your ' + active + ' lists.';
                } else {
                    /* Tracker layer Phase 2: a failed refresh with
                       a list on screen sets only the chip flag —
                       the displayed list stays untouched. */
                    this.trackingRefreshError = 'Could not refresh your ' + active + ' lists.';
                }
                return lists;
            } catch (e) {
                /* Same stale rule as the null branch: a failed
                   background refresh never wipes a displayed list.
                   Never resolve silently either: a bare null made
                   Library's skeleton branch re-fetch forever. A
                   throw also means no hydration task started, so
                   the in-flight flag must not stick (Phase 3). */
                if (this._hydrationInFlight) this._hydrationInFlight[active] = false;
                if (!this.trackingLists) this.trackingError = (e && e.message) || ('Could not load your ' + active + ' lists.');
                else this.trackingRefreshError = 'Could not refresh your ' + active + ' lists.';
                return null;
            }
        })();
        /* The finally above runs BEFORE this assignment lands when
           the fetch completes synchronously (MAL no-cache path), so
           the stale promise would otherwise survive forever and
           every later fetch would return it instead of refetching
           (Retry would loop again). Clear on settle, identity-
           checked, so the next fetch always runs fresh. */
        const currentFetch = this.trackingFetch;
        const clearFetch = () => { if (this.trackingFetch === currentFetch) this.trackingFetch = null; };
        currentFetch.then(clearFetch, clearFetch);
        return currentFetch;
    },

    /* Tracker layer Phase 3: a background hydration finished for
       a provider. Clear the in-flight flag, then upgrade any
       fallback cards it hydrated — in place, no full re-render. */
    _onHydrationDone(provider, byMal, pending) {
        if (this._hydrationInFlight) this._hydrationInFlight[provider] = false;
        this._applyHydrated(provider, byMal);
    },

    /* Swap hydrated media into fallback entries of one provider's
       cached list, patch the visible cards, and re-persist the
       upgraded list. Returns how many entries were upgraded. */
    _applyHydrated(provider, byMal) {
        if (!provider || !byMal) return 0;
        const cached = this.trackingCache[provider];
        if (!cached || !cached.lists) return 0;
        let patched = 0;
        Object.values(cached.lists).forEach(g => (g.entries || []).forEach(e => {
            if (!e || !e.media || !e.media.needsHydration || !e.media.malId) return;
            const fresh = byMal[e.media.malId];
            if (!fresh) return;
            const oldTid = e.media.id;
            e.media = fresh;
            // The new renderer owns complete cards, including badges and list mode.
            patched++;
        }));
        if(patched&&this.currentScreen==='screen-library'&&this.librarySourceTab===provider)this.renderLibrary();
        if (patched && typeof TrackStore !== 'undefined') {
            try { TrackStore.putList(provider, Storage.getActiveProfileId(), cached.lists); } catch (err) {}
        }
        return patched;
    },

    /* Replace one Library card's art/title/meta in place (no grid
       rewrite, no scroll jump) and refresh its progress line. The
       card's data-tid and Details tap move to the hydrated id. */
    _patchLibraryCard(oldTid, media, entry) {
        const grid = document.getElementById('libraryGrid');
        if (!grid || !oldTid || !media) return;
        const card = grid.querySelector('.poster-card[data-tid="' + oldTid + '"]');
        if (!card) return;
        card.outerHTML = this.posterCardHTML(media);
        const fresh = grid.querySelector('.poster-card[data-tid="' + media.id + '"]');
        const prog = fresh && fresh.parentElement ? fresh.parentElement.querySelector('.lib-prog') : null;
        if (prog) prog.innerHTML = this.libProgHTML(entry);
    },

    /* Tracker layer Phase 3: retry hydration for fallback cards
       still waiting on AniList. Called on every Library render
       for a tracker tab; guarded by the in-flight flag and a
       3-round cap per list load, so renders can't storm AniList.
       Pending ids are the ones whose media still carries
       needsHydration — a retry round re-runs byMalIds (which is
       itself cache-first, so already-hydrated ids cost nothing). */
    _kickHydrationRetry(provider) {
        if (!provider || provider === 'Local') return;
        if (this._hydrationInFlight && this._hydrationInFlight[provider]) return;
        const rounds = (this._hydrationRounds && this._hydrationRounds[provider]) || 0;
        if (rounds >= 3) return;
        const cached = this.trackingCache[provider];
        if (!cached || !cached.lists) return;
        const pending = [];
        Object.values(cached.lists).forEach(g => (g.entries || []).forEach(e => {
            if (e && e.media && e.media.needsHydration && e.media.malId) pending.push(e.media.malId);
        }));
        if (!pending.length) return;
        if (typeof AniList === 'undefined' || !AniList.byMalIds) return;
        (this._hydrationRounds || (this._hydrationRounds = {}))[provider] = rounds + 1;
        (this._hydrationInFlight || (this._hydrationInFlight = {}))[provider] = true;
        const cacheScope=this.trackingCache,pid=Storage.getActiveProfileId();
        AniList.byMalIds(pending).then(
            r => {if(this.trackingCache!==cacheScope||Storage.getActiveProfileId()!==pid)return;this._hydrationInFlight[provider] = false; this._applyHydrated(provider, r.byMal); },
            () => {if(this.trackingCache===cacheScope&&Storage.getActiveProfileId()===pid)this._hydrationInFlight[provider] = false; }
        );
    },

    /* Push local watched progress up to AniList (fire-and-forget;
       the local save stays the on-device truth). */
    /* Push local progress to every connected tracker, in parallel.
       Phase 5: each push now reports 'skipped' (not applicable),
       true (confirmed) or false (failed) instead of swallowing
       everything — the caller needs to know whether the mark is
       confirmed, so the pending intent can clear. Returns
       {attempted, ok}. opts.skipInvalidate is for the fetch-time
       reconcile: zeroing fresh timestamps mid-fetch would force
       a pointless immediate refetch. */
    async pushAnilistProgress(t, opts) {
        if (!t) return;
        opts = opts || {};
        /* Batch collapse per title: marks landing while a push
           for the same title is in flight merge into ONE follow-up
           run (explicit intent wins; advance runs read the latest
           local max when they execute, so rapid marks collapse to
           the highest). Scope is part of the key — another
           profile's push never merges into this one. */
        const scope = opts.scope || (typeof Tracker !== 'undefined' ? Tracker._scope() : { uid: 'guest', pid: Storage.getActiveProfileId() });
        const flightKey = (scope.uid || '') + '|' + (scope.pid || '') + '|' + t.id;
        this._pushFlights = this._pushFlights || {};
        const flight = this._pushFlights[flightKey];
        if (flight) {
            flight.queued = {
                explicit: !!(flight.queued && flight.queued.explicit) || !!opts.explicit,
                known: opts.known || (flight.queued && flight.queued.known),
                scope: scope, skipInvalidate: opts.skipInvalidate
            };
            return flight.promise;
        }
        const run = async (runOpts) => {
            const eps = (Storage.getWatched()[t.id] || {}).eps || [];
            const progress = eps.length ? Math.max.apply(null, eps) : 0;
            const explicit = !!runOpts.explicit;
            const pid = scope.pid;
            const al = Storage.getAnilistConn(pid);
            const sk = Storage.getSimklConn(pid);
            const ml = Storage.getMalConn(pid);
            const reasons = {};
            const errors = {};
            /* Per-provider read-compare-write: known state comes
               from the pre-optimistic snapshot when given, else
               RAM/TrackStore. Scope is re-checked after every
               HTTP call: a profile switch mid-flight must not
               apply results (or cache invalidation) under the
               new scope; the request itself used this scope's
               own connections. */
            const scopeAlive = () => typeof Tracker === 'undefined' || Tracker._sameScope(Tracker._scope(), scope);
            const decide = async (provider) => {
                let known = runOpts.known && runOpts.known[provider];
                if (!known || !known.loaded) {
                    const asyncKnown = await Tracker._knownEntryAsync(provider, t, pid);
                    if (asyncKnown.loaded) known = asyncKnown;
                    else if (!known) known = asyncKnown;
                }
                return Tracker._funnelDecision(provider, t, progress, known, explicit);
            };
            const pushAl = async () => {
                if (!(al && al.accessToken && t.anilistId)) return 'skipped';
                const d = await decide('AniList');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.AniList = 'Tracker list not loaded yet — held to avoid regressing AniList'; return false; }
                try {
                    const token = await this.anilistAccessToken(pid);
                    if (!token) {
                        const err = new Error('AniList session expired — reconnect in Settings → Tracking.');
                        err.status = 401; err.provider = 'AniList';
                        errors.AniList = err;
                        reasons.AniList = err.message;
                        return false;
                    }
                    await AniList.saveProgress(token, t.anilistId, d.progress, d.status);
                    return true;
                } catch (e) { errors.AniList = e; reasons.AniList = (e && e.message) || 'save failed'; return false; }
            };
            const pushSk = async () => {
                if (!(sk && sk.accessToken && (progress > 0 || explicit))) return 'skipped';
                const d = await decide('Simkl');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.Simkl = 'Tracker list not loaded yet — held to avoid regressing Simkl'; return false; }
                try {
                    if (d.removeFrom) {
                        await this._simklCall(sk, tok => Trackers.simklRemoveProgress(sk.clientId, tok, t, d.removeFrom, d.removeTo), pid);
                        if (d.progress === 0 || d.status) {
                            await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, 0, d.status), pid);
                        }
                    } else {
                        await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, d.progress, d.status), pid);
                    }
                    return true;
                } catch (e) { errors.Simkl = e; reasons.Simkl = (e && e.message) || 'save failed'; return false; }
            };
            const pushMl = async () => {
                if (!(ml && ml.accessToken && t.malId)) return 'skipped';
                const d = await decide('MyAnimeList');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.MyAnimeList = 'Tracker list not loaded yet — held to avoid regressing MAL'; return false; }
                try {
                    const malStatusMap = { CURRENT: 'watching', COMPLETED: 'completed', PLANNING: 'plan_to_watch', PAUSED: 'on_hold', DROPPED: 'dropped', REPEATING: 'watching' };
                    const malStatus = malStatusMap[d.status] || 'watching';
                    let r = await this._malRelayPost('/mal/update', { access_token: ml.accessToken, anime_id: t.malId, status: malStatus, num_watched_episodes: d.progress });
                    if (!r.ok && r.status === 401 && scopeAlive()) {
                        const fresh = await this._malRefreshAccess(ml, pid);
                        if (fresh) r = await this._malRelayPost('/mal/update', { access_token: fresh, anime_id: t.malId, status: malStatus, num_watched_episodes: d.progress });
                    }
                    if (!r.ok) {
                        const msg = (r.data && (r.data.error_description || r.data.error || r.data.message)) || ('MAL HTTP ' + (r.status || 'error'));
                        reasons.MyAnimeList = msg;
                        errors.MyAnimeList = { status: r.status, data: r.data, retryAfter: r.retryAfter, rateLimitRemaining: r.rateLimitRemaining, message: msg, provider: 'MyAnimeList' };
                    }
                    return !!r.ok;
                } catch (e) { errors.MyAnimeList = e; reasons.MyAnimeList = (e && e.message) || 'save failed'; return false; }
            };
            const settled = await Promise.allSettled([pushAl(), pushSk(), pushMl()]);
            const vals = settled.map(x => (x.status === 'fulfilled' ? x.value : false));
            const attempted = vals.filter(v => v !== 'skipped');
            const ok = attempted.every(v => v === true);
            ['AniList', 'Simkl', 'MyAnimeList'].forEach((prov, i) => { if (vals[i] === false && !reasons[prov]) reasons[prov] = 'Sync failed'; });
            if ((!runOpts.skipInvalidate) && scopeAlive()) {
                this.trackingListsAt = 0;
                Object.values(this.trackingCache).forEach(e => { e.at = 0; });
            }
            return { attempted: attempted.length, ok, results: { AniList: vals[0], Simkl: vals[1], MyAnimeList: vals[2] }, reasons: reasons, errors: errors };
        };
        const entry = { queued: null, promise: null };
        entry.promise = (async () => {
            try {
                let result = await run(opts);
                while (entry.queued) {
                    const q = entry.queued;
                    entry.queued = null;
                    result = await run(q);
                }
                return result;
            } finally {
                if (this._pushFlights[flightKey] === entry) delete this._pushFlights[flightKey];
            }
        })();
        this._pushFlights[flightKey] = entry;
        return entry.promise;
    },

});
