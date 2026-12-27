/* ============================================================
   TRACKER LAYER PHASE 5 — optimistic sync core.
   One funnel for every progress change: write local, update
   the cached lists, record the unconfirmed intent, re-render,
   then push. toggleWatchedEp, markAllWatched and the player
   auto-mark (via add-only markWatchedEp) all call setProgress; the
   editor's per-provider saves can't use the all-provider
   funnel (they carry per-provider values, plus AniList
   score/notes/dates), so they share applyLocal instead — the
   same cache-update + re-render steps, scoped to one provider.
   No other code path writes progress. */
const Tracker = {
    /* A pending intent lives at most 10 minutes: long enough to
       cover a slow push, short enough that a dead push can't
       pin the bar forever (Phase 6 retries from the outbox). */
    PENDING_TTL_MS: 10 * 60 * 1000,

    /* ---- Scope (Phase 2 item 4): every outbox/pending row is
       owned by one account+profile. uid is the Firebase uid, or
       'guest' for guest sessions (distinct from every account);
       pid is the profile id. A row without BOTH is legacy and
       quarantined: kept in storage, never flushed, never shown
       in the count — its owner cannot be guessed safely.
       _openScope is set only when a profile is actually open
       (launchShell/quickSwap); the picker/gate close it, so the
       boot worker can load rows but never flush before a
       profile is chosen. _scopeGen fences in-flight flushes:
       any open/close/switch bumps it, and a flush that sees a
       new generation stops without deleting or updating rows
       based on a result from the previous scope. ---- */
    _openScope: null,
    _scopeGen: 0,
    _memPending: new Map(),

    _scope() {
        let uid = 'guest', pid = null;
        try {
            const a = Storage.getAuthState();
            if (a && a.signedIn && !a.isGuest && a.uid) uid = String(a.uid);
            pid = Storage.getActiveProfileId() || null;
        } catch (e) {}
        return { uid: uid, pid: pid };
    },
    _scopeKey(scope) { return scope ? (scope.uid + '|' + (scope.pid || '')) : ''; },
    _sameScope(a, b) { return !!a && !!b && a.uid === b.uid && !!a.pid && a.pid === b.pid; },
    _rowScope(row) {
        return (row && row.uid && row.pid) ? { uid: String(row.uid), pid: String(row.pid) } : null;
    },
    _scopeOpened() {
        const scope = this._scope();
        if (!scope.pid) { this._scopeClosed(); return; }
        if (this._sameScope(this._openScope, scope)) return;
        this._openScope = scope;
        this._scopeGen++;
        this._refreshOutboxMirror();
        this.flushOutbox(false);
    },
    _scopeClosed() {
        if (!this._openScope) return;
        this._openScope = null;
        this._scopeGen++;
        this._outboxIds.clear();
        this._outboxCount = 0;
        this._outboxReasons = {};
        this._clearOutboxTick();
    },

    /* RAM pending is keyed by scope+title so Profile A's intent
       can never overlay Profile B's lists. _pending() returns
       the OPEN scope's records keyed by titleId (the shape the
       overlay/reconcile code reads); mutations go through
       _setPending/_clearPending, which also persist. */
    _pendingKey(scope, titleId) {
        return encodeURIComponent(scope.uid) + '|' + encodeURIComponent(scope.pid) + '|' + encodeURIComponent(titleId);
    },
    _pendingAll() {
        if (!App._pendingProgress) App._pendingProgress = {};
        return App._pendingProgress;
    },
    _pending() {
        const out = {};
        const scope = this._openScope;
        if (!scope) return out;
        const all = this._pendingAll();
        Object.keys(all).forEach(k => {
            const r = all[k];
            if (r && this._sameScope(this._rowScope(r), scope)) out[r.titleId] = r;
        });
        return out;
    },
    _prunePending() {
        const all = this._pendingAll();
        const now = Date.now();
        Object.keys(all).forEach(k => {
            const r = all[k];
            if (now - ((r && r.at) || 0) > this.PENDING_TTL_MS) {
                delete all[k];
                this._pendingDel(k);
            }
        });
    },
    async _pendingPut(key, rec) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.putPending) { await TrackStore.putPending(key, rec); return; }
        } catch (e) {}
        this._memPending.set(key, rec);
    },
    async _pendingDel(key) {
        this._memPending.delete(key);
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.deletePending) await TrackStore.deletePending(key);
        } catch (e) {}
    },
    async _pendingRows() {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getAllPending) return (await TrackStore.getAllPending()) || [];
        } catch (e) {}
        return Array.from(this._memPending.entries()).map(([key, v]) => ({ ...v, key: key }));
    },
    /* Record intent durably BEFORE the push starts: if the tab
       dies mid-push, boot restores this row and converts it to
       outbox items for the providers that were applicable. */
    _setPending(title, progress, status, lowered, providers, explicit) {
        const scope = this._scope();
        if (!scope.pid || this._wiping) return null;
        const rec = {
            uid: scope.uid, pid: scope.pid, titleId: title.id,
            progress: progress, status: status, at: Date.now(),
            lowered: !!lowered, explicit: !!explicit || !!lowered,
            anilistId: title.anilistId || null, malId: title.malId || null,
            eps: title.eps || 0, title: title.title || '',
            providers: providers || []
        };
        const key = this._pendingKey(scope, title.id);
        this._pendingAll()[key] = rec;
        this._pendingPut(key, rec);
        return rec;
    },
    _clearPending(titleId, scope) {
        const sc = scope || this._openScope || this._scope();
        if (!sc || !sc.pid) return;
        const key = this._pendingKey(sc, titleId);
        delete this._pendingAll()[key];
        this._pendingDel(key);
    },
    /* Providers a push for this title would actually attempt —
       mirrors pushAnilistProgress' applicability rules, so a
       restored intent enqueues exactly those, never skipped
       providers. */
    _applicableProviders(title, progress, explicit) {
        const out = [];
        try {
            const al = Storage.getAnilistConn();
            if (al && al.accessToken && title.anilistId) out.push('AniList');
            const sk = Storage.getSimklConn();
            /* Explicit unmark-to-zero must reach Simkl too: the
               old progress>0 gate silently dropped it there
               while AniList/MAL regressed. */
            if (sk && sk.accessToken && (progress > 0 || explicit)) out.push('Simkl');
            const ml = Storage.getMalConn();
            if (ml && ml.accessToken && title.malId) out.push('MyAnimeList');
        } catch (e) {}
        return out;
    },
    /* Boot restore: scoped rows return to RAM; a row whose push
       never completed (no outbox item for an applicable
       provider) becomes outbox items due immediately — the
       re-push carries the same progress, so a push that DID
       land before the tab died is harmlessly repeated.
       Legacy unscoped rows are left in storage untouched. */
    async _restorePending() {
        const rows = await this._pendingRows();
        const items = await this._obAll();
        for (const row of rows) {
            const scope = this._rowScope(row);
            if (!scope || !row.titleId) continue;
            const key = row.key || this._pendingKey(scope, row.titleId);
            this._pendingAll()[key] = row;
            const providers = Array.isArray(row.providers) ? row.providers : [];
            if (!providers.length) { this._clearPending(row.titleId, scope); continue; }
            for (const provider of providers) {
                const id = this._outboxId(scope, provider, row.titleId);
                if (items.some(x => x && x.id === id)) continue;
                await this.enqueueOutbox(
                    { id: row.titleId, title: row.title || '', eps: row.eps || 0, anilistId: row.anilistId || null, malId: row.malId || null },
                    row.progress, row.status, provider, 'Restored pending mark',
                    { scope: scope, due: true, restored: true, explicit: !!(row.explicit || row.lowered) });
            }
        }
        this._prunePending();
    },

    _entryMatches(entry, title) {
        const m = entry && entry.media;
        if (!m || !title) return false;
        return m.id === title.id ||
            (title.anilistId && m.anilistId === title.anilistId) ||
            (title.malId && m.malId === title.malId);
    },


};
