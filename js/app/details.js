// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Details (Stage 4 bridge) ---------- */
    openDetails(id) {
        if(id==='ganime_demo'){
            if(!this._demoEnabled())return;
            this.currentTitleId=id;this.detailsUi={range:'all',design:'minimal',epData:[{n:1,title:'Trailer'},{n:2,title:'Full short film'}],titleLoading:false};this.renderDetails();this.navigate('screen-details');return;
        }
        this.currentTitleId = id;
        const t = this.titleById(id);
        const detailsUi = { range: null, design: Storage.getEpDesign(), filterOpen: false, epData: null, epLoadingFor: null, titleLoading: true, query:'', sort:'asc', status:'all', spoilerSafe:!!Storage.getSettings().spoilerSafe };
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
        if(t.status==='NOT_YET_RELEASED')return true;
        if(t.nextEp&&n===Number(t.nextEp)&&t.nextRelease){const when=new Date(t.nextRelease).getTime();if(Number.isFinite(when))return when>Date.now();}
        if(t.nextEp&&n>Number(t.nextEp)&&t.status!=='FINISHED')return true;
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
        detailsUi.epError=false;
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
        } catch (e) { detailsUi.epError=true; /* Retain cached metadata and numbered placeholders. */ }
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

    refreshEpisodeSection(){
        const mount=document.getElementById('mhEpisodeSection'),t=this.titleById(this.currentTitleId);
        if(!mount||!t)return;
        const old=mount.querySelector('#mhEpSearch'),focused=old&&document.activeElement===old,start=old?.selectionStart,end=old?.selectionEnd;
        mount.innerHTML=this.episodesSectionHtml(t);
        if(focused){const el=mount.querySelector('#mhEpSearch');el?.focus({preventScroll:true});try{el?.setSelectionRange(start,end);}catch(e){}}
    },
    setEpRange(from){this.detailsUi.range=from==='all'?'all':Number(from);this.detailsUi.query='';this.refreshEpisodeSection();},
    toggleEpFilter(){this.detailsUi.filterOpen=!this.detailsUi.filterOpen;this.refreshEpisodeSection();},
    setEpDesign(design){
        if(!['minimal','list','details'].includes(design))return;
        if(Storage.saveEpDesign(design)===false){try{if(typeof UI!=='undefined'&&UI.toast)UI.toast('Could not save episode layout. Check device storage.','error');}catch(e){}return;}
        this.detailsUi.design=design;this.detailsUi.filterOpen=false;this.refreshEpisodeSection();
    },
    setEpQuery(q){this.detailsUi.query=String(q);this.refreshEpisodeSection();},
    setEpSort(v){if(!['asc','desc','unwatched'].includes(v))return;this.detailsUi.sort=v;this.refreshEpisodeSection();},
    setEpStatus(v){if(!['all','watched','unwatched','saved','upcoming'].includes(v))return;this.detailsUi.status=v;this.refreshEpisodeSection();},
    toggleEpSpoilers(){this.detailsUi.spoilerSafe=!this.detailsUi.spoilerSafe;document.getElementById('screen-details')?.classList.toggle('ga-spoiler-safe',this.detailsUi.spoilerSafe);this.refreshEpisodeSection();},
    retryEpisodeMetadata(){const t=this.titleById(this.currentTitleId);if(t){this.detailsUi.epError=false;this.loadEpisodeData(t);this.refreshEpisodeSection();}},
    _epRows(t){
        const ui=this.detailsUi,total=this.episodeTotal(t,ui.epData),watched=new Set(this.getEffectiveWatchedEps(t).map(Number)),saved=new Set(((Storage.getLocalEntry(t.id)||{}).savedEps||[]).map(Number));
        const byN=new Map((ui.epData||[]).map(e=>[Number(e.n),e]));
        const rows=Array.from({length:total},(_,i)=>{const n=i+1,ep=byN.get(n)||{};const upcoming=this.isUpcomingEp(t,n,ep);return {n,ep,upcoming,watched:!upcoming&&watched.has(n),saved:saved.has(n),hidden:!!ui.spoilerSafe&&(!watched.has(n)||upcoming)};});
        return rows;
    },
    _epFilterRows(rows){
        const ui=this.detailsUi,q=String(ui.query||'').trim().toLowerCase(),num=/^(?:ep(?:isode)?\s*#?\s*|#)?(\d+)$/.exec(q);
        const total=rows.length,ranges=this.episodeRanges(total);
        if(ui.range==null)ui.range=total>48?1:'all';
        if(ui.range!=='all'&&!ranges.some(r=>r.from===ui.range))ui.range='all';
        const range=ranges.find(r=>r.from===ui.range);
        return rows.filter(r=>{
            if(!q&&range&&(r.n<range.from||r.n>range.to))return false;
            if(ui.status==='watched'&&!r.watched||ui.status==='unwatched'&&(r.watched||r.upcoming)||ui.status==='saved'&&!r.saved||ui.status==='upcoming'&&!r.upcoming)return false;
            return !q||(num?Number(num[1])===r.n:('episode '+r.n+' '+(r.hidden?'':r.ep.title||'')).toLowerCase().includes(q));
        }).sort((a,b)=>ui.sort==='desc'?b.n-a.n:ui.sort==='unwatched'?Number(a.upcoming)-Number(b.upcoming)||Number(a.watched)-Number(b.watched)||a.n-b.n:a.n-b.n);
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

    _mhEpisodeProgress(t,rows){
        const total=rows.length,watched=rows.filter(e=>e.watched).length,aired=rows.filter(e=>!e.upcoming).length,next=rows.find(e=>!e.watched&&!e.upcoming),announced=t.type==='Movie'?1:Math.max(0,Number(t.eps)||0);
        if(t.status==='NOT_YET_RELEASED'&&!aired)return '<section class="mh-d-awaiting"><strong>Awaiting release</strong><p>No episodes have aired yet.</p></section>';
        const denom=announced?Math.max(announced,total):t.status==='FINISHED'&&total?total:0,pct=denom?Math.min(100,Math.round(watched/denom*100)):null;
        return `<section class="mh-d-progress"><div class="mh-d-progress-head"><div><h2>${t.type==='Movie'?'Watching status':'Watching progress'}</h2><strong>${t.type==='Movie'?(watched?'Watched':'Not watched'):denom?watched+'<small> / '+denom+'</small>':watched+' watched'}</strong><p>${t.type==='Movie'?'Movie':denom?'Episodes watched':'Total not announced'}</p></div></div>${pct!==null&&t.type!=='Movie'?`<div class="mh-d-progress-track" role="progressbar" aria-label="Episodes watched" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>`:''}<div class="mh-d-progress-foot"><span>${t.type==='Movie'?(watched?'Movie watched':'Ready to watch'):next?'Up next · Episode '+next.n:aired?'All known aired episodes watched':'No aired episodes recorded'}</span><button class="mh-d-text-action" onclick="App.openTrackingEditor('${this._sid(t.id)}')">Edit progress</button></div></section>`;
    },
    episodesSectionHtml(t){
        const ui=this.detailsUi,rows=this._epRows(t),total=rows.length,singleMovie=t.type==='Movie'&&total===1,shown=singleMovie?rows:this._epFilterRows(rows),next=rows.find(e=>!e.watched&&!e.upcoming),mode=singleMovie?'list':['minimal','list','details'].includes(ui.design)?ui.design:'minimal';
        const svg=(path)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
        const icons={minimal:svg('<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/>'),list:svg('<path d="M4 6h3m4 0h9M4 12h3m4 0h9M4 18h3m4 0h9"/>'),details:svg('<rect x="3" y="3" width="18" height="11" rx="2"/><path d="M4 18h16M4 21h11"/>'),save:svg('<path d="M6 4h12v16l-6-4-6 4z"/>'),eye:svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),check:svg('<path d="m5 12 4 4L19 6"/>'),hide:svg('<path d="m3 3 18 18M10 5h2c6 0 10 7 10 7a18 18 0 0 1-3 4M6 6c-3 2-4 6-4 6s4 7 10 7l3-.5"/>'),search:svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>')};
        const options=(items,value)=>items.map(([v,l])=>'<option value="'+v+'" '+(String(v)===String(value)?'selected':'')+'>'+this.esc(l)+'</option>').join('');
        const card=r=>{
            const e=r.ep,n=r.n,id=this._sid(t.id),img=r.hidden?'':this._safeImgUrl(e.img),fallback=r.hidden?'':this._safeImgUrl(t.cover||t.poster),title=r.hidden?'':String(e.title||''),name=t.type==='Movie'?'Movie':'Episode '+n;
            const date=e.date?this.formatEpDate(e.date):'',meta=[date,e.runtime?e.runtime+' min':t.duration?t.duration+' min':'',r.watched?'Watched':''].filter(Boolean).join(' · ');
            const thumb=img;
            return `<article class="mh-ep-card ${r.watched?'is-watched':''} ${r.upcoming?'is-upcoming':''}" data-ep="${n}"><div class="mh-ep-art">${thumb?`<img src="${this.esc(thumb)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`:''}<div class="mh-ep-placeholder">${r.hidden?icons.hide:`<span>${t.type==='Movie'?'Movie':String(n).padStart(2,'0')}</span>`}</div><button class="mh-ep-art-action mh-ep-bookmark ${r.saved?'on':''}" aria-label="${r.saved?'Unsave':'Save'} episode ${n}" aria-pressed="${r.saved}" onclick="App.toggleSavedEp('${id}',${n})">${icons.save}</button>${r.upcoming?'':`<button class="mh-ep-art-action mh-ep-watched ${r.watched?'on':''}" aria-label="${r.watched?'Unmark':'Mark watched'} episode ${n}" aria-pressed="${r.watched}" onclick="App.toggleWatchedEp('${id}',${n})">${r.watched?icons.check:icons.eye}</button>`}${!r.upcoming?`<button class="mh-ep-art-open" aria-label="${this.esc(name)}" onclick="App.playTitle('${id}',${n})"></button>`:''}${next?.n===n&&t.type!=='Movie'?'<span class="mh-ep-next">Up next</span>':r.upcoming?'<span class="mh-ep-next mh-ep-future">Upcoming</span>':''}</div><div class="mh-ep-info"><button class="mh-ep-title" ${r.upcoming?'disabled':`onclick="App.playTitle('${id}',${n})"`}>${name}</button>${title&&title!==name?`<div class="mh-ep-name">${this.esc(title)}</div>`:''}<div class="mh-ep-meta">${this.esc(meta)}</div>${mode==='details'?'<p class="mh-ep-summary">'+this.esc(r.hidden?'Synopsis hidden':e.overview||'No episode synopsis available.')+'</p>':''}</div></article>`;
        };
        const chev='<svg class="mh-ui-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        const statusOpts=[['all','All episodes'],['watched','Watched'],['unwatched','Unwatched'],['saved','Saved'],['upcoming','Upcoming']];
        const sortOpts=[['asc','1 → Last'],['desc','Last → 1'],['unwatched','Unwatched first']];
        const ranges=this.episodeRanges(total);
        const rangeOpts=[['all','All'],...ranges.map(r=>[r.from,r.label])];
        const statusLabel=(statusOpts.find(p=>p[0]===(ui.status||'all'))||statusOpts[0])[1];
        const sortLabel=(sortOpts.find(p=>p[0]===(ui.sort||'asc'))||sortOpts[0])[1];
        const rangeLabel=(rangeOpts.find(p=>String(p[0])===String(ui.range??'all'))||rangeOpts[0])[1];
        return `<div class="mh-ep-header"><div><h2>${t.type==='Movie'?'Movie':'Episodes'}</h2><p>${total?total+' known · '+rows.filter(r=>r.watched).length+' watched':'Episode count unavailable'}</p></div>${singleMovie?'':`<div class="mh-ep-modes">${[['minimal','Grid'],['list','List'],['details','Detailed']].map(([v,l])=>`<button class="mh-d-icon ${mode===v?'on':''}" aria-label="${l} view" aria-pressed="${mode===v}" onclick="App.setEpDesign('${v}')">${icons[v]}</button>`).join('')}</div>`}</div>
        ${total?`${singleMovie?'':`<div class="mh-ep-search">${icons.search}<input id="mhEpSearch" type="text" inputmode="search" aria-label="Search episodes" placeholder="Search or jump to episode" value="${this.esc(ui.query||'')}" oninput="if(!event.isComposing)App.setEpQuery(this.value)" oncompositionend="App.setEpQuery(this.value)">${ui.query?'<button aria-label="Clear episode search" onclick="App.setEpQuery(\'\')">×</button>':''}</div>
        <div class="mh-ep-tools"><button type="button" class="mh-ep-select-btn" aria-label="Episode status" aria-haspopup="listbox" aria-expanded="false" onclick="App.openEpStatusMenu(event)"><span>${this.esc(statusLabel)}</span>${chev}</button><button type="button" class="mh-ep-select-btn" aria-label="Sort episodes" aria-haspopup="listbox" aria-expanded="false" onclick="App.openEpSortMenu(event)"><span>${this.esc(sortLabel)}</span>${chev}</button><button class="mh-d-icon ${ui.spoilerSafe?'on':''}" aria-label="Spoiler protection" aria-pressed="${!!ui.spoilerSafe}" title="Spoiler protection" onclick="App.toggleEpSpoilers()">${ui.spoilerSafe?icons.hide:icons.eye}</button></div>
        ${ranges.length>1?`<div class="mh-ep-range"><span>Episode range</span><button type="button" class="mh-ep-select-btn mh-ep-range-btn" aria-label="Episode range" aria-haspopup="listbox" aria-expanded="false" onclick="App.openEpRangeMenu(event)"><span>${this.esc(rangeLabel)}</span>${chev}</button>${ui.query?'<small>Searching all ranges</small>':''}</div>`:''}`}<p class="mh-ep-count">${shown.length} episode${shown.length===1?'':'s'} · ${ui.spoilerSafe?'Spoilers hidden':'Spoilers visible'}</p><div class="mh-ep-cards mh-ep-${mode}">${shown.map(card).join('')}</div>${shown.length?'':'<div class="mh-d-empty">No matching episodes</div>'}`:'<div class="mh-d-empty">'+(ui.epLoadingFor?'Loading episode metadata…':'Episode information is unavailable.')+'</div>'}
        ${ui.epLoadingFor?'<p class="mh-ep-count" role="status">Fetching episode metadata…</p>':ui.epError?'<div class="mh-ep-retry-pill" role="status"><span>Episode metadata could not be refreshed.</span><button type="button" class="mh-d-text-action" onclick="App.retryEpisodeMetadata()">Retry</button></div>':''}`;
    },
    openEpStatusMenu(ev){
        const anchor=ev?.currentTarget;if(!anchor||typeof this.openPopover!=='function')return;
        this.openPopover({
            anchor,id:'epStatusMenu',ariaLabel:'Episode status',role:'listbox',selected:this.detailsUi.status||'all',
            items:[['all','All episodes'],['watched','Watched'],['unwatched','Unwatched'],['saved','Saved'],['upcoming','Upcoming']].map(([value,label])=>({value,label})),
            onSelect:v=>this.setEpStatus(v)
        });
    },
    openEpSortMenu(ev){
        const anchor=ev?.currentTarget;if(!anchor||typeof this.openPopover!=='function')return;
        this.openPopover({
            anchor,id:'epSortMenu',ariaLabel:'Sort episodes',role:'listbox',selected:this.detailsUi.sort||'asc',
            items:[['asc','1 → Last'],['desc','Last → 1'],['unwatched','Unwatched first']].map(([value,label])=>({value,label})),
            onSelect:v=>this.setEpSort(v)
        });
    },
    openEpRangeMenu(ev){
        const anchor=ev?.currentTarget;if(!anchor||typeof this.openPopover!=='function')return;
        const t=this.titleById(this.currentTitleId);
        const total=t?this.episodeTotal(t,this.detailsUi.epData):0;
        const ranges=this.episodeRanges(total);
        this.openPopover({
            anchor,id:'epRangeMenu',ariaLabel:'Episode range',role:'listbox',selected:String(this.detailsUi.range??'all'),
            items:[{value:'all',label:'All'},...ranges.map(r=>({value:String(r.from),label:r.label}))],
            onSelect:v=>this.setEpRange(v)
        });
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
        if(t?.demo){
            box.innerHTML='<div class="screen-pad mh-d-pad"><button class="mh-d-icon" aria-label="Back" onclick="App.goBack()">←</button><section class="mh-demo-detail"><div class="mh-d-title-row"><img class="mh-d-poster" src="https://media.w3.org/2010/05/bunny/poster.png" alt="" decoding="async"><div class="mh-d-title-copy"><h1>GAnime Player Lab</h1><p>Big Buck Bunny · Preview-only test anime</p><span class="hchip">2 test episodes</span></div></div><p class="mh-d-synopsis">Playback fixture for UI testing. Big Buck Bunny © Blender Foundation, CC BY 3.0. No history, library or tracker writes.</p><button class="mh-demo-button" onclick="App.openStreams(\'ganime_demo\',1)">Open Movi test sources</button><a class="mh-demo-button" style="display:inline-flex;text-decoration:none;margin-top:8px" href="./player-lab.html">Try Video.js 10</a></section><h2>Test episodes</h2><div class="mh-demo-episodes">'+[["Trailer",1],["Full short film",2]].map(([name,n])=>'<button class="mh-demo-episode" onclick="App.openStreams(\'ganime_demo\','+n+')"><span>Episode '+n+'</span><strong>'+name+'</strong><small>Choose sample source ›</small></button>').join('')+'</div></div>';
            return;
        }
        // Presentation only: do not interpret a legacy local identifier as a catalog ID.
        if(String(this.currentTitleId).startsWith('local_')&&(!t||t.isPlaceholder||(t.title==='Unknown title'&&!t.poster&&!t.cover&&!t.malId&&!t.status))){
            const loading=!!(this.detailsUi.titleLoading||this.detailsUi.epLoadingFor);
            box.innerHTML=`<div class="screen-pad mh-d-pad"><button class="mh-d-icon" aria-label="Go back" onclick="App.goBack()">←</button><section class="mh-d-legacy"><div class="mh-d-title-row"><div class="mh-d-poster" aria-hidden="true"><span>?</span></div><div class="mh-d-title-copy"><h1>Unknown title</h1><p role="status">${loading?'Loading metadata…':'Metadata unavailable'}</p></div></div><p class="text-secondary">This view does not change your saved record or watching history.</p></section></div>`;
            return;
        }
        if (!t || t.isPlaceholder) {
            const loading = this.detailsUi.titleLoading || this.detailsUi.epLoadingFor;
            box.innerHTML = `<div class="screen-pad">
                <button class="btn-secondary" onclick="App.goBack()">Back</button>
                <p role="status">${loading ? 'Loading anime details…' : 'Could not load anime details.'}</p>
                ${loading ? '' : '<button class="btn-secondary" onclick="App.openDetails(App.currentTitleId)">Retry details</button>'}
            </div>`;
            return;
        }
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
        const oldSearch=box.querySelector?.('#mhEpSearch'),searchFocused=oldSearch&&document.activeElement===oldSearch,searchStart=oldSearch?.selectionStart,searchEnd=oldSearch?.selectionEnd;
        const rows=this._epRows(t),progress=this._mhEpisodeProgress(t,rows),id=this._sid(t.id),cover=this._safeImgUrl(t.cover),poster=this._safeImgUrl(t.poster);
        const bannerHTML=`<div class="mh-d-banner ga-shared-banner">${this.artworkHTML(t,{landscape:true,eager:true})}<button class="mh-d-icon mh-d-back" aria-label="Go back" onclick="App.goBack()">←</button></div>`;
        const releaseMs=t.nextRelease?new Date(t.nextRelease).getTime()-Date.now():0;
        const releaseText=releaseMs>0&&t.nextEp?'Episode '+t.nextEp+' in '+(releaseMs>=86400000?Math.ceil(releaseMs/86400000)+'d':releaseMs>=3600000?Math.ceil(releaseMs/3600000)+'h':Math.max(1,Math.ceil(releaseMs/60000))+'m'):'';
        const statusText=({NOT_YET_RELEASED:'Not yet released',RELEASING:'Airing',FINISHED:'Finished',CANCELLED:'Cancelled',HIATUS:'On hiatus'})[t.status]||statusLabel;
        box.innerHTML=`
        ${bannerHTML}
        <div class="screen-pad mh-d-pad"><div class="mh-d-layout"><aside class="mh-d-overview"><div class="mh-d-title-row"><div class="mh-d-poster">${this.artworkHTML(t,{eager:false})}</div><div class="mh-d-title-copy"><div class="mh-d-meta-line">${this.esc([t.type,t.year&&t.year!=='—'?t.year:''].filter(Boolean).join(' · '))}</div><div class="hero-chips">${Number(t.score)>0?`<span class="hchip">★ ${this.esc(t.score)}</span>`:''}${statusText?`<span class="hchip mh-d-status">${this.esc(statusText)}</span>`:''}</div>${releaseText?`<p class="mh-d-release">${this.esc(releaseText)}</p>`:''}${t.genres?.length?`<div class="hero-genres">${t.genres.map(g=>`<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')}</div>`:''}</div></div><div class="mh-d-full-title"><h1>${this.esc(t.title)}</h1>${t.titleRomaji&&t.titleRomaji!==t.title?`<details class="mh-d-alt"><summary>Alternative title</summary><p>${this.esc(t.titleRomaji)}</p></details>`:''}</div>
        ${t.synopsis?`<div class="mh-d-description"><p class="mh-d-synopsis">${this.esc(t.synopsis)}</p>${String(t.synopsis).length>180?'<button type="button" class="mh-d-text-action mh-d-readmore" aria-expanded="false" onclick="const expanded=this.parentElement.classList.toggle(\'expanded\');this.setAttribute(\'aria-expanded\',String(expanded));this.textContent=expanded?\'Read less\':\'Read more\'">Read more</button>':''}</div>`:''}${t.studio?`<p class="mh-d-studio">Studio · ${this.esc(t.studio)}</p>`:''}
        <div class="mh-d-primary-actions">${!total?'<button class="btn-play" disabled>Episode information unavailable</button>':nextUpcoming?`<button class="btn-play" disabled>Episode ${nextUpcoming} upcoming</button>`:`<button class="btn-play" onclick="App.playTitle('${id}',${nextEp})">${t.type==='Movie'?'▶ Play Movie':'▶ Episode '+nextEp}</button>`}<div class="lib-wrap"><button type="button" class="btn-ghost" aria-haspopup="listbox" aria-expanded="false" onclick="App.toggleLibMenu(event)">${libEntry?.status?'✓ '+this.esc(libEntry.status):'Add to Library'} ▾</button><div class="lib-menu hidden" id="libMenu">${libStatuses.map(s=>`<button class="lib-menu-row ${libEntry?.status===s?'active':''}" onclick="App.setLibraryStatus('${s}')">${s}</button>`).join('')}${libEntry?.status?'<button class="lib-menu-row danger" onclick="App.setLibraryStatus(null)">Remove from Library</button>':''}</div></div></div>
        <div class="mh-d-tools">${t.trailerId?'<button type="button" class="mh-d-sec-btn" onclick="App.openTrailer()">Trailer</button>':''}<button type="button" class="mh-d-sec-btn" onclick="App.openTrackingEditor('${id}')">Tracking</button><button type="button" class="mh-d-icon mh-d-more-btn" aria-label="More anime actions" aria-haspopup="menu" aria-expanded="false" onclick="App.toggleDetailsMore(event, ${!!allWatchedLocal})">⋯</button></div>
        ${progress}</aside><section id="mhEpisodeSection" class="mh-d-episodes">${this.episodesSectionHtml(t)}</section></div></div>`;
        if(searchFocused){const el=box.querySelector('#mhEpSearch');el?.focus({preventScroll:true});try{el?.setSelectionRange(searchStart,searchEnd);}catch(e){}}
        this._mhSyncOverview(box);
    },
    toggleDetailsMore(ev, allWatchedLocal){
        const anchor=ev?.currentTarget;if(!anchor||typeof this.openPopover!=='function')return;
        const t=this.titleById(this.currentTitleId);if(!t)return;
        const markLabel=t.type==='Movie'?(allWatchedLocal?'Unmark watched':'Mark watched'):(allWatchedLocal?'Unmark all':'Mark all watched');
        this.openPopover({
            anchor,id:'detailsMoreMenu',ariaLabel:'More anime actions',align:'end',
            items:[
                {label:'Collections',onClick:()=>this.collectionPicker(true)},
                {label:markLabel,onClick:()=>this.markAllWatched()}
            ]
        });
    },
    _mhSyncOverview(box){
        box._mhOverviewObserver?.disconnect();
        if(box._mhOverviewResize)window.removeEventListener('resize',box._mhOverviewResize);
        const overview=box.querySelector('.mh-d-overview');
        if(!overview)return;
        const update=()=>{
            const dock=document.getElementById('floatingNav');
            const dockH=dock?.getBoundingClientRect().height||64;
            const fit=overview.getBoundingClientRect().height<=window.innerHeight-dockH-64;
            overview.dataset.mhSticky=String(fit);
        };
        box._mhOverviewResize=update;window.addEventListener('resize',update,{passive:true});
        if(typeof ResizeObserver!=='undefined'){box._mhOverviewObserver=new ResizeObserver(update);box._mhOverviewObserver.observe(overview);}
        update();
    },

    toggleLibMenu(ev) {
        if (ev) ev.stopPropagation();
        const anchor = ev?.currentTarget;
        if (anchor && typeof this.openPopover === 'function') {
            const t = this.titleById(this.currentTitleId);
            const libEntry = t ? Storage.getLocalEntry(t.id) : null;
            const libStatuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
            const items = libStatuses.map(s => ({ value: s, label: s }));
            if (libEntry?.status) {
                items.push({ divider: true });
                items.push({ value: '__remove__', label: 'Remove from Library', danger: true });
            }
            this.openPopover({
                anchor, id: 'libMenuPopover', ariaLabel: 'Library status', role: 'listbox', align: 'end',
                selected: libEntry?.status || null,
                items,
                onSelect: v => this.setLibraryStatus(v === '__remove__' ? null : v)
            });
            return;
        }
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
        if (Storage.setLocalStatus(t.id, status, this.titleMeta(t)) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not update Library. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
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
        if (Storage.toggleSavedEp(titleId, n, t ? this.titleMeta(t) : null) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not update saved episode. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        this.renderDetails();
        return true;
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
