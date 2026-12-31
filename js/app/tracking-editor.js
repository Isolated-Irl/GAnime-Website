// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Tracking editor (Fix 5) ----------
       Design adopted from the reference Tracker Tool popup (his
       ruling: take the design as-is, edits on request), skinned
       to GAnime and wired to REAL pushes only: AniList saves
       progress/status/score/dates/notes via its API; Simkl
       saves watched history; MAL saves status/episodes via the
       relay (scrobbling live since 2026-10-28).
       Save stays disabled until something is actually dirty,
       and every service reports its own result. */
    _teDraft: null,

    openTrackingEditor(titleId) {
        const t = this.titleById(titleId || this.currentTitleId);
        if (!t) return;
        const total = this.episodeTotal(t);
        const localCount = ((Storage.getWatched()[t.id] || {}).eps || []).length;
        /* AniList fields read AniList's own list only: the displayed
           slot may hold another provider's list (e.g. the Simkl
           tab), and loading that entry into AniList's fields mixed
           the two trackers. Simkl fields read Simkl's own cache. */
        let alEntry = null;
        if (this.trackingLists && this.trackingListsProvider === 'AniList') {
            Object.values(this.trackingLists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && e.media.id === t.id) alEntry = e;
            }));
        }
        let skEntry = null;
        const skCache = this.trackingCache && this.trackingCache['Simkl'];
        if (skCache && skCache.lists) {
            Object.values(skCache.lists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && (e.media.id === t.id || (t.anilistId && e.media.anilistId === t.anilistId))) skEntry = e;
            }));
        }
        const statusMap = { CURRENT: 'Watching', COMPLETED: 'Completed', PLANNING: 'Plan to Watch', PAUSED: 'On Hold', DROPPED: 'Dropped', REPEATING: 'Rewatching' };
        /* MAL entry: this session's MAL cache first (full entries,
           matched by AniList id or MAL id — MAL's own statuses
           have no Rewatching). The persisted TrackStore list
           upgrades the draft below when this session hasn't
           loaded MAL yet. */
        let malEntry = null;
        const malMem = this.trackingCache['MyAnimeList'];
        if (malMem && malMem.lists) {
            Object.values(malMem.lists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && (e.media.id === t.id || (t.malId && e.media.malId === t.malId))) malEntry = e;
            }));
        }
        const malStatusMap = { CURRENT: 'Watching', COMPLETED: 'Completed', PLANNING: 'Plan to Watch', PAUSED: 'On Hold', DROPPED: 'Dropped' };
        this._teDraft = {
            titleId: t.id, total,
            anilist: {
                status: alEntry ? (statusMap[alEntry.status] || 'Watching') : 'Watching',
                progress: alEntry ? (alEntry.progress || 0) : localCount,
                score: alEntry && alEntry.score ? alEntry.score : 0,
                start: '', finish: '', notes: '', dirty: false, touched: {}
            },
            /* Score seeds from Simkl's own entry (user_rating);
               memo/privacy aren't fetched, so they seed blank and
               are only sent when the user actually edits them. */
            simkl: { status: skEntry ? (statusMap[skEntry.status] || 'Watching') : 'Watching', origStatus: skEntry ? (statusMap[skEntry.status] || 'Watching') : null, statusTouched: false, progress: skEntry ? (skEntry.progress || 0) : localCount, origProgress: skEntry ? (skEntry.progress || 0) : null, score: skEntry ? (skEntry.score || 0) : 0, memo: '', priv: false, dirty: false, touched: {} },
            mal: {
                status: malEntry ? (malStatusMap[malEntry.status] || 'Watching') : 'Watching',
                progress: malEntry ? (malEntry.progress || 0) : localCount,
                /* Phase 7: MAL scores finally ride along — the
                   list entry already carries list_status.score. */
                score: malEntry ? (malEntry.score || 0) : 0,
                dirty: false, touched: {}
            },
            results: {}
        };
        this.renderTrackingEditor();
        /* Tracker layer Phase 1: no session cache for MAL yet —
           upgrade the MAL card from the persisted TrackStore list
           when it lands. Never overwrites an edit the user already
           made, and never reopens a closed editor. */
        if (!malEntry && typeof TrackStore !== 'undefined') {
            const pid = Storage.getActiveProfileId();
            TrackStore.getList('MyAnimeList', pid).then(stored => {
                const d = this._teDraft;
                if (!stored || !d || d.titleId !== t.id || d.mal.dirty) return;
                let found = null;
                Object.values(stored.lists).forEach(g => (g.entries || []).forEach(e => {
                    if ((e.anilistId && ('a' + e.anilistId) === t.id) || (t.malId && e.malId === t.malId)) found = e;
                }));
                if (found) {
                    d.mal.status = malStatusMap[found.status] || 'Watching';
                    d.mal.progress = found.progress || 0;
                    d.mal.score = found.score || 0;
                    this.renderTrackingEditor();
                }
            }).catch(() => {});
        }
    },

    _teDirtyCount() {
        const d = this._teDraft;
        if (!d) return 0;
        return (d.anilist.dirty ? 1 : 0) + (d.simkl.dirty ? 1 : 0) + (d.mal.dirty ? 1 : 0);
    },

    _teSyncFooter() {
        const n = this._teDirtyCount();
        const btn = document.getElementById('teSaveBtn');
        if (btn) btn.disabled = !n;
    },

    _teSet(service, field, value) {
        const d = this._teDraft;
        if (!d) return;
        d[service][field] = value;
        d[service].dirty = true;
        /* Dirty-field tracking: teSave sends only fields the
           user actually touched, so a seeded 0/blank can never
           wipe a real tracker value on a progress-only save. */
        if (!d[service].touched) d[service].touched = {};
        d[service].touched[field] = true;
        if (service === 'simkl' && field === 'status') d.simkl.statusTouched = true;
        this._teSyncFooter();
    },

    renderTrackingEditor() {
        const d = this._teDraft;
        if (!d) return;
        const t = this.titleById(d.titleId);
        if (!t) return;
        const alConn = Storage.getAnilistConn();
        const skConn = Storage.getSimklConn();
        const malConn = Storage.getMalConn();
        const alOk = !!(alConn && alConn.accessToken);
        const skOk = !!(skConn && skConn.accessToken);
        const malOk = !!(malConn && malConn.accessToken);
        const statuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const statusOpts = sel => statuses.map(s => `<option value="${s}" ${sel === s ? 'selected' : ''}>${s}</option>`).join('');
        const malStatuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped'];
        const malOpts = sel => malStatuses.map(s => `<option value="${s}" ${sel === s ? 'selected' : ''}>${s}</option>`).join('');
        const resLine = key => d.results[key] ? `<div class="te-result ${d.results[key].ok ? 'ok' : 'err'}">${this._escEp(d.results[key].msg)}</div>` : '';
        /* Simkl Phase 3: a plain-mark failure from earlier
           shows here too, with its reason and a Retry — the
           editor is where he looks when a title won't sync. */
        const pendingNote = key => {
            const prov = key === 'simkl' ? 'Simkl' : key === 'mal' ? 'MyAnimeList' : 'AniList';
            const p = (typeof Tracker !== 'undefined' && Tracker._outboxReasons) ? Tracker._outboxReasons[prov] : null;
            if (!p || p.titleId !== d.titleId) return '';
            return `<div class="te-result err">Unsynced change — ${this._escEp((p.reason || 'Sync failed').slice(0, 120))} <button class="btn-mini" onclick="Tracker.retryOutbox().then(() => App.renderTrackingEditor())">Retry</button></div>`;
        };
        const epRow = (svc, val) => `
            <div class="te-row">
                <span class="te-label">Watched Episodes</span>
                <span class="te-stepper">
                    <button class="btn-mini" onclick="App._teSet('${svc}','progress', Math.max(0, App._teDraft.${svc}.progress - 1)); App.renderTrackingEditor()">−</button>
                    <b id="te-${svc}-count">${val} / ${d.total || '?'}</b>
                    <button class="btn-mini" onclick="App._teSet('${svc}','progress', Math.min(App._teDraft.total || 9999, App._teDraft.${svc}.progress + 1)); App.renderTrackingEditor()">+</button>
                </span>
            </div>
            <input type="range" class="setting-range te-range" min="0" max="${d.total || 100}" value="${val}"
                oninput="App._teSet('${svc}','progress', parseInt(this.value, 10)); document.getElementById('te-${svc}-count').textContent = this.value + ' / ${d.total || '?'}'">`;
        this.openModal(`
            <div class="te-head">
                ${this._safeImgUrl(t.poster) ? `<img class="te-poster" src="${this._safeImgUrl(t.poster)}" alt="">` : ''}
                <div class="te-head-text">
                    <div class="te-chiprow"><span class="te-tool-chip">Tracker Tool</span><span class="te-score">★ ${t.score}</span></div>
                    <h3 class="modal-title" style="margin:4px 0 0">${this._escEp(t.title)}</h3>
                </div>
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand al">AL</span>
                    <span class="te-name">AniList</span>
                    <span class="te-conn">${alOk ? '@' + this.esc(alConn.user ? alConn.user.name : '') : 'Not Connected'}</span>
                    ${t.anilistId ? `<button class="btn-mini" onclick="window.open('https://anilist.co/anime/${this._sid(t.anilistId)}', '_blank')">Open ↗</button>` : ''}
                    ${alOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectAnilistOneClick()">Connect</button>'}
                </div>
                ${alOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('anilist','status', this.value)">${statusOpts(d.anilist.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (AniList scale 0–10.0) · <b id="te-al-score">${(d.anilist.score ?? '—')}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="0.1" value="${d.anilist.score}"
                            oninput="App._teSet('anilist','score', parseFloat(this.value)); document.getElementById('te-al-score').textContent = this.value">
                    </div>
                </div>
                ${epRow('anilist', d.anilist.progress)}
                <details class="te-adv">
                    <summary>Advanced Options</summary>
                    <div class="te-grid">
                        <div><div class="te-label">Start Date</div><input type="date" class="app-input" value="${d.anilist.start}" onchange="App._teSet('anilist','start', this.value)"></div>
                        <div><div class="te-label">Finish Date</div><input type="date" class="app-input" value="${d.anilist.finish}" onchange="App._teSet('anilist','finish', this.value)"></div>
                    </div>
                    <div class="te-label" style="margin-top:10px">Personal Notes</div>
                    <input type="text" class="app-input" placeholder="Add personal notes or impressions…" value="${this._escEp(d.anilist.notes)}" onchange="App._teSet('anilist','notes', this.value)">
                </details>` : ''}
                ${resLine('anilist')}${pendingNote('anilist')}
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand mal">MAL</span>
                    <span class="te-name">MyAnimeList</span>
                    <span class="te-conn">${malConn && malConn.user ? '@' + this.esc(malConn.user.name) : (malConn && malConn.accessToken ? 'Connected' : 'Not Connected')}</span>
                    ${t.malId ? `<button class="btn-mini" onclick="window.open('https://myanimelist.net/anime/${this._sid(t.malId)}', '_blank')">Open ↗</button>` : ''}
                    ${malOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectMalOneClick()">Connect</button>'}
                </div>
                ${malOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('mal','status', this.value)">${malOpts(d.mal.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (MAL scale 1–10) · <b id="te-mal-score">${d.mal.score || '—'}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="1" value="${d.mal.score}"
                            oninput="App._teSet('mal','score', parseInt(this.value, 10)); document.getElementById('te-mal-score').textContent = this.value === '0' ? '—' : this.value">
                    </div>
                </div>
                ${epRow('mal', d.mal.progress)}
                <div class="te-note">Status, watched episodes and score are pushed to MAL from this editor in one call (0 = leave your MAL score unchanged).</div>` : ''}
                ${resLine('mal')}${pendingNote('mal')}
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand sk">SK</span>
                    <span class="te-name">Simkl</span>
                    <span class="te-conn">${skOk ? 'Connected' : 'Not Connected'}</span>
                    <button class="btn-mini" onclick="window.open('https://simkl.com/', '_blank')">Open ↗</button>
                    ${skOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectSimklOneClick()">Connect</button>'}
                </div>
                ${skOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('simkl','status', this.value)">${statusOpts(d.simkl.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (Simkl scale 1–10) · <b id="te-sk-score">${d.simkl.score || '—'}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="1" value="${d.simkl.score}"
                            oninput="App._teSet('simkl','score', parseInt(this.value, 10)); document.getElementById('te-sk-score').textContent = this.value">
                    </div>
                </div>
                ${epRow('simkl', d.simkl.progress)}
                <div class="te-label" style="margin-top:10px">Simkl Memo <span class="te-count">${(d.simkl.memo || '').length}/140</span></div>
                <input type="text" class="app-input" maxlength="140" placeholder="Memo note (max 140 chars)…" value="${this._escEp(d.simkl.memo)}" onchange="App._teSet('simkl','memo', this.value)">
                <div class="te-row" style="margin-top:10px">
                    <span class="te-label">🔒 Private Entry on Simkl</span>
                    <label class="switch"><input type="checkbox" ${d.simkl.priv ? 'checked' : ''} onchange="App._teSet('simkl','priv', this.checked)"><span class="switch-track"></span></label>
                </div>
                <div class="te-note">Watched episodes, status, score and memo (with its privacy) are pushed to Simkl from this editor — only fields you change are sent (score 0 leaves your Simkl rating unchanged).</div>` : ''}
                ${resLine('simkl')}${pendingNote('simkl')}
            </div>
            <div class="te-footer">
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
                <button class="btn-primary" id="teSaveBtn" ${this._teDirtyCount() ? '' : 'disabled'} onclick="App.teSave()">Save Progress</button>
            </div>
        `);
    },

    async teSave() {
        const d = this._teDraft;
        if (!d) return;
        const t = this.titleById(d.titleId);
        if (!t) return;
        const btn = document.getElementById('teSaveBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
        const fuzzy = v => {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
            return m ? { year: +m[1], month: +m[2], day: +m[3] } : null;
        };
        const apiStatus = { 'Watching': 'CURRENT', 'Completed': 'COMPLETED', 'Plan to Watch': 'PLANNING', 'On Hold': 'PAUSED', 'Dropped': 'DROPPED', 'Rewatching': 'REPEATING' };
        if (d.anilist.dirty) {
            const conn = Storage.getAnilistConn();
            if (conn && conn.accessToken && t.anilistId) {
                try {
                    const token = await this.anilistAccessToken();
                    /* Only touched fields ride along: an untouched
                       score slider (seeded 0 when no entry was
                       loaded) must never send scoreRaw:0 and wipe
                       the real AniList score. Explicitly setting
                       the slider to 0 still sends 0 = clear. */
                    const alTouched = d.anilist.touched || {};
                    await AniList.saveProgress(token, t.anilistId, d.anilist.progress, apiStatus[d.anilist.status] || 'CURRENT', {
                        score: alTouched.score ? d.anilist.score : null,
                        notes: alTouched.notes ? d.anilist.notes : null,
                        startedAt: alTouched.start ? fuzzy(d.anilist.start) : null,
                        completedAt: alTouched.finish ? fuzzy(d.anilist.finish) : null
                    });
                    /* Hole-preserving local write: fill 1..progress
                       but keep deliberate marks above it instead of
                       rewriting watched as a flat range. */
                    const epsSet = new Set(((Storage.getWatched()[t.id] || {}).eps || []).filter(n => n > d.anilist.progress));
                    for (let n = 1; n <= d.anilist.progress; n++) epsSet.add(n);
                    const localOk = Storage.setWatchedEps(t.id, [...epsSet].sort((a, b) => a - b), this.titleMeta(t)) !== false;
                    d.results.anilist = { ok: true, msg: localOk ? 'AniList — saved ✓' : 'AniList — saved ✓ (local cache write failed)' };
                    d.anilist.dirty = false;
                    /* Phase 5: the confirmed save updates the cached
                       entry + visible card right now (the timestamp
                       invalidation below still forces a fresh fetch
                       next time — instant UI now, verified data
                       later). The editor can't use the full
                       setProgress funnel: its saves are
                       per-provider (with score/notes/dates here),
                       so it shares only the apply step. */
                    Tracker.applyLocal('AniList', t, d.anilist.progress, apiStatus[d.anilist.status] || 'CURRENT');
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.anilist = { ok: false, msg: 'AniList — ' + ((e && e.message) || 'save failed') };
                }
            } else {
                d.results.anilist = { ok: false, msg: 'AniList — not connected' };
            }
        }
        if (d.simkl.dirty) {
            const sk = Storage.getSimklConn();
            if (sk && sk.accessToken) {
                try {
                    /* Status rides the history call only when the
                       user actually changed it (touched the select,
                       or it differs from the cached entry): sending
                       the fallback 'Watching' on an episodes-only
                       save would wrongly flip a Completed show. */
                    const skTouched = d.simkl.touched || {};
                    /* Score/memo/privacy ride the same history call
                       (rating + memo{is_private}) — but only when
                       touched, so seeded blanks never overwrite.
                       Memo needs a status to attach to, so a
                       memo/rating-only save carries the current
                       status explicitly. Progress likewise only
                       sends when touched: a score-only edit must
                       not re-mark episodes. */
                    const skExtra = {};
                    if (skTouched.score && d.simkl.score > 0) skExtra.rating = d.simkl.score;
                    if (skTouched.memo || skTouched.priv) skExtra.memo = { text: d.simkl.memo || '', is_private: !!d.simkl.priv };
                    let statusToSend = (d.simkl.statusTouched || (d.simkl.origStatus && d.simkl.status !== d.simkl.origStatus)) ? d.simkl.status : null;
                    if (!statusToSend && (skExtra.memo || skExtra.rating)) statusToSend = d.simkl.origStatus || d.simkl.status;
                    const progressToSend = skTouched.progress ? d.simkl.progress : 0;
                    /* Explicit editor lowering: history-add can
                       only add episodes, so a lower count must
                       REMOVE the range above it or Simkl keeps
                       the old progress while we report saved. */
                    if (skTouched.progress && d.simkl.origProgress != null && d.simkl.progress < d.simkl.origProgress) {
                        await this._simklCall(sk, tok => Trackers.simklRemoveProgress(sk.clientId, tok, t, d.simkl.progress + 1, d.simkl.origProgress));
                        if (statusToSend || skExtra.rating || skExtra.memo) {
                            await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, 0, statusToSend, skExtra));
                        }
                    } else {
                        await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, progressToSend, statusToSend, skExtra));
                    }
                    d.results.simkl = { ok: true, msg: 'Simkl — saved ✓' };
                    d.simkl.dirty = false;
                    /* Phase 5: same instant apply as AniList above
                       (status only when actually changed — an
                       episodes-only save must not flip a Completed
                       show to Watching, same rule as the push). */
                    Tracker.applyLocal('Simkl', t, d.simkl.progress, statusToSend ? (apiStatus[d.simkl.status] || 'CURRENT') : null);
                    /* Same invalidation the AniList and MAL blocks
                       already do: without it, even a tab switch
                       within 60 s kept showing the old progress. */
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.simkl = { ok: false, msg: 'Simkl — ' + ((e && e.message) || 'save failed') };
                }
            } else {
                d.results.simkl = { ok: false, msg: 'Simkl — not connected' };
            }
        }
        if (d.mal.dirty) {
            const ml = Storage.getMalConn();
            if (ml && ml.accessToken && t.malId) {
                try {
                    const malApiStatus = { 'Watching': 'watching', 'Completed': 'completed', 'Plan to Watch': 'plan_to_watch', 'On Hold': 'on_hold', 'Dropped': 'dropped' };
                    /* Phase 7: score rides the SAME update call
                       (MAL's update is partial — a 0 slider means
                       "don't touch my score", so it is omitted,
                       never sent as a wipe). Needs relay v7 to
                       actually forward it; older relays ignore
                       the extra field harmlessly. */
                    const malBody = { access_token: ml.accessToken, anime_id: t.malId, status: malApiStatus[d.mal.status] || 'watching', num_watched_episodes: d.mal.progress, ...((d.mal.touched && d.mal.touched.score && d.mal.score > 0) ? { score: d.mal.score } : {}) };
                    let r = await this._malRelayPost('/mal/update', malBody);
                    if (!r.ok && r.status === 401) {
                        const fresh = await this._malRefreshAccess(ml);
                        if (fresh) r = await this._malRelayPost('/mal/update', { ...malBody, access_token: fresh });
                    }
                    if (!r.ok) throw new Error((r.data && (r.data.error || r.data.message)) || 'save failed');
                    d.results.mal = { ok: true, msg: 'MAL — saved ✓' };
                    d.mal.dirty = false;
                    /* Phase 5: same instant apply as above. */
                    Tracker.applyLocal('MyAnimeList', t, d.mal.progress, apiStatus[d.mal.status] || 'CURRENT', d.mal.score > 0 ? d.mal.score : null);
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.mal = { ok: false, msg: 'MAL — ' + ((e && e.message) || 'save failed') };
                }
            } else if (!t.malId) {
                d.results.mal = { ok: false, msg: 'MAL — no MAL id for this title' };
            } else {
                d.results.mal = { ok: false, msg: 'MAL — not connected' };
            }
        }
        this.renderTrackingEditor();
        if (this.currentScreen === 'screen-details') this.renderDetails();
        if (this.currentScreen === 'screen-home') this.renderContinueWatching();
    },

});
