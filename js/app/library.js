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
            Other: `${open}<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
        };
        return icons[key] || icons.ALL;
    },

    librarySourceTab:'Local',
    localLibFilter:'ALL',
    librarySortMenuOpen:false,
    _libSources:['Local','AniList','MyAnimeList','Simkl'],
    _libStatuses:[['ALL','All'],['CURRENT','Watching'],['COMPLETED','Completed'],['PLANNING','Plan to Watch'],['PAUSED','On Hold'],['DROPPED','Dropped'],['REPEATING','Rewatching']],
    _normalizeLibStatus(raw){
        if(raw==null||raw==='')return null;
        const s=String(raw).trim();
        if(!s)return null;
        const norm=s.toLowerCase().replace(/[\s-]+/g,'_');
        const map={
            current:'CURRENT',
            watching:'CURRENT',
            completed:'COMPLETED',
            complete:'COMPLETED',
            planning:'PLANNING',
            plan_to_watch:'PLANNING',
            plantowatch:'PLANNING',
            planned:'PLANNING',
            paused:'PAUSED',
            on_hold:'PAUSED',
            onhold:'PAUSED',
            hold:'PAUSED',
            dropped:'DROPPED',
            repeating:'REPEATING',
            rewatching:'REPEATING',
            rewatch:'REPEATING',
            other:'OTHER'
        };
        return map[norm]||'OTHER';
    },
    _libStatusToDisplay(canonical){
        const hit=this._libStatuses.find(p=>p[0]===canonical);
        return hit?hit[1]:(canonical==='OTHER'?'Other':'');
    },
    _libStatusesForEntries(entries){
        const hasOther=Array.isArray(entries)&&entries.some(e=>e.status==='OTHER');
        return hasOther?[...this._libStatuses,['OTHER','Other']]:this._libStatuses;
    },
    _libContext(){
        const auth=Storage.getAuthState()||{};
        const key=String(auth.signedIn&&!auth.isGuest?auth.uid||'account':'guest')+'|'+Storage.getActiveProfileId();
        if(this._libContextKey!==key){
            this._libContextKey=key;this._libStates={};this._libMenu=null;
            const s=Storage.getSettings();
            this.librarySourceTab=this._libSources.includes(s.libraryDefaultSource)?s.libraryDefaultSource:'Local';
            if(s.libraryRemember!==false&&this._libSources.includes(s.libraryLastSource))this.librarySourceTab=s.libraryLastSource;
            this._libRenderedSig=null;
        }
        return key;
    },
    _libState(src){
        this._libContext();src=src||this.librarySourceTab;
        const s=Storage.getSettings(),saved=s.libraryRemember!==false?(s.libraryViews||{})[src]||{}:{};
        const allowedFilter=saved.filter==='OTHER'||this._libStatuses.some(p=>p[0]===saved.filter);
        return this._libStates[src]||(this._libStates[src]={filter:allowedFilter?saved.filter:'ALL',sort:this.LIBRARY_SORTS.some(p=>p[0]===saved.sort)?saved.sort:'UPDATED_DESC',view:['grid','list'].includes(saved.view)?saved.view:(s.libraryLayout==='list'?'list':'grid'),query:'',scroll:0});
    },
    _libSave(){
        const s=Storage.getSettings(),st=this._libState();
        if(s.libraryRemember===false)return;
        Storage.updateSetting('libraryViews',{...(s.libraryViews||{}),[this.librarySourceTab]:{filter:st.filter,sort:st.sort,view:st.view}});
        Storage.updateSetting('libraryLastSource',this.librarySourceTab);
    },
    setLibrarySource(src){
        this._libContext();if(!this._libSources.includes(src))return;
        this._libState().scroll=window.scrollY||0;this.librarySourceTab=src;this._libMenu=null;this._libSave();this.renderLibrary();window.scrollTo(0,this._libState().scroll||0);
    },
    setLibrarySort(value){if(!this.LIBRARY_SORTS.some(p=>p[0]===value))return;this._libState().sort=value;this._libMenu=null;this._libSave();this.renderLibrary();},
    toggleLibrarySortMenu(ev){
        const anchor=ev?.currentTarget;
        if(!anchor||typeof this.openPopover!=='function'){this._libMenu=this._libMenu==='sort'?null:'sort';this.renderLibrary();return;}
        const st=this._libState();
        this.openPopover({
            anchor,id:'libSortMenu',ariaLabel:'Sort library',role:'listbox',selected:st.sort,
            items:this.LIBRARY_SORTS.map(([k,v])=>({value:k,label:v})),
            onSelect:v=>this.setLibrarySort(v)
        });
    },
    toggleLibraryStatusMenu(ev){
        const anchor=ev?.currentTarget;
        if(!anchor||typeof this.openPopover!=='function'){this._libMenu=this._libMenu==='status'?null:'status';this.renderLibrary();return;}
        const src=this.librarySourceTab,st=this._libState(src),s=Storage.getSettings();
        const entries=src==='Local'?(this._libLocalRecords().entries||[]):(this._libRemoteRecords(st.lists)||[]);
        const statuses=this._libStatusesForEntries(entries);
        const count=key=>key==='ALL'?entries.length:entries.filter(e=>e.status===key).length;
        const label=(k,name)=>name+(s.libraryStatusCounts!==false?' · '+count(k):'');
        this.openPopover({
            anchor,id:'libStatusMenu',ariaLabel:'Filter by status',role:'listbox',selected:st.filter,
            items:statuses.map(([k,name])=>({value:k,label:label(k,name)})),
            onSelect:v=>this.setLibraryFilter(v)
        });
    },
    toggleLibraryMore(ev){
        const anchor=ev?.currentTarget;
        if(!anchor||typeof this.openPopover!=='function')return;
        this.openPopover({
            anchor,id:'libMoreMenu',ariaLabel:'Library options',align:'end',
            items:[
                {label:'Taste DNA',onClick:()=>GAnimePlus.openInsightsModal(App.librarySourceTab)},
                {label:'Refresh library',onClick:()=>this.retryLibrary()}
            ]
        });
    },
    setLibraryFilter(key){if(key!=='OTHER'&&!this._libStatuses.some(p=>p[0]===key))return;this._libState().filter=key;this._libMenu=null;this._libSave();this.renderLibrary();},
    setLocalLibFilter(key){this.setLibraryFilter(this._normalizeLibStatus(key)||key);},
    setLibraryView(v){if(!['grid','list'].includes(v))return;this._libState().view=v;this._libSave();this.renderLibrary();},
    setLibraryQuery(q){this._libState().query=String(q);this._libMenu=null;this.renderLibrary();},
    _libNormalize(v){return String(v||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();},
    _libMatches(t,q){const words=this._libNormalize(q).split(' ').filter(Boolean);const hay=this._libNormalize([t.title,t.titleRomaji,t.titleEnglish,t.titleNative,...(Array.isArray(t.synonyms)?t.synonyms:[])].filter(Boolean).join(' '));return words.every(w=>hay.includes(w));},
    _libConn(src){return src==='AniList'?Storage.getAnilistConn():src==='MyAnimeList'?Storage.getMalConn():src==='Simkl'?Storage.getSimklConn():null;},
    _libConnected(src){const c=this._libConn(src);return !!(c&&(c.accessToken||(src==='MyAnimeList'&&c.hasList)));},
    _libProgress(e){
        const t=e.media,ep=Math.max(0,Number(t.nextEp)||0);
        const total=t.type==='Movie'?1:Math.max(0,Number(t.announcedTotal??t.eps)||0);
        const n=Math.max(0,Math.floor(Number(e.progress)||0));
        const release=t.nextRelease?new Date(t.nextRelease).getTime():NaN;
        const aired=ep?Math.min(total||Infinity,ep-(Number.isFinite(release)&&release<=Date.now()?0:1)):0;
        const denom=total||aired;
        const caught=aired>0&&['CURRENT','REPEATING'].includes(e.status)&&(!total||aired<total)&&(Array.isArray(e.watchedEps)?e.watchedEps.filter(v=>v<=aired).length>=aired:n>=aired);
        return {n,total,aired,pct:denom?Math.min(100,Math.round(n/denom*100)):null,caught};
    },
    _libLocalRecords(){
        const lib=Storage.getLocalLibrary(),watched=Storage.getWatched(),entries=[],saved=[];
        const fresh=[];
        for(const [id,e] of Object.entries(lib)){
            const m=e.meta||{},cached=this.titleCache[id]||{};
            const t={...m,id,title:m.title||'Unknown title',poster:m.poster||'',cover:m.cover||'',hue:m.hue||210,eps:m.announcedTotal??(m.nextEp?0:m.total||0),...cached};
            if(!cached.id)fresh.push(t);
            const eps=[...new Set(((watched[id]||{}).eps||[]).filter(n=>Number.isFinite(Number(n))&&Number(n)>0).map(Number))];
            const status=this._normalizeLibStatus(e.status);
            if(status)entries.push({entryId:id,media:t,status,progress:eps.length,watchedEps:eps,furthest:eps.length?Math.max(...eps):0,updatedAt:Math.max(e.updatedAt||0,watched[id]?.updatedAt||0),createdAt:e.createdAt||0,completedAt:e.completedAt||0,score:e.score||0});
            if((e.savedEps||[]).length)saved.push({media:t,eps:[...new Set(e.savedEps)].sort((a,b)=>a-b)});
        }
        if(fresh.length)this.cacheTitles(fresh,{fetchedAt:0});
        return {entries,saved};
    },
    _libRemoteRecords(lists){
        const seen=new Set(),entries=[];
        for(const [key,g] of Object.entries(lists||{}))for(const e of g?.entries||[]){
            if(!e?.media?.id)continue;
            const m=e.media,k=m.anilistId?'a'+m.anilistId:m.malId?'m'+m.malId:m.id;
            if(seen.has(k))continue;seen.add(k);
            const cached=this.titleCache[m.id]||{};const media={...m,...cached,id:m.id};
            const status=this._normalizeLibStatus(e.status||key)||'OTHER';
            entries.push({...e,status,media});
        }const missing=entries.map(e=>e.media).filter(t=>!this.titleCache[t.id]);if(missing.length)this.cacheTitles(missing,{fetchedAt:0});return entries;
    },
    _libSortRecords(entries,mode){
        const num=v=>Number(v)||0;
        const value=e=>{switch(mode){case 'COMPLETED_DESC':return num(e.completedAt);case 'ADDED_DESC':return num(e.createdAt);case 'PROGRESS_DESC':return this._libProgress(e).pct??-1;case 'SCORE_DESC':return num(e.score);case 'AVG_SCORE_DESC':return num(e.media.scorePct)||num(e.media.score)*10;case 'YEAR_DESC':return num(e.media.year);default:return num(e.updatedAt);}};
        return entries.slice().sort((a,b)=>mode==='TITLE_ASC'?String(a.media.title||'').localeCompare(String(b.media.title||'')):(value(b)-value(a))||String(a.media.title||'').localeCompare(String(b.media.title||'')));
    },
    _libEmpty(title,desc,action=''){return `<div class="mh-lib-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="3" width="15" height="15" rx="2"/><path d="M16 21H4a2 2 0 0 1-2-2V7"/></svg><h2>${this.esc(title)}</h2><p>${this.esc(desc)}</p>${action}</div>`;},
    // Presentation only: keep the existing _libProgress result and all user preferences.
    _libMissingLocalMeta(t){
        return /^local_/i.test(String(t.id||''))&&(!String(t.title||'').trim()||String(t.title).trim().toLowerCase()==='unknown title'||t.isPlaceholder);
    },
    libProgHTML(e,badgeVisible=false){
        const p=this._libProgress(e),s=Storage.getSettings();
        const count=p.n+(p.total?' / '+p.total:'')+' watched';
        const bar=s.libraryProgressBars!==false&&p.pct!==null;
        const label=p.total?'Watching progress':'Aired episode progress';
        return `${bar?'<div class="wavy-track" role="progressbar" aria-label="'+label+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+p.pct+'" aria-valuetext="'+this.esc(count+(p.total?'':' · '+p.aired+' aired'))+'"><div class="wavy-fill" style="width:'+p.pct+'%"></div></div>':''}${!badgeVisible?'<span class="mh-lib-progress-copy">'+this.esc(count)+'</span>':bar&&!p.total?'<span class="mh-lib-progress-copy">Aired progress</span>':''}${p.caught?'<span class="mh-lib-caught">Caught up</span>':''}`;
    },
    libraryCardHTML(e){
        const s=Storage.getSettings(),p=this._libProgress(e),t=e.media;
        const badgeVisible=s.libraryEpisodeBadge!==false;
        const badge=badgeVisible?`<span class="lib-ep-badge" aria-label="${this.esc(p.n+(p.total?' of '+p.total:'')+' watched')}">${p.n}${p.total?'/'+p.total:' watched'}</span>`:'';
        const missing=this._libMissingLocalMeta(t);
        const card=missing?`<div class="poster-card mh-lib-legacy" data-tid="${this._sid(t.id)}"><div class="poster-art mh-lib-missing-art">${badge}<span aria-hidden="true">?</span></div><div class="poster-title">Unknown title</div><div class="mh-lib-meta-note">Metadata unavailable</div></div>`:this.posterCardHTML(t,badge);
        return `<div class="lib-item" data-lib-tid="${this._sid(t.id)}">${card}<div class="lib-prog">${this.libProgHTML(e,badgeVisible)}</div>${missing?'<small class="mh-lib-meta-note">Record retained</small>':''}</div>`;
    },
    _libListCard(e){
        const t=e.media,im=this._safeImgUrl(t.poster),label=this._libStatusToDisplay(e.status)||'',missing=this._libMissingLocalMeta(t);
        const action=missing?'':` role="button" tabindex="0" onclick="App.openDetails('${this._sid(t.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.openDetails('${this._sid(t.id)}')}"`;
        return `<div class="mh-lib-list-card${missing?' mh-lib-legacy':''}" data-lib-tid="${this._sid(t.id)}"${action}><div class="mh-lib-thumb">${missing?'<span aria-hidden="true">?</span>':this.artworkHTML(t)}</div><div class="mh-lib-list-info"><strong>${this.esc(missing?'Unknown title':t.title)}</strong><small>${this.esc(label)}${t.year?' · '+this.esc(String(t.year)):''}</small>${missing?'<small class="mh-lib-meta-note">Metadata unavailable · Record retained</small>':''}<div class="lib-prog">${this.libProgHTML(e)}</div></div>${missing?'':'<span aria-hidden="true">›</span>'}</div>`;
    },
    _libSyncHTML(src){
        const st=this._libState(src),n=typeof Tracker!=='undefined'?Tracker._outboxCount||0:0;
        if(typeof Tracker!=='undefined'&&Tracker._outboxSyncing)return '<span class="mh-lib-sync">Sending updates…</span>';
        if(n>0)return `<button class="mh-lib-sync" onclick="Tracker.retryOutbox()">${n} pending · Retry</button>`;
        if(src==='Local')return '';
        if(!this._libConnected(src))return '';
        if(st.loading)return '<span class="mh-lib-sync">Refreshing…</span>';
        if(st.error)return '<span class="mh-lib-sync">Refresh failed</span>';
        if(st.cached)return '<span class="mh-lib-sync">Cached list</span>';
        return st.fetchedAt?'<span class="mh-lib-sync">Updated '+this.esc(new Date(st.fetchedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))+'</span>':'';
    },
    _libRenderControls(controls,src,entries){
        const st=this._libState(src),s=Storage.getSettings(),active=document.activeElement,old=controls.querySelector('#mhLibQuery'),focused=active===old,start=old?.selectionStart,end=old?.selectionEnd;
        const chipScroll=controls.querySelector('.mh-lib-status-chips')?.scrollLeft||0;
        const statuses=this._libStatusesForEntries(entries);
        if(!statuses.some(p=>p[0]===st.filter))st.filter='ALL';
        const count=key=>key==='ALL'?entries.length:entries.filter(e=>e.status===key).length;
        const statusLabel=key=>(statuses.find(p=>p[0]===key)?.[1]||'All')+(s.libraryStatusCounts!==false?' · '+count(key):'');
        const sortLabel=this.LIBRARY_SORTS.find(p=>p[0]===st.sort)?.[1]||'Last Updated';
        const menu=(kind,options,selected,handler)=>this._libMenu===kind?`<div class="mh-lib-menu" role="group">${options.map(([k,v])=>'<button type="button" aria-pressed="'+(k===selected)+'" onclick="App.'+handler+'(\''+k+'\')">'+this.esc(v)+(k===selected?' <span aria-hidden="true">✓</span>':'')+'</button>').join('')}</div>`:'';
        const auth=Storage.getAuthState(),localLabel=auth?.signedIn&&!auth.isGuest?'Cloud':'Local';
        controls.innerHTML=`<div class="mh-lib-heading"><h1>Library</h1><div class="mh-lib-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="mhLibQuery" type="text" inputmode="search" aria-label="Search library" placeholder="Search" value="${this.esc(st.query)}" oninput="if(!event.isComposing)App.setLibraryQuery(this.value)" oncompositionend="App.setLibraryQuery(this.value)">${st.query?'<button aria-label="Clear library search" onclick="App.setLibraryQuery(\'\')">×</button>':''}</div><button type="button" class="mh-lib-icon" aria-label="Library options" aria-haspopup="menu" aria-expanded="false" title="Library options" onclick="App.toggleLibraryMore(event)">⋯</button></div>
        <div class="mh-lib-sources">${this._libSources.map(k=>'<button type="button" aria-pressed="'+(src===k)+'" class="'+(src===k?'on':'')+'" onclick="App.setLibrarySource(\''+k+'\')">'+(k==='Local'?localLabel:k==='MyAnimeList'?'MAL':k)+'</button>').join('')}</div>
        <div class="mh-lib-status-chips">${statuses.map(([k])=>'<button class="'+(st.filter===k?'on':'')+'" aria-pressed="'+(st.filter===k)+'" onclick="App.setLibraryFilter(\''+k+'\')">'+statusLabel(k)+'</button>').join('')}</div>
        <div class="mh-lib-toolbar"><span id="mhLibCount" class="ga-lib-count" aria-live="polite"></span><div class="mh-lib-select mh-lib-status"><button type="button" class="mh-lib-pill" aria-label="${this.esc(statusLabel(st.filter))}" title="${this.esc(statusLabel(st.filter))}" aria-haspopup="listbox" aria-expanded="${this._libMenu==='status'}" onclick="App.toggleLibraryStatusMenu(event)">${this.statusIconSVG(statuses.find(p=>p[0]===st.filter)?.[1]||'ALL')}<span>${statusLabel(st.filter)}</span><span>⌄</span></button>${menu('status',statuses.map(([k])=>[k,statusLabel(k)]),st.filter,'setLibraryFilter')}</div><div class="mh-lib-select"><button type="button" class="mh-lib-pill" aria-label="Sort: ${this.esc(sortLabel)}" title="${this.esc(sortLabel)}" aria-haspopup="listbox" aria-expanded="${this._libMenu==='sort'}" onclick="App.toggleLibrarySortMenu(event)">${this.sortIconSVG()}<span class="ga-lib-sort-label">${this.esc(sortLabel)}</span><svg class="ga-lib-sort-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>${menu('sort',this.LIBRARY_SORTS,st.sort,'setLibrarySort')}</div><div class="mh-lib-views"><button class="mh-lib-icon ${st.view==='grid'?'on':''}" aria-label="Grid view" aria-pressed="${st.view==='grid'}" onclick="App.setLibraryView('grid')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg></button><button class="mh-lib-icon ${st.view==='list'?'on':''}" aria-label="List view" aria-pressed="${st.view==='list'}" onclick="App.setLibraryView('list')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 6h2m4 0h8M5 12h2m4 0h8M5 18h2m4 0h8"/></svg></button></div></div>
        ${this._libSyncHTML(src)?`<div class="mh-lib-summary">${this._libSyncHTML(src)}</div>`:''}`;
        if(!this._libDismissBound){this._libDismissBound=true;document.addEventListener('click',e=>{if(this.currentScreen==='screen-library'&&this._libMenu&&!e.target.closest('.mh-lib-select')){this._libMenu=null;this.renderLibrary();}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.currentScreen==='screen-library'&&this._libMenu){this._libMenu=null;this.renderLibrary();}});}
        const chipRail=controls.querySelector('.mh-lib-status-chips');if(chipRail)chipRail.scrollLeft=chipScroll;
        if(focused){const el=controls.querySelector('#mhLibQuery');el?.focus({preventScroll:true});try{el?.setSelectionRange(start,end);}catch(e){}}
    },
    async _libLoad(src,force=false){
        const context=this._libContext(),st=this._libState(src),pid=Storage.getActiveProfileId();
        if(src==='Local'||!this._libConnected(src)||st.loading)return;
        const conn=this._libConn(src),cacheScope=this.trackingCache;
        const alive=()=>this._libContext()===context&&this._libState(src)===st&&this._libConnected(src)&&this.trackingCache===cacheScope;
        st.cacheScope=cacheScope;st.loading=true;st.error=null;
        const update=()=>{if(alive()&&this.currentScreen==='screen-library'&&this.librarySourceTab===src)this.renderLibrary();};
        try{
            if(!st.lists&&!force&&typeof TrackStore!=='undefined'){
                const stored=await TrackStore.getList(src,pid);
                if(!alive())return;
                if(stored){st.lists=TrackStore.expandLists(stored.lists);st.cached=true;update();}
            }
            const lists=await this.fetchTrackingLists(force,src);
            if(!alive())return;
            if(lists){st.lists=lists;const cache=this.trackingCache[src];st.cached=!!(cache?.cached||cache?.cachedOnly);st.fetchedAt=st.cached?0:(cache?.at||0);}
            else st.error='Could not refresh '+src+'.';
        }catch(e){if(alive())st.error='Could not refresh '+src+'.';}
        finally{st.loading=false;st.attemptedAt=Date.now();update();}
    },
    retryLibrary(){const src=this.librarySourceTab;if(src==='Local'){this.renderLibrary();return;}this._libLoad(src,true);this.renderLibrary();},
    renderLibrary(){
        this._libContext();
        const controls=document.getElementById('libraryControls'),grid=document.getElementById('libraryGrid');if(!controls||!grid)return;
        const src=this.librarySourceTab,st=this._libState(src),s=Storage.getSettings();
        let entries=[],saved=[];
        if(src==='Local'){({entries,saved}=this._libLocalRecords());}
        else if(this._libConnected(src)){
            const ram=this.trackingCache[src];
            if(st.cacheScope!==this.trackingCache){st.lists=null;st.error=null;st.attemptedAt=0;st.loading=false;st.cacheScope=this.trackingCache;}
            if(ram?.lists){st.lists=ram.lists;st.cached=!!(ram.cached||ram.cachedOnly);st.fetchedAt=st.cached?0:ram.at;}
            entries=this._libRemoteRecords(st.lists);
            if(!st.loading&&!st.error&&Date.now()-(st.attemptedAt||0)>60000&&(!ram?.at||Date.now()-ram.at>60000||!st.lists))this._libLoad(src);
        }
        this._libRenderControls(controls,src,entries);
        const shown=this._libSortRecords(entries.filter(e=>(st.filter==='ALL'||st.filter===e.status)&&this._libMatches(e.media,st.query)),st.sort);
        const count=controls.querySelector('#mhLibCount');if(count)count.textContent=shown.length+' title'+(shown.length===1?'':'s')+(st.query?' matching search':'');
        if(src!=='Local'&&!this._libConnected(src)){
            const fn=src==='AniList'?'connectAnilistOneClick':src==='Simkl'?'connectSimklOneClick':'connectMalOneClick';
            grid.innerHTML=this._libEmpty(src+' is not connected','Connect your account to view this library.','<button class="mh-lib-primary" onclick="App.'+fn+'()">Connect</button>');return;
        }
        if(src!=='Local'&&!st.lists){grid.innerHTML=st.error?this._libEmpty('Could not load library',st.error,'<button class="mh-lib-primary" onclick="App.retryLibrary()">Retry</button>'):'<div class="mh-lib-empty" role="status">Loading library…</div>';return;}
        const render=rows=>st.view==='list'?'<div class="mh-lib-list">'+rows.map(e=>this._libListCard(e)).join('')+'</div>':'<div class="search-grid mh-lib-grid">'+rows.map(e=>this.libraryCardHTML(e)).join('')+'</div>';
        const savedRows=s.librarySavedEpisodes!==false?saved.filter(e=>this._libMatches(e.media,st.query)):[];
        const missingRows=shown.filter(e=>this._libMissingLocalMeta(e.media));
        const displayRows=shown.filter(e=>!this._libMissingLocalMeta(e.media));
        let html=shown.length?(displayRows.length?render(displayRows):''):this._libEmpty(st.query?'No matching titles':entries.length?'No titles with this status':'Your library is empty',st.query?'Try another title or spelling.':entries.length?'Choose another status to see your collection.':'Add anime to start building your collection.',!st.query&&!entries.length?'<button class="mh-lib-primary" onclick="App.navTo(\'screen-search\')">Explore anime</button>':'');
        if(missingRows.length)html+='<section class="ga-lib-missing-section" aria-label="Records with missing metadata"><h2>Metadata unavailable <span>'+missingRows.length+'</span></h2><p>These library records are retained, but their anime details are missing.</p><div class="mh-lib-list ga-lib-missing-list">'+missingRows.map(e=>this._libListCard(e)).join('')+'</div></section>';
        if(savedRows.length)html+='<h2 class="mh-lib-section">Saved episodes</h2><div class="search-grid mh-lib-grid">'+savedRows.map(e=>'<div class="lib-item">'+(this._libMissingLocalMeta(e.media)?'<div class="poster-card mh-lib-legacy" data-tid="'+this._sid(e.media.id)+'"><div class="poster-art mh-lib-missing-art"><span aria-hidden="true">?</span></div><div class="poster-title">Unknown title</div><div class="mh-lib-meta-note">Metadata unavailable</div></div>':this.posterCardHTML(e.media))+'<div class="lib-prog">'+this.esc(e.eps.map(n=>'EP '+n).join(' · '))+'</div></div>').join('')+'</div>';
        if(grid._mhLibraryHTML!==html||grid._mhLibrarySource!==src||grid.innerHTML===''){grid.innerHTML=html;grid._mhLibraryHTML=html;grid._mhLibrarySource=src;}
        if(src!=='Local')this._kickHydrationRetry?.(src);
    },

});
