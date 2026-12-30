// App feature module — loaded in index.html order.
Object.assign(App, {
    heroTitles() {
        if (this.heroList && this.heroList.length) return this.heroList;
        return Config.HERO_IDS.map(id => this.titleById(id));
    },

    posterArt(t, cls, inner) {
        const bg = `background:linear-gradient(155deg, hsl(${t.hue} 65% 44%), hsl(${t.hue + 45} 72% 24%))`;
        const _poster = this._safeImgUrl(t.poster);
        if (_poster) {
            /* Tracker layer Phase 4: a failed poster used to sit
               as a blank gradient forever. onerror now retries
               ONCE with a cache-busted URL (a stale edge cache
               serving a 404 is the common transient failure), then
               swaps to the letter tile. decoding="async" keeps
               image decode off the scroll path; loading="lazy"
               was already there. The tile already reserves its
               shape via .poster-art { aspect-ratio: 2/3 }, so no
               layout jump while the image loads. */
            const letter = this.esc((t.title || '?').charAt(0));
            return `<div class="poster-art ${cls || ''}" style="${bg}">${inner || ''}<img class="poster-img" src="${_poster}" alt="" loading="lazy" decoding="async" data-letter="${this.esc(letter)}" onerror="App._posterImgError(this)"></div>`;
        }
        return `<div class="poster-art ${cls || ''}" style="${bg}">${inner || ''}<span>${this.esc(String(t.title||'?').charAt(0))}</span></div>`;
    },

    /* Poster failure handler for posterArt tiles (Phase 4).
       First failure: one cache-busted retry, same URL + a query
       flag (new cache key, so a stale edge 404 doesn't repeat).
       Second failure: drop the broken img and append the letter
       span — exactly the no-poster tile, badge (if any) intact.
       The tile's lettered flag stops any duplicate span. */
    _posterImgError(img) {
        if (!img || !img.parentElement) return;
        const tile = img.parentElement;
        if (!img.dataset.retried) {
            img.dataset.retried = '1';
            img.src = img.src + (img.src.indexOf('?') !== -1 ? '&' : '?') + 'ganime-retry=1';
            return;
        }
        if (tile.dataset.lettered) return;
        tile.dataset.lettered = '1';
        if (img.remove) img.remove();
        else img.style.display = 'none';
        const s = document.createElement('span');
        s.textContent = (img.dataset && img.dataset.letter) || '?';
        tile.appendChild(s);
    },

    posterCardHTML(t, badgeHTML) {
        const s=Storage.getSettings(),landscape=s.globalCatalogOrientation==='landscape';
        const art=landscape&&t.cover?{...t,poster:t.cover}:t;
        const artClass=landscape&&!t.cover?'mh-landscape-fallback':'';
        const meta=[Number(t.score)>0?'★ '+t.score:'',t.year&&t.year!=='—'?t.year:''].filter(Boolean).join(' · ');
        const entry=s.homeLibraryBadge!==false&&Storage.getLocalEntry(t.id);
        const badge=badgeHTML|| (entry&&entry.status?'<span class="mh-library-badge" aria-label="In library">'+this.npIcon('check')+'</span>':'');
        return `
            <div class="poster-card" data-tid="${this._sid(t.id)}" onclick="App.openDetails('${this._sid(t.id)}')"
                tabindex="0" role="button" onkeydown="if(event.key==='Escape'){App.hoverOut();event.stopPropagation();}else if(event.key==='Enter'||event.key===' '){event.preventDefault();App.hoverOut();App.openDetails('${this._sid(t.id)}');}"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()" onfocus="if(this.matches(':focus-visible'))App.hoverIn(this,'${this._sid(t.id)}',true)" onblur="App.hoverOut()">
                ${this.posterArt(art, artClass, badge)}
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
    homeMoveRow(i,delta){
        const rows=this.homeOrder(),j=i+delta;
        if(i<0||i>=rows.length||j<0||j>=rows.length)return;
        [rows[i],rows[j]]=[rows[j],rows[i]];
        Storage.updateSetting('homeCatalogOrder',rows);this.renderRails();this.renderSettings();
    },
    homeToggleRow(i){
        const name=this.homeOrder()[i];if(!name)return;
        const h=this.homeHidden();Storage.updateSetting('homeHiddenCatalogs',h.includes(name)?h.filter(x=>x!==name):[...h,name]);this.renderRails();this.renderSettings();
    },
    homeResetRows(){
        Storage.updateSetting('homeCatalogOrder',[]);Storage.updateSetting('homeHiddenCatalogs',[]);this.renderRails();this.renderSettings();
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
    renderContinueWatching() {
        const cw = document.getElementById('homeContinueWatching');
        if (!cw) return;
        const prefs = Storage.getSettings();
        if (prefs.showContinueWatching === false) { cw.innerHTML = ''; return; }
        cw.dataset.style = prefs.continueWatchingStyle || 'wide';
        const resumes = Storage.resumePositions();
        const map = Storage.getWatched();
        let entries = [...new Set([...Object.keys(map), ...Object.keys(resumes)])]
            .map(id => ({ id, eps: map[id]?.eps || [], resume: resumes[id], meta: resumes[id]?.meta || map[id]?.meta, updatedAt: Math.max(map[id]?.updatedAt || 0, resumes[id]?.at || 0) }))
            .filter(e => e.eps.length || e.resume)
            .sort((a, b) => b.updatedAt - a.updatedAt);
        /* Tracking merge: with AniList connected, its Watching and
           Rewatching progress joins in — the shown count is the
           further-along of local marks and tracker progress.
           The Tracking page's Data Source selector (Fix 8b) gates
           this: 'tracked' merges as below; 'cloud' shows only the
           app's own store (the future GAnime Cloud source). */
        if ((Storage.getSettings().continueWatchingSource || 'tracked') === 'tracked' && this.activeTrackerName() !== 'Local') {
            if ((!this.trackingLists || this.trackingListsProvider !== this.activeTrackerName() || Date.now() - this.trackingListsAt > 60000) && !this.trackingFetch) {
                this.fetchTrackingLists().then(lists => { if (lists && this.currentScreen === 'screen-home' && this.trackingListsProvider === this.activeTrackerName() && Date.now() - this.trackingListsAt < 60000) this.renderContinueWatching(); });
            }
            if (this.trackingLists && this.trackingListsProvider === this.activeTrackerName()) {
                const byId = {};
                entries.forEach(e => { byId[e.id] = e; });
                ['CURRENT', 'REPEATING'].forEach(key => {
                    const g = this.trackingLists[key];
                    if (!g) return;
                    (g.entries || []).forEach(le => {
                        if (!le.progress || !le.media) return;
                        const id = le.media.id;
                        const meta = { title: le.media.title, poster: le.media.poster, cover: le.media.cover, total: this.episodeTotal(le.media), anilistId: le.media.anilistId, year: le.media.year, hue: le.media.hue };
                        if (byId[id]) {
                            byId[id].trackerProgress = Math.max(byId[id].trackerProgress || 0, le.progress);
                            if (le.updatedAt) byId[id].updatedAt = Math.max(byId[id].updatedAt || 0, le.updatedAt * 1000);
                            if (!byId[id].meta) byId[id].meta = meta;
                        } else {
                            const ne = { id, eps: [], trackerProgress: le.progress, updatedAt: le.updatedAt ? le.updatedAt * 1000 : 1, meta };
                            entries.push(ne); byId[id] = ne;
                        }
                    });
                });
                entries.sort((a, b) => b.updatedAt - a.updatedAt);
            }
        }
        /* Completed titles leave Continue Watching (2026-10-28):
           a finished series is not something to continue. The
           math matches the card's own done rule (total known +
           watched >= total); unknown totals never count as done,
           so those titles stay. Runs after the tracker merge, so
           a tracker push that completes a title hides it too. */
        entries = entries.filter(e => {
            const meta = e.meta || {};
            const t = this.titleCache[e.id] || {};
            const total = Math.max(meta.total || 0, this.episodeTotal(t), t.nextEp || 0, meta.nextEp || 0);
            const watchedCount = Math.max(e.eps.length, e.trackerProgress || 0);
            return e.resume || !(total && watchedCount >= total);
        });
        /* P2 CW dismiss: hide-until-update, local per profile.
           A card hidden at time T reappears when its watched/
           resume/tracker updatedAt moves past T. Restore via
           the Show hidden toggle. Not synced (no cloud field). */
        const dismissed = this._cwDismissed();
        const isHidden = e => dismissed[e.id] && (e.updatedAt || 0) <= dismissed[e.id];
        const hiddenCount = entries.filter(isHidden).length;
        if (!this._cwShowHidden) entries = entries.filter(e => !isHidden(e));
        if (!entries.length && !hiddenCount) { cw.innerHTML = ''; return; }
        cw.innerHTML = `
            <div class="home-section">
                <div class="section-label">Continue watching${hiddenCount ? ` <button class="btn-mini cw-hidden-toggle" onclick="App.toggleCwHidden()">${this._cwShowHidden ? 'Hide hidden' : 'Show hidden (' + hiddenCount + ')'}</button>` : ''}</div>
                <div class="rail-row">
                    ${entries.map(e => {
                        const cached = this.titleCache[e.id];
                        const meta = e.meta || {};
                        if (!cached && meta.title) {
                            /* Seed a minimal title so Details/streams
                               can open this card in a fresh session.
                               Thin + stale: it fills gaps only and
                               ensureTitle() will hydrate it. */
                            this.cacheTitles([{
                                id: e.id, title: meta.title, poster: meta.poster || '', cover: meta.cover || '',
                                eps: meta.total || 0, anilistId: meta.anilistId || null, year: meta.year || '',
                                hue: meta.hue || 210, type: 'TV', score: '', synopsis: '', genres: [], studio: '', duration: 24
                            }], { fetchedAt: 0 });
                        }
                        const t = this.titleCache[e.id] || {};
                        const name = meta.title || t.title || 'Unknown title';
                        const total = Math.max(meta.total || 0, this.episodeTotal(t), t.nextEp || 0, meta.nextEp || 0);
                        const watchedCount = Math.max(e.eps.length, e.trackerProgress || 0);
                        let next = (e.trackerProgress || 0) + 1;
                        while (e.eps.includes(next)) next++;
                        if (e.resume) next = e.resume.ep || 1;
                        const epData = (meta.anilistId || t.anilistId) ? Storage.getEpisodeData(meta.anilistId || t.anilistId) : null;
                        const nextEp = epData && epData.eps ? epData.eps.find(x => x.n === next) : null;
                        const resumeTime = e.resume ? Math.floor(e.resume.seconds / 60) + ':' + String(Math.floor(e.resume.seconds % 60)).padStart(2, '0') : '';
                        const sub = e.resume
                            ? (t.type === 'Movie' ? 'Resume' : 'Resume EP ' + next) + ' at ' + resumeTime
                            : 'EP ' + next + (nextEp && nextEp.title ? ' · ' + this._escEp(nextEp.title) : '') + (total ? ' · ' + watchedCount + '/' + total + ' watched' : '');
                        const pct = total ? Math.max(0, Math.min(100, Math.round(watchedCount / total * 100))) : 0;
                        const artwork=prefs.continueWatchingStyle==='poster'?(meta.poster||t.poster||meta.cover||t.cover):(meta.cover||t.cover||meta.poster||t.poster);
                        const art = this._safeImgUrl(artwork)
                            ? `background-image:url('${this._safeImgUrl(artwork)}'); background-size:cover; background-position:center 30%`
                            : `background:linear-gradient(150deg, hsl(${meta.hue || t.hue || 210} 60% 38%), hsl(${(meta.hue || t.hue || 210) + 45} 65% 20%))`;
                        const hidden = isHidden(e);
                        return `
                        <div class="cw-card${hidden ? ' cw-card-hidden' : ''}" onclick="App.openStreams('${this._sid(e.id)}', ${e.resume ? e.resume.ep : next})"
                            ${cached ? `onmouseenter="App.hoverIn(this,'${this._sid(e.id)}')" onmouseleave="App.hoverOut()"` : ''}>
                            <div class="cw-art" style="${art}"><span>▶</span><button class="cw-dismiss" title="${hidden ? 'Restore to Continue Watching' : 'Hide from Continue Watching'}" aria-label="${hidden ? 'Restore' : 'Hide'} ${this._escEp(name)}" onclick="event.stopPropagation(); App.${hidden ? 'restoreCw' : 'dismissCw'}('${this._sid(e.id)}')">${hidden ? '↩' : '✕'}</button></div>
                            <div class="cw-info">
                                <div class="cw-title">${this._escEp(name)}</div>
                                <div class="setting-desc">${sub}</div>
                                <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                            </div>
                        </div>`;
                    }).join('')}
                </div>
            </div>`;
    },

    _cwDismissedKey() { return 'ganime_cw_dismissed_' + (Storage.getActiveProfileId() || 'guest'); },
    _cwDismissed() {
        try { return JSON.parse(localStorage.getItem(this._cwDismissedKey()) || '{}') || {}; } catch (e) { return {}; }
    },
    dismissCw(id) {
        const d = this._cwDismissed();
        d[id] = Date.now();
        try { localStorage.setItem(this._cwDismissedKey(), JSON.stringify(d)); } catch (e) {}
        this.renderContinueWatching();
    },
    restoreCw(id) {
        const d = this._cwDismissed();
        delete d[id];
        try { localStorage.setItem(this._cwDismissedKey(), JSON.stringify(d)); } catch (e) {}
        this.renderContinueWatching();
    },
    toggleCwHidden() { this._cwShowHidden = !this._cwShowHidden; this.renderContinueWatching(); },

    renderCollections() {
        const root = document.getElementById('homeCollections');
        if (!root) return;
        const folders = Storage.getSettings().websiteCollections || [];
        root.innerHTML = folders.filter(folder => folder.items.length).map(folder => {
            folder.items.forEach(title => { if (!this.titleCache[title.id]) this.cacheTitles([title], { fetchedAt: 0 }); });
            return `<section class="home-section"><h3 class="section-label">${this.esc(folder.name)}</h3>
                <div class="rail-row">${folder.items.map(title => this.posterCardHTML(this.titleById(title.id))).join('')}</div></section>`;
        }).join('');
    },

    collectionPicker(forTitle = false) {
        const folders = Storage.getSettings().websiteCollections || [];
        const rows = folders.map((folder, i) => {
            if (!forTitle) return `<p>${this.esc(folder.name)} · ${folder.items.length} titles</p>`;
            const included = folder.items.some(t => t.id === this.currentTitleId);
            return `<button class="btn-secondary" onclick="App.toggleCollectionTitle(${i})">${included ? '✓ ' : ''}${this.esc(folder.name)}</button>`;
        });
        this.openModal(`<h3 class="modal-title">Collections</h3>${rows.join('')}
            <form onsubmit="event.preventDefault(); App.createCollection(this.elements.folder.value, ${forTitle})">
                <input class="app-input" name="folder" required maxlength="80" placeholder="Collection name" aria-label="Collection name">
                <button class="btn-secondary">Create collection</button></form>
            <button class="btn-primary" onclick="App.closeModal()">Done</button>`);
    },

    createCollection(name, forTitle) {
        const folders = Storage.getSettings().websiteCollections || [];
        name = name.trim();
        if (!name || folders.some(f => f.name === name)) return;
        Storage.updateSetting('websiteCollections', [...folders, { name, items: [] }]);
        this.collectionPicker(forTitle);
    },

    toggleCollectionTitle(index) {
        const folders = Storage.getSettings().websiteCollections || [];
        const folder = folders[index];
        const title = this.titleById(this.currentTitleId);
        if (!folder || !title || title.isPlaceholder) return;
        folder.items = folder.items.some(t => t.id === title.id)
            ? folder.items.filter(t => t.id !== title.id) : [...folder.items, title];
        Storage.updateSetting('websiteCollections', folders);
        this.renderCollections();
        this.collectionPicker(true);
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
                </header><div class="mh-seeall-tools"><select id="mhSeeAllSort" aria-label="Sort loaded titles" onchange="App.setSeeAllPresentation('sort',this.value)"><option value="default" ${sort==='default'?'selected':''}>Default order</option><option value="title" ${sort==='title'?'selected':''}>Loaded titles A–Z</option><option value="score" ${sort==='score'?'selected':''}>Loaded titles by score</option></select><button id="mhSeeAllViewgrid" aria-pressed="${view==='grid'}" onclick="App.setSeeAllPresentation('view','grid')">Grid</button><button id="mhSeeAllViewlist" aria-pressed="${view==='list'}" onclick="App.setSeeAllPresentation('view','list')">List</button></div><div class="search-grid mh-seeall-grid" data-view="${view}">${items.map(renderItem).join('')}</div><div class="mh-seeall-status">${foot}</div>`;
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


    renderHero() {
        const box=document.getElementById('homeHero');if(!box)return;
        clearInterval(this.heroTimer);this.heroTimer=null;
        const s=Storage.getSettings();this.heroList=this.homeHeroItems();
        if(s.showHero===false){box.innerHTML='';return;}
        if(!this.heroList.length){box.innerHTML=this.homeLiveFailed?'':'<div class="skl-hero" role="status" aria-label="Loading featured anime"></div>';return;}
        const heroes=this.heroList;
        this.heroIndex=Math.max(0,Number(this.heroIndex)||0)%heroes.length;
        const t=heroes[this.heroIndex],id=this._sid(t.id),entry=Storage.getLocalEntry(t.id);
        const poster=this._safeImgUrl(t.posterXL||t.poster||t.cover),banner=this._safeImgUrl(t.cover||t.posterXL||t.poster);
        const mode=['auto','poster','banner'].includes(s.homeHeroArtwork)?s.homeHeroArtwork:'auto';
        const mobile=mode==='banner'?banner:poster,desktop=mode==='poster'?poster:banner;
        const status=t.status?String(t.status).replace(/_/g,' '):'';
        const unreleased=['NOT_YET_RELEASED','CANCELLED'].includes(String(t.status||'').toUpperCase().replace(/ /g,'_'));
        const dots=heroes.map((h,i)=>`<button class="hero-dot ${i===this.heroIndex?'active':''}" aria-label="Featured anime ${i+1}" onclick="App.heroGo(${i})"></button>`).join('');
        const meta=[Number(t.score)>0?'★ '+t.score:'',t.year&&t.year!=='—'?t.year:'',t.type,status].filter(Boolean);
        box.innerHTML=`<div class="hero mh-hero" data-artwork="${mode}" onmouseenter="App._heroPaused=true" onmouseleave="App._heroPaused=false" onfocusin="App._heroPaused=true" onfocusout="if(!this.contains(event.relatedTarget)) App._heroPaused=false">
            <picture class="mh-hero-media"><source media="(min-width:768px)" srcset="${desktop}"><img src="${mobile}" alt="" fetchpriority="high" onerror="this.onerror=null;this.closest('picture').hidden=true"></picture>
            <div class="hero-shade"></div><div class="hero-content">
                <div class="mh-eyebrow">Featured anime</div>
                <h1 class="hero-title">${this.esc(t.title)}</h1>
                ${s.homeHeroMetadata!==false?`<div class="hero-meta">${meta.map(x=>this.esc(String(x))).join(' · ')}</div>`:''}
                ${s.homeHeroGenres!==false&&t.genres?.length?`<div class="hero-genres">${t.genres.map(g=>`<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')}</div>`:''}
                ${s.homeHeroSynopsis!==false&&t.synopsis?`<div class="hero-synopsis">${this.esc(t.synopsis)}</div>`:''}
                <div class="hero-actions">
                    ${unreleased?'':`<button class="btn-play" onclick="App.playTitle('${id}')"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg> Watch</button>`}
                    <button class="btn-ghost btn-mylist" onclick="App.toggleMyList('${id}')">${entry?.status?'✓ '+this.esc(entry.status):'+ My List'}</button>
                    <button class="btn-ghost btn-details" aria-label="Details" onclick="App.openDetails('${id}')"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg><span>Details</span></button>
                </div><div class="hero-dots">${dots}</div>
            </div></div>`;
        if(s.homeHeroAutoRotate!==false&&heroes.length>1&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
            this.heroTimer=setInterval(()=>{if(this.currentScreen!=='screen-home'||document.hidden||this._heroPaused||document.getElementById('mhRandomPopover')||document.getElementById('appViewport')?.classList.contains('hidden'))return;this.heroGo((this.heroIndex+1)%this.heroList.length);},Math.max(4,Math.min(15,Number(s.homeHeroInterval)||8))*1000);
        }
    },

    heroGo(i) {
        this.heroIndex = i;
        this._heroPaused=false;
        this.renderHero();
    },

    toggleMyList(id) {
        const t = this.titleById(id);
        const entry = Storage.getLocalEntry(id);
        const nextStatus = (entry && entry.status) ? null : 'Plan to Watch';
        Storage.setLocalStatus(id, nextStatus, t ? this.titleMeta(t) : null);
        if (this.currentScreen === 'screen-home') this.renderHero();
        if (this.currentScreen === 'screen-details') this.renderDetails();
        if (this.currentScreen === 'screen-library') this.renderLibrary();
    },

});
