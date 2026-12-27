// App feature module — loaded in index.html order.
Object.assign(App, {
    /* QOL (2026-10-25): bottom-bar taps ALWAYS land on the
       default sub-view — Settings → Account, Library → Local /
       Watching — instead of reopening where he left off. Only
       the bottom bar uses navTo; refresh-restore and flows like
       openAddonSettings (which navigates then picks its own tab)
       still use navigate() directly and are untouched. */
    navTo(screenId) {
        if (screenId === 'screen-profile') {
            this.settingsPage = 'account';
            this.settingsParent = 'account';
            /* Mobile: Settings opens on the menu, not on Account. */
            this.mobileSettings = null;
            this.renderSettings();
        }
        if (screenId === 'screen-library') {
            this.librarySourceTab = 'Local';
            this.localLibFilter = 'ALL';
        }
        this.navigate(screenId);
    },

    navigate(screenId) {
        this.tbClose();
        if(typeof GAnimePlus!=='undefined')GAnimePlus.closeRandomPicker(false);
        const prev = this.currentScreen;
        if (prev && prev !== 'screen-details' && prev !== 'screen-streams' && prev !== screenId) this._returnScreen = prev;
        this.currentScreen = screenId;
        if(prev==='screen-home'&&screenId!=='screen-home')this.homeStopHero();
        if (screenId !== 'screen-calendar') this._calStopTick();
        this.hoverOut();
        if (screenId === 'screen-search' && !this.searchReady) this.renderSearch();
        // Continue Watching reflects the watched store EVERY time
        // Home is entered — it used to render only once at launch,
        // so episodes marked in Details never showed up here.
        if (screenId === 'screen-home') {this.renderHero();this.renderContinueWatching();this.renderCollections();this.renderRails();}
        if (screenId === 'screen-library') this.renderLibrary();
        if (screenId === 'screen-calendar') this.renderCalendar();
        // Home re-fetches live AniList data when revisited (45s throttle).
        if (screenId === 'screen-home' && this.shellLaunched && Date.now() - (this.lastHomeFetch || 0) > 45000) {
            this.loadLiveHome();
        }
        document.querySelectorAll('.spa-screen').forEach(s => {
            s.classList.toggle('active-screen', s.id === screenId);
        });
        document.querySelectorAll('.nav-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.screen === screenId);
        });
        window.scrollTo(0, 0);
        this.persistRoute();
        this.syncHash();
    },

    renderProfileHeader() {
        /* Removed (Fix 8c): "no need, we have top bar" — profile
           identity, switching and sign-out live in the top bar
           and the Account pages now. The container stays empty. */
        const box = document.getElementById('profileHeader');
        if (box) box.innerHTML = '';
    },

});
