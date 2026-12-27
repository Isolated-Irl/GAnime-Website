// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Library (Tracking stage) ---------- */
    sortLibraryEntries(entries) {
        const mode = this.librarySort || 'UPDATED_DESC';
        return entries.slice().sort((a, b) => {
            switch (mode) {
                case 'COMPLETED_DESC': return (b.completedAt - a.completedAt) || (b.updatedAt - a.updatedAt);
                case 'ADDED_DESC': return (b.createdAt - a.createdAt) || (b.entryId - a.entryId);
                case 'PROGRESS_DESC': return (b.progress - a.progress) || (b.updatedAt - a.updatedAt);
                case 'SCORE_DESC': return (b.score - a.score) || ((b.media.scorePct || 0) - (a.media.scorePct || 0));
                case 'AVG_SCORE_DESC': return (b.media.scorePct || 0) - (a.media.scorePct || 0);
                case 'YEAR_DESC': return (parseInt(b.media.year, 10) || 0) - (parseInt(a.media.year, 10) || 0);
                case 'TITLE_ASC': return (a.media.title || '').localeCompare(b.media.title || '');
                case 'UPDATED_DESC':
                default: return (b.updatedAt - a.updatedAt) || (b.entryId - a.entryId);
            }
        });
    },

    setLibrarySort(value) {
        this.librarySort = value;
        this.librarySortMenuOpen = false;
        this.renderLibrary();
    },

    toggleLibrarySortMenu() {
        this.librarySortMenuOpen = !this.librarySortMenuOpen;
        this.renderLibrary();
    },

    /* Three-bar sort icon, used only on the sort button in the
       source row (the status button now shows the status icon). */
    sortIconSVG() {
        return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="15" y2="12"/><line x1="4" y1="18" x2="10" y2="18"/><path d="M17 4l3 3-3 3" fill="none"/></svg>`;
    },

    /* Per-status icons, AniList-sheet style (outline, currentColor):
       the floating button shows the CURRENT status's icon, and every
       status row/pill shows its own — so switching shows the
       respective logo. The sort icon stays only on the sort button. */
    statusIconSVG(key) {
        const open = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
        const icons = {
            ALL: `${open}<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
            Watching: `${open}<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/></svg>`,
            Completed: `${open}<circle cx="12" cy="12" r="10"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>`,
            'Plan to Watch': `${open}<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
            'On Hold': `${open}<circle cx="12" cy="12" r="10"/><line x1="10" y1="8" x2="10" y2="16"/><line x1="14" y1="8" x2="14" y2="16"/></svg>`,
            Dropped: `${open}<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>`,
            Rewatching: `${open}<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`,
        };
        return icons[key] || icons.ALL;
    },

    librarySourceTab: 'Local',
    localLibFilter: 'ALL',
    librarySortMenuOpen: false,

    setLibrarySource(src) {
        this.librarySourceTab = src;
        /* Errors belong to the previous tab: without this reset, a
           MAL error would keep showing on the Simkl tab (and every
           other tab) until Retry cleared it. */
        this.trackingError = '';
        if (src !== 'Local') {
            /* Same partial-overwrite bug as setCwSource — fixed
               the same way (merge one key, keep everything else). */
            Storage.updateSetting('librarySource', src);
            if (this.trackingListsProvider !== src) {
                /* Per-provider memory: a tab you already loaded
                   shows instantly from its own cache instead of
                   refetching. A cache older than 60 s still shows
                   instantly, then refreshes in the background. */
                const cached = this.trackingCache[src];
                if (cached) {
                    this.trackingLists = cached.lists;
                    this.trackingListsAt = cached.at;
                    this.trackingListsProvider = src;
                    if (Date.now() - cached.at > 60000) {
                        this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    }
                } else {
                    this.trackingLists = null;
                    this.trackingListsAt = 0;
                }
            }
        }
        this.renderLibrary();
    },

    setLocalLibFilter(key) {
        this.localLibFilter = key;
        this.renderLibrary();
    },

    /* The Local source (Fix 2/4c): statuses from Add to Library
       + the saved-episodes section. Bookmark is gone — saved
       episodes live here, inside Local. */
    libraryLocalHTML() {
        const lib = Storage.getLocalLibrary();
        const statuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const ids = Object.keys(lib);
        const counts = {};
        statuses.forEach(s => { counts[s] = ids.filter(id => lib[id].status === s).length; });
        const filter = this.localLibFilter || 'Watching';
        const chips = ['ALL'].concat(statuses).map(k => {
            const label = k === 'ALL' ? 'All' : k;
            const count = k === 'ALL' ? ids.filter(id => lib[id].status).length : counts[k];
            return `<button class="ftab ${filter === k ? 'active' : ''}" onclick="App.setLocalLibFilter('${k}')">${label} · ${count}</button>`;
        }).join('');
        const watchedMap = Storage.getWatched();
        const entryTitle = id => {
            const meta = (lib[id] && lib[id].meta) || {};
            const t = { id, title: meta.title || 'Unknown title', poster: meta.poster || '', cover: meta.cover || '', hue: meta.hue || 210, year: meta.year || '', type: meta.type || 'TV', eps: meta.total || 0, score: '—', anilistId: meta.anilistId || null };
            this.cacheTitles([t], { fetchedAt: 0 });
            return this.titleCache[id] || t;
        };
        const shown = ids.filter(id => lib[id].status && (filter === 'ALL' || lib[id].status === filter));
        /* Local sort (2026-10-27 fix): the sort button used to do
           nothing here — only tracker lists were sorted. Mirror
           sortLibraryEntries with local fields (updatedAt exists on
           every entry; addedAt/completedAt/score do not, so Added
           falls back to updatedAt, Completed puts finished titles
           first, and score sorts keep order when no score exists). */
        const sortMode = this.librarySort || 'UPDATED_DESC';
        const localSort = (a, b) => {
            const ea = lib[a], eb = lib[b];
            const ma = ea.meta || {}, mb = eb.meta || {};
            const seenA = ((watchedMap[a] || {}).eps || []).length, seenB = ((watchedMap[b] || {}).eps || []).length;
            const progA = ma.total ? seenA / ma.total : 0, progB = mb.total ? seenB / mb.total : 0;
            switch (sortMode) {
                case 'COMPLETED_DESC': {
                    const ca = ea.status === 'Completed' ? 1 : 0, cb = eb.status === 'Completed' ? 1 : 0;
                    return (cb - ca) || ((eb.updatedAt || 0) - (ea.updatedAt || 0));
                }
                case 'ADDED_DESC': return (eb.updatedAt || 0) - (ea.updatedAt || 0);
                case 'PROGRESS_DESC': return (progB - progA) || ((eb.updatedAt || 0) - (ea.updatedAt || 0));
                case 'SCORE_DESC':
                case 'AVG_SCORE_DESC': return (parseFloat(mb.scorePct) || parseFloat(mb.score) || 0) - (parseFloat(ma.scorePct) || parseFloat(ma.score) || 0);
                case 'YEAR_DESC': return (parseInt(mb.year, 10) || 0) - (parseInt(ma.year, 10) || 0);
                case 'TITLE_ASC': return (ma.title || '').localeCompare(mb.title || '');
                case 'UPDATED_DESC':
                default: return (eb.updatedAt || 0) - (ea.updatedAt || 0);
            }
        };
        shown.sort(localSort);
        const cards = shown.map(id => {
            const t = entryTitle(id);
            const total = this.episodeTotal(t);
            const seen = ((watchedMap[id] || {}).eps || []).length;
            /* Same caught-up rule as the tracker cards: no total +
               airing show fills against episodes out so far, and
               no bar at all when neither is known. */
            const aired = (!total && t.nextEp) ? (t.nextEp - 1) : 0;
            const denom = total || aired;
            const pct = denom ? Math.min(100, Math.round((seen / denom) * 100)) : 0;
            const bar = denom ? `<div class="lib-prog"><div class="wavy-track"><div class="wavy-fill" style="width:${pct}%"></div></div></div>` : '';
            const badge = `<span class="lib-ep-badge">${total ? seen + '/' + total : seen}</span>`;
            return `<div class="lib-item">${this.posterCardHTML(t, badge)}${bar}</div>`;
        }).join('');
        const savedIds = ids.filter(id => (lib[id].savedEps || []).length);
        const savedHTML = savedIds.length ? `
            <div class="section-head" style="margin-top:22px">SAVED EPISODES</div>
            <div class="search-grid">${savedIds.map(id => {
                const t = entryTitle(id);
                return `<div class="lib-item">${this.posterCardHTML(t)}<div class="lib-prog"><span>${lib[id].savedEps.slice().sort((a, b) => a - b).map(n => 'EP ' + n).join(' · ')}</span></div></div>`;
            }).join('')}</div>` : '';
        return `
            <div class="stream-tabs lib-status-row" style="margin-bottom:14px">${chips}</div>
            ${cards ? `<div class="search-grid">${cards}</div>` : `<p class="text-secondary">${filter === 'ALL' ? 'Nothing in your Local library yet — Add to Library on any title puts it here.' : 'No titles with this status yet.'}</p>`}
            ${savedHTML}`;
    },

    renderLibrary() {
        const controls = document.getElementById('libraryControls');
        const grid = document.getElementById('libraryGrid');
        if (!controls || !grid) return;
        const source = this.librarySourceTab || 'Local';
        const auth = Storage.getAuthState();
        const localLabel = auth && auth.signedIn ? 'Cloud' : 'Local';
        const srcBtn = (key, label) => `<button class="ftab ${source === key ? 'active' : ''}" onclick="App.setLibrarySource('${key}')">${label}</button>`;
        const sortMenu = this.librarySortMenuOpen ? `<div class="lib-sort-menu">${this.LIBRARY_SORTS.map(p => `<button class="lib-sort-row ${this.librarySort === p[0] ? 'on' : ''}" onclick="App.setLibrarySort('${p[0]}')">${p[1]}</button>`).join('')}</div>` : '';
        const headerHTML = `
            <div class="lib-head"><h2 class="screen-title">Library</h2></div>
            <div class="stream-tabs lib-sources">${srcBtn('Local', localLabel)}${srcBtn('AniList', 'AniList')}${srcBtn('MyAnimeList', 'MAL')}${srcBtn('Simkl', 'Simkl')}<button class="lib-sort-icon" onclick="App.toggleLibrarySortMenu()" title="Sort">${this.sortIconSVG()}</button></div>${sortMenu}
            <div style="margin-top:10px">${Tracker.syncIndicatorHTML()}</div>`;
        if (source === 'Local') {
            this._libRenderedSig = null;
            controls.innerHTML = headerHTML;
            grid.innerHTML = this.libraryLocalHTML();
            return;
        }
        /* Heal a tab/preference divergence: the visible tab is the
           user's selection, so when it names a connected tracker
           but the preference drifted (Back-button return after a
           profile switch, or a cloud settings merge reverting it),
           adopt the tab as the preference and restore its cached
           list — exactly as tapping the tab would. Without this,
           a connected tab showed the "not connected" card whenever
           the preference and the tab disagreed. */
        if (this.activeTrackerName() !== source) {
            const srcConn0 = source === 'AniList' ? Storage.getAnilistConn()
                : source === 'Simkl' ? Storage.getSimklConn()
                : source === 'MyAnimeList' ? Storage.getMalConn() : null;
            if (srcConn0 && (srcConn0.accessToken || (source === 'MyAnimeList' && srcConn0.hasList))) {
                this.trackingError = '';
                Storage.updateSetting('librarySource', source);
                const cached = this.trackingCache[source];
                if (cached) {
                    this.trackingLists = cached.lists;
                    this.trackingListsAt = cached.at;
                    this.trackingListsProvider = source;
                    if (Date.now() - cached.at > 60000) {
                        this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    }
                } else {
                    this.trackingLists = null;
                    this.trackingListsAt = 0;
                }
            }
        }
        const active = this.activeTrackerName();
        const conn = active === 'AniList' ? Storage.getAnilistConn()
            : active === 'Simkl' ? Storage.getSimklConn()
            : active === 'MyAnimeList' ? Storage.getMalConn() : null;
        if (active !== source || !conn) {
            this._libRenderedSig = null;
            const opener = source === 'AniList' ? 'App.connectAnilistOneClick()' : source === 'Simkl' ? 'App.connectSimklOneClick()' : 'App.connectMalOneClick()';
            controls.innerHTML = headerHTML;
            grid.innerHTML = `
                <div class="provider-card">
                    <div class="provider-brand">${source === 'MyAnimeList' ? 'MyAnimeList' : source} is not connected</div>
                    <button class="btn-white" onclick="${opener}">Connect ${source === 'MyAnimeList' ? 'MAL' : source}</button>
                </div>`;
            return;
        }
        /* Tracker layer Phase 2 (instant open): if the displayed
           slot is empty, restore this tab's list from RAM first —
           a Retry or a back-button return can leave the slot empty
           while RAM still holds the list. */
        if (!this.trackingLists || this.trackingListsProvider !== source) {
            const ram = this.trackingCache[source];
            if (ram) {
                this.trackingLists = ram.lists;
                this.trackingListsAt = ram.at;
                this.trackingListsProvider = source;
            }
        }
        const chips = [{ key: 'ALL', label: 'All' }].concat(AniList.LIST_STATUSES).map(s => {
            const count = s.key === 'ALL'
                ? Object.values(this.trackingLists || {}).reduce((n, g) => n + (g.entries || []).length, 0)
                : ((this.trackingLists || {})[s.key] || {}).entries?.length || 0;
            return `<button class="ftab ${this.libraryFilter === s.key ? 'active' : ''}" onclick="App.setLibraryFilter('${s.key}')">${s.label}${this.trackingLists ? ' · ' + count : ''}</button>`;
        }).join('');
        controls.innerHTML = headerHTML + `
            <p class="text-secondary" style="margin-bottom:12px">${active}${conn.user && conn.user.name ? ' · @' + this.esc(conn.user.name) : ''}</p>
            <div class="stream-tabs" style="align-items:center">${chips}</div>`;
        /* Full-page error only when nothing is displayed. A list
           on screen plus a failed refresh shows as a chip above
           the cards (see below), never a wipe. */
        if (this.trackingError && !this.trackingLists) {
            this._libRenderedSig = null;
            grid.innerHTML = `<p class="text-secondary">${this.esc(this.trackingError)}</p><button class="btn-secondary" onclick="App.retryLibrary()">Retry</button>`;
            return;
        }
        if (!this.trackingLists) {
            /* Tracker layer Phase 2: no skeleton if a persisted
               list exists. The store read is async, so this render
               returns WITHOUT touching the grid (previous content
               stays) and the read's callback either renders the
               cached list or falls back to skeleton + fetch. */
            if (typeof TrackStore !== 'undefined') {
                if (this._libStoreLoading && this._libStoreLoading[source]) return;
                (this._libStoreLoading || (this._libStoreLoading = {}))[source] = true;
                const pid = Storage.getActiveProfileId();
                const skeletonHTML = '<div class="search-grid">' + Array.from({ length: 12 }, () => '<div class="skl-card"></div>').join('') + '</div>';
                const showSkeletonAndFetch = () => {
                    this._libRenderedSig = null;
                    grid.innerHTML = skeletonHTML;
                    this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                };
                TrackStore.getList(source, pid).then(stored => {
                    delete this._libStoreLoading[source];
                    if (this.currentScreen !== 'screen-library' || this.librarySourceTab !== source) return;
                    if (stored) {
                        const lists = TrackStore.expandLists(stored.lists);
                        this.trackingCache[source] = { lists, at: stored.at };
                        this.trackingLists = lists;
                        this.trackingListsAt = stored.at;
                        this.trackingListsProvider = source;
                        this.renderLibrary();
                        /* Stale-while-revalidate: the cached list
                           is on screen now; refresh behind it
                           unless a fetch is already running. */
                        if (!this.trackingFetch) this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    } else if (!this.trackingLists) {
                        showSkeletonAndFetch();
                    }
                }).catch(() => {
                    delete this._libStoreLoading[source];
                    if (this.currentScreen !== 'screen-library' || this.librarySourceTab !== source || this.trackingLists) return;
                    showSkeletonAndFetch();
                });
                return;
            }
            this._libRenderedSig = null;
            grid.innerHTML = '<div class="search-grid">' + Array.from({ length: 12 }, () => '<div class="skl-card"></div>').join('') + '</div>';
            this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
            return;
        }
        /* Stale display: a mark on Details only zeroes the
           timestamps, it never re-fetches Library — so coming back
           here kept showing old bars until a tab switch. Mirror
           setLibrarySource: keep showing the stale list, refresh
           it in the background. The cooldown stops a failed
           refresh from re-kicking on every re-render. */
        const staleAt = this.trackingListsAt || 0;
        if (staleAt === 0 || Date.now() - staleAt > 60000) {
            if (!this.trackingFetch && Date.now() - (this._libBgAt || 0) > 30000) {
                this._libBgAt = Date.now();
                this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
            }
        }
        const groups = this.libraryFilter === 'ALL'
            ? AniList.LIST_STATUSES.map(s => (this.trackingLists[s.key] || {}).entries || [])
            : [((this.trackingLists[this.libraryFilter] || {}).entries || [])];
        const entries = this.sortLibraryEntries([].concat.apply([], groups));
        /* Tracker layer Phase 3: a render with fallback cards
           still waiting on AniList retries them (max 3 rounds).
           Placed before the diff-skip, so even a render that
           changes nothing still gets its retry chance. */
        this._kickHydrationRetry(source);
        /* Tracker layer Phase 2: rewrite the grid only when
           something actually changed (list content, filter, sort,
           or the refresh-error state) — a background refresh that
           lands identical data must not rewrite hundreds of cards
           and flicker the screen. The chip rides on the same grid
           write, so a failed refresh adds it without wiping. */
        /* The sig also covers total + next episode: a refresh
           that only announces a total or drops a new episode
           used to leave the card's old text on screen, because
           status/progress alone hadn't changed. */
        const listSig = entries.map(e => e.entryId + ':' + e.status + ':' + (e.progress || 0) + ':' + ((e.media && e.media.eps) || 0) + ':' + ((e.media && e.media.nextEp) || 0)).join('|');
        const sig = source + '|' + this.libraryFilter + '|' + this.librarySort + '|' + (this.trackingRefreshError ? 'ERR' : '') + '|' + listSig;
        const refreshChip = this.trackingRefreshError
            ? `<div style="margin:0 0 12px"><span class="text-secondary">Couldn't refresh</span> <button class="btn-secondary" onclick="App.retryLibrary()">Retry</button></div>`
            : '';
        if (!entries.length) {
            grid.innerHTML = refreshChip + '<p class="text-secondary">This list is empty on ' + this.esc(active) + '.</p>';
            this._libRenderedSig = sig;
            return;
        }
        if (sig === this._libRenderedSig) return;
        grid.innerHTML = refreshChip + `<div class="search-grid">${entries.map(e => this.libraryCardHTML(e)).join('')}</div>`;
        this._libRenderedSig = sig;
    },

    /* The progress line under a Library card, factored out of
       libraryCardHTML so a hydrated card patch can refresh it
       without rebuilding the whole card (Phase 3). Output is
       identical to the old inline version. */
    libProgHTML(e) {
        const t = e.media;
        const total = this.episodeTotal(t);
        /* Caught-up bar (all tabs): with no announced total, an
           airing show fills against episodes out so far (nextEp -
           1), so the bar moves as you watch and as new episodes
           drop. With neither a total nor a next episode, no bar
           renders at all — a 0% bar would wrongly read as
           "nothing watched". */
        const aired = (!total && t.nextEp) ? (t.nextEp - 1) : 0;
        const denom = total || aired;
        const pct = denom ? Math.min(100, Math.round((e.progress / denom) * 100)) : 0;
        const bar = denom ? `<div class="wavy-track"><div class="wavy-fill" style="width:${pct}%"></div></div>` : '';
        return `${bar}
            <span>${e.progress}${total ? ' / ' + total : ''} eps</span>`;
    },

    libraryCardHTML(e) {
        return `<div class="lib-item">
            ${this.posterCardHTML(e.media)}
            <div class="lib-prog">${this.libProgHTML(e)}</div>
        </div>`;
    },

    setLibraryFilter(key) {
        this.libraryFilter = key;
        if (key === 'COMPLETED' && this.librarySort === 'UPDATED_DESC') this.librarySort = 'COMPLETED_DESC';
        this.renderLibrary();
    },

    retryLibrary() {
        /* Tracker layer Phase 2: Retry never wipes a displayed
           list — it clears the errors, forces the list stale, and
           re-renders (a displayed list stays up while the refresh
           runs; with nothing displayed, the store/skeleton path
           runs as usual). */
        this.trackingError = '';
        this.trackingRefreshError = '';
        this.trackingListsAt = 0;
        this._libBgAt = 0;
        this.renderLibrary();
    },

});
