// Tracker feature module — loaded in index.html order.
Object.assign(Tracker, {
    /* ---- Never-regress funnel (Phase 2 item 6) ----
       Every tracker write is decided per provider against that
       provider's OWN known entry (RAM cache, displayed slot, or
       persisted TrackStore list). Advance mode (marks, auto-mark,
       reconcile) pushes only when local progress is strictly
       greater than the tracker's; a tracker already ahead is a
       confirmed no-op, never a regression. Explicit mode (eye
       unmark, editor lowering) is the only path that may lower.
       Unknown state (list never loaded anywhere) is NOT assumed
       to be 0: advance writes hold as pending/outbox until the
       list loads, so a blind push can never regress a tracker
       we simply haven't read yet. Non-CURRENT statuses
       (PAUSED/DROPPED/PLANNING/REPEATING/COMPLETED) are preserved
       on advance writes unless the write completes the title. */
    _knownInLists(lists, title) {
        let found = null;
        Object.values(lists || {}).forEach(g => (g.entries || []).forEach(e => {
            if (this._entryMatches(e, title)) found = { progress: e.progress || 0, status: e.status || null };
        }));
        return found;
    },
    /* Sync known-state: {loaded, entry}. loaded=false means we
       have never seen this provider's list this session. */
    _knownEntry(provider, title) {
        const cached = App.trackingCache && App.trackingCache[provider];
        if (cached && cached.lists) return { loaded: true, entry: this._knownInLists(cached.lists, title) };
        if (App.trackingLists && App.trackingListsProvider === provider) {
            return { loaded: true, entry: this._knownInLists(App.trackingLists, title) };
        }
        return { loaded: false, entry: null };
    },
    async _knownEntryAsync(provider, title, pid) {
        const ram = this._knownEntry(provider, title);
        if (ram.loaded) return ram;
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getList && pid) {
                const stored = await TrackStore.getList(provider, pid);
                if (stored && stored.lists) {
                    return { loaded: true, entry: this._knownInLists(TrackStore.expandLists(stored.lists), title) };
                }
            }
        } catch (e) {}
        return { loaded: false, entry: null };
    },
    /* Decide one provider write. Returns
       {action:'push'|'skip'|'hold', progress, status, removeFrom, removeTo}
       status is the AniList-enum status to send (callers map it);
       removeFrom/removeTo set only for an explicit Simkl lowering. */
    _funnelDecision(provider, title, progress, known, explicit) {
        const total = (title && title.eps) || 0;
        const completes = total > 0 && progress >= total;
        if (explicit) {
            const status = completes ? 'COMPLETED' : (progress > 0 ? 'CURRENT' : 'PLANNING');
            const d = { action: 'push', progress: progress, status: status };
            if (provider === 'Simkl') {
                const knownProg = known && known.entry ? known.entry.progress : null;
                const upper = knownProg != null ? knownProg : total;
                if (upper > progress) { d.removeFrom = progress + 1; d.removeTo = upper; }
                else if (knownProg == null && !total) {
                    /* Cannot name the episodes to remove and must
                       not fake an unmark: hold for list load. */
                    return { action: 'hold', progress: progress, status: status };
                }
            }
            return d;
        }
        if (!known || !known.loaded) return { action: 'hold', progress: progress, status: null };
        const entry = known.entry;
        if (!entry) {
            /* List loaded, title absent = tracker progress is
               genuinely 0; only a positive mark is worth sending. */
            if (progress <= 0) return { action: 'skip', progress: progress, status: null };
            return { action: 'push', progress: progress, status: completes ? 'COMPLETED' : 'CURRENT' };
        }
        if (entry.progress >= progress && !(completes && entry.status !== 'COMPLETED' && entry.progress === progress)) {
            return { action: 'skip', progress: entry.progress, status: entry.status };
        }
        let status;
        if (completes && entry.status !== 'REPEATING') status = 'COMPLETED';
        else if (entry.status === 'PLANNING' && progress > 0) status = 'CURRENT';
        else if (entry.status && entry.status !== 'CURRENT') status = entry.status;
        else status = 'CURRENT';
        return { action: 'push', progress: progress, status: status };
    },

    /* Update (or add) the title's entry in cached lists. Scope
       null = every provider's cache + the displayed slot; a
       provider name = just that provider's cache (+ the
       displayed slot when it shows that provider — the slot
       usually IS the cache object, the seen-set dedupes that).
       An entry is only added when a status is known (a
       status-less apply, like a Simkl episodes-only editor
       save, updates in place but never invents a group). */
    _updateCachedEntries(title, progress, status, scope, score, guard) {
        const nowSec = Math.floor(Date.now() / 1000);
        const seen = new Set();
        let touched = 0;
        const applyToLists = (lists, provider) => {
            if (!lists || seen.has(lists)) return;
            seen.add(lists);
            let found = false;
            Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
                if (!this._entryMatches(e, title)) return;
                found = true;
                /* Advance mode never lowers the cached tracker
                   entry or flips its status: the tracker may be
                   ahead of this device, and the optimistic UI
                   must not paint a regression that the funnel
                   will (correctly) refuse to send. Explicit
                   unmarks apply exactly. */
                if (guard && !guard.explicit) {
                    if (progress > (e.progress || 0)) {
                        e.progress = progress;
                        const total = title.eps || 0;
                        if (total > 0 && progress >= total && e.status !== 'REPEATING') e.status = 'COMPLETED';
                        else if (e.status === 'PLANNING' && progress > 0) e.status = 'CURRENT';
                        else if (!e.status || e.status === 'CURRENT') e.status = status || e.status;
                    }
                } else {
                    e.progress = progress;
                    if (status) e.status = status;
                }
                /* Phase 7: a user score rides along when given
                   (MAL editor save) — omitted otherwise, so an
                   unset score never clears an existing one. */
                if (typeof score === 'number') e.score = score;
                e.updatedAt = nowSec;
                touched++;
            }));
            if (!found && status && !(guard && !guard.explicit && progress <= 0)) {
                if (!lists[status]) lists[status] = { name: status, entries: [] };
                lists[status].entries.push({
                    entryId: title.anilistId || title.malId || 0,
                    status: status,
                    progress: progress,
                    score: (typeof score === 'number' ? score : 0),
                    updatedAt: nowSec,
                    createdAt: nowSec,
                    completedAt: status === 'COMPLETED' ? nowSec : 0,
                    media: title
                });
                touched++;
            }
        };
        if (scope) {
            const cached = App.trackingCache[scope];
            if (cached && cached.lists) applyToLists(cached.lists, scope);
        } else {
            Object.entries(App.trackingCache || {}).forEach(([prov, c]) => { if (c && c.lists) applyToLists(c.lists, prov); });
        }
        if (App.trackingLists && (!scope || App.trackingListsProvider === scope)) applyToLists(App.trackingLists, App.trackingListsProvider);
        return touched;
    },

    /* The one funnel. opts: {epsSet (explicit local set for the
       per-episode toggle — otherwise 1..progress), push (false
       = the mark-all revert: local only, no cache touch, no
       pending, no push, by ruling)}. Status: explicit, else
       COMPLETED when progress reaches the total, else CURRENT
       — the same status the push itself sends. */
    setProgress(title, progress, status, opts) {
        if (!title || !title.id) return;
        opts = opts || {};
        if (opts.seconds != null && typeof Storage !== 'undefined' && typeof Storage.shouldTrackClip === 'function'
            && !Storage.shouldTrackClip(title, opts.seconds, opts.durationSec)) {
            return;
        }
        const pushing = opts.push !== false;
        progress = Math.max(0, Math.floor(progress) || 0);
        this._prunePending();
        let prevMax = 0;
        try {
            const eps = ((Storage.getWatched()[title.id] || {}).eps || []);
            prevMax = eps.length ? Math.max.apply(null, eps) : 0;
        } catch (e) {}
        // (1) Local first: the device is the truth.
        const epsSet = opts.epsSet ? opts.epsSet.slice().sort((a, b) => a - b)
            : (progress > 0 ? Array.from({ length: progress }, (_, i) => i + 1) : []);
        const meta = (typeof App.titleMeta === 'function') ? App.titleMeta(title) : null;
        Storage.setWatchedEps(title.id, epsSet, meta);
        try { Storage.setUnwatched(title.id, !epsSet.length); } catch (e) {}
        // Auto-promote local PLANNING -> CURRENT on first episode watched;
        // keep DROPPED / PAUSED untouched and preserve REPEATING on completion.
        let localStatusCanon = null;
        try {
            const localEntry = Storage.getLocalEntry ? Storage.getLocalEntry(title.id) : null;
            if (localEntry && localEntry.status) {
                localStatusCanon = (typeof App._normalizeLibStatus === 'function')
                    ? App._normalizeLibStatus(localEntry.status)
                    : String(localEntry.status).toUpperCase();
                if (epsSet.length > 0) {
                    const completesLocal = !!(title.eps && progress >= title.eps);
                    if (localStatusCanon === 'PLANNING') {
                        const nextDisplay = completesLocal ? 'Completed' : 'Watching';
                        Storage.setLocalStatus(title.id, nextDisplay, meta);
                        localStatusCanon = completesLocal ? 'COMPLETED' : 'CURRENT';
                    } else if (completesLocal && localStatusCanon !== 'REPEATING' && localStatusCanon !== 'DROPPED' && localStatusCanon !== 'PAUSED' && localStatusCanon !== 'COMPLETED') {
                        Storage.setLocalStatus(title.id, 'Completed', meta);
                        localStatusCanon = 'COMPLETED';
                    }
                }
            }
        } catch (e) {}
        // (2) Optimistic cache update + (3) pending intent — only
        // for changes that will be pushed. A revert leaves tracker
        // data alone: the tracker tab keeps showing tracker truth
        // while Details shows local truth via the unwatch flag.
        const completes = !!(title.eps && progress >= title.eps);
        const effStatus = status || (localStatusCanon === 'REPEATING' ? 'REPEATING'
            : (completes ? 'COMPLETED'
                : (localStatusCanon === 'DROPPED' || localStatusCanon === 'PAUSED' ? localStatusCanon : 'CURRENT')));
        const markScope = this._scope();
        /* Explicit intent: eye-unmark passes it; any local
           lowering is explicit by construction (auto-mark only
           adds). Everything else is advance mode and the funnel
           refuses to regress any tracker. Known per-provider
           state is snapshotted BEFORE the optimistic cache
           update overwrites it. */
        const explicit = !!opts.explicit || progress < prevMax;
        const knownSnapshot = {};
        ['AniList', 'Simkl', 'MyAnimeList'].forEach(prov => { knownSnapshot[prov] = this._knownEntry(prov, title); });
        if (pushing) {
            this._updateCachedEntries(title, progress, effStatus, null, undefined, { explicit: explicit });
            this._setPending(title, progress, effStatus, progress < prevMax,
                this._applicableProviders(title, progress, explicit), explicit);
        }
        // (4) Re-render immediately: the bar moves in this frame.
        if (App.currentScreen === 'screen-library') App.renderLibrary();
        if (App.currentScreen === 'screen-details') App.renderDetails();
        if (App.currentScreen === 'screen-home' && typeof App.renderContinueWatching === 'function') App.renderContinueWatching();
        try { if (typeof Storage !== 'undefined' && Storage._emitCwDirty) Storage._emitCwDirty('progress'); } catch (e) {}
        // (5) Push; on confirmation clear the intent and schedule
        // the debounced post-mark refresh (800ms, cooldown-free:
        // _libBgAt is reset so the refresh actually runs instead
        // of dying on the old 30s cooldown).
        if (!pushing) return;
        let pushP = null;
        try { pushP = App.pushAnilistProgress(title, { explicit: explicit, known: knownSnapshot, scope: markScope }); } catch (e) { pushP = null; }
        if (!pushP || !pushP.then) return;
        pushP.then(async res => {
            // Phase 6: every provider whose push actually failed
            // gets a durable outbox item (coalesced per
            // title+provider, latest progress wins). Skipped
            // providers are never enqueued.
            if (res && res.results) {
                for (const provider of ['AniList', 'Simkl', 'MyAnimeList']) {
                    if (res.results[provider] === false) {
                        try { await this.enqueueOutbox(title, progress, effStatus, provider, res.reasons && res.reasons[provider], { scope: markScope, explicit: explicit, error: res.errors && res.errors[provider] }); } catch (e) {}
                    }
                }
            }
            if (res && res.attempted === 0) { this._clearPending(title.id, markScope); }
            else if (res && res.ok) {
                this._clearPending(title.id, markScope);
                if (App._postMarkTimer) clearTimeout(App._postMarkTimer);
                App._postMarkTimer = setTimeout(() => {
                    if (!this._sameScope(this._openScope, markScope)) return;
                    App._libBgAt = 0;
                    App.fetchTrackingLists().then(() => {
                        if (App.currentScreen === 'screen-library') App.renderLibrary();
                    });
                }, 800);
            }
            // A failed push keeps its pending record: the overlay
            // holds the bar until it expires (10 min) or the
            // outbox worker confirms it.
            // Worker kick after every mark: flushes any DUE items
            // from earlier sessions (fresh failures aren't due —
            // their backoff hasn't elapsed — so this never
            // hammers a just-failed push).
            try { this.flushOutbox(false); } catch (e) {}
        }, () => {});
    },

    /* Shared apply step for confirmed editor saves: update one
       provider's cached entries (+ the visible card) right now.
       No local write, no pending, no push — the save already
       happened, directly, with its own result reporting. */
    applyLocal(provider, title, progress, status, score) {
        if (!provider || !title || !title.id) return;
        this._updateCachedEntries(title, progress, status || null, provider, score);
        if (App.currentScreen === 'screen-library') App.renderLibrary();
        if (App.currentScreen === 'screen-details') App.renderDetails();
    },

    /* Pending overlay: re-apply unconfirmed local marks on top
       of a freshly fetched list, so a stale fetch can never
       jump the bar back. A lowered intent (explicit unmark)
       sets the count exactly; a normal mark only ever raises
       it (remote higher still wins — the user watched more
       elsewhere). Status rides along when recorded. Returns
       how many entries were changed. */
    _applyPendingOverlay(lists) {
        if (!lists) return 0;
        this._prunePending();
        const pending = this._pending();
        const keys = Object.keys(pending);
        if (!keys.length) return 0;
        const byKey = {};
        keys.forEach(k => {
            const r = pending[k];
            byKey[k] = r;
            if (r.anilistId) byKey['a' + r.anilistId] = r;
            if (r.malId) byKey['mal_' + r.malId] = r;
        });
        let applied = 0;
        Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
            const m = e && e.media;
            if (!m) return;
            const rec = byKey[m.id];
            if (!rec) return;
            let changed = false;
            if (rec.lowered) {
                if (e.progress !== rec.progress) { e.progress = rec.progress; changed = true; }
            } else if (rec.progress > e.progress) {
                e.progress = rec.progress; changed = true;
            }
            if (rec.status && e.status !== rec.status) { e.status = rec.status; changed = true; }
            if (changed) {
                e.updatedAt = Math.max(e.updatedAt || 0, Math.floor(rec.at / 1000));
                applied++;
            }
        }));
        return applied;
    },

    /* Two-way reconcile on a fresh fetch, Aniyomi-style. Only
       titles with local state are touched (a first connect must
       not flood local watched with hundreds of remote entries).
       Remote ahead -> pull local up (union, so the set shape
       survives — holes stay holes). Local ahead with nothing
       pending -> re-push it (the offline-mark recovery path;
       fire-and-forget, skipInvalidate so the fresh fetch isn't
       immediately trashed). Explicit local unmarks (unwatch
       flag), pending intents, and outbox-queued titles always
       win over remote — the worker owns a queued title's
       retries, so reconcile must not double-push it. */
    _reconcileFetched(lists, active) {
        if (!lists) return;
        let watched = {};
        let unwatched = {};
        try { watched = Storage.getWatched() || {}; } catch (e) {}
        try { unwatched = Storage.getUnwatched() || {}; } catch (e) {}
        this._prunePending();
        const pending = this._pending();
        const pendingKeys = new Set();
        Object.keys(pending).forEach(k => {
            pendingKeys.add(k);
            const r = pending[k];
            if (r.anilistId) pendingKeys.add('a' + r.anilistId);
            if (r.malId) pendingKeys.add('mal_' + r.malId);
        });
        Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
            const m = e && e.media;
            if (!m) return;
            const candidates = [m.id];
            if (m.anilistId) candidates.push('a' + m.anilistId);
            if (m.malId) candidates.push('mal_' + m.malId);
            const matched = candidates.filter(k => k && watched[k] && Array.isArray(watched[k].eps));
            if (!matched.length) return;
            if (matched.some(k => unwatched[k])) return;
            if (candidates.some(k => k && pendingKeys.has(k))) return;
            if (active && this._openScope && candidates.some(k => k && this._outboxIds.has(this._outboxId(this._openScope, active, k)))) return;
            let localMax = 0;
            matched.forEach(k => {
                const eps = watched[k].eps || [];
                if (eps.length) localMax = Math.max(localMax, Math.max.apply(null, eps));
            });
            const remote = e.progress || 0;
            if (remote > localMax) {
                /* Phase 7: pull up hole-preserving, like the
                   display merge — only episodes ABOVE each key's
                   own max are added (watched elsewhere, never
                   locally present, so no deliberate hole can
                   live there). A middle hole below the max is
                   never filled by a pull-up. */
                matched.forEach(k => {
                    const cur = watched[k].eps || [];
                    const curMax = cur.length ? Math.max.apply(null, cur) : 0;
                    const set = new Set(cur);
                    for (let n = curMax + 1; n <= remote; n++) set.add(n);
                    try { Storage.setWatchedEps(k, Array.from(set).sort((a, b) => a - b), null); } catch (err) {}
                });
            } else if (localMax > remote) {
                const t = { id: matched[0], eps: m.eps || 0, anilistId: m.anilistId || null, malId: m.malId || null };
                try {
                    const p = App.pushAnilistProgress(t, { skipInvalidate: true });
                    if (p && p.catch) p.catch(() => {});
                } catch (err) {}
            }
        }));
    },

});
