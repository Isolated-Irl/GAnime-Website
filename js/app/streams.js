// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Streams: ID bridge + Select Stream screen ---------- */
    streamsState: null,

    /* Addons speak IMDb / Kitsu / AniList / MAL ids; our catalog
       speaks AniList. Bridge: AniList gives the MAL id; Jikan
       (MAL's public API) exposes the IMDb link; Kitsu's mapping
       API resolves MAL -> Kitsu. Resolved once, then cached. */
    /* Item 9 ID-trust helpers. Unresolved beats guessed: a
       wrong id asks addons for a different show, while a
       missing dialect simply is not queried. */
    _normIdTitle(v) {
        return String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/&/g, ' and ')
            .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
    },
    _validKitsuId(v) { return /^\d+$/.test(String(v || '')) ? String(v) : null; },
    _validImdbId(v) { return /^tt\d+$/.test(String(v || '')) ? String(v) : null; },
    _validNumericId(v) { return /^\d+$/.test(String(v || '')) ? Number(v) : null; },
    /* Exact/normalized title + year (when known) + clear format
       agreement, and the match must be UNIQUE. Anything else is
       ambiguous and stays unresolved — never first-result. */
    _exactTitleMatch(candidates, t, titlesOf, yearOf, isMovieOf) {
        const want = this._normIdTitle(t && t.title);
        const wantRomaji = this._normIdTitle(t && t.titleRomaji);
        if (!want && !wantRomaji) return null;
        const year = (t && /^\d{4}$/.test(String(t.year || ''))) ? String(t.year) : null;
        const hits = (candidates || []).filter(c => {
            const titles = (titlesOf(c) || []).map(x => this._normIdTitle(x)).filter(Boolean);
            if (!titles.includes(want) && !(wantRomaji && titles.includes(wantRomaji))) return false;
            if (year && String(yearOf(c) || '') !== year) return false;
            if (t && t.type === 'Movie' && isMovieOf(c) === false) return false;
            if (t && t.type && t.type !== 'Movie' && isMovieOf(c) === true) return false;
            return true;
        });
        return hits.length === 1 ? hits[0] : null;
    },
    async _idFetchJson(url, deadline) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('id resolution deadline');
        const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(3500, remaining)) });
        if (!r.ok) throw new Error('id lookup ' + r.status);
        return r.json();
    },
    _idCacheFresh(entry, t) {
        if (!entry || !entry.fetchedAt) return false; /* legacy = stale, re-resolve */
        const age = Date.now() - entry.fetchedAt;
        if (age < 0) return false;
        const complete = !!(this._validKitsuId(entry.kitsu)
            && (Number.isInteger(entry.season) || (t && t.type === 'Movie')));
        if (complete) return age < 30 * 24 * 3600000;
        if (entry.kitsu || entry.imdb) return age < 6 * 3600000; /* partial: short */
        return age < 3600000; /* negative: shortest */
    },

    async resolveAddonIds(t) {
        const deadline = Date.now() + 5500;
        /* 0) Self-heal missing AniList/MAL ids ONLY on an exact,
           unique title+year match (or same known id). Ambiguous
           search results attach nothing. */
        if ((!t.anilistId || !t.malId) && t.title) {
            try {
                const found = await Promise.race([
                    AniList.search(t.title, 10),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('heal deadline')), Math.max(1, deadline - Date.now())))
                ]);
                let heal = null;
                if (t.anilistId) heal = (found || []).find(x => Number(x.anilistId) === Number(t.anilistId)) || null;
                else if (t.malId) heal = (found || []).find(x => Number(x.malId) === Number(t.malId)) || null;
                else heal = this._exactTitleMatch(found, t,
                    x => [x.title, x.titleRomaji], x => x.year,
                    x => x.type === 'Movie' ? true : (x.type ? false : null));
                if (heal) {
                    if (!t.anilistId) t.anilistId = this._validNumericId(heal.anilistId);
                    if (!t.malId) t.malId = this._validNumericId(heal.malId);
                }
            } catch (e) { /* unresolved — return what we have */ }
        }
        const ids = { tt: null, kitsu: null, anilist: this._validNumericId(t.anilistId),
            mal: this._validNumericId(t.malId), season: null, epOffset: 0 };
        if (!ids.anilist) return ids;
        const cache = Storage.getIdMap();
        const hit = cache[ids.anilist];
        if (this._idCacheFresh(hit, t)) {
            ids.tt = this._validImdbId(hit.imdb);
            ids.kitsu = this._validKitsuId(hit.kitsu);
            ids.season = Number.isInteger(hit.season) && hit.season > 0 ? hit.season : null;
            ids.epOffset = Number.isInteger(hit.epOffset) && hit.epOffset > 0 ? hit.epOffset : 0;
            return ids;
        }
        const sources = [];
        /* 1) PRIMARY: api.ani.zip keyed by AniList id — a direct
           mapping, not a search, so no title matching needed.
           Values are still shape-validated before use/cache. */
        try {
            const jz = await this._idFetchJson('https://api.ani.zip/mappings?anilist_id=' + ids.anilist, deadline);
            const m = (jz && jz.mappings) || {};
            ids.kitsu = this._validKitsuId(m.kitsu_id);
            ids.tt = this._validImdbId(m.imdb_id);
            if (!ids.mal) ids.mal = this._validNumericId(m.mal_id);
            const ep1 = jz && jz.episodes && jz.episodes['1'];
            if (ep1) {
                if (Number.isInteger(ep1.seasonNumber) && ep1.seasonNumber > 0) ids.season = ep1.seasonNumber;
                if (Number.isInteger(ep1.absoluteEpisodeNumber) && ep1.absoluteEpisodeNumber > 1) ids.epOffset = ep1.absoluteEpisodeNumber - 1;
            }
            if (ids.kitsu || ids.tt) sources.push('ani.zip');
        } catch (e) { /* ani.zip down — fallbacks below */ }
        /* 2) Kitsu mapping table by MAL/AniList id, in parallel.
           Deterministic priority; distinct ids across rows/hosts
           for the same query = ambiguous, refuse that query. */
        if (!ids.kitsu && Date.now() < deadline) {
            const queries = [];
            if (ids.mal) queries.push('filter[externalSite]=myanimelist/anime&filter[externalId]=' + ids.mal);
            queries.push('filter[externalSite]=anilist/anime&filter[externalId]=' + ids.anilist);
            const jobs = [];
            queries.forEach((q, qi) => ['https://kitsu.app', 'https://kitsu.io'].forEach((host, hi) => {
                jobs.push(this._idFetchJson(host + '/api/edge/mappings?' + q + '&include=item', deadline)
                    .then(j => ({ qi, hi, j })).catch(() => null));
            }));
            const results = (await Promise.all(jobs)).filter(Boolean)
                .sort((a, b) => a.qi - b.qi || a.hi - b.hi);
            for (const { j } of results) {
                const foundIds = [...new Set(((j && j.data) || []).map(row => {
                    const item = row && row.relationships && row.relationships.item && row.relationships.item.data;
                    if (!item || (item.type && item.type !== 'anime')) return null;
                    return this._validKitsuId(item.id);
                }).filter(Boolean))];
                if (foundIds.length === 1) { ids.kitsu = foundIds[0]; sources.push('kitsu-mapping'); break; }
                /* >1 distinct = ambiguous mapping; 0 = no mapping.
                   Either way this query resolves nothing. */
            }
        }
        /* 3) Kitsu title search: exact/normalized title + year,
           unique, or unresolved. A season-stripped query is only
           trusted when the year pins the exact entry. */
        if (!ids.kitsu && t.title && Date.now() < deadline) {
            const stripped = t.title.replace(/\s+Season\s+\d+.*$/i, '').trim();
            const tries = (stripped && stripped !== t.title && /^\d{4}$/.test(String(t.year || '')))
                ? [t.title, stripped] : [t.title];
            for (const qTitle of tries) {
                if (ids.kitsu || Date.now() >= deadline) break;
                try {
                    const j3 = await this._idFetchJson('https://kitsu.app/api/edge/anime?filter[text]='
                        + encodeURIComponent(qTitle) + '&page[limit]=10', deadline);
                    const match = this._exactTitleMatch((j3 && j3.data) || [],
                        Object.assign({}, t, { title: qTitle }),
                        item => {
                            const a = item.attributes || {};
                            const tt = a.titles || {};
                            return [a.canonicalTitle, tt.en, tt.en_jp, tt.ja_jp]
                                .concat(a.abbreviatedTitles || []);
                        },
                        item => {
                            const sd = item.attributes && item.attributes.startDate;
                            return sd ? String(sd).slice(0, 4) : null;
                        },
                        item => {
                            const sub = String((item.attributes || {}).subtype || '').toLowerCase();
                            return sub ? sub === 'movie' : null;
                        });
                    if (match) {
                        ids.kitsu = this._validKitsuId(match.id);
                        if (ids.kitsu) sources.push('kitsu-title');
                    }
                } catch (e) { /* unresolved kitsu — other ids still apply */ }
            }
        }
        /* 4) IMDb via Jikan external links: only a real
           imdb.com/title/tt… link, unique, bounded retry. */
        if (ids.mal && !ids.tt) {
            for (let attempt = 0; attempt < 2 && !ids.tt && Date.now() < deadline; attempt++) {
                try {
                    const j = await this._idFetchJson('https://api.jikan.moe/v4/anime/' + ids.mal + '/external', deadline);
                    const foundIds = [...new Set(((j && j.data) || []).map(e => {
                        const m = /imdb\.com\/title\/(tt\d+)/i.exec((e && e.url) || '');
                        return m ? m[1] : null;
                    }).filter(Boolean))];
                    if (foundIds.length === 1) { ids.tt = foundIds[0]; sources.push('jikan'); }
                    else if (foundIds.length > 1) break; /* ambiguous — refuse */
                } catch (e) { /* bridge source down */ }
                if (!ids.tt && attempt === 0 && deadline - Date.now() > 900) {
                    await new Promise(res => setTimeout(res, 700));
                }
            }
        }
        /* Cache v2: partial/negative entries are cached ONLY as
           incomplete with short TTL (see _idCacheFresh) — never
           as complete, never forever. This also overwrites any
           legacy poisoned entry for this title. */
        cache[ids.anilist] = {
            imdb: ids.tt, kitsu: ids.kitsu, season: ids.season, epOffset: ids.epOffset,
            fetchedAt: Date.now(), source: sources.join('+') || 'none',
            complete: !!(ids.kitsu && (ids.season !== null || t.type === 'Movie'))
        };
        Storage.saveIdMap(cache);
        return ids;
    },

    /* All id forms this addon understands, best first. Callers
       query EVERY candidate and merge (the aggregator strategy).
       CRITICAL dialect rule: IMDb ids take :season:episode, but
       Kitsu / AniList / MAL ids take ONLY :episode — each of
       those databases already splits seasons into separate
       entries, so a season segment makes the id unparseable
       and addons like Torrentio return empty lists. */
    streamIdsFor(addon, ids, t, episode) {
        const prefixes = addon.idPrefixes || [];
        const wants = p => !prefixes.length || prefixes.some(x => x.indexOf(p) === 0);
        const ep = episode || 1;
        const isMovie = t.type === 'Movie';
        const out = [];
        /* An IMDb id points at the WHOLE series, so a sequel entry
           ("Season 2", "2nd Season") must ask for its real season —
           hardcoding :1: fetched Season 1 for Black Clover Season 2
           (his live catch, 2026-10-23). Kitsu/AniList/MAL ids are
           per-season entries already and need no season number. */
        /* Item 9: IMDb coordinates only from a MEASURED season
           (ani.zip). No title-regex guess, no default season 1 —
           a "Part 2" cour or split season would ask for the
           wrong episodes. Unknown season = tt dialect simply
           not queried; kitsu/anilist/mal are per-entry exact. */
        const seasonNum = (Number.isInteger(ids.season) && ids.season > 0) ? ids.season : null;
        const kitsuId = this._validKitsuId(ids.kitsu);
        const ttId = this._validImdbId(ids.tt);
        const anilistId = this._validNumericId(ids.anilist);
        const malId = this._validNumericId(ids.mal);
        /* Kitsu first: it is season-exact for anime. No id is
           ever fabricated from another database's id. */
        if (kitsuId && wants('kitsu')) out.push(isMovie ? 'kitsu:' + kitsuId : 'kitsu:' + kitsuId + ':' + ep);
        if (ttId && wants('tt')) {
            if (isMovie) out.push(ttId);
            else if (seasonNum !== null) {
                out.push(ttId + ':' + seasonNum + ':' + ep);
                /* Long-running series are often indexed by absolute
                   episode under season 1 (ani.zip measured the
                   offset — no per-show magic numbers). */
                if (Number.isInteger(ids.epOffset) && ids.epOffset > 0) out.push(ttId + ':1:' + (ids.epOffset + ep));
            }
        }
        if (anilistId && wants('anilist')) out.push(isMovie ? 'anilist:' + anilistId : 'anilist:' + anilistId + ':' + ep);
        if (malId && wants('mal')) out.push(isMovie ? 'mal:' + malId : 'mal:' + malId + ':' + ep);
        return out;
    },

    playTitle(id, episode) {
        const t = this.titleById(id);
        if (t && episode && this.isUpcomingEp(t, episode, this.currentTitleId === id ? this.epDataFor(episode) : null)) return;
        this.openStreams(id, episode || null);
    },

    /* Streams back: normal flow just re-shows the already-rendered
       Details (preserves episode list state). Refresh flow: the
       Details section is still empty at boot, so a bare navigate
       would show a blank screen — render it properly instead. */
    backToDetails() {
        const st = this.streamsState;
        const titleId = st ? st.titleId : this.currentTitleId;
        if (!titleId) { this.goBack(); return; }
        const box = document.getElementById('screen-details');
        if (box && box.innerHTML.trim() && this.currentTitleId === titleId) {
            this.navigate('screen-details');
        } else {
            this.openDetails(titleId);
        }
    },

    _demoSourceGroups(ep){
        if(!this._demoEnabled()||![1,2].includes(Number(ep)))return [];
        const file=Number(ep)===1?'trailer':'movie',label=Number(ep)===1?'Trailer':'Full short film',root='https://media.w3.org/2010/05/bunny/';
        const addon=(uid,name)=>({uid,name,enabled:true,resources:['stream'],types:['series'],idPrefixes:[]});
        return [
            {idx:0,addon:addon('demo_mp4','W3C · MP4'),done:true,streams:[{name:'W3C · MP4\nMP4',description:'Big Buck Bunny · '+label+' · CC BY 3.0 · test sample',url:root+file+'.mp4'}]},
            {idx:2,addon:addon('demo_mdn','MDN · MP4 diagnostic'),done:true,streams:[{name:'MDN · MP4 diagnostic\nMP4',description:'Short flower video · CC0 · independent playback diagnostic',url:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'}]},
            {idx:1,addon:addon('demo_ogv','W3C · OGV'),done:true,streams:[{name:'W3C · OGV\nOGV',description:'Big Buck Bunny · '+label+' · alternate format · CC BY 3.0',url:root+file+'.ogv',behaviorHints:{notWebReady:true}}]}
        ];
    },
    openStreams(titleId, episode) {
        if(titleId==='ganime_demo'&&(!this._demoEnabled()||![1,2].includes(Number(episode))))return;
        const guardT = this.titleById(titleId);
        if (guardT && episode && this.isUpcomingEp(guardT, episode, this.currentTitleId === titleId ? this.epDataFor(episode) : null)) return;
        /* Addon chips from the first frame (2026-10-26, iOS
           report): the chips row used to wait for loadStreams'
           heal + ID-bridge phases, so during the opening seconds
           of a search no installed addon showed at all — just the
           "Fetching…" text. Seeding the list synchronously here
           means every installed addon shows with its spinning
           circle for the WHOLE search, from tap to results. */
        const seedAddons = titleId==='ganime_demo'?this._demoSourceGroups(episode).map(g=>g.addon):Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this.streamsState = { titleId, episode: episode || null, groups: [], flat: [], loading: true, tab: 'all', supportedOnly: false, addons: seedAddons };
        this.navigate('screen-streams');
        this.renderStreams();
        this.loadStreams();
    },

    /* Item 8 helpers: identity, ranking, background heal. */
    _streamKey(s) {
        if (!s) return '';
        if (s.url) return 'url:' + String(s.url).trim();
        if (s.infoHash) {
            const fi = (s.fileIdx !== undefined && s.fileIdx !== null) ? s.fileIdx
                : ((s.behaviorHints || {}).fileIdx !== undefined ? s.behaviorHints.fileIdx : '');
            return 'hash:' + String(s.infoHash).toLowerCase() + ':' + fi;
        }
        if (s.externalUrl) return 'ext:' + String(s.externalUrl).trim();
        return 'name:' + (s.name || '') + '|' + (s.title || s.description || '');
    },

    _streamResolution(s) {
        const text = ((s && s.name) || '') + ' ' + ((s && s.title) || '') + ' ' + ((s && s.description) || '') + ' ' + ((s && (s.filename || s.behaviorHints?.filename)) || '');
        if (/(?:^|[^a-z0-9])(4320p?|7680x4320|8k)(?=$|[^a-z0-9])/i.test(text)) return 4320;
        if (/(?:^|[^a-z0-9])(2160p?|3840x2160|4k|uhd)(?=$|[^a-z0-9])/i.test(text)) return 2160;
        if (/(?:^|[^a-z0-9])1440p?(?=$|[^a-z0-9])/i.test(text)) return 1440;
        if (/(?:^|[^a-z0-9])1080p?(?=$|[^a-z0-9])/i.test(text)) return 1080;
        if (/(?:^|[^a-z0-9])720p?(?=$|[^a-z0-9])/i.test(text)) return 720;
        if (/(?:^|[^a-z0-9])480p?(?=$|[^a-z0-9])/i.test(text)) return 480;
        if (/(?:^|[^a-z0-9])360p?(?=$|[^a-z0-9])/i.test(text)) return 360;
        return 0;
    },

    _isLowRamIOS(nav) {
        const n = nav || (typeof navigator !== 'undefined' ? navigator : {});
        const ua = n.userAgent || '';
        const ios = /iPad|iPhone|iPod/.test(ua) || (n.platform === 'MacIntel' && Number(n.maxTouchPoints || 0) > 1);
        if (!ios) return false;
        const mem = Number(n.deviceMemory || 0);
        return !(mem >= 6);
    },

    isStreamHiddenForDevice(s, nav) {
        if (!this._isLowRamIOS(nav)) return false;
        const raw = ((s && s.name) || '') + ' ' + ((s && s.title) || '') + ' ' + ((s && s.description) || '') + ' ' + ((s && (s.filename || s.behaviorHints?.filename)) || '');
        return this._streamResolution(s) >= 4320 || /(?:^|[^a-z0-9])(4320p?|7680x4320|8k)(?=$|[^a-z0-9])/i.test(raw);
    },

    _streamSizeBytes(s) {
        const d = this.parseStreamDesc(s || {});
        const m = /([\d.]+)\s*([KMGT])B/i.exec(d.size || '');
        if (!m) return 0;
        const mult = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2].toUpperCase()] || 1;
        return parseFloat(m[1]) * mult;
    },

    /* Explainable rank, best first: browser-ready, resolution,
       seeders, size, then original addon order (stable seq).
       Groups themselves stay in the user's addon order. */
    _rankStreams(list) {
        return list.map((s, seq) => ({ s, seq })).sort((a, b) => {
            const sup = (this.isStreamSupported(b.s) ? 1 : 0) - (this.isStreamSupported(a.s) ? 1 : 0);
            if (sup) return sup;
            const res = this._streamResolution(b.s) - this._streamResolution(a.s);
            if (res) return res;
            const seed = (parseInt(String(this.parseStreamDesc(b.s).seeders || '0').replace(/,/g, ''), 10) || 0)
                - (parseInt(String(this.parseStreamDesc(a.s).seeders || '0').replace(/,/g, ''), 10) || 0);
            if (seed) return seed;
            const size = this._streamSizeBytes(b.s) - this._streamSizeBytes(a.s);
            if (size) return size;
            return a.seq - b.seq;
        }).map(x => x.s);
    },

    _dedupeStreams(list) {
        const seen = new Set();
        const out = [];
        for (const s of list || []) {
            const key = this._streamKey(s);
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            out.push(s);
        }
        return out;
    },

    /* Manifest heal runs in the BACKGROUND (never blocks opening
       streams), in parallel, at most once a week per addon —
       healedAt is stamped on success AND failure, so addons that
       legitimately declare no idPrefixes are not refetched on
       every open. Current search uses records as-is; the healed
       record benefits the next open. */
    _healAddonsInBackground(addons) {
        const WEEK = 7 * 24 * 60 * 60 * 1000;
        const stale = (addons || []).filter(a => a && a.manifestUrl && !(a.idPrefixes || []).length
            && (!a.healedAt || (Date.now() - a.healedAt) > WEEK));
        if (!stale.length) return;
        const getScope = () => this._addonScope
            ? this._addonScope()
            : { account: Storage._ownerSuffix ? Storage._ownerSuffix() : 'guest', profile: Storage.getActiveProfileId ? Storage.getActiveProfileId() : '', owner: Storage.getAddonOwnerId ? Storage.getAddonOwnerId() : (Storage.getActiveProfileId ? Storage.getActiveProfileId() : '') };
        const scopeLive = (sc) => {
            if (this._addonScopeLive) return this._addonScopeLive(sc);
            const now = getScope();
            return now.account === sc.account && now.profile === sc.profile && now.owner === sc.owner;
        };
        const sameAddon = (a, b) => {
            if (this._addonSame) return this._addonSame(a, b);
            const keyOf = x => x && (x.manifestUrl || x.id || x.uid);
            return !!a && !!b && keyOf(a) === keyOf(b) && (a.addedAt || 0) === (b.addedAt || 0);
        };
        const scope = getScope();
        this._addonHealInFlight = this._addonHealInFlight || new Set();
        const flightKey = a => scope.account + '|' + scope.owner + '|' + a.manifestUrl + '|' + (a.addedAt || 0);
        const todo = stale.filter(a => !this._addonHealInFlight.has(flightKey(a)));
        if (!todo.length) return;
        const tracked = todo.map(a => ({ key: flightKey(a), orig: Object.assign({}, a) }));
        tracked.forEach(t => this._addonHealInFlight.add(t.key));
        (async () => {
            try {
                const results = await Promise.allSettled(tracked.map(async (item) => {
                    const s = item.orig;
                    try {
                        const fresh = await Addons.fetchManifest(s.manifestUrl);
                        fresh.healedAt = Date.now();
                        return { orig: s, record: fresh };
                    } catch (e) {
                        return { orig: s, record: null };
                    }
                }));
                if (!scopeLive(scope)) return;
                try {
                    const all = Storage.getAddons(scope.owner);
                    if (!Array.isArray(all)) return;
                    let changed = false;
                    for (const r of results) {
                        if (r.status !== 'fulfilled') continue;
                        const at = all.findIndex(x => sameAddon(x, r.value.orig));
                        if (at < 0) continue;
                        const live = all[at];
                        if (r.value.record) {
                            all[at] = Object.assign({}, r.value.record, {
                                enabled: live.enabled,
                                addedAt: live.addedAt || 0,
                                updatedAt: live.updatedAt || 0,
                                healedAt: r.value.record.healedAt
                            });
                        } else {
                            all[at] = Object.assign({}, live, { healedAt: Date.now() });
                        }
                        changed = true;
                    }
                    if (changed && scopeLive(scope)) Storage.saveAddons(all, scope.owner);
                } catch (e) { /* healing is best-effort */ }
            } finally {
                tracked.forEach(t => this._addonHealInFlight.delete(t.key));
            }
        })();
    },

    async loadStreams() {
        const st = this.streamsState;
        if(st.titleId==='ganime_demo'){
            if(!this._demoEnabled())return;
            const groups=this._demoSourceGroups(st.episode);st.addons=groups.map(g=>g.addon);st.loading=true;this.renderStreams();
            await new Promise(resolve=>setTimeout(resolve,350));
            if(this.streamsState!==st)return;st.groups=groups;st.loading=false;this.renderStreams();return;
        }
        let t = this.titleById(st.titleId);
        const addons = Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this._healAddonsInBackground(addons);
        if (this.streamsState !== st) return;
        st.addons = addons;
        if (!addons.length) st.loading = false;
        this.renderStreams();
        if (t.isPlaceholder) {
            t = await this.ensureTitle(st.titleId);
            if (this.streamsState !== st) return;
            this.renderStreams();
        }
        if (!addons.length) return;
        let ids = { tt: null, kitsu: null, anilist: t.anilistId || null, mal: t.malId || null };
        try {
            ids = await Promise.race([
                this.resolveAddonIds(t),
                new Promise(resolve => setTimeout(() => resolve(ids), 6000))
            ]);
        } catch (e) { /* keep the fallback ids */ }
        if (this.streamsState !== st) return;
        /* Bounded concurrency across ALL candidate requests:
           addons and their ID forms run in parallel, but a user
           with many addons cannot fan out unbounded requests. */
        let active = 0;
        const waiters = [];
        const runLimited = async (fn) => {
            if (active >= 6) await new Promise(res => waiters.push(res));
            active++;
            try { return await fn(); }
            finally {
                active--;
                const next = waiters.shift();
                if (next) next();
            }
        };
        await Promise.allSettled(addons.map(async (addon, idx) => {
            const addonTypes = addon.types || [];
            const type = t.type === 'Movie' ? 'movie'
                : (addonTypes.includes('anime') && !addonTypes.includes('series')) ? 'anime' : 'series';
            const sids = this.streamIdsFor(addon, ids, t, st.episode);
            if (!sids.length) {
                st.groups.push({ addon, idx, streams: [], done: true, note: 'No compatible ID for this title — ' + addon.name + ' understands: ' + ((addon.idPrefixes || []).join(', ') || 'imdb ids') });
                if (this.streamsState === st) this.renderStreams();
                return;
            }
            /* Partial publish: group appears immediately and fills
               as each candidate settles, in stable ranked order.
               One candidate failing/timing out skips only itself. */
            const group = { addon, idx, streams: [], done: false, sidNote: 'Asked as ' + sids.join(' · ') };
            st.groups.push(group);
            const collected = [];
            let failures = 0;
            let firstError = null;
            await Promise.allSettled(sids.map(sid => runLimited(async () => {
                try {
                    const found = await Addons.getStreams(addon, type, sid, 25000);
                    for (const s of found || []) if (!this.isStreamHiddenForDevice(s)) collected.push(s);
                } catch (e) {
                    failures++;
                    if (!firstError) firstError = e;
                }
                group.streams = this._rankStreams(this._dedupeStreams(collected));
                /* Throttled publish: partial results appear fast
                   without a full DOM rebuild per candidate. */
                if (!st._renderTimer) {
                    st._renderTimer = setTimeout(() => {
                        st._renderTimer = null;
                        if (this.streamsState === st) this.renderStreams();
                    }, 200);
                }
            })));
            group.done = true;
            group.streams = this._rankStreams(this._dedupeStreams(collected));
            if (!group.streams.length && failures) {
                group.note = 'Could not fetch: ' + ((firstError && firstError.message) || 'addon did not answer');
            } else if (failures) {
                group.note = 'Some ID forms did not answer — showing what arrived.';
            }
            if (this.streamsState === st) this.renderStreams();
        }));
        st.loading = false;
        if (this.streamsState === st) this.renderStreams();
    },

    setStreamTab(tab) {
        if (!this.streamsState) return;
        this.streamsState.tab = tab;
        this.renderStreams();
    },

    /* Re-fetch every addon's streams from scratch. The old
       loadStreams' identity guard (streamsState === st) means
       any late reply from the previous fetch is ignored. */
    refreshStreams() {
        if (!this.streamsState) return;
        const { titleId, episode, tab, supportedOnly } = this.streamsState;
        const seedAddons = titleId==='ganime_demo'?this._demoSourceGroups(episode).map(g=>g.addon):Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this.streamsState = { titleId, episode, groups: [], flat: [], loading: true, tab, supportedOnly: !!supportedOnly, addons: seedAddons };
        this.renderStreams();
        this.loadStreams();
    },

    toggleSupportedFilter() {
        if (!this.streamsState) return;
        this.streamsState.supportedOnly = !this.streamsState.supportedOnly;
        this.renderStreams();
    },

    /* Browser-playable = a direct URL, not flagged notWebReady,
       and no surround codec in the release text (same regex the
       audio badges use — the filter is the badges, enforced). */
    isStreamSupported(s) {
        if (!s || !s.url || !/^https?:\/\//i.test(s.url)) return false;
        if ((s.behaviorHints || {}).notWebReady) return false;
        const fullText = ((s.name || '') + ' ' + (s.title || '') + ' ' + (s.description || '')).toLowerCase();
        return !/\b(eac3|e-ac-3|ac3|ac-3|dts|truehd|atmos|5\.1|7\.1)\b/i.test(fullText);
    },

    _pinnedSourcesKey: 'ganime_pinned_sources',
    _lastUsedKey: 'ganime_last_used_streams',
    _streamSort: 'best',
    _streamFilters: new Set(),

    _pinnedSources() {
        try {
            const v = (typeof Storage !== 'undefined' && Storage._read) ? Storage._read(this._pinnedSourcesKey, []) : JSON.parse(localStorage.getItem(this._pinnedSourcesKey) || '[]');
            return Array.isArray(v) ? v : [];
        } catch (e) { return []; }
    },
    togglePinSource(name) {
        if (!name || this.streamsState?.titleId === 'ganime_demo') return;
        const list = this._pinnedSources().slice();
        const idx = list.indexOf(name);
        const removing = idx >= 0;
        if (removing) list.splice(idx, 1);
        else list.push(name);
        let ok = true;
        try {
            if (typeof Storage !== 'undefined' && Storage._write) ok = Storage._write(this._pinnedSourcesKey, list) !== false;
            else localStorage.setItem(this._pinnedSourcesKey, JSON.stringify(list));
        } catch (e) { ok = false; }
        if (!ok) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not save pinned source. Check device storage.', 'error'); } catch (e) {}
            return;
        }
        try { if (typeof UI !== 'undefined' && UI.toast) UI.toast(removing ? `Unpinned "${name}"` : `Pinned "${name}" to top`, removing ? 'info' : 'success'); } catch (e) {}
        this.renderStreams();
    },
    _lastUsedMap() {
        try {
            const v = (typeof Storage !== 'undefined' && Storage._read) ? Storage._read(this._lastUsedKey, {}) : JSON.parse(localStorage.getItem(this._lastUsedKey) || '{}');
            return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
        } catch (e) { return {}; }
    },
    recordLastUsed(titleId, streamKey, label) {
        if (!titleId || !streamKey || titleId === 'ganime_demo') return;
        const map = Object.assign({}, this._lastUsedMap());
        map[titleId] = { key: streamKey, label: label || '', at: Date.now() };
        const keys = Object.keys(map);
        if (keys.length > 120) {
            keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0)).slice(0, keys.length - 120).forEach(k => delete map[k]);
        }
        try {
            if (typeof Storage !== 'undefined' && Storage._write) Storage._write(this._lastUsedKey, map);
            else localStorage.setItem(this._lastUsedKey, JSON.stringify(map));
        } catch (e) {}
    },
    setStreamSort(value) {
        const mode = ['best', 'quality', 'smallest', 'largest'].includes(value) ? value : 'best';
        this._streamSort = mode;
        if (this.streamsState) this.streamsState.sort = mode;
        this.renderStreams();
    },
    toggleStreamFilterChip(chip) {
        if (!chip) return;
        if (!(this._streamFilters instanceof Set)) this._streamFilters = new Set();
        if (this._streamFilters.has(chip)) this._streamFilters.delete(chip);
        else this._streamFilters.add(chip);
        this.renderStreams();
    },
    _streamSearchText(addon, s) {
        return (((addon && addon.name) || '') + ' ' + ((s && s.name) || '') + ' ' + ((s && s.title) || '') + ' ' + ((s && s.description) || '') + ' ' + ((s && (s.filename || s.behaviorHints?.filename)) || '')).toLowerCase();
    },
    _streamMatchesFilters(addon, s, filters, query) {
        const txt = this._streamSearchText(addon, s);
        if (filters && filters.size) {
            for (const f of filters) {
                const fl = String(f).toLowerCase();
                if (fl === '4k') { if (!/(?:^|[^a-z0-9])(4k|2160p?|3840x2160|uhd)(?=$|[^a-z0-9])/.test(txt)) return false; }
                else if (fl === 'multi') { if (!/multi|dual/.test(txt)) return false; }
                else if (fl === 'aac') { if (!/aac|opus|subsplease|erai-raws/.test(txt)) return false; }
                else if (!txt.includes(fl)) return false;
            }
        }
        const needle = String(query || '').trim().toLowerCase();
        if (needle && !txt.includes(needle)) return false;
        return true;
    },
    _sortStreamsForView(list, mode) {
        const items = (list || []).map((s, seq) => ({ s, seq }));
        if (mode === 'quality') {
            items.sort((a, b) => (this._streamResolution(b.s) - this._streamResolution(a.s)) || (a.seq - b.seq));
        } else if (mode === 'smallest') {
            const sizeOf = s => this._streamSizeBytes(s) || Number.MAX_SAFE_INTEGER;
            items.sort((a, b) => (sizeOf(a.s) - sizeOf(b.s)) || (a.seq - b.seq));
        } else if (mode === 'largest') {
            items.sort((a, b) => (this._streamSizeBytes(b.s) - this._streamSizeBytes(a.s)) || (a.seq - b.seq));
        } else {
            return this._rankStreams(list || []);
        }
        return items.map(x => x.s);
    },
    playBestStream() {
        const st = this.streamsState;
        const idx = (st && Array.isArray(st.flat)) ? st.flat.findIndex(x => x && x.stream && this.isStreamSupported(x.stream)) : -1;
        if (idx >= 0) this.playStreamAt(idx);
        else { try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('No browser-ready stream found — try External Player.', 'warn'); } catch (e) {} }
    },
    _mhSourceIcon(name){const paths={back:'<path d="m14 5-7 7 7 7"/>',refresh:'<path d="M20 7v5h-5M20 12a8 8 0 1 0-2 5"/>',filter:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',more:'<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||'')+'</svg>';},
    _updateStreamCardIdentity(card, flatIndex, s, isLastUsed) {
        if (!card) return;
        const unsupported = !!(s.behaviorHints || {}).notWebReady || !s.url;
        if (card.dataset.sourceIndex !== String(flatIndex)) {
            card.dataset.sourceIndex = String(flatIndex);
            card.setAttribute('onclick', unsupported ? `App.openStreamChoice(${flatIndex})` : `App.playStreamAt(${flatIndex})`);
            const playBtn = card.querySelector('.sc-play-btn');
            if (playBtn) playBtn.setAttribute('onclick', `event.stopPropagation(); App.playStreamAt(${flatIndex})`);
        }
        const badges = card.querySelector('.stream-badges');
        if (badges) {
            const existing = badges.querySelector('.ga-last-badge');
            if (isLastUsed && !existing) badges.insertAdjacentHTML('afterbegin', '<span class="stream-badge ga-last-badge">★ Last used</span>');
            else if (!isLastUsed && existing) existing.remove();
        }
    },
    renderStreams() {
        const box = document.getElementById('screen-streams');
        const st = this.streamsState;
        if (!box || !st) return;
        const t = this.titleById(st.titleId);
        if(!t)return;
        if (!(this._streamFilters instanceof Set)) this._streamFilters = new Set();
        const sortMode = ['best', 'quality', 'smallest', 'largest'].includes(st.sort || this._streamSort) ? (st.sort || this._streamSort) : 'best';
        st.sort = sortMode;
        const pinned = this._pinnedSources();
        const lastEntry = this._lastUsedMap()[st.titleId] || null;
        const lastKey = lastEntry && lastEntry.key ? String(lastEntry.key) : '';
        const filtersOpen=!!box.querySelector?.('.mh-source-filter[open]');
        const previousSourceAnchor=this._activePopover?.id==='sourceActionsPopover'?this._activePopover.anchor:null;
        const previousSourceKey=previousSourceAnchor?.closest('.stream-card')?.dataset.streamKey||'';
        const rawGroups = st.groups.slice().sort((a, b) => {
            const ap = pinned.includes(a.addon.name) ? 1 : 0;
            const bp = pinned.includes(b.addon.name) ? 1 : 0;
            return (bp - ap) || (a.idx - b.idx);
        });
        /* Cross-addon dedupe: identical stream (same URL, or same
           infoHash+fileIdx) shows once, under the earliest addon
           in the displayed order. */
        const _seenGlobal = new Set();
        const groups = rawGroups.map(g => Object.assign({}, g, {
            streams: (g.streams || []).filter(s => {
                if (this.isStreamHiddenForDevice(s)) return false;
                const key = this._streamKey(s);
                if (key && _seenGlobal.has(key)) return false;
                if (key) _seenGlobal.add(key);
                return true;
            })
        }));
        const total = groups.reduce((n, g) => n + g.streams.length, 0);
        const supportedTotal = groups.reduce((n, g) => n + g.streams.filter(s => this.isStreamSupported(s)).length, 0);
        st.flat = [];
        const visible = st.tab === 'all' ? groups : groups.filter(g => g.idx === st.tab);
        const filterGroupStreams = (g) => {
            let list = g.streams;
            if (st.supportedOnly) list = list.filter(s => this.isStreamSupported(s));
            if (this._streamFilters.size || (st.query && String(st.query).trim())) {
                list = list.filter(s => this._streamMatchesFilters(g.addon, s, this._streamFilters, st.query));
            }
            return this._sortStreamsForView(list, sortMode);
        };
        const pinBtnHTML = (g) => (st.titleId !== 'ganime_demo' && g.addon && g.addon.name)
            ? `<button type="button" class="ga-pin-btn ${pinned.includes(g.addon.name) ? 'on' : ''}" title="${pinned.includes(g.addon.name) ? 'Unpin source' : 'Pin source to top'}" onclick="event.stopPropagation(); App.togglePinSource(${this.esc(JSON.stringify(g.addon.name))})">${pinned.includes(g.addon.name) ? '📌 Pinned' : 'Pin'}</button>`
            : '';
        const groupHeadHTML = (g, shownLen) => `
                <div class="stream-group-head">
                    ${(g.addon.logo && /^https?:\/\//i.test(g.addon.logo)) ? `<img class="stream-group-logo" src="${this.esc(g.addon.logo)}" alt="" loading="lazy" decoding="async">` : ''}
                    <span>${this.esc(g.addon.name)}</span>
                    <span class="version-chip">${shownLen}${st.supportedOnly ? ' / ' + g.streams.length : ''} ${shownLen===1?'source':'sources'}</span>
                    ${pinBtnHTML(g)}
                </div>`;
        const groupEmptyHTML = (g) => g.note
            ? `<p class="text-secondary stream-group-note">${this.esc(g.note)}</p>`
            : `<p class="text-secondary stream-group-note">${(st.supportedOnly || this._streamFilters.size || (st.query && st.query.trim())) && g.streams.length ? 'No matching streams here — adjust filters to see all.' : 'No streams found for this title.'}</p>`;
        const buildGroupInnerHTML = (g, shownStreams) => `
                ${groupHeadHTML(g, shownStreams.length)}
                ${g.note ? `<p class="text-secondary stream-group-note">${this.esc(g.note)}</p>` : ''}
                ${shownStreams.map(s => this.streamCardHTML(g.addon, s, st, lastKey)).join('')}
                ${!g.note && !shownStreams.length ? groupEmptyHTML(g) : ''}`;
        const smartChips = ['4K', '1080p', '720p', 'AAC', 'HEVC', 'Sub', 'Dub', 'Multi'];
        const sortChoices = [['best','Best match'],['quality','Highest quality'],['smallest','Smallest file'],['largest','Largest file']];
        const smartHTML = `
            <div class="ga-stream-smartbar">
                <span class="mh-filter-label">Sort by</span>
                <div class="mh-source-sort-options" role="group" aria-label="Sort streams">
                    ${sortChoices.map(([value,label])=>`<button type="button" class="ftab ${sortMode===value?'active':''}" data-source-sort="${value}" aria-pressed="${sortMode===value}" onclick="App.setStreamSort('${value}')">${label}</button>`).join('')}
                </div>
                <span class="mh-filter-label">Format & language</span>
                <div class="ga-filter-chips">${smartChips.map(c => `<button type="button" class="ftab ${this._streamFilters.has(c) ? 'active' : ''}" data-sf="${c}" aria-pressed="${this._streamFilters.has(c)}" onclick="App.toggleStreamFilterChip('${c}')">${c}</button>`).join('')}</div>
            </div>
            <button type="button" id="gaPlayBestBtn" class="btn-primary btn-xs mh-source-best" onclick="App.playBestStream()">Play best</button>`;
        const shownByGroup = visible.map(g => ({ g, shownStreams: filterGroupStreams(g) }));
        const shownCount = shownByGroup.reduce((n, x) => n + x.shownStreams.length, 0);
        const browserReadyCount = shownByGroup.reduce((n, x) => n + x.shownStreams.filter(s => this.isStreamSupported(s)).length, 0);
        const choices=[{key:'all',name:'All sources',count:st.supportedOnly?supportedTotal:total},...st.addons.map((addon,i)=>{const g=groups.find(g=>g.idx===i&&g.done!==false);return {key:i,name:addon.name,count:g?(st.supportedOnly?g.streams.filter(x=>this.isStreamSupported(x)).length:g.streams.length):null};})];
        const renderKey=`${st.titleId}|${st.episode||1}|${st.tab}|${st.supportedOnly?1:0}|${st.addons.length>0?1:0}`;
        const existingList=box.querySelector?.('#streamList');
        // Incremental path: keep scroll, tabs, filter drawer, and open card menus intact during progressive addon loads, sorting, pinning, and filtering.
        if (existingList && box.dataset?.renderKey === renderKey && st.addons.length && visible.length) {
            const refreshBtn=box.querySelector('.mh-source-refresh');
            if (refreshBtn) {
                refreshBtn.disabled=!!st.loading;
                refreshBtn.innerHTML=st.loading?'<span class="chip-spin"></span>':this._mhSourceIcon('refresh');
            }
            const statusEl=box.querySelector('.mh-source-results-head [role="status"]');
            if (statusEl) {
                statusEl.textContent=st.loading?'Loading…':shownCount+' '+(shownCount===1?'source':'sources')+' · '+browserReadyCount+' browser-ready';
            }
            const tabBtns=box.querySelectorAll('.mh-source-wide-tabs .ftab');
            choices.forEach((c,idx)=>{
                const btn=tabBtns[idx];
                if (!btn) return;
                const next=this.esc(c.name)+(c.count===null?' <span class="chip-spin"></span>':' · '+c.count);
                if (btn.innerHTML!==next) btn.innerHTML=next;
            });
            const compatBtn=box.querySelectorAll('.mh-source-compat .ftab')[1];
            if (compatBtn) compatBtn.textContent=`Compatible · ${supportedTotal}`;
            box.querySelectorAll('[data-source-sort]').forEach(btn => {
                const active = btn.dataset.sourceSort === sortMode;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-pressed', String(active));
            });
            box.querySelectorAll('[data-sf]').forEach(btn => {
                const active = this._streamFilters.has(btn.dataset.sf);
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-pressed', String(active));
            });
            // Remove initial "Fetching streams…" placeholder once groups arrive.
            if (!existingList.querySelector('.stream-group')) existingList.innerHTML='';
            const keepIdxs=new Set(visible.map(g=>String(g.idx)));
            existingList.querySelectorAll('.stream-group[data-group-idx]').forEach(el=>{
                if (!keepIdxs.has(el.dataset.groupIdx)) el.remove();
            });
            const orderedGroups = [];
            shownByGroup.forEach(({ g, shownStreams })=>{
                const gKey=String(g.idx);
                const isPinned=pinned.includes(g.addon.name);
                let gEl=existingList.querySelector(`.stream-group[data-group-idx="${gKey}"]`);
                const streamSig=shownStreams.map(s=>this._streamKey(s)||s.name||'').join('|')+'::'+(g.note||'')+'::'+(g.done!==false?1:0)+'::'+(isPinned?1:0)+'::'+sortMode+'::'+lastKey;
                if (!gEl) {
                    gEl=document.createElement('div');
                    gEl.className=`stream-group ${shownStreams.length===1&&!g.note?'mh-source-single':''}`;
                    gEl.dataset.groupIdx=gKey;
                    gEl.dataset.streamSig=streamSig;
                    gEl.innerHTML=buildGroupInnerHTML(g,shownStreams);
                    existingList.appendChild(gEl);
                } else {
                    const nextCls=`stream-group ${shownStreams.length===1&&!g.note?'mh-source-single':''}`;
                    if (gEl.className!==nextCls) gEl.className=nextCls;
                    const headEl = gEl.querySelector('.stream-group-head');
                    if (headEl) {
                        const countChip = headEl.querySelector('.version-chip');
                        const nextCount = `${shownStreams.length}${st.supportedOnly ? ' / ' + g.streams.length : ''} ${shownStreams.length===1?'source':'sources'}`;
                        if (countChip && countChip.textContent !== nextCount) countChip.textContent = nextCount;
                        const pinBtn = headEl.querySelector('.ga-pin-btn');
                        if (pinBtn) {
                            pinBtn.classList.toggle('on', isPinned);
                            const nextTitle = isPinned ? 'Unpin source' : 'Pin source to top';
                            const nextLabel = isPinned ? '📌 Pinned' : 'Pin';
                            if (pinBtn.title !== nextTitle) pinBtn.title = nextTitle;
                            if (pinBtn.textContent !== nextLabel) pinBtn.textContent = nextLabel;
                        }
                    }
                    // Reconcile cards strictly by stable data-stream-key (never DOM position!).
                    const cardByKey = new Map();
                    const prevCards = Array.from(gEl.querySelectorAll('.stream-card[data-stream-key]'));
                    prevCards.forEach(c => {
                        const k = c.dataset.streamKey;
                        if (k && !cardByKey.has(k)) cardByKey.set(k, c);
                    });
                    const nextCardKeys = new Set();
                    const orderedCards = [];
                    shownStreams.forEach(s => {
                        const key = this._streamKey(s) || '';
                        const existingCard = key ? cardByKey.get(key) : null;
                        if (existingCard && !nextCardKeys.has(key)) {
                            const flatIndex = st.flat.length;
                            st.flat.push({ addon: g.addon, stream: s });
                            this._updateStreamCardIdentity(existingCard, flatIndex, s, !!(lastKey && key === lastKey));
                            nextCardKeys.add(key);
                            orderedCards.push(existingCard);
                        } else {
                            const tmp = document.createElement('div');
                            tmp.innerHTML = this.streamCardHTML(g.addon, s, st, lastKey);
                            const freshCard = tmp.firstElementChild;
                            if (freshCard) {
                                if (key) nextCardKeys.add(key);
                                orderedCards.push(freshCard);
                            }
                        }
                    });
                    gEl.querySelectorAll('.stream-card').forEach(c => {
                        if (!orderedCards.includes(c)) c.remove();
                    });
                    const currentCards = Array.from(gEl.querySelectorAll('.stream-card'));
                    const cardsInOrder = currentCards.length === orderedCards.length
                        && currentCards.every((c, i) => c === orderedCards[i]);
                    if (!cardsInOrder) {
                        orderedCards.forEach(c => gEl.appendChild(c));
                    }
                    // Reconcile group note / empty message only when changed.
                    const noteSig = g.note ? ('note:' + g.note) : (!shownStreams.length ? ('empty:' + ((st.supportedOnly || this._streamFilters.size || (st.query && st.query.trim())) && g.streams.length ? 'filtered' : 'none')) : '');
                    if (gEl.dataset.noteSig !== noteSig) {
                        gEl.querySelectorAll('p.text-secondary').forEach(n => {
                            if (n.classList?.contains('stream-group-note') || n.parentElement === gEl) n.remove();
                        });
                        if (g.note) {
                            const p = document.createElement('p');
                            p.className = 'text-secondary stream-group-note';
                            p.textContent = g.note;
                            if (headEl && headEl.nextSibling) gEl.insertBefore(p, headEl.nextSibling);
                            else gEl.appendChild(p);
                        } else if (!shownStreams.length) {
                            const tmpN = document.createElement('div');
                            tmpN.innerHTML = groupEmptyHTML(g);
                            if (tmpN.firstElementChild) gEl.appendChild(tmpN.firstElementChild);
                        }
                        gEl.dataset.noteSig = noteSig;
                    }
                    gEl.dataset.streamSig = streamSig;
                }
                orderedGroups.push(gEl);
            });
            // Reorder group nodes only when their pinned/index order actually changed.
            const currentGroups = Array.from(existingList.querySelectorAll('.stream-group[data-group-idx]'));
            const groupsInOrder = currentGroups.length === orderedGroups.length
                && currentGroups.every((el, i) => el === orderedGroups[i]);
            if (!groupsInOrder) {
                orderedGroups.forEach(el => existingList.appendChild(el));
            }
            if(previousSourceAnchor&&!previousSourceAnchor.isConnected){this.closePopover(false,true);const card=previousSourceKey&&[...existingList.querySelectorAll('.stream-card[data-stream-key]')].find(c=>c.dataset.streamKey===previousSourceKey);const trigger=card?.querySelector('.ga-source-more-trigger');if(trigger?.getClientRects().length)this.openSourceActions({currentTarget:trigger});}
            return;
        }
        const listHTML = (!st.loading && !st.addons.length) ? `
            <div class="mh-source-empty" role="status">
                <strong>No supported add-ons found</strong>
                <p>Available sources will appear when supported add-ons are configured.</p>
                <button class="btn-primary" onclick="App.openAddonSettings()">Manage add-ons</button>
            </div>`
            : (st.loading && !groups.length)
            ? '<p class="text-secondary" style="margin-top:14px">Fetching streams from your addons…</p>'
            : shownByGroup.map(({ g, shownStreams }) => {
                const isPinned = pinned.includes(g.addon.name);
                const streamSig = shownStreams.map(s=>this._streamKey(s)||s.name||'').join('|')+'::'+(g.note||'')+'::'+(g.done!==false?1:0)+'::'+(isPinned?1:0)+'::'+sortMode+'::'+lastKey;
                return `<div class="stream-group ${shownStreams.length===1&&!g.note?'mh-source-single':''}" data-group-idx="${g.idx}" data-stream-sig="${this.esc(streamSig)}">${buildGroupInnerHTML(g, shownStreams)}</div>`;
            }).join('');
        const tabScroll=box.querySelector?.('.mh-source-wide-tabs')?.scrollLeft||0;
        const choiceButtons=choices.map(c=>`<button type="button" class="ftab ${c.key===st.tab?'active':''}" aria-pressed="${c.key===st.tab}" onclick="App.setStreamTab(${c.key==='all'?"'all'":c.key})">${this.esc(c.name)}${c.count===null?' <span class="chip-spin"></span>':' · '+c.count}</button>`).join('');
        if (box.dataset) box.dataset.renderKey = renderKey;
        if(previousSourceAnchor)this.closePopover(false,true);
        box.innerHTML = `
        <div class="screen-pad mh-sources-pad">
          <header class="mh-sources-heading"><button class="mh-source-icon" aria-label="Back to details" onclick="App.backToDetails()">${this._mhSourceIcon('back')}</button><h1>Sources</h1><button class="mh-source-icon mh-source-refresh" aria-label="Refresh sources" onclick="App.refreshStreams()" ${st.loading?'disabled':''}>${st.loading?'<span class="chip-spin"></span>':this._mhSourceIcon('refresh')}</button></header>
          <div class="mh-sources-split"><div class="mh-source-titlecard">${this._safeImgUrl(t.poster)?`<img class="streams-poster" src="${this.esc(this._safeImgUrl(t.poster))}" alt="" decoding="async">`:''}<div class="mh-source-titlecopy"><h2>${this.esc(t.title)}</h2><p>${t.type==='Movie'?'Movie':'Episode '+(st.episode||1)}</p>${t.demo?'<small>Preview test · Open-license samples · Simulated sources</small>':''}</div></div>
          <section class="mh-sources-results" aria-label="Available sources">
            <div class="mh-sources-toolbar">
              ${st.addons.length?`<div class="stream-tabs mh-source-wide-tabs" aria-label="Source groups">${choiceButtons}</div>`:''}
              <div class="streams-head-tools"><details class="mh-source-filter" ${filtersOpen?'open':''}><summary class="mh-source-icon" aria-label="Filters and sorting">${this._mhSourceIcon('filter')}</summary><button type="button" class="mh-source-filter-scrim" aria-label="Dismiss filters" tabindex="-1" onclick="this.closest(\'details\').open=false"></button><div class="mh-source-filter-body"><div class="mh-filter-heading"><h3>Filters & sorting</h3><button type="button" class="mh-source-icon mh-filter-close" aria-label="Close filters" onclick="this.closest(\'details\').open=false">✕</button></div><span class="mh-filter-label">Compatibility</span><div class="mh-source-compat"><button class="ftab ${!st.supportedOnly?'active':''}" aria-pressed="${!st.supportedOnly}" onclick="if(App.streamsState.supportedOnly)App.toggleSupportedFilter()">Any format</button><button class="ftab ${st.supportedOnly?'active':''}" aria-pressed="${!!st.supportedOnly}" onclick="if(!App.streamsState.supportedOnly)App.toggleSupportedFilter()">Compatible · ${supportedTotal}</button></div>${smartHTML}</div></details></div>
            </div>
            ${Storage.getSettings().streamsSearchBar?`<input class="app-input mh-source-search" type="search" aria-label="Filter sources" placeholder="Search sources" value="${this.esc(st.query||'')}" oninput="App.filterStreamCards(this.value)">`:''}
            <div class="mh-source-results-head"><span role="status">${st.loading?'Loading…':shownCount+' '+(shownCount===1?'source':'sources')+' · '+browserReadyCount+' browser-ready'}</span></div>
            <div id="streamList">${listHTML||'<p class="mh-source-empty">No matching sources.</p>'}</div>
          </section></div>
        </div>`;
        const sourceTabs=box.querySelector?.('.mh-source-wide-tabs');
        if(sourceTabs)sourceTabs.scrollLeft=tabScroll;
        const filterTools=box.querySelector?.('.streams-head-tools');
        const header=box.querySelector?.('.mh-sources-heading');
        const toolbar=box.querySelector?.('.mh-sources-toolbar');
        const refresh=box.querySelector?.('.mh-source-refresh');
        if(box._mhSourceMedia && box._mhSourceResize)box._mhSourceMedia.removeEventListener?.('change',box._mhSourceResize);
        if(typeof window!=='undefined'&&window.matchMedia&&filterTools&&header&&toolbar&&refresh){
            const media=window.matchMedia('(max-width:767px)');
            const moveFilter=()=>{if(media.matches)toolbar.prepend(filterTools);else toolbar.appendChild(filterTools);};
            box._mhSourceMedia=media;box._mhSourceResize=moveFilter;
            media.addEventListener?.('change',moveFilter);moveFilter();
        }
        if(box._mhSourceDismiss)box.removeEventListener?.('click',box._mhSourceDismiss,true);
        box._mhSourceDismiss=(ev)=>{const target=ev.target.closest?.('details');box.querySelectorAll?.('.mh-source-more[open],.mh-source-filter[open]').forEach(d=>{if(d!==target&&!d.contains(ev.target))d.open=false;});};
        box.addEventListener?.('click',box._mhSourceDismiss,true);
        box.onkeydown=(ev)=>{if(ev.key==='Escape'){const opened=box.querySelector?.('.mh-source-more[open],.mh-source-filter[open]');if(opened){opened.open=false;opened.querySelector('summary')?.focus();}}};
    },

    syncStreamsLayout() {
        const box = document.getElementById('screen-streams');
        if (!box || !box.classList?.contains?.('active-screen')) return;
        try { box._mhSourceResize?.(); } catch (_) {}
        try { void box.offsetWidth; } catch (_) {}
    },

    filterStreamCards(query) {
        if (!this.streamsState) return;
        this.streamsState.query = query;
        this.renderStreams();
    },

    parseStreamDesc(s) {
        const lines = (s.title || s.description || '').split('\n').map(x => x.trim()).filter(Boolean);
        const out = { file: '', seeders: '', size: '', source: '', info: [] };
        lines.forEach((rawLine, i) => {
            const line = rawLine.replace(/️/g, '');
            if (/👤|💾|⚙/.test(line)) {
                const seed = /👤\s*([\d,]+)/.exec(line);
                const size = /💾\s*([\d.]+\s*[KMGT]B)/i.exec(line);
                const src = /⚙\s*([A-Za-z0-9._-]+)/.exec(line);
                if (seed) out.seeders = seed[1];
                if (size) out.size = size[1].replace(/\s+/g, ' ');
                if (src && !out.source) out.source = src[1];
            } else if (i === 0 && !out.file) {
                out.file = line;
            } else {
                out.info.push(line);
            }
        });
        return out;
    },

    streamCardHTML(addon, s, st, lastKey) {
        const flatIndex = st.flat.length;
        st.flat.push({ addon, stream: s });
        const playable = !!s.url;
        const nameParts = (s.name || addon.name).split('\n');
        const addonName = nameParts[0] || addon.name;
        const res = this._streamResolution(s);
        const rawQuality = (nameParts[1] || '').trim();
        const quality = res === 4320 && (!rawQuality || /\b(2160p?|4k|uhd)\b/i.test(rawQuality)) ? '4320p' : rawQuality;
        const qClass = res >= 2160 || /8k|4320|4k|2160/i.test(quality) ? 'q-gold' : /1080/.test(quality) ? 'q-blue' : /720/.test(quality) ? 'q-grey' : 'q-plain';
        const d = this.parseStreamDesc(s);
        const hints = s.behaviorHints || {};
        const fullText = ((s.name || '') + ' ' + (s.title || '') + ' ' + (s.description || '')).toLowerCase();
        const isBetaTier = res >= 1440;
        const badAudio = /\b(eac3|e-ac-3|ac3|ac-3|dts|truehd|atmos|5\.1|7\.1)\b/i.test(fullText);
        const goodAudio = /\b(aac|opus|subsplease|erai-raws|horriblesubs)\b/i.test(fullText);
        const unsupported = !!hints.notWebReady || !playable;
        const cardAction = unsupported ? `App.openStreamChoice(${flatIndex})` : `App.playStreamAt(${flatIndex})`;
        const streamKey = this._streamKey(s) || '';
        const isLastUsed = !!(lastKey && streamKey && streamKey === lastKey);
        return `
            <div class="stream-card compact-row ${playable ? 'is-direct' : ''}" data-source-index="${flatIndex}" data-stream-key="${this.esc(streamKey)}" ${cardAction ? `onclick="${cardAction}"` : ''}>
                <div class="sc-right-body">
                    <div class="sc-top">
                        <span class="sc-addon">${this._escEp(addonName)}</span>
                        ${quality && !addonName.toLowerCase().includes(quality.toLowerCase()) ? `<span class="sc-quality ${qClass}">${this._escEp(quality)}</span>` : ''}
                        ${d.source ? `<span class="sc-source">${this._escEp(d.source)}</span>` : ''}
                        ${d.seeders ? `<span class="sc-stat"><span class="sc-stat-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg></span>${d.seeders}</span>` : ''}
                        ${d.size ? `<span class="sc-stat"><span class="sc-stat-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M4 14h16M8 17h2"/></svg></span>${d.size}</span>` : ''}
                    </div>
                    ${d.file ? `<div class="sc-file">${this._escEp(d.file)}</div>` : ''}
                    ${d.info.length ? `<div class="sc-info">${d.info.map(x => this._escEp(x)).join(' · ')}</div>` : ''}
                    <div class="stream-badges">
                        ${isLastUsed ? '<span class="stream-badge ga-last-badge">★ Last used</span>' : ''}
                        ${isBetaTier ? '<span class="stream-badge" style="color:#ffd34d; border-color:#ffd34d44">Beta</span>' : ''}
                        ${hints.notWebReady ? '<span class="stream-badge warn">Video may not work in this browser</span>' : ''}
                        ${badAudio ? '<span class="stream-badge warn">Surround audio (EAC3/5.1) — silent in browser, use MPV/VLC</span>' : ''}
                        ${goodAudio && !badAudio ? '<span class="stream-badge" style="color:#4ade80; border-color:#4ade8044">✓ Browser audio ready (AAC)</span>' : ''}
                        ${hints.bingeGroup ? `<span class="stream-badge">Binge: ${this._escEp(hints.bingeGroup)}</span>` : ''}
                        ${!playable && s.infoHash ? '<span class="stream-badge">Torrent — magnet only</span>' : ''}
                    </div>
                </div>
                <div class="sc-side-actions">
                    ${playable ? `<button class="btn-primary sc-play-btn" onclick="event.stopPropagation(); App.playStreamAt(${flatIndex})" title="Play stream">▶ ${st.titleId==='ganime_demo'?'Preview':'Play'}</button>` : ''}
                    ${playable||s.infoHash||s.externalUrl?`<div class="mh-source-more"><button type="button" class="mh-source-icon ga-source-more-trigger" aria-label="Source actions" aria-haspopup="menu" aria-expanded="false" onclick="App.openSourceActions(event)">${this._mhSourceIcon('more')}</button></div>`:''}
                </div>
            </div>`;
    },

    openSourceActions(ev) {
        ev?.stopPropagation?.();
        const anchor=ev?.currentTarget,card=anchor?.closest('.stream-card'),st=this.streamsState;
        const index=Number(card?.dataset.sourceIndex),entry=st?.flat?.[index];if(!anchor||!entry)return;
        const key=card.dataset.streamKey;
        const currentIndex=()=>{
            if(this.streamsState!==st||!card.isConnected)return -1;
            const i=Number(card.dataset.sourceIndex),current=st.flat[i];
            return current&&(!key||this._streamKey(current.stream)===key)?i:-1;
        };
        const items=[];
        if(entry.stream.url)items.push({label:'Copy link',onClick:e=>{const i=currentIndex();if(i>=0)this.copyStreamLinkAt(i,e);}});
        if(entry.stream.url)items.push({label:'External player',onClick:()=>{const i=currentIndex();if(i>=0&&st.flat[i]?.stream?.url&&typeof PlayerPlus!=='undefined'&&PlayerPlus.openExternalPicker)PlayerPlus.openExternalPicker(st.flat[i].stream.url);}});
        if(entry.stream.infoHash)items.push({label:'Copy magnet',onClick:e=>{const i=currentIndex();if(i>=0)this.copyMagnetAt(i,e);}});
        if(entry.stream.externalUrl)items.push({label:'Open external',onClick:()=>{const i=currentIndex();if(i>=0)this.openExternalAt(i);}});
        if(items.length)this.openPopover({anchor,id:'sourceActionsPopover',ariaLabel:'Source actions',align:'end',items});
    },

    playStreamAt(i) {
        const st = this.streamsState;
        const entry = st && st.flat[i];
        if (!entry || !entry.stream.url || !/^https?:\/\//i.test(entry.stream.url)) return;
        this.recordLastUsed(st.titleId, this._streamKey(entry.stream), entry.addon && entry.addon.name);
        const t = this.titleById(st.titleId);
        const label = t.title + (st.episode ? ' · Episode ' + st.episode : '');
        Player.open(entry.stream.url, label, entry.stream);
    },

    /* Tapping an UNSUPPORTED stream (addon-flagged not web-ready,
       or no direct URL — magnet/external only) pops a small
       choice window, Gemini-style: the user picks how to proceed
       instead of the app forcing a path.
         ▶ Play in player — try it in the built-in player anyway
           (shown whenever the stream carries a playable URL).
         ↗ Redirect — hand the link off outside the app: magnet →
           torrent client, externalUrl → that page, direct URL →
           the raw link in a new tab (external players pick it up).
       Redirect is always offered; Play only when a URL exists —
       a magnet has nothing the browser could play. */
    openStreamChoice(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry) return;
        const s = entry.stream;
        const d = this.parseStreamDesc(s);
        this.openModal(`
            <h3 class="modal-title">${this._escEp(entry.addon.name)} — may not play in the browser</h3>
            ${d.file ? `<p class="text-secondary" style="word-break:break-all">${this._escEp(d.file)}</p>` : ''}
            ${(d.seeders || d.size) ? `<p class="text-secondary">${d.seeders ? '👤 ' + d.seeders + ' seeders' : ''}${d.seeders && d.size ? ' · ' : ''}${d.size ? '💾 ' + d.size : ''}</p>` : ''}
            ${s.url ? `<button class="btn-primary" onclick="App.closeModal(); App.playStreamAt(${i})">▶ Play in player</button>` : ''}
            <button class="btn-secondary" onclick="App.redirectStreamAt(${i})">↗ Redirect</button>
            ${s.infoHash ? `<button class="btn-secondary" onclick="App.copyMagnetAt(${i}, event)">Copy magnet link</button>` : ''}
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    /* The Redirect half of the choice popup: hand the stream's
       link to whatever lives outside the app. */
    redirectStreamAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry) return;
        const s = entry.stream;
        this.closeModal();
        if (s.infoHash && !s.url) { this.openMagnetAt(i); return; }
        if (s.externalUrl && /^https?:\/\//i.test(s.externalUrl)) { window.open(s.externalUrl, '_blank', 'noopener,noreferrer'); return; }
        if (s.url && /^https?:\/\//i.test(s.url)) window.open(s.url, '_blank', 'noopener,noreferrer');
    },

    openMagnetAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.infoHash) return;
        const a = document.createElement('a');
        a.href = 'magnet:?xt=urn:btih:' + entry.stream.infoHash;
        document.body.appendChild(a);
        a.click();
        a.remove();
    },

    openExternalAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (entry && entry.stream.externalUrl && /^https?:\/\//i.test(entry.stream.externalUrl)) window.open(entry.stream.externalUrl, '_blank', 'noopener,noreferrer');
    },

    async copyMagnetAt(i, ev) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.infoHash) return;
        const magnet = 'magnet:?xt=urn:btih:' + entry.stream.infoHash;
        const btn = ev && ev.target;
        const done = label => {
            if (!btn) return;
            const old = btn.textContent;
            btn.textContent = label;
            setTimeout(() => { btn.textContent = old; }, 1800);
        };
        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(magnet); copied = true; } catch (e) { copied = false; }
        }
        if (copied) done('Copied ✓');
        else window.prompt('Copy this magnet link:', magnet);
    },

    /* Copy Link on stream cards (Fix 6d): copies the stream's
       direct URL — the handoff external players want. */
    async copyStreamLinkAt(i, ev) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.url) return;
        const btn = ev && ev.target;
        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(entry.stream.url); copied = true; } catch (e) { copied = false; }
        }
        if (copied && btn) {
            const old = btn.textContent;
            btn.textContent = 'Copied ✓';
            setTimeout(() => { btn.textContent = old; }, 1800);
        } else if (!copied) {
            window.prompt('Copy this stream link:', entry.stream.url);
        }
    },

    openAddonSettings() {
        this.navigate('screen-profile');
        this.openSettingsPage('addons');
    },

    closePlayer() {
        Player.close();
    },

});
