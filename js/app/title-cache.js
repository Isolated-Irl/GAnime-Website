// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Home (Stage 4) ---------- */
    heroIndex: 0,
    heroTimer: null,
    currentTitleId: null,

    titleCache: {},
    _titleCacheMeta: {}, // id -> {fetchedAt, ttl, lastAccess, bytes, richness}
    _titleAccessSeq: 0,
    _titlePersistTimer: null,
    _ensureTitleInFlight: {},
    heroList: null,      // live hero titles (AniList); null = sample fallback
    liveRails: null,     // live rails (AniList); null = not loaded yet
    homeLiveFailed: false, // true only after a fetch round produced nothing
    homeRefreshFailed: false, // a background refresh failed while old rails stay on screen
    _homeFetching: false, // in-flight guard (lastHomeFetch stamps only on success now)

    /* ---------- Cache envelopes / TTL / LRU (item 12) ----------
       Persisted caches use {v, fetchedAt, ttl, data}. Legacy
       shapes are read with their old timestamp when one exists,
       otherwise fetchedAt=0 (stale), shown instantly where SWR
       applies, and rewritten in envelope form. */
    _cacheEnvelope(data, ttl, fetchedAt) {
        return { v: 2, fetchedAt: Number(fetchedAt) || 0, ttl: Number(ttl) || 0, data };
    },

    _unwrapCacheEnvelope(value, legacyFetchedAt, legacyTtl) {
        if (!value || typeof value !== 'object') return null;
        if (Object.prototype.hasOwnProperty.call(value, 'data') &&
            (Object.prototype.hasOwnProperty.call(value, 'fetchedAt') || Object.prototype.hasOwnProperty.call(value, 'ttl'))) {
            return { data: value.data, fetchedAt: Number(value.fetchedAt) || 0, ttl: Number(value.ttl) || 0, legacy: false };
        }
        return { data: value, fetchedAt: Number(legacyFetchedAt) || 0, ttl: Number(legacyTtl) || 0, legacy: true };
    },

    _isQuotaError(e) {
        return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    },

    /* Quota-safe storage write: evict disposable cache once and
       retry once. Never throws into UI/render paths. */
    _storageSetWithEviction(storage, key, value, evict) {
        const payload = () => (typeof value === 'function' ? value() : value);
        try { storage.setItem(key, payload()); return true; } catch (e) {
            if (!this._isQuotaError(e)) return false;
        }
        try { if (evict) evict(); } catch (e) {}
        try { storage.setItem(key, payload()); return true; } catch (e) { return false; }
    },

    _evictDisposableLocalCaches(exceptKey) {
        try { localStorage.removeItem('ganime_cal_pool_v2'); } catch (e) {}
        if (exceptKey !== 'ganime_calendar_weeks') {
            try {
                const weeks = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
                const entries = Object.entries(weeks || {}).sort((a, b) =>
                    ((b[1] && (b[1].fetchedAt || b[1].at)) || 0) - ((a[1] && (a[1].fetchedAt || a[1].at)) || 0));
                localStorage.setItem('ganime_calendar_weeks', JSON.stringify(Object.fromEntries(entries.slice(0, 1))));
            } catch (e) { try { localStorage.removeItem('ganime_calendar_weeks'); } catch (e2) {} }
        }
        if (exceptKey !== 'ganime_home_snapshot') {
            try { localStorage.removeItem('ganime_home_snapshot'); } catch (e) {}
        }
    },

    _titleMeaningful(v) {
        if (v === null || v === undefined || v === '' || v === 0 || v === '—' || v === 'Loading…') return false;
        if (Array.isArray(v)) return v.length > 0;
        return true;
    },

    _titleRichness(t) {
        if (!t || t.isPlaceholder) return 0;
        const weights = { malId: 2, anilistId: 2, poster: 2, cover: 1, posterXL: 1, synopsis: 2,
            genres: 1, studio: 1, trailerId: 1, nextEp: 1, nextRelease: 1, score: 1, scorePct: 1,
            year: 1, eps: 1, status: 1, format: 1, season: 1, duration: 1, titleRomaji: 1 };
        return Object.entries(weights).reduce((sum, [k, w]) => sum + (this._titleMeaningful(t[k]) ? w : 0), 0);
    },

    _mergeTitle(oldTitle, incoming) {
        if (!oldTitle) return incoming;
        if (!incoming) return oldTitle;
        if (oldTitle.isPlaceholder && !incoming.isPlaceholder) return incoming;
        if (incoming.isPlaceholder && !oldTitle.isPlaceholder) return oldTitle;
        const incomingRichness = this._titleRichness(incoming);
        const oldRichness = this._titleRichness(oldTitle);
        const merged = Object.assign({}, oldTitle);
        Object.entries(incoming).forEach(([k, v]) => {
            if (!this._titleMeaningful(v)) return;
            /* A thin seed (CW/library/collection meta) may fill
               gaps, but must never overwrite richer AniList data.
               Equally rich/newer records update dynamic fields. */
            if (incomingRichness >= oldRichness || !this._titleMeaningful(merged[k])) merged[k] = v;
        });
        if (!merged.isPlaceholder && incoming.isPlaceholder) delete merged.isPlaceholder;
        return merged;
    },

    _titleTtlMs(t) {
        if (!t || t.isPlaceholder || this._titleRichness(t) < 6) return 0;
        if (t.status === 'RELEASING' || t.nextEp || t.nextRelease) return 6 * 60 * 60 * 1000;
        if (t.status === 'NOT_YET_RELEASED') return 24 * 60 * 60 * 1000;
        if (t.status === 'FINISHED' || t.status === 'CANCELLED') return 7 * 24 * 60 * 60 * 1000;
        return 24 * 60 * 60 * 1000;
    },

    _titleIsStale(t, now) {
        if (!t || t.isPlaceholder || this._titleRichness(t) < 6) return true;
        const meta = this._titleCacheMeta[t.id];
        if (!meta || !meta.fetchedAt || !meta.ttl) return true;
        const at = now || Date.now();
        if (t.nextRelease && new Date(t.nextRelease).getTime() <= at) return true;
        return at - meta.fetchedAt > meta.ttl;
    },

    _titleBytes(t) {
        try { return JSON.stringify(t).length * 2; } catch (e) { return 2048; }
    },

    _touchTitle(id) {
        const meta = this._titleCacheMeta[id];
        if (meta) {
            meta.lastAccess = ++this._titleAccessSeq;
            this._scheduleTitleCachePersist();
        }
    },

    _pruneTitleCache(protectId) {
        const maxEntries = 300;
        const maxBytes = 1536 * 1024;
        let ids = Object.keys(this.titleCache);
        let bytes = ids.reduce((sum, id) => sum + ((this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id])), 0);
        if (ids.length <= maxEntries && bytes <= maxBytes) return;
        ids.sort((a, b) => ((this._titleCacheMeta[a] && this._titleCacheMeta[a].lastAccess) || 0) -
            ((this._titleCacheMeta[b] && this._titleCacheMeta[b].lastAccess) || 0));
        for (const id of ids) {
            if (ids.length <= maxEntries && bytes <= maxBytes) break;
            if (id === protectId || id === this.currentTitleId) continue;
            bytes -= (this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id]);
            delete this.titleCache[id];
            delete this._titleCacheMeta[id];
            ids = ids.filter(x => x !== id);
        }
    },

    _scheduleTitleCachePersist() {
        if (this._titlePersistTimer) return;
        const schedule = (typeof setTimeout === 'function') ? setTimeout : null;
        if (!schedule) { this._persistTitleCache(); return; }
        this._titlePersistTimer = schedule(() => {
            this._titlePersistTimer = null;
            this._persistTitleCache();
        }, 250);
    },

    _persistTitleCache() {
        try {
            const ranked = Object.keys(this.titleCache)
                .filter(id => this.titleCache[id] && !this.titleCache[id].isPlaceholder)
                .sort((a, b) => ((this._titleCacheMeta[b] && this._titleCacheMeta[b].lastAccess) || 0) -
                    ((this._titleCacheMeta[a] && this._titleCacheMeta[a].lastAccess) || 0));
            const build = limit => {
                const entries = {};
                const meta = {};
                let bytes = 0;
                for (const id of ranked) {
                    if (Object.keys(entries).length >= limit) break;
                    const size = (this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id]);
                    if (Object.keys(entries).length && bytes + size > 512 * 1024) continue;
                    entries[id] = this.titleCache[id];
                    meta[id] = this._titleCacheMeta[id] || { fetchedAt: 0, ttl: 0, lastAccess: 0, bytes: size, richness: this._titleRichness(this.titleCache[id]) };
                    bytes += size;
                }
                return JSON.stringify(this._cacheEnvelope({ entries, meta }, 7 * 24 * 60 * 60 * 1000, Date.now()));
            };
            let limit = 120;
            let payload = build(limit);
            const ok = this._storageSetWithEviction(sessionStorage, 'ganime_title_cache', () => payload, () => {
                limit = Math.max(10, Math.floor(limit / 2));
                payload = build(limit);
            });
            if (!ok) {
                /* Final smaller attempt; failure is silent by design. */
                try { sessionStorage.setItem('ganime_title_cache', build(20)); } catch (e) {}
            }
        } catch (e) { /* cache persistence is optional */ }
    },

    cacheTitles(list, opts) {
        const options = opts || {};
        let changed = false;
        (list || []).forEach(incoming => {
            if (!incoming || !incoming.id) return;
            const id = incoming.id;
            const old = this.titleCache[id];
            const merged = this._mergeTitle(old, incoming);
            this.titleCache[id] = merged;
            const oldMeta = this._titleCacheMeta[id] || {};
            const incomingRichness = this._titleRichness(incoming);
            const fetchedAt = Object.prototype.hasOwnProperty.call(options, 'fetchedAt')
                ? (Number(options.fetchedAt) || 0)
                : (incomingRichness >= 6 ? Date.now() : (oldMeta.fetchedAt || 0));
            this._titleCacheMeta[id] = {
                fetchedAt,
                ttl: fetchedAt ? (Number(options.ttl) || this._titleTtlMs(merged)) : 0,
                lastAccess: ++this._titleAccessSeq,
                bytes: this._titleBytes(merged),
                richness: this._titleRichness(merged)
            };
            changed = true;
            this._pruneTitleCache(id);
        });
        /* Debounced: library rendering may call this per card;
           one envelope write replaces hundreds of serialisations. */
        if (changed && options.persist !== false) this._scheduleTitleCachePersist();
    },

    loadTitleCache() {
        try {
            const raw = sessionStorage.getItem('ganime_title_cache');
            if (!raw) return;
            const parsed = JSON.parse(raw);
            const env = this._unwrapCacheEnvelope(parsed, 0, 0);
            const data = env && env.data;
            if (!data || typeof data !== 'object') return;
            const entries = (!env.legacy && data.entries && typeof data.entries === 'object') ? data.entries : data;
            const meta = (!env.legacy && data.meta && typeof data.meta === 'object') ? data.meta : {};
            Object.values(entries).forEach(t => {
                if (!t || !t.id) return;
                const m = meta[t.id] || {};
                this.cacheTitles([t], {
                    fetchedAt: env.legacy ? 0 : (Number(m.fetchedAt) || 0),
                    ttl: Number(m.ttl) || 0,
                    persist: false
                });
                if (m.lastAccess) {
                    this._titleCacheMeta[t.id].lastAccess = Number(m.lastAccess) || this._titleCacheMeta[t.id].lastAccess;
                    this._titleAccessSeq = Math.max(this._titleAccessSeq, this._titleCacheMeta[t.id].lastAccess);
                }
            });
            this._pruneTitleCache();
            /* Heal legacy plain-map cache into an envelope. Its
               entries remain stale (fetchedAt=0) until refetched. */
            this._scheduleTitleCachePersist();
        } catch (e) {}
    },

    /* Cold-boot hydration / stale-title refresh. Fresh rich
       titles are served from cache even without a MAL id; stale,
       thin, placeholder and air-passed titles refetch once
       (single-flight), with stale data retained on failure. */
    async ensureTitle(id, force) {
        if (!id) return null;
        if(id==='ganime_demo')return this._demoEnabled()?this._demoTitle():null;
        const cached = this.titleCache[id];
        if (!force && cached && !this._titleIsStale(cached)) {
            this._touchTitle(id);
            return cached;
        }
        if (this._ensureTitleInFlight[id]) return this._ensureTitleInFlight[id];
        const job = (async () => {
            if (typeof AniList !== 'undefined' && typeof AniList.byId === 'function') {
                try {
                    const media = await AniList.byId(id);
                    if (media) {
                        this.cacheTitles([media]);
                        return this.titleCache[id] || media;
                    }
                } catch (e) { /* stale/placeholder already renders */ }
            }
            return this.titleById(id);
        })();
        this._ensureTitleInFlight[id] = job;
        try { return await job; }
        finally { if (this._ensureTitleInFlight[id] === job) delete this._ensureTitleInFlight[id]; }
    },

    titleById(id) {
        if (!id) return null;
        if(id==='ganime_demo'&&this._demoEnabled())return this._demoTitle();
        if (this.titleCache[id]) {
            this._touchTitle(id);
            return this.titleCache[id];
        }
        const sample = Config.SAMPLE_TITLES.find(t => t.id === id);
        if (sample) return sample;
        /* NEVER fall back to SAMPLE_TITLES[0] — that substitution
           is exactly the refresh-shows-Frieren bug. An unknown id
           renders as "Loading…" until ensureTitle() fills it in. */
        const numId = parseInt(String(id).replace(/^a/, ''), 10) || null;
        return {
            id, anilistId: numId, title: 'Loading…', poster: '', cover: '',
            year: '', score: '', eps: 0, type: 'TV', synopsis: '', genres: [],
            hue: ((numId || 1) * 47) % 360, isPlaceholder: true
        };
    },

});
