// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Shell + navigation ---------- */
    launchShell(toHome) {
        try { if (typeof Tracker !== 'undefined' && Tracker._scopeOpened) Tracker._scopeOpened(); } catch (e) {}
        document.getElementById('appViewport').classList.remove('hidden');
        document.getElementById('floatingNav').classList.remove('hidden');
        this.applyTheme();
        this.renderProfileHeader();
        this.renderSettings();
        this.renderHome();
        this.renderTopBar();
        this.shellLaunched = true;
        /* OAuth landing (Layout Phase 5): a pending flag set by
           handleOAuthCallback() returns the user to where they
           were before the sign-in redirect (or Profile →
           Tracking when nothing was stashed). The flag clears
           here, and _landAfterOAuth consumes the stash, so a
           later profile switch can never jump by surprise. */
        if (this._pendingOAuthLanding) {
            this._pendingOAuthLanding = false;
            this._landAfterOAuth();
            return;
        }
        /* toHome (manual profile tap) = fresh start at Home.
           Refresh-restore (Fix 11, boot path only): reopen where
           the user was, not Home, whenever a saved route exists. */
        const initialLink = this._initialTitleLink;
        this._initialTitleLink = null;
        if (toHome) {
            if (initialLink === window.location.hash && /^#(?:details|streams)\//.test(initialLink)
                && this.restoreFromHash()) return;
            this.navigate('screen-home');
            return;
        }
        if (!this.restoreRoute()) this.navigate('screen-home');
    },

    /* ---------- Top bar (Fix 1) + slide-expand profile swap ----------
       His spec (2026-10-23/24): tapping the profile chip makes it
       SLIDE and EXPAND in place, revealing the other profiles
       inline — no dropdown panel. With only ONE profile, tapping
       does nothing (the chip renders static, no caret). */
    renderTopBar() {
        if(typeof GAnimePlus!=='undefined')GAnimePlus.closeRandomPicker(false);
        this.tbClose();
        const box=document.getElementById('tbSwap');
        if(!box)return;
        const profiles=Storage.getProfiles(),profile=Storage.getActiveProfile();
        if(!profile){box.innerHTML='';return;}
        if(profiles.length<=1){
            box.innerHTML=`<button class="tb-chip" title="Profiles" aria-label="Profiles" onclick="App.returnToProfilePicker()">${this.profileAvatarHTML(profile,'tb-avatar')}<span class="tb-chip-name">${this.esc(profile.name)}</span></button>`;
            return;
        }
        const others=profiles.filter(p=>p.id!==profile.id);
        box.innerHTML=`<button type="button" class="tb-chip" aria-label="Switch profile" aria-expanded="false" aria-controls="mhProfileMenu" onclick="App.tbToggle(event)">${this.profileAvatarHTML(profile,'tb-avatar')}<span class="tb-chip-name">${this.esc(profile.name)}</span><span class="tb-caret">▾</span></button>
        <section id="mhProfileMenu" aria-label="Profiles" hidden>
            <div class="mh-profile-current">${this.profileAvatarHTML(profile,'mh-menu-avatar')}<div class="mh-profile-text"><strong>${this.esc(profile.name)}</strong><small>Current profile</small></div><span class="mh-profile-check" aria-label="Active profile">${this.npIcon('check')}</span></div>
            <div class="mh-profile-divider"></div>
            ${others.map(p=>`<button type="button" class="mh-profile-row" data-profile="${this.esc(p.id)}" onclick="App.quickSwapProfile(this.dataset.profile)">${this.profileAvatarHTML(p,'mh-menu-avatar')}<span class="mh-profile-text">${this.esc(p.name)}</span></button>`).join('')}
            <div class="mh-profile-divider"></div>
            <button type="button" class="mh-profile-manage" onclick="App.tbClose();App.openManageProfilesModal()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M19 10v6m-3-3h6"/></svg><span>Manage profiles</span>${this.npIcon('chevron')}</button>
        </section>`;
    },
    tbToggle(ev) {
        ev?.stopPropagation();
        const box=document.getElementById('tbSwap'),menu=box?.querySelector('#mhProfileMenu');
        if(!menu)return;
        if(!menu.hidden){this.tbClose();return;}
        if(typeof GAnimePlus!=='undefined')GAnimePlus.closeRandomPicker(false);
        box.classList.add('open');menu.hidden=false;
        box.querySelector('.tb-chip')?.setAttribute('aria-expanded','true');
        this._tbOutside=e=>{if(!box.contains(e.target))this.tbClose();};
        this._tbKey=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.tbClose(true);}};
        document.addEventListener('click',this._tbOutside);
        document.addEventListener('keydown',this._tbKey,true);
    },
    tbClose(restoreFocus=false) {
        const box=document.getElementById('tbSwap'),menu=box?.querySelector('#mhProfileMenu'),chip=box?.querySelector('.tb-chip');
        if(menu)menu.hidden=true;
        box?.classList.remove('open');
        chip?.setAttribute('aria-expanded','false');
        if(this._tbOutside){document.removeEventListener('click',this._tbOutside);this._tbOutside=null;}
        if(this._tbKey){document.removeEventListener('keydown',this._tbKey,true);this._tbKey=null;}
        if(restoreFocus)chip?.focus({preventScroll:true});
    },

    /* Top-bar logo returns to Home and refreshes it. */
    logoHome() {
        this.tbClose();
        this.navigate('screen-home');
        window.scrollTo(0, 0);
        this.lastHomeFetch = 0;
        if (this.shellLaunched) this.loadLiveHome();
    },

    quickSwapProfile(id) {
        this.tbClose();
        if (id === Storage.getActiveProfileId()) return;
        Storage.setActiveProfileId(id);
        try { if (typeof Tracker !== 'undefined' && Tracker._scopeOpened) Tracker._scopeOpened(); } catch (e) {}
        /* Swapping profiles is a fresh start, not a re-render of
           wherever you were: drop the old profile's tracker/page
           state and land on Home (his rule, same as tapping a
           profile card). */
        this.trackingLists = null;
        this.trackingListsAt = 0;
        this.trackingCache = {};
        this.trackingError = '';
        this.settingsPage = 'account';
        this.applyTheme();
        this.renderTopBar();
        this.renderProfileHeader();
        this.renderSettings();
        this.renderHome();
        this.renderCalendar();
        this.navigate('screen-home');
    },

    /* URL hash routing: every navigate() also writes the screen
       into location.hash (no reload), so Back/Forward, bookmarks
       and refreshes all land on the real screen instead of the
       app guessing from localStorage alone. Picker/gate screens
       never navigate, so they never write a hash — and boot
       checks those gates before any hash, by design. */
    syncHash() {
        let hash = (this.currentScreen || '').replace(/^screen-/, '');
        if (this.currentScreen === 'screen-details' && this.currentTitleId) hash = 'details/' + this.currentTitleId;
        if (this.currentScreen === 'screen-streams' && this.streamsState) {
            hash = 'streams/' + this.streamsState.titleId + (this.streamsState.episode ? '/ep' + this.streamsState.episode : '');
        }
        if (!hash) return;
        const want = '#' + hash;
        if (window.location.hash !== want) { this._hashSync = true; window.location.hash = want; }
    },

    bindHashRouting() {
        if (this._hashBound) return;
        this._hashBound = true;
        window.addEventListener('hashchange', () => {
            /* Our own syncHash write fires this too — swallow it. */
            if (this._hashSync) { this._hashSync = false; return; }
            this.restoreFromHash();
        });
    },

    restoreFromHash() {
        if (!this.shellLaunched) return false;
        /* Hash leak (2026-10-25 final): browser Back while the player
           is open must close the player, not change screens underneath
           the overlay. Close, restore the hash to the current screen
           (syncHash swallows its own hashchange), and swallow this one. */
        const _ov = document.getElementById('playerOverlay');
        if (_ov && !_ov.classList.contains('hidden') && typeof Player !== 'undefined' && Player.close) {
            Player.close();
            this.syncHash();
            return true;
        }
        const raw = (window.location.hash || '').replace(/^#/, '');
        if (!raw) return false;
        const parts = raw.split('/');
        const validTitle = /^[a-z0-9_-]+$/i.test(parts[1] || '');
        if (parts[0] === 'details' && validTitle && parts.length === 2) {
            if (this.currentScreen !== 'screen-details' || this.currentTitleId !== parts[1]) this.openDetails(parts[1]);
            return true;
        }
        if (parts[0] === 'streams' && validTitle && (parts.length === 2 || (parts.length === 3 && /^ep[1-9]\d*$/.test(parts[2])))) {
            const ep = parts[2] ? (parseInt(parts[2].replace(/^ep/, ''), 10) || null) : null;
            this.openStreams(parts[1], ep);
            return true;
        }
        if(raw==='seeall'&&this._seeAllEntry){if(this.currentScreen!=='screen-seeall')this.navigate('screen-seeall');return true;}
        const target = 'screen-' + parts[0];
        const tabs = ['home', 'search', 'calendar', 'library', 'profile', 'livetv', 'downloads'];
        if (parts.length === 1 && tabs.includes(parts[0])) {
            if (this.currentScreen !== target) this.navigate(target);
            return true;
        }
        return false;
    },

    /* ---------- Refresh-restore (Fix 11) ---------- */
    persistRoute() {
        try {
            const route = { screen: this.currentScreen, at: Date.now() };
            if (this.currentScreen === 'screen-details' && this.currentTitleId) {
                route.detailsId = this.currentTitleId;
                route.meta = this.titleMeta(this.titleById(this.currentTitleId));
            }
            if (this.currentScreen === 'screen-streams' && this.streamsState) {
                route.streamsTitleId = this.streamsState.titleId;
                route.streamsEpisode = this.streamsState.episode;
                route.meta = this.titleMeta(this.titleById(this.streamsState.titleId));
            }
            localStorage.setItem('ganime_last_route', JSON.stringify(route));
        } catch (e) { /* storage full/blocked — restore is a bonus */ }
    },

    restoreRoute() {
        /* A URL hash, when present, outranks the stored route —
           it's the address the user actually asked for (bookmark,
           Back button, shared link). Without one, the stored
           route logic below runs exactly as before. */
        if (this.restoreFromHash()) return true;
        try {
            const raw = localStorage.getItem('ganime_last_route');
            if (!raw) return false;
            const route = JSON.parse(raw);
            if (!route || !route.screen) return false;
            const seedId = route.detailsId || route.streamsTitleId;
            if (seedId && !this.titleCache[seedId] && route.meta && route.meta.title) {
                /* Cold boot: the cache is empty and titleById would
                   fall back to the sample Frieren entry. Seed the
                   real title from the persisted route meta first,
                   then hydrate the full record in the background. */
                this.cacheTitles([{
                    id: seedId, title: route.meta.title, poster: route.meta.poster || '',
                    cover: route.meta.cover || '', eps: route.meta.total || 0,
                    anilistId: route.meta.anilistId || parseInt(String(seedId).replace(/^a/, ''), 10) || null,
                    year: route.meta.year || '—', hue: route.meta.hue || 210,
                    type: route.meta.type || 'TV', score: '—', synopsis: '', genres: []
                }], { fetchedAt: 0 });
                if (/^a\d+$/.test(seedId)) {
                    AniList.byId(seedId).then(full => {
                        if (!full) return;
                        this.cacheTitles([full]);
                        if (this.currentScreen === 'screen-details') { this.loadEpisodeData(full); this.renderDetails(); }
                        if (this.currentScreen === 'screen-streams') this.renderStreams();
                    }).catch(() => { /* seeded meta already renders */ });
                }
            }
            if (route.screen === 'screen-details' && route.detailsId) { this.openDetails(route.detailsId); return true; }
            if (route.screen === 'screen-streams' && route.streamsTitleId) { this.openStreams(route.streamsTitleId, route.streamsEpisode || null); return true; }
            if (['screen-home', 'screen-search', 'screen-calendar', 'screen-library', 'screen-profile'].includes(route.screen)) {
                this.navigate(route.screen);
                return true;
            }
        } catch (e) { /* fall through to Home */ }
        return false;
    },
    shellLaunched: false,

});
