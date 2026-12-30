// Tracker feature module — loaded in index.html order.
Object.assign(Tracker, {
    /* ============================================================
       TRACKER LAYER PHASE 6 + STEP 1 — durable outbox with state
       machine and provider-aware error classification.
       Item statuses:
         - 'pending'               (default / legacy)
         - 'needs-auth'            (401/403; never dropped automatically)
         - 'failed-permanent'      (400/404/not_found; visible + dismissible)
         - 'held-account-mismatch' (queued under different accountId)
       Provider state (persisted per scope):
         { pausedUntil, reason, needsAuth, authReason, cooldownUntil }
       ============================================================ */
    _outboxIds: new Set(),
    _outboxReasons: {},
    _outboxCount: 0,
    _outboxSyncing: false,
    _flushing: false,
    _flushQueued: false,
    _forceNextFlush: false,
    _outboxTimer: 0,
    _outboxListeners: false,
    _memOutbox: new Map(),
    _memProviderState: {},

    _backoffMs(attempts, withJitter) {
        const table = [5000, 15000, 60000, 300000];
        const base = table[Math.min(Math.max(attempts, 1), 4) - 1];
        if (!withJitter) return base;
        return Math.round(base * (1 + Math.random() * 0.2));
    },

    _itemStatus(item) {
        const s = item && item.status;
        if (s === 'needs-auth' || s === 'failed-permanent' || s === 'held-account-mismatch' || s === 'pending') return s;
        return 'pending';
    },

    _providerStateKey(scope) {
        const s = scope || this._openScope || this._scope();
        if (!s || !s.pid) return '';
        return 'ganime_outbox_state_' + encodeURIComponent(s.uid || 'guest') + '_' + encodeURIComponent(s.pid);
    },

    _readProviderStates(scope) {
        const k = this._providerStateKey(scope);
        if (!k) return {};
        try {
            if (typeof localStorage !== 'undefined' && localStorage.getItem) {
                const raw = localStorage.getItem(k);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        this._memProviderState[k] = parsed;
                        return parsed;
                    }
                }
            }
        } catch (e) {}
        return this._memProviderState[k] || {};
    },

    _writeProviderStates(states, scope) {
        const k = this._providerStateKey(scope);
        if (!k) return;
        this._memProviderState[k] = states || {};
        try {
            if (typeof localStorage !== 'undefined' && localStorage.setItem) {
                localStorage.setItem(k, JSON.stringify(states || {}));
            }
        } catch (e) {}
    },

    _getProviderState(provider, scope) {
        const all = this._readProviderStates(scope);
        return Object.assign({ pausedUntil: 0, reason: '', needsAuth: false, authReason: '', cooldownUntil: 0 }, all[provider] || {});
    },

    _setProviderState(provider, patch, scope) {
        const all = this._readProviderStates(scope);
        const cur = Object.assign({ pausedUntil: 0, reason: '', needsAuth: false, authReason: '', cooldownUntil: 0 }, all[provider] || {});
        all[provider] = Object.assign(cur, patch || {});
        this._writeProviderStates(all, scope);
        return all[provider];
    },

    clearProviderState(provider, pid) {
        const scope = pid ? { uid: this._scope().uid, pid: pid } : (this._openScope || this._scope());
        const all = this._readProviderStates(scope);
        if (all[provider]) {
            delete all[provider];
            this._writeProviderStates(all, scope);
        }
        this._renderSyncIndicator();
    },

    _clampRetryAfterMs(raw, minMs, maxMs, fallbackMs) {
        const str = raw == null ? '' : String(raw).trim();
        let ms = NaN;
        if (str && /^\d+$/.test(str)) ms = Number(str) * 1000;
        else if (str) {
            const dt = Date.parse(str);
            if (!isNaN(dt)) ms = dt - Date.now();
        }
        if (!isFinite(ms) || ms <= 0) ms = fallbackMs;
        return Math.max(minMs, Math.min(maxMs, ms));
    },

    /* Provider-aware error classifier for AniList, Simkl, and MyAnimeList. */
    classifyError(provider, errOrRes) {
        const p = String(provider || (errOrRes && errOrRes.provider) || '');
        if (!errOrRes) return { kind: 'transient', message: 'Sync failed' };
        const simkl = errOrRes.simkl || null;
        const gqlErrs = Array.isArray(errOrRes.graphqlErrors) ? errOrRes.graphqlErrors : null;
        const firstGql = gqlErrs && gqlErrs[0] ? gqlErrs[0] : null;
        const data = (errOrRes.data && typeof errOrRes.data === 'object') ? errOrRes.data : null;

        const code = String((simkl && simkl.error) || (data && data.error) || errOrRes.error || '').trim();
        const msg = String(
            (simkl && simkl.message) ||
            (firstGql && firstGql.message) ||
            (data && (data.error_description || data.message || data.error)) ||
            errOrRes.message ||
            ''
        ).trim();
        const retryAfter = (simkl && simkl.retryAfter != null) ? simkl.retryAfter : errOrRes.retryAfter;
        const pausedUntil = Number((simkl && simkl.pausedUntil) || errOrRes.pausedUntil || 0);
        const rlRemRaw = (errOrRes.rateLimitRemaining != null) ? errOrRes.rateLimitRemaining : (simkl && simkl.rateLimitRemaining);
        const rlZero = (rlRemRaw !== null && rlRemRaw !== undefined && rlRemRaw !== '' && Number(rlRemRaw) <= 0);

        let status = Number((simkl && simkl.status) || errOrRes.status || (firstGql && firstGql.status) || 0);
        if (firstGql && (!status || status === 200)) {
            if (/too many requests|rate.?limit/i.test(msg)) status = 429;
            else if (/invalid token|unauthenticated|unauthorized|expired token/i.test(msg)) status = 401;
            else if (/forbidden|insufficient|scope|permission/i.test(msg)) status = 403;
            else if (/not found/i.test(msg)) status = 404;
            else status = 400;
        }

        const base = rlZero ? { cooldownMs: 2000 } : {};

        if (status === 409 && (!code || code === 'already_watched' || /already.?watched/i.test(msg))) {
            return Object.assign(base, { kind: 'idempotent-success', status: 409, message: msg || 'Already watched' });
        }
        if (status === 401) {
            return Object.assign(base, {
                kind: 'needs-auth', status: 401, code,
                message: msg || (p + ' login expired — reconnect to send')
            });
        }
        if (status === 403) {
            const authMsg = (code === 'insufficient_scope' || code === 'oauth2_token_required')
                ? (p + ' permissions missing (' + code + ') — reconnect to send')
                : (msg || (p + ' permissions missing — reconnect to send'));
            return Object.assign(base, { kind: 'needs-auth', status: 403, code, message: authMsg });
        }

        if (p === 'Simkl' && status === 429) {
            if (code === 'rate_limit') {
                // IGNORE Retry-After on Simkl rate_limit (contains daily reset timestamp).
                return Object.assign(base, {
                    kind: 'transient', status: 429, code, retryMs: 2000, ignoreRetryAfter: true,
                    message: msg || 'Simkl short rate limit — retrying shortly'
                });
            }
            if (code === 'user_limit_exceeded' || code === 'app_limit_exceeded') {
                const pauseMs = this._clampRetryAfterMs(retryAfter, 60 * 1000, 24 * 60 * 60 * 1000, 15 * 60 * 1000);
                const until = pausedUntil > Date.now() ? pausedUntil : (Date.now() + pauseMs);
                return Object.assign(base, {
                    kind: 'provider-pause', status: 429, code, pauseMs: until - Date.now(), pausedUntil: until,
                    message: msg || ('Simkl quota reached (' + code + ') — paused')
                });
            }
            if (pausedUntil > Date.now()) {
                return Object.assign(base, {
                    kind: 'provider-pause', status: 429, code, pauseMs: pausedUntil - Date.now(), pausedUntil,
                    message: msg || 'Simkl writes paused — retry later'
                });
            }
            const pauseMs = this._clampRetryAfterMs(retryAfter, 60 * 1000, 24 * 60 * 60 * 1000, 15 * 60 * 1000);
            return Object.assign(base, {
                kind: 'provider-pause', status: 429, code, pauseMs, pausedUntil: Date.now() + pauseMs,
                message: msg || 'Simkl rate limit — paused'
            });
        }

        if (p === 'Simkl' && status === 412) {
            const pauseMs = this._clampRetryAfterMs(retryAfter, 60 * 1000, 24 * 60 * 60 * 1000, 15 * 60 * 1000);
            const until = pausedUntil > Date.now() ? pausedUntil : (Date.now() + pauseMs);
            return Object.assign(base, {
                kind: 'provider-pause', status: 412, code: code || 'client_id_failed',
                pauseMs: until - Date.now(), pausedUntil: until,
                message: msg || ('Simkl paused (' + (code || 'client_id_failed') + ', HTTP 412)')
            });
        }

        if ((p === 'AniList' || p === 'MyAnimeList') && status === 429) {
            const pauseMs = this._clampRetryAfterMs(retryAfter, 1000, 300 * 1000, 60 * 1000);
            return Object.assign(base, {
                kind: 'provider-pause', status: 429, code, pauseMs, pausedUntil: Date.now() + pauseMs,
                message: msg || (p + ' rate limit — paused ' + Math.ceil(pauseMs / 1000) + 's')
            });
        }

        if (p === 'Simkl' && status === 400 && code === 'RATE_LIMIT') {
            return Object.assign(base, {
                kind: 'transient', status: 400, code, retryMs: 2000,
                message: msg || 'Simkl short rate limit — retrying shortly'
            });
        }

        if (status === 400 || status === 404 || code === 'not_found') {
            return Object.assign(base, {
                kind: 'failed-permanent', status, code,
                message: msg || (p + ' rejected this item (HTTP ' + (status || 'error') + ')')
            });
        }

        return Object.assign(base, { kind: 'transient', status, code, message: msg || 'Sync failed' });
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

    async enqueueOutbox(title, progress, status, provider, reason, opts) {
        if (this._wiping) return null;
        if (!title || !title.id || !provider) return null;
        opts = opts || {};
        const scope = opts.scope || this._scope();
        if (!scope || !scope.pid) return null;

        const cls = opts.error ? this.classifyError(provider, opts.error) : null;
        if (cls && cls.cooldownMs) {
            const cur = this._getProviderState(provider, scope);
            this._setProviderState(provider, { cooldownUntil: Math.max(cur.cooldownUntil || 0, Date.now() + cls.cooldownMs) }, scope);
        }
        if (cls && cls.kind === 'idempotent-success') return null;

        const id = this._outboxId(scope, provider, title.id);
        let attempts = opts.due ? 0 : 1;
        let effProgress = progress, effStatus = status || null, effExplicit = !!opts.explicit;
        let itemStatus = 'pending';
        let nextAt = opts.due ? Date.now() : Date.now() + this._backoffMs(attempts, true);
        let lastError = (cls && cls.message) || reason || 'Sync failed';

        if (cls) {
            if (cls.kind === 'needs-auth') {
                itemStatus = 'needs-auth';
                this._setProviderState(provider, { needsAuth: true, authReason: cls.message }, scope);
            } else if (cls.kind === 'failed-permanent') {
                itemStatus = 'failed-permanent';
            } else if (cls.kind === 'provider-pause') {
                this._setProviderState(provider, { pausedUntil: cls.pausedUntil, reason: cls.message }, scope);
                nextAt = cls.pausedUntil;
            } else if (cls.kind === 'transient' && cls.retryMs != null) {
                nextAt = Date.now() + cls.retryMs;
            }
        }

        const acct = (typeof Storage !== 'undefined' && Storage.getTrackerAccount)
            ? Storage.getTrackerAccount(provider, scope.pid)
            : { accountId: '', username: '' };
        const accountId = opts.accountId != null ? String(opts.accountId) : (acct.accountId || '');
        const username = opts.username != null ? String(opts.username) : (acct.username || '');

        try {
            const all = await this._obAll();
            const existing = all.find(x => x && x.id === id);
            if (existing) {
                const exStatus = this._itemStatus(existing);
                // Do not overwrite a held old-account item automatically.
                if (exStatus === 'held-account-mismatch' && existing.accountId !== accountId) {
                    return existing;
                }
                attempts = (existing.attempts || 0) + 1;
                const ep = existing.payload || {};
                if (!effExplicit && !ep.explicit && (ep.progress || 0) > effProgress) {
                    effProgress = ep.progress; effStatus = ep.status || effStatus;
                }
                if (ep.explicit && !effExplicit && effProgress <= (ep.progress || 0)) {
                    return existing;
                }
            }
        } catch (e) {}

        const item = {
            id: id, provider: provider, titleId: title.id,
            uid: scope.uid, pid: scope.pid,
            accountId: accountId,
            username: username,
            status: itemStatus,
            payload: {
                progress: effProgress, status: effStatus, explicit: effExplicit,
                eps: title.eps || 0, anilistId: title.anilistId || null,
                malId: title.malId || null, title: title.title || ''
            },
            attempts: attempts,
            nextAt: nextAt,
            createdAt: Date.now(),
            lastError: lastError
        };
        await this._obPut(item);
        if (this._isFlushable(item)) {
            this._outboxIds.add(id);
            this._outboxCount = this._outboxIds.size;
            this._outboxReasons[provider] = { titleId: title.id, title: title.title || '', reason: item.lastError };
            if (itemStatus === 'pending') this._scheduleOutboxTick();
        }
        this._renderSyncIndicator();
        return item;
    },

    /* Called on tracker connect/reconnect to guard against flushing
       old-account queued pushes into a newly connected account. */
    async onProviderConnected(provider, newAcct, prevAcct, pid) {
        const targetPid = pid || (this._openScope && this._openScope.pid) || this._scope().pid;
        if (!targetPid || !provider) return;
        const scope = { uid: this._scope().uid, pid: targetPid };
        const newId = String((newAcct && newAcct.accountId) || '');
        const prevId = String((prevAcct && prevAcct.accountId) || '');
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (!item || item.provider !== provider || !this._sameScope(this._rowScope(item), scope)) continue;
                const itemAcct = item.accountId ? String(item.accountId) : '';
                const curStatus = this._itemStatus(item);
                const mismatch = (itemAcct && newId && itemAcct !== newId)
                    || (!itemAcct && prevId && newId && prevId !== newId);
                if (mismatch) {
                    item.status = 'held-account-mismatch';
                    const who = item.username || (prevAcct && prevAcct.username) || itemAcct || prevId || 'previous account';
                    item.lastError = 'Queued under a different account (' + who + ') — held for safety';
                    await this._obPut(item);
                } else if (curStatus === 'needs-auth' || (curStatus === 'pending' && newId && !itemAcct)) {
                    if (newId && !itemAcct) {
                        item.accountId = newId;
                        item.username = (newAcct && newAcct.username) || item.username || '';
                    }
                    if (curStatus === 'needs-auth') {
                        item.status = 'pending';
                        item.attempts = 0;
                        item.nextAt = Date.now();
                    }
                    await this._obPut(item);
                }
            }
        } catch (e) {}
        this._setProviderState(provider, { needsAuth: false, authReason: '', pausedUntil: 0, reason: '', cooldownUntil: 0 }, scope);
        if (this._sameScope(this._openScope, scope)) {
            await this._refreshOutboxMirror();
            this.flushOutbox(false);
        }
    },

    async dismissOutboxItem(id) {
        if (!id) return;
        try {
            await this._obDel(id);
            this._outboxIds.delete(id);
            await this._refreshOutboxMirror();
        } catch (e) {}
    },

    async discardHeldOutbox(provider) {
        if (!provider) return;
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (item && item.provider === provider && this._isFlushable(item) && this._itemStatus(item) === 'held-account-mismatch') {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                }
            }
            await this._refreshOutboxMirror();
        } catch (e) {}
    },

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
            this._outboxSnapshot = mine;
            this._rebuildOutboxMirror(items);
            const hasPending = mine.some(x => this._itemStatus(x) === 'pending');
            if (hasPending) this._scheduleOutboxTick(); else this._clearOutboxTick();
        } catch (e) {}
        this._renderSyncIndicator();
    },

    getProviderSummary(provider, pid) {
        const scope = pid ? { uid: this._scope().uid, pid: pid } : (this._openScope || this._scope());
        const st = this._getProviderState(provider, scope);
        const snap = Array.isArray(this._outboxSnapshot) ? this._outboxSnapshot : [];
        const items = snap.filter(x => x && x.provider === provider && (!scope.pid || this._sameScope(this._rowScope(x), scope)));
        const failedItems = items.filter(x => this._itemStatus(x) === 'failed-permanent');
        const heldItems = items.filter(x => this._itemStatus(x) === 'held-account-mismatch');
        const needsAuthItems = items.filter(x => this._itemStatus(x) === 'needs-auth');
        const pendingItems = items.filter(x => this._itemStatus(x) === 'pending');
        return {
            total: items.length,
            pending: pendingItems.length,
            needsAuth: needsAuthItems.length || (st.needsAuth ? 0 : 0),
            providerNeedsAuth: !!st.needsAuth,
            authReason: st.authReason || '',
            pausedUntil: st.pausedUntil || 0,
            pauseReason: st.reason || '',
            failedPermanent: failedItems.length,
            heldMismatch: heldItems.length,
            failedItems,
            heldItems
        };
    },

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
            this._outboxSnapshot = (this._outboxSnapshot || []).filter(x => !(x && x.provider === provider && this._isFlushable(x)));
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
        this.clearProviderState(provider);
        this._renderSyncIndicator();
    },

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

    /* Returns { ok: true }, { ok: 'drop' }, or { ok: false, error, reason }. */
    async _pushOutboxItem(item) {
        if (!this._isFlushable(item)) return { ok: false, skippedScope: true };
        const p = item.payload || {};
        const gateTitle = { id: item.titleId, eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null, title: p.title || '' };
        const known = await this._knownEntryAsync(item.provider, gateTitle, item.pid);
        const decision = this._funnelDecision(item.provider, gateTitle, p.progress || 0, known, !!p.explicit);
        if (decision.action === 'skip') return { ok: true };
        if (decision.action === 'hold') {
            return { ok: false, hold: true, reason: 'Tracker list not loaded yet — held to avoid regressing ' + item.provider };
        }
        try {
            if (item.provider === 'AniList') {
                const conn = Storage.getAnilistConn(item.pid);
                if (!p.anilistId) return { ok: false, error: { status: 404, message: 'Missing AniList ID' }, reason: 'Missing AniList ID' };
                if (!conn || !conn.accessToken) return { ok: false, error: { status: 401, message: 'AniList not connected — reconnect to send' }, reason: 'AniList not connected — reconnect to send' };
                const token = await App.anilistAccessToken(item.pid);
                if (!token) return { ok: false, error: { status: 401, message: 'AniList session expired — reconnect to send' }, reason: 'AniList session expired — reconnect to send' };
                const res = await AniList.saveProgress(token, p.anilistId, decision.progress, decision.status || p.status || 'CURRENT');
                const saved = res && res.SaveMediaListEntry;
                if (saved && typeof saved.progress === 'number' && this._isFlushable(item)) {
                    this._updateCachedEntries({ id: item.titleId, anilistId: p.anilistId, malId: p.malId }, saved.progress, saved.status || null, 'AniList');
                    if (App.currentScreen === 'screen-library') App.renderLibrary();
                }
                return { ok: true };
            }
            if (item.provider === 'Simkl') {
                const conn = Storage.getSimklConn(item.pid);
                if (!conn || !conn.accessToken) return { ok: false, error: { status: 401, message: 'Simkl not connected — reconnect to send' }, reason: 'Simkl not connected — reconnect to send' };
                const t = { id: item.titleId, title: p.title || '', eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null };
                const skStatus = decision.status || p.status || ((p.eps && p.progress >= p.eps) ? 'COMPLETED' : 'CURRENT');
                if (decision.removeFrom) {
                    await App._simklCall(conn, tok => Trackers.simklRemoveProgress(conn.clientId, tok, t, decision.removeFrom, decision.removeTo), item.pid);
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, 0, skStatus), item.pid);
                } else {
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, decision.progress, skStatus), item.pid);
                }
                return { ok: true };
            }
            if (item.provider === 'MyAnimeList') {
                const conn = Storage.getMalConn(item.pid);
                if (!p.malId) return { ok: false, error: { status: 404, message: 'Missing MyAnimeList ID' }, reason: 'Missing MyAnimeList ID' };
                if (!conn || !conn.accessToken) return { ok: false, error: { status: 401, message: 'MyAnimeList not connected — reconnect to send' }, reason: 'MyAnimeList not connected — reconnect to send' };
                const malStatusMap = { CURRENT: 'watching', COMPLETED: 'completed', PLANNING: 'plan_to_watch', PAUSED: 'on_hold', DROPPED: 'dropped', REPEATING: 'watching' };
                const malStatus = malStatusMap[decision.status] || ((p.status === 'COMPLETED') ? 'completed' : 'watching');
                const body = { access_token: conn.accessToken, anime_id: p.malId, status: malStatus, num_watched_episodes: decision.progress };
                let r = await App._malRelayPost('/mal/update', body);
                if (!r.ok && r.status === 401) {
                    const fresh = await App._malRefreshAccess(conn, item.pid);
                    if (fresh) r = await App._malRelayPost('/mal/update', { ...body, access_token: fresh });
                }
                if (r.rateLimitRemaining === 0) {
                    const cur = this._getProviderState('MyAnimeList', { uid: item.uid, pid: item.pid });
                    this._setProviderState('MyAnimeList', { cooldownUntil: Math.max(cur.cooldownUntil || 0, Date.now() + 2000) }, { uid: item.uid, pid: item.pid });
                }
                if (r.ok) return { ok: true };
                const msg = (r.data && (r.data.error_description || r.data.error || r.data.message)) || ('MAL HTTP ' + (r.status || 'error'));
                return {
                    ok: false,
                    error: { status: r.status, data: r.data, retryAfter: r.retryAfter, rateLimitRemaining: r.rateLimitRemaining, message: msg, provider: 'MyAnimeList' },
                    reason: msg
                };
            }
            return { ok: 'drop' };
        } catch (e) {
            return { ok: false, error: e, reason: (e && e.message) || 'push failed' };
        }
    },

    async flushOutbox(force) {
        if (this._wiping) return false;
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
        let hasPending = false;
        try {
            const items = await this._obAll();
            const now = Date.now();
            const deletedTitles = [];
            const haltedProviders = new Set();
            for (const item of items) {
                if (!this._isFlushable(item)) continue;
                const status = this._itemStatus(item);
                if (status !== 'pending') continue;
                if (haltedProviders.has(item.provider)) continue;

                const provState = this._getProviderState(item.provider, scope);
                if (provState.needsAuth) { haltedProviders.add(item.provider); continue; }
                if (provState.pausedUntil && provState.pausedUntil > now) { haltedProviders.add(item.provider); continue; }
                if (!effForce && provState.cooldownUntil && provState.cooldownUntil > now) continue;
                if (!effForce && item.nextAt && item.nextAt > now) continue;
                if (fenced()) break;

                let res = null;
                try { res = await this._pushOutboxItem(item); } catch (e) { res = { ok: false, error: e, reason: (e && e.message) || 'Sync failed' }; }
                if (fenced()) { this._flushQueued = true; break; }

                const okVal = (res && typeof res === 'object') ? res.ok : res;
                if (okVal === true || okVal === 'drop') {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                    deletedTitles.push(item.titleId);
                    continue;
                }
                if (res && res.skippedScope) continue;
                if (res && res.hold) {
                    item.attempts = (item.attempts || 0) + 1;
                    item.nextAt = Date.now() + this._backoffMs(item.attempts, true);
                    item.lastError = res.reason || 'Tracker list not loaded yet';
                    await this._obPut(item);
                    this._outboxIds.add(item.id);
                    continue;
                }

                const cls = this.classifyError(item.provider, (res && res.error) || { message: (res && res.reason) || item.lastError });
                if (cls.cooldownMs) {
                    const cur = this._getProviderState(item.provider, scope);
                    this._setProviderState(item.provider, { cooldownUntil: Math.max(cur.cooldownUntil || 0, Date.now() + cls.cooldownMs) }, scope);
                }
                if (cls.kind === 'idempotent-success') {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                    deletedTitles.push(item.titleId);
                } else if (cls.kind === 'needs-auth') {
                    item.status = 'needs-auth';
                    item.lastError = cls.message;
                    await this._obPut(item);
                    this._outboxIds.add(item.id);
                    this._setProviderState(item.provider, { needsAuth: true, authReason: cls.message }, scope);
                    haltedProviders.add(item.provider);
                } else if (cls.kind === 'failed-permanent') {
                    item.status = 'failed-permanent';
                    item.lastError = cls.message;
                    await this._obPut(item);
                    this._outboxIds.add(item.id);
                } else if (cls.kind === 'provider-pause') {
                    this._setProviderState(item.provider, { pausedUntil: cls.pausedUntil, reason: cls.message }, scope);
                    haltedProviders.add(item.provider);
                } else {
                    item.attempts = (item.attempts || 0) + 1;
                    const waitMs = cls.retryMs != null ? cls.retryMs : this._backoffMs(item.attempts, true);
                    item.nextAt = Date.now() + waitMs;
                    item.lastError = cls.message || (res && res.reason) || item.lastError || 'Sync failed';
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
                this._outboxSnapshot = mine;
                this._rebuildOutboxMirror(rest);
                hasPending = mine.some(x => this._itemStatus(x) === 'pending');
                deletedTitles.forEach(tid => {
                    if (!mine.some(x => x.titleId === tid)) this._clearPending(tid, scope);
                });
            }
        } catch (e) {
        } finally {
            this._flushing = false;
            this._outboxSyncing = false;
            this._renderSyncIndicator();
            if (hasPending) this._scheduleOutboxTick();
            else this._clearOutboxTick();
            if (this._flushQueued) {
                this._flushQueued = false;
                this.flushOutbox(false);
            }
        }
        return true;
    },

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

    syncIndicatorHTML() {
        if (this._outboxSyncing) return `<span class="text-secondary">Syncing…</span>`;
        const esc = (s) => (typeof App !== 'undefined' && App._escEp) ? App._escEp(String(s || '')) : String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const snap = Array.isArray(this._outboxSnapshot) ? this._outboxSnapshot : [];
        const pending = snap.filter(x => this._itemStatus(x) === 'pending');
        const needsAuth = snap.filter(x => this._itemStatus(x) === 'needs-auth');
        const failed = snap.filter(x => this._itemStatus(x) === 'failed-permanent');
        const held = snap.filter(x => this._itemStatus(x) === 'held-account-mismatch');
        const parts = [];
        const now = Date.now();
        const pausedLines = ['AniList', 'Simkl', 'MyAnimeList'].map(p => {
            const st = this._getProviderState(p);
            if (st.pausedUntil && st.pausedUntil > now) {
                const mins = Math.max(1, Math.ceil((st.pausedUntil - now) / 60000));
                return `<div class="text-secondary">${esc(p)} paused (${mins}m) — ${esc((st.reason || 'Rate limit').slice(0, 100))}</div>`;
            }
            return '';
        }).filter(Boolean).join('');

        if (pending.length) {
            parts.push(`<button class="btn-secondary" onclick="Tracker.retryOutbox()">${pending.length} pending — tap to retry</button>`);
        }
        if (needsAuth.length) {
            parts.push(`<div class="text-secondary">${needsAuth.length} change${needsAuth.length === 1 ? '' : 's'} waiting — reconnect to send</div>`);
        }
        if (pausedLines) parts.push(pausedLines);
        if (failed.length) {
            failed.forEach(x => {
                const label = (x.payload && x.payload.title) || x.titleId;
                parts.push(`<div class="text-secondary">${esc(x.provider)} failed: ${esc(label)} — ${esc((x.lastError || 'Rejected').slice(0, 100))} <button class="btn-mini" onclick="Tracker.dismissOutboxItem(${esc(JSON.stringify(x.id))})">Dismiss</button></div>`);
            });
        }
        if (held.length) {
            const provs = Array.from(new Set(held.map(x => x.provider)));
            provs.forEach(p => {
                const c = held.filter(x => x.provider === p).length;
                parts.push(`<div class="text-secondary">${c} ${esc(p)} change${c === 1 ? '' : 's'} held from another account <button class="btn-mini" onclick="Tracker.discardHeldOutbox(${esc(JSON.stringify(p))})">Discard</button></div>`);
            });
        }
        if (!parts.length && (this._outboxCount || 0) > 0) {
            const lines = Object.keys(this._outboxReasons || {}).map(p => {
                const r = this._outboxReasons[p];
                return `<div class="text-secondary">${esc(p)} — ${esc((r.reason || 'Sync failed').slice(0, 120))}</div>`;
            }).join('');
            return `<button class="btn-secondary" onclick="Tracker.retryOutbox()">${this._outboxCount} pending — tap to retry</button>${lines}`;
        }
        if (parts.length) return parts.join('');
        return `<span class="text-secondary">✓ Synced</span>`;
    },
    _renderSyncIndicator() {
        if (App.currentScreen === 'screen-library') App.renderLibrary();
    },

    async startOutboxWorker() {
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
