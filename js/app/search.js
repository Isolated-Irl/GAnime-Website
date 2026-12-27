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
            sort: 'AUTO', view: 'grid', country: '',
            filtersOpen: false, panel: null, tagQuery: ''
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
        const sum = (arr, label) => arr.length ? `${label}: ${this.esc(arr[0])}${arr.length > 1 ? ' +' + (arr.length - 1) : ''}` : 'Any';
        const filterCount=s.genres.length+s.tags.length+['year','season','format','status','country'].filter(k=>s[k]).length;
        const pick = (pairs, v) => { const hit = pairs.find(p => p[0] === v); return hit ? hit[1] : 'Any'; };
        const filterKeys=['genres','tags','year','season','format','status','country'];
        const filterLabels=['Genres','Tags','Year','Season','Format','Airing status','Country of origin'];
        const panelIndex=filterKeys.indexOf(s.panel);
        const orderFor=cols=>(Math.floor(panelIndex/cols)+1)*cols*10-1;
        const panel=s.filtersOpen&&panelIndex>=0?`<section id="filterPanels" data-filter-panel="${s.panel}" aria-label="Choose ${filterLabels[panelIndex]}" style="--panel-order-phone:${orderFor(2)};--panel-order-tablet:${orderFor(4)};--panel-order-desktop:${orderFor(7)}"><div class="mh-filter-panel-head"><h2>Choose ${filterLabels[panelIndex].toLowerCase()}</h2><button type="button" class="mh-filter-done" onclick="App.togglePanel('${s.panel}')">Done</button></div>${this.filterPanelHTML(s.panel)}</section>`:'';
        const ctrl = (name, label, summary) => `
            <div class="fctrl" style="order:${filterKeys.indexOf(name)*10}">
                <div class="fctrl-label">${label}</div>
                <button type="button" class="fctrl-btn ${s.panel === name ? 'open' : ''}" data-filter-key="${name}" aria-expanded="${s.panel===name}" ${s.panel===name?'aria-controls="filterPanels"':''} onclick="App.togglePanel('${name}')"><span class="mh-filter-summary">${summary}</span><svg class="fctrl-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
            </div>`;
        const slidersIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2.2" fill="var(--bg-card)"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2.2" fill="var(--bg-card)"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="11" cy="18" r="2.2" fill="var(--bg-card)"/></svg>`;
        return `
            <h1 class="mh-search-heading">Search</h1>
            <div class="search-toprow">
                <div class="search-wrap">
                    <span class="mh-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></span>
                    <input type="search" id="ganimeSearchInput" class="app-input search-input" placeholder="Search anime…" aria-label="Search anime" enterkeyhint="search" autocomplete="off"
                        value="${this.esc(val ?? s.q)}" oninput="if(!event.isComposing)App.onSearchInput(this.value)" oncompositionend="App.onSearchInput(this.value)" onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();App.submitSearch(this.value)}">
                    <button class="search-clear ${s.q ? '' : 'hidden'}" id="searchClearBtn" aria-label="Clear search" onclick="App.clearSearch()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
                </div>
                <button class="fctrl-btn fctrl-sliders ${s.filtersOpen ? 'open' : ''}" title="Filters" aria-label="Filters${filterCount?`, ${filterCount} active`: ''}" aria-expanded="${s.filtersOpen}" onclick="App.toggleFilters()">${slidersIcon}${filterCount?`<span class="mh-filter-count">${filterCount}</span>`:''}</button>
            </div>
            ${s.filtersOpen ? `<div class="filter-bar filter-row">
                ${ctrl('genres', 'Genres', sum(s.genres, 'Genres'))}
                ${ctrl('tags', 'Tags', sum(s.tags, 'Tags'))}
                ${ctrl('year', 'Year', s.year || 'Any')}
                ${ctrl('season', 'Season', pick(this.SEASONS, s.season))}
                ${ctrl('format', 'Format', pick(this.FORMATS, s.format))}
                ${ctrl('status', 'Airing Status', pick(this.STATUSES, s.status))}
                ${ctrl('country', 'Country of origin', pick(this.COUNTRIES, s.country))}
                ${panel}
            </div>` : ''}
            <div id="activeChips">${this.activeChipsHTML()}</div>`;
    },

    _replaceSearchBar({focusKey=null,keepPanelScroll=false}={}){
        const bar=document.getElementById('searchBar');
        if(!bar)return;
        const input=document.getElementById('ganimeSearchInput'),active=document.activeElement;
        const fieldFocused=active===input,tagFocused=active?.classList.contains('tag-filter-input');
        const start=active?.selectionStart,end=active?.selectionEnd;
        const scroll=keepPanelScroll?(bar.querySelector('#filterPanels .fpanel')?.scrollTop||0):0;
        const focusedTag=active?.dataset?.tag;
        bar.innerHTML=this.renderSearchBarHTML(input?.value??this.searchState.q);
        const newPanel=bar.querySelector('#filterPanels .fpanel');
        if(newPanel)newPanel.scrollTop=scroll;
        let target=null;
        if(focusKey)target=[...bar.querySelectorAll('[data-filter-key]')].find(el=>el.dataset.filterKey===focusKey);
        else if(fieldFocused)target=document.getElementById('ganimeSearchInput');
        else if(tagFocused)target=bar.querySelector('.tag-filter-input');
        else if(focusedTag)target=[...bar.querySelectorAll('.fchip')].find(el=>el.dataset.tag===focusedTag);
        if(target){
            target.focus({preventScroll:true});
            if((fieldFocused||tagFocused)&&typeof start==='number'&&target.setSelectionRange)try{target.setSelectionRange(start,end);}catch(e){}
        }
    },
    togglePanel(name){
        if(!this.searchState.filtersOpen)return;
        const opening=this.searchState.panel!==name;
        this.searchState.panel=opening?name:null;
        this._replaceSearchBar({focusKey:name});
        if(opening&&name==='tags'&&!this.tagList.length)this.loadSearchTags();
    },
    toggleFilters(){
        const s=this.searchState;
        s.filtersOpen=!s.filtersOpen;
        if(!s.filtersOpen)s.panel=null;
        this._replaceSearchBar();
        document.querySelector('#searchBar .fctrl-sliders')?.focus({preventScroll:true});
    },

    async loadSearchTags() {
        if (this._tagLoadState === 'loading') return;
        this._tagLoadState = 'loading';
        this._replaceSearchBar({keepPanelScroll:true});
        try{this.tagList=(await AniList.tags()).filter(t=>typeof t==='string');this._tagLoadState=this.tagList.length?'ready':'error';}catch(e){this.tagList=[];this._tagLoadState='error';}
        if(this.searchState.panel==='tags')this._replaceSearchBar({keepPanelScroll:true});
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
            const searchBox = name === 'tags' ? `<input type="text" class="app-input tag-filter-input" placeholder="Filter tags…" aria-label="Filter tags" value="${this.esc(s.tagQuery||'')}" oninput="App.filterTagChips(this.value)">` : '';
            return `<div class="fpanel">${searchBox}${note}<div class="chip-grid" id="${name}ChipGrid">${list.map(g =>
                `<button class="fchip ${chosen.includes(g) ? 'on' : ''}" data-tag="${this.esc(g)}" aria-pressed="${chosen.includes(g)}" ${name==='tags'&&!(String(g).toLowerCase().includes((s.tagQuery||'').trim().toLowerCase()))?'hidden':''} onclick="App.toggleListFilter('${name}', this.dataset.tag)">${this.esc(g)}</button>`).join('')}</div></div>`;
        }
        if (name === 'year') {
            const years = ['Any'];
            for (let y = new Date().getFullYear()+3; y >= 1940; y--) years.push(String(y));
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
        this.searchState.tagQuery=q;
        const grid = document.getElementById('tagsChipGrid');
        if (!grid) return;
        const needle = q.trim().toLowerCase();
        grid.querySelectorAll('.fchip').forEach(chip => {
            chip.hidden=!chip.dataset.tag.toLowerCase().includes(needle);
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

    applyFilters(immediate=false) {
        const wrap = document.getElementById('activeChips');
        if (wrap) wrap.innerHTML = this.activeChipsHTML();
        this._browseReqId = (this._browseReqId || 0) + 1;
        this._browseFull = false;
        document.getElementById('browseLoadMore')?.remove();
        clearTimeout(this.searchTimer);
        const execute=()=>{if(this.isFiltering())this.runBrowse();else this.renderSearchSections();};
        if(immediate||!this.isFiltering())execute();else this.searchTimer=setTimeout(execute,350);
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
        this._replaceSearchBar({keepPanelScroll:true});
        this.applyFilters();
    },

    setSingleFilter(key, value) {
        this.searchState[key] = value;
        this.searchState.panel=null;
        this._replaceSearchBar({focusKey:key});
        this.applyFilters();
    },

    clearAllFilters() {
        const q = '';
        this.searchState = Object.assign(this.defaultSearchState(), { view: this.searchState.view });
        const bar = document.getElementById('searchBar');
        if (bar) bar.innerHTML = this.renderSearchBarHTML(q);
        this.applyFilters();
    },

    onSearchInput(value) {
        this.searchState.q = value;
        const clearBtn = document.getElementById('searchClearBtn');
        if (clearBtn) clearBtn.classList.toggle('hidden', !value);
        this.applyFilters();
    },

    submitSearch(value){
        this.searchState.q=value;
        clearTimeout(this.searchTimer);
        document.getElementById('ganimeSearchInput')?.blur();
        this.applyFilters(true);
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
        this.lastResults=[];this.lastFuzzy=[];this._browseFilters=null;this._browseFull=false;this._browseTotal=null;
        results.innerHTML='<div class="mh-search-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><h2>Find your next anime</h2><p>Search by title or use filters to explore.</p></div>';
        return true;
    },

    setSort(value) {
        this.searchState.sort = value;
        if(this.isFiltering())this.runBrowse();
    },

    setView(value) {
        this.searchState.view = value;
        this.renderResultsOnly();
    },

    resultRowHTML(t) {
        return `
            <div class="result-row" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.openDetails('${this._sid(t.id)}')}" onclick="App.openDetails('${this._sid(t.id)}')"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()">
                <div class="result-thumb" style="background:linear-gradient(150deg, hsl(${t.hue} 65% 42%), hsl(${t.hue + 40} 70% 26%))">${this._safeImgUrl(t.poster) ? `<img class="cal-poster-img" src="${this._safeImgUrl(t.poster)}" alt="" loading="lazy">` : `<span>${this.esc(String(t.title||'?').charAt(0))}</span>`}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(t.title)}</div>
                    <div class="cal2-sub">${[Number(t.score)>0?'★ '+t.score:'',t.year&&t.year!=='—'?t.year:'',t.type,t.eps?t.eps+' eps':'',(t.genres||[]).slice(0,3).join(', ')].filter(Boolean).map(v=>this.esc(String(v))).join(' · ')}</div>
                </div>
                <span class="cal2-chevron">›</span>
            </div>`;
    },

    renderResultsOnly() {
        const results = document.getElementById('searchResults');
        if (!results) return;
        if(!this.isFiltering()){this.renderSearchSections();return;}
        const items = this.lastResults || [];
        if (!items.length && !this.lastFuzzy?.length) {
            results.innerHTML = this.resultsToolbarHTML(0) + '<p class="text-secondary">No anime found. Try loosening the filters or check the spelling.</p>';
            return;
        }
        const body = this.searchState.view === 'list'
            ? `<div class="cal2-rows">${items.map(t => this.resultRowHTML(t)).join('')}</div>`
            : `<div class="search-grid">${items.map(t => this.posterCardHTML(t)).join('')}</div>`;
        results.innerHTML = this.resultsToolbarHTML(items.length) + body + (this.lastFuzzy && this.lastFuzzy.length ? `
            <div class="section-label" style="margin-top:20px">Related title matches</div>
            <div class="search-grid">${this.lastFuzzy.map(t => this.posterCardHTML(t)).join('')}</div>` : '');
        this._appendLoadMore();
    },

    resultsToolbarHTML(count) {
        const s = this.searchState;
        return `
            <div class="results-toolbar">
                <div class="section-label" style="margin:0">${count} loaded${Number.isFinite(this._browseTotal)?` · ${this._browseTotal.toLocaleString()} total`:''}</div>
                <div class="results-tools">
                    <select class="app-input sort-select" aria-label="Sort results" onchange="App.setSort(this.value)">
                        ${[['AUTO',s.q.trim().length>=2?'Relevance':'Popularity (default)'],...this.SORTS].map(p => `<option value="${p[0]}" ${s.sort === p[0] ? 'selected' : ''}>${p[1]}</option>`).join('')}
                    </select>
                    <button class="view-toggle ${s.view === 'grid' ? 'on' : ''}" onclick="App.setView('grid')" title="Grid view" aria-label="Grid view" aria-pressed="${s.view==='grid'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg></button>
                    <button class="view-toggle ${s.view === 'list' ? 'on' : ''}" onclick="App.setView('list')" title="List view" aria-label="List view" aria-pressed="${s.view==='list'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 6h2m4 0h8M5 12h2m4 0h8M5 18h2m4 0h8"/></svg></button>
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

    _searchNorm(value){
        return String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    },

    _fuzzyScore(q,title){
        const n=this._searchNorm(q),h=this._searchNorm(title);
        if(!n||!h)return 0;
        if(n===h)return 120;
        if(h.startsWith(n))return 105;
        if(h.includes(n))return 95;
        if(n.length<4)return 0;
        const nw=n.split(' '),hw=h.split(' ');
        const candidates=[h,...hw];
        if(nw.length>1)for(let i=0;i<=hw.length-nw.length;i++)candidates.push(hw.slice(i,i+nw.length).join(' '));
        let best=0;
        for(const v of candidates){
            const d=this._lev(n,v),max=n.length>=8?2:1;
            if(d<=max)best=Math.max(best,85-d*10);
        }
        // Permit one adjacent transposition without arbitrary subsequence matches.
        for(let i=0;i<n.length-1;i++){
            const swap=n.slice(0,i)+n[i+1]+n[i]+n.slice(i+2);
            if(candidates.includes(swap))best=Math.max(best,78);
        }
        return best;
    },

    fuzzyLocal(q,excludeIds,limit){
        const excluded=new Set(excludeIds.map(String));
        return Object.values(this.titleCache||{}).filter(t=>t&&t.title&&!excluded.has(String(t.id))&&!t.isAdult&&!(t.genres||[]).some(g=>/^(hentai|ecchi)$/i.test(g)))
            .map(t=>({t,score:Math.max(this._fuzzyScore(q,t.title),this._fuzzyScore(q,t.titleRomaji))}))
            .filter(x=>x.score>=65).sort((a,b)=>b.score-a.score).slice(0,limit||8).map(x=>x.t);
    },

    _searchFilters(){
        const s=this.searchState,q=s.q.trim().length>=2?s.q.trim():'';
        return {q,genres:[...s.genres].sort(),tags:[...s.tags].sort(),year:s.year,season:s.season,format:s.format,status:s.status,country:s.country,sort:!s.sort||s.sort==='AUTO'?(q?'SEARCH_MATCH':'POPULARITY_DESC'):s.sort};
    },

    async _cachedBrowse(filters,perPage=36,page=1){
        if(!this._searchPageCache)this._searchPageCache=new Map();
        const cache=this._searchPageCache,key=JSON.stringify([filters,perPage,page]),hit=cache.get(key);
        if(hit&&Date.now()-hit.at<120000)return hit.value;
        const value=await AniList.browsePage(filters,perPage,page);
        cache.delete(key);cache.set(key,{at:Date.now(),value});
        while(cache.size>24)cache.delete(cache.keys().next().value);
        return value;
    },

    async runBrowse(){
        const results=document.getElementById('searchResults');
        if(!results||!this.searchState)return;
        if(!this.isFiltering()){this.renderSearchSections();return;}
        const reqId=(this._browseReqId=(this._browseReqId||0)+1);
        clearTimeout(this.searchTimer);
        this._browseFull=false;this._browseTotal=null;this._browseFilters=null;this.lastFuzzy=[];this.lastResults=[];
        results.innerHTML='<div class="mh-search-state" role="status">Searching AniList…</div>';
        const filters=this._searchFilters();
        try{
            const page=await this._cachedBrowse(filters);
            if(reqId!==this._browseReqId)return;
            const found=page.items;
            this.cacheTitles(found);
            let related=[];
            const metadata=filters.genres.length||filters.tags.length||filters.year||filters.season||filters.format||filters.status||filters.country;
            if(filters.q&&!metadata&&found.length<5){
                related=this.fuzzyLocal(filters.q,found.map(t=>t.id),8);
                // At most one fallback request, only for zero hits and a different term.
                const longest=filters.q.split(/\s+/).sort((a,b)=>b.length-a.length)[0];
                if(!found.length&&longest?.length>=4&&longest.toLowerCase()!==filters.q.toLowerCase()){
                    try{
                        const retry=await this._cachedBrowse({...filters,q:longest,sort:'SEARCH_MATCH'},12);
                        if(reqId!==this._browseReqId)return;
                        this.cacheTitles(retry.items);
                        const ids=new Set(related.map(t=>String(t.id)));
                        retry.items.forEach(t=>{if(!ids.has(String(t.id))){related.push(t);ids.add(String(t.id));}});
                    }catch(e){/* Related matches are optional. */}
                }
            }
            if(reqId!==this._browseReqId)return;
            this.lastResults=found;this.lastFuzzy=related.slice(0,12);
            this._browseFilters=filters;this._browsePage=1;this._browseFull=page.hasNextPage;this._browseTotal=page.total;
            this.renderResultsOnly();
        }catch(e){
            if(reqId!==this._browseReqId)return;
            results.innerHTML='<div class="mh-search-state"><p>Could not reach AniList.</p><button class="btn-secondary" onclick="App.runBrowse()">Retry search</button></div>';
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
            const page=await this._cachedBrowse(this._browseFilters,36,this._browsePage+1);
            const more=page.items;
            if (reqId !== this._browseReqId) return;
            this._browsePage += 1;
            this._browseFull=page.hasNextPage;this._browseTotal=page.total;
            this.cacheTitles(more);
            const seen=new Set(this.lastResults.map(t=>String(t.id)));
            this.lastResults=this.lastResults.concat(more.filter(t=>{const id=String(t.id);if(seen.has(id))return false;seen.add(id);return true;}));
            this.lastFuzzy=(this.lastFuzzy||[]).filter(t=>!seen.has(String(t.id)));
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
