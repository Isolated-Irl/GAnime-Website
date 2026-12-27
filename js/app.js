// ============================================================
// GAnime — app.js
// Step 2 engine + Step 3 settings + Step 3 Tweaks build:
//  - Add Profile is a full screen (avatar catalog, preview card)
//  - Settings = sidebar tabs (Account / General) with sub-pages
// ============================================================

/* Tracking providers kept for GAnime (Tweak 2): AniList, MyAnimeList, Simkl */
const TRACKING_PROVIDERS = [
    { name: 'AniList',     desc: 'Sync your anime list, progress and scores with AniList.' },
    { name: 'MyAnimeList', desc: 'Sync your anime list and watch history with MyAnimeList.' },
    { name: 'Simkl',       desc: 'Connect Simkl to sync lists, watched history, playback progress, and scrobbles.', visit: 'Visit Simkl' }
];

const App = {
    currentScreen: 'screen-home',
    settingsParent: 'account',     // tab Back returns to from a sub-page
    settingsPage: null,            // null = tab home; else sub-page id
    _np: null,                     // Add Profile draft state

    /* ---------- Boot ---------- */
    init() {
        /* Phase 2 boot sync (2026-10-26): starts immediately, so a
           new browser can pull the cloud profiles BEFORE the
           profile-picker decision below. proceed() awaits it with
           a 5s timeout — a slow/failed sync never blocks boot,
           it just leaves local data untouched. Guests never sync. */
        let bootSyncPromise = null;
        try { if (typeof Sync !== 'undefined') bootSyncPromise = Sync.bootSync(); } catch (e) {}
        this.loadTitleCache();
        this._initialTitleLink = window.location.hash;
        /* Tracker layer Phase 1: move any legacy MAL listsCache
           out of the token blob into TrackStore. Idempotent —
           a re-run finds nothing to migrate — and never blocks
           boot. */
        try { if (typeof TrackStore !== 'undefined') TrackStore.init().then(() => TrackStore.migrateMalListsCache()).catch(() => {}); } catch (e) {}
        /* Tracker layer Phase 6: the outbox worker — picks up
           pushes that failed in an earlier session and retries
           them. Fire-and-forget, never blocks boot. */
        try { Tracker.startOutboxWorker(); } catch (e) {}
        this.bindMultiTab();
        this.bindTouchLongPress();
        this.bindHoverDismiss();
        this.bindRailWheel();
        this.bindHashRouting();
        this.handleOAuthCallback();
        /* Background token refresh (audit bundle, Phase 2-ready):
           never blocks boot. Only a permanently revoked token
           (expired + refresh rejected) sends the user to the gate;
           network errors keep the old token and never log out. */
        try {
            if (typeof FirebaseAuth !== 'undefined' && FirebaseAuth.getValidIdToken) {
                FirebaseAuth.getValidIdToken().then(tok => {
                    if (tok) return;
                    try {
                        const a = Storage.getAuthState();
                        if (a && a.signedIn && !a.isGuest && FirebaseAuth._lastRefreshPermanent) {
                            Storage.clearAuthState();
                            this.showGate();
                            alert('Your session was revoked or expired. Please sign in again.');
                        }
                    } catch (e) {}
                }).catch(() => {});
            }
        } catch (e) {}
        this.applyTheme();
        this.renderProfiles();
        /* Splash (2026-10-24, reversed same day at his order):
           first open of a tab plays it; refreshes in the same tab
           skip it via sessionStorage. Logo click still replays
           it (replaySplash clears the skip class). */
        const splash = document.getElementById('splashScreen');
        const proceed = async () => {
            splash.classList.add('hidden');
            splash.classList.remove('splash-fading');
            /* Wait for the boot sync (max 5s) so a pulled cloud
               profile list is in localStorage before we decide
               between picker and shell. Then re-render profiles. */
            let bootResult = null;
            if (bootSyncPromise) {
                try { bootResult = await Promise.race([bootSyncPromise, new Promise(r => setTimeout(() => r({ status: 'timeout' }), 5000))]); } catch (e) { bootResult = { status: 'error' }; }
                try { this.renderProfiles(); } catch (e) {}
            }
            const auth = Storage.getAuthState();
            if (auth.signedIn || auth.isGuest) {
                let savedScreen = '';
                try { savedScreen = (JSON.parse(localStorage.getItem('ganime_last_route') || '{}') || {}).screen || ''; } catch (e) {}
                /* Cloud-unreachable guard (2026-10-26 fix): signed
                   in, the boot pull failed, nothing local — show
                   retry, never create-first. A stale add-profile
                   route is likewise ignored when profiles exist. */
                const bootPullFailed = auth.signedIn && !auth.isGuest && bootResult
                    && (bootResult.status === 'error' || bootResult.status === 'no-token' || bootResult.status === 'timeout');
                if (bootPullFailed && !Storage.getProfiles().length) { this.showCloudRetry(); return; }
                if (savedScreen === 'add-profile') {
                    if (!Storage.getProfiles().length) { this.openAddProfile(); return; }
                    /* else fall through: profiles exist, don't let a
                       stale route hide them behind create-first */
                }
                /* Landing rule (2026-10-26, refined same day):
                   a FRESH tab landing (splash not yet played this
                   tab) always goes to the profile picker page for
                   a session (account or guest), never straight
                   into Home, no matter how many profiles there
                   are — and to the gate when there is no session.
                   A REFRESH in the same tab is different: it
                   resumes where you were (Home stays Home, picker
                   stays picker), which is the 2026-10-24 resume
                   behaviour he saw yesterday inside a profile.
                   `seen` is the sessionStorage splash flag, set
                   below before proceed() ever runs. */
                if (!seen) { this.showProfilePicker(); return; }
                if (savedScreen === 'profile-picker') { this.showProfilePicker(); return; }
                const active = Storage.getActiveProfile();
                if (active) {
                    Storage.setActiveProfileId(active.id);
                    this.launchShell();
                } else {
                    this.showProfilePicker();
                }
            } else {
                this.showGate();
            }
        };
        let seen = false;
        try { seen = !!sessionStorage.getItem('ganime_splash_played'); } catch (e) {}
        /* P2: no forced 2.5s splash. Repeat visit in tab skips
           (existing), reduced-motion skips, first visit gets a
           ~600ms brand beat max then proceeds regardless of
           boot-sync (proceed itself caps that wait). */
        let reducedMotion = false;
        try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
        if (seen || reducedMotion) {
            proceed();
        } else {
            try { sessionStorage.setItem('ganime_splash_played', '1'); } catch (e) {}
            setTimeout(() => {
                splash.classList.add('splash-fading');
                setTimeout(proceed, 150);
            }, 450);
        }
    },

    /* Multi-tab invalidation (Phase 5 item 14): another tab
       changed a shared store — re-read localStorage (already
       updated by the other tab) and refresh the affected UI in
       place. Scope-aware: only this account owner's profile
       list and the ACTIVE profile's stores trigger a refresh;
       another profile's watched/settings change is ignored
       until that profile is opened. This handler NEVER writes
       storage, so two tabs cannot bounce invalidations forever,
       and it never reloads the page. While the player overlay
       is open, home/library refresh behind it is safe, but
       details/settings re-renders are skipped so playback and
       any open form are never disturbed. */
    bindMultiTab() {
        if (this._multiTabBound) return;
        this._multiTabBound = true;
        try {
            if (typeof Storage !== 'undefined' && Storage.onExternalChange) {
                Storage.onExternalChange(changes => this._onExternalChange(changes));
            }
        } catch (e) {}
    },

    _onExternalChange(changes) {
        try {
            const owner = Storage._ownerSuffix();
            const activePid = Storage.getActiveProfileId();
            let profilesChanged = false, activeChanged = false, storeChanged = false, authChanged = false;
            (changes || []).forEach(c => {
                if (!c) return;
                if (c.kind === 'all') { profilesChanged = true; storeChanged = true; return; }
                if (c.kind === 'auth') { authChanged = true; return; }
                if (c.kind === 'profiles' && c.owner === owner) profilesChanged = true;
                else if (c.kind === 'active' && c.owner === owner) activeChanged = true;
                else if (c.kind === 'epdesign') storeChanged = true;
                else if (c.pid && activePid && String(c.pid) === String(activePid)) storeChanged = true;
                else if (c.pid && !activePid) storeChanged = true;
            });
            if (!profilesChanged && !activeChanged && !storeChanged && !authChanged) return;
            if (authChanged) {
                /* Sign-in/out in another tab: refresh profile UI;
                   the gate/picker decision itself stays with the
                   user in this tab (no forced navigation). */
                try { this.renderProfiles(); } catch (e) {}
                return;
            }
            const profiles = Storage.getProfiles() || [];
            const activeGone = activePid && profiles.length && !profiles.some(p => String(p.id) === String(activePid));
            try { this.applyTheme(); } catch (e) {}
            try { this.renderProfiles(); } catch (e) {}
            if (!this.shellLaunched) return;
            if (activeGone) { try { this.showProfilePicker(); } catch (e) {} return; }
            try { this.renderTopBar(); } catch (e) {}
            try { this.renderProfileHeader(); } catch (e) {}
            try { this.renderHome(); } catch (e) {}
            const playerOpen = (() => {
                try {
                    const ov = document.getElementById('playerOverlay');
                    return !!(ov && !ov.classList.contains('hidden') && ov.offsetParent !== null);
                } catch (e) { return false; }
            })();
            if (playerOpen) return;
            if (this.currentScreen === 'screen-library') { try { this.renderLibrary(); } catch (e) {} }
            if (this.currentScreen === 'screen-details' && this.currentTitleId) { try { this.renderDetails(); } catch (e) {} }
            if (this.currentScreen === 'screen-profile' || this.settingsPage) { try { this.renderSettings(); } catch (e) {} }
            try { this.renderCalendar(); } catch (e) {}
        } catch (e) {}
    },

    /* Hover panel dismissal: #hoverPanel is position:fixed and
       its coordinates are computed once on mouseenter — browsers
       don't reliably fire mouseleave while scrolling, so the
       panel would hang frozen mid-air over a scrolled-away card.
       Scroll events on inner rails don't bubble, so the window
       listener uses capture to catch every scroll on the way
       down, plus wheel/blur/mousedown for the first tick. */
    bindHoverDismiss() {
        if (this._hoverDismissBound) return;
        this._hoverDismissBound = true;
        window.addEventListener('scroll', () => this.hoverOut(), { capture: true, passive: true });
        window.addEventListener('wheel', () => this.hoverOut(), { passive: true });
        window.addEventListener('blur', () => this.hoverOut());
        document.addEventListener('mousedown', () => this.hoverOut(), { passive: true });
    },

    /* Layout Phase 6: desktop mouse wheels on the horizontal
       rails. Scrollbars stay hidden, so a plain wheel over a
       rail would do nothing — convert vertical wheel motion
       into horizontal scroll, but only when the row actually
       overflows, only for vertical-dominant motion (a
       trackpad's own horizontal scroll is left alone), and
       never inside the player overlay (its wheel trap owns
       that surface). Delegated: rails render and re-render
       constantly. passive:false is what makes preventDefault
       (no page scroll while railing) legal. */
    bindRailWheel() {
        if (this._railWheelBound) return;
        this._railWheelBound = true;
        document.addEventListener('wheel', ev => this._railWheel(ev), { passive: false });
    },

    _railWheel(ev) {
        if (!ev || !ev.target || !ev.target.closest) return;
        if (ev.target.closest('#playerOverlay')) return;
        if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
        if (!ev.deltaY) return;
        const row = ev.target.closest('.rail-row, .ep-scroll');
        if (!row || row.scrollWidth <= row.clientWidth) return;
        row.scrollLeft += ev.deltaY;
        if (ev.preventDefault) ev.preventDefault();
    },

    /* Touch long-press on poster cards (Fix 12): the mobile
       counterpart of the desktop hover panel — a small action
       sheet instead of navigation. */
    bindTouchLongPress() {
        if (this._lpBound) return;
        this._lpBound = true;
        let timer = null;
        let startEl = null;
        const clear = () => { if (timer) clearTimeout(timer); timer = null; startEl = null; };
        document.addEventListener('touchstart', e => {
            const card = e.target && e.target.closest ? e.target.closest('.poster-card') : null;
            if (!card || !card.dataset.tid) return;
            startEl = card;
            const id = card.dataset.tid;
            timer = setTimeout(() => {
                timer = null;
                this.openPosterActions(id);
            }, 550);
        }, { passive: true });
        document.addEventListener('touchmove', clear, { passive: true });
        document.addEventListener('touchend', e => {
            /* A fired long-press must not also trigger the tap. */
            if (!timer && startEl && e.target && startEl.contains(e.target)) e.preventDefault();
            clear();
        }, { passive: false });
    },

    openPosterActions(id) {
        const t = this.titleById(id);
        if (!t) return;
        const entry = Storage.getLocalEntry(id);
        this.openModal(`
            <h3 class="modal-title">${this._escEp(t.title)}</h3>
            <button class="btn-primary" onclick="App.closeModal(); App.openDetails('${this._sid(id)}')">Open Details</button>
            ${['Watching', 'Plan to Watch', 'Completed'].map(s => `<button class="btn-secondary" onclick="App.closeModal(); Storage.setLocalStatus('${this._sid(id)}', '${s}', App.titleMeta(App.titleById('${this._sid(id)}'))); if (App.currentScreen === 'screen-library') App.renderLibrary();">${entry && entry.status === s ? '✓ ' : ''}${s}</button>`).join('')}
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    showGate() {
        try { if (typeof Tracker !== 'undefined' && Tracker._scopeClosed) Tracker._scopeClosed(); } catch (e) {}
        this._clearAuthPassword();
        Storage.clearActiveProfileId();
        localStorage.removeItem('ganime_last_route');
        document.getElementById('addProfileScreen').classList.add('hidden');
        document.getElementById('profilePickerScreen').classList.add('hidden');
        /* Bug 3 (2026-10-26 audit): when the gate fires mid-app
           (e.g. token revoked), the app shell behind it must hide
           too, or the gate renders over the main UI. launchShell
           re-shows both on the next sign-in. */
        document.getElementById('appViewport').classList.add('hidden');
        document.getElementById('floatingNav').classList.add('hidden');
        document.getElementById('authGateScreen').classList.remove('hidden');
    },

    showProfilePicker() {
        try { if (typeof Tracker !== 'undefined' && Tracker._scopeClosed) Tracker._scopeClosed(); } catch (e) {}
        /* No profiles yet = create-first (2026-10-23 ruling):
           there is no default profile to fall back to, so the
           picker is skipped straight to Add Profile. */
        if (!Storage.getProfiles().length) { this.openAddProfile(); return; }
        /* Choosing a profile = no profile open: clear the active
           id and record the picker in the route, so a refresh
           here stays here instead of resuming into the app. */
        Storage.clearActiveProfileId();
        try { localStorage.setItem('ganime_last_route', JSON.stringify({ screen: 'profile-picker', at: Date.now() })); } catch (e) {}
        this.renderProfiles();
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.add('hidden');
        document.getElementById('appViewport').classList.add('hidden');
        document.getElementById('floatingNav').classList.add('hidden');
        document.getElementById('profilePickerScreen').classList.remove('hidden');
    },

};
