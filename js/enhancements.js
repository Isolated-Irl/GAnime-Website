// ============================================================
// GAnime — enhancements.js (Phases 1–5 Integration Layer)
// Seamlessly upgrades GAnime across Mobile, iOS/iPadOS, and Desktop
// without altering existing sync/OAuth/TrackStore/Outbox logic:
//
// Phase 1: Styled toasts/modals, WCAG contrast, settings descriptions,
//          hidden toggles exposed, JSON backup, Diagnostics, XSS fixes
// Phase 2: Hero swipe + crossfade + prev/next + trailer autoplay,
//          Dynamic artwork background tint, Glass UI intensity levels,
//          Custom background URL, Custom UI font, Catalog underline,
//          Continue Watching +1 Ep & card toggles, Quick Search (Ctrl+K / /),
//          Scroll position preservation, Random Anime Picker
// Phase 3: AniList Relations (Watch Order), Recommendations + View All,
//          Characters & Voice Actors (JP/EN), Staff, Score Distribution,
//          Tags with spoiler blur, Inline 1–10 Rating, Delete from AniList,
//          Episode Navigator (search, jump, sort, progress, spoiler-safe),
//          Library search + counts + airing badges + +1 Ep,
//          Calendar My List toggle + .ics export + local timezone,
//          Profile Taste DNA / Insights, AniList Airing Notifications bell
// Phase 4: Smart Streams (sort, filter chips, Pinned sources, Last Used,
//          Play Best, preferred audio boost, external player picker,
//          Addon Speed Test)
// ============================================================
const GAnimePlus = {
    _heroTouchX: null,
    _epSort: 'asc',
    _epQuery: '',
    _spoilerReveal: false,
    _vaLang: 'JP',
    _libQuery: '',
    _scrollCache: {},
    _pinnedSourcesKey: 'ganime_pinned_sources',
    _lastUsedKey: 'ganime_last_used_streams',
    _streamSort: 'best',
    _streamFilters: new Set(),
    _notifications: [],
    _settingsQuery: '',
    _trailerTimer: null,
    _bgTintUrl: '',

    /* ---------- Storage Helpers ---------- */
    _readJson(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch (e) { return fallback; }
    },
    _writeJson(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    },
    _pinnedSources() { return this._readJson(this._pinnedSourcesKey, []); },
    togglePinSource(name) {
        if (!name) return;
        const list = this._pinnedSources();
        const idx = list.indexOf(name);
        if (idx >= 0) { list.splice(idx, 1); UI.toast(`Unpinned "${name}"`, 'info'); }
        else { list.push(name); UI.toast(`Pinned "${name}" to top`, 'success'); }
        this._writeJson(this._pinnedSourcesKey, list);
        if (typeof App !== 'undefined' && App.renderStreams) App.renderStreams();
    },
    _lastUsedMap() { return this._readJson(this._lastUsedKey, {}); },
    recordLastUsed(titleId, streamKey, label) {
        if (!titleId || !streamKey) return;
        const map = this._lastUsedMap();
        map[titleId] = { key: streamKey, label: label || '', at: Date.now() };
        // Keep last 120 titles
        const keys = Object.keys(map);
        if (keys.length > 120) {
            keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0)).slice(0, 20).forEach(k => delete map[k]);
        }
        this._writeJson(this._lastUsedKey, map);
    },

    /* ---------- Dynamic Background Tint ---------- */
    async updateDynamicBg(imgUrl, hue) {
        const s = Storage.getSettings();
        const layer = this._ensureBgLayer();
        if (!s.dynamicBackgroundColor) {
            layer.style.background = '';
            document.body.classList.remove('has-dynamic-bg');
            this._bgTintUrl = '';
            return;
        }
        const target = imgUrl || '';
        if (target && target === this._bgTintUrl) return;
        this._bgTintUrl = target;
        const color = await UI.extractDominantColor(target, hue || 210);
        if(this._bgTintUrl!==target||!Storage.getSettings().dynamicBackgroundColor)return;
        document.documentElement.style.setProperty('--ga-dyn-color', color);
        document.body.classList.add('has-dynamic-bg');
    },

    _ensureBgLayer() {
        let el = document.getElementById('gaBgLayer');
        if (!el) {
            el = document.createElement('div');
            el.id = 'gaBgLayer';
            el.className = 'ga-bg-layer';
            el.setAttribute('aria-hidden', 'true');
            document.body.prepend(el);
        }
        return el;
    },

    /* ---------- Apply Custom Appearance (Glass Levels, Bg, Font, Accent) ---------- */
    applyExtendedTheme() {
        const s = Storage.getSettings();
        const preset = Config.ACCENT_PRESETS.find(p => p.id === s.accentId) || Config.ACCENT_PRESETS[0];
        // WCAG-safe dynamic contrast on every preset
        const onAccent = UI.bestOnAccent(preset.color);
        document.documentElement.style.setProperty('--on-accent', onAccent);

        // Glass UI intensity levels
        const gl = s.liquidGlassTab===false?'off':(s.glassLevel||'balanced');
        document.body.classList.remove('glass-off', 'glass-dark', 'glass-balanced', 'glass-vivid');
        document.body.classList.add(`glass-${gl}`);

        // Catalog accent underline
        document.body.classList.toggle('catalog-underline', !!s.catalogAccentUnderline);

        // Custom app background image
        const bgLayer = this._ensureBgLayer();
        const customUrl = (s.customBgUrl || '').trim();
        if (customUrl && /^https?:\/\//i.test(customUrl)) {
            bgLayer.style.setProperty('--ga-custom-bg', `url("${customUrl.replace(/"/g, '%22')}")`);
            document.body.classList.add('has-custom-bg');
        } else {
            bgLayer.style.removeProperty('--ga-custom-bg');
            document.body.classList.remove('has-custom-bg');
        }

        // UI Font preset
        const fontMap = {
            'Default': '',
            'System': 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            'Rounded': 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif',
            'Mono': 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace'
        };
        const chosenFont = s.uiFontPreset || 'Default';
        if (fontMap[chosenFont]) {
            document.documentElement.style.setProperty('--ga-ui-font', fontMap[chosenFont]);
        } else if (!document.fonts || !Array.from(document.fonts).some(f => f.family === 'GAnimeCustomUI')) {
            document.documentElement.style.removeProperty('--ga-ui-font');
        }

        // Dynamic BG reset if turned off
        if (!s.dynamicBackgroundColor) {
            document.body.classList.remove('has-dynamic-bg');
        }

        // Subtitle live CSS update
        if (typeof PlayerPlus !== 'undefined') PlayerPlus.applySubtitleCSS();
    },

    /* ---------- Top Bar Enhancements (Quick Search, Random, Notifications) ---------- */
    enhanceTopBar() {
        const right = document.querySelector('#topBar .tb-right');
        if (!right || document.getElementById('gaTopTools')) return;
        const tools = document.createElement('div');
        tools.id = 'gaTopTools';
        tools.className = 'ga-top-tools';
        tools.innerHTML = `
            <button type="button" class="ga-icon-btn" id="gaBtnQuickSearch" title="Quick Search (/ or Ctrl+K)" aria-label="Quick search">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>
            </button>
            <button type="button" class="ga-icon-btn" id="gaBtnRandom" title="Random Anime Picker" aria-label="Pick a random anime" aria-haspopup="dialog" aria-expanded="false" aria-controls="mhRandomPopover">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>
            </button>
            <button type="button" class="ga-icon-btn" id="gaBtnNotif" title="Airing Notifications" aria-label="Airing notifications">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
                <span class="ga-notif-dot hidden" id="gaNotifDot"></span>
            </button>`;
        right.prepend(tools);
        tools.querySelector('#gaBtnQuickSearch').addEventListener('click', () => this.openCommandPalette());
        tools.querySelector('#gaBtnRandom').addEventListener('click', () => this.openRandomPicker());
        tools.querySelector('#gaBtnNotif').addEventListener('click', () => this.openNotifications());
        // Soft background notification check if AniList connected
        setTimeout(() => this.refreshNotificationsBadge(), 4500);
    },

    /* ---------- Quick Search Command Palette (/ or Ctrl+K) ---------- */
    openCommandPalette() {
        let el = document.getElementById('gaCmdPalette');
        if (!el) {
            el = document.createElement('div');
            el.id = 'gaCmdPalette';
            el.className = 'ga-cmd-backdrop';
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.innerHTML = `
                <div class="ga-cmd-card">
                    <div class="ga-cmd-head">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>
                        <input id="gaCmdInput" type="search" placeholder="Jump to anime, screen, or action…" autocomplete="off" aria-label="Quick search">
                        <kbd class="ga-kbd">Esc</kbd>
                    </div>
                    <div class="ga-cmd-list" id="gaCmdList"></div>
                </div>`;
            document.body.appendChild(el);
            el.addEventListener('click', (ev) => { if (ev.target === el) el.classList.add('hidden'); });
            el.querySelector('#gaCmdInput').addEventListener('input', (ev) => this._renderCmdList(ev.target.value));
            el.querySelector('#gaCmdInput').addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape') { ev.preventDefault(); el.classList.add('hidden'); }
                else if (ev.key === 'Enter') {
                    const first = el.querySelector('.ga-cmd-item');
                    if (first) first.click();
                }
            });
        }
        el.classList.remove('hidden');
        const inp = el.querySelector('#gaCmdInput');
        inp.value = '';
        this._renderCmdList('');
        setTimeout(() => inp.focus(), 30);
    },

    _renderCmdList(q) {
        const list = document.getElementById('gaCmdList');
        if (!list) return;
        const needle = (q || '').trim().toLowerCase();
        const actions = [
            { label: 'Home', hint: 'Screen', run: () => App.navTo('screen-home') },
            { label: 'Search & Filters', hint: 'Screen', run: () => App.navTo('screen-search') },
            { label: 'Weekly Calendar', hint: 'Screen', run: () => App.navTo('screen-calendar') },
            { label: 'Library', hint: 'Screen', run: () => App.navTo('screen-library') },
            { label: 'Profile Insights (Taste DNA)', hint: 'Stats', run: () => this.openInsightsModal() },
            { label: 'Random Anime Picker', hint: 'Tool', run: () => this.openRandomPicker() },
            { label: 'Settings', hint: 'Screen', run: () => App.navTo('screen-profile') },
            { label: 'Export Backup (.json)', hint: 'Backup', run: () => UI.exportBackup() },
            { label: 'Keyboard Shortcuts', hint: 'Help', run: () => PlayerPlus.openShortcuts() }
        ].filter(a => !needle || a.label.toLowerCase().includes(needle) || a.hint.toLowerCase().includes(needle));

        const cached = Object.values((typeof App !== 'undefined' && App.titleCache) || {})
            .filter(t => t && t.title && (!needle || t.title.toLowerCase().includes(needle) || (t.titleRomaji || '').toLowerCase().includes(needle)))
            .slice(0, needle ? 10 : 5);

        const close = () => { const c = document.getElementById('gaCmdPalette'); if (c) c.classList.add('hidden'); };
        list.innerHTML = '';

        if (cached.length) {
            const h = document.createElement('div');
            h.className = 'ga-cmd-group';
            h.textContent = needle ? 'ANIME MATCHES' : 'RECENT / CACHED ANIME';
            list.appendChild(h);
            cached.forEach(t => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ga-cmd-item';
                btn.innerHTML = `<span class="ga-cmd-main">${UI.esc(t.title)}</span><span class="ga-cmd-hint">${UI.esc(t.year || '')} · ★ ${UI.esc(t.score || '—')}</span>`;
                btn.addEventListener('click', () => { close(); App.openDetails(t.id); });
                list.appendChild(btn);
            });
        }
        if (actions.length) {
            const h = document.createElement('div');
            h.className = 'ga-cmd-group';
            h.textContent = 'QUICK ACTIONS';
            list.appendChild(h);
            actions.forEach(a => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ga-cmd-item';
                btn.innerHTML = `<span class="ga-cmd-main">${UI.esc(a.label)}</span><span class="ga-cmd-hint">${UI.esc(a.hint)}</span>`;
                btn.addEventListener('click', () => { close(); a.run(); });
                list.appendChild(btn);
            });
        }
        if (needle) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ga-cmd-item';
            btn.innerHTML = `<span class="ga-cmd-main">Search AniList for "${UI.esc(q)}"</span><span class="ga-cmd-hint">Enter ↵</span>`;
            btn.addEventListener('click', () => {
                close();
                App.navTo('screen-search');
                setTimeout(() => {
                    const sb = document.querySelector('#searchBar input[type="search"], #searchBar input');
                    if (sb) { sb.value = q; App.onSearchInput(q); }
                }, 80);
            });
            list.appendChild(btn);
        }
    },

    /* ---------- Random Anime Picker ---------- */
    randomAnimePool(){
        const eligible=t=>t&&typeof t.title==='string'&&t.id!=null&&t.poster&&!t.isAdult&&!(t.genres||[]).some(g=>/^(hentai|ecchi)$/i.test(String(g)))&&!['NOT_YET_RELEASED','CANCELLED','HIATUS'].includes(String(t.status||'').toUpperCase().replace(/ /g,'_'))&&!(Number(t.year)>new Date().getFullYear());
        const unique=list=>[...new Map(list.filter(eligible).map(t=>[String(t.id),t])).values()];
        const tracked=(App.trackingLists?.PLANNING?.entries||[]).map(e=>e.media).filter(Boolean).map(t=>typeof t.title==='string'?t:App.titleCache?.[t.id]).filter(Boolean);
        const local=Object.entries(Storage.getLocalLibrary?.()||{}).filter(([id,e])=>e?.status==='Plan to Watch').map(([id])=>App.titleCache?.[id]);
        const planned=unique([...tracked,...local]);
        if(planned.length)return {items:planned,label:'From your Plan to Watch list'};
        const rails=(App.liveRails||[]).filter(r=>['Trending Now','Popular This Season','All Time Popular'].includes(r.title)).flatMap(r=>r.items||[]);
        const items=unique(rails.length?rails:Object.values(App.titleCache||{}));
        return {items,label:rails.length?'From Trending & Popular':'From your loaded anime catalog'};
    },

    closeRandomPicker(restoreFocus=true){
        const state=this._randomPopover;
        if(!state)return;
        this._randomPopover=null;
        state.wrap.remove();
        document.removeEventListener('keydown',state.keys,true);
        window.removeEventListener('resize',state.position);
        window.removeEventListener('scroll',state.position,true);
        window.visualViewport?.removeEventListener('resize',state.position);
        window.visualViewport?.removeEventListener('scroll',state.position);
        state.anchor?.setAttribute('aria-expanded','false');
        if(restoreFocus&&state.anchor?.isConnected)state.anchor.focus({preventScroll:true});
    },

    openRandomPicker(){
        if(this._randomPopover){this.closeRandomPicker();return;}
        const {items,label}=this.randomAnimePool();
        if(!items.length){UI.toast('No released anime available yet. Try again after the catalog loads.','info');return;}
        App.tbClose?.();
        const anchor=document.getElementById('gaBtnRandom');
        const wrap=document.createElement('div');
        wrap.id='mhRandomPopover';wrap.className='mh-random-overlay';
        wrap.innerHTML='<section class="mh-random-panel" role="dialog" aria-modal="true" aria-labelledby="mhRandomTitle" tabindex="-1"></section>';
        document.body.appendChild(wrap);
        const panel=wrap.firstElementChild;
        let picked=null;
        const choose=()=>{const others=items.filter(t=>String(t.id)!==String(picked?.id));const pool=others.length?others:items;return pool[Math.floor(Math.random()*pool.length)];};
        const position=()=>{
            if(!wrap.isConnected)return;
            const vw=window.visualViewport?.width||window.innerWidth,vh=window.visualViewport?.height||window.innerHeight;
            const rect=anchor?.getBoundingClientRect();
            const top=Math.max(12,Math.min(rect&&rect.bottom>0?rect.bottom+12:16,Math.max(12,vh-200)));
            const width=Math.min(420,vw-24);
            const right=rect?Math.max(12,Math.min(vw-rect.right,vw-width-12)):12;
            panel.style.width=width+'px';panel.style.top=top+'px';panel.style.right=right+'px';panel.style.maxHeight=Math.max(120,vh-top-12)+'px';
        };
        const keys=e=>{
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.closeRandomPicker();return;}
            if(e.key!=='Tab')return;
            const buttons=[...panel.querySelectorAll('button:not([disabled])')],first=buttons[0],last=buttons[buttons.length-1];
            if(e.shiftKey&&(document.activeElement===first||!panel.contains(document.activeElement))){e.preventDefault();last?.focus();}
            else if(!e.shiftKey&&(document.activeElement===last||!panel.contains(document.activeElement))){e.preventDefault();first?.focus();}
        };
        this._randomPopover={wrap,anchor,position,keys};
        const draw=(item,focusSpin=false)=>{
            picked=item;
            const image=App._safeImgUrl(item.cover||item.posterXL||item.poster);
            const meta=[Number(item.score)>0?'★ '+item.score:'',item.type,item.year&&item.year!=='—'?item.year:''].filter(Boolean);
            const syn=String(item.synopsis||'').trim();
            panel.innerHTML=`
                <header class="mh-random-header"><div><h3 id="mhRandomTitle">Random anime</h3><p>${UI.esc(label)} · ${items.length} titles</p></div><button type="button" class="mh-random-close" aria-label="Close random anime"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
                <div class="mh-random-art" aria-live="polite">
                    ${image?`<img src="${UI.esc(image)}" alt="" onerror="this.remove()">`:''}
                    <div class="mh-random-shade"></div><div class="mh-random-caption"><h4>${UI.esc(item.title)}</h4>${meta.length?`<p>${meta.map(x=>UI.esc(String(x))).join(' · ')}</p>`:''}</div>
                </div>
                ${syn?`<p class="mh-random-syn">${UI.esc(syn)}</p>`:''}
                <div class="mh-random-actions"><button type="button" class="mh-random-spin" ${items.length<2?'disabled':''}>${App.npIcon('shuffle')}<span>Shuffle again</span></button><button type="button" class="mh-random-details">View details</button></div>`;
            panel.querySelector('.mh-random-close').onclick=()=>this.closeRandomPicker();
            panel.querySelector('.mh-random-spin').onclick=()=>draw(choose(),true);
            panel.querySelector('.mh-random-details').onclick=()=>{const id=picked.id;this.closeRandomPicker(false);App.openDetails(id);};
            position();
            (focusSpin?panel.querySelector('.mh-random-spin'):panel.querySelector('.mh-random-close'))?.focus({preventScroll:true});
        };
        wrap.addEventListener('click',e=>{if(e.target===wrap)this.closeRandomPicker();});
        document.addEventListener('keydown',keys,true);
        window.addEventListener('resize',position);
        window.addEventListener('scroll',position,true);
        window.visualViewport?.addEventListener('resize',position);
        window.visualViewport?.addEventListener('scroll',position);
        anchor?.setAttribute('aria-expanded','true');
        draw(choose());
    },

    /* ---------- AniList Airing Notifications ---------- */
    async refreshNotificationsBadge() {
        const dot = document.getElementById('gaNotifDot');
        if (!dot) return;
        try {
            const conn = Storage.getAnilistConn && Storage.getAnilistConn();
            if (!conn || !conn.accessToken) { dot.classList.add('hidden'); return; }
            const list = await AniListExtra.fetchNotifications(conn.accessToken);
            this._notifications = list || [];
            const seenAt = Number(localStorage.getItem('ganime_notif_seen_at') || 0);
            const hasNew = this._notifications.some(n => n.createdAt > seenAt);
            dot.classList.toggle('hidden', !hasNew);
        } catch (e) {}
    },

    async openNotifications() {
        const conn = Storage.getAnilistConn && Storage.getAnilistConn();
        if (!conn || !conn.accessToken) {
            UI.toast('Connect AniList in Settings → Tracking to get airing notifications.', 'info');
            return;
        }
        const list = this._notifications.length ? this._notifications : await AniListExtra.fetchNotifications(conn.accessToken);
        this._notifications = list || [];
        try { localStorage.setItem('ganime_notif_seen_at', String(Date.now())); } catch (e) {}
        const dot = document.getElementById('gaNotifDot');
        if (dot) dot.classList.add('hidden');
        const { wrap, close } = UI._customModal(`
            <h3 class="modal-title">Airing Notifications</h3>
            <div class="ga-notif-list">
                ${list.length ? list.map(n => `
                    <button type="button" class="ga-notif-row" data-aid="${UI.esc(n.animeId)}">
                        ${n.poster ? `<img src="${UI.esc(n.poster)}" alt="">` : '<div class="ga-notif-ph"></div>'}
                        <div class="ga-notif-txt">
                            <strong>${UI.esc(n.title)}</strong>
                            <span>Episode ${UI.esc(n.episode)} aired · ${new Date(n.createdAt).toLocaleDateString()}</span>
                        </div>
                    </button>`).join('') : '<p class="text-secondary">No recent airing notifications yet.</p>'}
            </div>
            <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-close">Close</button></div>`);
        wrap.querySelectorAll('.ga-notif-row').forEach(btn => {
            btn.addEventListener('click', () => { close(); App.openDetails(btn.dataset.aid); });
        });
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- Profile Insights / Taste DNA Modal ---------- */
    openInsightsModal() {
        const d = AniListExtra.computeInsights();
        const maxGenre = Math.max(1, ...d.topGenres.map(g => g[1]));
        const maxScore = Math.max(1, ...Object.values(d.scoreBuckets));
        const { wrap, close } = UI._customModal(`
            <h3 class="modal-title">Taste DNA & Insights</h3>
            <p class="text-secondary ga-dialog-msg">Source: ${UI.esc(d.source)}</p>
            <div class="ga-kpi-grid">
                <div class="ga-kpi"><strong>${d.totalAnime}</strong><span>Anime</span></div>
                <div class="ga-kpi"><strong>${d.totalEpisodes}</strong><span>Episodes</span></div>
                <div class="ga-kpi"><strong>${d.days}d</strong><span>${d.hours}h watched</span></div>
                <div class="ga-kpi"><strong>${d.avgScore}</strong><span>Avg Score</span></div>
            </div>
            <div class="ga-stat-sec">
                <div class="section-label">STATUS SPLIT</div>
                <div class="ga-pill-stats">
                    <span>Watching: <b>${d.watching}</b></span>
                    <span>Completed: <b>${d.completed}</b> (${d.completionRate}%)</span>
                    <span>Planning: <b>${d.planning}</b></span>
                </div>
            </div>
            ${d.topGenres.length ? `<div class="ga-stat-sec">
                <div class="section-label">TOP GENRES</div>
                ${d.topGenres.map(([name, cnt]) => `<div class="ga-bar-row"><span>${UI.esc(name)}</span><div class="ga-bar-track"><div class="ga-bar-fill" style="width:${Math.round(cnt / maxGenre * 100)}%"></div></div><b>${cnt}</b></div>`).join('')}
            </div>` : ''}
            ${Object.values(d.scoreBuckets).some(v => v > 0) ? `<div class="ga-stat-sec">
                <div class="section-label">SCORE DISTRIBUTION</div>
                <div class="ga-score-cols">${Object.entries(d.scoreBuckets).map(([sc, cnt]) => `
                    <div class="ga-sc-col"><div class="ga-sc-bar" style="height:${Math.max(4, Math.round(cnt / maxScore * 58))}px" title="${cnt} titles"></div><span>${sc}</span></div>`).join('')}
                </div>
            </div>` : ''}
            ${d.topStudios.length ? `<div class="ga-stat-sec">
                <div class="section-label">TOP STUDIOS</div>
                <div class="ga-studio-chips">${d.topStudios.map(([s, c]) => `<span class="hchip">${UI.esc(s)} · ${c}</span>`).join('')}</div>
            </div>` : ''}
            <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-close">Close</button></div>`);
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- Addon Speed & Health Tester ---------- */
    async testAddons() {
        const addons = (Storage.getAddons && Storage.getAddons()) || [];
        if (!addons.length) { UI.toast('No addons installed yet.', 'warn'); return; }
        const { wrap, close } = UI._customModal(`
            <h3 class="modal-title">Addon Health Check</h3>
            <p class="text-secondary ga-dialog-msg">Testing response speed against each addon manifest…</p>
            <div id="gaAddonResults" class="ga-info-grid">${addons.map(a => `<div class="ga-info-row"><span>${UI.esc(a.name)}</span><strong>Checking…</strong></div>`).join('')}</div>
            <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-close">Close</button></div>`);
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
        const out = wrap.querySelector('#gaAddonResults');
        const rows = await Promise.all(addons.map(async (a) => {
            const t0 = performance.now();
            try {
                const res = await fetch(a.manifestUrl, { signal: AbortSignal.timeout(7000) });
                const ms = Math.round(performance.now() - t0);
                return { name: a.name, ok: res.ok, label: res.ok ? `✓ ${ms} ms` : `HTTP ${res.status}` };
            } catch (e) {
                return { name: a.name, ok: false, label: '✕ Timeout / Error' };
            }
        }));
        if (out) {
            out.innerHTML = rows.map(r => `<div class="ga-info-row"><span>${UI.esc(r.name)}</span><strong style="color:${r.ok ? '#4ade80' : '#f87171'}">${UI.esc(r.label)}</strong></div>`).join('');
        }
    },

    /* ---------- Patch App Methods Safely ---------- */
    installPatches() {
        if (typeof App === 'undefined' || App._gaPlusInstalled) return;
        App._gaPlusInstalled = true;

        // 1) Wrap applyTheme so WCAG contrast, Glass levels, custom bg, fonts always apply
        const origApplyTheme = App.applyTheme.bind(App);
        App.applyTheme = () => {
            origApplyTheme();
            this.applyExtendedTheme();
        };

        // 2) Escape openComingSoon safely
        App.openComingSoon = (name) => {
            App.openModal(`
                <h3 class="modal-title">${UI.esc(name)}</h3>
                <p class="text-secondary">This feature is planned for a future update.</p>
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
            `);
        };

        // 3) Replace native dialogs in syncNowManual & removeAddon
        App.syncNowManual = async () => {
            if (typeof Sync === 'undefined') { UI.toast('Cloud sync is not loaded in this build.', 'warn'); return; }
            UI.toast('Syncing with cloud…', 'info', { duration: 1800 });
            const r = await Sync.syncNow({ manual: true });
            UI.toast(r.message || ('Sync: ' + r.status), r.status === 'error' ? 'error' : 'success');
            try { App.renderSettings(); } catch (e) {}
        };

        const origRemoveAddon = App.removeAddon.bind(App);
        App.removeAddon = async (uid) => {
            const list = Storage.getAddons() || [];
            const cur = list.find(a => a.uid === uid);
            if (!cur) return;
            const ok = await UI.confirm({
                title: 'Remove addon?',
                message: `Remove "${cur.name}" from this profile?`,
                confirmText: 'Remove',
                danger: true
            });
            if (!ok) return;
            const next = list.filter(a => a.uid !== uid);
            Storage.saveAddons(next);
            UI.toast(`Removed ${cur.name}`, 'info');
            App.renderSettings();
        };

        // 4) Restore concise 1-line descriptions on Settings rows for clarity
        App.sToggle = (key, label, desc) => {
            const s = Storage.getSettings();
            return `
                <div class="setting-row">
                    <div class="setting-text">
                        <div class="setting-label">${UI.esc(label)}</div>
                        ${desc ? `<div class="setting-desc">${UI.esc(desc)}</div>` : ''}
                    </div>
                    <label class="switch">
                        <input type="checkbox" ${s[key] ? 'checked' : ''} onchange="App.updateSetting('${UI.esc(key)}', this.checked)" aria-label="${UI.esc(label)}">
                        <span class="switch-track"></span>
                    </label>
                </div>`;
        };
        App.sSelect = (key, label, options, desc) => {
            const s = Storage.getSettings();
            const opts = options.map(o => `<option value="${UI.esc(o)}" ${String(s[key]) === String(o) ? 'selected' : ''}>${UI.esc(o)}</option>`).join('');
            return `
                <div class="setting-row">
                    <div class="setting-text">
                        <div class="setting-label">${UI.esc(label)}</div>
                        ${desc ? `<div class="setting-desc">${UI.esc(desc)}</div>` : ''}
                    </div>
                    <select class="setting-select" aria-label="${UI.esc(label)}" onchange="App.updateSetting('${UI.esc(key)}', this.value)">${opts}</select>
                </div>`;
        };
        App.sSlider = (key, label, min, max, unit, desc) => {
            const s = Storage.getSettings();
            const val = s[key] != null ? s[key] : min;
            return `
                <div class="setting-row">
                    <div class="setting-text">
                        <div class="setting-label">${UI.esc(label)}</div>
                        ${desc ? `<div class="setting-desc">${UI.esc(desc)}</div>` : ''}
                    </div>
                    <input type="range" class="setting-range" min="${min}" max="${max}" value="${val}" aria-label="${UI.esc(label)}"
                        oninput="App.updateSetting('${UI.esc(key)}', parseFloat(this.value)); document.getElementById('sliderVal-${UI.esc(key)}').textContent = this.value + '${UI.esc(unit)}'">
                    <span class="slider-value" id="sliderVal-${UI.esc(key)}">${val}${UI.esc(unit)}</span>
                </div>`;
        };

        // 5) Preserve scroll positions across screens
        const origNavTo = App.navTo.bind(App);
        App.navTo = (screenId) => {
            if (App.currentScreen) this._scrollCache[App.currentScreen] = window.scrollY;
            origNavTo(screenId);
            const y = this._scrollCache[screenId] || 0;
            if (screenId !== 'screen-details' && screenId !== 'screen-streams') {
                setTimeout(() => window.scrollTo({ top: y, behavior: 'instant' }), 0);
            }
        };

        // 6) Enhance Hero Carousel (safe escaping, swipe, arrows, aria, smooth fade, trailer preview, dynamic BG)
        const origRenderHero = App.renderHero.bind(App);
        App.renderHero = () => {
            clearTimeout(this._trailerTimer);
            origRenderHero();
            const box = document.getElementById('homeHero');
            if (!box || !App.heroList || !App.heroList.length) return;
            const hero = box.querySelector('.hero');
            if (!hero) return;
            const t = App.heroList[App.heroIndex] || App.heroList[0];
            // Ensure hero My List label is escaped
            const myListBtn = hero.querySelector('.btn-mylist');
            if (myListBtn) {
                const le = Storage.getLocalEntry(t.id);
                myListBtn.textContent = (le && le.status) ? '✓ ' + le.status : '+ My List';
            }
            // Add aria-labels to carousel dots
            hero.querySelectorAll('.hero-dot').forEach((d, idx) => {
                d.setAttribute('aria-label', `Show featured anime ${idx + 1} of ${App.heroList.length}`);
                d.setAttribute('aria-current', idx === App.heroIndex ? 'true' : 'false');
            });
            // Prev / Next arrows for desktop/iPad
            if (App.heroList.length > 1 && !hero.querySelector('.ga-hero-nav')) {
                const prev = document.createElement('button');
                prev.type = 'button';
                prev.className = 'ga-hero-nav prev';
                prev.setAttribute('aria-label', 'Previous featured anime');
                prev.textContent = '‹';
                prev.onclick = (e) => { e.stopPropagation(); App.heroGo((App.heroIndex - 1 + App.heroList.length) % App.heroList.length); };
                const next = document.createElement('button');
                next.type = 'button';
                next.className = 'ga-hero-nav next';
                next.setAttribute('aria-label', 'Next featured anime');
                next.textContent = '›';
                next.onclick = (e) => { e.stopPropagation(); App.heroGo((App.heroIndex + 1) % App.heroList.length); };
                hero.append(prev, next);
            }
            // Touch swipe left/right
            hero.addEventListener('touchstart', (e) => {
                this._heroTouchX = e.target.closest?.('.hero-genres,.hero-actions,.hero-dots')?null:(e.touches?.[0]?.clientX??null);this._heroTouchY=e.touches?.[0]?.clientY??null;
            }, { passive: true });
            hero.addEventListener('touchend', (e) => {
                if (this._heroTouchX == null) return;
                const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : this._heroTouchX;
                const dx = endX - this._heroTouchX;
                this._heroTouchX = null;
                if (Math.abs(dx) > 55 && Math.abs(dx)>Math.abs((e.changedTouches?.[0]?.clientY??this._heroTouchY)-this._heroTouchY)*1.5 && App.heroList.length > 1) {
                    App.heroGo(dx < 0 ? (App.heroIndex + 1) % App.heroList.length : (App.heroIndex - 1 + App.heroList.length) % App.heroList.length);
                }
            }, { passive: true });

            // Dynamic background color tint
            this.updateDynamicBg(t.poster || t.cover, t.hue);

            // Hero trailer autoplay (optional setting)
            clearTimeout(this._trailerTimer);
            const settings = Storage.getSettings();
            if (settings.heroTrailerAutoplay && t.trailerId && App.currentScreen === 'screen-home') {
                const delayMap = { 'Instant': 400, '2s': 2000, '4s': 4000, '6s': 6000 };
                const delay = delayMap[settings.heroTrailerDelay] || 2000;
                this._trailerTimer = setTimeout(() => {
                    if (App.currentScreen !== 'screen-home'||document.hidden||document.getElementById('appViewport')?.classList.contains('hidden')) return;
                    if (box.querySelector('.hero')!==hero) return;
                    const mute = settings.heroTrailerSound ? 0 : 1;
                    const iframe = document.createElement('iframe');
                    iframe.className = 'ga-hero-trailer';
                    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.trailerId)}?autoplay=1&mute=${mute}&controls=0&loop=1&playlist=${encodeURIComponent(t.trailerId)}&rel=0&modestbranding=1`;
                    iframe.allow = 'autoplay; encrypted-media';
                    iframe.setAttribute('title', t.title + ' trailer');
                    hero.prepend(iframe);
                    if (App.heroTimer) { clearInterval(App.heroTimer); App.heroTimer = null; }
                }, delay);
            }
        };

        // 7) Enhance Continue Watching (+1 Ep quick button & card clutter toggles)
        const origRenderCW = App.renderContinueWatching.bind(App);
        App.renderContinueWatching = () => {
            origRenderCW();
            const cw = document.getElementById('homeContinueWatching');
            if (!cw) return;
            const s = Storage.getSettings();
            cw.classList.toggle('cw-hide-title', s.cwShowTitle === false);
            cw.classList.toggle('cw-hide-sub', s.cwShowBadge === false);
            // Add quick +1 Ep button on each card
            cw.querySelectorAll('.cw-card').forEach(card => {
                const onclick = card.getAttribute('onclick') || '';
                const m = /openStreams\('([^']+)',\s*(\d+)\)/.exec(onclick);
                if (!m || card.querySelector('.ga-cw-plus')) return;
                const tid = m[1];
                const epNum = Number(m[2]);
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ga-cw-plus';
                btn.title = `Mark Ep ${epNum} watched`;
                btn.setAttribute('aria-label', `Mark episode ${epNum} watched`);
                btn.textContent = '+1';
                btn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    if (App.markWatchedEp(tid, epNum)) {
                        UI.toast(`Marked Ep ${epNum} watched`, 'success');
                        App.renderContinueWatching();
                    }
                });
                const art = card.querySelector('.cw-art');
                if (art) art.appendChild(btn);
            });
        };

        // 8) Enhance Details Page (Dynamic BG, Inline 1–10 Rating, Airing Countdown, Relations, Characters/VAs, Staff, More Like This, Score Chart, Tags, Episode Navigator)
        const origRenderDetails = App.renderDetails.bind(App);
        App.renderDetails = () => {
            origRenderDetails();
            const box = document.getElementById('screen-details');
            if (!box || !App.currentTitleId) return;
            const t = App.titleById(App.currentTitleId);
            if (!t || t.isPlaceholder) return;

            this.updateDynamicBg(t.poster || t.cover, t.hue);

            // Inject Spoiler-Safe mode class
            box.classList.toggle('ga-spoiler-safe', !!Storage.getSettings().spoilerSafe && !this._spoilerReveal);

            // Next Airing Countdown badge
            const chips = box.querySelector('.hero-chips');
            if (chips && t.nextRelease && !chips.querySelector('.ga-air-chip')) {
                const ms = new Date(t.nextRelease).getTime() - Date.now();
                if (ms > 0) {
                    const days = Math.floor(ms / 86400000);
                    const hrs = Math.floor((ms % 86400000) / 3600000);
                    const chip = document.createElement('span');
                    chip.className = 'hchip ga-air-chip';
                    chip.textContent = `◷ Ep ${t.nextEp || '?'} in ${days > 0 ? days + 'd ' : ''}${hrs}h`;
                    chips.appendChild(chip);
                }
            }

            // Inject Episode Navigator bar above episodes if episode bar exists
            const epWrap = box.querySelector('.ep-barwrap');
            if (epWrap && !box.querySelector('.ga-ep-nav')) {
                const nav = document.createElement('div');
                nav.className = 'ga-ep-nav';
                nav.innerHTML = `
                    <input type="search" class="app-input ga-ep-search" placeholder="Search or jump to episode #…" value="${UI.esc(this._epQuery)}" aria-label="Search episodes">
                    <select class="setting-select ga-ep-sort" aria-label="Sort episodes">
                        <option value="asc" ${this._epSort === 'asc' ? 'selected' : ''}>1 → Last</option>
                        <option value="desc" ${this._epSort === 'desc' ? 'selected' : ''}>Last → 1</option>
                        <option value="unwatched" ${this._epSort === 'unwatched' ? 'selected' : ''}>Unwatched first</option>
                    </select>
                    <button type="button" class="ftab ga-spoiler-btn" title="Toggle spoiler blur">${Storage.getSettings().spoilerSafe && !this._spoilerReveal ? '👁 Show spoilers' : '🙈 Spoilers'}</button>`;
                epWrap.after(nav);
                const applyEpFilter = () => {
                    const q = this._epQuery.trim().toLowerCase();
                    const container = box.querySelector('.ep-big-strip, .ep-pic-grid');
                    if (!container) return;
                    const items = Array.from(container.children);
                    items.forEach(el => {
                        const txt = el.textContent.toLowerCase();
                        el.style.display = (!q || txt.includes(q)) ? '' : 'none';
                    });
                    const getNum = (el) => {
                        const m = /(?:EP|S1E)\s*(\d+)/i.exec(el.textContent);
                        return m ? Number(m[1]) : 0;
                    };
                    if (this._epSort === 'desc') items.sort((a, b) => getNum(b) - getNum(a));
                    else if (this._epSort === 'unwatched') {
                        items.sort((a, b) => {
                            const aw = a.querySelector('.ep-eye.on') ? 1 : 0;
                            const bw = b.querySelector('.ep-eye.on') ? 1 : 0;
                            return aw - bw || getNum(a) - getNum(b);
                        });
                    } else {
                        items.sort((a, b) => getNum(a) - getNum(b));
                    }
                    items.forEach(el => container.appendChild(el));
                };
                nav.querySelector('.ga-ep-search').addEventListener('input', (e) => {
                    this._epQuery = e.target.value;
                    applyEpFilter();
                });
                nav.querySelector('.ga-ep-sort').addEventListener('change', (e) => {
                    this._epSort = e.target.value;
                    applyEpFilter();
                });
                nav.querySelector('.ga-spoiler-btn').addEventListener('click', () => {
                    this._spoilerReveal = !this._spoilerReveal;
                    box.classList.toggle('ga-spoiler-safe', !!Storage.getSettings().spoilerSafe && !this._spoilerReveal);
                    nav.querySelector('.ga-spoiler-btn').textContent = (Storage.getSettings().spoilerSafe && !this._spoilerReveal) ? '👁 Show spoilers' : '🙈 Spoilers';
                });
                applyEpFilter();
            }

            // Inject Quick Rate + AniList Extras container
            const pad = box.querySelector('.screen-pad');
            if (pad && !pad.querySelector('#gaDetailsExtras')) {
                const extras = document.createElement('div');
                extras.id = 'gaDetailsExtras';
                extras.className = 'ga-details-extras';
                pad.appendChild(extras);
                this._loadAndRenderDetailsExtras(t, extras);
            }
        };

        // 9) Enhance Library (Search box + status counts + +1 Ep)
        const origRenderLibrary = App.renderLibrary.bind(App);
        App.renderLibrary = () => {
            origRenderLibrary();
            const controls = document.getElementById('libraryControls');
            const grid = document.getElementById('libraryGrid');
            if (!controls || !grid) return;
            if (!controls.querySelector('.ga-lib-search-row')) {
                const row = document.createElement('div');
                row.className = 'ga-lib-search-row';
                row.innerHTML = `<input type="search" class="app-input" placeholder="Search your library…" value="${UI.esc(this._libQuery)}" aria-label="Search library">
                    <button type="button" class="ftab" id="gaLibInsights">✦ Taste DNA</button>`;
                controls.appendChild(row);
                const applyLibSearch = () => {
                    const q = this._libQuery.trim().toLowerCase();
                    grid.querySelectorAll('.poster-card, .lib-card, .cw-card').forEach(el => {
                        el.style.display = (!q || el.textContent.toLowerCase().includes(q)) ? '' : 'none';
                    });
                };
                row.querySelector('input').addEventListener('input', (e) => {
                    this._libQuery = e.target.value;
                    applyLibSearch();
                });
                row.querySelector('#gaLibInsights').addEventListener('click', () => this.openInsightsModal());
                if (this._libQuery) applyLibSearch();
            }
        };

        // 10) Enhance Calendar (.ics Export + Timezone chip)
        const origRenderCalendar = App.renderCalendar.bind(App);
        App.renderCalendar = () => {
            origRenderCalendar();
            const root = document.getElementById('calendarRoot');
            if (!root || root.querySelector('.ga-cal-extras')) return;
            const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'Local time'; } })();
            const bar = document.createElement('div');
            bar.className = 'ga-cal-extras';
            bar.innerHTML = `<span class="hchip">🌐 ${UI.esc(tz)}</span>
                <button type="button" class="ftab" id="gaCalExportIcs">📅 Export .ics</button>`;
            root.prepend(bar);
            bar.querySelector('#gaCalExportIcs').addEventListener('click', () => {
                const snap = (App._readCalendarSnapshot && App._readCalendarSnapshot()) || {};
                const list = snap.schedules || snap.entries || App._calEntries || [];
                AniListExtra.exportCalendarICS(list);
            });
        };

        // 11) Enhance Streams (Smart Sort, Filter Chips, Pinned Sources, Last Used, Play Best, External Picker)
        const origRenderStreams = App.renderStreams.bind(App);
        App.renderStreams = () => {
            origRenderStreams();
            const box = document.getElementById('screen-streams');
            const st = App.streamsState;
            if (!box || !st) return;
            const tools = box.querySelector('.streams-head-tools');
            if (tools && !tools.querySelector('#gaPlayBestBtn')) {
                const best = document.createElement('button');
                best.type = 'button';
                best.id = 'gaPlayBestBtn';
                best.className = 'btn-primary btn-xs';
                best.textContent = '⚡ Play Best';
                best.onclick = () => {
                    const idx = (st.flat || []).findIndex(x => x && x.stream && App.isStreamSupported(x.stream));
                    if (idx >= 0) App.playStreamAt(idx);
                    else UI.toast('No browser-ready stream found — try External Player.', 'warn');
                };
                tools.prepend(best);
            }
            const listEl = document.getElementById('streamList');
            if (listEl && !box.querySelector('.ga-stream-smartbar')) {
                const smart = document.createElement('div');
                smart.className = 'ga-stream-smartbar';
                const chips = ['4K', '1080p', '720p', 'AAC', 'HEVC', 'Sub', 'Dub', 'Multi'];
                smart.innerHTML = `
                    <select class="setting-select ga-stream-sort" aria-label="Sort streams">
                        <option value="best" ${this._streamSort === 'best' ? 'selected' : ''}>Best match</option>
                        <option value="quality" ${this._streamSort === 'quality' ? 'selected' : ''}>Highest quality</option>
                        <option value="smallest" ${this._streamSort === 'smallest' ? 'selected' : ''}>Smallest file</option>
                        <option value="largest" ${this._streamSort === 'largest' ? 'selected' : ''}>Largest file</option>
                    </select>
                    <div class="ga-filter-chips">${chips.map(c => `<button type="button" class="ftab ${this._streamFilters.has(c) ? 'active' : ''}" data-sf="${c}">${c}</button>`).join('')}</div>`;
                listEl.before(smart);
                const applySmart = () => {
                    const pinned = this._pinnedSources();
                    // Sort groups with pinned addons first
                    const groupEls = Array.from(listEl.querySelectorAll('.stream-group'));
                    groupEls.forEach(gEl => {
                        const head = gEl.querySelector('.stream-group-head');
                        const nameSpan = head && head.querySelector('span');
                        const gName = nameSpan ? nameSpan.textContent.trim() : '';
                        if (head && !head.querySelector('.ga-pin-btn') && gName) {
                            const pb = document.createElement('button');
                            pb.type = 'button';
                            pb.className = `ga-pin-btn ${pinned.includes(gName) ? 'on' : ''}`;
                            pb.title = pinned.includes(gName) ? 'Unpin source' : 'Pin source to top';
                            pb.textContent = pinned.includes(gName) ? '📌 Pinned' : 'Pin';
                            pb.onclick = (e) => { e.stopPropagation(); this.togglePinSource(gName); };
                            head.appendChild(pb);
                        }
                        // Apply chip filters
                        gEl.querySelectorAll('.stream-card').forEach(card => {
                            const txt = card.textContent.toLowerCase();
                            let ok = true;
                            this._streamFilters.forEach(f => {
                                const fl = f.toLowerCase();
                                if (fl === '4k') ok = ok && /4k|2160/.test(txt);
                                else if (fl === 'multi') ok = ok && /multi|dual/.test(txt);
                                else if (fl === 'aac') ok = ok && /aac|opus|subsplease|erai-raws/.test(txt);
                                else ok = ok && txt.includes(fl);
                            });
                            card.style.display = ok ? '' : 'none';
                        });
                        // Sort cards inside group
                        const cards = Array.from(gEl.querySelectorAll('.stream-card'));
                        const resOf = (c) => /4k|2160/i.test(c.textContent) ? 2160 : /1080/i.test(c.textContent) ? 1080 : /720/i.test(c.textContent) ? 720 : /480/i.test(c.textContent) ? 480 : 0;
                        const sizeOf = (c) => {
                            const m = /([\d.]+)\s*(GB|MB|KB)/i.exec(c.textContent);
                            if (!m) return 0;
                            return parseFloat(m[1]) * (m[2].toUpperCase() === 'GB' ? 1024 : m[2].toUpperCase() === 'MB' ? 1 : 0.001);
                        };
                        if (this._streamSort === 'quality') cards.sort((a, b) => resOf(b) - resOf(a));
                        else if (this._streamSort === 'smallest') cards.sort((a, b) => (sizeOf(a) || 999999) - (sizeOf(b) || 999999));
                        else if (this._streamSort === 'largest') cards.sort((a, b) => sizeOf(b) - sizeOf(a));
                        cards.forEach(c => gEl.appendChild(c));
                    });
                    groupEls.sort((a, b) => {
                        const an = ((a.querySelector('.stream-group-head span') || {}).textContent || '').trim();
                        const bn = ((b.querySelector('.stream-group-head span') || {}).textContent || '').trim();
                        return (pinned.includes(bn) ? 1 : 0) - (pinned.includes(an) ? 1 : 0);
                    }).forEach(g => listEl.appendChild(g));

                    // Mark last used stream card + add External Player pill
                    const last = this._lastUsedMap()[st.titleId];
                    listEl.querySelectorAll('.stream-card').forEach((card, idx) => {
                        const rec = st.flat && st.flat[idx];
                        if (last && rec && rec.stream && App._streamKey(rec.stream) === last.key && !card.querySelector('.ga-last-badge')) {
                            const badges = card.querySelector('.stream-badges');
                            if (badges) badges.insertAdjacentHTML('afterbegin', '<span class="stream-badge ga-last-badge">★ Last used</span>');
                        }
                        const side = card.querySelector('.sc-side-actions');
                        if (side && rec && rec.stream && rec.stream.url && !side.querySelector('.ga-sc-ext')) {
                            const eb = document.createElement('button');
                            eb.type = 'button';
                            eb.className = 'btn-mini sc-copy-btn ga-sc-ext';
                            eb.textContent = 'Apps';
                            eb.title = 'Open in Infuse / Outplayer / VLC / MPV';
                            eb.onclick = (ev) => { ev.stopPropagation(); PlayerPlus.openExternalPicker(rec.stream.url); };
                            side.appendChild(eb);
                        }
                    });
                };
                smart.querySelector('.ga-stream-sort').addEventListener('change', (e) => {
                    this._streamSort = e.target.value;
                    applySmart();
                });
                smart.querySelectorAll('[data-sf]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const f = btn.dataset.sf;
                        if (this._streamFilters.has(f)) this._streamFilters.delete(f);
                        else this._streamFilters.add(f);
                        btn.classList.toggle('active');
                        applySmart();
                    });
                });
                applySmart();
            }
        };

        // Record last used stream whenever played
        const origPlayStreamAt = App.playStreamAt.bind(App);
        App.playStreamAt = (idx) => {
            const st = App.streamsState;
            if (st && st.flat && st.flat[idx] && st.flat[idx].stream) {
                this.recordLastUsed(st.titleId, App._streamKey(st.flat[idx].stream), st.flat[idx].addon && st.flat[idx].addon.name);
            }
            return origPlayStreamAt(idx);
        };

        // 12) Enhance Settings pages (Layout, Playback, Account, Addons, About)
        const origPageLayout = App.pageLayout.bind(App);
        App.pageLayout = () => origPageLayout() + `
            <div class="section-label">APPEARANCE & POLISH</div>
            <div class="settings-group">
                ${App.sToggle('accentGradient', 'Accent Gradient', 'Subtle gradient sheen on primary buttons and active accents.')}
                ${App.sToggle('dynamicBackgroundColor', 'Dynamic Background Tint', 'Tints Home and Details with colors pulled from anime artwork.')}
                ${App.sSelect('glassLevel', 'Glass UI Style', ['off', 'dark', 'balanced', 'vivid'], 'Frosted glass intensity on navigation, sheets, and cards.')}
                ${App.sToggle('catalogAccentUnderline', 'Catalog Accent Underline', 'Shows an accent bar beneath Home row headings.')}
                ${App.sSelect('uiFontPreset', 'Interface Font', ['Default', 'System', 'Rounded', 'Mono'], 'Choose a built-in font family for the whole interface.')}
                <div class="setting-row">
                    <div class="setting-text"><div class="setting-label">Custom Interface Font</div><div class="setting-desc">Import a local .ttf, .otf, or .woff2 font file.</div></div>
                    <div style="display:flex; gap:8px">
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.importCustomFont('ui')">Import</button>
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.removeCustomFont('ui')">Reset</button>
                    </div>
                </div>
                <div class="setting-row">
                    <div class="setting-text"><div class="setting-label">Custom Background URL</div><div class="setting-desc">Optional https:// image URL behind screens.</div></div>
                    <input type="url" class="app-input ga-inline-inp" placeholder="https://…" value="${UI.esc(Storage.getSettings().customBgUrl || '')}" onchange="App.updateSetting('customBgUrl', this.value.trim())">
                </div>
            </div>
            <div class="section-label">HERO & CONTINUE WATCHING</div>
            <div class="settings-group">
                ${App.sToggle('heroTrailerAutoplay', 'Hero Trailer Autoplay', 'Plays YouTube trailers inside the Home hero carousel.')}
                ${App.sToggle('heroTrailerSound', 'Start Trailer With Sound', 'Off keeps hero trailers muted by default.')}
                ${App.sSelect('heroTrailerDelay', 'Trailer Start Delay', ['Instant', '2s', '4s', '6s'], 'Wait time before trailer starts playing.')}
                ${App.sToggle('cwShowTitle', 'Show Title on Continue Watching', 'Hide title text for ultra-clean artwork cards.')}
                ${App.sToggle('cwShowBadge', 'Show Status Text on Continue Watching', 'Hide episode/time subtitle under cards.')}
                ${App.sToggle('spoilerSafe', 'Spoiler-Safe Mode', 'Blur unwatched episode art, synopses, and spoiler tags.')}
            </div>`;

        const origPagePlayback = App.pagePlayback.bind(App);
        App.pagePlayback = () => origPagePlayback() + `
            <div class="section-label">ADVANCED PLAYER & AUDIO</div>
            <div class="settings-group">
                ${App.sToggle('loadingOverlay', 'Show Loading Overlay', 'Display spinner and status while stream buffers.')}
                ${App.sToggle('doubleTapSeek', 'Double-Tap to Seek', 'Double-tap left/right side on phone or iPad to jump.')}
                ${App.sSlider('watchedThreshold', 'Watched Threshold', 80, 99, '%', 'Percentage watched before auto-marking complete.')}
                ${App.sSelect('nightMode', 'Night Mode (Dialogue Boost)', ['Off', 'Light', 'Medium', 'Strong'], 'Compresses loud scenes and boosts quiet dialogue.')}
                ${App.sSlider('volumeBoost', 'Volume Boost', 100, 200, '%', 'Software boost above 100% via Web Audio.')}
                ${App.sToggle('autoNextEp', 'Auto-Play Next Episode', 'Shows a 10s Up Next countdown near the end.')}
            </div>
            <div class="section-label">SUBTITLE POLISH</div>
            <div class="settings-group">
                ${App.sToggle('subtitleBold', 'Bold Subtitles', 'Heavier weight for easier reading.')}
                ${App.sToggle('subtitleShadow', 'Subtitle Shadow', 'Adds soft drop shadow behind text.')}
                ${App.sToggle('subtitleOutlineBlur', 'Soft Outline Blur', 'Softens subtitle border glow on bright scenes.')}
                ${App.sToggle('subtitleBgPerLine', 'Background Per Line', 'Shows translucent box behind subtitle lines.')}
                ${App.sSlider('subtitleOffset', 'Subtitle Bottom Offset', 0, 120, 'px', 'Adjust vertical height of captions.')}
                <div class="setting-row">
                    <div class="setting-text"><div class="setting-label">Custom Subtitle Font</div><div class="setting-desc">Import a .ttf, .otf, or .woff2 font for captions.</div></div>
                    <div style="display:flex; gap:8px">
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.importCustomFont('sub')">Import</button>
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.removeCustomFont('sub')">Reset</button>
                    </div>
                </div>
            </div>`;

        const origPageAccount = App.pageAccountTab.bind(App);
        App.pageAccountTab = () => origPageAccount() + `
            <div style="height:18px"></div>
            <div class="section-label">INSIGHTS & BACKUP</div>
            <div class="settings-group">
                <div class="setting-row clickable" onclick="GAnimePlus.openInsightsModal()">
                    <div class="setting-text"><div class="setting-label">Taste DNA & Insights</div><div class="setting-desc">Total watch time, genres, studios, and score chart.</div></div>
                    <span class="setting-chevron">›</span>
                </div>
                <div class="setting-row clickable" onclick="UI.exportBackup()">
                    <div class="setting-text"><div class="setting-label">Export Backup (.json)</div><div class="setting-desc">Save profiles, settings, history, and addons locally.</div></div>
                    <span class="setting-chevron">›</span>
                </div>
                <div class="setting-row clickable" onclick="UI.importBackup()">
                    <div class="setting-text"><div class="setting-label">Import Backup (.json)</div><div class="setting-desc">Restore a previously exported GAnime backup.</div></div>
                    <span class="setting-chevron">›</span>
                </div>
                <div class="setting-row clickable" onclick="UI.promptInstall()">
                    <div class="setting-text"><div class="setting-label">Install GAnime App</div><div class="setting-desc">Add to Home Screen on iPad, iPhone, Android, or PC.</div></div>
                    <span class="setting-chevron">›</span>
                </div>
            </div>`;

        const origPageAddons = App.pageAddons.bind(App);
        App.pageAddons = () => origPageAddons() + `
            <div style="height:14px"></div>
            <button type="button" class="btn-secondary" onclick="GAnimePlus.testAddons()">⚡ Test Addon Speed & Health</button>`;

        const origPageAbout = App.pageAbout.bind(App);
        App.pageAbout = () => {
            const d = UI.getDiagnostics();
            return origPageAbout() + `
                <div class="section-label" style="margin-top:20px">DIAGNOSTICS & TOOLS</div>
                <div class="settings-group">
                    ${App.sInfo('Platform', UI.esc(d.platform + (d.standalone ? ' (PWA)' : ' (Browser)')))}
                    ${App.sInfo('Viewport', UI.esc(d.viewport))}
                    ${App.sInfo('Local Storage', `${d.storageKB} KB (${d.storageKeys} keys)`)}
                    ${App.sInfo('Picture-in-Picture', d.pipSupported ? 'Supported' : 'Unavailable')}
                    ${App.sInfo('MediaSession', d.mediaSessionSupported ? 'Supported' : 'Unavailable')}
                    <div class="setting-row">
                        <div class="setting-text"><div class="setting-label">Debug Logging</div><div class="setting-desc">Print internal logs to browser console.</div></div>
                        <label class="switch">
                            <input type="checkbox" ${d.debugLogs ? 'checked' : ''} onchange="UI.log.setDebug(this.checked); UI.toast('Debug logging ' + (this.checked ? 'enabled' : 'disabled'), 'info')">
                            <span class="switch-track"></span>
                        </label>
                    </div>
                    <div class="setting-row clickable" onclick="UI.copyText(JSON.stringify(UI.getDiagnostics(), null, 2), 'Diagnostics copied')">
                        <div class="setting-text"><div class="setting-label">Copy Diagnostic Report</div><div class="setting-desc">Useful when reporting bugs.</div></div>
                        <span class="setting-chevron">›</span>
                    </div>
                    <div class="setting-row clickable" onclick="PlayerPlus.openShortcuts()">
                        <div class="setting-text"><div class="setting-label">Keyboard Shortcuts</div><div class="setting-desc">View player & navigation hotkeys.</div></div>
                        <span class="setting-chevron">›</span>
                    </div>
                </div>`;
        };
    },

    /* ---------- Render Rich AniList Extras on Details Page ---------- */
    async _loadAndRenderDetailsExtras(t, mount) {
        if (!t.anilistId || typeof AniListExtra === 'undefined') return;
        mount.innerHTML = `<div class="ga-extras-loading">Loading relations, characters & recommendations…</div>`;
        const extra = await AniListExtra.fetchExtras(t.anilistId);
        if (!extra || App.currentTitleId !== t.id || !document.body.contains(mount)) {
            if (!extra && mount) mount.innerHTML = '';
            return;
        }
        // Cache recommendations into titleCache so clicking opens instantly
        if (extra.recommendations && extra.recommendations.length && App.cacheTitles) {
            App.cacheTitles(extra.recommendations);
        }
        const localEntry = Storage.getLocalEntry(t.id) || {};
        const myScore = Number(localEntry.score) || 0;
        const maxScoreAmt = Math.max(1, ...(extra.scoreDistribution || []).map(x => x.amount || 0));

        mount.innerHTML = `
            <div class="ga-rate-bar">
                <span class="ga-rate-lbl">Quick Rate:</span>
                <div class="ga-rate-nums">${[1,2,3,4,5,6,7,8,9,10].map(n => `<button type="button" class="ga-rate-btn ${myScore === n ? 'on' : ''}" data-sc="${n}">${n}</button>`).join('')}</div>
                ${extra.siteUrl ? `<a class="btn-secondary btn-xs ga-al-link" href="${UI.esc(extra.siteUrl)}" target="_blank" rel="noopener">AniList ↗</a>` : ''}
            </div>

            <div class="ga-meta-strip">
                ${extra.source ? `<span class="hchip">Source: ${UI.esc(extra.source)}</span>` : ''}
                ${extra.popularity ? `<span class="hchip">Popularity: #${Number(extra.popularity).toLocaleString()}</span>` : ''}
                ${extra.favourites ? `<span class="hchip">♥ ${Number(extra.favourites).toLocaleString()}</span>` : ''}
                ${extra.meanScore ? `<span class="hchip">Mean: ${(extra.meanScore / 10).toFixed(1)}</span>` : ''}
            </div>

            ${extra.relations.length ? `
                <div class="ga-ex-sec">
                    <div class="section-label">RELATIONS & WATCH ORDER</div>
                    <div class="ga-h-scroll">
                        ${extra.relations.map(r => `
                            <button type="button" class="ga-rel-card" data-oid="${UI.esc(r.id)}">
                                ${r.poster ? `<img loading="lazy" decoding="async" src="${UI.esc(r.poster)}" alt="">` : '<div class="ga-rel-ph"></div>'}
                                <div class="ga-rel-info">
                                    <span class="ga-rel-type">${UI.esc(r.relationType)}</span>
                                    <strong>${UI.esc(r.title)}</strong>
                                    <span class="ga-rel-meta">${UI.esc(r.format)}${r.year ? ' · ' + r.year : ''}${r.eps ? ' · ' + r.eps + ' ep' : ''}</span>
                                </div>
                            </button>`).join('')}
                    </div>
                </div>` : ''}

            ${extra.characters.length ? `
                <div class="ga-ex-sec">
                    <div class="ga-sec-head">
                        <div class="section-label">CHARACTERS & VOICE ACTORS</div>
                        <button type="button" class="ftab btn-xs" id="gaVaToggle">${this._vaLang === 'JP' ? 'VA: Japanese' : 'VA: English'}</button>
                    </div>
                    <div class="ga-h-scroll">
                        ${extra.characters.map(c => {
                            const va = this._vaLang === 'EN' ? (c.vaEN || c.vaJP) : (c.vaJP || c.vaEN);
                            return `<div class="ga-char-card">
                                ${c.image ? `<img loading="lazy" decoding="async" src="${UI.esc(c.image)}" alt="${UI.esc(c.name)}">` : '<div class="ga-char-ph"></div>'}
                                <div class="ga-char-body">
                                    <strong>${UI.esc(c.name)}</strong>
                                    <span>${UI.esc(c.role)}</span>
                                    ${va ? `<em class="ga-va-name">${UI.esc(va.name)}</em>` : ''}
                                </div>
                            </div>`;
                        }).join('')}
                    </div>
                </div>` : ''}

            ${extra.staff.length ? `
                <div class="ga-ex-sec">
                    <div class="section-label">STAFF</div>
                    <div class="ga-studio-chips">${extra.staff.map(st => `<span class="hchip"><strong>${UI.esc(st.name)}</strong> · ${UI.esc(st.role)}</span>`).join('')}</div>
                </div>` : ''}

            ${extra.scoreDistribution.length ? `
                <div class="ga-ex-sec">
                    <div class="section-label">COMMUNITY SCORE DISTRIBUTION</div>
                    <div class="ga-score-cols wide">${extra.scoreDistribution.map(sd => `
                        <div class="ga-sc-col"><div class="ga-sc-bar" style="height:${Math.max(4, Math.round((sd.amount || 0) / maxScoreAmt * 64))}px" title="${sd.amount} users"></div><span>${sd.score}</span></div>`).join('')}
                    </div>
                </div>` : ''}

            ${extra.tags.length ? `
                <div class="ga-ex-sec">
                    <div class="section-label">TAGS</div>
                    <div class="ga-studio-chips">
                        ${extra.tags.map(tg => `<span class="hchip ${tg.spoiler ? 'ga-tag-spoiler' : ''}" ${tg.spoiler ? 'title="Tap to reveal spoiler tag"' : ''}>${UI.esc(tg.name)} · ${tg.rank}%</span>`).join('')}
                    </div>
                </div>` : ''}

            ${extra.recommendations.length ? `
                <div class="ga-ex-sec">
                    <div class="ga-sec-head">
                        <div class="section-label">MORE LIKE THIS</div>
                        <button type="button" class="viewall-link" id="gaRecViewAll">View All (${extra.recommendations.length}) ›</button>
                    </div>
                    <div class="ga-h-scroll">
                        ${extra.recommendations.slice(0, 12).map(r => `
                            <button type="button" class="ga-rec-card" data-oid="${UI.esc(r.id)}">
                                ${r.poster ? `<img loading="lazy" decoding="async" src="${UI.esc(r.poster)}" alt="${UI.esc(r.title)}">` : '<div class="ga-rel-ph"></div>'}
                                <span class="ga-rec-title">${UI.esc(r.title)}</span>
                                <span class="ga-rec-meta">★ ${UI.esc(r.score || '—')} · ${UI.esc(r.year || '')}</span>
                            </button>`).join('')}
                    </div>
                </div>` : ''}
        `;

        // Bind quick rate buttons
        mount.querySelectorAll('.ga-rate-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const sc = Number(btn.dataset.sc);
                const lib = (Storage.getLocalLibrary && Storage.getLocalLibrary()) || {};
                const cur = lib[t.id] ? Object.assign({}, lib[t.id]) : {};
                cur.score = sc;
                cur.updatedAt = Date.now();
                if (!cur.meta && App.titleMeta) cur.meta = App.titleMeta(t);
                lib[t.id] = cur;
                if (typeof Storage.saveLocalLibrary === 'function') Storage.saveLocalLibrary(lib);
                mount.querySelectorAll('.ga-rate-btn').forEach(b => b.classList.toggle('on', Number(b.dataset.sc) === sc));
                UI.toast(`Rated ${t.title} ${sc}/10`, 'success');
            });
        });
        // Bind relation / recommendation clicks
        mount.querySelectorAll('[data-oid]').forEach(btn => {
            btn.addEventListener('click', () => App.openDetails(btn.dataset.oid));
        });
        // Bind spoiler tag reveal
        mount.querySelectorAll('.ga-tag-spoiler').forEach(el => {
            el.addEventListener('click', () => el.classList.remove('ga-tag-spoiler'));
        });
        // Bind VA language toggle
        const vaBtn = mount.querySelector('#gaVaToggle');
        if (vaBtn) {
            vaBtn.addEventListener('click', () => {
                this._vaLang = this._vaLang === 'JP' ? 'EN' : 'JP';
                this._loadAndRenderDetailsExtras(t, mount);
            });
        }
        // Bind Recommendations View All modal
        const recAll = mount.querySelector('#gaRecViewAll');
        if (recAll) {
            recAll.addEventListener('click', () => {
                const { wrap, close } = UI._customModal(`
                    <h3 class="modal-title">More Like ${UI.esc(t.title)}</h3>
                    <div class="ga-rec-grid">
                        ${extra.recommendations.map(r => `
                            <button type="button" class="ga-rec-card" data-oid="${UI.esc(r.id)}">
                                ${r.poster ? `<img loading="lazy" decoding="async" src="${UI.esc(r.poster)}" alt="${UI.esc(r.title)}">` : '<div class="ga-rel-ph"></div>'}
                                <span class="ga-rec-title">${UI.esc(r.title)}</span>
                                <span class="ga-rec-meta">★ ${UI.esc(r.score || '—')}</span>
                            </button>`).join('')}
                    </div>
                    <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-close">Close</button></div>`);
                wrap.querySelectorAll('[data-oid]').forEach(b => b.addEventListener('click', () => { close(); App.openDetails(b.dataset.oid); }));
                wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
            });
        }
    },

    /* ---------- Global Keyboard Shortcuts (Laptop & iPad Magic Keyboard) ---------- */
    bindGlobalKeys() {
        document.addEventListener('keydown', (ev) => {
            const ov = document.getElementById('playerOverlay');
            const playerOpen = ov && !ov.classList.contains('hidden');
            if (playerOpen) return;
            const tag = ev.target && ev.target.tagName;
            const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
            if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
                ev.preventDefault();
                this.openCommandPalette();
            } else if (!typing && ev.key === '/') {
                ev.preventDefault();
                this.openCommandPalette();
            } else if (!typing && ev.key === '?') {
                ev.preventDefault();
                if (typeof PlayerPlus !== 'undefined') PlayerPlus.openShortcuts();
            }
        });
    },

    init() {
        this.installPatches();
        this.applyExtendedTheme();
        this.enhanceTopBar();
        this.bindGlobalKeys();
        // Hide unused Live TV stub if never configured
        const liveTab = document.getElementById('navTabLiveTv');
        if (liveTab && !(Storage.getSettings().liveTvConfigured)) {
            liveTab.classList.add('hidden');
        }
    }
};
window.GAnimePlus = GAnimePlus;
// Install App patches immediately (before App's DOMContentLoaded listener runs)
try { GAnimePlus.installPatches(); } catch (e) { console.warn('GAnimePlus patch:', e); }
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => GAnimePlus.init());
} else {
    GAnimePlus.init();
}
