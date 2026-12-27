// Tracker feature module — loaded in index.html order.
Object.assign(Tracker, {
    /* ============================================================
       TRACKER LAYER PHASE 6 — outbox with retry.
       A failed push is no longer a shrug: it becomes a durable
       item in TrackStore (one per title+provider, latest progress
       wins) and the worker retries it until the provider confirms.
       The worker runs on app start, after each mark, on 'online',
       on visibilitychange→visible, and every 30s while items
       exist. Backoff: 5s, 15s, 60s, 5min (capped). An item is
       deleted ONLY on confirmed success — never on a guess.
       When TrackStore isn't loaded (tests), a memory map holds
       the same items for the session. */
    _outboxIds: new Set(),
    /* Simkl Phase 3: latest failure per provider, kept in
       memory so the Library header and the editor can show
       the reason synchronously (TrackStore reads are async).
       Rebuilt from stored items whenever the queue changes. */
    _outboxReasons: {},
    _outboxCount: 0,
    _outboxSyncing: false,
    _flushing: false,
    _flushQueued: false,
    _forceNextFlush: false,
    _outboxTimer: 0,
    _outboxListeners: false,
    _memOutbox: new Map(),

    _backoffMs(attempts) {
        const table = [5000, 15000, 60000, 300000];
        return table[Math.min(Math.max(attempts, 1), 4) - 1];
    },

    _outboxId(scope, provider, titleId) {
        return encodeURIComponent(scope.uid) + '|' + encodeURIComponent(scope.pid)
            + '|' + encodeURIComponent(provider) + '|' + encodeURIComponent(titleId);
    },
    _isFlushable(item) {
        return !!item && this._sameScope(this._rowScope(item), this._openScope);
    },

    async _obAll() {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getOutbox) return (await TrackStore.getOutbox()) || [];
        } catch (e) {}
        return Array.from(this._memOutbox.values());
    },
    async _obPut(item) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.putOutbox) { await TrackStore.putOutbox(item); return; }
        } catch (e) {}
        this._memOutbox.set(item.id, item);
    },
    async _obDel(id) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.deleteOutbox) { await TrackStore.deleteOutbox(id); return; }
        } catch (e) {}
        this._memOutbox.delete(id);
    },

    /* Enqueue (or coalesce) one failed push. The item records
       the attempt already made by the immediate push, so its
       first retry waits the 5s backoff instead of hammering.
       Simkl Phase 3: the failure reason rides on the item
       (latest wins on coalesce) and in the in-memory mirror
       the Library header reads. */
    async enqueueOutbox(title, progress, status, provider, reason, opts) {
        if (this._wiping) return null;
        if (!title || !title.id || !provider) return null;
        opts = opts || {};
        const scope = opts.scope || this._scope();
        if (!scope || !scope.pid) return null;
        const id = this._outboxId(scope, provider, title.id);
        let attempts = opts.due ? 0 : 1;
        /* Batch collapse per title+provider: an advance retry
           never replaces a queued higher progress with a lower
           one; an explicit intent always replaces (it is the
           user's latest word, including lowering). */
        let effProgress = progress, effStatus = status || null, effExplicit = !!opts.explicit;
        try {
            const all = await this._obAll();
            const existing = all.find(x => x && x.id === id);
            if (existing) {
                attempts = (existing.attempts || 0) + 1;
                const ep = existing.payload || {};
                if (!effExplicit && !ep.explicit && (ep.progress || 0) > effProgress) {
                    effProgress = ep.progress; effStatus = ep.status || effStatus;
                }
                if (ep.explicit && !effExplicit && effProgress <= (ep.progress || 0)) {
                    /* Queued explicit lowering stands: a later
                       advance mark at/below it must not resurrect
                       the episodes the user just unwatched. Only
                       re-watching ABOVE it supersedes. */
                    return existing;
                }
            }
        } catch (e) {}
        const item = {
            id: id, provider: provider, titleId: title.id,
            uid: scope.uid, pid: scope.pid,
            payload: {
                progress: effProgress, status: effStatus, explicit: effExplicit,
                eps: title.eps || 0, anilistId: title.anilistId || null,
                malId: title.malId || null, title: title.title || ''
            },
            attempts: attempts,
            nextAt: opts.due ? Date.now() : Date.now() + this._backoffMs(attempts),
            createdAt: Date.now(),
            lastError: reason || 'Sync failed'
        };
        await this._obPut(item);
        if (this._isFlushable(item)) {
            this._outboxIds.add(id);
            this._outboxCount = this._outboxIds.size;
            this._outboxReasons[provider] = { titleId: title.id, title: title.title || '', reason: item.lastError };
            this._scheduleOutboxTick();
        }
        this._renderSyncIndicator();
        return item;
    },

    /* Simkl Phase 3: rebuild the reason mirror from stored
       items — providers with nothing left lose their line,
       providers with items keep the latest one's reason. */
    _rebuildOutboxMirror(items) {
        const remaining = {};
        (items || []).forEach(x => { if (x && this._isFlushable(x)) remaining[x.provider] = x; });
        Object.keys(this._outboxReasons).forEach(p => { if (!remaining[p]) delete this._outboxReasons[p]; });
        Object.keys(remaining).forEach(p => {
            const x = remaining[p];
            this._outboxReasons[p] = { titleId: x.titleId, title: (x.payload && x.payload.title) || '', reason: x.lastError || (this._outboxReasons[p] && this._outboxReasons[p].reason) || 'Sync failed' };
        });
    },

    async _refreshOutboxMirror() {
        try {
            const items = await this._obAll();
            const mine = items.filter(x => x && x.id && this._isFlushable(x));
            this._outboxIds.clear();
            mine.forEach(x => this._outboxIds.add(x.id));
            this._outboxCount = mine.length;
            this._rebuildOutboxMirror(items);
            if (mine.length) this._scheduleOutboxTick(); else this._clearOutboxTick();
        } catch (e) {}
        this._renderSyncIndicator();
    },

    /* Disconnecting a tracker drops its queued pushes: without
       a token they could never succeed, and retrying them
       forever would pin the indicator at N pending. */
    async dropProviderOutbox(provider) {
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (item.provider === provider && this._isFlushable(item)) {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                }
            }
            this._outboxCount = this._outboxIds.size;
            /* Durable pending must not resurrect this provider
               on next boot: scrub it from the open scope's
               intents, clearing intents left with no providers. */
            const all = this._pendingAll();
            for (const k of Object.keys(all)) {
                const r = all[k];
                if (!r || !this._sameScope(this._rowScope(r), this._openScope)) continue;
                if (Array.isArray(r.providers) && r.providers.includes(provider)) {
                    r.providers = r.providers.filter(x => x !== provider);
                    if (r.providers.length) this._pendingPut(k, r);
                    else { delete all[k]; this._pendingDel(k); }
                }
            }
        } catch (e) {}
        delete this._outboxReasons[provider];
        this._renderSyncIndicator();
    },

    /* Profile delete: drop only that account+profile's queued
       pushes and pending intents. Legacy unscoped rows and the
       same pid under another account are left alone. */
    async dropProfileOutbox(pid) {
        if (!pid) return;
        const uid = this._scope().uid;
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (item && item.pid === pid && item.uid === uid) {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                }
            }
            const all = this._pendingAll();
            Object.keys(all).forEach(k => {
                const r = all[k];
                if (r && r.pid === pid && r.uid === uid) { delete all[k]; this._pendingDel(k); }
            });
            await this._refreshOutboxMirror();
        } catch (e) {}
        this._renderSyncIndicator();
    },

    /* One outbox attempt. Returns true (confirmed — delete it),
       'drop' (unprocessable — delete it rather than retrying
       forever), or false (failed — back off and keep it). Every
       response is checked; nothing is assumed from a sent
       request. The AniList mutation response updates the local
       entry: the server's numbers are authoritative. */
    async _pushOutboxItem(item) {
        /* Defence in depth: flush filters, and the push itself
           refuses anything not owned by the open scope. Conns
           are read by the item's pid, never "whoever is active
           now", and token refresh saves back to that pid. */
        if (!this._isFlushable(item)) return false;
        const p = item.payload || {};
        /* Never-regress gate at flush time too: a queued advance
           item may be stale by the time it retries (tracker moved
           ahead on another device). Legacy items without the
           explicit flag are advance mode. Skip = confirmed
           no-op (delete); hold = keep retrying until the list
           loads, never blind-push. */
        const gateTitle = { id: item.titleId, eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null, title: p.title || '' };
        const known = await this._knownEntryAsync(item.provider, gateTitle, item.pid);
        const decision = this._funnelDecision(item.provider, gateTitle, p.progress || 0, known, !!p.explicit);
        if (decision.action === 'skip') return true;
        if (decision.action === 'hold') { item.lastError = 'Tracker list not loaded yet — held to avoid regressing ' + item.provider; return false; }
        try {
            if (item.provider === 'AniList') {
                const conn = Storage.getAnilistConn(item.pid);
                if (!conn || !conn.accessToken || !p.anilistId) return false;
                const token = await App.anilistAccessToken(item.pid);
                if (!token) return false;
                const res = await AniList.saveProgress(token, p.anilistId, decision.progress, decision.status || p.status || 'CURRENT');
                const saved = res && res.SaveMediaListEntry;
                if (saved && typeof saved.progress === 'number' && this._isFlushable(item)) {
                    this._updateCachedEntries({ id: item.titleId, anilistId: p.anilistId, malId: p.malId }, saved.progress, saved.status || null, 'AniList');
                    if (App.currentScreen === 'screen-library') App.renderLibrary();
                }
                return true;
            }
            if (item.provider === 'Simkl') {
                const conn = Storage.getSimklConn(item.pid);
                if (!conn || !conn.accessToken) return false;
                const t = { id: item.titleId, title: p.title || '', eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null };
                /* Phase 7: same status-in-the-call rule as the
                   live funnel (stored AniList enum, or derived
                   from progress/total when an old item lacks it). */
                const skStatus = decision.status || p.status || ((p.eps && p.progress >= p.eps) ? 'COMPLETED' : 'CURRENT');
                if (decision.removeFrom) {
                    await App._simklCall(conn, tok => Trackers.simklRemoveProgress(conn.clientId, tok, t, decision.removeFrom, decision.removeTo), item.pid);
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, 0, skStatus), item.pid);
                } else {
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, decision.progress, skStatus), item.pid);
                }
                return true;
            }
            if (item.provider === 'MyAnimeList') {
                const conn = Storage.getMalConn(item.pid);
                if (!conn || !conn.accessToken || !p.malId) return false;
                const malStatusMap = { CURRENT: 'watching', COMPLETED: 'completed', PLANNING: 'plan_to_watch', PAUSED: 'on_hold', DROPPED: 'dropped', REPEATING: 'watching' };
                const malStatus = malStatusMap[decision.status] || ((p.status === 'COMPLETED') ? 'completed' : 'watching');
                const body = { access_token: conn.accessToken, anime_id: p.malId, status: malStatus, num_watched_episodes: decision.progress };
                let r = await App._malRelayPost('/mal/update', body);
                if (!r.ok && r.status === 401) {
                    const fresh = await App._malRefreshAccess(conn, item.pid);
                    if (fresh) r = await App._malRelayPost('/mal/update', { ...body, access_token: fresh });
                }
                return !!r.ok;
            }
            return 'drop';
        } catch (e) {
            item.lastError = (e && e.message) || 'push failed';
            return false;
        }
    },

    /* The worker. One flight at a time; a call during a flight
       queues one more run after it. force (tap-to-retry)
       attempts everything, even items inside backoff. */
    async flushOutbox(force) {
        if (this._wiping) return false;
        /* No profile open (boot/picker/gate) = no flush, ever.
           Rows wait in storage until their scope opens. */
        if (!this._openScope || !this._sameScope(this._openScope, this._scope())) return false;
        if (this._flushing) { this._flushQueued = true; return false; }
        const effForce = !!force || this._forceNextFlush;
        this._forceNextFlush = false;
        const gen = this._scopeGen;
        const scope = this._openScope;
        const fenced = () => gen !== this._scopeGen || !this._sameScope(this._openScope, scope);
        this._flushing = true;
        this._outboxSyncing = true;
        this._renderSyncIndicator();
        try {
            const items = await this._obAll();
            const now = Date.now();
            const deletedTitles = [];
            for (const item of items) {
                /* Only the open scope's rows: other profiles',
                   other accounts' and legacy unscoped rows are
                   skipped untouched (no attempt, no backoff). */
                if (!this._isFlushable(item)) continue;
                if (!effForce && item.nextAt && item.nextAt > now) continue;
                if (fenced()) break;
                let ok = false, failErr = null;
                try { ok = await this._pushOutboxItem(item); } catch (e) { ok = false; failErr = e; }
                /* Scope switched mid-flight: the request itself
                   used the item's own profile conn, but its
                   result must not delete/update rows or pending
                   under the new scope. Leave the item; it retries
                   (idempotently) when its scope reopens. */
                if (fenced()) { this._flushQueued = true; break; }
                if (ok === true || ok === 'drop') {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                    deletedTitles.push(item.titleId);
                } else {
                    item.attempts = (item.attempts || 0) + 1;
                    item.nextAt = Date.now() + this._backoffMs(item.attempts);
                    /* Simkl Phase 3: a retry failure refreshes
                       the stored reason (a 403 that became a
                       401 must not keep showing the old text). */
                    item.lastError = (failErr && failErr.message) || item.lastError || 'Sync failed';
                    await this._obPut(item);
                    this._outboxIds.add(item.id);
                }
            }
            if (!fenced()) {
                const rest = await this._obAll();
                const mine = rest.filter(x => x && x.id && this._isFlushable(x));
                this._outboxIds.clear();
                mine.forEach(x => this._outboxIds.add(x.id));
                this._outboxCount = mine.length;
                this._rebuildOutboxMirror(rest);
                deletedTitles.forEach(tid => {
                    if (!mine.some(x => x.titleId === tid)) this._clearPending(tid, scope);
                });
            }
        } catch (e) {
            /* The worker never throws: a storage hiccup just
               means this round did nothing; the timer retries. */
        } finally {
            this._flushing = false;
            this._outboxSyncing = false;
            this._renderSyncIndicator();
            if (this._outboxCount > 0) this._scheduleOutboxTick();
            else this._clearOutboxTick();
            if (this._flushQueued) {
                this._flushQueued = false;
                this.flushOutbox(false);
            }
        }
        return true;
    },

    /* Tap-to-retry: the next flush attempts everything, even
       items still inside their backoff window. Returns the
       flush promise so the editor can re-render after it. */
    retryOutbox() {
        this._forceNextFlush = true;
        return this.flushOutbox(false);
    },

    _scheduleOutboxTick() {
        this._clearOutboxTick();
        this._outboxTimer = setTimeout(() => { this.flushOutbox(false); }, 30000);
    },
    _clearOutboxTick() {
        if (this._outboxTimer) { clearTimeout(this._outboxTimer); this._outboxTimer = 0; }
    },

    /* Library header indicator: synced / syncing / N pending. */
    /* Simkl Phase 3: per-provider status — the count button
       stays, but each failed provider now names its reason
       underneath instead of a bare "pending". */
    syncIndicatorHTML() {
        if (this._outboxSyncing) return `<span class="text-secondary">Syncing…</span>`;
        const n = this._outboxCount || 0;
        if (n > 0) {
            const lines = Object.keys(this._outboxReasons || {}).map(p => {
                const r = this._outboxReasons[p];
                return `<div class="text-secondary">${App._escEp(p)} — ${App._escEp((r.reason || 'Sync failed').slice(0, 120))}</div>`;
            }).join('');
            return `<button class="btn-secondary" onclick="Tracker.retryOutbox()">${n} pending — tap to retry</button>${lines}`;
        }
        return `<span class="text-secondary">✓ Synced</span>`;
    },
    _renderSyncIndicator() {
        if (App.currentScreen === 'screen-library') App.renderLibrary();
    },

    /* Started once from App.init: loads the persisted queue,
       wires the triggers, and immediately flushes what's due
       (marks from a previous session that never landed). */
    async startOutboxWorker() {
        /* Boot: restore durable pending intent (converting
           unfinished pushes to scoped outbox rows) and load the
           mirror — but flush NOTHING until a profile opens
           (_scopeOpened kicks the first flush). Legacy rows
           stay quarantined in storage. */
        try { await this._restorePending(); } catch (e) {}
        try { await this._refreshOutboxMirror(); } catch (e) {}
        if (!this._outboxListeners) {
            this._outboxListeners = true;
            try {
                window.addEventListener('online', () => { this.flushOutbox(false); });
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') this.flushOutbox(false);
                });
            } catch (e) {}
        }
        this._renderSyncIndicator();
    }
});
