// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Details (Stage 4 bridge) ---------- */
    openDetails(id) {
        this.currentTitleId = id;
        const t = this.titleById(id);
        const detailsUi = { range: null, design: Storage.getEpDesign(), filterOpen: false, epData: null, epLoadingFor: null, titleLoading: true };
        this.detailsUi = detailsUi;
        if (t) this.loadEpisodeData(t);
        this.renderDetails();
        this.navigate('screen-details');
        /* Refresh/new-tab path: the title was a placeholder —
           fetch the real record and re-render in place. The
           screen/id guard stops a stale fetch repainting a
           screen the user has already left. A title seeded from
           Continue Watching / Local / a restored session carries
           no malId, so it heals the same way — otherwise MAL
           scrobbling silently skips it and the editor reports
           "no MAL id for this title". */
        const airPassed = t && t.nextRelease && new Date(t.nextRelease).getTime() <= Date.now();
        if (!t || t.isPlaceholder || !t.malId || airPassed || this._titleIsStale(t)) {
            this.ensureTitle(id, !!airPassed).then(full => {
                if (this.currentScreen !== 'screen-details' || this.detailsUi !== detailsUi) return;
                if (full && !full.isPlaceholder) this.loadEpisodeData(full);
                detailsUi.titleLoading = false;
                this.renderDetails();
            });
        }
    },

    /* ---------- Details: episodes section (spec v3) ----------
       Watching Progress card + range bar ([Filter][All] pinned,
       ranges scroll) + Filter sheet expanding downward with two
       stacked designs: Minimal (picture only + EP/date inside)
       and Detailed (big cards). Episode data (titles, stills,
       air dates, runtimes, overviews) syncs live from
       AniList/ani.zip per title and caches in Storage. */
    detailsUi: { range: null, design: 'minimal', filterOpen: false, epData: null, epLoadingFor: null },

    esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    /* Phase 5.13: ids interpolated into inline handlers / data
       attributes come from the cloud doc and trackers, so a crafted
       id was stored XSS on every device. Real ids are a<digits>,
       p<timestamp>, mal_<digits> — strip anything outside that
       charset so a quote can never break out of the handler. */
    _sid(v) { return String(v == null ? '' : v).replace(/[^A-Za-z0-9_-]/g, ''); },

    /* Privacy (2026-10-25 final): display-only masking for addon
       manifest URLs. Configured Torrentio/AIO URLs can embed a debrid
       key in the path, so a shared screenshot must not show it.
       Storage is untouched — only the Addons page display is masked. */
    maskAddonUrl(url) {
        return String(url || '').replace(/(https?:\/\/[^/]+\/)([^/]+)(\/manifest\.json)/i, '$1••••••••$3');
    },

    /* Progress sync (2026-10-25 final): Details used local watched
       only, while Continue Watching merged tracker progress, so a
       title could show EP 5 on Home and EP 1 on Details. This helper
       merges the same way, but respects the continueWatchingSource
       gate ('tracked' merges, 'cloud' does not) and the active
       tracker, instead of merging unconditionally. */
    getEffectiveWatchedEps(t) {
        if (!t) return [];
        const local = ((Storage.getWatched()[t.id] || {}).eps || []).slice();
        // Local unwatch wins: a title the user explicitly unwatched
        // here must not come back as watched from tracker progress
        // on refresh. The flag itself never syncs.
        try { if (Storage.getUnwatched()[t.id]) return local.slice().sort((a, b) => a - b); } catch (e) {}
        let trackerProg = 0;
        try {
            if ((Storage.getSettings().continueWatchingSource || 'tracked') === 'tracked' && this.trackingLists) {
                Object.values(this.trackingLists).forEach(g => (g.entries || []).forEach(e => {
                    if (e.media && (e.media.id === t.id || (t.anilistId && e.media.anilistId === t.anilistId))) {
                        trackerProg = Math.max(trackerProg, e.progress || 0);
                    }
                }));
            }
        } catch (e) {}
        /* Tracker layer Phase 7: the local SET is truth, the
           tracker count is only the highest episode. A deliberate
           hole (an episode below the local max that local lacks
           — a middle unmark) is never refilled by the tracker
           range: the range only extends ABOVE the local max
           (episodes watched elsewhere that local never had).
           So: effective = local ∪ {localMax+1 .. trackerProg}
           when the tracker is ahead, else exactly local. A
           middle unmark therefore stays visible as unmarked
           (documented behaviour — trackers store counts, not
           sets, so they can't represent the hole; the count
           itself is unchanged by a middle unmark). */
        const localMax = local.length ? Math.max.apply(null, local) : 0;
        const merged = new Set(local);
        for (let n = localMax + 1; n <= trackerProg; n++) merged.add(n);
        return Array.from(merged).sort((a, b) => a - b);
    },

    _escEp(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    /* Inspection fix (2026-10-25): image URLs from AniList / ani.zip are
       interpolated into src="..." and url('...'). Only https:// URLs without
       quotes or whitespace are rendered; anything else falls back to the
       gradient, so a quote in a URL can never break out of the attribute. */
    _safeImgUrl(u) {
        const s = String(u || '');
        return (/^https?:\/\//i.test(s) && !/[\'"\s]/.test(s)) ? s : '';
    },

    formatEpDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        if (!m) return iso ? String(iso).slice(0, 10) : '';
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return parseInt(m[3], 10) + ' ' + months[parseInt(m[2], 10) - 1] + ' ' + m[1];
    },

    /* Phase 3.7: ONE episode-total model everywhere.
       total = max(AniList announced total, ani.zip highest
       episode number, nextEpisode). The old code capped the
       ani.zip list at the announced total (hiding announced-
       later/upcoming episodes — the Black Clover bug) and
       three screens computed three different totals. */
    episodeTotal(t, epData) {
        if (!t) return 0;
        if (t.type === 'Movie') return 1;
        const data = epData || (this.detailsUi && this.currentTitleId === t.id ? this.detailsUi.epData : null) || [];
        const zipMax = data.reduce((m, e) => Math.max(m, (e && e.n) || 0), 0);
        return Math.max(t.eps || 0, t.total || 0, zipMax, t.nextEp || 0);
    },

    /* Unaired = future air date, or at/past nextEpisode while
       its air time is still ahead (a passed nextRelease means
       the title record is stale and the episode has aired). */
    isUpcomingEp(t, n, ep) {
        if (!t || !(n >= 1) || t.type === 'Movie') return false;
        const date = (ep && ep.date) || (n === t.nextEp && t.nextRelease ? String(t.nextRelease).slice(0, 10) : '');
        if (date) {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const d = new Date(date + 'T00:00:00');
            if (!isNaN(d) && d > today) return true;
            if (!isNaN(d) && d < today) return false;
        }
        if (t.nextEp && n >= t.nextEp) {
            const rel = t.nextRelease ? new Date(t.nextRelease).getTime() : 0;
            return !rel || rel > Date.now();
        }
        return false;
    },

    /* Full 1..total list: ani.zip metadata overlay, gaps and
       announced-but-unlisted episodes supplemented. */
    buildEpisodeList(t, rawEps) {
        const total = this.episodeTotal(t, rawEps);
        const byN = {};
        (rawEps || []).forEach(e => { if (e && e.n >= 1) byN[e.n] = e; });
        const out = [];
        for (let n = 1; n <= total; n++) {
            const e = byN[n] || { n, title: '', img: '', date: '', runtime: null, overview: '' };
            const date = e.date || (n === t.nextEp && t.nextRelease ? String(t.nextRelease).slice(0, 10) : '');
            out.push(Object.assign({}, e, {
                n, date,
                title: e.title || ('Episode ' + n),
                upcoming: this.isUpcomingEp(t, n, Object.assign({}, e, { date }))
            }));
        }
        return out;
    },

    /* Epdata cache policy: finished shows keep metadata for
       30 days; airing shows refresh hourly and always after
       the next air time passes. A cache shorter than the
       current total is a truncated legacy entry — stale. */
    epCacheFresh(cached, t, now) {
        if (!cached || !cached.eps || !cached.eps.length || !cached.fetchedAt) return false;
        now = now || Date.now();
        const cachedMax = cached.eps.reduce((m, e) => Math.max(m, (e && e.n) || 0), 0);
        if (cachedMax < this.episodeTotal(t, cached.eps)) return false;
        const rel = t && t.nextRelease ? new Date(t.nextRelease).getTime() : 0;
        if (rel && rel <= now && cached.fetchedAt < rel) return false;
        const finished = t && (t.status === 'FINISHED' || (!t.nextEp && (t.eps || cachedMax) > 0 && cachedMax >= (t.eps || 0)));
        const ttl = finished ? 30 * 24 * 3600000 : 3600000;
        return now - cached.fetchedAt < ttl;
    },

    async loadEpisodeData(t) {
        if (!t || !t.anilistId) return;
        const cached = Storage.getEpisodeData(t.anilistId);
        if (cached && cached.eps && cached.eps.length && !t.isPlaceholder) {
            /* SWR: serve the cached list instantly (rebuilt to
               the full total, so legacy truncated caches heal
               visually), refresh in background when stale. */
            if (this.currentTitleId === t.id) {
                this.detailsUi.epData = this.buildEpisodeList(t, cached.eps);
                if (this.currentScreen === 'screen-details') this.renderDetails();
            }
            if (this.epCacheFresh(cached, t)) return;
        }
        const detailsUi = this.detailsUi;
        if (detailsUi.epLoadingFor === t.id) return;
        detailsUi.epLoadingFor = t.id;
        try {
            const r = await fetch('https://api.ani.zip/mappings?anilist_id=' + t.anilistId, { signal: AbortSignal.timeout(12000) });
            if (!r.ok) throw new Error('Episode lookup failed');
            const j = await r.json();
            if (!j?.titles && !j?.episodes) throw new Error('Episode lookup returned no metadata');
            const zm = (j && j.mappings) || {};
            if (zm.kitsu_id || zm.imdb_id) {
                /* Item 9: ani.zip (keyed by AniList id) is
                   authoritative — a stale/legacy cache entry must
                   never win over it. Cache v2 carries fetchedAt +
                   completeness so resolveAddonIds can expire it. */
                const idCache = Storage.getIdMap();
                const prevEntry = idCache[t.anilistId] || {};
                const prevFresh = prevEntry.fetchedAt && (Date.now() - prevEntry.fetchedAt < 30 * 24 * 3600000);
                const zep1 = j && j.episodes && j.episodes['1'];
                const zKitsu = (zm.kitsu_id && /^\d+$/.test(String(zm.kitsu_id))) ? String(zm.kitsu_id) : null;
                const zImdb = (zm.imdb_id && /^tt\d+$/.test(zm.imdb_id)) ? zm.imdb_id : null;
                const zSeason = (zep1 && Number.isInteger(zep1.seasonNumber) && zep1.seasonNumber > 0) ? zep1.seasonNumber : null;
                const entry = {
                    imdb: zImdb || (prevFresh && /^tt\d+$/.test(prevEntry.imdb || '') ? prevEntry.imdb : null),
                    kitsu: zKitsu || (prevFresh && /^\d+$/.test(String(prevEntry.kitsu || '')) ? String(prevEntry.kitsu) : null),
                    season: zSeason !== null ? zSeason : (prevFresh && Number.isInteger(prevEntry.season) ? prevEntry.season : null),
                    epOffset: (zep1 && Number.isInteger(zep1.absoluteEpisodeNumber) && zep1.absoluteEpisodeNumber > 1)
                        ? zep1.absoluteEpisodeNumber - 1
                        : (prevFresh && Number.isInteger(prevEntry.epOffset) && prevEntry.epOffset > 0 ? prevEntry.epOffset : 0),
                    fetchedAt: Date.now(),
                    source: 'ani.zip'
                };
                entry.complete = !!(entry.kitsu && (entry.season !== null || t.type === 'Movie'));
                idCache[t.anilistId] = entry;
                Storage.saveIdMap(idCache);
            }
            const raw = (j && j.episodes) || {};
            let eps = Object.keys(raw).filter(k => /^\d+$/.test(k)).map(k => {
                const e = raw[k] || {};
                return {
                    n: (typeof e.episodeNumber === 'number') ? e.episodeNumber : parseInt(k, 10),
                    title: (e.title && (e.title.en || e.title.ja)) || '',
                    img: e.image || '',
                    date: e.airDate || '',
                    runtime: e.runtime || null,
                    overview: e.overview || ''
                };
            }).filter(e => e.n >= 1).sort((a, b) => a.n - b.n);
            /* Cold-boot heal: if AniList was rate-limited, this
               title may still be a "Loading…" placeholder — but
               ani.zip (a different host, still answering) just
               returned the real title, images and episode count. */
            const cur = this.titleCache[t.id] || t;
            if (cur.isPlaceholder || !cur.cover || cur.title === 'Loading…') {
                const zTitles = (j && j.titles) || {};
                const zImages = (j && Array.isArray(j.images)) ? j.images : [];
                const fanart = (zImages.find(im => im.coverType === 'Fanart' || im.coverType === 'Banner') || {}).url || (eps[0] && eps[0].img) || '';
                const poster = (zImages.find(im => im.coverType === 'Poster') || {}).url || '';
                this.cacheTitles([Object.assign({}, cur, {
                    id: t.id, anilistId: t.anilistId, malId: cur.malId || zm.mal_id || null,
                    title: (cur.title && cur.title !== 'Loading…') ? cur.title : (zTitles.en || zTitles['x-jat'] || zTitles.ja || 'Anime #' + t.anilistId),
                    poster: cur.poster || poster || fanart,
                    cover: cur.cover || fanart || poster,
                    eps: cur.eps || (j && j.episodeCount) || eps.length || 0,
                    isPlaceholder: false
                })]);
            }
            const finalT = this.titleById(t.id) || t;
            const full = this.buildEpisodeList(finalT, eps);
            /* Never cache empty/failed/truncated: only a real
               ani.zip payload, stored as the FULL list. */
            if (eps.length && full.length) Storage.saveEpisodeData(t.anilistId, {
                eps: full, fetchedAt: Date.now(),
                total: this.episodeTotal(finalT, eps),
                nextEp: finalT.nextEp || null, nextRelease: finalT.nextRelease || null,
                status: finalT.status || null
            });
            if (this.detailsUi === detailsUi && full.length) detailsUi.epData = full;
        } catch (e) { /* AniList metadata can still render without episode details. */ }
        finally {
            detailsUi.epLoadingFor = null;
            if (this.detailsUi === detailsUi && this.currentScreen === 'screen-details') this.renderDetails();
        }
    },

    episodeChunkSize(total) {
        if (total > 300) return 100;
        if (total > 96) return 24;
        return 12;
    },

    episodeRanges(total) {
        const chunk = this.episodeChunkSize(total);
        const out = [];
        for (let s = 1; s <= total; s += chunk) {
            const e = Math.min(s + chunk - 1, total);
            out.push({ from: s, to: e, count: e - s + 1, label: s + ' - ' + e });
        }
        return out;
    },

    epDataFor(n) {
        const data = this.detailsUi.epData || [];
        return data.find(e => e.n === n) || null;
    },

    setEpRange(from) { this.detailsUi.range = from; this.renderDetails(); },
    toggleEpFilter() { this.detailsUi.filterOpen = !this.detailsUi.filterOpen; this.renderDetails(); },
    setEpDesign(design) {
        this.detailsUi.design = design;
        this.detailsUi.filterOpen = false;
        Storage.saveEpDesign(design);
        this.renderDetails();
    },
    toggleWatchedEp(titleId, n) {
        const t = this.titleById(titleId);
        if (!t) return;
        /* Unmarking must work on tracker-sourced progress too: the
           eye used to toggle local only, but the display merges
           tracker progress — so a tracker-sourced episode could
           never be unmarked (tapping it just re-added it locally,
           or the tracker merge put it straight back). Seed local
           from the merged list first. Every progress change now
           flows through Tracker.setProgress (local write,
           optimistic cache update, pending intent, re-render,
           push) — trackers store progress as a count, not a set,
           so unmarking a middle episode still refills from the
           count on the next fetch; top-down unmarks and
           clear-all are the ones that stick. */
        const effective = this.getEffectiveWatchedEps(t);
        const isWatched = effective.includes(n);
        const nextEps = isWatched ? effective.filter(x => x !== n) : effective.concat(n).sort((a, b) => a - b);
        const newProg = nextEps.length ? Math.max.apply(null, nextEps) : 0;
        Tracker.setProgress(t, newProg, undefined, { epsSet: nextEps, explicit: isWatched });
    },

    /* Add-only mark for the player auto-mark (Phase 1.1): the
       player used to check LOCAL watched, then call the toggle
       above, which acts on EFFECTIVE (local ∪ tracker) watched —
       so an episode counted on a tracker but not locally got
       UNMARKED at 85% and the lower count pushed everywhere.
       This path can only add: already-effective episodes are a
       no-op. Explicit unmark stays on toggleWatchedEp (eye tap).
       Returns true only when a new mark was written. */
    markWatchedEp(titleId, n) {
        const t = this.titleById(titleId);
        if (!t || !(n >= 1)) return false;
        const effective = this.getEffectiveWatchedEps(t);
        if (effective.includes(n)) return false;
        const nextEps = effective.concat(n).sort((a, b) => a - b);
        const newProg = Math.max.apply(null, nextEps);
        Tracker.setProgress(t, newProg, undefined, { epsSet: nextEps });
        return true;
    },

    wavePathD() {
        let d = 'M0 7 Q 18 1, 37 7';
        for (let x = 75; x <= 600; x += 37.5) d += ' T ' + x + ' 7';
        return d;
    },

    episodesSectionHtml(t) {
        const ui = this.detailsUi;
        const epData = ui.epData;
        const lastKnown = (epData || []).reduce((max, episode) => Math.max(max, episode.n || 0), 0);
        const total = this.episodeTotal(t, epData);
        if (!total) {
            return `<div class="section-label">EPISODES</div>
                <p class="text-secondary">${ui.epLoadingFor ? 'Fetching episode details…' : 'Episode information is unavailable.'}</p>
                ${ui.epLoadingFor ? '' : '<button class="btn-secondary" onclick="App.openDetails(App.currentTitleId)">Retry episodes</button>'}`;
        }
        if (ui.range === null) ui.range = total > 48 ? 1 : 'all';
        const ranges = this.episodeRanges(total);
        if (ui.range !== 'all' && !ranges.some(r => r.from === ui.range)) ui.range = 'all';
        const active = ui.range === 'all' ? { from: 1, to: total } : ranges.find(r => r.from === ui.range);
        const watchedEps = this.getEffectiveWatchedEps(t).filter(n => n <= total && !this.isUpcomingEp(t, n, this.epDataFor(n)));
        const savedEps = ((Storage.getLocalEntry(t.id) || {}).savedEps || []);
        const saveSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
        const pct = total ? Math.max(0, Math.min(100, Math.round(watchedEps.length / total * 100))) : 0;
        const wave = this.wavePathD();
        const nums = [];
        for (let n = active.from; n <= active.to; n++) nums.push(n);
        const fallbackArt = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 30%`
            : `background:linear-gradient(150deg, hsl(${t.hue} 55% 32%), hsl(${t.hue + 40} 60% 14%))`;
        const artFor = (ep) => (ep && this._safeImgUrl(ep.img))
            ? `background-image:url('${this._safeImgUrl(ep.img)}'); background-size:cover; background-position:center`
            : fallbackArt;

        /* Episode body per design — BOTH designs use the same
           View eye as the watched marker (his ask, 2026-10-22). */
        const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        let body = '';
        if (ui.design === 'details') {
            body = `<div class="ep-big-strip">` + nums.map(n => {
                const ep = this.epDataFor(n);
                const watched = watchedEps.includes(n);
                const upcoming = this.isUpcomingEp(t, n, ep);
                return `<div class="ep-big${upcoming ? ' ep-upcoming' : ''}" ${upcoming ? '' : `onclick="App.playTitle('${this._sid(t.id)}', ${n})"`}>
                    <div class="ep-big-still" style="${artFor(ep)}">
                        <div class="ep-big-shade"></div>
                        <button class="ep-save ${savedEps.includes(n) ? 'on' : ''}" title="${savedEps.includes(n) ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', ${n})">${saveSvg}</button>
                        ${upcoming ? '' : `<button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', ${n})">${eyeSvg}</button>`}
                        <div class="ep-big-body">
                            <span class="ep-chip">S1E${n}</span>${upcoming ? `<span class="ep-upcoming-badge">◷ Upcoming${ep && ep.date ? ' · ' + this.formatEpDate(ep.date) : ''}</span>` : ''}
                            <div class="ep-big-title">${ep && ep.title ? this._escEp(ep.title) : 'Episode ' + n}</div>
                            ${ep && ep.overview ? `<div class="ep-big-syn">${this._escEp(ep.overview)}</div>` : ''}
                            <div class="ep-big-foot"><span>${ep && ep.runtime ? ep.runtime + 'm' : (t.duration ? t.duration + 'm' : '')}</span><span>${ep ? this.formatEpDate(ep.date) : ''}</span></div>
                        </div>
                    </div>
                </div>`;
            }).join('') + `</div>`;
        } else {
            body = `<div class="ep-pic-grid">` + nums.map(n => {
                const ep = this.epDataFor(n);
                const watched = watchedEps.includes(n);
                const upcoming = this.isUpcomingEp(t, n, ep);
                return `<div class="ep-pic${upcoming ? ' ep-upcoming' : ''}" style="${artFor(ep)}" ${upcoming ? '' : `onclick="App.playTitle('${this._sid(t.id)}', ${n})"`}>
                    <button class="ep-save ${savedEps.includes(n) ? 'on' : ''}" title="${savedEps.includes(n) ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', ${n})">${saveSvg}</button>
                    ${upcoming ? '' : `<button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', ${n})">${eyeSvg}</button>`}
                    <span class="ep-badge">EP ${n}</span>
                    ${upcoming ? `<span class="ep-upcoming-badge">◷ Upcoming${ep && ep.date ? ' · ' + this.formatEpDate(ep.date) : ''}</span>` : (ep && ep.date ? `<span class="ep-date-badge">${this.formatEpDate(ep.date)}</span>` : '')}
                </div>`;
            }).join('') + `</div>`;
        }

        /* Filter menu (expands downward, compact original rows —
           the big stacked cards were reverted 2026-10-22: too big) */
        const previewEp = (epData && epData[0]) || null;
        const menuRow = (id, name, previewInner) => `
            <button class="ep-menu-row ${ui.design === id ? 'on' : ''}" onclick="App.setEpDesign('${this._sid(id)}')">
                <span class="ep-menu-prev" style="${artFor(previewEp)}">${previewInner}</span>
                <span class="ep-menu-name">${name}</span>
                ${ui.design === id ? '<span class="ep-menu-tick">✓</span>' : ''}
            </button>`;
        const sheet = ui.filterOpen ? `
            <div class="ep-menu">
                <div class="ep-menu-title">EPISODE DESIGN</div>
                ${menuRow('minimal', 'Minimal', '<span class="ep-menu-epb">EP 1</span>')}
                ${menuRow('details', 'Detailed', '<span class="ep-menu-ttl">Title…</span>')}
            </div>` : '';

        return `
            <div class="wp-card">
                <div class="wp-top"><span class="wp-lbl">Watching Progress</span><span class="wp-cnt">${watchedEps.length} / ${total}</span><button class="btn-mini" onclick="App.openTrackingEditor('${this._sid(t.id)}')">⚙ Tracking</button></div>
                <svg class="wp-wave" viewBox="0 0 600 14" preserveAspectRatio="none" aria-hidden="true">
                    <path d="${wave}" fill="none" stroke="var(--focus-bg)" stroke-width="5" stroke-linecap="round"/>
                    <path d="${wave}" pathLength="100" stroke-dasharray="${pct} 100" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>
                </svg>
            </div>
            <div class="section-label">EPISODES</div>
            <div class="ep-barwrap">
                <div class="ep-fixed">
                    <button class="ep-filter-btn ${ui.filterOpen ? 'open' : ''}" onclick="App.toggleEpFilter()">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2" fill="currentColor" stroke="none"/><circle cx="10" cy="17" r="2.2" fill="currentColor" stroke="none"/></svg>
                        Filter
                    </button>
                    <button class="ep-pill ${ui.range === 'all' ? 'on' : ''}" onclick="App.setEpRange('all')">All<span class="ep-pill-n">${total}</span></button>
                </div>
                <div class="ep-scroll">
                    ${ranges.map(r => `<button class="ep-pill ${ui.range === r.from ? 'on' : ''}" onclick="App.setEpRange(${r.from})">${r.label}<span class="ep-pill-n">${r.count}</span></button>`).join('')}
                </div>
            </div>
            ${sheet}
            ${body}
            ${ui.epLoadingFor ? '<p class="text-secondary" style="margin-top:14px">Fetching episode details…</p>' : ''}`;
    },

    /* Meta snapshot stored alongside Local/watched entries so
       Library + Continue Watching can render before the title
       is cached this session. */
    titleMeta(t) {
        return t ? {
            title: t.title, poster: t.poster || '', posterXL: t.posterXL || '', cover: t.cover || '',
            total: this.episodeTotal(t), announcedTotal: t.type==='Movie'?1:(Number(t.eps)||0), titleRomaji:t.titleRomaji||'',titleNative:t.titleNative||'', anilistId: t.anilistId || null, malId: t.malId || null,
            year: t.year || '', hue: t.hue || 210, type: t.type || 'TV',
            nextEp: t.nextEp || null, nextRelease: t.nextRelease || null
        } : null;
    },

    renderDetails() {
        const box = document.getElementById('screen-details');
        if (!box || !this.currentTitleId) return;
        const t = this.titleById(this.currentTitleId);
        if (t.isPlaceholder) {
            const loading = this.detailsUi.titleLoading || this.detailsUi.epLoadingFor;
            box.innerHTML = `<div class="screen-pad">
                <button class="btn-secondary" onclick="App.goBack()">Back</button>
                <p role="status">${loading ? 'Loading anime details…' : 'Could not load anime details.'}</p>
                ${loading ? '' : '<button class="btn-secondary" onclick="App.openDetails(App.currentTitleId)">Retry details</button>'}
            </div>`;
            return;
        }
        const detailsCover = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 22%`
            : `background:linear-gradient(160deg, hsl(${t.hue} 62% 36%), hsl(${t.hue + 50} 70% 13%) 75%)`;
        const statusLabel = t.status ? String(t.status).replace(/_/g, ' ') : '';
        const watchedEps = this.getEffectiveWatchedEps(t);
        /* Same fallback as the episodes section and the mark button
           below: a title object without an episode count (e.g. an
           airing tracker entry) must not collapse nextEp to 1 while
           the section correctly shows 4/8 from episode data. */
        const total = this.episodeTotal(t, this.detailsUi.epData);
        let nextEp = 1;
        while (nextEp <= total && (watchedEps.includes(nextEp) || this.isUpcomingEp(t, nextEp, this.epDataFor(nextEp)))) nextEp++;
        const nextUpcoming = nextEp <= total ? null
            : Array.from({ length: total }, (_, i) => i + 1).find(n => this.isUpcomingEp(t, n, this.epDataFor(n)));
        if (nextEp > total) nextEp = nextUpcoming || 1;
        // Mark-watched toggle label uses LOCAL watched (same source as
        // the toggle) so the button and the action never disagree.
        const localWatchedEps = ((Storage.getWatched()[t.id] || {}).eps || []);
        const markTotal = total;
        const airedEps = Array.from({ length: markTotal }, (_, i) => i + 1).filter(n => !this.isUpcomingEp(t, n, this.epDataFor(n)));
        const allWatchedLocal = airedEps.length > 0 && airedEps.every(n => localWatchedEps.includes(n));
        const libEntry = Storage.getLocalEntry(t.id);
        const libStatuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const lower = t.type === 'Movie' ? this.movieSectionHtml(t) : this.episodesSectionHtml(t);
        box.innerHTML = `
            <div class="details-hero" style="${detailsCover}">
                <button class="back-btn" onclick="App.goBack()">←</button>
                <div class="hero-content">
                    <div class="hero-chips">
                        <span class="hchip">★ ${t.score}</span>
                        <span class="hchip">${t.type}</span>
                        ${statusLabel ? `<span class="hchip">${statusLabel}</span>` : ''}
                        <span class="hchip">${t.year}</span>
                        ${t.studio ? `<span class="hchip">${this._escEp(t.studio)}</span>` : ''}
                    </div>
                    <div class="hero-title">${this.esc(t.title)}</div>
                    ${(t.titleRomaji && t.titleRomaji !== t.title) ? `<div class="hero-title-sub">${this._escEp(t.titleRomaji)}</div>` : ''}
                    ${(t.genres && t.genres.length) ? `<div class="hero-genres">${t.genres.map(g => `<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')}</div>` : ''}
                    <div class="hero-synopsis justified">${this.esc(t.synopsis)}</div>
                    <div class="hero-actions">
                        ${nextUpcoming ? `<button class="btn-play" disabled>◷ Ep ${nextUpcoming} upcoming${t.nextRelease ? ' · ' + this.formatEpDate(String(t.nextRelease).slice(0, 10)) : ''}</button>` : `<button class="btn-play" onclick="App.playTitle('${this._sid(t.id)}', ${nextEp})">${t.type === 'Movie' ? '▶ Play Movie' : '▶ Play Ep ' + nextEp}</button>`}
                        <div class="lib-wrap">
                            <button class="btn-ghost" onclick="App.toggleLibMenu(event)">${libEntry && libEntry.status ? '✓ ' + libEntry.status : 'Add to Library'} ▾</button>
                            <div class="lib-menu hidden" id="libMenu">
                                ${libStatuses.map(s => `<button class="lib-menu-row ${libEntry && libEntry.status === s ? 'active' : ''}" onclick="App.setLibraryStatus('${s}')">${s}</button>`).join('')}
                                ${libEntry && libEntry.status ? '<button class="lib-menu-row danger" onclick="App.setLibraryStatus(null)">Remove from Library</button>' : ''}
                            </div>
                        </div>
                        <button class="btn-ghost" onclick="App.markAllWatched()">${t.type === 'Movie' ? (localWatchedEps.includes(1) ? '✓ Watched' : 'Mark Watched') : (allWatchedLocal ? '✓ All Watched' : 'Mark All Watched')}</button>
                        ${t.trailerId ? `<button class="btn-ghost" onclick="App.openTrailer()">🎬 Trailer</button>` : ''}
                    </div>
                </div>
            </div>
            <div class="screen-pad">
                <button class="btn-secondary" onclick="App.collectionPicker(true)">Manage collections for this title</button>
            ${lower}
            </div>`;
        // Mobile inside layout v2 (2026-10-27): clean banner on top,
        // everything below it on dark. Desktop keeps everything
        // inside the hero, untouched.
        if (window.matchMedia('(max-width: 640px)').matches) {
            const hero = box.querySelector('.details-hero');
            const content = hero && hero.querySelector('.hero-content');
            const chips = content && content.querySelector('.hero-chips');
            const dTitle = content && content.querySelector('.hero-title');
            const sub = content && content.querySelector('.hero-title-sub');
            const genres = content && content.querySelector('.hero-genres');
            const syn = content && content.querySelector('.hero-synopsis');
            const acts = content && content.querySelector('.hero-actions');
            const play = acts && acts.querySelector('.btn-play');
            const mark = acts && acts.querySelector('button[onclick="App.markAllWatched()"]');
            const trailer = acts && acts.querySelector('button[onclick="App.openTrailer()"]');
            const libWrap = acts && acts.querySelector('.lib-wrap');
            if (hero && content && chips && dTitle && syn && acts) {
                const below = document.createElement('div');
                below.className = 'details-below';
                const divider = document.createElement('div');
                divider.className = 'details-divider';
                const aboutH = document.createElement('div');
                aboutH.className = 'details-about-h';
                aboutH.textContent = 'About this anime';
                below.append(chips, dTitle);
                if (sub) below.append(sub);
                if (genres) below.append(genres);
                below.append(divider, aboutH, syn);
                if (t.type !== 'Movie') {
                    const nextLine = document.createElement('div');
                    nextLine.className = 'details-next-ep';
                    nextLine.textContent = '◷ Episode ' + nextEp + ' · ' + (watchedEps.length ? 'Continue watching' : 'Start watching');
                    below.append(nextLine);
                }
                if (play) below.append(play);
                const row = document.createElement('div');
                row.className = 'details-btn-row';
                if (libWrap) {
                    // Icon-only library button: the picked status's logo,
                    // or a bookmark when the title is not in the library.
                    // Tapping it still opens the status menu, as before.
                    const libBtn = libWrap.querySelector('button');
                    const libStatus = libEntry && libEntry.status;
                    const bookmarkSVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>';
                    if (libBtn) libBtn.innerHTML = libStatus ? this.statusIconSVG(libStatus) : bookmarkSVG;
                    row.append(libWrap);
                }
                if (mark) {
                    // Icon-only tick: green while all watched, grey else.
                    mark.textContent = '✓';
                    mark.classList.toggle('is-watched', allWatchedLocal);
                    mark.title = allWatchedLocal ? 'All watched — tap to unwatch' : 'Mark watched';
                    row.append(mark);
                }
                if (trailer) { trailer.textContent = '🎬'; row.append(trailer); }
                below.append(row);
                hero.after(below);
                // Only the back button stays in the hero: clean banner.
                content.remove();
                // Full banner, never cut: swap the cropped background for
                // a real image fitted to mobile width. Gradient fallback
                // (no cover URL) keeps the old strip.
                const bg = hero.style.backgroundImage || '';
                const m = bg.match(/url\(['"]?(.*?)['"]?\)/);
                if (m && m[1]) {
                    const bannerImg = document.createElement('img');
                    bannerImg.className = 'details-banner-img';
                    bannerImg.src = m[1];
                    bannerImg.alt = '';
                    hero.style.backgroundImage = 'none';
                    hero.classList.add('has-banner-img');
                    hero.appendChild(bannerImg);
                }
            }
        }
    },

    toggleLibMenu(ev) {
        if (ev) ev.stopPropagation();
        const menu = document.getElementById('libMenu');
        if (!menu) return;
        const opening = menu.classList.contains('hidden');
        if (opening) {
            menu.classList.remove('hidden');
            const off = e => {
                if (!menu.contains(e.target)) { menu.classList.add('hidden'); document.removeEventListener('click', off); }
            };
            setTimeout(() => document.addEventListener('click', off), 0);
        } else {
            menu.classList.add('hidden');
        }
    },

    /* Add to Library writes to the LOCAL library (Fix 4c). */
    setLibraryStatus(status) {
        const t = this.titleById(this.currentTitleId);
        if (!t) return;
        Storage.setLocalStatus(t.id, status, this.titleMeta(t));
        const menu = document.getElementById('libMenu');
        if (menu) menu.classList.add('hidden');
        this.renderDetails();
        if (this.currentScreen === 'screen-library') this.renderLibrary();
    },

    markAllWatched() {
        const t = this.titleById(this.currentTitleId);
        if (!t) return;
        const total = this.episodeTotal(t, this.detailsUi.epData);
        if (!total) return;
        const watched = ((Storage.getWatched()[t.id] || {}).eps || []);
        const all = [];
        for (let n = 1; n <= total; n++) if (!this.isUpcomingEp(t, n, this.epDataFor(n))) all.push(n);
        if (!all.length) return;
        // Toggle: everything watched -> unwatch it all, else mark all.
        const allWatched = all.every(n => watched.includes(n));
        const next = allWatched ? [] : all;
        const changed = next.length !== watched.length || next.some(n => !watched.includes(n));
        // Revert does not sync: unwatching stays local only, tracker
        // progress is left alone. Marking still pushes, as before.
        // Both directions flow through the one funnel (push: false
        // for the revert keeps it local-only, flag included).
        if (changed) Tracker.setProgress(t, next.length ? Math.max.apply(null, next) : 0, undefined, { epsSet: next, push: next.length > 0 });
        this.renderDetails();
    },

    /* Save Episode (bookmark on episode cards) → Local library. */
    toggleSavedEp(titleId, n) {
        const t = this.titleById(titleId);
        Storage.toggleSavedEp(titleId, n, t ? this.titleMeta(t) : null);
        this.renderDetails();
    },

    isEpSaved(titleId, n) {
        const entry = Storage.getLocalEntry(titleId);
        return !!((entry && entry.savedEps) || []).includes(n);
    },

    /* Trailer: in-app YouTube embed modal (Fix 4d — ported from
       the reference build's approach: AniList trailer id →
       youtube-nocookie embed, backdrop/X dismiss). */
    openTrailer() {
        const t = this.titleById(this.currentTitleId);
        if (!t || !t.trailerId) return;
        /* Error 153 hardening: YouTube rejects embeds with a
           missing referrer policy (and file:// origins outright).
           The nocookie embed + an explicit referrerpolicy covers
           http(s); the Watch button is the escape hatch when the
           embed itself is refused, so you're never stuck. */
        const ytWatch = 'https://www.youtube.com/watch?v=' + encodeURIComponent(t.trailerId);
        const isFile = window.location.protocol === 'file:';
        this.openModal(`
            <h3 class="modal-title">${this._escEp(t.title)} — Trailer</h3>
            <div class="trailer-frame">
                <iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.trailerId)}?autoplay=1&rel=0" title="Trailer"
                    referrerpolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
            </div>
            ${isFile ? '<p class="text-secondary" style="font-size:12px">Running from a local file — if YouTube blocks the embed (Error 153), use the button below.</p>' : ''}
            <div style="display:flex; gap:10px">
                <button class="btn-primary" onclick="window.open('${this.esc(ytWatch)}', '_blank', 'noopener')">↗ Watch on YouTube</button>
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
            </div>
        `);
    },

    /* Movies / single-episode titles get the FULL Details
       treatment (Fix 9): progress card + one real episode card
       ("Complete Movie") — never a blank page. */
    movieSectionHtml(t) {
        const watchedEps = ((Storage.getWatched()[t.id] || {}).eps || []);
        const watched = watchedEps.includes(1);
        const pct = watched ? 100 : 0;
        const wave = this.wavePathD();
        const ep = this.epDataFor(1);
        const saved = this.isEpSaved(t.id, 1);
        const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        const saveSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
        const fallbackArt = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 30%`
            : `background:linear-gradient(150deg, hsl(${t.hue} 55% 32%), hsl(${t.hue + 40} 60% 14%))`;
        const art = (ep && this._safeImgUrl(ep.img)) ? `background-image:url('${this._safeImgUrl(ep.img)}'); background-size:cover; background-position:center` : fallbackArt;
        return `
            <div class="wp-card">
                <div class="wp-top"><span class="wp-lbl">Watching Progress</span><span class="wp-cnt">${watched ? 1 : 0} / 1</span><button class="btn-mini" onclick="App.openTrackingEditor('${this._sid(t.id)}')">⚙ Tracking</button></div>
                <svg class="wp-wave" viewBox="0 0 600 14" preserveAspectRatio="none" aria-hidden="true">
                    <path d="${wave}" fill="none" stroke="var(--focus-bg)" stroke-width="5" stroke-linecap="round"/>
                    <path d="${wave}" pathLength="100" stroke-dasharray="${pct} 100" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>
                </svg>
            </div>
            <div class="section-label">EPISODE</div>
            <div class="ep-big-strip">
                <div class="ep-big" onclick="App.playTitle('${this._sid(t.id)}', 1)">
                    <div class="ep-big-still" style="${art}">
                        <div class="ep-big-shade"></div>
                        <button class="ep-save ${saved ? 'on' : ''}" title="${saved ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', 1)">${saveSvg}</button>
                        <button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', 1)">${eyeSvg}</button>
                        <div class="ep-big-body">
                            <span class="ep-chip">S1 · E1</span>
                            <div class="ep-big-title">${ep && ep.title ? this._escEp(ep.title) : 'Complete Movie'}</div>
                            <div class="ep-big-syn">${ep && ep.overview ? this._escEp(ep.overview) : 'No episode overview available.'}</div>
                            <div class="ep-big-foot"><span>${ep && ep.runtime ? ep.runtime + 'm' : (t.duration ? t.duration + 'm' : '')}</span><span>${ep ? this.formatEpDate(ep.date) : (t.year || '')}</span></div>
                        </div>
                    </div>
                </div>
            </div>`;
    },

});
