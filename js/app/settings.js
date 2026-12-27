// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Settings: sidebar tabs + sub-pages (demerged 2026-10-24) ----------
       No Account/General groups any more: the six former sub-pages
       ARE the sidebar tabs. Sub-pages (integrations,
       services, layout editors) remember their parent tab, so Back
       returns to the tab you came from. */
    openSettingsPage(page, parent) {
        const tabs = ['account', 'tracking', 'layout', 'addons', 'playback', 'about'];
        if (tabs.includes(page)) {
            this.settingsPage = page;
            this.settingsParent = page;
        } else {
            this.settingsPage = page;
            this.settingsParent = parent || this.settingsParent || 'account';
        }
        /* Mobile: a tapped menu row (or deep link) opens that section. */
        this.mobileSettings = page;
        this.renderSettings();
        window.scrollTo(0, 0);
    },

    backToSettingsTab() {
        this.settingsPage = this.settingsParent || 'account';
        /* Mobile: back from a sub-page lands on its parent section. */
        this.mobileSettings = this.settingsParent || 'account';
        this.renderSettings();
    },

    /* Mobile: back from a section lands on the Settings menu. */
    closeMobileSettings() {
        this.mobileSettings = null;
        this.renderSettings();
    },

    renderSettings() {
        const root = document.getElementById('settingsRoot');
        if (!root) return;
        if (!this.settingsPage) this.settingsPage = 'account';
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
        const tab = (page, label) => `
            <button class="side-tab ${this.settingsPage === page ? 'active' : ''}" onclick="App.openSettingsPage('${page}')">${label}</button>`;
        /* Mobile section view: panel only, no sidebar — the section's
           own back arrow (see backHeader) returns to the menu. */
        if (this._isMobileSettings() && this.mobileSettings != null) {
            root.innerHTML = `<div class="settings-panel">${panel}</div>`;
            return;
        }
        root.innerHTML = `
            <div class="settings-layout">
                <aside class="settings-sidebar">
                    <div class="settings-side-title">Settings</div>
                    ${tab('account', 'Account')}
                    ${tab('tracking', 'Tracking')}
                    ${tab('layout', 'Layout')}
                    ${tab('addons', 'Addon')}
                    ${tab('playback', 'Playback')}
                    ${tab('about', 'About & Credits')}
                    <div class="settings-footer">Made with ♥ by Isolated<br>${Config.APP_VERSION}</div>
                </aside>
                <div class="settings-panel">${panel}</div>
            </div>`;
    },

    /* Mobile Settings menu (2026-10-27): icon + title + description
       rows, one per section. Tapping a row opens that section. */
    settingsMenuHTML() {
        const ico = (inner) => `<span class="settings-menu-ico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg></span>`;
        const row = (page, icon, title, desc) => `
            <div class="settings-menu-row" onclick="App.openSettingsPage('${page}')">
                ${ico(icon)}
                <span class="settings-menu-text"><b>${title}</b><span>${desc}</span></span>
            </div>`;
        return `
            <div class="panel-title">Settings</div>
            <div class="settings-menu-card">
                ${row('account', '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', 'Account', 'Profile, sign in, cloud sync')}
                ${row('tracking', '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>', 'Tracking', 'AniList, MyAnimeList, Simkl')}
                ${row('layout', '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>', 'Layout', 'Theme, hero, rails, detail pages')}
                ${row('addons', '<path d="M8 3h8v4h4v8h-4v4H8v-4H4V7h4z"/>', 'Addon', 'Install and manage addons')}
                ${row('playback', '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/>', 'Playback', 'Player, subtitles, and auto-play')}
                ${row('about', '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>', 'About & Credits', 'Version, credits, and links')}
            </div>
            <div class="settings-footer">Made with ♥ by Isolated<br>${Config.APP_VERSION}</div>`;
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
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <label class="switch">
                    <input type="checkbox" ${s[key] ? 'checked' : ''} onchange="App.updateSetting('${key}', this.checked)">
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
                <select class="setting-select" onchange="App.updateSetting('${key}', this.value)">${opts}</select>
            </div>`;
    },

    sSlider(key, label, min, max, unit) {
        const s = Storage.getSettings();
        return `
            <div class="setting-row">
                <div class="setting-text"><div class="setting-label">${label}</div></div>
                <input type="range" class="setting-range" min="${min}" max="${max}" value="${s[key]}"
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
        const topTabs = ['account', 'tracking', 'layout', 'addons', 'playback', 'about'];
        /* Mobile section view: tab pages get a back arrow to the menu
           instead of a bare title (desktop keeps the bare title, since
           its sidebar tabs are the navigation). */
        if (topTabs.includes(this.settingsPage) && this._isMobileSettings() && this.mobileSettings != null) {
            return `
            <div class="subpage-header">
                <button class="back-btn" onclick="App.closeMobileSettings()">←</button>
                <h2 class="subpage-title">${title}</h2>
            </div>`;
        }
        if (topTabs.includes(this.settingsPage)) {
            return `<div class="panel-title">${title}</div>`;
        }
        return `
            <div class="subpage-header">
                <button class="back-btn" onclick="App.backToSettingsTab()">←</button>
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
            syncBlock = `<div class="settings-group">
                ${this.sInfo('Cloud Sync', this.esc(syncText))}
                <div style="height:10px"></div>
                <button class="btn-white" onclick="App.syncNowManual()">Sync Now</button>
            </div><div style="height:14px"></div>`;
        }
        return `
            ${this.backHeader('Account')}
            <div class="settings-group">
                ${this.sInfo('Status', status)}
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
                ? `<button class="btn-secondary" style="color:#f87171; border-color:rgba(248,113,113,0.3)" onclick="App.wipeDeviceData()">Reset All Local Data</button>`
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

    pageTracking() {
        const s = Storage.getSettings();
        const al = Storage.getAnilistConn();
        const mal = Storage.getMalConn();
        const sk = Storage.getSimklConn();
        const statCard = (name, ok, who, onclick) => `
            <div class="tracker-stat-card">
                <div class="tsc-top"><span class="tsc-name">${name}</span><span class="tsc-dot ${ok ? 'on' : ''}"></span></div>
                <div class="tsc-state">${ok ? this.esc(who || 'Connected') : 'Not configured'}</div>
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
        this.openModal(`
            <h3 class="modal-title">${this.esc(p.name)}</h3>
            <p class="text-secondary">Connected as <b>${who}</b> — ${syncLine}</p>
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
