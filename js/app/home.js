// App feature module — loaded in index.html order.
Object.assign(App, {
    heroTitles() {
        if (this.heroList && this.heroList.length) return this.heroList;
        return Config.HERO_IDS.map(id => this.titleById(id));
    },

    /* Shared artwork: reserved geometry, immediate color/initial, async sharp
       image, optional ambient fill only after a portrait image has loaded.
       Never fetch a second thumbnail solely for the placeholder. */
    artworkHTML(t, {landscape=false, eager=false, cls='', preferred='', fallback='', mobilePreferred=''}={}) {
        const poster=this._safeImgUrl(t.poster||t.posterXL), cover=this._safeImgUrl(t.cover);
        const first=this._safeImgUrl(preferred)||(landscape?cover||poster:poster||cover);
        const second=this._safeImgUrl(fallback)||(first===poster?cover:poster);
        const letter=this.esc(String(t.title||'?').charAt(0));
        const hue=Number.isFinite(Number(t.hue))?((Number(t.hue)%360)+360)%360:220;
        const mobile=this._safeImgUrl(mobilePreferred)||first;
        const responsive=!!(first&&mobile&&mobile!==first);
        const image=first?'<img class="ga-art-img poster-img" src="'+this.esc(mobile)+'" data-primary="'+this.esc(first)+'" data-fallback="'+this.esc(second&&second!==first?second:'')+'" alt="" loading="'+(eager?'eager':'lazy')+'" decoding="async" '+(eager?'fetchpriority="high" ':'')+'onload="App.artworkLoaded(this)" onerror="App.artworkFailed(this)">':'';
        return '<span class="ga-artwork '+(landscape?'ga-art-wide ':'')+cls+'" style="--art-hue:'+hue+'" aria-hidden="true"><span class="ga-art-letter">'+letter+'</span>'+
            (responsive?'<picture class="ga-art-picture"><source media="(min-width:768px)" srcset="'+this.esc(first)+'">'+image+'</picture>':image)+'</span>';
    },
    artworkLoaded(img) {
        const slot=img.closest('.ga-artwork');if(!slot||!img.naturalHeight)return;
        if(slot.classList.contains('ga-art-wide')){
            const portrait=img.naturalWidth/img.naturalHeight<1.3;
            slot.classList.toggle('ga-art-contain',portrait);
            if(portrait){const url=this._safeImgUrl(img.currentSrc||img.src);if(url)slot.style.setProperty('--art-fill','url("'+url+'")');}
            else slot.style.removeProperty('--art-fill');
        }
        slot.classList.add('ga-art-ready');
    },
    artworkFailed(img) {
        const slot=img.closest('.ga-artwork');if(!slot)return;
        slot.classList.remove('ga-art-ready','ga-art-contain');slot.style.removeProperty('--art-fill');
        const current=this._safeImgUrl(img.currentSrc||img.src);
        const next=[this._safeImgUrl(img.dataset.primary),this._safeImgUrl(img.dataset.fallback)].find(url=>url&&url!==current);
        img.parentElement?.querySelector?.('source')?.remove();
        img.dataset.primary='';img.dataset.fallback='';
        if(next){img.src=next;return;}
        img.remove();
    },
    posterArt(t, cls, inner) {
        const landscape=Storage.getSettings().globalCatalogOrientation==='landscape';
        return '<div class="poster-art '+(cls||'')+'">'+this.artworkHTML(t,{landscape})+(inner||'')+'</div>';
    },

    /* Compatibility for older cached markup. */
    _posterImgError(img) {
        if (!img || !img.parentElement) return;
        const tile = img.parentElement;
        if (!img.dataset.retried) {
            img.dataset.retried = '1';
            img.src += (img.src.indexOf('?') !== -1 ? '&' : '?') + 'ganime-retry=1';
            return;
        }
        if (tile.dataset.lettered) return;
        tile.dataset.lettered = '1';
        img.remove();
        const letter=document.createElement('span');letter.textContent=img.dataset.letter||'?';tile.appendChild(letter);
    },

    posterCardHTML(t, badgeHTML) {
        const s=Storage.getSettings(),landscape=s.globalCatalogOrientation==='landscape';
        const artClass=landscape?'mh-art-wide-card':'';
        const meta=[Number(t.score)>0?'★ '+t.score:'',t.year&&t.year!=='—'?t.year:''].filter(Boolean).join(' · ');
        const entry=s.homeLibraryBadge!==false&&Storage.getLocalEntry(t.id);
        const badge=badgeHTML|| (entry&&entry.status?'<span class="mh-library-badge" aria-label="In library">'+this.npIcon('check')+'</span>':'');
        return `
            <div class="poster-card" data-tid="${this._sid(t.id)}" onclick="App.openDetails('${this._sid(t.id)}')"
                tabindex="0" role="button" onkeydown="if(event.key==='Escape'){App.hoverOut();event.stopPropagation();}else if(event.key==='Enter'||event.key===' '){event.preventDefault();App.hoverOut();App.openDetails('${this._sid(t.id)}');}"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()" onfocus="if(this.matches(':focus-visible'))App.hoverIn(this,'${this._sid(t.id)}',true)" onblur="App.hoverOut()">
                ${this.posterArt(t, artClass, badge)}
                <div class="poster-title">${this.esc(t.title)}</div>
                ${meta?`<div class="poster-meta">${this.esc(meta)}</div>`:''}
            </div>`;
    },

    /* ---------- Hover info panel (desktop, works everywhere) ---------- */
    hoverIn(el, id, keyboard=false) {
        if (!keyboard && (!window.matchMedia || !window.matchMedia('(hover:hover) and (pointer:fine)').matches)) return;
        const t = this.titleById(id);
        const panel = document.getElementById('hoverPanel');
        if (!t || !panel || !el) return;
        const seasonLine = t.season
            ? t.season.charAt(0) + t.season.slice(1).toLowerCase() + ' ' + t.year
            : String(t.year);
        let airingLine;
        if (t.nextEp && t.nextRelease) {
            const ms = new Date(t.nextRelease).getTime() - Date.now();
            const days = Math.floor(ms / 86400000);
            const hrs = Math.floor((ms % 86400000) / 3600000);
            airingLine = ms > 0
                ? `EP ${t.nextEp} airing in ${days > 0 ? days + 'd ' : ''}${hrs}h`
                : `EP ${t.nextEp} just aired`;
        } else {
            airingLine = t.scorePct ? '★ ' + t.scorePct + '%' : '★ ' + t.score;
        }
        const formatLabel = { TV: 'TV Show', MOVIE: 'Movie', TV_SHORT: 'TV Short', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' }[t.format] || t.type;
        const countLine = t.type === 'Movie'
            ? formatLabel + (t.duration ? ' • ' + t.duration + ' min' : '')
            : formatLabel + (this.episodeTotal(t) ? ' • ' + this.episodeTotal(t) + ' episodes' : ' • Ongoing');
        panel.innerHTML = `
            <div class="hover-season">${seasonLine}</div>
            <div class="hover-score">${airingLine}</div>
            ${t.studio ? `<div class="hover-studio">${this.esc(t.studio)}</div>` : ''}
            <div class="hover-count">${countLine}</div>
            ${(t.genres && t.genres.length) ? `<div class="hover-genres">${t.genres.map(g => `<span class="hover-pill">${this.esc(String(g).toLowerCase())}</span>`).join('')}</div>` : ''}`;
        const rect=el.getBoundingClientRect(),dock=document.getElementById('floatingNav');
        const nav=dock&&!dock.classList.contains('hidden')?dock.getBoundingClientRect():null;
        let low=8,high=window.innerHeight-8;
        if(nav&&nav.height>0){if(dock.classList.contains('pos-top'))low=Math.max(low,nav.bottom+8);else high=Math.min(high,nav.top-8);}
        panel.style.maxHeight=Math.max(0,high-low)+'px';
        panel.classList.remove('hidden');
        const {width:pw,height:ph}=panel.getBoundingClientRect();
        let left=rect.right+12;
        if(left+pw>window.innerWidth-8)left=rect.left-pw-12;
        left=Math.max(8,Math.min(left,window.innerWidth-pw-8));
        const top=Math.max(low,Math.min(rect.top,high-ph));
        panel.style.left=left+'px';panel.style.top=top+'px';
    },

    hoverOut() {
        const panel = document.getElementById('hoverPanel');
        if (panel) panel.classList.add('hidden');
    },

    homeCatalogNames(){
        return ['Trending Now','Popular This Season','Upcoming Next Season','All Time Popular','Top 100 Anime','Top 100 Movies'];
    },
    homeOrder(){
        const defaults=this.homeCatalogNames(),raw=Storage.getSettings().homeCatalogOrder;
        return [...new Set([...(Array.isArray(raw)?raw.filter(x=>defaults.includes(x)):[]),...defaults])];
    },
    homeHidden(){
        const h=Storage.getSettings().homeHiddenCatalogs;
        return Array.isArray(h)?h.filter(x=>this.homeCatalogNames().includes(x)):[];
    },
    _saveSetting(key, val) {
        if (typeof this.updateSetting === 'function') return this.updateSetting(key, val) !== false;
        if (Storage.updateSetting(key, val) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not save setting. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        return true;
    },
    homeMoveRow(i,delta){
        const rows=this.homeOrder(),j=i+delta;
        if(i<0||i>=rows.length||j<0||j>=rows.length)return;
        [rows[i],rows[j]]=[rows[j],rows[i]];
        if(!this._saveSetting('homeCatalogOrder',rows))return;
        this.renderRails();this.renderSettings();
    },
    homeToggleRow(i){
        const name=this.homeOrder()[i];if(!name)return;
        const h=this.homeHidden();
        if(!this._saveSetting('homeHiddenCatalogs',h.includes(name)?h.filter(x=>x!==name):[...h,name]))return;
        this.renderRails();this.renderSettings();
    },
    homeResetRows(){
        if(!this._saveSetting('homeCatalogOrder',[]))return;
        if(!this._saveSetting('homeHiddenCatalogs',[]))return;
        this.renderRails();this.renderSettings();
    },
    homeVisibleRails(rails){
        const order=this.homeOrder(),hidden=this.homeHidden();
        return rails.map((rail,i)=>({rail,i})).filter(x=>!hidden.includes(x.rail.title)).sort((a,b)=>{
            const rank=t=>order.includes(t)?order.indexOf(t):order.length;
            return rank(a.rail.title)-rank(b.rail.title)||a.i-b.i;
        });
    },
    homeHeroItems(){
        const s=Storage.getSettings();
        if(!this.liveRails?.length)return this.heroList||[];
        const source=this.liveRails.find(r=>r.title===s.homeHeroSource)||this.liveRails.find(r=>r.title==='Trending Now')||this.liveRails[0];
        const count=Math.max(3,Math.min(10,Number(s.homeHeroCount)||5));
        return (source.items||[]).filter(t=>t&&(t.poster||t.cover||t.posterXL)).slice(0,count);
    },
    homeScrollRail(btn,direction){
        const row=btn.closest('.home-section')?.querySelector('.rail-row');if(row)row.scrollBy({left:direction*Math.max(160,row.clientWidth*.8),behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    },
    homeStopHero(){
        clearInterval(this.heroTimer);this.heroTimer=null;
        this._heroPaused=false;
        if(typeof GAnimePlus!=='undefined')clearTimeout(GAnimePlus._trailerTimer);
        document.querySelectorAll('#homeHero .ga-hero-trailer').forEach(el=>el.remove());
    },
    renderHome() {
        this.renderHero();
        this.renderContinueWatching();
        this.renderCollections();
        this.renderRails();
        this.loadLiveHome();
    },

    /* Continue Watching is REAL now: it lists only titles the user
       has marked episodes on (the eye / tick), newest activity
       first — no watched titles, no section. Data comes from the
       watched store's meta snapshots, so cards render even before
       AniList rails land. */
    _cwToPosInt(v) {
        const n = Number(v);
        return (Number.isInteger(n) && n > 0) ? n : 0;
    },
    _cwIsEmptyTitle(s) {
        const t = String(s || '').trim();
        return !t || t === 'Unknown title' || t === 'Loading…';
    },
    _cwAliases(id, meta) {
        const out = [];
        const add = a => { if (a && !out.includes(a)) out.push(a); };
        const m = meta || {};
        const aId = this._cwToPosInt(m.anilistId);
        const mId = this._cwToPosInt(m.malId);
        if (aId) add('a:' + aId);
        if (mId) add('m:' + mId);
        const raw = String(id || '').trim();
        if (raw) {
            const ma = raw.match(/^a(\d+)$/i);
            const mm = raw.match(/^mal_(\d+)$/i);
            if (ma) { const n = this._cwToPosInt(ma[1]); if (n) add('a:' + n); }
            else if (mm) { const n = this._cwToPosInt(mm[1]); if (n) add('m:' + n); }
            add('id:' + raw.toLowerCase());
        }
        return out;
    },
    _cwParseBackfillId(id) {
        const raw = String(id || '').trim();
        const ma = raw.match(/^a(\d+)$/i);
        if (ma) { const n = this._cwToPosInt(ma[1]); if (n) return { kind: 'anilist', num: n, key: raw }; }
        const mm = raw.match(/^mal_(\d+)$/i);
        if (mm) { const n = this._cwToPosInt(mm[1]); if (n) return { kind: 'mal', num: n, key: raw }; }
        // local_<digits> and other ambiguous IDs must NEVER be guessed for live API lookup.
        return null;
    },
    _cwPickRichestMeta(...sources) {
        const out = {};
        const pickStr = field => {
            for (const src of sources) {
                if (!src) continue;
                const v = src[field];
                if (field === 'title') {
                    if (!this._cwIsEmptyTitle(v)) return String(v).trim();
                } else if (v != null && String(v).trim() !== '') {
                    return v;
                }
            }
            return '';
        };
        const pickMaxNum = (...fields) => {
            let best = 0;
            for (const src of sources) {
                if (!src) continue;
                for (const f of fields) {
                    const n = Number(src[f]);
                    if (isFinite(n) && n > best) best = n;
                }
            }
            return best;
        };
        const title = pickStr('title');
        if (title) out.title = title;
        const poster = pickStr('poster');
        if (poster) out.poster = poster;
        const cover = pickStr('cover');
        if (cover) out.cover = cover;
        const year = pickStr('year');
        if (year) out.year = year;
        const type = pickStr('type');
        if (type) out.type = type;
        const format = pickStr('format');
        if (format) out.format = format;
        const status = pickStr('status');
        if (status) out.status = status;
        const nextRelease = pickStr('nextRelease');
        if (nextRelease) out.nextRelease = nextRelease;
        const anilistId = pickMaxNum('anilistId');
        if (anilistId) out.anilistId = anilistId;
        const malId = pickMaxNum('malId');
        if (malId) out.malId = malId;
        const total = pickMaxNum('total', 'eps');
        if (total) out.total = total;
        const duration = pickMaxNum('duration');
        if (duration) out.duration = duration;
        const nextEp = pickMaxNum('nextEp');
        if (nextEp) out.nextEp = nextEp;
        const airingAt = pickMaxNum('airingAt');
        if (airingAt) out.airingAt = airingAt;
        for (const src of sources) {
            if (src && src.hue != null && isFinite(Number(src.hue))) { out.hue = Number(src.hue); break; }
        }
        return out;
    },
    _cwLookupCachedMeta(ids, meta) {
        if (typeof Storage === 'undefined' || typeof Storage.getCachedMeta !== 'function') return null;
        const candidates = new Set(ids || []);
        const m = meta || {};
        if (this._cwToPosInt(m.anilistId)) candidates.add('a' + this._cwToPosInt(m.anilistId));
        if (this._cwToPosInt(m.malId)) candidates.add('mal_' + this._cwToPosInt(m.malId));
        for (const k of candidates) {
            const hit = Storage.getCachedMeta(k);
            if (hit && !hit.miss && hit.data && !this._cwIsEmptyTitle(hit.data.title)) return hit.data;
        }
        return null;
    },
    _cwUnwatchedSuppressed(keys, unwatched, trackerUpdatedAtMs, hasLocalActivity) {
        if (!unwatched || typeof unwatched !== 'object') return false;
        let maxTs = 0;
        let hasLegacyOne = false;
        for (const k of keys) {
            if (!k || !(k in unwatched)) continue;
            const v = unwatched[k];
            if (v === 1 || v === true) hasLegacyOne = true;
            else if (typeof v === 'number' && isFinite(v) && v > maxTs) maxTs = v;
        }
        if (hasLegacyOne && !hasLocalActivity) return true;
        if (maxTs > 1) return !(trackerUpdatedAtMs > maxTs);
        return false;
    },
    _cwAiringAtMs(meta, cached) {
        const m = meta || {}, c = cached || {};
        const rawNum = Number(c.airingAt || m.airingAt || 0);
        if (isFinite(rawNum) && rawNum > 0) return rawNum < 1e12 ? rawNum * 1000 : rawNum;
        const rel = c.nextRelease || m.nextRelease || '';
        if (rel) {
            const parsed = Date.parse(rel);
            if (isFinite(parsed) && parsed > 0) return parsed;
        }
        return 0;
    },
    _bindCwLiveRefresh() {
        if (this._cwLiveBound) return;
        this._cwLiveBound = true;
        try {
            if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
                const refresh = () => {
                    if (this.currentScreen === 'screen-home' || (typeof document !== 'undefined' && document.getElementById && document.getElementById('homeContinueWatching'))) {
                        this.renderContinueWatching();
                    }
                };
                window.addEventListener('ganime-cw-dirty', refresh);
                window.addEventListener('focus', refresh);
            }
        } catch (e) {}
    },
    _buildCwEntries() {
        const resumes = Storage.resumePositions() || {};
        const watched = Storage.getWatched() || {};
        const localLib = (typeof Storage.getLocalLibrary === 'function') ? (Storage.getLocalLibrary() || {}) : {};
        const unwatched = (typeof Storage.getUnwatched === 'function') ? (Storage.getUnwatched() || {}) : {};
        const normStatus = s => (typeof this._normalizeLibStatus === 'function') ? this._normalizeLibStatus(s) : (s ? String(s).toUpperCase() : null);
        const aliasMap = new Map();
        const records = [];

        const registerAliases = (rec, id, meta) => {
            const aliases = this._cwAliases(id, meta);
            aliases.forEach(a => { if (!aliasMap.has(a)) aliasMap.set(a, rec); });
            if (id && !rec.ids.includes(id)) rec.ids.push(id);
        };
        const findByAliases = (id, meta) => {
            const aliases = this._cwAliases(id, meta);
            for (const a of aliases) {
                if (aliasMap.has(a)) return aliasMap.get(a);
            }
            return null;
        };
        const mergeResume = (prev, next, preferLocal) => {
            if (!next) return prev;
            if (!prev) return next;
            const prevAt = Number(prev.at) || 0;
            const nextAt = Number(next.at) || 0;
            if (Math.abs(prevAt - nextAt) <= 1000 && preferLocal) return prev;
            return nextAt > prevAt ? next : prev;
        };
        const upsertLocal = id => {
            const w = watched[id];
            const rawR = resumes[id];
            const l = localLib[id];
            const tc = (this.titleCache && this.titleCache[id]) || {};
            const baseMeta = this._cwPickRichestMeta(rawR && rawR.meta, w && w.meta, l && l.meta, tc);
            const cachedMeta = this._cwLookupCachedMeta([id], baseMeta);
            const meta = this._cwPickRichestMeta(baseMeta, cachedMeta);
            // Short-clip guard when surfacing local resumes (demo fixtures exempted)
            let validR = null;
            if (rawR && rawR.seconds > 0) {
                const clipTitle = { id, demo: !!(meta.demo || tc.demo), isDemoFixture: !!(tc.isDemoFixture), duration: rawR.duration ? rawR.duration / 60 : (meta.duration || tc.duration), expectedEpMinutes: tc.expectedEpMinutes || meta.expectedEpMinutes };
                const canTrack = (typeof Storage.shouldTrackClip === 'function')
                    ? Storage.shouldTrackClip(clipTitle, rawR.seconds, rawR.duration)
                    : true;
                if (canTrack) validR = rawR;
            }
            const eps = (w && Array.isArray(w.eps)) ? w.eps.filter(n => Number.isFinite(Number(n)) && Number(n) > 0).map(Number) : [];
            if (!eps.length && !validR) return;
            const updatedAt = Math.max((w && w.updatedAt) || 0, (validR && validR.at) || 0);
            const status = normStatus(l && l.status);
            let rec = findByAliases(id, meta);
            if (!rec) {
                rec = {
                    id,
                    ids: [id],
                    eps: [...new Set(eps)].sort((a, b) => a - b),
                    resume: validR,
                    trackerProgress: 0,
                    meta,
                    status,
                    updatedAt,
                    hasLocalActivity: eps.length > 0 || !!validR
                };
                records.push(rec);
            } else {
                rec.eps = [...new Set(rec.eps.concat(eps))].sort((a, b) => a - b);
                rec.resume = mergeResume(rec.resume, validR, true);
                rec.meta = this._cwPickRichestMeta(rec.meta, meta);
                rec.updatedAt = Math.max(rec.updatedAt, updatedAt);
                rec.hasLocalActivity = rec.hasLocalActivity || eps.length > 0 || !!validR;
                if (!rec.status && status) rec.status = status;
                if (status === 'REPEATING') rec.status = 'REPEATING';
                if (!rec.id.startsWith('a') && id.startsWith('a')) rec.id = id;
            }
            registerAliases(rec, id, rec.meta);
        };

        const localIds = [...new Set([...Object.keys(watched), ...Object.keys(resumes)])];
        localIds.forEach(upsertLocal);

        // Apply _pendingProgress overlay to local records
        try {
            if (typeof Tracker !== 'undefined' && typeof Tracker._pending === 'function') {
                const pending = Tracker._pending() || {};
                Object.values(pending).forEach(p => {
                    if (!p) return;
                    const rec = findByAliases(p.titleId, { anilistId: p.anilistId, malId: p.malId });
                    if (!rec) return;
                    if (p.lowered) rec.eps = rec.eps.filter(n => n <= p.progress);
                    else if (p.progress > 0) {
                        const set = new Set(rec.eps);
                        const curMax = rec.eps.length ? Math.max(...rec.eps) : 0;
                        for (let n = curMax + 1; n <= p.progress; n++) set.add(n);
                        rec.eps = [...set].sort((a, b) => a - b);
                    }
                    if (p.status) rec.status = normStatus(p.status) || rec.status;
                });
            }
        } catch (e) {}

        // Merge active tracker CURRENT & REPEATING entries using canonical alias index
        if ((Storage.getSettings().continueWatchingSource || 'tracked') === 'tracked' && this.activeTrackerName && this.activeTrackerName() !== 'Local') {
            if ((!this.trackingLists || this.trackingListsProvider !== this.activeTrackerName() || Date.now() - this.trackingListsAt > 60000) && !this.trackingFetch && typeof this.fetchTrackingLists === 'function') {
                this.fetchTrackingLists().then(lists => { if (lists && this.currentScreen === 'screen-home' && this.trackingListsProvider === this.activeTrackerName() && Date.now() - this.trackingListsAt < 60000) this.renderContinueWatching(); });
            }
            if (this.trackingLists && this.trackingListsProvider === this.activeTrackerName()) {
                ['CURRENT', 'REPEATING'].forEach(key => {
                    const g = this.trackingLists[key];
                    if (!g) return;
                    (g.entries || []).forEach(le => {
                        if (!le || !le.progress || !le.media) return;
                        const m = le.media;
                        const id = m.id;
                        const trackerMeta = this._cwPickRichestMeta({
                            title: m.title,
                            poster: m.poster,
                            cover: m.cover,
                            total: (typeof this.episodeTotal === 'function') ? this.episodeTotal(m) : (m.eps || 0),
                            anilistId: m.anilistId,
                            malId: m.malId,
                            year: m.year,
                            hue: m.hue,
                            duration: m.duration,
                            nextEp: m.nextEp,
                            nextRelease: m.nextRelease,
                            airingAt: m.airingAt
                        });
                        const trackerUpdatedAtMs = le.updatedAt ? (Number(le.updatedAt) > 1e12 ? Number(le.updatedAt) : Number(le.updatedAt) * 1000) : 0;
                        const matched = findByAliases(id, trackerMeta);
                        const unwatchedKeys = matched ? [...new Set([...matched.ids, id, ...(trackerMeta.anilistId ? ['a' + trackerMeta.anilistId] : []), ...(trackerMeta.malId ? ['mal_' + trackerMeta.malId] : [])])] : [id, ...(trackerMeta.anilistId ? ['a' + trackerMeta.anilistId] : []), ...(trackerMeta.malId ? ['mal_' + trackerMeta.malId] : [])];
                        const suppressed = this._cwUnwatchedSuppressed(unwatchedKeys, unwatched, trackerUpdatedAtMs, !!(matched && matched.hasLocalActivity));
                        if (matched) {
                            const cachedMeta = this._cwLookupCachedMeta(unwatchedKeys, trackerMeta);
                            matched.meta = this._cwPickRichestMeta(matched.meta, trackerMeta, cachedMeta);
                            if (key === 'REPEATING' || normStatus(le.status) === 'REPEATING') matched.status = 'REPEATING';
                            else if (!matched.status) matched.status = normStatus(le.status || key);
                            if (!suppressed) {
                                matched.trackerProgress = Math.max(matched.trackerProgress || 0, le.progress);
                                if (trackerUpdatedAtMs) matched.updatedAt = Math.max(matched.updatedAt || 0, trackerUpdatedAtMs);
                            }
                            registerAliases(matched, id, matched.meta);
                        } else if (!suppressed) {
                            const cachedMeta = this._cwLookupCachedMeta(unwatchedKeys, trackerMeta);
                            const mergedMeta = this._cwPickRichestMeta(trackerMeta, cachedMeta);
                            const rec = {
                                id,
                                ids: [id],
                                eps: [],
                                resume: null,
                                trackerProgress: le.progress,
                                meta: mergedMeta,
                                status: normStatus(le.status || key),
                                updatedAt: trackerUpdatedAtMs || 1,
                                hasLocalActivity: false
                            };
                            records.push(rec);
                            registerAliases(rec, id, mergedMeta);
                        }
                    });
                });
            }
        }

        const now = Date.now();
        const filtered = records.filter(e => {
            const meta = e.meta || {};
            const t = (this.titleCache && this.titleCache[e.id]) || {};
            const total = Math.max(meta.total || 0, (typeof this.episodeTotal === 'function' ? this.episodeTotal(t) : (t.eps || 0)), t.nextEp || 0, meta.nextEp || 0);
            const watchedCount = Math.max(e.eps.length, e.trackerProgress || 0);
            const isRewatch = e.status === 'REPEATING';
            // Rewatch keeps active mid-episode resume (and REPEATING items) visible even when watchedCount >= total
            if (!isRewatch && !e.resume && total && watchedCount >= total) return false;
            // Compute next episode for unaired gate
            let next = (e.trackerProgress || 0) + 1;
            while (e.eps.includes(next)) next++;
            if (e.resume) next = e.resume.ep || 1;
            e._next = next;
            e._total = total;
            e._watchedCount = watchedCount;
            // Unaired next-episode gate (fail open if airing metadata missing or stale)
            if (!e.resume) {
                const airingAtMs = this._cwAiringAtMs(meta, t);
                const nextAirEp = Number(t.nextEp || meta.nextEp) || 0;
                if (airingAtMs > now && nextAirEp > 0 && nextAirEp <= next) return false;
            }
            return true;
        });
        filtered.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return filtered;
    },
    async _cwBackfillMissing(entries, opts) {
        if (this._cwBackfillInFlight) return this._cwBackfillInFlight;
        if (typeof AniList === 'undefined') return;
        const force = !!(opts && opts.force);
        const anilistIds = [];
        const malIds = [];
        const idMap = new Map();
        (entries || []).forEach(e => {
            const parsed = this._cwParseBackfillId(e.id);
            if (!parsed) return; // local_<digits> & ambiguous IDs skipped safely
            if (!force && typeof Storage.getCachedMeta === 'function') {
                const hit = Storage.getCachedMeta(parsed.key);
                if (hit) return;
            }
            if (parsed.kind === 'anilist' && typeof AniList.byIds === 'function') {
                anilistIds.push(parsed.num);
                idMap.set('a:' + parsed.num, parsed.key);
            } else if (parsed.kind === 'mal' && typeof AniList.byMalIds === 'function') {
                malIds.push(parsed.num);
                idMap.set('m:' + parsed.num, parsed.key);
            }
        });
        if (!anilistIds.length && !malIds.length) return;
        this._cwBackfillInFlight = (async () => {
            try {
                const batchCache = [];
                const cacheTitlesArr = [];
                if (anilistIds.length) {
                    const res = await AniList.byIds(anilistIds);
                    const byId = (res && res.byId) || {};
                    const pending = new Set((res && res.pending) || []);
                    for (const num of new Set(anilistIds)) {
                        const key = idMap.get('a:' + num);
                        if (byId[num]) {
                            batchCache.push({ key, data: { ...byId[num], id: key } });
                            cacheTitlesArr.push({ ...byId[num], id: key });
                        } else if (!pending.has(num)) {
                            batchCache.push({ key, miss: true });
                        }
                    }
                }
                if (malIds.length) {
                    const res = await AniList.byMalIds(malIds);
                    const byMal = (res && res.byMal) || {};
                    const pending = new Set((res && res.pending) || []);
                    for (const num of new Set(malIds)) {
                        const key = idMap.get('m:' + num);
                        if (byMal[num]) {
                            batchCache.push({ key, data: { ...byMal[num], id: key } });
                            cacheTitlesArr.push({ ...byMal[num], id: key });
                        } else if (!pending.has(num)) {
                            batchCache.push({ key, miss: true });
                        }
                    }
                }
                if (batchCache.length && typeof Storage.putCachedMetaBatch === 'function') {
                    Storage.putCachedMetaBatch(batchCache);
                }
                if (cacheTitlesArr.length && typeof this.cacheTitles === 'function') {
                    this.cacheTitles(cacheTitlesArr, { fetchedAt: Date.now() });
                }
                if (cacheTitlesArr.length && this.currentScreen === 'screen-home') {
                    this.renderContinueWatching();
                }
            } finally {
                this._cwBackfillInFlight = null;
            }
        })();
        return this._cwBackfillInFlight;
    },
    renderContinueWatching() {
        this._bindCwLiveRefresh();
        const cw = document.getElementById('homeContinueWatching');
        if (!cw) return;
        const prefs = Storage.getSettings();
        if (prefs.showContinueWatching === false) { cw.innerHTML = ''; return; }
        cw.dataset.style = prefs.continueWatchingStyle || 'wide';
        let entries = this._buildCwEntries();
        /* P2 CW dismiss: hide-until-update, synced via Step 2 cwDismissed. */
        const dismissed = this._cwDismissed();
        const dismissedTs = e => {
            let max = 0;
            (e.ids || [e.id]).forEach(k => { if (dismissed[k] && dismissed[k] > max) max = dismissed[k]; });
            return max;
        };
        const isHidden = e => { const ts = dismissedTs(e); return ts > 0 && (e.updatedAt || 0) <= ts; };
        const hiddenCount = entries.filter(isHidden).length;
        if (!this._cwShowHidden) entries = entries.filter(e => !isHidden(e));
        const resolved = [];
        const unresolved = [];
        entries.forEach(e => {
            const cached = (this.titleCache && this.titleCache[e.id]) || {};
            const meta = e.meta || {};
            const name = !this._cwIsEmptyTitle(meta.title) ? meta.title : (!this._cwIsEmptyTitle(cached.title) ? cached.title : '');
            if (name) resolved.push(e);
            else unresolved.push(e);
        });
        if (unresolved.length) {
            this._cwUnresolvedList = unresolved;
            this._cwBackfillMissing(unresolved).catch(() => {});
        } else {
            this._cwUnresolvedList = [];
        }
        this._cwResolvedList = resolved;
        if (!resolved.length && !unresolved.length && !hiddenCount) { cw.innerHTML = ''; return; }
        const escFn = s => (typeof this._escEp === 'function') ? this._escEp(s) : this.esc(s);
        const sidFn = s => (typeof this._sid === 'function') ? this._sid(s) : String(s).replace(/'/g, "\\'");
        const cleanupBtn = unresolved.length
            ? ` <button class="btn-mini cw-cleanup-toggle" aria-expanded="${!!this._cwCleanupOpen}" onclick="App.toggleCwCleanup()">Needs cleanup (${unresolved.length})</button>`
            : '';
        const cleanupDrawer = (unresolved.length && this._cwCleanupOpen)
            ? `<div class="cw-cleanup-drawer">
                <div class="cw-cleanup-head">
                    <span class="setting-desc">Unresolved entries (${unresolved.length}) — nothing is deleted automatically.</span>
                    <button class="btn-mini" onclick="App.cwRetryBackfill()">Retry lookup</button>
                </div>
                ${unresolved.map(e => {
                    const isLocal = /^local_\d+$/i.test(String(e.id || ''));
                    const detail = e.resume ? ('Resume EP ' + (e.resume.ep || 1)) : (e.eps.length + ' watched');
                    return `<div class="cw-cleanup-row">
                        <span class="setting-desc">${escFn(e.id)} · ${escFn(detail)}${isLocal ? ' · ID type unconfirmed' : ''}</span>
                        <span class="cw-cleanup-actions">
                            ${isLocal ? '' : `<button class="btn-mini" onclick="App.cwRetryBackfill('${sidFn(e.id)}')">Retry</button>`}
                            <button class="btn-mini cw-danger" onclick="App.cwRemoveTitle('${sidFn(e.id)}')">Remove</button>
                        </span>
                    </div>`;
                }).join('')}
            </div>`
            : '';
        cw.innerHTML = `
            <div class="home-section">
                <div class="section-label cw-heading"><span>Continue watching</span><div class="cw-heading-actions">${hiddenCount ? ` <button class="btn-mini cw-hidden-toggle" aria-expanded="${!!this._cwShowHidden}" onclick="App.toggleCwHidden()">${this._cwShowHidden ? 'Hide hidden' : 'Show hidden (' + hiddenCount + ')'}</button>` : ''}${cleanupBtn}</div></div>
                <div class="rail-row">
                    ${resolved.map(e => {
                        const cached = this.titleCache && this.titleCache[e.id];
                        const meta = e.meta || {};
                        if (!cached && !this._cwIsEmptyTitle(meta.title) && typeof this.cacheTitles === 'function') {
                            this.cacheTitles([{
                                id: e.id, title: meta.title, poster: meta.poster || '', cover: meta.cover || '',
                                eps: meta.total || 0, anilistId: meta.anilistId || null, malId: meta.malId || null, year: meta.year || '',
                                hue: meta.hue || 210, type: meta.type || 'TV', score: '', synopsis: '', genres: [], studio: '', duration: meta.duration || 24
                            }], { fetchedAt: 0 });
                        }
                        const t = (this.titleCache && this.titleCache[e.id]) || {};
                        const name = !this._cwIsEmptyTitle(meta.title) ? meta.title : t.title;
                        const total = e._total || Math.max(meta.total || 0, (typeof this.episodeTotal === 'function' ? this.episodeTotal(t) : 0), t.nextEp || 0, meta.nextEp || 0);
                        const watchedCount = e._watchedCount || Math.max(e.eps.length, e.trackerProgress || 0);
                        const next = e._next || 1;
                        const epData = (meta.anilistId || t.anilistId) ? Storage.getEpisodeData(meta.anilistId || t.anilistId) : null;
                        const nextEp = epData && epData.eps ? epData.eps.find(x => x.n === next) : null;
                        const resumeTime = e.resume ? Math.floor(e.resume.seconds / 60) + ':' + String(Math.floor(e.resume.seconds % 60)).padStart(2, '0') : '';
                        const sub = e.resume
                            ? (t.type === 'Movie' ? 'Resume' : 'Resume EP ' + next) + ' at ' + resumeTime
                            : 'EP ' + next + (nextEp && nextEp.title ? ' · ' + escFn(nextEp.title) : '') + (total ? ' · ' + watchedCount + '/' + total + ' watched' : '');
                        const pct = total ? Math.max(0, Math.min(100, Math.round(watchedCount / total * 100))) : 0;
                        const artwork = prefs.continueWatchingStyle === 'poster' ? (meta.poster || t.poster || meta.cover || t.cover) : (meta.cover || t.cover || meta.poster || t.poster);
                        const safeArt = (typeof this._safeImgUrl === 'function') ? this._safeImgUrl(artwork) : artwork;
                        const art = safeArt
                            ? `background-image:url('${safeArt}'); background-size:cover; background-position:center 30%`
                            : `background:linear-gradient(150deg, hsl(${meta.hue || t.hue || 210} 60% 38%), hsl(${(meta.hue || t.hue || 210) + 45} 65% 20%))`;
                        const hidden = isHidden(e);
                        const menuOpen = this._cwMenuId === e.id;
                        const sid = sidFn(e.id);
                        return `
                        <div class="cw-card${hidden ? ' cw-card-hidden' : ''}" onclick="App.openStreams('${sid}', ${e.resume ? e.resume.ep : next})"
                            ${cached ? `onmouseenter="App.hoverIn(this,'${sid}')" onmouseleave="App.hoverOut()"` : ''}>
                            <div class="cw-art">${this.artworkHTML({title:name,poster:meta.poster||t.poster,cover:meta.cover||t.cover,hue:meta.hue||t.hue},{landscape:prefs.continueWatchingStyle!=='poster',preferred:prefs.continueWatchingStyle==='poster'?'':this._safeImgUrl(nextEp?.img)})}<button type="button" class="cw-play" aria-label="Open sources for ${escFn(name)}" onclick="event.stopPropagation(); App.openStreams('${sid}', ${e.resume ? e.resume.ep : next})">▶</button><button class="cw-dismiss" title="${hidden ? 'Restore to Continue Watching' : 'Hide from Continue Watching'}" aria-label="${hidden ? 'Restore' : 'Hide'} ${escFn(name)}" onclick="event.stopPropagation(); App.${hidden ? 'restoreCw' : 'dismissCw'}('${sid}')">${hidden ? '↩' : '✕'}</button><button class="cw-more" title="More actions" aria-label="More actions for ${escFn(name)}" aria-haspopup="menu" aria-expanded="${menuOpen}" onclick="event.stopPropagation(); App.toggleCwMenu('${sid}', event)">⋯</button></div>
                            <div class="cw-info">
                                <div class="cw-title">${escFn(name)}</div>
                                <div class="setting-desc">${sub}</div>
                                <div class="progress-track" role="progressbar" aria-label="Watching progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="progress-fill" style="width:${pct}%"></div></div>
                            </div>
                        </div>`;
                    }).join('')}
                </div>
                ${cleanupDrawer}
            </div>`;
    },

    _cwDismissedKey() { return 'ganime_cw_dismissed_' + (Storage.getActiveProfileId() || 'guest'); },
    _cwDismissed() {
        return Storage._read(this._cwDismissedKey(), {}) || {};
    },
    dismissCw(id) {
        const d = this._cwDismissed();
        d[id] = (typeof Sync !== 'undefined' && Sync._nowTs) ? Sync._nowTs() : Date.now();
        if (Storage._write(this._cwDismissedKey(), d) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not hide item. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        this._cwMenuId = null;
        this.renderContinueWatching();
        try {
            if (typeof UI !== 'undefined' && typeof UI.toast === 'function') {
                UI.toast('Hidden from Continue Watching', 'info', {
                    duration: 4000,
                    actionLabel: 'Undo',
                    onAction: () => this.restoreCw(id)
                });
            }
        } catch (e) {}
        return true;
    },
    restoreCw(id) {
        const pid = Storage.getActiveProfileId() || 'guest';
        const cwKey = this._cwDismissedKey();
        let prevRaw = null;
        try { prevRaw = localStorage.getItem(cwKey); } catch (e) { prevRaw = null; }
        const d = this._cwDismissed();
        delete d[id];
        if (Storage._write(cwKey, d) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not restore item. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        let tombOk = true;
        if (typeof Sync !== 'undefined' && Sync.recordDeleted) {
            try { tombOk = Sync.recordDeleted('cwDismissed', pid, id) !== false; }
            catch (e) { tombOk = false; }
        }
        if (!tombOk) {
            try {
                if (prevRaw === null) localStorage.removeItem(cwKey);
                else localStorage.setItem(cwKey, prevRaw);
            } catch (e) {}
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not save restore marker. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        this.renderContinueWatching();
        return true;
    },
    toggleCwHidden() { this._cwShowHidden = !this._cwShowHidden; this.renderContinueWatching(); },
    toggleCwCleanup() { this._cwCleanupOpen = !this._cwCleanupOpen; this.renderContinueWatching(); },
    toggleCwMenu(id, ev) {
        const anchor = ev?.currentTarget;
        if (!anchor || typeof this.openPopover !== 'function') {
            this._cwMenuId = (this._cwMenuId === id) ? null : id;
            this.renderContinueWatching();
            return;
        }
        const hasResume = !!(typeof Storage !== 'undefined' && Storage.resumePositions && Storage.resumePositions()[id]);
        const items = [];
        if (hasResume) items.push({ label: 'Clear resume', onClick: () => this.cwClearResume(id) });
        items.push({ label: 'Remove from Library & reset', danger: true, onClick: () => this.cwRemoveTitle(id) });
        this.openPopover({ anchor, id: 'cwMenu-' + id, ariaLabel: 'Continue watching actions', items, align: 'start' });
    },
    cwRetryBackfill(singleId) {
        const list = singleId ? [{ id: singleId }] : (this._cwUnresolvedList || []);
        return this._cwBackfillMissing(list, { force: true });
    },
    cwClearResume(id) {
        this._cwMenuId = null;
        const hadResume = !!(typeof Storage !== 'undefined' && Storage.resumePositions && (id in (Storage.resumePositions() || {})));
        if (typeof Storage.clearResume === 'function' && hadResume && Storage.clearResume(id) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not clear resume. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        this.renderContinueWatching();
        return true;
    },
    async cwRemoveTitle(id) {
        this._cwMenuId = null;
        let ok = true;
        try {
            if (typeof UI !== 'undefined' && typeof UI.confirm === 'function') {
                ok = await UI.confirm({
                    title: 'Remove from Library & reset?',
                    message: 'This clears resume progress, local watched episodes, and the Library entry for this title.',
                    confirmText: 'Remove',
                    cancelText: 'Cancel',
                    danger: true
                });
            } else if (typeof confirm === 'function') {
                ok = confirm('Remove this title from Library and reset its progress?');
            }
        } catch (e) { ok = false; }
        if (!ok) return;
        const targets = new Set([id]);
        const match = [...(this._cwResolvedList || []), ...(this._cwUnresolvedList || [])].find(e => e.id === id);
        if (match && Array.isArray(match.ids)) match.ids.forEach(k => targets.add(k));
        let anyFailed = false;
        targets.forEach(k => {
            if (typeof Storage.removeFromLibraryAndReset === 'function' && Storage.removeFromLibraryAndReset(k) === false) {
                anyFailed = true;
            }
        });
        if (anyFailed) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Some data could not be removed. Check device storage and try again.', 'error'); } catch (e) {}
        }
        this.renderContinueWatching();
        if (this.currentScreen === 'screen-library' && typeof this.renderLibrary === 'function') this.renderLibrary();
        return !anyFailed;
    },

    _collectionsNormalized(opts) {
        const raw = Storage.getSettings().websiteCollections || [];
        return (typeof Storage._slimCollections === 'function')
            ? Storage._slimCollections(raw, { seedCache: !!(opts ? opts.seedCache !== false : true) })
            : [];
    },
    _collectionResolveItem(item) {
        const k = item && (item.k || item.id);
        if (!k) return null;
        if (this.titleCache && this.titleCache[k]) return this.titleCache[k];
        if (typeof Storage.getCachedMeta === 'function') {
            const hit = Storage.getCachedMeta(k);
            if (hit && !hit.miss && hit.data) {
                if (typeof this.cacheTitles === 'function') this.cacheTitles([{ ...hit.data, id: k }], { fetchedAt: 0 });
                return { ...hit.data, id: k };
            }
        }
        return (typeof this.titleById === 'function') ? this.titleById(k) : { id: k, title: 'Unknown title', isPlaceholder: true };
    },
    renderCollections() {
        const root = document.getElementById('homeCollections');
        if (!root) return;
        const folders = this._collectionsNormalized({ seedCache: true });
        root.innerHTML = folders.filter(folder => folder.items.length).map(folder => {
            const cards = folder.items.map(it => this._collectionResolveItem(it)).filter(Boolean);
            return `<section class="home-section"><h3 class="section-label">${this.esc(folder.name)}</h3>
                <div class="rail-row">${cards.map(t => this.posterCardHTML(t)).join('')}</div></section>`;
        }).join('');
    },

    collectionPicker(forTitle = false) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const rows = folders.map((folder, i) => {
            const controls = `<span class="mh-collection-actions">
                <button type="button" class="btn-mini" aria-label="Move ${this.esc(folder.name)} up" ${i === 0 ? 'disabled' : ''} onclick="App.moveCollection(${i}, -1, ${!!forTitle})">↑</button>
                <button type="button" class="btn-mini" aria-label="Move ${this.esc(folder.name)} down" ${i === folders.length - 1 ? 'disabled' : ''} onclick="App.moveCollection(${i}, 1, ${!!forTitle})">↓</button>
                <button type="button" class="btn-mini" onclick="App.renameCollectionPrompt(${i}, ${!!forTitle})">Rename</button>
                <button type="button" class="btn-mini cw-danger" onclick="App.deleteCollection(${i}, ${!!forTitle})">Delete</button>
            </span>`;
            if (!forTitle) return `<div class="mh-collection-row"><span class="mh-collection-name">${this.esc(folder.name)}<small>${folder.items.length} titles</small></span>${controls}</div>`;
            const included = folder.items.some(t => (t.k || t.id) === this.currentTitleId);
            return `<div class="mh-collection-row"><button class="btn-secondary mh-collection-name" onclick="App.toggleCollectionTitle(${i})">${included ? '✓ ' : ''}${this.esc(folder.name)}</button>${controls}</div>`;
        });
        this.openModal(`<h3 class="modal-title">Collections</h3><div class="mh-collection-list">${rows.join('')}</div>
            <form class="mh-collection-create" onsubmit="event.preventDefault(); App.createCollection(this.elements.folder.value, ${forTitle})">
                <input class="app-input" name="folder" required maxlength="80" placeholder="Collection name" aria-label="Collection name">
                <button class="btn-secondary">Create collection</button></form>
            <button class="btn-primary" onclick="App.closeModal()">Done</button>`);
    },

    createCollection(name, forTitle) {
        const folders = this._collectionsNormalized({ seedCache: true });
        name = String(name || '').trim();
        if (!name || folders.some(f => f.name === name)) return false;
        const now = Date.now();
        const next = [...folders, {
            id: 'col_' + now.toString(36),
            name,
            order: folders.length,
            updatedAt: now,
            items: []
        }];
        if (!this._saveSetting('websiteCollections', next)) return false;
        this.collectionPicker(forTitle);
        return true;
    },

    renameCollectionPrompt(index, forTitle) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const folder = folders[index];
        if (!folder) return;
        this.openModal(`<h3 class="modal-title">Rename collection</h3><form class="ga-collection-rename" onsubmit="event.preventDefault();if(!App.renameCollection(${index},this.elements.folder.value,${!!forTitle}))this.querySelector('.ga-rename-error').hidden=false"><label for="gaRenameFolder">Collection name</label><input class="app-input" id="gaRenameFolder" name="folder" value="${this.esc(folder.name)}" required maxlength="80"><p class="ga-rename-error" role="status" hidden>Choose a unique collection name.</p><button class="btn-primary" type="submit">Save name</button><button type="button" class="btn-secondary" onclick="App.collectionPicker(${!!forTitle})">Cancel</button></form>`);
    },

    renameCollection(index, newName, forTitle) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const folder = folders[index];
        const name = String(newName || '').trim();
        if (!folder || !name || folders.some((f, i) => i !== index && f.name === name)) return false;
        folder.name = name;
        folder.updatedAt = Date.now();
        if (!this._saveSetting('websiteCollections', folders)) return false;
        this.renderCollections();
        if (typeof this.collectionPicker === 'function' && forTitle !== null) this.collectionPicker(!!forTitle);
        return true;
    },

    async deleteCollection(index, forTitle) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const folder = folders[index];
        if (!folder) return false;
        const targetId = folder.id;
        const targetName = folder.name;
        const scopeKey = () => (typeof Storage._ownerSuffix === 'function' ? Storage._ownerSuffix() : 'guest') + '|' + (typeof Storage.getActiveProfileId === 'function' ? Storage.getActiveProfileId() : '');
        const startScope = scopeKey();
        let ok = true;
        try {
            if (typeof UI !== 'undefined' && typeof UI.confirm === 'function') {
                ok = await UI.confirm({
                    title: 'Delete collection?',
                    message: `Delete "${targetName}"? Titles remain in your Library.`,
                    confirmText: 'Delete',
                    cancelText: 'Cancel',
                    danger: true
                });
            } else if (typeof confirm === 'function') {
                ok = confirm(`Delete "${targetName}"?`);
            }
        } catch (e) { ok = false; }
        if (!ok || scopeKey() !== startScope) return false;
        /* Re-read latest collections after confirmation and remove ONLY
           the targeted collection by stable ID so concurrent cloud/tab
           additions are never dropped. */
        const latest = this._collectionsNormalized({ seedCache: true });
        if (!latest.some(f => f.id === targetId)) {
            this.renderCollections();
            if (typeof this.collectionPicker === 'function' && forTitle !== null) this.collectionPicker(!!forTitle);
            return false;
        }
        const next = latest.filter(f => f.id !== targetId).map((f, i) => ({ ...f, order: i }));
        if (!this._saveSetting('websiteCollections', next)) return false;
        this.renderCollections();
        if (typeof this.collectionPicker === 'function' && forTitle !== null) this.collectionPicker(!!forTitle);
        return true;
    },

    moveCollection(index, delta, forTitle) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const target = index + delta;
        if (index < 0 || index >= folders.length || target < 0 || target >= folders.length) return false;
        const next = folders.slice();
        const tmp = next[index];
        next[index] = next[target];
        next[target] = tmp;
        const now = Date.now();
        next.forEach((f, i) => { f.order = i; if (i === index || i === target) f.updatedAt = now; });
        if (!this._saveSetting('websiteCollections', next)) return false;
        this.renderCollections();
        if (typeof this.collectionPicker === 'function' && forTitle !== null) this.collectionPicker(!!forTitle);
        return true;
    },

    toggleCollectionTitle(index) {
        const folders = this._collectionsNormalized({ seedCache: true });
        const folder = folders[index];
        const title = this.titleById(this.currentTitleId);
        if (!folder || !title || title.isPlaceholder) return false;
        const slim = Storage._slimCollectionItem(title, []);
        if (!slim) return false;
        const exists = folder.items.some(t => (t.k || t.id) === slim.k);
        folder.items = exists
            ? folder.items.filter(t => (t.k || t.id) !== slim.k)
            : [...folder.items, slim];
        if (!exists && typeof Storage.putCachedMeta === 'function') {
            Storage.putCachedMeta(slim.k, title);
        }
        folder.updatedAt = Date.now();
        if (!this._saveSetting('websiteCollections', folders)) return false;
        this.renderCollections();
        this.collectionPicker(true);
        return true;
    },

    railStore: {},      // key -> { title, items } for See-All pages
    dataSource: '',     // 'ANILIST' | 'KITSU' once live data lands

    railHeadHTML(key, title) {
        return `
            <div class="rail-head">
                <h2 class="section-label">${this.esc(title)}</h2>
                <div class="mh-rail-actions"><button class="mh-rail-arrow" aria-label="Scroll left" onclick="App.homeScrollRail(this,-1)">‹</button><button class="mh-rail-arrow" aria-label="Scroll right" onclick="App.homeScrollRail(this,1)">›</button><button class="viewall-link" onclick="App.openSeeAll('${key}')">View all <span aria-hidden="true">›</span></button></div>
            </div>`;
    },

    _demoEnabled(){return typeof location!=='undefined'&&location.hostname==='test-material.ganime.pages.dev';},
    _demoTitle(){return {id:'ganime_demo',demo:true,title:'GAnime Player Lab',titleRomaji:'Big Buck Bunny · test clips',poster:'https://media.w3.org/2010/05/bunny/poster.png',cover:'',year:2008,score:'—',eps:2,type:'TV',status:'FINISHED',synopsis:'Temporary preview-only playback fixture. Big Buck Bunny © Blender Foundation, CC BY 3.0. No add-ons required.',genres:[],hue:135};},
    _demoHomeHTML(){if(!this._demoEnabled())return '';return '<section class="mh-demo-home"><div class="mh-demo-copy"><small>PREVIEW · TEST ONLY</small><h2>GAnime Player Lab</h2><p>Two open-license video samples. No add-on needed.</p></div><button class="mh-demo-button" onclick="App.openDetails(\'ganime_demo\')">Open test anime ›</button></section>';},
    renderRails() {
        const rails = document.getElementById('homeRails');
        if (!rails) return;
        this.railStore = {};
        const demo=this._demoHomeHTML();
        if (!this.liveRails && !this.homeLiveFailed) {
            /* Loading: neutral shimmer sections — NEVER the sample
               letter tiles (his complaint 2026-10-22: fake posters
               "not even same" flashing on every load). Samples are
               only an offline fallback after a failed fetch. */
            const titles = this.homeOrder().filter(t=>!this.homeHidden().includes(t));
            rails.innerHTML = demo + titles.map(title => `
                <div class="home-section">
                    <div class="rail-head"><div class="section-label">${title.toUpperCase()}</div></div>
                    <div class="rail-row">${'<div class="poster-card"><div class="skl-poster"></div></div>'.repeat(7)}</div>
                </div>`).join('');
            return;
        }
        if (this.liveRails) {
            /* A failed background refresh over old rails shows a
               Retry bar (same pattern as Library's chip) instead
               of leaving silent stale rails on screen. */
            const refreshBar = this.homeRefreshFailed
                ? `<div style="margin:0 0 12px"><span class="text-secondary">Couldn't refresh Home</span> <button class="btn-secondary" onclick="App.homeRefreshFailed=false; App.renderHome()">Retry</button></div>`
                : '';
            rails.innerHTML = demo + refreshBar + this.homeVisibleRails(this.liveRails).map(({rail,i}) => {
                const key = 'rail' + i;
                this.railStore[key] = rail;
                return `
                <div class="home-section">
                    ${this.railHeadHTML(key, rail.title)}
                    <div class="rail-row">${rail.items.map(t => this.posterCardHTML(t)).join('')}</div>
                </div>`;
            }).join('');
            return;
        }
        /* Failed + nothing cached: a Retry card, NEVER the fake
           sample tiles (his complaint: ugly colored blocks). */
        rails.innerHTML = demo + `
                <div class="settings-group" style="margin-top:24px; padding:20px; text-align:center">
                    <div class="setting-label">Could not reach AniList right now</div>
                    <p class="text-secondary" style="margin:8px 0 14px">AniList may be rate-limiting or temporarily offline.</p>
                    <button class="btn-primary" style="max-width:220px; margin:0 auto" onclick="App.homeLiveFailed=false; App.renderHome()">↻ Retry Loading Home</button>
                </div>`;

    },

    /* ---------- See-All page (rail arrow → full grid) ---------- */
    /* See-All infinite scroll (2026-10-28): no fixed cap — the
       rail's 18 render instantly, page 1 (50) lands behind them,
       and every further page of 50 loads as the user scrolls
       near the bottom, until a short/empty page ends the list.
       Nothing is fetched all at once. */
    async openSeeAll(key) {
        const source=this.railStore[key];
        if(!source)return;
        // Keep the full catalog separate from the short Home rails.
        if(this.currentScreen==='screen-home'){
            this._seeAllHomeScroll={y:window.scrollY||0,rails:[...document.querySelectorAll('#screen-home .rail-row')].map(el=>el.scrollLeft)};
        }
        const entry={title:source.title,items:[...(source.items||[])],_seeAllPage:0,_seeAllToken:(this._seeAllSeq||0)+1};
        this._seeAllSeq=entry._seeAllToken;
        this._seeAllEntry=entry;this._seeAllKey=key;this._seeAllScroll=0;
        this._renderSeeAll(key);
        this.navigate('screen-seeall');
        await this._seeAllLoadMore(key,entry._seeAllToken);
    },

    closeSeeAll(){
        this.navigate('screen-home');
    },

    openSeeAllSort(ev){
        const anchor=ev?.currentTarget,entry=this._seeAllEntry;if(!anchor||!entry)return;
        this.openPopover({anchor,id:'seeAllSortPopover',ariaLabel:'Sort loaded titles',role:'listbox',selected:entry._seeAllSort||'default',items:[['default','Default order'],['title','Title A–Z'],['score','Score']].map(([value,label])=>({value,label})),onSelect:v=>this.setSeeAllPresentation('sort',v)});
    },
    setSeeAllPresentation(field,value){
        const entry=this._seeAllEntry;
        if(!entry||!((field==='view'&&['grid','list'].includes(value))||(field==='sort'&&['default','title','score'].includes(value))))return;
        entry['_seeAll'+(field==='view'?'View':'Sort')]=value;
        this._renderSeeAll(this._seeAllKey);
        document.getElementById(field==='sort'?'mhSeeAllSort':'mhSeeAllView'+value)?.focus({preventScroll:true});
    },
    _renderSeeAll(key){
        const entry=key===this._seeAllKey?this._seeAllEntry:null;
        const box=document.getElementById('seeAllRoot');
        if(!entry||!box)return;
        const view=entry._seeAllView||'grid',sort=entry._seeAllSort||'default';
        const items=(entry.items||[]).slice();
        if(sort==='title')items.sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')));
        if(sort==='score')items.sort((a,b)=>(Number(b.score)||0)-(Number(a.score)||0));
        const renderItem=t=>view==='list'?this.resultRowHTML(t):this.posterCardHTML(t);
        const count=items.length+' title'+(items.length===1?'':'s')+(entry._seeAllDone?'':' loaded');
        const token=entry._seeAllToken;
        const safeKey=this._sid(key);
        let foot='';
        if(!entry._seeAllDone){
            const action=entry._seeAllError?'Retry':'Load more';
            foot=`<div class="mh-seeall-footer"><button type="button" class="mh-seeall-more" onclick="App._seeAllLoadMore('${safeKey}',${token})" ${entry._seeAllLoading?'disabled':''}>${entry._seeAllLoading?'Loading…':action}</button>${!entry._seeAllError&&typeof IntersectionObserver!=='undefined'?'<div id="seeAllSentinel" aria-hidden="true"></div>':''}</div>`;
        }else if(!items.length){foot='<p class="mh-seeall-empty">No titles found.</p>';}
        // Preserve existing cards on append to avoid reloading images or losing focus.
        const grid=box.querySelector('.mh-seeall-grid');
        const ids=items.map(t=>String(t.id));
        const rendered=entry._renderedIds||[];
        const append=grid&&box.dataset.catalogToken===String(token)&&box.dataset.catalogView===view&&box.dataset.catalogSort===sort&&rendered.length<=ids.length&&rendered.every((id,i)=>id===ids[i]);
        if(append){
            if(items.length>rendered.length)grid.insertAdjacentHTML('beforeend',items.slice(rendered.length).map(renderItem).join(''));
            box.querySelector('.mh-seeall-count').textContent=count;
            box.querySelector('.mh-seeall-status').innerHTML=foot;
        }else{
            box.dataset.catalogToken=String(token);box.dataset.catalogView=view;box.dataset.catalogSort=sort;
            box.innerHTML=`<header class="mh-seeall-heading">
                <button type="button" class="mh-seeall-back" aria-label="Back to Home" onclick="App.closeSeeAll()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7M5 12h14"/></svg></button>
                <div class="mh-seeall-label"><h1>${this.esc(entry.title)}</h1><p class="mh-seeall-count" aria-live="polite">${count}</p></div>
                </header><div class="mh-seeall-tools"><button type="button" id="mhSeeAllSort" aria-label="Sort loaded titles" aria-haspopup="listbox" aria-expanded="false" onclick="App.openSeeAllSort(event)">${({default:'Default order',title:'Title A–Z',score:'Score'})[sort]||'Default order'} <span aria-hidden="true">⌄</span></button><button id="mhSeeAllViewgrid" aria-pressed="${view==='grid'}" onclick="App.setSeeAllPresentation('view','grid')">Grid</button><button id="mhSeeAllViewlist" aria-pressed="${view==='list'}" onclick="App.setSeeAllPresentation('view','list')">List</button></div><div class="search-grid mh-seeall-grid" data-view="${view}">${items.map(renderItem).join('')}</div><div class="mh-seeall-status">${foot}</div>`;
        }
        entry._renderedIds=ids;
        this._observeSeeAllSentinel(key,token);
    },

    _observeSeeAllSentinel(key,token){
        if(this._seeAllObserver){this._seeAllObserver.disconnect();this._seeAllObserver=null;}
        const entry=this._seeAllEntry;
        if(this.currentScreen!=='screen-seeall'||key!==this._seeAllKey||!entry||entry._seeAllDone||entry._seeAllError||entry._seeAllLoading||typeof IntersectionObserver==='undefined')return;
        const sentinel=document.getElementById('seeAllSentinel');
        if(!sentinel)return;
        try{
            this._seeAllObserver=new IntersectionObserver(es=>{
                if(this.currentScreen==='screen-seeall'&&es.some(e=>e.isIntersecting))this._seeAllLoadMore(key,token);
            },{rootMargin:'0px 0px 180px 0px'});
            this._seeAllObserver.observe(sentinel);
        }catch(e){/* Manual Load more remains available. */}
    },

    async _seeAllLoadMore(key,token){
        const entry=this._seeAllEntry;
        if(key!==this._seeAllKey||!entry||entry._seeAllDone||entry._seeAllLoading||(token!==undefined&&token!==entry._seeAllToken))return;
        entry._seeAllLoading=true;
        this._renderSeeAll(key);
        try{
            const cur=AniList.currentSeason(),nxt=AniList.nextSeason();
            const page=(entry._seeAllPage||0)+1;
            const items=await AniList.fetchSeeAllPage(entry.title,cur.season,cur.year,nxt.season,nxt.year,page);
            if(this._seeAllEntry!==entry)return;
            if(!items){entry._seeAllDone=true;}
            else{
                this.cacheTitles(items);
                const prior=page===1?[]:entry.items,seen=new Set(prior.map(t=>String(t.id)));
                entry.items=prior.concat(items.filter(t=>{const id=String(t.id);if(seen.has(id))return false;seen.add(id);return true;}));
                entry._seeAllPage=page;
                entry._seeAllDone=items.length<50;
            }
            entry._seeAllError=false;
        }catch(e){if(this._seeAllEntry===entry)entry._seeAllError=true;}
        finally{entry._seeAllLoading=false;}
        if(this._seeAllEntry===entry)this._renderSeeAll(key);
    },

    /* Fetch live data from AniList (sole source). Sample content
       stays on screen if AniList is unreachable. */
    lastHomeFetch: 0,

    _homeTtlMs() { return 120 * 1000; },

    _validHomeRails(rails) {
        return Array.isArray(rails) && rails.length > 0 && rails.every(r =>
            r && typeof r.title === 'string' && Array.isArray(r.items));
    },

    _readHomeSnapshot() {
        try {
            const raw = JSON.parse(localStorage.getItem('ganime_home_snapshot') || 'null');
            if (raw) {
                const env = this._unwrapCacheEnvelope(raw, Number(raw.at) || 0, this._homeTtlMs());
                const rails = env && env.data && (Array.isArray(env.data) ? env.data : env.data.rails);
                if (this._validHomeRails(rails)) {
                    return { rails, fetchedAt: env.fetchedAt || 0, ttl: env.ttl || this._homeTtlMs(), legacy: !!env.legacy };
                }
            }
        } catch (e) {}
        try {
            const rails = JSON.parse(sessionStorage.getItem('ganime_home_rails') || 'null');
            if (this._validHomeRails(rails)) {
                return { rails, fetchedAt: Number(sessionStorage.getItem('ganime_home_ts')) || 0, ttl: this._homeTtlMs(), legacy: true };
            }
        } catch (e) {}
        return null;
    },

    _persistHomeSnapshot(rails, fetchedAt) {
        if (!this._validHomeRails(rails)) return false;
        const payload = JSON.stringify(this._cacheEnvelope({ rails }, this._homeTtlMs(), fetchedAt || Date.now()));
        return this._storageSetWithEviction(localStorage, 'ganime_home_snapshot', payload,
            () => this._evictDisposableLocalCaches('ganime_home_snapshot'));
    },

    async loadLiveHome() {
        /* Instant restore: cached rails render immediately and a
           refresh within 120s costs ZERO AniList requests — the
           old 6-parallel-requests burst is what tripped the rate
           limit and collapsed Home into sample colored tiles. */
        if (!this.liveRails) {
            const snapshot = this._readHomeSnapshot();
            if (snapshot) {
                const cachedHome = snapshot.rails;
                /* Cached titles inherit the snapshot timestamp:
                   restoring old rails must not make them fresh. */
                cachedHome.forEach(r => this.cacheTitles(r.items, { fetchedAt: snapshot.fetchedAt || 0 }));
                this.liveRails = cachedHome;
                const trending = cachedHome.find(r => r.title === 'Trending Now') || cachedHome[0];
                this.heroList = trending.items.slice(0, 4);
                this.homeLiveFailed = false;
                this.renderHero();
                this.renderRails();
                this.lastHomeFetch = snapshot.fetchedAt || 0;
                if (snapshot.legacy) this._persistHomeSnapshot(cachedHome, snapshot.fetchedAt || 0);
                if (snapshot.fetchedAt && Date.now() - snapshot.fetchedAt < (snapshot.ttl || this._homeTtlMs())) return;
            }
        }
        /* In-flight guard: lastHomeFetch is stamped only on a
           successful fetch now (below), so without this a second
           Home visit during a fetch would fire a duplicate
           AniList request. */
        if (this._homeFetching) return;
        this._homeFetching = true;
        try {
            const cur = AniList.currentSeason();
            const nxt = AniList.nextSeason();
            const rails = await AniList.homeBatch(cur.season, cur.year, nxt.season, nxt.year);
            if (!rails || !rails.length) {
                if (!this.liveRails) this.homeLiveFailed = true;
                else this.homeRefreshFailed = true;
                this.renderHero();
                this.renderRails();
                return;
            }
            rails.forEach(r => this.cacheTitles(r.items));
            this._persistHomeSnapshot(rails, Date.now());
            this.homeLiveFailed = false;
            this.homeRefreshFailed = false;
            /* Stamp ONLY on success: the old pre-fetch stamp meant
               a failed refresh looked fresh for 45s, so the next
               Home visit did nothing and the stale rails just sat
               there with no error and no retry. A failure now
               keeps the old stamp, so the next visit retries at
               once. */
            this.lastHomeFetch = Date.now();
            this.dataSource = 'ANILIST';
            const trending = rails.find(r => r.title === 'Trending Now') || rails[0];
            this.heroList = trending.items.slice(0, 4);
            this.heroIndex = 0;
            this.liveRails = rails;
            this.renderHero();
            this.renderRails();
        } catch (e) {
            /* A cached Home keeps showing — only a cold boot with
               nothing cached may show the Retry card. With old
               rails on screen, the failure is now VISIBLE (a Retry
               bar above the rails) instead of silent stale data. */
            if (!this.liveRails) this.homeLiveFailed = true;
            else this.homeRefreshFailed = true;
            this.renderHero();
            this.renderRails();
        } finally {
            this._homeFetching = false;
        }
    },


    _heroSig(heroes, mode, s) {
        return [
            mode,
            s.homeHeroMetadata !== false ? 1 : 0,
            s.homeHeroGenres !== false ? 1 : 0,
            s.homeHeroSynopsis !== false ? 1 : 0,
            heroes.map(h => h.id + ':' + (Storage.getLocalEntry(h.id)?.status || '')).join('|')
        ].join('::');
    },

    _heroContentUpdate(box, heroes, s, mode) {
        const idx = Math.max(0, Number(this.heroIndex) || 0) % heroes.length;
        this.heroIndex = idx;
        const t = heroes[idx], id = this._sid(t.id), entry = Storage.getLocalEntry(t.id);
        const status = t.status ? String(t.status).replace(/_/g, ' ') : '';
        const unreleased = ['NOT_YET_RELEASED', 'CANCELLED'].includes(String(t.status || '').toUpperCase().replace(/ /g, '_'));
        const meta = [Number(t.score) > 0 ? '★ ' + t.score : '', t.year && t.year !== '—' ? t.year : '', t.type, status].filter(Boolean);
        box.querySelectorAll('.mh-hero-slide').forEach((el, i) => {
            el.classList.toggle('active', i === idx);
            el.setAttribute('aria-hidden', String(i !== idx));
        });
        box.querySelectorAll('.hero-dot').forEach((el, i) => {
            el.classList.toggle('active', i === idx);
            el.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
        });
        const titleEl = box.querySelector('.hero-title');
        if (titleEl) titleEl.textContent = t.title || '';
        const metaEl = box.querySelector('.hero-meta');
        if (metaEl) metaEl.textContent = meta.map(x => String(x)).join(' · ');
        const genresEl = box.querySelector('.hero-genres');
        if (genresEl) {
            genresEl.innerHTML = (s.homeHeroGenres !== false && t.genres?.length)
                ? t.genres.map(g => `<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')
                : '';
            genresEl.hidden = !genresEl.innerHTML;
        }
        const synEl = box.querySelector('.hero-synopsis');
        if (synEl) {
            synEl.textContent = (s.homeHeroSynopsis !== false && t.synopsis) ? t.synopsis : '';
            synEl.hidden = !synEl.textContent;
        }
        const actionsEl = box.querySelector('.hero-actions');
        if (actionsEl) {
            actionsEl.innerHTML = `${unreleased ? '' : `<button class="btn-play" onclick="App.playTitle('${id}')"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg> Watch</button>`}
                    <button class="btn-ghost btn-mylist" onclick="App.toggleMyList('${id}')">${entry?.status ? '✓ ' + this.esc(entry.status) : '+ My List'}</button>
                    <button class="btn-ghost btn-details" aria-label="Details" onclick="App.openDetails('${id}')"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg><span>Details</span></button>`;
        }
    },

    _armHeroTimer(heroes, s) {
        clearInterval(this.heroTimer);
        this.heroTimer = null;
        if (s.homeHeroAutoRotate !== false && heroes.length > 1 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            this.heroTimer = setInterval(() => {
                if (this.currentScreen !== 'screen-home' || document.hidden || this._heroPaused || this._heroDragging || document.getElementById('mhRandomPopover') || document.getElementById('appViewport')?.classList.contains('hidden')) return;
                this.heroGo((this.heroIndex + 1) % this.heroList.length);
            }, Math.max(4, Math.min(15, Number(s.homeHeroInterval) || 8)) * 1000);
        }
    },

    renderHero() {
        const box = document.getElementById('homeHero'); if (!box) return;
        const s = Storage.getSettings(); this.heroList = this.homeHeroItems();
        if (s.showHero === false) {
            clearInterval(this.heroTimer); this.heroTimer = null;
            box.dataset.heroSig = '';
            box.innerHTML = '';
            return;
        }
        if (!this.heroList.length) {
            clearInterval(this.heroTimer); this.heroTimer = null;
            box.dataset.heroSig = '';
            box.innerHTML = this.homeLiveFailed ? '' : '<div class="skl-hero" role="status" aria-label="Loading featured anime"></div>';
            return;
        }
        const heroes = this.heroList;
        this.heroIndex = Math.max(0, Number(this.heroIndex) || 0) % heroes.length;
        const mode = ['auto', 'poster', 'banner'].includes(s.homeHeroArtwork) ? s.homeHeroArtwork : 'auto';
        const sig = this._heroSig(heroes, mode, s);
        if (box.dataset.heroSig === sig && box.querySelector('.mh-hero-slide')) {
            this._heroContentUpdate(box, heroes, s, mode);
            if (!this.heroTimer) this._armHeroTimer(heroes, s);
            return;
        }
        box.dataset.heroSig = sig;
        const slides = heroes.map((h, i) => {
            const poster = this._safeImgUrl(h.posterXL || h.poster || h.cover);
            const banner = this._safeImgUrl(h.cover || h.posterXL || h.poster);
            const mobile = mode === 'banner' ? banner : poster;
            const desktop = mode === 'poster' ? poster : banner;
            const isActive = i === this.heroIndex;
            return `<div class="mh-hero-slide ${isActive ? 'active' : ''}" aria-hidden="${isActive ? 'false' : 'true'}">${this.artworkHTML(h,{landscape:true,eager:isActive,preferred:desktop,fallback:poster,mobilePreferred:mobile})}</div>`;
        }).join('');
        const dots = heroes.map((h, i) => `<button class="hero-dot ${i === this.heroIndex ? 'active' : ''}" aria-label="Featured anime ${i + 1}" aria-pressed="${i === this.heroIndex ? 'true' : 'false'}" onclick="App.heroGo(${i})"></button>`).join('');
        box.innerHTML = `<div class="hero mh-hero" data-artwork="${mode}"
            onmouseenter="App._heroPaused=true" onmouseleave="App._heroPaused=false"
            onfocusin="App._heroPaused=true" onfocusout="if(!this.contains(event.relatedTarget)) App._heroPaused=false"
            onpointerdown="App._heroDragging=true" onpointerup="App._heroDragging=false" onpointercancel="App._heroDragging=false"
            ontouchstart="App._heroDragging=true" ontouchend="App._heroDragging=false" ontouchcancel="App._heroDragging=false">
            <div class="mh-hero-media">${slides}</div>
            <div class="hero-shade"></div><div class="hero-content">
                <div class="mh-eyebrow">Featured anime</div>
                <h1 class="hero-title"></h1>
                ${s.homeHeroMetadata !== false ? '<div class="hero-meta"></div>' : ''}
                <div class="hero-genres" hidden></div>
                <div class="hero-synopsis" hidden></div>
                <div class="hero-actions"></div>
                <div class="hero-dots">${dots}</div>
            </div></div>`;
        this._heroContentUpdate(box, heroes, s, mode);
        this._armHeroTimer(heroes, s);
    },

    heroGo(i) {
        const heroes = this.heroList || [];
        if (!heroes.length) return;
        this.heroIndex = ((Number(i) || 0) % heroes.length + heroes.length) % heroes.length;
        this._heroPaused = false;
        const box = document.getElementById('homeHero');
        const s = Storage.getSettings();
        if (box && box.querySelector('.mh-hero-slide')) {
            const mode = ['auto', 'poster', 'banner'].includes(s.homeHeroArtwork) ? s.homeHeroArtwork : 'auto';
            this._heroContentUpdate(box, heroes, s, mode);
            this._armHeroTimer(heroes, s);
            return;
        }
        this.renderHero();
    },

    toggleMyList(id) {
        const t = this.titleById(id);
        const entry = Storage.getLocalEntry(id);
        const nextStatus = (entry && entry.status) ? null : 'Plan to Watch';
        if (Storage.setLocalStatus(id, nextStatus, t ? this.titleMeta(t) : null) === false) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not update Library. Check device storage.', 'error'); } catch (e) {}
            return false;
        }
        if (this.currentScreen === 'screen-home') {
            const box = document.getElementById('homeHero');
            if (box) box.dataset.heroSig = '';
            this.renderHero();
        }
        if (this.currentScreen === 'screen-details') this.renderDetails();
        if (this.currentScreen === 'screen-library') this.renderLibrary();
    },

});
