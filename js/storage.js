// ============================================================
// GAnime — storage.js (Step 2: core foundation)
// The ONLY file that touches localStorage. Everything else
// asks Storage. Keys are namespaced "ganime_".
// ============================================================
const Storage = {
    KEYS: {
        AUTH: 'ganime_auth_state',
        PROFILES: 'ganime_profiles_list',
        ACTIVE_PROFILE: 'ganime_active_profile_id'
    },

    /* ---------- Multi-tab invalidation (Phase 5 item 14) ----------
       Two tabs share one localStorage but each holds rendered UI
       state; without invalidation tab B keeps showing tab A's
       old watched/library/settings until a manual reload, and
       its next read-modify-write can clobber A's change.
       Fix: every relevant write broadcasts its KEY (never the
       value — receivers re-read localStorage, the single truth)
       over BroadcastChannel, and a 'storage' listener covers
       writes that bypass Storage._write (Sync.applyDoc writes
       several keys directly). Receivers only re-render; they
       never write in response, so no reload/write loop can
       form. Own-tab messages are ignored by tab id (storage
       events never fire in the writing tab anyway). Keys are
       coalesced for 60ms so a burst (applyDoc, mark-all) is
       one refresh. Classification is scope-aware: profile-list
       and active keys carry the account owner suffix, per-
       profile stores carry the pid; App decides relevance. */
    _tabId: 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
    _bc: null,
    _bcBound: false,
    _extListeners: [],
    _extPending: null,
    _extTimer: null,

    _classifyKey(key) {
        if (!key || typeof key !== 'string') return null;
        if (key === this.KEYS.AUTH) return { kind: 'auth', key };
        if (key === 'ganime_ep_design') return { kind: 'epdesign', key };
        let m = key.match(/^ganime_profiles_(.+)$/);
        if (m) return { kind: 'profiles', owner: m[1], key };
        m = key.match(/^ganime_active_(.+)$/);
        if (m) return { kind: 'active', owner: m[1], key };
        m = key.match(/^ganime_deleted_(.+)$/);
        if (m) return { kind: 'deleted', owner: m[1], key };
        m = key.match(/^ganime_resume_web_(.+)$/);
        if (m) return { kind: 'resume', pid: m[1], key };
        m = key.match(/^ganime_tracking_(.+)$/);
        if (m) return { kind: 'tracking', pid: m[1], key };
        m = key.match(/^ganime_cw_dismissed_(.+)$/);
        if (m) return { kind: 'cwDismissed', pid: m[1], key };
        m = key.match(/^ganime_(settings|addons|watched|locallib|mylist|unwatched)_(.+)$/);
        if (m && !/^ts_/.test(m[2])) return { kind: m[1], pid: m[2], key };
        return null;
    },

    _bindMultiTab() {
        if (this._bcBound) return;
        this._bcBound = true;
        try {
            if (typeof BroadcastChannel !== 'undefined') {
                this._bc = new BroadcastChannel('ganime-invalidate');
                this._bc.onmessage = ev => {
                    const d = ev && ev.data;
                    if (!d || d.type !== 'ganime-invalidate' || d.tabId === this._tabId) return;
                    this._queueExternal(d.key);
                };
            }
        } catch (e) { this._bc = null; }
        try {
            if (typeof window !== 'undefined' && window.addEventListener) {
                window.addEventListener('storage', ev => {
                    if (!ev) return;
                    if (ev.key === null) { this._queueExternal(null); return; }
                    this._queueExternal(ev.key);
                });
            }
        } catch (e) {}
    },

    _queueExternal(key) {
        if (key !== null && !this._classifyKey(key)) return;
        if (!this._extPending) this._extPending = new Set();
        this._extPending.add(key);
        if (this._extTimer) return;
        this._extTimer = setTimeout(() => {
            this._extTimer = null;
            const keys = Array.from(this._extPending || []);
            this._extPending = null;
            const changes = keys.map(k => k === null ? { kind: 'all', key: null } : this._classifyKey(k)).filter(Boolean);
            if (!changes.length) return;
            this._extListeners.slice().forEach(fn => { try { fn(changes); } catch (e) {} });
        }, 60);
    },

    /* App registers its refresh handler here. Binding happens
       lazily so storage.js stays loadable in tests/workers. */
    onExternalChange(fn) {
        if (typeof fn !== 'function') return;
        this._extListeners.push(fn);
        this._bindMultiTab();
    },

    _broadcast(key) {
        if (!this._classifyKey(key)) return;
        this._bindMultiTab();
        try {
            if (this._bc) this._bc.postMessage({ type: 'ganime-invalidate', tabId: this._tabId, key, at: Date.now() });
        } catch (e) {}
    },

    _applyingSync() {
        try { return typeof Sync !== 'undefined' && !!Sync._applying; } catch (e) { return false; }
    },

    /* P2 corrupt-JSON quarantine: a parse failure backs the
       raw value up under ganime_quarantine_<key>_<ts> (once per
       distinct raw value) instead of silently returning the
       fallback and letting the next write wipe the evidence.
       Original key is left untouched on read. */
    _quarantine(key, raw) {
        try {
            const marker = 'ganime_quarantine_' + key;
            if (localStorage.getItem(marker) === raw) return;
            localStorage.setItem(marker, raw);
            localStorage.setItem(marker + '_' + Date.now(), raw);
            console.warn('[GAnime] corrupt JSON quarantined for ' + key);
        } catch (e) {}
    },

    _read(key, fallback) {
        let raw = null;
        try {
            raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            if (raw) this._quarantine(key, raw);
            return fallback;
        }
    },

    _write(key, value) {
        /* Never silently wipe a corrupt value: quarantine the
           existing raw bytes before overwriting them. */
        try {
            const existing = localStorage.getItem(key);
            if (existing) { try { JSON.parse(existing); } catch (e) { this._quarantine(key, existing); } }
        } catch (e) {}
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {
            /* Quota failure: NEVER evict another store silently.
               An old version deleted ganime_epdata here, wiping
               the episode cache to save an unrelated write. Log
               and continue — the session stays usable, only this
               write is lost. */
            try { console.warn('[GAnime] storage write failed'); } catch (e2) {}
            return false;
        }
        /* Phase 2 cloud sync (2026-10-26): user-data writes mark
           the store dirty so Sync pushes a batched copy after a
           short debounce. Tracking keys LEFT this list on
           2026-10-30 (tracker logins are per-device now, never
           synced); caches and the Firebase session itself still
           never match.
           Guarded for the script order (storage loads before
           firestore.js) and for applies (Sync skips while applying). */
        try {
            if (typeof Sync !== 'undefined' && Sync.markDirty
                && (key.startsWith('ganime_profiles_')
                    || /^ganime_(settings|addons|watched|locallib|mylist|resume_web|cw_dismissed|unwatched)_/.test(key))
                && !/^ganime_(settings|mylist)_ts_/.test(key)) {
                Sync.markDirty(key);
            }
        } catch (e) {}
        /* Multi-tab: tell other tabs which store changed. */
        try { this._broadcast(key); } catch (e) {}
        return true;
    },

    /* --- Auth --- */
    getAuthState() {
        return this._read(this.KEYS.AUTH, { signedIn: false, isGuest: false, email: null });
    },
    saveAuthState(state, opts) {
        const ok = this._write(this.KEYS.AUTH, state);
        if (ok !== false && !(opts && opts.internalRefresh)) {
            try { if (typeof FirebaseAuth !== 'undefined' && FirebaseAuth.invalidateSession) FirebaseAuth.invalidateSession(); } catch (e) {}
        }
        return ok;
    },
    clearAuthState() {
        localStorage.removeItem(this.KEYS.AUTH);
        try { if (typeof FirebaseAuth !== 'undefined' && FirebaseAuth.invalidateSession) FirebaseAuth.invalidateSession(); } catch (e) {}
        try { this._broadcast(this.KEYS.AUTH); } catch (e) {}
    },

    /* --- Profiles: namespaced per session owner (2026-10-26 fix) ---
       Signed-in users and guests used to share ONE profile list, so
       after sign-out, "Continue without an account" opened the
       account's profiles with no password. Now the list (and the
       active id) live under the session owner: a Firebase uid when
       signed in, "guest" otherwise. Every caller goes through these
       methods, so sync, picker, addons and sharing all follow.
       Legacy: the old shared key is adopted ONCE, and only by a
       signed-in session (copied, never moved, so it stays as a
       backup). Guest sessions never adopt it and start empty. */
    _ownerSuffix() {
        try {
            const a = this.getAuthState();
            if (a && a.signedIn && !a.isGuest && a.uid) return String(a.uid);
        } catch (e) {}
        return 'guest';
    },
    _profilesKey() {
        return 'ganime_profiles_' + this._ownerSuffix();
    },
    _activeKey() {
        return 'ganime_active_' + this._ownerSuffix();
    },
    /* Bug 1 (2026-10-26 audit): the legacy shared list belonged to
       whoever used this browser before namespacing. A DIFFERENT
       signed-in user must never adopt it — that is account bleed.
       Adopt only when no other account has used this browser:
       no recorded legacy owner (or it matches this uid), and no
       other namespaced list exists. The first adopter records
       itself as the legacy owner. */
    _mayAdoptLegacy(uid) {
        try {
            const owner = localStorage.getItem('ganime_legacy_owner');
            if (owner && owner !== String(uid)) return false;
            const mine = 'ganime_profiles_' + uid;
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.indexOf('ganime_profiles_') === 0
                        && k !== 'ganime_profiles_list'
                        && k !== 'ganime_profiles_guest'
                        && k !== mine) return false;
                }
            } catch (e) {}
            try { localStorage.setItem('ganime_legacy_owner', String(uid)); } catch (e) {}
            return true;
        } catch (e) { return false; }
    },
    getProfiles() {
        // Version marker only — profiles are NEVER (re)seeded.
        // No stored list = no profiles yet (create-first flow).
        const version = localStorage.getItem('ganime_data_version');
        if (version !== String(Config.DATA_VERSION)) {
            localStorage.setItem('ganime_data_version', String(Config.DATA_VERSION));
        }
        const key = this._profilesKey();
        let list = this._read(key, null);
        if (list === null) {
            /* First run under namespacing: a signed-in session
               adopts the legacy shared list once (copy), and only
               when no other account has used this browser (Bug 1
               guard in _mayAdoptLegacy). Guest never adopts — its
               list starts empty. */
            try {
                const a = this.getAuthState();
                if (a && a.signedIn && !a.isGuest && a.uid) {
                    const legacy = this._read(this.KEYS.PROFILES, null);
                    if (Array.isArray(legacy) && this._mayAdoptLegacy(a.uid)) {
                        list = legacy;
                        this._write(key, legacy);
                    }
                }
            } catch (e) {}
            if (list === null) list = [];
        }
        return list || [];
    },
    saveProfiles(profiles) {
        /* Per-entry updatedAt (item 14): stamp ONLY profiles whose
           content actually changed, so the sync merge can pick
           the newer rename/avatar instead of local-always-wins.
           Skipped during a cloud apply — pulled profiles keep
           their origin timestamps, never a fabricated local now. */
        let list = profiles;
        if (Array.isArray(profiles) && !this._applyingSync()) {
            const prev = {};
            (this._read(this._profilesKey(), []) || []).forEach(p => { if (p && p.id) prev[p.id] = p; });
            const strip = p => { const c = Object.assign({}, p); delete c.updatedAt; return JSON.stringify(c); };
            const now = Date.now();
            list = profiles.map(p => {
                if (!p || !p.id) return p;
                const old = prev[p.id];
                if (old && strip(old) === strip(p)) return Object.assign({}, p, { updatedAt: old.updatedAt || p.updatedAt || 0 });
                return Object.assign({}, p, { updatedAt: now });
            });
        }
        return this._write(this._profilesKey(), list);
    },
    getProfile(id) {
        return this.getProfiles().find(p => p.id === id) || null;
    },
    getActiveProfileId() {
        const id = localStorage.getItem(this._activeKey()) || '';
        if (id) return id;
        /* First run under namespacing: adopt the legacy active id
           only when it points at a profile in THIS list, so a
           refresh still resumes where you were. */
        try {
            const a = this.getAuthState();
            if (a && a.signedIn && !a.isGuest && a.uid) {
                const legacyId = localStorage.getItem(this.KEYS.ACTIVE_PROFILE) || '';
                if (legacyId && this.getProfiles().some(p => p.id === legacyId)) {
                    localStorage.setItem(this._activeKey(), legacyId);
                    return legacyId;
                }
            }
        } catch (e) {}
        return '';
    },
    setActiveProfileId(id) {
        if (id) localStorage.setItem(this._activeKey(), id);
        else localStorage.removeItem(this._activeKey());
        try { this._broadcast(this._activeKey()); } catch (e) {}
        /* Phase 2: the active profile is part of the cloud doc, so
           a profile switch schedules a push too. */
        try { if (typeof Sync !== 'undefined' && Sync.markDirty) Sync.markDirty(this._profilesKey()); } catch (e) {}
    },
    clearActiveProfileId() {
        localStorage.removeItem(this._activeKey());
        try { this._broadcast(this._activeKey()); } catch (e) {}
    },
    getActiveProfile() {
        return this.getProfile(this.getActiveProfileId()) || this.getProfiles()[0];
    },

    /* --- Settings (per profile: ganime_settings_<profileId>) --- */
    _settingsKey(profileId) {
        return 'ganime_settings_' + (profileId || this.getActiveProfileId());
    },
    getSettings(profileId) {
        const saved = this._read(this._settingsKey(profileId), {});
        return { ...Config.DEFAULT_SETTINGS, ...saved };
    },
    saveSettings(settings, profileId) {
        /* Belt-and-suspenders (2026-10-24): settings are MERGED,
           never replaced — a partial object used to wipe the whole
           file (accentId included), which is how the theme kept
           falling back to white after a reload. */
        const key = this._settingsKey(profileId);
        let prevRaw = null;
        try { prevRaw = localStorage.getItem(key); } catch (e) {}
        const current = this._read(key, {});
        const merged = { ...current, ...settings };
        // Persist the value before stamping its timestamp. A failed value write
        // must not advertise a newer setting that was never saved.
        if (this._write(key, merged) === false) return false;
        /* Per-key timestamps (item 14): concurrent edits to
           DIFFERENT keys on two devices must both survive; the
           merge needs to know which side changed which key when.
           Sidecar ganime_settings_ts_<pid> {key: ms}; only keys
           whose stored value actually changes are stamped, and
           never during a cloud apply (origin ts ride the doc). */
        if (!this._applyingSync()) {
            try {
                const pid = profileId || this.getActiveProfileId();
                const tsKey = 'ganime_settings_ts_' + pid;
                const ts = this._read(tsKey, {}) || {};
                const defaults = (typeof Config !== 'undefined' && Config.DEFAULT_SETTINGS) || {};
                const now = Date.now();
                let changed = false;
                Object.keys(merged).forEach(k => {
                    if (JSON.stringify(current[k]) === JSON.stringify(merged[k])) return;
                    if (!(k in current) && JSON.stringify(defaults[k]) === JSON.stringify(merged[k])) return;
                    ts[k] = now; changed = true;
                });
                if (changed && this._write(tsKey, ts) === false) {
                    try {
                        if (prevRaw === null) localStorage.removeItem(key);
                        else localStorage.setItem(key, prevRaw);
                    } catch (e2) {}
                    return false;
                }
            } catch (e) {
                try {
                    if (prevRaw === null) localStorage.removeItem(key);
                    else localStorage.setItem(key, prevRaw);
                } catch (e2) {}
                return false;
            }
        }
        return true;
    },
    updateSetting(key, value, profileId) {
        const settings = this.getSettings(profileId);
        settings[key] = value;
        return this.saveSettings({ [key]: value }, profileId) === false ? false : settings;
    },

    /* --- Addons (per profile: ganime_addons_<profileId>) ---
       A non-primary profile with "Use Primary Addons" ON reads and
       writes the PRIMARY profile's list (the sharing rule). */
    getAddonOwnerId(profileId) {
        const pid = profileId || this.getActiveProfileId();
        const profiles = this.getProfiles();
        const me = profiles.find(p => p.id === pid);
        const primary = profiles.find(p => p.isPrimary) || profiles[0];
        if (me && primary && me.id !== primary.id && me.usePrimaryAddons) return primary.id;
        return pid;
    },
    getAddons(profileId) {
        return this._read('ganime_addons_' + this.getAddonOwnerId(profileId), []);
    },
    saveAddons(addons, profileId) {
        /* Per-entry updatedAt (item 14): an enabled-toggle or
           rename on another device must beat a stale local copy
           in the merge. Stamp only changed addons; cloud applies
           keep origin timestamps. */
        let list = addons;
        if (Array.isArray(addons) && !this._applyingSync()) {
            const owner = this.getAddonOwnerId(profileId);
            const prev = {};
            (this._read('ganime_addons_' + owner, []) || []).forEach(a => {
                const k = a && (a.manifestUrl || a.id); if (k) prev[k] = a;
            });
            const strip = a => { const c = Object.assign({}, a); delete c.updatedAt; return JSON.stringify(c); };
            const now = Date.now();
            list = addons.map(a => {
                if (!a) return a;
                const old = prev[a.manifestUrl || a.id];
                if (old && strip(old) === strip(a)) return Object.assign({}, a, { updatedAt: old.updatedAt || a.updatedAt || a.addedAt || 0 });
                return Object.assign({}, a, { updatedAt: now });
            });
        }
        return this._write('ganime_addons_' + this.getAddonOwnerId(profileId), list);
    },

    /* --- Stream ID map (global: ganime_idmap) ---
       AniList id -> { imdb, kitsu } resolved once via Jikan/Kitsu
       and cached, so addon stream lookups stay fast. */
    getIdMap() {
        return this._read('ganime_idmap', {});
    },
    saveIdMap(map) {
        this._write('ganime_idmap', map);
    },

    /* --- Episode data cache (global: ganime_epdata) ---
       AniList id -> { eps: [{n, title, img, date, runtime, overview}] }
       from api.ani.zip, fetched once per title for the Details
       page's Minimal / Detailed episode designs. */
    getEpisodeData(anilistId) {
        const all = this._read('ganime_epdata', {});
        return all[anilistId] || null;
    },
    saveEpisodeData(anilistId, data) {
        const all = this._read('ganime_epdata', {});
        all[anilistId] = data;
        /* LRU cap: episode caches are re-fetchable, but a One
           Piece-sized entry is huge — keep the 40 most recent. */
        const order = this._read('ganime_epdata_order', []).filter(id => String(id) !== String(anilistId));
        order.push(anilistId);
        while (order.length > 40) {
            const evict = order.shift();
            delete all[evict];
        }
        this._write('ganime_epdata_order', order);
        this._write('ganime_epdata', all);
    },

    /* --- Watched episodes (per profile: ganime_watched_<pid>) ---
       v2: { titleId: { eps: [n], meta: {title, poster, cover, total,
       anilistId, year, hue} | null, updatedAt } } — drives Watching
       Progress AND Home's Continue Watching (the meta snapshot lets
       CW render even before the title is cached this session).
       Legacy v1 entries (plain episode arrays) normalize on read. */
    /* --- Continue Watching helpers (Step 3) --- */
    META_CACHE_KEY: 'ganime_meta_cache_v1',
    META_CACHE_MAX: 300,
    META_CACHE_NEG_TTL_MS: 6 * 60 * 60 * 1000,
    _emitCwDirty(reason) {
        try {
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                const ev = (typeof CustomEvent === 'function')
                    ? new CustomEvent('ganime-cw-dirty', { detail: { reason: reason || '' } })
                    : { type: 'ganime-cw-dirty', detail: { reason: reason || '' } };
                window.dispatchEvent(ev);
            }
        } catch (e) {}
    },
    isDemoFixture(title) {
        return !!(title && (title.demo || title.isDemoFixture || title.id === 'ganime_demo'));
    },
    getWatchedThreshold(settings) {
        const s = settings || this.getSettings();
        const raw = Number(s && s.watchedThreshold);
        if (!isFinite(raw) || raw <= 0) return 85;
        return Math.max(50, Math.min(100, raw));
    },
    shouldTrackClip(title, seconds, durationSec) {
        if (this.isDemoFixture(title)) return true;
        const sec = Number(seconds);
        if (!isFinite(sec) || sec <= 0) return false;
        const dur = Number(durationSec != null ? durationSec : (title && (title.durationSec != null ? title.durationSec : title.durationSeconds)));
        const hasDur = isFinite(dur) && dur > 0;
        let expectedMin = Number(title && (title.expectedEpMinutes != null ? title.expectedEpMinutes : title.duration));
        if (!isFinite(expectedMin) || expectedMin <= 0) {
            expectedMin = hasDur ? dur / 60 : NaN;
        }
        if (hasDur && sec < 15) return false;
        if (isFinite(expectedMin) && expectedMin > 0 && expectedMin <= 5) {
            return sec >= 15 || !hasDur;
        }
        if (!isFinite(expectedMin) || expectedMin >= 10) {
            return sec >= 121;
        }
        return sec >= 15;
    },
    getMetaCache() {
        const raw = this._read(this.META_CACHE_KEY, null);
        if (!raw || typeof raw !== 'object') return { order: [], entries: {} };
        return {
            order: Array.isArray(raw.order) ? raw.order : [],
            entries: (raw.entries && typeof raw.entries === 'object') ? raw.entries : {}
        };
    },
    getCachedMeta(key) {
        if (!key) return null;
        const cache = this.getMetaCache();
        const e = cache.entries[key];
        if (!e || typeof e !== 'object') return null;
        if (e.miss && (Date.now() - (Number(e.at) || 0)) > this.META_CACHE_NEG_TTL_MS) return null;
        return e;
    },
    _upsertMetaEntry(cache, key, data, opts) {
        if (!key) return;
        const o = opts || {};
        cache.order = cache.order.filter(k => k !== key);
        cache.order.push(key);
        cache.entries[key] = o.miss
            ? { miss: true, at: Date.now() }
            : { data: data || {}, at: Date.now() };
        while (cache.order.length > this.META_CACHE_MAX) {
            const evict = cache.order.shift();
            delete cache.entries[evict];
        }
    },
    putCachedMeta(key, data, opts) {
        if (!key) return;
        const cache = this.getMetaCache();
        this._upsertMetaEntry(cache, key, data, opts);
        this._write(this.META_CACHE_KEY, cache);
    },
    putCachedMetaBatch(items) {
        if (!Array.isArray(items) || !items.length) return;
        const cache = this.getMetaCache();
        items.forEach(it => {
            if (!it || !it.key) return;
            this._upsertMetaEntry(cache, it.key, it.data, { miss: !!it.miss });
        });
        this._write(this.META_CACHE_KEY, cache);
    },
    _toPosInt(v) {
        const n = Number(v);
        return (Number.isInteger(n) && n > 0) ? n : 0;
    },
    _slimCollectionItem(item, seedList) {
        if (!item || typeof item !== 'object') return null;
        const rawId = item.k || item.id || '';
        let anilistId = this._toPosInt(item.anilistId);
        let malId = this._toPosInt(item.malId);
        if (!anilistId) {
            const ma = String(rawId).match(/^a(\d+)$/i);
            if (ma) anilistId = this._toPosInt(ma[1]);
        }
        if (!malId) {
            const mm = String(rawId).match(/^mal_(\d+)$/i);
            if (mm) malId = this._toPosInt(mm[1]);
        }
        const k = String(rawId || (anilistId ? 'a' + anilistId : (malId ? 'mal_' + malId : ''))).trim();
        if (!k) return null;
        const addedAt = (typeof item.addedAt === 'number' && isFinite(item.addedAt) && item.addedAt > 0) ? item.addedAt : 0;
        // Legacy full title snapshot: seed device-local meta cache once
        if (seedList && item.title && !('k' in item && Object.keys(item).length <= 4)) {
            seedList.push({
                key: k,
                data: {
                    id: k,
                    anilistId: anilistId || null,
                    malId: malId || null,
                    title: item.title,
                    poster: item.poster || '',
                    cover: item.cover || '',
                    eps: item.eps || item.total || 0,
                    duration: item.duration || null,
                    year: item.year || '',
                    hue: item.hue || 210,
                    type: item.type || 'TV',
                    format: item.format || '',
                    status: item.status || '',
                    score: item.score || '',
                    nextEp: item.nextEp || null,
                    nextRelease: item.nextRelease || null
                }
            });
        }
        return {
            k,
            anilistId: anilistId || null,
            malId: malId || null,
            addedAt
        };
    },
    _slimCollections(folders, opts) {
        if (!Array.isArray(folders)) return [];
        const seedCache = !!(opts && opts.seedCache);
        const seedList = seedCache ? [] : null;
        const out = folders.filter(f => f && typeof f === 'object' && String(f.name || '').trim()).map((f, idx) => {
            const name = String(f.name).trim();
            const id = String(f.id || ('col_' + idx + '_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')));
            const order = (typeof f.order === 'number' && isFinite(f.order)) ? f.order : idx;
            const updatedAt = (typeof f.updatedAt === 'number' && isFinite(f.updatedAt) && f.updatedAt > 0) ? f.updatedAt : 0;
            const items = (Array.isArray(f.items) ? f.items : [])
                .map(it => this._slimCollectionItem(it, seedList))
                .filter(Boolean);
            return { id, name, order, updatedAt, items };
        }).sort((a, b) => a.order - b.order);
        if (seedList && seedList.length) {
            try { this.putCachedMetaBatch(seedList); } catch (e) {}
        }
        return out;
    },
    resumePositions(profileId) {
        return this._read('ganime_resume_web_' + (profileId || this.getActiveProfileId()), {});
    },
    _rawItem(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    },
    _restoreRaw(key, raw) {
        try {
            if (raw === null) localStorage.removeItem(key);
            else localStorage.setItem(key, raw);
            return true;
        } catch (e) { return false; }
    },
    _deletedKeySafe() {
        try { return (typeof Sync !== 'undefined' && typeof Sync._deletedKey === 'function') ? Sync._deletedKey() : null; }
        catch (e) { return null; }
    },
    _recordDeletedSafe(kind, pid, key, subkey) {
        if (typeof Sync === 'undefined' || !Sync.recordDeleted) return true;
        try { return Sync.recordDeleted(kind, pid, key, subkey) !== false; }
        catch (e) { return false; }
    },
    saveResume(title, ep, seconds, durationSec) {
        if (!title || !title.id) return false;
        const pid = this.getActiveProfileId();
        const rKey = 'ganime_resume_web_' + pid;
        const entries = this.resumePositions(pid);
        if (seconds > 0) {
            if (!this.shouldTrackClip(title, seconds, durationSec)) return false;
            const meta = (typeof App !== 'undefined' && typeof App.titleMeta === 'function') ? App.titleMeta(title) : null;
            const rec = {
                ep,
                seconds,
                at: (typeof Sync !== 'undefined' && Sync._nowTs) ? Sync._nowTs() : Date.now(),
                meta
            };
            const dur = Number(durationSec);
            if (isFinite(dur) && dur > 0) rec.duration = dur;
            if (title.anilistId) rec.anilistId = title.anilistId;
            if (title.malId) rec.malId = title.malId;
            entries[title.id] = rec;
            if (this._write(rKey, entries) === false) return false;
        } else if (entries[title.id]?.ep === ep) {
            const prevRaw = this._rawItem(rKey);
            delete entries[title.id];
            if (this._write(rKey, entries) === false) return false;
            if (!this._recordDeletedSafe('resumes', pid, title.id)) {
                this._restoreRaw(rKey, prevRaw);
                return false;
            }
        } else return false;
        this._emitCwDirty('resume');
        return true;
    },
    clearResume(titleId, profileId) {
        if (!titleId) return false;
        const pid = profileId || this.getActiveProfileId();
        const key = 'ganime_resume_web_' + pid;
        const entries = this._read(key, {}) || {};
        if (!(titleId in entries)) return false;
        const prevRaw = this._rawItem(key);
        delete entries[titleId];
        if (this._write(key, entries) === false) return false;
        if (!this._recordDeletedSafe('resumes', pid, titleId)) {
            this._restoreRaw(key, prevRaw);
            return false;
        }
        this._emitCwDirty('resume-clear');
        return true;
    },
    removeFromLibraryAndReset(titleId, profileId) {
        if (!titleId) return false;
        const pid = profileId || this.getActiveProfileId();
        let failed = false;
        let anyChanged = false;
        const delKey = this._deletedKeySafe();

        const rKey = 'ganime_resume_web_' + pid;
        const rMap = this._read(rKey, {}) || {};
        if (titleId in rMap) {
            if (this.clearResume(titleId, pid) === false) failed = true;
            else anyChanged = true;
        }

        const wKey = this._watchedKey(pid);
        const wMap = this.getWatched(pid);
        if (wMap[titleId]) {
            const prevWRaw = this._rawItem(wKey);
            const prevDelRaw = delKey ? this._rawItem(delKey) : null;
            const oldEps = Array.isArray(wMap[titleId].eps) ? wMap[titleId].eps : [];
            delete wMap[titleId];
            if (this._write(wKey, wMap) === false) {
                failed = true;
            } else {
                const tombsOk = oldEps.every(ep => this._recordDeletedSafe('watched', pid, titleId, ep));
                if (!tombsOk) {
                    if (delKey) this._restoreRaw(delKey, prevDelRaw);
                    this._restoreRaw(wKey, prevWRaw);
                    failed = true;
                } else {
                    anyChanged = true;
                }
            }
        }

        const lKey = this._localLibKey(pid);
        const lMap = this.getLocalLibrary(pid);
        if (lMap[titleId]) {
            const prevLRaw = this._rawItem(lKey);
            delete lMap[titleId];
            if (this.saveLocalLibrary(lMap, pid) === false) {
                failed = true;
            } else if (!this._recordDeletedSafe('locallib', pid, titleId)) {
                this._restoreRaw(lKey, prevLRaw);
                failed = true;
            } else {
                anyChanged = true;
            }
        }

        const uw = this.getUnwatched(pid);
        if (titleId in uw) {
            if (this.setUnwatched(titleId, false, pid) === false) failed = true;
            else anyChanged = true;
        }

        const cwKey = 'ganime_cw_dismissed_' + pid;
        const cwMap = this._read(cwKey, {}) || {};
        if (titleId in cwMap) {
            const prevCwRaw = this._rawItem(cwKey);
            delete cwMap[titleId];
            if (this._write(cwKey, cwMap) === false) {
                failed = true;
            } else if (!this._recordDeletedSafe('cwDismissed', pid, titleId)) {
                this._restoreRaw(cwKey, prevCwRaw);
                failed = true;
            } else {
                anyChanged = true;
            }
        }

        const myListKey = 'ganime_mylist_' + pid;
        const myList = this.getMyList(pid);
        if (Array.isArray(myList) && myList.includes(titleId)) {
            const prevListRaw = this._rawItem(myListKey);
            const nextList = myList.filter(id => id !== titleId);
            const tsKey = 'ganime_mylist_ts_' + pid;
            const myTs = this._read(tsKey, {}) || {};
            if (this._write(myListKey, nextList) === false) {
                failed = true;
            } else if (!this._recordDeletedSafe('mylist', pid, titleId)) {
                this._restoreRaw(myListKey, prevListRaw);
                failed = true;
            } else {
                if (titleId in myTs) {
                    delete myTs[titleId];
                    this._write(tsKey, myTs);
                }
                anyChanged = true;
            }
        }
        if (anyChanged) this._emitCwDirty('library-remove');
        return !failed;
    },
    _watchedKey(profileId) {
        return 'ganime_watched_' + (profileId || this.getActiveProfileId());
    },
    getWatched(profileId) {
        const raw = this._read(this._watchedKey(profileId), {});
        const out = {};
        Object.keys(raw || {}).forEach(id => {
            const v = raw[id];
            if (Array.isArray(v)) out[id] = { eps: v.slice(), meta: null, updatedAt: 0, epTs: {} };
            else if (v && Array.isArray(v.eps)) out[id] = { ...v, eps: v.eps.slice(), meta: v.meta || null, updatedAt: v.updatedAt || 0, epTs: (v.epTs && typeof v.epTs === 'object') ? { ...v.epTs } : {} };
        });
        return out;
    },
    setWatchedEps(titleId, eps, meta, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const wKey = this._watchedKey(pid);
        const prevRaw = this._rawItem(wKey);
        const delKey = this._deletedKeySafe();
        const prevDelRaw = delKey ? this._rawItem(delKey) : null;
        const map = this.getWatched(pid);
        const entry = map[titleId] || { eps: [], meta: null, updatedAt: 0 };
        const prevEps = (entry.eps || []).slice();
        const nextEps = (eps || []).slice().sort((a, b) => a - b);
        const nowW = Date.now();
        const epTs = (entry.epTs && typeof entry.epTs === 'object') ? { ...entry.epTs } : {};
        nextEps.forEach(ep => { if (!prevEps.includes(ep) || !epTs[ep]) epTs[ep] = nowW; });
        Object.keys(epTs).forEach(ep => { if (!nextEps.includes(Number(ep))) delete epTs[ep]; });
        const nextEntry = { ...entry, epTs, eps: nextEps, updatedAt: nowW };
        if (meta) nextEntry.meta = { ...(entry.meta || {}), ...meta };
        map[titleId] = nextEntry;
        if (this._write(wKey, map) === false) return false;
        /* Tombstones for removed episodes: roll back BOTH local watched and
           any partial tombstones if any episode tombstone fails. */
        const removedEps = prevEps.filter(oldEp => !nextEps.includes(oldEp));
        if (removedEps.length && !removedEps.every(oldEp => this._recordDeletedSafe('watched', pid, titleId, oldEp))) {
            if (delKey) this._restoreRaw(delKey, prevDelRaw);
            this._restoreRaw(wKey, prevRaw);
            return false;
        }
        // Any fresh watch clears a local unwatch flag for the title.
        if (eps && eps.length) this.setUnwatched(titleId, false, pid);
        this._emitCwDirty('watched');
        return nextEntry.eps;
    },
    /* Local unwatch flags (2026-10-27; bounded additive sync Step 2):
       a title the user explicitly unwatched so tracker progress does
       not resurrect it on refresh. Values are ms timestamps (legacy
       `1` stays truthy and is tolerated during sync merge). */
    _unwatchedKey(profileId) {
        return 'ganime_unwatched_' + (profileId || this.getActiveProfileId());
    },
    getUnwatched(profileId) {
        return this._read(this._unwatchedKey(profileId), {}) || {};
    },
    setUnwatched(titleId, on, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const uKey = this._unwatchedKey(pid);
        const prevRaw = this._rawItem(uKey);
        const map = this.getUnwatched(pid);
        const hadKey = titleId in map;
        if (on) map[titleId] = (typeof Sync !== 'undefined' && Sync._nowTs) ? Sync._nowTs() : Date.now();
        else delete map[titleId];
        if (this._write(uKey, map) === false) return false;
        if (!on && hadKey && !this._recordDeletedSafe('unwatched', pid, titleId)) {
            this._restoreRaw(uKey, prevRaw);
            return false;
        }
        this._emitCwDirty('unwatched');
        return true;
    },
    toggleWatched(titleId, ep, meta, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const wKey = this._watchedKey(pid);
        const prevRaw = this._rawItem(wKey);
        const map = this.getWatched(pid);
        const entry = map[titleId] || { eps: [], meta: null, updatedAt: 0 };
        const prevEps = (entry.eps || []).slice();
        const removing = prevEps.includes(ep);
        const nextEps = removing ? prevEps.filter(n => n !== ep) : prevEps.concat([ep]);
        const epTsT = (entry.epTs && typeof entry.epTs === 'object') ? { ...entry.epTs } : {};
        if (!removing) epTsT[ep] = Date.now(); else delete epTsT[ep];
        const nextEntry = { ...entry, eps: nextEps, epTs: epTsT, updatedAt: Date.now() };
        if (meta) nextEntry.meta = { ...(entry.meta || {}), ...meta };
        map[titleId] = nextEntry;
        if (this._write(wKey, map) === false) return false;
        if (removing && !this._recordDeletedSafe('watched', pid, titleId, ep)) {
            this._restoreRaw(wKey, prevRaw);
            return false;
        }
        // Watching an episode again clears a local unwatch flag.
        if (nextEntry.eps.length) this.setUnwatched(titleId, false, pid);
        this._emitCwDirty('watched');
        return nextEntry.eps;
    },

    /* --- Local library (per profile: ganime_locallib_<pid>) ---
       The app's OWN library (the "Local" source): statuses the
       user sets via Add to Library, plus saved episodes.
       Shape: { [titleId]: { status, savedEps: [n], meta, updatedAt } } */
    _localLibKey(profileId) {
        return 'ganime_locallib_' + (profileId || this.getActiveProfileId());
    },
    getLocalLibrary(profileId) {
        return this._read(this._localLibKey(profileId), {}) || {};
    },
    saveLocalLibrary(map, profileId) {
        return this._write(this._localLibKey(profileId), map || {});
    },
    getLocalEntry(titleId, profileId) {
        return this.getLocalLibrary(profileId)[titleId] || null;
    },
    setLocalStatus(titleId, status, meta, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const lKey = this._localLibKey(pid);
        const prevRaw = this._rawItem(lKey);
        const map = this.getLocalLibrary(pid);
        const entry = map[titleId] || { status: null, savedEps: [], meta: null, updatedAt: 0 };
        const previousStatus = entry.status;
        if (status && !previousStatus) entry.createdAt = Date.now();
        if (status === 'Completed' && previousStatus !== 'Completed') entry.completedAt = Date.now();
        entry.status = status;
        if (meta) entry.meta = { ...(entry.meta || {}), ...meta };
        entry.updatedAt = Date.now();
        const deleting = !entry.status && !(entry.savedEps || []).length;
        if (deleting) delete map[titleId];
        else map[titleId] = entry;
        if (this.saveLocalLibrary(map, pid) === false) return false;
        if (deleting && !this._recordDeletedSafe('locallib', pid, titleId)) {
            this._restoreRaw(lKey, prevRaw);
            return false;
        }
        return entry;
    },
    toggleSavedEp(titleId, ep, meta, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const lKey = this._localLibKey(pid);
        const prevRaw = this._rawItem(lKey);
        const map = this.getLocalLibrary(pid);
        const entry = map[titleId] || { status: null, savedEps: [], meta: null, updatedAt: 0 };
        const eps = entry.savedEps || [];
        entry.savedEps = eps.includes(ep) ? eps.filter(n => n !== ep) : eps.concat([ep]);
        if (meta) entry.meta = { ...(entry.meta || {}), ...meta };
        entry.updatedAt = Date.now();
        const deleting = !entry.status && !entry.savedEps.length;
        if (deleting) delete map[titleId];
        else map[titleId] = entry;
        if (this.saveLocalLibrary(map, pid) === false) return false;
        if (deleting && !this._recordDeletedSafe('locallib', pid, titleId)) {
            this._restoreRaw(lKey, prevRaw);
            return false;
        }
        return entry.savedEps;
    },

    /* --- Tracking connections (per profile: ganime_tracking_<pid>) ---
       Per-device local only (never synced to Firestore since 2026-10-30).
       Each conn carries savedAt (ms, stamped on save). */
    getTracking(profileId) {
        return this._read('ganime_tracking_' + (profileId || this.getActiveProfileId()), {});
    },
    saveTracking(data, profileId) {
        this._write('ganime_tracking_' + (profileId || this.getActiveProfileId()), data);
    },
    getTrackerAccount(provider, profileId) {
        const key = provider === 'AniList' ? 'anilist' : (provider === 'Simkl' ? 'simkl' : (provider === 'MyAnimeList' ? 'mal' : String(provider || '').toLowerCase()));
        const conn = this.getTracking(profileId)[key] || null;
        if (!conn) return { accountId: '', username: '' };
        const user = conn.user || {};
        const accountId = user.id != null && user.id !== '' ? String(user.id)
            : (conn.accountId != null && conn.accountId !== '' ? String(conn.accountId)
                : (conn.userId != null && conn.userId !== '' ? String(conn.userId) : ''));
        const username = user.name || conn.username || '';
        return { accountId, username };
    },
    disconnectTracker(provider, profileId, customClientId) {
        const key = provider === 'AniList' ? 'anilist' : (provider === 'Simkl' ? 'simkl' : (provider === 'MyAnimeList' ? 'mal' : String(provider || '').toLowerCase()));
        const all = this.getTracking(profileId);
        const keepClientId = (typeof customClientId === 'string' && customClientId.trim()) ? customClientId.trim() : '';
        if (keepClientId) {
            all[key] = { clientId: keepClientId, savedAt: Date.now() };
        } else {
            delete all[key];
        }
        this.saveTracking(all, profileId);
    },
    getAnilistConn(profileId) {
        return this.getTracking(profileId).anilist || null;
    },
    saveAnilistConn(conn, profileId) {
        const all = this.getTracking(profileId);
        if (conn) all.anilist = { ...conn, savedAt: Date.now() };
        else delete all.anilist;
        this.saveTracking(all, profileId);
    },

    getSimklConn(profileId) {
        return this.getTracking(profileId).simkl || null;
    },
    saveSimklConn(conn, profileId) {
        const all = this.getTracking(profileId);
        if (conn) all.simkl = { ...conn, savedAt: Date.now() };
        else delete all.simkl;
        this.saveTracking(all, profileId);
    },
    getMalConn(profileId) {
        return this.getTracking(profileId).mal || null;
    },
    saveMalConn(conn, profileId) {
        const all = this.getTracking(profileId);
        if (conn) {
            /* Tracker layer Phase 1: the list cache lives in
               TrackStore now, never in the token blob — strip it
               here so no call site can re-inflate the blob by
               spreading an old conn (the blob rewrite on every
               fetch was eating token refreshes on quota errors). */
            const clean = { ...conn, savedAt: Date.now() };
            delete clean.listsCache;
            all.mal = clean;
        } else {
            delete all.mal;
        }
        this.saveTracking(all, profileId);
    },

    /* --- Episode design preference (global) --- */
    getEpDesign() {
        return localStorage.getItem('ganime_ep_design') || 'minimal';
    },
    saveEpDesign(design) {
        try {
            localStorage.setItem('ganime_ep_design', design);
        } catch (e) {
            try { console.warn('[GAnime] could not save episode layout'); } catch (e2) {}
            return false;
        }
        try { this._broadcast('ganime_ep_design'); } catch (e) {}
        try { if (typeof Sync !== 'undefined' && Sync.markDirty) Sync.markDirty(this._profilesKey()); } catch (e) {}
        return true;
    },

    /* --- My List (per profile: ganime_mylist_<profileId>) --- */
    getMyList(profileId) {
        return this._read('ganime_mylist_' + (profileId || this.getActiveProfileId()), []);
    },
    toggleMyList(titleId, profileId) {
        const pid = profileId || this.getActiveProfileId();
        const mKey = 'ganime_mylist_' + pid;
        const prevRaw = this._rawItem(mKey);
        let list = this.getMyList(pid);
        /* Per-title add timestamps (item 14): the store-level
           timestamp advances when ANY title is added, which used
           to revive a tombstoned title still sitting in a stale
           list. Sidecar ganime_mylist_ts_<pid> {titleId: ms}
           proves this title itself was re-added after deletion. */
        const tsKey = 'ganime_mylist_ts_' + pid;
        const ts = this._read(tsKey, {}) || {};
        const removing = list.includes(titleId);
        const nextList = removing ? list.filter(id => id !== titleId) : list.concat([titleId]);
        if (this._write(mKey, nextList) === false) return false;
        if (removing) {
            if (!this._recordDeletedSafe('mylist', pid, titleId)) {
                this._restoreRaw(mKey, prevRaw);
                return false;
            }
            delete ts[titleId];
            this._write(tsKey, ts);
        } else {
            ts[titleId] = Date.now();
            this._write(tsKey, ts);
        }
        return nextList;
    }
};
