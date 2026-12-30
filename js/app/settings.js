// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Settings: sidebar tabs + sub-pages (demerged 2026-10-24) ----------
       No Account/General groups any more: the six former sub-pages
       ARE the sidebar tabs. Sub-pages (integrations,
       services, layout editors) remember their parent tab, so Back
       returns to the tab you came from. */
    openSettingsPage(page, parent) {
        const tabs = ['account', 'appearance', 'tracking', 'layout', 'addons', 'playback', 'data', 'about'];
        if (tabs.includes(page)) {
            this.settingsPage = page;
            this.settingsParent = page;
        } else {
            this.settingsPage = page;
            this.settingsParent = parent || this.settingsParent || 'account';
        }
        /* Mobile: a tapped menu row (or deep link) opens that section. */
        this.mobileSettings = page;
        this._settingsSearchQuery='';this._settingsScrollReset=true;
        this.renderSettings();
        window.scrollTo(0, 0);
    },

    backToSettingsTab() {
        this.settingsPage = this.settingsParent || 'account';
        /* Mobile: back from a sub-page lands on its parent section. */
        this.mobileSettings = this.settingsParent || 'account';
        this._settingsScrollReset=true;
        this.renderSettings();
    },

    /* Mobile: back from a section lands on the Settings menu. */
    closeMobileSettings() {
        this.mobileSettings = null;
        this._settingsSearchQuery='';this._settingsScrollReset=true;
        this.renderSettings();
    },

    renderSettings() {
        const root = document.getElementById('settingsRoot');
        if (!root) return;
        if (!this.settingsPage) this.settingsPage = 'account';
        const oldPanel=root.querySelector('.settings-panel'),scroll=this._settingsScrollReset?0:oldPanel?.scrollTop||0;
        this._settingsScrollReset=false;
        /* Mobile menu: Settings opens on a tappable section list.
           Tapping a row calls openSettingsPage, which sets
           mobileSettings and re-renders into the section view below. */
        if (this._isMobileSettings() && this.mobileSettings == null) {
            root.innerHTML = this.settingsMenuHTML();
            return;
        }
        let panel = '';
        switch (this.settingsPage) {
            case 'account':       panel = this.pageAccountTab(); break;
            case 'tracking':      panel = this.pageTracking(); break;
            case 'appearance':    panel = this.pageAppearance(); break;
            case 'data':          panel = this.pageData(); break;
            case 'episodeslayout': panel = this.pageEpisodesLayout(); break;
            case 'layout':        panel = this.pageLayout(); break;
            case 'homescreen':    panel = this.pageHomescreen(); break;
            case 'posters':       panel = this.pagePosters(); break;
            case 'librarylayout': panel = this.pageLibraryLayout(); break;
            case 'homecw':        panel = this.pageHomeCW(); break;
            case 'addons':        panel = this.pageAddons(); break;
            case 'playback':      panel = this.pagePlayback(); break;
            case 'aniskip':       panel = this.pageAniskip(); break;
            case 'about':         panel = this.pageAbout(); break;
            default:
                panel = this.pageAccountTab();
        }
        if(this._isMobileSettings()){
            root.innerHTML='<div class="settings-panel">'+panel+'</div>';return;
        }
        root.innerHTML='<div class="settings-layout"><aside class="settings-sidebar"><h1 class="settings-side-title">Settings</h1>'+this._mhSettingsSearch()+this._mhSettingsNav(true)+'<div class="settings-footer">'+this.esc(Config.APP_VERSION)+' · Made by Isolated</div></aside><div class="settings-panel">'+panel+'</div></div>';
        const current=root.querySelector('.settings-panel');if(current)current.scrollTop=scroll;
    },
    _mhSettingsCategories(){
        return [
            ['account','Account','Profile and sign-in','user',''],
            ['appearance','Appearance','Theme, glass and navigation','palette','Personalization'],
            ['layout','Layout','Home, posters, Library and episodes','grid','Personalization'],
            ['tracking','Tracking','AniList, MyAnimeList and Simkl','sync','Preferences'],
            ['playback','Playback','Player, audio and subtitles','play','Preferences'],
            ['addons','Add-ons','Existing integrations','puzzle','Preferences'],
            ['data','Data & backup','Import, export and insights','data','System'],
            ['about','About GAnime','Version, credits and diagnostics','info','System']
        ];
    },
    _mhSettingsIcon(name){
        const paths={user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3-7 8-7s8 3 8 7"/>',palette:'<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4c-1-1 0-2 1-2h3a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z"/><path d="M7 10h.01M10 6h.01M15 6h.01M18 10h.01"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',sync:'<path d="M20 7H6l3-3M4 17h14l-3 3M20 7l-3 3M4 17l3-3"/>',play:'<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',puzzle:'<path d="M8 3h8v4h4v8h-4v5H8v-5H4V7h4z"/>',data:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>'};
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||paths.info)+'</svg>';
    },
    _mhSettingsSearch(){
        return '<div class="mh-settings-search">'+this._mhSettingsIcon('search')+'<input type="search" aria-label="Search settings" placeholder="Search settings" value="'+this.esc(this._settingsSearchQuery||'')+'" oninput="App.filterSettingsMenu(this.value)"></div>';
    },
    filterSettingsMenu(q){
        this._settingsSearchQuery=String(q);const n=document.getElementById('mhSettingsNav');if(n)n.innerHTML=this._mhSettingsNavContent(!this._isMobileSettings());
    },
    _mhSettingsNav(sidebar){return '<div id="mhSettingsNav" class="mh-settings-nav">'+this._mhSettingsNavContent(sidebar)+'</div>';},
    _mhSettingsNavContent(sidebar){
        const q=String(this._settingsSearchQuery||'').trim().toLowerCase();
        const items=this._mhSettingsCategories(),subs=[['homescreen','Home','Hero and catalog rows','grid','Layout','layout'],['posters','Posters','Size, spacing and artwork orientation','grid','Layout','layout'],['librarylayout','Library','Grid, progress and status counts','grid','Layout','layout'],['homecw','Continue watching','Cards and progress','grid','Layout','layout'],['episodeslayout','Anime details & episodes','Grid, list, detailed and spoilers','grid','Layout','layout'],['aniskip','AniSkip','Opening and ending','play','Playback','playback']];
        const row=([page,title,desc,icon,group,parent])=>{
            const on=sidebar&&(this.settingsPage===page||this.settingsParent===page);
            return '<button type="button" class="mh-settings-nav-row '+(on?'active':'')+'" '+(on?'aria-current="page"':'')+' onclick="App.openSettingsPage(\''+page+'\''+(parent?',\''+parent+'\'':'')+')"><span class="mh-settings-nav-icon">'+this._mhSettingsIcon(icon)+'</span><span class="mh-settings-nav-text"><b>'+this.esc(title)+'</b>'+(sidebar?'':'<small>'+this.esc(desc)+'</small>')+'</span>'+(sidebar?'':'<span class="setting-chevron">›</span>')+'</button>';
        };
        if(q){const matches=[...items,...subs].filter(x=>[x[1],x[2],x[4]].join(' ').toLowerCase().includes(q));return matches.length?'<div class="mh-settings-nav-group">'+matches.map(row).join('')+'</div>':'<p class="mh-settings-noresults">No matching categories</p>';}
        return ['','Personalization','Preferences','System'].filter(g=>sidebar||g).map(g=>'<div class="mh-settings-nav-section">'+(g?'<div class="mh-settings-section-label">'+g+'</div>':'')+'<div class="mh-settings-nav-group">'+items.filter(x=>x[4]===g).map(row).join('')+'</div></div>').join('');
    },
    settingsMenuHTML(){
        const auth=Storage.getAuthState()||{},profile=Storage.getActiveProfile?.()||{};
        return '<h1 class="mh-settings-title">Settings</h1>'+this._mhSettingsSearch()+'<button type="button" class="mh-settings-account" onclick="App.openSettingsPage(\'account\')"><span class="mh-settings-avatar">'+this._mhSettingsIcon('user')+'</span><span class="mh-settings-nav-text"><b>'+this.esc(profile.name||'Profile')+'</b><small>'+this.esc(auth.isGuest?'Guest · Local storage':auth.email||'Account')+'</small><small class="mh-settings-account-link">'+(auth.isGuest?'Sign in or create account':'Manage account')+'</small></span><span class="setting-chevron">›</span></button>'+this._mhSettingsNav(false)+'<div class="settings-footer">'+this.esc(Config.APP_VERSION)+' · Made by Isolated</div>';
    },

    /* --- row helpers (read current settings each render) ---
       Fix 10 (copy sweep): rows carry NO description text —
       labels stand on their own. The desc argument is accepted
       for call-site compatibility and intentionally not rendered;
       only live values (sInfo) and statuses print under a label. */
    sToggle(key, label, desc) {
        const s = Storage.getSettings();
        return `
            <div class="setting-row">
                <div class="setting-text"><div class="setting-label">${label}</div>${desc&&['amoledBlack','liquidGlassTab','spoilerSafe'].includes(key)?`<div class="setting-desc">${this.esc(desc)}</div>`:''}</div>
                <label class="switch">
                    <input type="checkbox" aria-label="${this.esc(label)}" ${s[key] ? 'checked' : ''} onchange="App.updateSetting('${key}', this.checked)">
                    <span class="switch-track"></span>
                </label>
            </div>`;
    },

    sSelect(key, label, options, desc) {
        const s = Storage.getSettings();
        const opts = options.map(o => `<option value="${o}" ${String(s[key]) === String(o) ? 'selected' : ''}>${o}</option>`).join('');
        return `
            <div class="setting-row">
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <select class="setting-select" aria-label="${this.esc(label)}" onchange="App.updateSetting('${key}', this.value)">${opts}</select>
            </div>`;
    },

    sSlider(key, label, min, max, unit) {
        const s = Storage.getSettings();
        return `
            <div class="setting-row">
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <input type="range" class="setting-range" aria-label="${this.esc(label)}" min="${min}" max="${max}" value="${s[key]}"
                    oninput="App.updateSetting('${key}', parseFloat(this.value)); document.getElementById('sliderVal-${key}').textContent = this.value + '${unit}'">
                <span class="slider-value" id="sliderVal-${key}">${s[key]}${unit}</span>
            </div>`;
    },

    sRow(label, desc, onclick) {
        return `
            <div class="setting-row clickable" onclick="${onclick}">
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <span class="setting-chevron">›</span>
            </div>`;
    },

    sInfo(label, value) {
        return `
            <div class="setting-row">
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <span class="setting-value">${value}</span>
            </div>`;
    },

    /* Mobile Settings breakpoint (matches the <=900px sidebar collapse). */
    _isMobileSettings() {
        return typeof window !== 'undefined' && !!window.matchMedia &&
            window.matchMedia('(max-width: 900px)').matches;
    },

    backHeader(title) {
        const topTabs = ['account', 'appearance', 'tracking', 'layout', 'addons', 'playback', 'data', 'about'];
        /* Mobile section view: tab pages get a back arrow to the menu
           instead of a bare title (desktop keeps the bare title, since
           its sidebar tabs are the navigation). */
        if (topTabs.includes(this.settingsPage) && this._isMobileSettings() && this.mobileSettings != null) {
            return `
            <div class="subpage-header">
                <button class="back-btn" aria-label="Go back" onclick="App.closeMobileSettings()">←</button>
                <h2 class="subpage-title">${title}</h2>
            </div>`;
        }
        if (topTabs.includes(this.settingsPage)) {
            return `<div class="panel-title">${title}</div>`;
        }
        return `
            <div class="subpage-header">
                <button class="back-btn" aria-label="Go back" onclick="App.backToSettingsTab()">←</button>
                <h2 class="subpage-title">${title}</h2>
            </div>`;
    },

    /* --- Account tab (2026-10-24, context-aware 2026-10-25):
       tapping the tab shows the account options DIRECTLY, no drill row.
       (Switch Profile already lives in the top-bar chip.)
       Guest fix: a Guest user has nothing to sign out of, so showing
       "Sign Out" to them was pure confusion. Guests now see their true
       state ("Guest (Local Only)") and a "Sign In / Create Account"
       button that just returns to the gate (signOut() clears the guest
       auth flag and shows the gate — it never wipes profiles/data).
       Signed-in users still see their email + normal Sign Out.
       Reset is a separate, confirmed, destructive action — never
       bundled into Sign Out, so an accidental tap cannot wipe
       addons, library or watch history. --- */
    pageAccountTab() {
        const auth = Storage.getAuthState();
        const isGuest = !!auth.isGuest;
        const status = isGuest ? 'Guest (Local Only)' : (auth.email || 'Signed in');
        /* Phase 2 cloud sync status (2026-10-26): read from the
           last sync record; guests see a plain note instead. */
        let syncBlock = '';
        if (isGuest) {
            syncBlock = `<div class="settings-group">${this.sInfo('Cloud Sync', 'Off — guest mode does not sync. Sign in to sync.')}</div><div style="height:14px"></div>`;
        } else {
            let syncText = 'Never synced yet';
            try {
                const last = (typeof Sync !== 'undefined' && Sync.getLast()) || null;
                if (last) syncText = (last.status === 'synced' ? 'Last synced ' : 'Last sync: ' + last.status + ' — ')
                    + new Date(last.at).toLocaleString() + (last.detail ? ' · ' + last.detail : '');
                else if (Sync && Sync.lastError) syncText = 'Error: ' + Sync.lastError;
            } catch (e) {}
            let sizeLine = '';
            try {
                if (typeof Sync !== 'undefined' && typeof Sync.getPayloadSizeBytes === 'function') {
                    const bytes = Sync.getPayloadSizeBytes();
                    const kb = Math.round(bytes / 1000);
                    const limitKb = 950;
                    let note = '';
                    let style = '';
                    if (bytes >= 950000) {
                        note = ' · Over limit (sync blocked)';
                        style = 'color:#f87171';
                    } else if (bytes >= 750000) {
                        note = ' · Approaching limit';
                        style = 'color:#fbbf24';
                    }
                    sizeLine = this.sInfo('Sync size', `<span${style ? ` style="${style}"` : ''}>${this.esc(kb + ' KB / ' + limitKb + ' KB' + note)}</span>`);
                }
            } catch (e) {}
            syncBlock = `<div class="settings-group">
                ${this.sInfo('Cloud Sync', this.esc(syncText))}
                ${sizeLine}
                <div style="height:10px"></div>
                <button class="btn-white" onclick="App.syncNowManual()">Sync Now</button>
            </div><div style="height:14px"></div>`;
        }
        return `
            ${this.backHeader('Account')}
            <div class="settings-group">
                ${this.sInfo('Status', this.esc(status))}
            </div>
            <div style="height:14px"></div>
            ${syncBlock}
            ${isGuest
                ? `<button class="btn-white" onclick="App.signOut()">Sign In / Create Account</button>`
                : `<button class="btn-white" onclick="App.signOut()">Sign Out</button>`}
            <div style="height:10px"></div>
            ${/* Reset rule (2026-10-26, his ruling): when signed in,
               everything syncs to the cloud by default, so a local
               reset option only confuses — it is hidden entirely.
               Guests have no cloud copy, so for them it stays as
               the only way to clear this device. */
              isGuest
                ? `<div class="section-label mh-settings-danger-label">DEVICE DATA</div><button class="btn-secondary mh-settings-danger" style="color:#f87171; border-color:rgba(248,113,113,0.3)" onclick="App.wipeDeviceData()">Reset All Local Data</button>`
                : ''}`;
    },

    /* Manual Phase 2 sync from Settings → Account. Merges this
       device with the cloud, then refreshes the settings view so
       the new status shows. A pulled profile list appears in the
       profile picker on the next visit to it. */
    async syncNowManual() {
        if (typeof Sync === 'undefined') { alert('Cloud sync is not loaded in this build.'); return; }
        const r = await Sync.syncNow({ manual: true });
        alert(r.message || ('Sync: ' + r.status));
        try { this.renderSettings(); } catch (e) {}
    },

    /* Reset All Local Data — the ONLY wipe in the app, behind a
       confirm(). Deletes every ganime_* localStorage key (profiles,
       settings, addons, watched, library, tracking, caches, auth)
       plus sessionStorage, then reloads to a clean gate. Sign Out
       deliberately does NOT do this. */
    async wipeDeviceData() {
        if (!confirm('Reset all local data on this browser? This will permanently delete your profiles, installed addons, watch history, and local library.')) return;
        /* Stop anything that could push after the reset: outbox
           worker + sync debounce, and block new flushes. */
        try {
            if (typeof Tracker !== 'undefined') {
                Tracker._wiping = true;
                Tracker._clearOutboxTick();
                Tracker._memOutbox.clear();
                Tracker._outboxIds.clear();
                Tracker._outboxCount = 0;
                Tracker._outboxReasons = {};
                Tracker._outboxSnapshot = [];
                Tracker._memProviderState = {};
                Tracker._memPending.clear();
                Tracker._openScope = null;
                Tracker._scopeGen = (Tracker._scopeGen || 0) + 1;
                this._pendingProgress = {};
            }
        } catch (e) {}
        try {
            if (typeof Sync !== 'undefined') {
                if (Sync._pushTimer) { clearTimeout(Sync._pushTimer); Sync._pushTimer = null; }
                Sync._dirty = false;
            }
        } catch (e) {}
        /* IndexedDB TrackStore (lists/titles/outbox/pending) +
           its localStorage fallback rows. */
        try { if (typeof TrackStore !== 'undefined' && TrackStore.clearAll) await TrackStore.clearAll(); } catch (e) {}
        Object.keys(localStorage).forEach(k => {
            if (k.startsWith('ganime_')) localStorage.removeItem(k);
        });
        try { sessionStorage.clear(); } catch (e) {}
        window.location.hash = '';
        window.location.reload();
    },

    /* About & Credits (Fix 8a): structure from the reference
       page, content = GAnime's own credits — the APIs and tech
       it runs on, the design inspiration, and the two partners
       he ruled into the credits (Muse + Gemini). */
    pageAbout() {
        const card = (title, body) => `
            <div class="credit-card">
                <div class="credit-title">${title}</div>
                <div class="credit-body">${body}</div>
            </div>`;
        return `
            ${this.backHeader('About & Credits')}
            <div class="credit-card wide">
                <div class="credit-title">Playback diagnostics</div>
                <div class="credit-body">Local startup, seek and playback records. No media URLs, tokens or titles are included.</div>
                <button class="btn-mini" type="button" onclick="globalThis.ganimeDiagShow?.()">Copy Diagnostics</button>
                <button class="btn-mini" type="button" onclick="this.textContent=globalThis.ganimeDiagClear?.()===true?'Cleared':'Clear failed'">Clear Diagnostics</button>
            </div>
            <p class="text-secondary" style="margin-bottom:16px">A client-side anime web app with zero backend video hosting. All catalogue metadata is retrieved directly via public GraphQL and REST APIs.</p>
            <div class="credit-grid">
                ${card('AniList GraphQL API', 'Provides comprehensive anime metadata, rankings, airing schedules, and cover imagery.')}
                ${card('ani.zip API', 'Cross-database mappings between AniList, MyAnimeList, TVDb, and IMDb IDs.')}
                ${card('AniSkip Service', 'Crowdsourced timestamp intervals for opening (OP) and ending (ED) skip buttons.')}
                ${card('movi-player', 'Modern WebCodecs/WASM playback engine supporting HLS, MPEG-DASH, and direct file playback.')}
                ${card('movi-player by MrUjjwalG', 'Creator of movi-player — the player engine behind GAnime, credited here and in the GitHub About. Without a player, the app would be just a fancy showcase.')} 
                ${card('Built with Muse & Gemini', 'Designed and built by Isolated in a three-way collaboration — Muse (build & verification) and Gemini (analysis & benchmarking).')}
            </div>
            <div class="credit-card wide">
                <div class="credit-title">♥ NuvioWeb Inspiration</div>
                <div class="credit-body">UI and player design inspired by NuvioWeb — modern glass styling, floating control pills, and a sleek dark aesthetic.</div>
            </div>`;
    },

    setCwSource(value) {
        /* BUGFIX (2026-10-24): this used to call saveSettings with
           a PARTIAL object, which replaced the whole settings file
           — wiping accentId (and every other setting) so the theme
           fell back to white on the next load. updateSetting merges
           one key into the saved object instead. */
        Storage.updateSetting('continueWatchingSource', value);
        this.renderSettings();
        this.renderContinueWatching();
    },

    _trackerStatusHTML(providerName, inModal) {
        if (typeof Tracker === 'undefined' || !Tracker.getProviderSummary) return '';
        const sum = Tracker.getProviderSummary(providerName);
        if (!sum) return '';
        const parts = [];
        const now = Date.now();
        const refreshJs = inModal ? 'App.closeModal(); App.renderSettings();' : 'App.renderSettings();';
        if (sum.needsAuth > 0) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${sum.needsAuth} change${sum.needsAuth === 1 ? '' : 's'} waiting — reconnect to send</div>`);
        } else if (sum.providerNeedsAuth && sum.authReason) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${this.esc(sum.authReason)}</div>`);
        }
        if (sum.pausedUntil && sum.pausedUntil > now) {
            const mins = Math.max(1, Math.ceil((sum.pausedUntil - now) / 60000));
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">Paused (${mins}m)${sum.pauseReason ? ' — ' + this.esc(sum.pauseReason.slice(0, 90)) : ''}</div>`);
        }
        if (sum.failedPermanent > 0) {
            (sum.failedItems || []).forEach(x => {
                const label = (x.payload && x.payload.title) || x.titleId;
                parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">Failed: ${this.esc(label)} — ${this.esc((x.lastError || 'Rejected').slice(0, 80))} <button class="btn-mini" onclick="Tracker.dismissOutboxItem(${this.esc(JSON.stringify(x.id))}).then(() => { ${refreshJs} })">Dismiss</button></div>`);
            });
        }
        if (sum.heldMismatch > 0) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${sum.heldMismatch} change${sum.heldMismatch === 1 ? '' : 's'} held from previous account <button class="btn-mini" onclick="Tracker.discardHeldOutbox(${this.esc(JSON.stringify(providerName))}).then(() => { ${refreshJs} })">Discard</button></div>`);
        }
        return parts.join('');
    },

    pageTracking() {
        const s = Storage.getSettings();
        const al = Storage.getAnilistConn();
        const mal = Storage.getMalConn();
        const sk = Storage.getSimklConn();
        const statCard = (name, ok, who, onclick) => `
            <div class="tracker-stat-card">
                <div class="tsc-top"><span class="tsc-name">${name}</span><span class="tsc-dot ${ok ? 'on' : ''}"></span></div>
                <div class="tsc-state">${ok ? this.esc(who || 'Connected') : 'Not configured'}</div>
                ${this._trackerStatusHTML(name, false)}
                <button class="btn-mini" onclick="${onclick}">${ok ? 'Manage' : 'Connect'}</button>
            </div>`;
        const cw = s.continueWatchingSource || 'tracked';
        /* The stat cards ARE the account controls now (2026-10-24):
           the old ACCOUNTS provider cards below duplicated them
           with the old design, so they were removed. Connected
           cards open a Manage modal (Disconnect / Reconnect);
           unconnected ones open the connect flow. */
        return `
            ${this.backHeader('Tracking')}
            <div class="tracker-stat-row">
                ${statCard('AniList', !!(al && al.accessToken), al && al.user ? '@' + al.user.name : '', (al && al.accessToken) ? "App.openTrackerManage('anilist')" : 'App.connectAnilistOneClick()')}
                ${statCard('MyAnimeList', !!(mal && (mal.accessToken || mal.hasList)), mal && mal.user ? '@' + mal.user.name : '', (mal && (mal.accessToken || mal.hasList)) ? "App.openTrackerManage('mal')" : 'App.connectMalOneClick()')}
                ${statCard('Simkl', !!(sk && sk.accessToken), sk && sk.user ? '@' + sk.user.name : '', (sk && sk.accessToken) ? "App.openTrackerManage('simkl')" : 'App.connectSimklOneClick()')}
            </div>
            <div class="section-label">PREFERRED TRACKER</div><div class="settings-group">${this.sSelect('librarySource','Tracker used by Continue Watching',['Auto','AniList','MyAnimeList','Simkl'])}</div><div class="section-label">CONTINUE WATCHING DATA SOURCE</div>
            <div class="cw-source-row">
                <button class="cw-source-card ${cw === 'cloud' ? 'active' : ''}" onclick="App.setCwSource('cloud')">
                    <span class="cw-source-name">GAnime Cloud</span>
                    <span class="cw-source-sub">Cross-device sync store</span>
                </button>
                <button class="cw-source-card ${cw === 'tracked' ? 'active' : ''}" onclick="App.setCwSource('tracked')">
                    <span class="cw-source-name">Tracked Sync</span>
                    <span class="cw-source-sub">AniList / MAL / Simkl</span>
                </button>
            </div>`;
    },

    /* Manage modal for a CONNECTED tracker — this is where
       Disconnect lives now that the old provider cards are gone. */
    openTrackerManage(provider) {
        const conns = {
            anilist: { name: 'AniList', conn: Storage.getAnilistConn() || {}, disc: 'App.anilistDisconnect()', recon: 'App.connectAnilistOneClick()' },
            mal: { name: 'MyAnimeList', conn: Storage.getMalConn() || {}, disc: 'App.malDisconnect()', recon: 'App.connectMalOneClick()' },
            simkl: { name: 'Simkl', conn: Storage.getSimklConn() || {}, disc: 'App.simklDisconnect()', recon: 'App.connectSimklOneClick()' }
        };
        const p = conns[provider];
        if (!p) return;
        const who = p.conn.user ? this.esc(p.conn.user.name) : 'Connected';
        /* Simkl Phase 2: a dead refresh leaves the flag behind,
           so the Settings card says so instead of "sync is live". */
        const syncLine = (provider === 'simkl' && p.conn.needsReconnect) ? 'login expired — reconnect to keep syncing.' : 'sync is live.';
        const statusHtml = this._trackerStatusHTML(p.name, true);
        this.openModal(`
            <h3 class="modal-title">${this.esc(p.name)}</h3>
            <p class="text-secondary">Connected as <b>${who}</b> — ${syncLine}</p>
            ${statusHtml ? `<div style="margin-top:8px">${statusHtml}</div>` : ''}
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:14px">
                ${provider === 'mal' ? `<button class="btn-secondary" onclick="App.closeModal(); App.openMalConnect()">Sync / Update</button>` : ''}
                <button class="btn-secondary" onclick="App.closeModal(); ${p.recon}">Reconnect</button>
                <button class="btn-primary" onclick="App.closeModal(); ${p.disc}">Disconnect</button>
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
            </div>
        `);
    },

    /* Which tracker currently powers Library / Continue Watching. */
    activeTrackerName() {
        const pref = Storage.getSettings().librarySource;
        const al = Storage.getAnilistConn();
        const mal = Storage.getMalConn();
        const simkl = Storage.getSimklConn();
        const alOk = !!(al && al.accessToken);
        const malOk = !!(mal && (mal.accessToken || mal.hasList));
        const skOk = !!(simkl && simkl.accessToken);
        if (pref === 'AniList' && alOk) return 'AniList';
        if (pref === 'MyAnimeList' && malOk) return 'MyAnimeList';
        if (pref === 'Simkl' && skOk) return 'Simkl';
        if (alOk) return 'AniList';
        if (skOk) return 'Simkl';
        if (malOk) return 'MyAnimeList';
        return 'Local';
    },

});
