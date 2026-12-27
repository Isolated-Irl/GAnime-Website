// ============================================================
// GAnime — firestore.js = PHASE 2 CLOUD SYNC (Firestore, REST, no SDK)
// One document per user: users/{uid}. Batched, event-driven only:
// a debounced push after local user-data writes, a boot pull/merge
// after sign-in, and a manual Sync Now in Settings → Account.
// NEVER per second, NEVER on a timer.
//
// What syncs: profiles, per-profile settings, addons (FULL
// manifest URLs, keys included, since 2026-10-28), watched,
// local library, My List, episode-design preference, active
// profile, and tracking logins/tokens (AniList / Simkl / MAL,
// since 2026-10-28).
// What NEVER syncs:
//  - Firebase auth tokens (idToken / refreshToken): each device
//    signs in separately with the Firebase password — that login
//    IS the gate for the whole doc (owner-only Firestore rules),
//    so syncing session tokens would gain nothing.
//  - Caches (episode data, ID map, home rails, title cache,
//    TrackStore lists/outbox): re-fetchable or device-local
//    in-flight state, not user data.
// Full sync was user-authorized 2026-10-28 ("make all data
// syncable including add-on with key... and all trackers"),
// after the tradeoff was spelled out: the doc is readable only
// by the signed-in owner, so the protection is the Firebase
// password itself. Before that date the opposite rules held
// (tokens + key-bearing addons stayed local-only); the code
// below is the post-change behavior.
//
// Conflict rule (simple, no data loss by design):
//  - New browser with no profiles + cloud has profiles → pull all.
//  - Existing browser + cloud empty → push all.
//  - Both have data → merge per store: watched/library entries are
//    unioned by title (newer per-entry updatedAt wins), My List is
//    unioned, profiles/addons are unioned by id (newer per-entry
//    updatedAt wins, unknown fields preserved from the loser),
//    settings merge per key by per-key timestamp, store with the newer
//    sync timestamp (tracked in ganime_sync_meta; legacy stores
//    with no timestamp keep local, so a merge never wipes the
//    device you are holding). The merged doc is then pushed back,
//    so both devices converge.
//  - DELETES PROPAGATE via tombstones (2026-10-26 fix): every
//    delete records a timestamped tombstone in the doc's
//    `deleted` field, and the merge drops anything tombstoned
//    unless it was re-created after the tombstone (per-entry
//    updatedAt / addedAt / store timestamp decides). Without
//    this, a union merge resurrects deleted items from the
//    other device's copy — the bug found in the 2026-10-26
//    diagnosis. Tombstones are pruned only when bounded-safe
//    (Phase 5 item 14): a tombstone already pushed to the cloud
//    AND older than 180 days, or beyond the newest 2000 pushed
//    tombstones, may drop; an unpushed tombstone never prunes,
//    so a delete can never be lost before it propagates.
//  - Quick pushes MERGE first (2026-10-26 fix): pushOnly fetches
//    the cloud doc, merges, then puts the merged doc — a blind
//    whole-doc replace used to clobber the other device's
//    changes. If the fetch fails, the push is skipped (dirty
//    stays set) rather than risking a clobber.
// Security: every request uses the Firebase idToken as a Bearer
// token (no apiKey in the request). Firestore rules must allow
// only `request.auth.uid == userId` on /users/{userId} — see the
// console steps in README-FIRESTORE.md. Without those rules (or
// without a Firestore database at all) sync fails safely with a
// friendly message and local data is untouched.
// ============================================================
const Sync = {
    VERSION: 1,
    META_KEY: 'ganime_sync_meta',
    LAST_KEY: 'ganime_sync_last',
    _applying: false,
    _dirty: false,
    /* Single-flight + generation (Phase 2 item 5): every local
       write bumps _gen; a run only clears _dirty if _gen is
       unchanged since its collect, otherwise a follow-up push
       is queued so the newer write is never lost/overwritten. */
    _gen: 0,
    _syncedGen: 0,
    _queueTail: null,
    _queuedPush: null,
    _queuedSync: null,
    _pushTimer: null,
    _bootPromise: null,
    _bootDone: false,
    lastError: '',
    lastStatus: '',

    /* ---------- Tombstones (deletes must propagate) ----------
       Local store: 'ganime_deleted_<owner>' (namespaced 2026-10-27,
       Gemini audit — the old global key let one account's
       tombstones ride into another account's cloud doc). Shape
       (all timestamps ms):
         { profiles: { pid: ts },
           addons:   { ownerPid: { manifestUrl: ts } },
           watched:  { pid: { titleId: { ep: ts } } },
           mylist:   { pid: { titleId: ts } },
           locallib: { pid: { titleId: ts } },
           tracking: { pid: { provider: ts } } }
       The same shape rides in the doc as `deleted`. Merge unions
       tombstones (max timestamp wins per key); apply unions them
       into the local store (never replaces down — a pull must not
       erase tombstones recorded locally but not yet pushed). */
    DELETED_KEY: 'ganime_deleted',

    /* Owner suffix for the deleted + meta stores: the signed-in
       uid, 'guest' otherwise. Reuses the existing _auth() helper. */
    _ownerSuffix() {
        try {
            const a = this._auth();
            if (a && a.signedIn && !a.isGuest && a.uid) return String(a.uid);
        } catch (e) {}
        return 'guest';
    },
    _deletedKey() { return 'ganime_deleted_' + this._ownerSuffix(); },
    _metaKey() { return 'ganime_sync_meta_' + this._ownerSuffix(); },

    /* Profile ids belonging to the current owner, for legacy
       adoption: only tombstones/meta tagged with these ids may
       carry over from the old global store. */
    _ownerProfileIds() {
        try { return new Set((Storage.getProfiles() || []).map(p => String(p.id || '')).filter(Boolean)); }
        catch (e) { return new Set(); }
    },

    _getDeleted() {
        try {
            const raw = localStorage.getItem(this._deletedKey());
            const d = raw ? JSON.parse(raw) : null;
            if (d && typeof d === 'object') return d;
        } catch (e) {}
        /* One-time legacy adoption: the old global store may hold
           this owner's tombstones. Adopt only entries tagged with
           this owner's profile ids, so another account's deletions
           never cross over. */
        try {
            const raw = localStorage.getItem(this.DELETED_KEY);
            const legacy = raw ? JSON.parse(raw) : null;
            if (!legacy || typeof legacy !== 'object') return {};
            const pidSet = this._ownerProfileIds();
            const out = {};
            if (legacy.profiles) {
                Object.keys(legacy.profiles).forEach(id => {
                    if (pidSet.has(String(id))) { if (!out.profiles) out.profiles = {}; out.profiles[id] = legacy.profiles[id]; }
                });
            }
            ['addons', 'watched', 'mylist', 'locallib'].forEach(kind => {
                if (!legacy[kind]) return;
                Object.keys(legacy[kind]).forEach(pid => {
                    if (!pidSet.has(String(pid))) return;
                    if (!out[kind]) out[kind] = {};
                    out[kind][pid] = legacy[kind][pid];
                });
            });
            if (Object.keys(out).length) this._saveDeleted(out);
            return out;
        } catch (e) { return {}; }
    },

    _saveDeleted(d) {
        try { localStorage.setItem(this._deletedKey(), JSON.stringify(d || {})); } catch (e) {}
    },

    /* Record a delete. Called from the delete sites (storage.js /
       app.js), guarded there for load order. Recording never
       depends on sign-in state: a guest's tombstones simply never
       leave the device, and a signed-in device pushes them with
       the next debounced push (the accompanying store write
       already marked the doc dirty). */
    recordDeleted(kind, pid, key, subkey) {
        /* Profiles pass their id as pid (the delete site uses the
           2-arg form); treat it as the key, or the guard below
           silently drops every profile delete — which is exactly
           why profile deletes never stuck before this fix. */
        if (kind === 'profiles' && !key) key = pid;
        if (!kind || !key) return;
        try {
            const d = this._getDeleted();
            const now = Date.now();
            if (kind === 'profiles') {
                if (!d.profiles) d.profiles = {};
                d.profiles[key] = now;
            } else if (kind === 'addons') {
                if (!d.addons) d.addons = {};
                if (!d.addons[pid]) d.addons[pid] = {};
                d.addons[pid][key] = now;
            } else if (kind === 'watched') {
                if (!d.watched) d.watched = {};
                if (!d.watched[pid]) d.watched[pid] = {};
                if (!d.watched[pid][key]) d.watched[pid][key] = {};
                d.watched[pid][key][subkey] = now;
            } else if (kind === 'mylist' || kind === 'locallib') {
                if (!d[kind]) d[kind] = {};
                if (!d[kind][pid]) d[kind][pid] = {};
                d[kind][pid][key] = now;
            } else return;
            this._saveDeleted(d);
            this._dirty = true;
            this._gen++;
            this._schedulePush();
        } catch (e) {}
    },

    /* Union two tombstone maps, max timestamp per key wins. */
    _mergeDeleted(a, b) {
        const out = JSON.parse(JSON.stringify(a || {}));
        const mergeInto = (dst, src) => {
            if (!src || typeof src !== 'object') return;
            Object.keys(src).forEach(k => {
                if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
                    if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {};
                    mergeInto(dst[k], src[k]);
                } else if (typeof src[k] === 'number') {
                    dst[k] = Math.max(dst[k] || 0, src[k]);
                }
            });
        };
        mergeInto(out, b || {});
        return out;
    },

    /* ---------- Merge helpers (Phase 5 item 14) ----------
       Per-entry newer-wins with unknown-field preservation: the
       winner spreads OVER the loser, so a field only one side
       knows (future app/website field) survives the merge.
       Timestamps are client Date.now(); a far-future stamp
       (clock skew / crafted doc) is clamped to now+5min so it
       cannot win forever. Tie or no timestamps keeps local —
       legacy entries behave exactly as before. */
    _clampTs(v) {
        const n = (typeof v === 'number' && isFinite(v)) ? v : 0;
        return Math.min(n, Date.now() + 5 * 60 * 1000);
    },
    _entryTs(e) {
        if (!e || typeof e !== 'object') return 0;
        return this._clampTs(e.updatedAt || e.addedAt || 0);
    },
    _mergeEntry(localE, cloudE) {
        if (!localE) return cloudE;
        if (!cloudE) return localE;
        const cloudWins = this._entryTs(cloudE) > this._entryTs(localE);
        return cloudWins ? { ...localE, ...cloudE } : { ...cloudE, ...localE };
    },

    /* Tombstone pruning (bounded): flatten to leaf paths, keep
       every UNPUSHED tombstone unconditionally, and among pushed
       ones keep the newest MAX and anything younger than the
       horizon. Pushed = present in the cloud doc being merged,
       or at/below the last successful push watermark. This caps
       doc growth toward the 1 MiB ceiling without ever dropping
       a delete that has not propagated yet. A device offline
       longer than the horizon could resurrect a pruned delete —
       the 180-day horizon is the accepted tradeoff. */
    TOMBSTONE_MAX_AGE_MS: 180 * 24 * 60 * 60 * 1000,
    TOMBSTONE_MAX_COUNT: 2000,
    _tombstoneLeaves(d, prefix, out) {
        out = out || [];
        if (!d || typeof d !== 'object') return out;
        Object.keys(d).forEach(k => {
            const v = d[k];
            const path = prefix ? prefix + '\u001f' + k : k;
            if (v && typeof v === 'object' && !Array.isArray(v)) this._tombstoneLeaves(v, path, out);
            else if (typeof v === 'number') out.push({ path, ts: v });
        });
        return out;
    },
    _pruneDeleted(deleted, opts) {
        const o = opts || {};
        const now = o.now || Date.now();
        const maxAge = o.maxAgeMs || this.TOMBSTONE_MAX_AGE_MS;
        const maxCount = o.maxCount || this.TOMBSTONE_MAX_COUNT;
        const watermark = o.watermark || 0;
        const pushedPaths = o.pushedPaths || new Set();
        const leaves = this._tombstoneLeaves(deleted || {});
        const isPushed = leaf => pushedPaths.has(leaf.path) || leaf.ts <= watermark;
        const pushed = leaves.filter(isPushed).sort((a, b) => b.ts - a.ts);
        const keep = new Set(leaves.filter(l => !isPushed(l)).map(l => l.path));
        pushed.forEach((leaf, i) => {
            if (i < maxCount && now - leaf.ts <= maxAge) keep.add(leaf.path);
        });
        const out = {};
        leaves.forEach(leaf => {
            if (!keep.has(leaf.path)) return;
            const parts = leaf.path.split('\u001f');
            let node = out;
            parts.forEach((part, i) => {
                if (i === parts.length - 1) node[part] = leaf.ts;
                else { if (!node[part] || typeof node[part] !== 'object') node[part] = {}; node = node[part]; }
            });
        });
        return out;
    },
    _deletedPushedKey() { return 'ganime_deleted_pushed_' + this._ownerSuffix(); },
    _deletedWatermark() {
        try { return parseInt(localStorage.getItem(this._deletedPushedKey()) || '0', 10) || 0; }
        catch (e) { return 0; }
    },
    /* After a successful PATCH: every tombstone in the pushed
       doc is now in the cloud, so the watermark advances to its
       newest stamp and the local store prunes to the bound. */
    _afterPush(doc, collectAt) {
        try {
            /* Watermark = collect time, NOT the newest tombstone
               stamp: a delete recorded DURING the push (after
               collect) has ts > collectAt and stays unpushed, so
               pruning can never drop it. */
            if (collectAt) {
                const wm = Math.max(this._deletedWatermark(), collectAt);
                localStorage.setItem(this._deletedPushedKey(), String(wm));
            }
            const pruned = this._pruneDeleted(this._getDeleted(), { watermark: this._deletedWatermark() });
            this._saveDeleted(pruned);
        } catch (e) {}
    },

    /* ---------- Firestore value encoding ---------- */
    _encode(v) {
        if (v === null || v === undefined) return { nullValue: null };
        if (typeof v === 'string') return { stringValue: v };
        if (typeof v === 'boolean') return { booleanValue: v };
        if (typeof v === 'number') {
            return Number.isInteger(v) && Math.abs(v) < 9007199254740991
                ? { integerValue: String(v) } : { doubleValue: v };
        }
        if (Array.isArray(v)) return { arrayValue: { values: v.map(x => this._encode(x)) } };
        if (typeof v === 'object') {
            const fields = {};
            Object.keys(v).forEach(k => { fields[k] = this._encode(v[k]); });
            return { mapValue: { fields } };
        }
        return { nullValue: null };
    },

    _decode(fv) {
        if (!fv || typeof fv !== 'object') return null;
        if ('nullValue' in fv) return null;
        if ('stringValue' in fv) return fv.stringValue;
        if ('booleanValue' in fv) return fv.booleanValue;
        if ('integerValue' in fv) return parseInt(fv.integerValue, 10);
        if ('doubleValue' in fv) return fv.doubleValue;
        if ('arrayValue' in fv) return ((fv.arrayValue && fv.arrayValue.values) || []).map(x => this._decode(x));
        if ('mapValue' in fv) {
            const out = {};
            const fields = (fv.mapValue && fv.mapValue.fields) || {};
            Object.keys(fields).forEach(k => { out[k] = this._decode(fields[k]); });
            return out;
        }
        return null;
    },

    _encodeDoc(obj) {
        const fields = {};
        Object.keys(obj || {}).forEach(k => { fields[k] = this._encode(obj[k]); });
        return { fields };
    },

    _decodeDoc(doc) {
        if (!doc || !doc.fields) return null;
        const out = {};
        Object.keys(doc.fields).forEach(k => { out[k] = this._decode(doc.fields[k]); });
        return out;
    },

    /* ---------- Preconditions ---------- */
    _auth() {
        try { return (typeof Storage !== 'undefined' && Storage.getAuthState()) || null; }
        catch (e) { return null; }
    },

    _projectId() {
        try { return (typeof Config !== 'undefined' && Config.FIREBASE && Config.FIREBASE.projectId) || ''; }
        catch (e) { return ''; }
    },

    _docUrl(uid) {
        return 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(this._projectId())
            + '/databases/(default)/documents/users/' + encodeURIComponent(uid);
    },

    _ready() {
        const a = this._auth();
        return !!(a && a.signedIn && !a.isGuest && a.uid && this._projectId()
            && typeof FirebaseAuth !== 'undefined' && FirebaseAuth.getValidIdToken);
    },

    _friendlyHttp(status, bodyText) {
        const t = String(bodyText || '');
        if (status === 404) return 'Firestore database not created yet — follow the console steps in Settings → Account → Cloud Sync, then try again.';
        if (status === 403 || status === 401) {
            if (/PERMISSION_DENIED|not have permission/i.test(t)) return 'Firestore rules are blocking this — set the rules from Settings → Account → Cloud Sync (only your own user document), then try again.';
            if (/API has not been used|SERVICE_DISABLED|Firestore API/i.test(t)) return 'Firestore API is not enabled yet — creating the database in Firebase Console enables it, then try again.';
            return 'Firestore refused the request (HTTP ' + status + ') — check the database and rules, then try again.';
        }
        if (status === 400 && /larger than|exceed|INVALID_ARGUMENT|too large/i.test(t)) return 'Your cloud data is too large for the 1 MB document limit — remove some watched titles or library entries, then try Sync Now again. Your local data is untouched.';
        return 'Cloud sync failed (HTTP ' + status + '). Your local data is untouched.';
    },

    async _token() {
        try {
            return await Promise.race([
                FirebaseAuth.getValidIdToken(),
                new Promise(r => setTimeout(() => r(null), 10000))
            ]);
        } catch (e) { return null; }
    },

    async _fetchTimeout(url, opts, ms) {
        const o = Object.assign({}, opts || {});
        if (typeof AbortController !== 'undefined' && !o.signal) {
            const ctl = new AbortController();
            o.signal = ctl.signal;
            const t = setTimeout(() => { try { ctl.abort(); } catch (e) {} }, ms || 15000);
            try { return await fetch(url, o); }
            catch (e) {
                if (e && (e.name === 'AbortError' || e.code === 20)) {
                    const err = new Error('Cloud sync timed out. Your local data is untouched and will retry on the next change or Sync Now.');
                    err.status = 0; err.timeout = true; throw err;
                }
                throw e;
            } finally { clearTimeout(t); }
        }
        return fetch(url, o);
    },

    /* Returns { doc, updateTime } — updateTime feeds the PATCH
       precondition so a concurrent device write is detected
       instead of silently overwritten. doc null = no cloud doc. */
    async _getCloudMeta(uid, token) {
        const res = await this._fetchTimeout(this._docUrl(uid), { headers: { 'Authorization': 'Bearer ' + token } }, 15000);
        if (res.status === 404) return { doc: null, updateTime: null };
        const text = await res.text();
        if (!res.ok) {
            const err = new Error(this._friendlyHttp(res.status, text));
            err.status = res.status;
            throw err;
        }
        let json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        return { doc: this._decodeDoc(json), updateTime: (json && json.updateTime) || null };
    },

    async _getCloud(uid, token) {
        return (await this._getCloudMeta(uid, token)).doc;
    },

    async _putCloud(uid, token, doc, opts) {
        const fields = Object.keys(doc);
        let qs = fields.map(f => 'updateMask.fieldPaths=' + encodeURIComponent(f)).join('&');
        /* Precondition: only write if the doc is still exactly
           what we merged against (or still absent on first push).
           A mismatch means another device/tab wrote in between;
           caller re-fetches, re-merges and retries (bounded). */
        if (opts && opts.updateTime) qs += '&currentDocument.updateTime=' + encodeURIComponent(opts.updateTime);
        else if (opts && opts.expectAbsent) qs += '&currentDocument.exists=false';
        const body = JSON.stringify(this._encodeDoc(doc));
        if (body.length > 950000) {
            const err = new Error('Your cloud data is too large for the 1 MB document limit — remove some watched titles or library entries, then try Sync Now again. Your local data is untouched.');
            err.status = 400;
            throw err;
        }
        const res = await this._fetchTimeout(this._docUrl(uid) + '?' + qs, {
            method: 'PATCH',
            headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
            body,
            keepalive: !!(opts && opts.keepalive && body.length < 60000)
        }, 20000);
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            const err = new Error(this._friendlyHttp(res.status, text));
            err.status = res.status;
            if ((res.status === 400 || res.status === 409)
                && /FAILED_PRECONDITION|precondition|updateTime|already exists/i.test(text)) {
                err.precondition = true;
            }
            throw err;
        }
        return true;
    },

    /* ---------- Sync metadata (per-store timestamps) ----------
       Namespaced like tombstones (2026-10-27): the global key let
       one account's timestamps leak into another's. The top-level
       profiles timestamp is NOT adopted from legacy (it is
       max-wins in merges, so the cloud value re-adopts safely);
       only per-profile entries matching this owner's profile ids
       carry over. */
    _meta() {
        try {
            const raw = localStorage.getItem(this._metaKey());
            if (raw) { const m = JSON.parse(raw); if (m && typeof m === 'object') return m; }
        } catch (e) {}
        try {
            const raw = localStorage.getItem(this.META_KEY);
            const legacy = raw ? JSON.parse(raw) : null;
            if (!legacy || typeof legacy !== 'object') return { profiles: 0, byProfile: {} };
            const pidSet = this._ownerProfileIds();
            const byProfile = {};
            Object.keys(legacy.byProfile || {}).forEach(pid => {
                if (pidSet.has(String(pid))) byProfile[pid] = legacy.byProfile[pid];
            });
            const out = { profiles: 0, byProfile };
            this._saveMeta(out);
            return out;
        } catch (e) { return { profiles: 0, byProfile: {} }; }
    },

    _saveMeta(meta) {
        try { localStorage.setItem(this._metaKey(), JSON.stringify(meta)); } catch (e) {}
    },

    _metaFor(pid, store) {
        const m = this._meta();
        return ((m.byProfile && m.byProfile[pid] && m.byProfile[pid][store]) || 0);
    },

    _touchMeta(pid, store, ts) {
        const m = this._meta();
        if (!m.byProfile) m.byProfile = {};
        if (!m.byProfile[pid]) m.byProfile[pid] = {};
        m.byProfile[pid][store] = ts || Date.now();
        this._saveMeta(m);
    },

    /* Called from Storage._write for user-data keys only. During a
       cloud apply this is skipped (see _applying), so a pull can
       never trigger a push loop. */
    markDirty(key) {
        if (this._applying) return;
        if (!key || typeof key !== 'string') return;
        /* Per-device tracking (2026-10-30): tracking keys never
           mark dirty. Unknown keys are ignored entirely. */
        if (/^ganime_tracking_/.test(key)) return;
        if (/^ganime_(settings|mylist)_ts_/.test(key)) return;
        const now = Date.now();
        try {
            if (key === 'ganime_profiles_list' || key.startsWith('ganime_profiles_')) {
                const m = this._meta(); m.profiles = now; this._saveMeta(m);
            } else {
                const mm = key.match(/^ganime_(settings|addons|watched|locallib|mylist)_(.+)$/);
                if (!mm) return;
                this._touchMeta(mm[2], mm[1], now);
            }
        } catch (e) {}
        this._dirty = true;
        this._gen++;
        this._schedulePush();
    },

    /* Single-flight queue: push/pull never run concurrently.
       A second push requested while one is QUEUED coalesces
       into it (opts merged, keepalive OR-ed); requested while
       one is RUNNING it queues exactly one follow-up. Same
       for syncNow. Pull during push therefore queues behind. */
    _enqueue(kind, fn, opts) {
        const slot = kind === 'push' ? '_queuedPush' : '_queuedSync';
        if (this[slot]) {
            if (opts && opts.keepalive) this[slot].opts.keepalive = true;
            if (opts && opts.manual) this[slot].opts.manual = true;
            return this[slot].promise;
        }
        const entry = { opts: Object.assign({}, opts || {}), promise: null };
        const run = async () => {
            if (this[slot] === entry) this[slot] = null;
            return fn(entry.opts);
        };
        const tail = this._queueTail || Promise.resolve();
        entry.promise = tail.then(run, run);
        this._queueTail = entry.promise.then(() => {}, () => {});
        this[slot] = entry;
        return entry.promise;
    },

    /* Clear dirty only if no write landed during the run.
       Returns true when a follow-up push was queued. */
    _finishRun(genAtCollect, opts) {
        if (this._gen === genAtCollect) {
            this._dirty = false;
            this._syncedGen = this._gen;
            return false;
        }
        this._dirty = true;
        this.pushOnly(opts || {}).catch(() => {});
        return true;
    },

    _sleep(ms) { return new Promise(r => setTimeout(r, ms)); },

    _schedulePush() {
        if (this._pushTimer) clearTimeout(this._pushTimer);
        /* Prompt sync (2026-10-26, his ruling: logged-in data
           must reach the cloud effectively instantly): a burst
           of writes still batches into ONE push, but only 3s
           after the last write instead of 8s — fast enough that
           you never have to think about it, slow enough that
           marking 20 episodes watched is still one write, not
           20 (a write on literally every tap would also risk
           two devices overwriting each other's doc mid-burst). */
        this._pushTimer = setTimeout(() => { this._pushTimer = null; this.pushOnly().catch(() => {}); }, 3000);
        this._bindFlush();
    },

    /* Flush on leaving: closing the tab, switching apps, or
       hiding the tab pushes any pending changes immediately
       instead of leaving them to the 3s timer that would never
       fire. Bound once, on first dirty write. */
    _bindFlush() {
        if (this._flushBound) return;
        this._flushBound = true;
        try {
            const flush = () => {
                if (!this._dirty || !this._ready()) return;
                this.pushOnly({ keepalive: true }).catch(() => {});
            };
            if (typeof window !== 'undefined' && window.addEventListener) {
                window.addEventListener('pagehide', flush);
            }
            if (typeof document !== 'undefined' && document.addEventListener) {
                document.addEventListener('visibilitychange', () => {
                    if (document.hidden) flush();
                });
            }
        } catch (e) {}
    },

    _setLast(status, detail) {
        this.lastStatus = status;
        try { localStorage.setItem(this.LAST_KEY, JSON.stringify({ at: Date.now(), status, detail: detail || '' })); } catch (e) {}
    },

    getLast() {
        try {
            const raw = localStorage.getItem(this.LAST_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    },

    /* ---------- Collect / apply ---------- */
    _cleanAddon(a) {
        if (!a || typeof a !== 'object') return null;
        const url = String(a.manifestUrl || '');
        /* Full sync (2026-10-28, user-authorized): addon URLs
           sync EXACTLY as installed, query/fragment/path keys
           included. Before this date this function rejected
           key-bearing URLs; that filter is gone by his explicit
           decision, and the cloud-side filter in _getCloud went
           with it. What remains here is shape cleaning only:
           https-only, safe logo, whitelisted fields. */
        if (!url || !/^https:\/\//i.test(url)) return null;
        const logo = (typeof a.logo === 'string' && /^https?:\/\//i.test(a.logo)) ? a.logo : '';
        return {
            /* Unknown fields ride along (item 14): a field only a
               newer build knows must not be stripped by collect. */
            ...a,
            uid: String(a.id) + '::' + url,
            id: String(a.id || ''),
            name: String(a.name || ''),
            version: String(a.version || ''),
            description: String(a.description || ''),
            logo,
            resources: Array.isArray(a.resources) ? a.resources.map(String) : [],
            types: Array.isArray(a.types) ? a.types.map(String) : [],
            idPrefixes: Array.isArray(a.idPrefixes) ? a.idPrefixes.map(String) : [],
            manifestUrl: url,
            baseUrl: String(a.baseUrl || ''),
            configurable: !!a.configurable,
            enabled: a.enabled !== false,
            /* Install timestamp (ms; 0 = pre-fix record). Drives
               the addon tombstone rule: an addon survives a
               tombstone only if installed after it. */
            addedAt: (typeof a.addedAt === 'number' && isFinite(a.addedAt)) ? a.addedAt : 0,
            updatedAt: (typeof a.updatedAt === 'number' && isFinite(a.updatedAt)) ? a.updatedAt : ((typeof a.addedAt === 'number' && isFinite(a.addedAt)) ? a.addedAt : 0)
        };
    },

    collectLocal() {
        const profiles = (Storage.getProfiles() || []).map(p => ({
            ...p,
            id: String(p.id || ''),
            name: String(p.name || ''),
            avatarName: String(p.avatarName || ''),
            avatarUrl: (typeof p.avatarUrl === 'string' && /^https?:\/\//i.test(p.avatarUrl)) ? p.avatarUrl : '',
            isPrimary: !!p.isPrimary,
            usePrimaryAddons: !!p.usePrimaryAddons,
            updatedAt: (typeof p.updatedAt === 'number' && isFinite(p.updatedAt)) ? p.updatedAt : 0
        })).filter(p => p.id);
        const meta = this._meta();
        const byProfile = {};
        profiles.forEach(p => {
            const pid = p.id;
            const raw = key => {
                try {
                    const v = localStorage.getItem(key);
                    return v ? JSON.parse(v) : null;
                } catch (e) { return null; }
            };
            const addonsRaw = raw('ganime_addons_' + pid) || [];
            /* Tracker logins are PER-DEVICE (2026-10-30): they are
               never collected into the cloud doc. Tokens live only
               in this browser's localStorage. */
            byProfile[pid] = {
                settings: raw('ganime_settings_' + pid) || {},
                settingsTs: raw('ganime_settings_ts_' + pid) || {},
                mylistTs: raw('ganime_mylist_ts_' + pid) || {},
                addons: (Array.isArray(addonsRaw) ? addonsRaw : []).map(a => this._cleanAddon(a)).filter(Boolean),
                watched: raw('ganime_watched_' + pid) || {},
                locallib: raw('ganime_locallib_' + pid) || {},
                mylist: raw('ganime_mylist_' + pid) || [],
                _ts: {
                    settings: this._metaFor(pid, 'settings'),
                    addons: this._metaFor(pid, 'addons'),
                    watched: this._metaFor(pid, 'watched'),
                    locallib: this._metaFor(pid, 'locallib'),
                    mylist: this._metaFor(pid, 'mylist')
                }
            };
        });
        let activeProfileId = '';
        try { activeProfileId = Storage.getActiveProfileId() || ''; } catch (e) {}
        let epDesign = 'minimal';
        try { epDesign = Storage.getEpDesign() || 'minimal'; } catch (e) {}
        return {
            version: this.VERSION,
            updatedAt: Date.now(),
            profiles,
            activeProfileId,
            epDesign,
            _profilesTs: meta.profiles || 0,
            byProfile,
            deleted: this._getDeleted()
        };
    },

    applyDoc(doc) {
        if (!doc || typeof doc !== 'object') return;
        this._applying = true;
        try {
            if (Array.isArray(doc.profiles)) Storage.saveProfiles(doc.profiles);
            if (doc.activeProfileId) {
                try {
                    const exists = (Storage.getProfiles() || []).some(p => p.id === doc.activeProfileId);
                    if (exists) Storage.setActiveProfileId(doc.activeProfileId);
                } catch (e) {}
            }
            /* Stale active profile (its profile was deleted
               elsewhere): don't leave the active key pointing at
               a profile that no longer exists — the picker is
               the safe landing. */
            try {
                const active = Storage.getActiveProfileId();
                if (active && Array.isArray(doc.profiles)
                    && !doc.profiles.some(p => p.id === active)) Storage.clearActiveProfileId();
            } catch (e) {}
            if (doc.epDesign) {
                try { Storage.saveEpDesign(doc.epDesign); } catch (e) {}
            }
            /* Tombstones are UNIONED, never replaced down: a pull
               must not erase tombstones recorded locally but not
               yet pushed (that would resurrect the deleted item). */
            if (doc.deleted) {
                try { this._saveDeleted(this._mergeDeleted(this._getDeleted(), doc.deleted)); } catch (e) {}
            }
            const byProfile = doc.byProfile || {};
            Object.keys(byProfile).forEach(pid => {
                const s = byProfile[pid] || {};
                try { localStorage.setItem('ganime_settings_' + pid, JSON.stringify(s.settings || {})); } catch (e) {}
                try { localStorage.setItem('ganime_settings_ts_' + pid, JSON.stringify(s.settingsTs || {})); } catch (e) {}
                try { localStorage.setItem('ganime_mylist_ts_' + pid, JSON.stringify(s.mylistTs || {})); } catch (e) {}
                /* Addon preservation (2026-10-26 fix): a plain
                   replace would wipe this device's addons that
                   were added after the merged doc was collected
                   (or are absent from it for any reason). So:
                   merged list wins on shared addons, and any
                   local addon absent from the merged list is
                   appended back — EXCEPT a tombstoned one: a
                   delete recorded anywhere must stay deleted,
                   not sneak back via this preservation. (Before
                   full sync this also covered local-only
                   key-bearing addons; since 2026-10-28 those
                   sync too, so the merged list holds them.) */
                try {
                    const mergedAddons = Array.isArray(s.addons) ? s.addons : [];
                    const mergedUrls = new Set(mergedAddons.map(a => a.manifestUrl || a.id));
                    const tomb = ((doc.deleted && doc.deleted.addons && doc.deleted.addons[pid]) || {});
                    let existing = [];
                    try { existing = JSON.parse(localStorage.getItem('ganime_addons_' + pid) || '[]') || []; } catch (e) { existing = []; }
                    const kept = (Array.isArray(existing) ? existing : []).filter(a => {
                        const key = a.manifestUrl || a.id;
                        if (!key || mergedUrls.has(key)) return false;
                        const t = tomb[key];
                        if (t && (typeof a.addedAt !== 'number' || a.addedAt <= t)) return false;
                        return true;
                    });
                    localStorage.setItem('ganime_addons_' + pid, JSON.stringify(mergedAddons.concat(kept)));
                } catch (e) {}
                try { localStorage.setItem('ganime_watched_' + pid, JSON.stringify(s.watched || {})); } catch (e) {}
                try { localStorage.setItem('ganime_locallib_' + pid, JSON.stringify(s.locallib || {})); } catch (e) {}
                try { localStorage.setItem('ganime_mylist_' + pid, JSON.stringify(s.mylist || [])); } catch (e) {}
                /* Tracker logins (full sync 2026-10-28): written
                   wholesale from the merged doc — mergeDocs
                   already picked the newest conn per provider
                   and honored disconnect tombstones, so this
                   write can only adopt a newer login or apply
                   a disconnect, never resurrect a stale token.
                   Call sites read conns fresh from Storage, so
                   an adopted login takes effect without a reload
                   (the next tracker call reads the new conn).
                   REMOVED 2026-10-30: tracker logins are per-device
                   now, never written from the cloud. */
                /* Adopt the cloud store timestamps so the next
                   merge compares correctly. */
                if (s._ts) {
                    Object.keys(s._ts).forEach(store => this._touchMeta(pid, store, s._ts[store] || 0));
                }
            });
            if (doc._profilesTs) {
                const m = this._meta(); m.profiles = doc._profilesTs; this._saveMeta(m);
            }
            /* Multi-tab (item 14): direct localStorage writes fire
               'storage' in other tabs; also broadcast the profile
               list so BroadcastChannel-only receivers refresh. */
            try { if (typeof Storage !== 'undefined' && Storage._broadcast) Storage._broadcast(Storage._profilesKey()); } catch (e) {}
        } finally {
            this._applying = false;
        }
    },

    /* ---------- Profile cleanup (2026-10-26, duplicate bug) ----------
       Two devices each create their own first profile, and every
       first profile is auto-PRIMARY — so a merge can produce two
       identical profiles that are BOTH primary, and addon sharing
       then picks the first one (possibly the empty one). Fix, run
       on every merged/pulled/pushed doc:
       1. Drop an EMPTY duplicate: same name + same avatar as
          another profile, with zero data of its own (no addons,
          no watched, no library, no My List, no saved settings).
          The profile WITH data always survives. A profile that
          has any data is never dropped, even if its name matches.
       2. Exactly one primary: if several remain primary, the
          earliest-created (lowest numeric id suffix — ids are
          'p' + Date.now()) keeps the badge, the rest lose it.
          If none is primary, the first profile becomes primary. */
    _profileDataSize(pid, doc) {
        const s = (doc.byProfile && doc.byProfile[pid]) || {};
        const docSize = ((s.addons || []).length)
            + Object.keys(s.watched || {}).length
            + Object.keys(s.locallib || {}).length
            + ((s.mylist || []).length)
            + Object.keys(s.settings || {}).length;
        /* Live-local consult (2026-10-26 fix): the doc's addon
           list used to be FILTERED, so a profile whose only data
           was a local-only (key-bearing) addon looked empty in
           the doc while it was very much alive on this device.
           Since full sync (2026-10-28) the doc holds those
           addons too, but the consult stays as a safety net:
           dropping a profile that has any live-local data would
           delete the profile (and its addon) locally on apply.
           So the size is the max of the doc view and the live
           local stores. */
        try {
            const raw = key => {
                try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
                catch (e) { return null; }
            };
            const liveSize = ((Array.isArray(raw('ganime_addons_' + pid)) ? raw('ganime_addons_' + pid).length : 0))
                + Object.keys(raw('ganime_watched_' + pid) || {}).length
                + Object.keys(raw('ganime_locallib_' + pid) || {}).length
                + ((Array.isArray(raw('ganime_mylist_' + pid)) ? raw('ganime_mylist_' + pid).length : 0))
                + Object.keys(raw('ganime_settings_' + pid) || {}).length;
            return Math.max(docSize, liveSize);
        } catch (e) { return docSize; }
    },

    _normalizeProfiles(doc) {
        if (!doc || !Array.isArray(doc.profiles)) return false;
        let changed = false;
        /* 1. Drop empty duplicates (same name + avatar). */
        const groups = {};
        doc.profiles.forEach(p => {
            const key = String(p.name || '').trim() + '\n' + String(p.avatarName || '') + '\n' + String(p.avatarUrl || '');
            (groups[key] = groups[key] || []).push(p);
        });
        const dropped = new Set();
        Object.keys(groups).forEach(key => {
            const group = groups[key];
            if (group.length < 2) return;
            const withData = group.filter(p => this._profileDataSize(p.id, doc) > 0);
            if (!withData.length || withData.length === group.length) return;
            group.forEach(p => {
                if (withData.indexOf(p) === -1) dropped.add(p.id);
            });
        });
        if (dropped.size) {
            const keptByGroup = {};
            doc.profiles = doc.profiles.filter(p => {
                if (!dropped.has(p.id)) return true;
                return false;
            });
            dropped.forEach(pid => { if (doc.byProfile) delete doc.byProfile[pid]; });
            /* Active profile pointed at a dropped duplicate →
               point it at the surviving profile with the same
               name + avatar, else the first remaining profile. */
            if (dropped.has(doc.activeProfileId)) {
                const survivor = doc.profiles[0];
                doc.activeProfileId = survivor ? survivor.id : '';
            }
            changed = true;
        }
        /* 2. Exactly one primary. */
        const primaries = doc.profiles.filter(p => p.isPrimary);
        if (primaries.length > 1) {
            const num = p => { const n = parseInt(String(p.id || '').replace(/^p/, ''), 10); return isNaN(n) ? Infinity : n; };
            let keeper = primaries[0];
            primaries.forEach(p => { if (num(p) < num(keeper)) keeper = p; });
            doc.profiles.forEach(p => { if (p.id !== keeper.id && p.isPrimary) { p.isPrimary = false; changed = true; } });
        } else if (primaries.length === 0 && doc.profiles.length) {
            doc.profiles[0].isPrimary = true;
            changed = true;
        }
        return changed;
    },

    /* ---------- Merge (both sides have data) ---------- */
    /* Tombstone rule, watched (item 14): an episode survives
       only if its per-episode epTs is after the tombstone (an
       explicit re-watch of THAT episode). */
    _mergeWatched(localW, cloudW, tomb) {
        const out = {};
        const ids = new Set(Object.keys(localW || {}).concat(Object.keys(cloudW || {})));
        ids.forEach(id => {
            const l = (localW || {})[id], c = (cloudW || {})[id];
            const t = (tomb || {})[id] || {};
            /* Per-episode proof (item 14): an episode survives its
               tombstone ONLY if its own epTs (stamped when that
               episode was marked) is newer than the tombstone —
               an explicit re-watch. Title-level updatedAt no
               longer counts: marking a DIFFERENT episode advances
               it, which used to revive the deleted episode.
               Legacy entries without epTs therefore stay deleted;
               re-marking the episode stamps epTs and revives it. */
            const epTsOf = e => (e && e.epTs && typeof e.epTs === 'object') ? e.epTs : {};
            const lTs = epTsOf(l), cTs = epTsOf(c);
            let eps = Array.from(new Set([].concat(
                l ? (l.eps || []) : [], c ? (c.eps || []) : []))).sort((a, b) => a - b);
            eps = eps.filter(ep => {
                const ts = t[ep];
                if (!ts) return true;
                if (l && (l.eps || []).includes(ep) && this._clampTs(lTs[ep] || 0) > ts) return true;
                if (c && (c.eps || []).includes(ep) && this._clampTs(cTs[ep] || 0) > ts) return true;
                return false;
            });
            if (!l && !c) return;
            /* Compaction: an entry with no surviving episodes is
               dropped instead of retained forever (doc growth). */
            if (!eps.length) return;
            const epTs = {};
            eps.forEach(ep => {
                const v = Math.max(lTs[ep] || 0, cTs[ep] || 0);
                if (v) epTs[ep] = v;
            });
            const base = this._mergeEntry(l || null, c || null) || {};
            out[id] = {
                ...base,
                eps,
                epTs,
                meta: base.meta || (l && l.meta) || (c && c.meta) || null,
                updatedAt: Math.max((l && l.updatedAt) || 0, (c && c.updatedAt) || 0)
            };
        });
        return out;
    },

    /* Tombstone rule, local library: an entry survives only if
       some side holding it updated it after the tombstone
       (a re-add / re-save). Otherwise the delete wins. */
    _mergeLocallib(localL, cloudL, tomb) {
        const out = {};
        const ids = new Set(Object.keys(localL || {}).concat(Object.keys(cloudL || {})));
        ids.forEach(id => {
            const l = (localL || {})[id], c = (cloudL || {})[id];
            const ts = (tomb || {})[id];
            const lAlive = l && (!ts || (l.updatedAt || 0) > ts);
            const cAlive = c && (!ts || (c.updatedAt || 0) > ts);
            if (!lAlive && !cAlive) return;
            if (!lAlive) { out[id] = { ...l, ...c }; return; }
            if (!cAlive) { out[id] = { ...c, ...l }; return; }
            out[id] = this._mergeEntry(l, c);
        });
        return out;
    },

    mergeDocs(local, cloud) {
        /* Unknown top-level fields preserved (item 14): cloud
           first, local over it, merged fields below win. */
        const merged = { ...JSON.parse(JSON.stringify(cloud || {})), ...JSON.parse(JSON.stringify(local)) };
        merged.updatedAt = Date.now();
        /* Tombstones first: the merged doc carries the union, so
           every device converges on the same delete history.
           Pruning (item 14) drops only pushed tombstones beyond
           the age/count bound; cloud-side paths are pushed by
           definition, local ones only at/below the watermark. */
        const cloudPaths = new Set(this._tombstoneLeaves((cloud && cloud.deleted) || {}).map(l => l.path));
        const tomb = this._pruneDeleted(this._mergeDeleted(local.deleted, cloud.deleted), {
            watermark: this._deletedWatermark(), pushedPaths: cloudPaths
        });
        merged.deleted = tomb;
        /* Profiles: union by id, newer updatedAt wins on conflict
           — then tombstoned profiles are dropped outright (ids
           are 'p' + timestamp, never reused, so a tombstoned
           profile can never be a legitimate re-creation). */
        const byId = {};
        (local.profiles || []).forEach(p => { byId[p.id] = p; });
        (cloud.profiles || []).forEach(p => {
            /* Newer per-entry updatedAt wins (item 14); a rename
               on another device is no longer lost to a stale
               local copy. Unknown fields survive via _mergeEntry. */
            byId[p.id] = byId[p.id] ? this._mergeEntry(byId[p.id], p) : p;
        });
        const tombProfiles = tomb.profiles || {};
        merged.profiles = Object.keys(byId).map(k => byId[k]).filter(p => !tombProfiles[p.id]);
        if (!merged.activeProfileId && cloud.activeProfileId) merged.activeProfileId = cloud.activeProfileId;
        if (tombProfiles[merged.activeProfileId]) {
            merged.activeProfileId = merged.profiles.length ? merged.profiles[0].id : '';
        }
        if (!merged.byProfile) merged.byProfile = {};
        /* A tombstoned profile's stores go too, even if the other
           side still carries them. */
        Object.keys(tombProfiles).forEach(pid => { delete merged.byProfile[pid]; });
        const cloudBy = cloud.byProfile || {};
        Object.keys(cloudBy).forEach(pid => {
            if (tombProfiles[pid]) return;
            const cs = cloudBy[pid] || {};
            const ls0 = merged.byProfile[pid] || { settings: {}, addons: [], watched: {}, locallib: {}, mylist: [], _ts: {} };
            /* Unknown per-profile fields preserved from both sides. */
            const ls = { ...cs, ...ls0 };
            const cTs = cs._ts || {}, lTs = ls._ts || {};
            /* Settings: per-key merge (2026-10-26 fix). The old
               whole-object replace lost keys: if device A set a
               theme and device B later set a subtitle language,
               B's whole settings object (no theme key) wiped A's
               theme everywhere. Now keys present on only one side
               are always kept, and on a conflicting key the side
               with the newer store timestamp wins. No timestamp
               on either side (legacy) keeps local on conflicts. */
            /* Per-key timestamps (item 14) refine the store-level
               rule: each key goes to the side that changed THAT
               key most recently; keys without per-key stamps fall
               back to the store timestamp comparison. */
            const lSetTs = ls0.settingsTs || {}, cSetTs = cs.settingsTs || {};
            const mergedSettings = {}, mergedSettingsTs = {};
            new Set(Object.keys(ls0.settings || {}).concat(Object.keys(cs.settings || {}))).forEach(k => {
                const lt = this._clampTs(lSetTs[k] || 0) || (lTs.settings || 0);
                const ct = this._clampTs(cSetTs[k] || 0) || (cTs.settings || 0);
                const fromCloud = ct > lt;
                mergedSettings[k] = fromCloud ? (cs.settings || {})[k] : (ls0.settings || {})[k];
                const stamp = Math.max(lSetTs[k] || 0, cSetTs[k] || 0);
                if (stamp) mergedSettingsTs[k] = stamp;
            });
            ls.settings = mergedSettings;
            ls.settingsTs = mergedSettingsTs;
            /* Addons: union by manifestUrl (or id), newer updatedAt
               wins on content — then tombstoned addons drop unless
               re-installed after the tombstone (addedAt beats
               it). ORDER (2026-10-28 fix): the addon order is a
               property of the LIST, not of each addon — a plain
               union always kept the pushing device's local order
               first, so any device that had NOT moved an addon
               clobbered the move on its next push (the AIO
               position never stuck across devices, even after
               full sync removed the old local-only cause).
               Now the side whose addon store changed most
               recently (_ts.addons — a move stamps it via
               saveAddons) dictates the order; the other side's
               extra addons append after, in their own order.
               Tie/legacy (no timestamps) keeps local order. */
            const lAddons = ls.addons || [], cAddons = cs.addons || [];
            const byKey = new Map();
            lAddons.forEach(a => { const k = a.manifestUrl || a.id; if (k && !byKey.has(k)) byKey.set(k, a); });
            cAddons.forEach(a => {
                const k = a.manifestUrl || a.id;
                if (!k) return;
                /* Content newer-wins (item 14): enabled toggle /
                   rename from the other device survives; order
                   still follows the store timestamp below. */
                byKey.set(k, byKey.has(k) ? this._mergeEntry(byKey.get(k), a) : a);
            });
            const orderFrom = (cTs.addons || 0) > (lTs.addons || 0) ? cAddons : lAddons;
            const otherSide = orderFrom === cAddons ? lAddons : cAddons;
            const seenKeys = new Set(), ordered = [];
            orderFrom.forEach(a => { const k = a.manifestUrl || a.id; if (k && !seenKeys.has(k)) { seenKeys.add(k); ordered.push(byKey.get(k)); } });
            otherSide.forEach(a => { const k = a.manifestUrl || a.id; if (k && !seenKeys.has(k)) { seenKeys.add(k); ordered.push(byKey.get(k)); } });
            /* Malformed local entries with no key at all were
               kept by the old union (they sat in ls.addons);
               keep them at the end rather than dropping them. */
            lAddons.forEach(a => { if (!(a.manifestUrl || a.id)) ordered.push(a); });
            ls.addons = ordered;
            const tombAddons = ((tomb.addons || {})[pid]) || {};
            ls.addons = (ls.addons || []).filter(a => {
                const key = a.manifestUrl || a.id;
                const t = key && tombAddons[key];
                return !t || (typeof a.addedAt === 'number' && a.addedAt > t);
            });
            ls.watched = this._mergeWatched(ls.watched || {}, cs.watched || {}, ((tomb.watched || {})[pid]) || {});
            ls.locallib = this._mergeLocallib(ls.locallib || {}, cs.locallib || {}, ((tomb.locallib || {})[pid]) || {});
            /* My List: union, then tombstoned titles drop unless
               re-added after the tombstone (per-title mylistTs). */
            const tombMylist = ((tomb.mylist || {})[pid]) || {};
            const unionList = Array.from(new Set([].concat(ls0.mylist || [], cs.mylist || [])));
            /* Per-title proof (item 14): only a mylistTs stamp for
               THIS title after the tombstone (explicit re-add)
               revives it; another title's add advancing the store
               timestamp no longer does. Legacy lists without
               stamps stay deleted until re-added. */
            const lMyTs = ls0.mylistTs || {}, cMyTs = cs.mylistTs || {};
            ls.mylist = unionList.filter(title => {
                const t = tombMylist[title];
                if (!t) return true;
                if ((ls0.mylist || []).includes(title) && this._clampTs(lMyTs[title] || 0) > t) return true;
                if ((cs.mylist || []).includes(title) && this._clampTs(cMyTs[title] || 0) > t) return true;
                return false;
            });
            ls.mylistTs = {};
            ls.mylist.forEach(title => {
                const v = Math.max(lMyTs[title] || 0, cMyTs[title] || 0);
                if (v) ls.mylistTs[title] = v;
            });
            /* Tracking is PER-DEVICE (2026-10-30): never merged,
               never read from the cloud. Each device keeps its
               own tracker logins in localStorage. Strip any
               tracking field so stale cloud tokens never ride
               in the merged doc. */
            delete ls.tracking;
            ls._ts = {
                ...cTs, ...lTs,
                settings: Math.max(lTs.settings || 0, cTs.settings || 0),
                addons: Math.max(lTs.addons || 0, cTs.addons || 0),
                watched: Math.max(lTs.watched || 0, cTs.watched || 0),
                locallib: Math.max(lTs.locallib || 0, cTs.locallib || 0),
                mylist: Math.max(lTs.mylist || 0, cTs.mylist || 0)
            };
            merged.byProfile[pid] = ls;
        });
        merged._profilesTs = Math.max(local._profilesTs || 0, cloud._profilesTs || 0);
        /* Duplicate-primary cleanup (2026-10-26): drop empty
           same-name duplicates, keep exactly one primary. */
        this._normalizeProfiles(merged);
        return merged;
    },

    /* ---------- Push only (debounced, after local writes) ----------
       Merge-first (2026-10-26 fix): fetch the cloud doc, merge,
       then put the merged doc. A blind whole-doc replace used to
       clobber changes the other device had pushed since this
       device last pulled. If the fetch fails (network, rules),
       the push is SKIPPED with dirty left set — a retry on the
       next write or boot is strictly safer than a clobber. A
       missing cloud doc (first push) just puts the local doc. */
    pushOnly(opts) {
        return this._enqueue('push', o => this._pushOnlyInner(o), opts);
    },

    async _pushOnlyInner(opts) {
        if (!this._ready()) return { status: 'skipped' };
        if (!this._dirty && this._bootDone) return { status: 'clean' };
        const auth = this._auth();
        const token = await this._token();
        if (!token) return { status: 'no-token' };
        try {
            /* Bounded precondition retry: on conflict, re-fetch,
               re-collect (fresh local), re-merge, retry. Fetch
               error aborts with NO patch (dirty stays set). */
            for (let attempt = 0; attempt < 3; attempt++) {
                const meta = await this._getCloudMeta(auth.uid, token);
                const genAtCollect = this._gen;
                const collectAt = Date.now();
                const local = this.collectLocal();
                if (this._normalizeProfiles(local)) this.applyDoc(local);
                let toPut = local;
                if (meta.doc) {
                    this._normalizeProfiles(meta.doc);
                    toPut = this.mergeDocs(local, meta.doc);
                }
                try {
                    await this._putCloud(auth.uid, token, toPut, Object.assign({}, opts, {
                        updateTime: meta.updateTime || undefined,
                        expectAbsent: !meta.doc
                    }));
                } catch (e) {
                    if (e && e.precondition && attempt < 2) { await this._sleep(300 * (attempt + 1)); continue; }
                    throw e;
                }
                /* Apply merged doc only if no newer local write
                   landed during GET/PATCH; otherwise the queued
                   follow-up re-merges and applies, so the newer
                   write is never overwritten by this snapshot. */
                if (this._gen === genAtCollect
                    && JSON.stringify(toPut) !== JSON.stringify(local)) this.applyDoc(toPut);
                this._afterPush(toPut, collectAt);
                this._finishRun(genAtCollect, opts);
                this.lastError = '';
                this._setLast('synced', 'Cloud copy updated');
                return { status: 'pushed' };
            }
            throw new Error('Cloud sync kept conflicting with another device. Your local data is untouched and will retry.');
        } catch (e) {
            this.lastError = (e && e.message) || 'Sync failed';
            this._setLast('error', this.lastError);
            return { status: 'error', message: this.lastError };
        }
    },

    /* ---------- Full sync: pull / push / merge ---------- */
    syncNow(opts) {
        return this._enqueue('sync', o => this._syncNowInner(o), opts);
    },

    async _syncNowInner(opts) {
        if (!this._ready()) {
            const a = this._auth();
            if (a && a.isGuest) return { status: 'guest', message: 'Guest mode does not sync — sign in to sync.' };
            return { status: 'not-ready', message: 'Sign in first, then sync.' };
        }
        const auth = this._auth();
        const token = await this._token();
        if (!token) return { status: 'no-token', message: 'Could not get a fresh sign-in token. Try signing in again.' };
        try {
            for (let attempt = 0; attempt < 3; attempt++) {
                const meta = await this._getCloudMeta(auth.uid, token);
                const cloud = meta.doc;
                const genAtCollect = this._gen;
                const collectAt = Date.now();
                const local = this.collectLocal();
                if (this._normalizeProfiles(local)) this.applyDoc(local);
                const localHasProfiles = (local.profiles || []).length > 0;
                let cloudCleaned = false;
                if (cloud) cloudCleaned = this._normalizeProfiles(cloud);
                const putOpts = {
                    updateTime: meta.updateTime || undefined,
                    expectAbsent: !cloud
                };
                try {
                    if (!cloud) {
                        if (!localHasProfiles) {
                            this._setLast('empty', 'Nothing to sync yet');
                            return { status: 'empty', message: 'Nothing to sync yet — create a profile first.' };
                        }
                        await this._putCloud(auth.uid, token, local, putOpts);
                        this._afterPush(local, collectAt);
                        this._finishRun(genAtCollect, {});
                        this.lastError = '';
                        this._setLast('synced', 'First cloud copy created');
                        return { status: 'pushed', message: 'First cloud copy created.' };
                    }
                    if (!localHasProfiles) {
                        if (this._gen !== genAtCollect) continue;
                        this.applyDoc(cloud);
                        if (cloudCleaned) {
                            try { await this._putCloud(auth.uid, token, this.collectLocal(), putOpts); }
                            catch (e) { if (e && e.precondition) throw e; }
                        }
                        this._finishRun(genAtCollect, {});
                        this.lastError = '';
                        this._setLast('synced', 'Downloaded from cloud');
                        return { status: 'pulled', message: 'Your profiles and data were downloaded from the cloud.', pulled: true };
                    }
                    const merged = this.mergeDocs(local, cloud);
                    const localChanged = JSON.stringify(merged) !== JSON.stringify(local);
                    const cloudChanged = JSON.stringify(merged) !== JSON.stringify(cloud);
                    if (cloudChanged) { await this._putCloud(auth.uid, token, merged, putOpts); this._afterPush(merged, collectAt); }
                    if (localChanged && this._gen === genAtCollect) this.applyDoc(merged);
                    this._finishRun(genAtCollect, {});
                    this.lastError = '';
                    this._setLast('synced', localChanged || cloudChanged ? 'Merged and synced' : 'Already in sync');
                    return { status: 'merged', message: (localChanged || cloudChanged) ? 'Merged this device with the cloud.' : 'Already in sync.' };
                } catch (e) {
                    if (e && e.precondition && attempt < 2) { await this._sleep(300 * (attempt + 1)); continue; }
                    throw e;
                }
            }
            throw new Error('Cloud sync kept conflicting with another device. Your local data is untouched and will retry.');
        } catch (e) {
            this.lastError = (e && e.message) || 'Sync failed';
            this._setLast('error', this.lastError);
            return { status: 'error', message: this.lastError };
        }
    },

    /* Boot sync: runs once per session, before the profile picker /
       shell decision (app.js awaits it with a timeout). Never
       throws — a failure just leaves local data untouched. */
    bootSync() {
        if (this._bootPromise) return this._bootPromise;
        this._bootPromise = (async () => {
            try {
                if (!this._ready()) return { status: 'skipped' };
                const r = await this.syncNow({});
                this._bootDone = true;
                return r;
            } catch (e) {
                this._bootDone = true;
                return { status: 'error', message: (e && e.message) || 'Sync failed' };
            }
        })();
        return this._bootPromise;
    }
};
if (typeof window !== 'undefined') window.Sync = Sync;
