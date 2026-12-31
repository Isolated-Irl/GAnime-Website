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
        const panel=s.filtersOpen&&panelIndex>=0?`<section id="filterPanels" data-filter-panel="${s.panel}" aria-label="Choose ${filterLabels[panelIndex]}" style="--panel-order-phone:${orderFor(2)};--panel-order-portrait:${orderFor(3)};--panel-order-tablet:${orderFor(4)};--panel-order-desktop:${orderFor(7)}"><div class="mh-filter-panel-head"><h2>Choose ${filterLabels[panelIndex].toLowerCase()}</h2><button type="button" class="mh-filter-done" onclick="App.togglePanel('${s.panel}')">Done</button></div>${this.filterPanelHTML(s.panel)}</section>`:'';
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
                    <input type="text" inputmode="search" id="ganimeSearchInput" class="app-input search-input" placeholder="Search anime…" aria-label="Search anime" enterkeyhint="search" autocomplete="off"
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

    _syncSearchToolbar({ focusKey = null, keepPanelScroll = false } = {}) {
        const bar = document.getElementById('searchBar');
        if (!bar || !bar.querySelector('.search-toprow')) {
            if (bar) bar.innerHTML = this.renderSearchBarHTML(this.searchState?.q || '');
            return;
        }
        const s = this.searchState;
        const sum = (arr, label) => arr.length ? `${label}: ${this.esc(arr[0])}${arr.length > 1 ? ' +' + (arr.length - 1) : ''}` : 'Any';
        const pick = (pairs, v) => { const hit = pairs.find(p => p[0] === v); return hit ? hit[1] : 'Any'; };
        const filterCount = s.genres.length + s.tags.length + ['year', 'season', 'format', 'status', 'country'].filter(k => s[k]).length;
        const filterKeys = ['genres', 'tags', 'year', 'season', 'format', 'status', 'country'];
        const filterLabels = ['Genres', 'Tags', 'Year', 'Season', 'Format', 'Airing status', 'Country of origin'];
        const slidersBtn = bar.querySelector('.fctrl-sliders');
        if (slidersBtn) {
            slidersBtn.classList.toggle('open', !!s.filtersOpen);
            slidersBtn.setAttribute('aria-expanded', String(!!s.filtersOpen));
            slidersBtn.setAttribute('aria-label', 'Filters' + (filterCount ? `, ${filterCount} active` : ''));
            let badge = slidersBtn.querySelector('.mh-filter-count');
            if (filterCount) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'mh-filter-count';
                    slidersBtn.appendChild(badge);
                }
                badge.textContent = String(filterCount);
            } else if (badge) {
                badge.remove();
            }
        }
        const clearBtn = document.getElementById('searchClearBtn');
        if (clearBtn) clearBtn.classList.toggle('hidden', !s.q);
        const existingRow = bar.querySelector('.filter-row');
        const activeChipsEl = document.getElementById('activeChips');
        if (!s.filtersOpen) {
            if (existingRow) existingRow.remove();
        } else {
            const ctrlHTML = (name, label, summary) => `
            <div class="fctrl" style="order:${filterKeys.indexOf(name) * 10}">
                <div class="fctrl-label">${label}</div>
                <button type="button" class="fctrl-btn ${s.panel === name ? 'open' : ''}" data-filter-key="${name}" aria-expanded="${s.panel === name}" ${s.panel === name ? 'aria-controls="filterPanels"' : ''} onclick="App.togglePanel('${name}')"><span class="mh-filter-summary">${summary}</span><svg class="fctrl-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
            </div>`;
            const summaries = {
                genres: sum(s.genres, 'Genres'),
                tags: sum(s.tags, 'Tags'),
                year: s.year || 'Any',
                season: pick(this.SEASONS, s.season),
                format: pick(this.FORMATS, s.format),
                status: pick(this.STATUSES, s.status),
                country: pick(this.COUNTRIES, s.country)
            };
            let row = existingRow;
            if (!row) {
                row = document.createElement('div');
                row.className = 'filter-bar filter-row';
                row.innerHTML = [
                    ctrlHTML('genres', 'Genres', summaries.genres),
                    ctrlHTML('tags', 'Tags', summaries.tags),
                    ctrlHTML('year', 'Year', summaries.year),
                    ctrlHTML('season', 'Season', summaries.season),
                    ctrlHTML('format', 'Format', summaries.format),
                    ctrlHTML('status', 'Airing Status', summaries.status),
                    ctrlHTML('country', 'Country of origin', summaries.country)
                ].join('');
                if (activeChipsEl) bar.insertBefore(row, activeChipsEl);
                else bar.appendChild(row);
            } else {
                filterKeys.forEach(k => {
                    const btn = row.querySelector(`[data-filter-key="${k}"]`);
                    if (!btn) return;
                    const isOpen = s.panel === k;
                    btn.classList.toggle('open', isOpen);
                    btn.setAttribute('aria-expanded', String(isOpen));
                    if (isOpen) btn.setAttribute('aria-controls', 'filterPanels');
                    else btn.removeAttribute('aria-controls');
                    const sumEl = btn.querySelector('.mh-filter-summary');
                    if (sumEl) sumEl.textContent = summaries[k];
                });
            }
            const panelIndex = filterKeys.indexOf(s.panel);
            const curPanel = row.querySelector('#filterPanels');
            if (panelIndex < 0) {
                if (curPanel) curPanel.remove();
            } else {
                const orderFor = cols => (Math.floor(panelIndex / cols) + 1) * cols * 10 - 1;
                const samePanel = curPanel && curPanel.dataset.filterPanel === s.panel;
                if (samePanel && keepPanelScroll && curPanel.querySelector('.fchip, .fopt')) {
                    // Toggle active chip/option state in place so focus & scroll never jump.
                    if (s.panel === 'genres' || s.panel === 'tags') {
                        const chosen = s.panel === 'genres' ? s.genres : s.tags;
                        curPanel.querySelectorAll('.fchip').forEach(chip => {
                            const on = chosen.includes(chip.dataset.tag);
                            chip.classList.toggle('on', on);
                            chip.setAttribute('aria-pressed', String(on));
                        });
                        if (s.panel === 'tags' && !curPanel.querySelector('#tagsChipGrid')?.children.length && this.tagList.length) {
                            const prevScroll = curPanel.querySelector('.fpanel')?.scrollTop || 0;
                            curPanel.innerHTML = `<div class="mh-filter-panel-head"><h2>Choose ${filterLabels[panelIndex].toLowerCase()}</h2><button type="button" class="mh-filter-done" onclick="App.togglePanel('${s.panel}')">Done</button></div>${this.filterPanelHTML(s.panel)}`;
                            const np = curPanel.querySelector('.fpanel');
                            if (np) np.scrollTop = prevScroll;
                        }
                    } else {
                        curPanel.querySelectorAll('.fopt').forEach(opt => {
                            const val = opt.getAttribute('onclick')?.match(/setSingleFilter\([^,]+,'([^']*)'\)/)?.[1] ?? '';
                            opt.classList.toggle('on', (s[s.panel] || '') === val);
                        });
                    }
                } else {
                    const prevScroll = (samePanel && keepPanelScroll) ? (curPanel.querySelector('.fpanel')?.scrollTop || 0) : 0;
                    const panelHTML = `<div class="mh-filter-panel-head"><h2>Choose ${filterLabels[panelIndex].toLowerCase()}</h2><button type="button" class="mh-filter-done" onclick="App.togglePanel('${s.panel}')">Done</button></div>${this.filterPanelHTML(s.panel)}`;
                    const panelEl = curPanel || document.createElement('section');
                    panelEl.id = 'filterPanels';
                    panelEl.dataset.filterPanel = s.panel;
                    panelEl.setAttribute('aria-label', `Choose ${filterLabels[panelIndex]}`);
                    panelEl.style.cssText = `--panel-order-phone:${orderFor(2)};--panel-order-portrait:${orderFor(3)};--panel-order-tablet:${orderFor(4)};--panel-order-desktop:${orderFor(7)}`;
                    panelEl.innerHTML = panelHTML;
                    if (!curPanel) row.appendChild(panelEl);
                    const newFpanel = panelEl.querySelector('.fpanel');
                    if (newFpanel && prevScroll) newFpanel.scrollTop = prevScroll;
                }
            }
        }
        if (activeChipsEl) {
            const nextChips = this.activeChipsHTML();
            if (activeChipsEl.innerHTML !== nextChips) {
                const prevChipScroll = activeChipsEl.querySelector('.active-chips')?.scrollLeft || 0;
                activeChipsEl.innerHTML = nextChips;
                const newChipWrap = activeChipsEl.querySelector('.active-chips');
                if (newChipWrap && prevChipScroll) newChipWrap.scrollLeft = prevChipScroll;
            }
        }
        if (focusKey) {
            const target = [...bar.querySelectorAll('[data-filter-key]')].find(el => el.dataset.filterKey === focusKey);
            target?.focus({ preventScroll: true });
        }
    },
    _replaceSearchBar(opts = {}) {
        this._syncSearchToolbar(opts);
    },
    togglePanel(name){
        if(!this.searchState.filtersOpen)return;
        const labels={year:'Year',season:'Season',format:'Format',status:'Airing status',country:'Country of origin'};
        if(Object.prototype.hasOwnProperty.call(labels,name)&&typeof this.openPopover==='function'){
            if(this.searchState.panel){this.searchState.panel=null;this._syncSearchToolbar();}
            const anchor=document.querySelector('#searchBar [data-filter-key="'+name+'"]');if(!anchor)return;
            const pairs=name==='year'?Array.from({length:Math.max(1,new Date().getFullYear()+4-1940)},(_,i)=>{const y=String(new Date().getFullYear()+3-i);return [y,y];}):name==='season'?this.SEASONS:name==='format'?this.FORMATS:name==='country'?this.COUNTRIES:this.STATUSES;
            this.openPopover({anchor,id:'searchFilter-'+name,ariaLabel:labels[name],role:'listbox',selected:this.searchState[name]||'',items:[{value:'',label:'Any'},...pairs.map(([value,label])=>({value,label}))],onSelect:v=>this.setSingleFilter(name,v)});
            return;
        }
        if(this._activePopover?.id?.startsWith('searchFilter-'))this.closePopover(false,true);
        const opening=this.searchState.panel!==name;
        this.searchState.panel=opening?name:null;
        this._syncSearchToolbar({focusKey:name});
        if(opening&&name==='tags'&&!this.tagList.length)this.loadSearchTags();
    },
    toggleFilters(){
        if(this._activePopover?.id?.startsWith('searchFilter-'))this.closePopover(false,true);
        const s=this.searchState;
        s.filtersOpen=!s.filtersOpen;
        if(!s.filtersOpen)s.panel=null;
        this._syncSearchToolbar();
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
        s.genres.forEach(g => oneTag(g, 'genres', g));
        s.tags.forEach(t => oneTag(t, 'tags', t));
        if (s.year) one('Year: ' + s.year, "App.setSingleFilter('year','')");
        if (s.season) one('Season: ' + s.season, "App.setSingleFilter('season','')");
        if (s.format) one('Format: ' + s.format, "App.setSingleFilter('format','')");
        if (s.status) one('Status: ' + s.status, "App.setSingleFilter('status','')");
        if (s.country) one('Country: ' + s.country, "App.setSingleFilter('country','')");
        if (!chips.length) return '';
        return `<div class="active-chips">${chips.join('')}<button class="clear-all" onclick="App.clearAllFilters()">Reset filters</button></div>`;
    },

    isFiltering() {
        const s = this.searchState;
        if (!s) return false;
        return s.q.trim().length >= 2 || s.genres.length || s.tags.length || s.year || s.season ||
            s.format || s.status || s.country;
    },

    applyFilters(immediate=false) {
        this.closeSearchSort();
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
        if(this._activePopover?.id?.startsWith('searchFilter-'))this.closePopover(false,true);
        const {q,view,sort,filtersOpen}=this.searchState;
        this.searchState = Object.assign(this.defaultSearchState(), { q,view,sort,filtersOpen });
        this._syncSearchToolbar();
        this.applyFilters();
    },

    onSearchInput(value) {
        if(value!==this.searchState.q)this._searchOriginalOnly=null;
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
        this._searchOriginalOnly=null;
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
        this._browseReqId = (this._browseReqId || 0) + 1;
        this.lastResults=[];this.lastFuzzy=[];this._browseFilters=null;this._browseFull=false;this._browseTotal=null;this._searchCorrection=null;
        results.innerHTML='<div class="mh-search-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><h2>Find your next anime</h2><p>Search by title or use filters to explore.</p></div>';
        return true;
    },

    setSort(value) {
        this.closeSearchSort();
        this.searchState.sort = value;
        if(this.isFiltering())this.runBrowse();
    },

    setView(value) {
        this.searchState.view = value;
        this.renderResultsOnly();
    },

    resultRowHTML(t) {
        return `
            <div class="result-row" data-tid="${this._sid(t.id)}" role="button" tabindex="0" onkeydown="if(event.key==='Escape'){App.hoverOut();event.stopPropagation();}else if(event.key==='Enter'||event.key===' '){event.preventDefault();App.hoverOut();App.openDetails('${this._sid(t.id)}')}" onclick="App.openDetails('${this._sid(t.id)}')"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()" onfocus="if(this.matches(':focus-visible'))App.hoverIn(this,'${this._sid(t.id)}',true)" onblur="App.hoverOut()">
                <div class="result-thumb">${this.artworkHTML(t)}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(t.title)}</div>
                    <div class="cal2-sub">${[Number(t.score)>0?'★ '+t.score:'',t.year&&t.year!=='—'?t.year:'',t.type,t.eps?t.eps+' eps':'',(t.genres||[]).slice(0,3).join(', ')].filter(Boolean).map(v=>this.esc(String(v))).join(' · ')}</div>
                </div>
                <span class="cal2-chevron">›</span>
            </div>`;
    },

    renderResultsOnly(){
        const results=document.getElementById('searchResults');
        if(!results)return;
        this.closeSearchSort();
        if(!this.isFiltering()){this.renderSearchSections();return;}
        const items=this.lastResults||[],related=this.lastFuzzy||[];
        const render=list=>this.searchState.view==='list'
            ?`<div class="cal2-rows">${list.map(t=>this.resultRowHTML(t)).join('')}</div>`
            :`<div class="search-grid">${list.map(t=>this.posterCardHTML(t)).join('')}</div>`;
        const correction=this._searchCorrection;
        const note=correction?`<div class="mh-search-correction" role="status"><span>Showing results for <strong>${this.esc(correction.corrected)}</strong></span><button type="button" onclick="App.searchOriginalSpelling()">Search instead for ${this.esc(correction.original)}</button></div>`:'';
        results.innerHTML=note+this.resultsToolbarHTML(items.length)+(items.length?render(items):'')+
            (related.length?`<h2 class="mh-related-heading">Related title matches</h2>${render(related)}`:'')+
            (!items.length&&!related.length?'<p class="mh-search-state">No anime found. Try a different spelling or loosen the filters.</p>':'');
        this._appendLoadMore();
    },

    searchSortOptions(){
        const q=this.searchState.q.trim().length>=2;
        return [['AUTO',q?'Relevance':'Popularity'],...this.SORTS.filter(([key])=>q||key!=='POPULARITY_DESC')];
    },
    closeSearchSort(restoreFocus=false){
        if(this._activePopover?.id==='mhSearchSortMenu'){this.closePopover(restoreFocus);return;}
        const menu=document.getElementById('mhSearchSortFallback'),trigger=document.getElementById('mhSearchSortButton');
        if(menu)menu.hidden=true;
        trigger?.setAttribute('aria-expanded','false');
        if(this._searchSortOutside){document.removeEventListener('click',this._searchSortOutside);this._searchSortOutside=null;}
        if(this._searchSortKey){document.removeEventListener('keydown',this._searchSortKey,true);this._searchSortKey=null;}
        if(restoreFocus)trigger?.focus({preventScroll:true});
    },
    toggleSearchSort(event){
        event?.stopPropagation();
        const trigger=document.getElementById('mhSearchSortButton');
        if(!trigger)return;
        if(typeof this.openPopover==='function'){
            const s=this.searchState,options=this.searchSortOptions();
            const selected=(!s.q.trim()&&s.sort==='POPULARITY_DESC')?'AUTO':s.sort||'AUTO';
            this.openPopover({
                anchor:trigger,id:'mhSearchSortMenu',ariaLabel:'Sort results',role:'listbox',align:'end',selected,
                items:options.map(([key,name])=>({value:key,label:name})),
                onSelect:key=>this.setSort(key)
            });
            return;
        }
        const menu=document.getElementById('mhSearchSortFallback');
        if(!menu)return;
        if(!menu.hidden){this.closeSearchSort(true);return;}
        menu.hidden=false;trigger.setAttribute('aria-expanded','true');
        this._searchSortOutside=e=>{if(!menu.parentElement.contains(e.target))this.closeSearchSort();};
        this._searchSortKey=e=>{
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.closeSearchSort(true);return;}
            const options=[...menu.querySelectorAll('button')],i=options.indexOf(document.activeElement);
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();options[(i+(e.key==='ArrowDown'?1:options.length-1)+options.length)%options.length]?.focus();}
        };
        document.addEventListener('click',this._searchSortOutside);
        document.addEventListener('keydown',this._searchSortKey,true);
        menu.querySelector('[aria-checked="true"]')?.focus({preventScroll:true});
    },

    resultsToolbarHTML(count){
        const s=this.searchState,options=this.searchSortOptions();
        const selected=(!s.q.trim()&&s.sort==='POPULARITY_DESC')?'AUTO':s.sort||'AUTO';
        const label=options.find(p=>p[0]===selected)?.[1]||options[0][1];
        const countText=count===0?'No exact matches':Number.isFinite(this._browseTotal)&&this._browseTotal>count?count+' loaded · '+this._browseTotal.toLocaleString()+' total':count+' result'+(count===1?'':'s');
        return `<div class="results-toolbar">
            <div class="section-label" style="margin:0">${countText}</div>
            <div class="results-tools">
                <div class="mh-search-sort">
                    <button type="button" id="mhSearchSortButton" class="mh-sort-trigger" aria-expanded="false" aria-controls="mhSearchSortMenu" onclick="App.toggleSearchSort(event)"><span>${this.esc(label)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
                    <div id="mhSearchSortFallback" role="group" aria-label="Sort results" hidden>${options.map(([key,name])=>`<button type="button" role="radio" aria-checked="${key===selected}" onclick="App.setSort('${key}')"><span>${this.esc(name)}</span>${key===selected?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>':''}</button>`).join('')}</div>
                </div>
                <button class="view-toggle ${s.view==='grid'?'on':''}" onclick="App.setView('grid')" aria-label="Grid view" aria-pressed="${s.view==='grid'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg></button>
                <button class="view-toggle ${s.view==='list'?'on':''}" onclick="App.setView('list')" aria-label="List view" aria-pressed="${s.view==='list'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 6h2m4 0h8M5 12h2m4 0h8M5 18h2m4 0h8"/></svg></button>
            </div></div>`;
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

    _suggestSearchCorrection(query){
        const n=this._searchNorm(query);
        if(n.length<4||n.length>80)return null;
        const words=n.split(' '),scores=new Map();
        for(const t of Object.values(this.titleCache||{})){
            if(!t||t.isAdult||(t.genres||[]).some(g=>/^(hentai|ecchi)$/i.test(g)))continue;
            for(const title of [t.title,t.titleRomaji]){
                const tokens=this._searchNorm(title).split(' ');
                for(let i=0;i<=tokens.length-words.length;i++){
                    const candidate=tokens.slice(i,i+words.length).join(' ');
                    if(!candidate||candidate===n||Math.abs(candidate.length-n.length)>2)continue;
                    if(words.some((w,j)=>/\d/.test(w)&&w!==tokens[i+j]))continue;
                    let distance=this._lev(n,candidate);
                    if(distance===2)for(let k=0;k<n.length-1;k++){
                        if(n.slice(0,k)+n[k+1]+n[k]+n.slice(k+2)===candidate){distance=1;break;}
                    }
                    if(distance<1||distance>(n.length>=9?2:1)||distance/n.length>.25)continue;
                    const score=1-distance/Math.max(n.length,candidate.length);
                    if(score>(scores.get(candidate)||0))scores.set(candidate,score);
                }
            }
        }
        const ranked=[...scores.entries()].sort((a,b)=>b[1]-a[1]);
        if(!ranked.length||ranked[0][1]<.75||(ranked[1]&&ranked[0][1]-ranked[1][1]<.045))return null;
        return ranked[0][0];
    },

    searchOriginalSpelling(){
        this._searchOriginalOnly=this._searchNorm(this.searchState.q);
        this.runBrowse();
    },

    async runBrowse(){
        const results=document.getElementById('searchResults');
        if(!results||!this.searchState)return;
        this.closeSearchSort();
        if(!this.isFiltering()){this._browseReqId=(this._browseReqId||0)+1;this.renderSearchSections();return;}
        const reqId=(this._browseReqId=(this._browseReqId||0)+1);
        clearTimeout(this.searchTimer);
        this._browseFull=false;this._browseTotal=null;this._browseFilters=null;this.lastFuzzy=[];this.lastResults=[];this._searchCorrection=null;
        results.innerHTML='<div class="mh-search-state" role="status">Searching AniList…</div>';
        const filters=this._searchFilters();
        try{
            let page=await this._cachedBrowse(filters),effective=filters;
            if(reqId!==this._browseReqId)return;
            this.cacheTitles(page.items);
            let related=[];
            const originalOnly=this._searchOriginalOnly===this._searchNorm(filters.q);
            const metadata=filters.genres.length||filters.tags.length||filters.year||filters.season||filters.format||filters.status||filters.country;
            if(filters.q&&!originalOnly&&!page.items.length){
                const corrected=this._suggestSearchCorrection(filters.q);
                if(corrected){
                    const correctedFilters={...filters,q:corrected};
                    try{
                        const retry=await this._cachedBrowse(correctedFilters);
                        if(reqId!==this._browseReqId)return;
                        if(retry.items.length){
                            this.cacheTitles(retry.items);page=retry;effective=correctedFilters;
                            this._searchCorrection={original:filters.q,corrected:corrected.charAt(0).toUpperCase()+corrected.slice(1)};
                        }
                    }catch(e){/* Keep original results if the optional retry fails. */}
                }else if(!metadata){
                    const longest=filters.q.split(/\s+/).sort((a,b)=>b.length-a.length)[0];
                    if(longest?.length>=4&&longest.toLowerCase()!==filters.q.toLowerCase()){
                        try{
                            const retry=await this._cachedBrowse({...filters,q:longest,sort:'SEARCH_MATCH'},12);
                            if(reqId!==this._browseReqId)return;
                            this.cacheTitles(retry.items);related=retry.items;
                        }catch(e){/* Optional related results. */}
                    }
                }
            }
            if(reqId!==this._browseReqId)return;
            if(filters.q&&!metadata&&!originalOnly&&!this._searchCorrection&&page.items.length<5){
                const exclude=page.items.concat(related).map(t=>t.id);
                related=related.concat(this.fuzzyLocal(filters.q,exclude,8));
            }
            this.lastResults=page.items;this.lastFuzzy=related.slice(0,12);
            this._browseFilters=effective;this._browsePage=1;this._browseFull=page.hasNextPage;this._browseTotal=page.total;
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
