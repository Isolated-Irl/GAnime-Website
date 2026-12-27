// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Search: AniList filter bar + sections + fuzzy (Full Mirror) ---------- */
    searchTimer: null,
    searchReady: false,
    tagList: [],
    lastResults: [],
    GENRES: ['Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'],
    SEASONS: [['WINTER', 'Winter'], ['SPRING', 'Spring'], ['SUMMER', 'Summer'], ['FALL', 'Fall']],
    FORMATS: [['TV', 'TV Show'], ['MOVIE', 'Movie'], ['TV_SHORT', 'TV Short'], ['SPECIAL', 'Special'], ['OVA', 'OVA'], ['ONA', 'ONA'], ['MUSIC', 'Music']],
    STATUSES: [['RELEASING', 'Airing'], ['FINISHED', 'Finished'], ['NOT_YET_RELEASED', 'Not Yet Aired'], ['CANCELLED', 'Cancelled']],
    SORTS: [['POPULARITY_DESC', 'Popularity'], ['SCORE_DESC', 'Average Score'], ['TRENDING_DESC', 'Trending'], ['TITLE_ROMAJI', 'Title'], ['FAVOURITES_DESC', 'Favorites'], ['START_DATE_DESC', 'Release Date'], ['ID_DESC', 'Date Added']],
    COUNTRIES: [['JP', 'Japan'], ['KR', 'South Korea'], ['CN', 'China'], ['TW', 'Taiwan']],
    searchState: null,

    defaultSearchState() {
        return {
            q: '', genres: [], tags: [], year: '', season: '', format: '', status: '',
            sort: 'POPULARITY_DESC', view: 'grid', country: '',
            filtersOpen: false, panel: null
        };
    },

    renderSearch() {
        const bar = document.getElementById('searchBar');
        if (!bar) return;
        if (!this.searchState) this.searchState = this.defaultSearchState();
        const s = this.searchState;
        bar.innerHTML = this.renderSearchBarHTML(s.q);
        this.searchReady = true;
        if (this.isFiltering()) this.runBrowse();
        else this.renderSearchSections();
    },

    refreshFilterBar(rerun = true) {
        const keep = document.getElementById('ganimeSearchInput');
        const val = keep ? keep.value : (this.searchState ? this.searchState.q : '');
        const focus = document.activeElement && document.activeElement.id === 'ganimeSearchInput';
        this.renderSearchShellOnly(val);
        if (focus) {
            const input = document.getElementById('ganimeSearchInput');
            if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
        }
        if (rerun) this.applyFilters();
    },

    /* Rebuilds only the bar (renderSearch would loop through applyFilters). */
    renderSearchShellOnly(val) {
        const bar = document.getElementById('searchBar');
        if (!bar) return;
        const s = this.searchState;
        const had = s.panel;
        const wasReady = this.searchReady;
        this.searchReady = false;               // stop renderSearch's tail logic
        const oldPanel = s.panel;
        s.panel = oldPanel;
        const tmp = this.renderSearchBarHTML(val);
        bar.innerHTML = tmp;
        this.searchReady = wasReady;
        s.panel = had;
    },

    /* Search-bar rebuild (2026-10-27): AniList-style top row — a big
       search bar plus a filter button. Tapping the filter button
       opens the filter row below the bar (same fctrl controls as
       before, kept as-is). Country of Origin is the last kept
       filter; Source / Year Range / Episodes / Duration / Doujin
       were removed at the user's direction. */
    renderSearchBarHTML(val) {
        const s = this.searchState;
        const sum = (arr, label) => arr.length ? `${label}: ${arr[0]}${arr.length > 1 ? ' +' + (arr.length - 1) : ''}` : 'Any';
        const pick = (pairs, v) => { const hit = pairs.find(p => p[0] === v); return hit ? hit[1] : 'Any'; };
        const ctrl = (name, label, summary) => `
            <div class="fctrl">
                <div class="fctrl-label">${label}</div>
                <button class="fctrl-btn ${s.panel === name ? 'open' : ''}" onclick="App.togglePanel('${name}')">${summary} <span class="fctrl-chev">▾</span></button>
            </div>`;
        const slidersIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2.2" fill="var(--bg-card)"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2.2" fill="var(--bg-card)"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="11" cy="18" r="2.2" fill="var(--bg-card)"/></svg>`;
        return `
            <div class="search-toprow">
                <div class="search-wrap">
                    <span class="search-icon">🔍</span>
                    <input type="text" id="ganimeSearchInput" class="app-input search-input" placeholder="Search anime…"
                        value="${this.esc(val ?? s.q)}" oninput="App.onSearchInput(this.value)">
                    <button class="search-clear ${s.q ? '' : 'hidden'}" id="searchClearBtn" onclick="App.clearSearch()">✕</button>
                </div>
                <button class="fctrl-btn fctrl-sliders ${s.filtersOpen ? 'open' : ''}" title="Filters" onclick="App.toggleFilters()">${slidersIcon}</button>
            </div>
            ${s.filtersOpen ? `<div class="filter-bar filter-row">
                ${ctrl('genres', 'Genres', sum(s.genres, 'Genres'))}
                ${ctrl('tags', 'Tags', sum(s.tags, 'Tags'))}
                ${ctrl('year', 'Year', s.year || 'Any')}
                ${ctrl('season', 'Season', pick(this.SEASONS, s.season))}
                ${ctrl('format', 'Format', pick(this.FORMATS, s.format))}
                ${ctrl('status', 'Airing Status', pick(this.STATUSES, s.status))}
                ${ctrl('country', 'Country of Origin', pick(this.COUNTRIES, s.country))}
            </div>` : ''}
            <div id="filterPanels">${s.panel ? this.filterPanelHTML(s.panel) : ''}</div>
            <div id="activeChips">${this.activeChipsHTML()}</div>`;
    },

    togglePanel(name) {
        this.searchState.panel = this.searchState.panel === name ? null : name;
        if (this.searchState.panel === 'tags' && !this.tagList.length) this.loadSearchTags();
        const bar = document.getElementById('searchBar');
        if (bar) {
            const input = document.getElementById('ganimeSearchInput');
            const val = input ? input.value : this.searchState.q;
            bar.innerHTML = this.renderSearchBarHTML(val);
            const ni = document.getElementById('ganimeSearchInput');
            if (ni && document.activeElement !== ni && this._searchHadFocus) { ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length); }
        }
    },

    /* Search-bar rebuild: show/hide the whole filter row below the
       big search bar. Closing the row also closes any open
       dropdown panel, so no orphan panel renders without its row. */
    toggleFilters() {
        const s = this.searchState;
        s.filtersOpen = !s.filtersOpen;
        if (!s.filtersOpen) s.panel = null;
        const bar = document.getElementById('searchBar');
        if (bar) {
            const input = document.getElementById('ganimeSearchInput');
            const val = input ? input.value : s.q;
            bar.innerHTML = this.renderSearchBarHTML(val);
            const ni = document.getElementById('ganimeSearchInput');
            if (ni && document.activeElement !== ni && this._searchHadFocus) { ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length); }
        }
    },

    async loadSearchTags() {
        if (this._tagLoadState === 'loading') return;
        this._tagLoadState = 'loading';
        this.refreshFilterBar(false);
        this.tagList = await AniList.tags();
        this._tagLoadState = this.tagList.length ? 'ready' : 'error';
        if (this.searchState.panel === 'tags') this.refreshFilterBar(false);
    },

    filterPanelHTML(name) {
        const s = this.searchState;
        if (name === 'genres' || name === 'tags') {
            const list = name === 'genres' ? this.GENRES : (this.tagList.length ? this.tagList : []);
            const chosen = name === 'genres' ? s.genres : s.tags;
            let note = '';
            if (name === 'tags' && !this.tagList.length) {
                note = this._tagLoadState === 'error'
                    ? '<p class="text-secondary">Could not load AniList tags.</p><button class="btn-secondary" onclick="App.loadSearchTags()">Retry loading tags</button>'
                    : '<p class="text-secondary">Tag list loading from AniList…</p>';
            }
            const searchBox = name === 'tags' ? `<input type="text" class="app-input tag-filter-input" placeholder="Filter tags…" oninput="App.filterTagChips(this.value)">` : '';
            return `<div class="fpanel">${searchBox}${note}<div class="chip-grid" id="${name}ChipGrid">${list.map(g =>
                `<button class="fchip ${chosen.includes(g) ? 'on' : ''}" data-tag="${this.esc(g)}" onclick="App.toggleListFilter('${name}', this.dataset.tag)">${this.esc(g)}</button>`).join('')}</div></div>`;
        }
        if (name === 'year') {
            const years = ['Any'];
            for (let y = 2027; y >= 1940; y--) years.push(String(y));
            return `<div class="fpanel"><div class="fopt-list">${years.map(y =>
                `<button class="fopt ${(s.year || 'Any') === y ? 'on' : ''}" onclick="App.setSingleFilter('year','${y === 'Any' ? '' : y}')">${y}</button>`).join('')}</div></div>`;
        }
        if (name === 'season' || name === 'format' || name === 'status' || name === 'country') {
            const pairs = name === 'season' ? this.SEASONS : name === 'format' ? this.FORMATS : name === 'country' ? this.COUNTRIES : this.STATUSES;
            const key = name;
            return `<div class="fpanel"><div class="fopt-list">
                <button class="fopt ${!s[key] ? 'on' : ''}" onclick="App.setSingleFilter('${key}','')">Any</button>
                ${pairs.map(p => `<button class="fopt ${s[key] === p[0] ? 'on' : ''}" onclick="App.setSingleFilter('${key}','${p[0]}')">${p[1]}</button>`).join('')}
                </div></div>`;
        }
        return '';
    },

    filterTagChips(q) {
        const grid = document.getElementById('tagsChipGrid');
        if (!grid) return;
        const needle = q.trim().toLowerCase();
        grid.querySelectorAll('.fchip').forEach(chip => {
            chip.style.display = chip.dataset.tag.toLowerCase().includes(needle) ? '' : 'none';
        });
    },

    activeChipsHTML() {
        const s = this.searchState;
        if (!s) return '';
        const chips = [];
        const one = (label, clearFn) => chips.push(`<button class="active-chip" onclick="${clearFn}">${this.esc(label)} ✕</button>`);
        const oneTag = (label, kind, val) => chips.push(`<button class="active-chip" data-kind="${kind}" data-value="${this.esc(val)}" onclick="App.clearFilterChip(this)">${this.esc(label)} ✕</button>`);
        if (s.q) one('Search: ' + s.q, "App.clearSearch()");
        s.genres.forEach(g => oneTag(g, 'genres', g));
        s.tags.forEach(t => oneTag(t, 'tags', t));
        if (s.year) one('Year: ' + s.year, "App.setSingleFilter('year','')");
        if (s.season) one('Season: ' + s.season, "App.setSingleFilter('season','')");
        if (s.format) one('Format: ' + s.format, "App.setSingleFilter('format','')");
        if (s.status) one('Status: ' + s.status, "App.setSingleFilter('status','')");
        if (s.country) one('Country: ' + s.country, "App.setSingleFilter('country','')");
        if (!chips.length) return '';
        return `<div class="active-chips">${chips.join('')}<button class="clear-all" onclick="App.clearAllFilters()">Clear all</button></div>`;
    },

    isFiltering() {
        const s = this.searchState;
        if (!s) return false;
        return s.q.trim().length >= 2 || s.genres.length || s.tags.length || s.year || s.season ||
            s.format || s.status || s.country;
    },

    applyFilters() {
        const wrap = document.getElementById('activeChips');
        if (wrap) wrap.innerHTML = this.activeChipsHTML();
        this._browseReqId = (this._browseReqId || 0) + 1;
        this._browseFull = false;
        document.getElementById('browseLoadMore')?.remove();
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => {
            if (this.isFiltering()) this.runBrowse();
            else this.renderSearchSections();
        }, 350);
    },

    /* Genre pill (hero / Details) → Search with that genre kept
       selected in the filters (Fix 3b). */
    searchGenre(genre) {
        this.navigate('screen-search');
        if (!this.searchReady) this.renderSearch();
        this.searchState.genres = [genre];
        const bar = document.getElementById('searchBar');
        if (bar) bar.innerHTML = this.renderSearchBarHTML(this.searchState.q || '');
        this.applyFilters();
    },

    clearFilterChip(el) {
        if (!el) return;
        this.toggleListFilter(el.dataset.kind, el.dataset.value);
    },

    toggleListFilter(kind, value) {
        const arr = kind === 'genres' ? this.searchState.genres : this.searchState.tags;
        const i = arr.indexOf(value);
        if (i >= 0) arr.splice(i, 1); else arr.push(value);
        // refresh chip states + bar summaries without losing panel/input
        const bar = document.getElementById('searchBar');
        const input = document.getElementById('ganimeSearchInput');
        const hadFocus = document.activeElement && document.activeElement.id === 'ganimeSearchInput';
        if (bar) bar.innerHTML = this.renderSearchBarHTML(input ? input.value : this.searchState.q);
        if (hadFocus) { const ni = document.getElementById('ganimeSearchInput'); if (ni) { ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length); } }
        this.applyFilters();
    },

    setSingleFilter(key, value) {
        this.searchState[key] = value;
        const bar = document.getElementById('searchBar');
        const input = document.getElementById('ganimeSearchInput');
        if (bar) bar.innerHTML = this.renderSearchBarHTML(input ? input.value : this.searchState.q);
        this.applyFilters();
    },

    clearAllFilters() {
        const q = '';
        this.searchState = Object.assign(this.defaultSearchState(), { sort: this.searchState.sort, view: this.searchState.view });
        const bar = document.getElementById('searchBar');
        if (bar) bar.innerHTML = this.renderSearchBarHTML(q);
        this.applyFilters();
    },

    onSearchInput(value) {
        this._searchHadFocus = true;
        this.searchState.q = value;
        const clearBtn = document.getElementById('searchClearBtn');
        if (clearBtn) clearBtn.classList.toggle('hidden', !value);
        this.applyFilters();
    },

    clearSearch() {
        this.searchState.q = '';
        const input = document.getElementById('ganimeSearchInput');
        if (input) input.value = '';
        const clearBtn = document.getElementById('searchClearBtn');
        if (clearBtn) clearBtn.classList.add('hidden');
        const wrap = document.getElementById('activeChips');
        if (wrap) wrap.innerHTML = this.activeChipsHTML();
        this.applyFilters();
    },

    /* Default view: Search is search + filters only now — the six
       discovery sections live on Home. Idle state makes no AniList
       calls at all (kinder to the rate limit, instant open). */
    async renderSearchSections() {
        const results = document.getElementById('searchResults');
        if (!results) return;
        if (this.isFiltering()) return;
        results.innerHTML = '';
        return true;
    },

    setSort(value) {
        this.searchState.sort = value;
        this.runBrowse();
    },

    setView(value) {
        this.searchState.view = value;
        this.renderResultsOnly();
    },

    resultRowHTML(t) {
        return `
            <div class="result-row" onclick="App.openDetails('${this._sid(t.id)}')"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()">
                <div class="result-thumb" style="background:linear-gradient(150deg, hsl(${t.hue} 65% 42%), hsl(${t.hue + 40} 70% 26%))">${this._safeImgUrl(t.poster) ? `<img class="cal-poster-img" src="${this._safeImgUrl(t.poster)}" alt="" loading="lazy">` : `<span>${this.esc(String(t.title||'?').charAt(0))}</span>`}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(t.title)}</div>
                    <div class="cal2-sub">★ ${t.score} · ${t.year} · ${t.type}${t.eps ? ' · ' + t.eps + ' eps' : ''}${(t.genres && t.genres.length) ? ' · ' + t.genres.slice(0, 3).map(g => this.esc(g)).join(', ') : ''}</div>
                </div>
                <span class="cal2-chevron">›</span>
            </div>`;
    },

    renderResultsOnly() {
        const results = document.getElementById('searchResults');
        if (!results) return;
        const items = this.lastResults || [];
        if (!items.length && !this.lastFuzzy?.length) {
            results.innerHTML = this.resultsToolbarHTML(0) + '<p class="text-secondary">No anime found. Try loosening the filters or check the spelling.</p>';
            return;
        }
        const body = this.searchState.view === 'list'
            ? `<div class="cal2-rows">${items.map(t => this.resultRowHTML(t)).join('')}</div>`
            : `<div class="search-grid">${items.map(t => this.posterCardHTML(t)).join('')}</div>`;
        results.innerHTML = this.resultsToolbarHTML(items.length) + body + (this.lastFuzzy && this.lastFuzzy.length ? `
            <div class="section-label" style="margin-top:20px">CLOSEST MATCHES (FUZZY)</div>
            <div class="search-grid">${this.lastFuzzy.map(t => this.posterCardHTML(t)).join('')}</div>` : '');
        this._appendLoadMore();
    },

    resultsToolbarHTML(count) {
        const s = this.searchState;
        return `
            <div class="results-toolbar">
                <div class="section-label" style="margin:0">${count} RESULT${count === 1 ? '' : 'S'}</div>
                <div class="results-tools">
                    <select class="app-input sort-select" onchange="App.setSort(this.value)">
                        ${this.SORTS.map(p => `<option value="${p[0]}" ${s.sort === p[0] ? 'selected' : ''}>${p[1]}</option>`).join('')}
                    </select>
                    <button class="view-toggle ${s.view === 'grid' ? 'on' : ''}" onclick="App.setView('grid')" title="Grid view">▦</button>
                    <button class="view-toggle ${s.view === 'list' ? 'on' : ''}" onclick="App.setView('list')" title="List view">☰</button>
                </div>
            </div>`;
    },

    /* Fuzzy helpers — misspelled queries still find their anime. */
    _lev(a, b) {
        if (Math.abs(a.length - b.length) > 3) return 99;
        const row = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            let prev = row[0];
            row[0] = i;
            for (let j = 1; j <= b.length; j++) {
                const tmp = row[j];
                row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
                prev = tmp;
            }
        }
        return row[b.length];
    },

    _fuzzyScore(q, title) {
        const needle = q.toLowerCase();
        const hay = title.toLowerCase();
        if (hay.includes(needle)) return 100;
        let best = 0;
        hay.split(/[^a-z0-9]+/).forEach(word => {
            if (!word) return;
            if (word.startsWith(needle.slice(0, 3))) best = Math.max(best, 50);
            const d = this._lev(needle, word);
            if (d <= 2) best = Math.max(best, 70 - d * 10);
        });
        // subsequence check
        let i = 0;
        for (const ch of hay) { if (ch === needle[i]) i++; if (i === needle.length) break; }
        if (i === needle.length) best = Math.max(best, 40);
        return best;
    },

    fuzzyLocal(q, excludeIds, limit) {
        const scored = Object.values(this.titleCache)
            .filter(t => !excludeIds.includes(t.id))
            .map(t => ({ t, score: this._fuzzyScore(q, t.title) }))
            .filter(x => x.score >= 40)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit || 8)
            .map(x => x.t);
        return scored;
    },

    async runBrowse() {
        const results = document.getElementById('searchResults');
        if (!results || !this.searchState) return;
        const reqId = (this._browseReqId = (this._browseReqId || 0) + 1);
        clearTimeout(this.searchTimer);
        this._browseFull = false;
        results.innerHTML = '<p class="text-secondary" style="margin-top:16px">Searching AniList…</p>';
        const s = this.searchState;
        const filters = { ...s, q: s.q.trim().length >= 2 ? s.q.trim() : '', genres: s.genres.slice(), tags: s.tags.slice() };
        try {
            let found = await AniList.browse(filters, 36);
            if (reqId !== this._browseReqId) return;
            this.cacheTitles(found);
            this.lastFuzzy = [];
            if (filters.q && found.length < 5) {
                // Misspelling rescue: retry AniList with the longest word,
                // then fuzzy-match what GAnime already knows.
                const tokens = filters.q.split(/\s+/).filter(Boolean);
                const longest = tokens.sort((a, b) => b.length - a.length)[0];
                const sameAsQuery = longest && longest.toLowerCase() === filters.q.toLowerCase();
                if (longest && longest.length >= 3 && !(sameAsQuery && filters.sort === 'SEARCH_MATCH')) {
                    try {
                        const retry = await AniList.browse(Object.assign({}, filters, { q: longest, sort: 'SEARCH_MATCH' }), 12);
                        if (reqId !== this._browseReqId) return;
                        this.cacheTitles(retry);
                        const seen = new Set(found.map(t => t.id));
                        retry.forEach(t => { if (!seen.has(t.id)) { this.lastFuzzy.push(t); seen.add(t.id); } });
                    } catch (e) { /* fuzzy is best-effort */ }
                }
                if (reqId !== this._browseReqId) return;
                const hasMetadataFilters = filters.genres.length || filters.tags.length || filters.year ||
                    filters.season || filters.format || filters.status || filters.country;
                if (!hasMetadataFilters) {
                    const exclude = found.concat(this.lastFuzzy).map(t => t.id);
                    this.lastFuzzy = this.lastFuzzy.concat(this.fuzzyLocal(filters.q, exclude, 8));
                }
            }
            this.lastResults = found;
            this._browseFilters = filters;
            this._browsePage = 1;
            this._browseFull = found.length >= 36;
            this.renderResultsOnly();
        } catch (e) {
            if (reqId !== this._browseReqId) return;
            results.innerHTML = '<p class="text-secondary">Could not search AniList.</p><button class="btn-secondary" onclick="App.runBrowse()">Retry search</button>';
        }
    },

    goBack() {
        this.navigate(this._returnScreen || 'screen-home');
    },

    _appendLoadMore() {
        if (!this._browseFull) return;
        const loading = this._browseLoadingMore === this._browseReqId;
        const results = document.getElementById('searchResults');
        if (!results || document.getElementById('browseLoadMore')) return;
        results.insertAdjacentHTML('beforeend', `<div id="browseLoadMore" style="text-align:center; padding:18px 0 6px"><button class="btn-secondary" style="max-width:260px" onclick="App.loadMoreBrowse(this)" ${loading ? 'disabled' : ''}>${loading ? 'Loading…' : 'Load more results'}</button></div>`);
    },

    async loadMoreBrowse(btn) {
        const reqId = this._browseReqId;
        if (!this._browseFilters || !this._browseFull || this._browseLoadingMore === reqId) return;
        this._browseLoadingMore = reqId;
        if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
        try {
            const more = await AniList.browse(this._browseFilters, 36, this._browsePage + 1);
            if (reqId !== this._browseReqId) return;
            this._browsePage += 1;
            this._browseFull = more.length >= 36;
            this.cacheTitles(more);
            const seen = new Set(this.lastResults.map(t => t.id));
            this.lastResults = this.lastResults.concat(more.filter(t => !seen.has(t.id)));
            this._browseLoadingMore = null;
            this.renderResultsOnly();
        } catch (e) {
            if (reqId !== this._browseReqId) return;
            const retry = document.querySelector('#browseLoadMore button');
            if (retry) { retry.disabled = false; retry.textContent = 'Retry loading more'; }
        } finally {
            if (this._browseLoadingMore === reqId) this._browseLoadingMore = null;
        }
    },

});
