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

    /* ---------- Auth: Firebase (Spark, REST) — Phase 1 ----------
       The old skeleton ("any input signs in") is GONE. If Firebase
       is not configured, Sign In / Create Account do NOT fake a
       login — they tell the user to use Guest mode until a Firebase
       project is connected. Sign In and Create Account are separate:
       never offer creation on a wrong-password error. */
    _clearAuthPassword() {
        const pw = document.getElementById('authPassword');
        if (pw) pw.value = '';
    },

    _authFormValues() {
        const em = document.getElementById('authEmail');
        const pw = document.getElementById('authPassword');
        return { email: em ? em.value.trim() : '', password: pw ? pw.value : '' };
    },

    _authBusy(btn, busy) {
        if (!btn) return;
        if (busy) { btn.disabled = true; btn.dataset._label = btn.textContent; btn.textContent = 'Please wait…'; }
        else { btn.disabled = false; if (btn.dataset._label) btn.textContent = btn.dataset._label; }
    },

    async handleSignIn(event) {
        if (event) event.preventDefault();
        const { email, password } = this._authFormValues();
        if (!email || !password) { alert('Enter your email and password.'); return; }
        if (typeof FirebaseAuth === 'undefined' || !FirebaseAuth.isConfigured()) {
            alert('Live login is not connected yet. Use "Continue without an account" (Guest mode) for now — your data stays on this device until Firebase is connected.');
            return;
        }
        const btn = event && event.target ? event.target.querySelector('button[type="submit"]') : null;
        this._authBusy(btn, true);
        try {
            const session = await FirebaseAuth.signIn(email, password);
            this._clearAuthPassword();
            Storage.saveAuthState(session);
            /* Sign-in pull (2026-10-26 fix): sign-in used to go
               straight to the picker on local data only, so a
               wiped device was pushed to create a brand-new
               profile even though the cloud had its profiles. */
            await this._pullThenRoute();
        } catch (err) {
            alert('Sign-in error: ' + (err && err.message ? err.message : 'Authentication failed'));
        } finally { this._authBusy(btn, false); }
    },

    /* Pull-then-route (2026-10-26 fix): a FRESH syncNow, not the
       bootSync memoized at page boot when there was no session
       (that one stays "skipped" forever). Success, or local
       profiles already present, goes to the picker; a failed pull
       with nothing local goes to the retry screen, never straight
       to create-first. A failed pull still routes to the picker
       when local profiles exist (fail open to local). */
    async _pullThenRoute() {
        let res = null;
        try {
            if (typeof Sync !== 'undefined' && Sync.syncNow) {
                res = await Promise.race([
                    Sync.syncNow({}),
                    new Promise(r => setTimeout(() => r({ status: 'timeout' }), 8000))
                ]);
            }
        } catch (e) { res = { status: 'error' }; }
        /* Bug 2 (2026-10-26 audit): bootSync memoized 'skipped' at
           page boot (no session) never set _bootDone, and syncNow
           doesn't either — so pushOnly could never early-return
           clean after a sign-in pull. Mark boot done, but only on
           a successful pull (a failed pull must not claim it). */
        try {
            if (res && ['pulled', 'merged', 'pushed', 'empty'].includes(res.status)
                && typeof Sync !== 'undefined') Sync._bootDone = true;
        } catch (e) {}
        const failed = res && (res.status === 'error' || res.status === 'no-token' || res.status === 'timeout');
        if (failed && !Storage.getProfiles().length) { this.showCloudRetry(); return; }
        this.showProfilePicker();
    },

    /* Cloud-unreachable screen (2026-10-26 fix): Retry re-runs
       the pull; "Continue on this device" is the user's explicit
       choice to proceed local-only (the old behaviour), never a
       silent push toward creating a duplicate profile. */
    showCloudRetry() {
        this.openModal(`
            <h3 class="modal-title">Couldn't reach your cloud</h3>
            <p class="text-secondary">Your profiles live in the cloud, but the app couldn't reach it just now. Check your connection and try again — don't create a new profile yet, or you'll end up with a duplicate.</p>
            <button class="btn-primary" onclick="App.closeModal(); App._pullThenRoute()">Retry</button>
            <button class="btn-secondary" onclick="App.closeModal(); App.showProfilePicker()">Continue on this device</button>
        `);
    },

    async handleSignUp(btn) {
        const { email, password } = this._authFormValues();
        if (!email || !password) { alert('Enter your email and password.'); return; }
        if (typeof FirebaseAuth === 'undefined' || !FirebaseAuth.isConfigured()) {
            alert('Live login is not connected yet. Use "Continue without an account" (Guest mode) for now.');
            return;
        }
        if (password.length < 6) { alert('Password must be at least 6 characters.'); return; }
        this._authBusy(btn, true);
        try {
            const session = await FirebaseAuth.signUp(email, password);
            this._clearAuthPassword();
            Storage.saveAuthState(session);
            /* Same sign-in pull as handleSignIn: a fresh account
               pulls (empty cloud) and lands on create-first, while
               an existing device's local profiles push up. */
            await this._pullThenRoute();
        } catch (err) {
            alert('Create account error: ' + (err && err.message ? err.message : 'Authentication failed'));
        } finally { this._authBusy(btn, false); }
    },

    async handleForgotPassword() {
        const { email } = this._authFormValues();
        if (!email) { alert('Enter your email first, then tap Forgot password.'); return; }
        if (typeof FirebaseAuth === 'undefined' || !FirebaseAuth.isConfigured()) {
            alert('Live login is not connected yet.'); return;
        }
        try {
            await FirebaseAuth.sendPasswordReset(email);
            alert('If an account exists for that email, a password reset link has been sent.');
        } catch (err) {
            alert('If an account exists for that email, a password reset link has been sent.');
        }
    },

    enterGuestMode() {
        Storage.saveAuthState({ signedIn: false, isGuest: true, email: null });
        this.showProfilePicker();
    },

    signOut() {
        /* clearAuthState removes the whole stored session, including
           Firebase idToken + refreshToken (they live in that object). */
        Storage.clearAuthState();
        this.settingsPage = null;
        document.getElementById('appViewport').classList.add('hidden');
        document.getElementById('floatingNav').classList.add('hidden');
        this.showGate();
    },

    /* ---------- Avatars ---------- */
    avatarOf(profile) {
        return Config.AVATAR_CATALOG.find(a => a.name === (profile && profile.avatarName)) || Config.AVATAR_CATALOG[0];
    },

    profileAvatarHTML(profile, cls) {
        cls = cls || '';
        if (profile && profile.avatarUrl && /^https:\/\//i.test(String(profile.avatarUrl).trim())) {
            return `<span class="profile-avatar ${cls}"><img src="${this.esc(profile.avatarUrl)}" alt=""></span>`;
        }
        const av = this.avatarOf(profile);
        return `<span class="profile-avatar ${cls}" style="background:${av.bg}">${av.emoji}</span>`;
    },

    /* ---------- Profiles ---------- */
    renderProfiles() {
        const grid = document.getElementById('profilesGridContainer');
        if (!grid) return;
        const profiles = Storage.getProfiles();
        const limit = Config.PROFILE_LIMIT || 3;
        const atLimit = profiles.length >= limit;
        grid.innerHTML = profiles.map(p => `
            <button class="profile-card" onclick="App.selectProfile('${this._sid(p.id)}')">
                ${this.profileAvatarHTML(p)}
                <span class="profile-name">${this.esc(p.name)}</span>
                ${p.isPrimary ? '<span class="primary-badge">PRIMARY</span>' : ''}
            </button>
        `).join('') + (atLimit ? `
            <div class="profile-card add-card is-disabled" aria-disabled="true">
                <span class="profile-avatar add-avatar">✓</span>
                <span class="profile-name">Profile limit reached (${profiles.length}/${limit})</span>
            </div>` : `
            <button class="profile-card add-card" onclick="App.openAddProfile()">
                <span class="profile-avatar add-avatar">+</span>
                <span class="profile-name">Add Profile</span>
            </button>`);
    },

    selectProfile(id) {
        this.trackingLists = null;
        this.trackingListsAt = 0;
        this.trackingCache = {};
        this.trackingError = '';
        Storage.setActiveProfileId(id);
        this.applyTheme();
        document.getElementById('profilePickerScreen').classList.add('hidden');
        /* Tapping a profile = a fresh start at Home (2026-10-24),
           NOT a resume of the page left before. (Fresh-tab boot
           lands on the picker per the 2026-10-26 landing rule;
           same-tab refresh resumes instead.) */
        this.launchShell(true);
    },

    nextProfileName() {
        const profiles = Storage.getProfiles();
        let n = profiles.length + 1;
        while (profiles.some(p => p.name === 'Profile ' + n)) n++;
        return 'Profile ' + n;
    },

    /* ----- Add Profile screen (Tweak 1) ----- */
    openAddProfile() {
        const profiles = Storage.getProfiles();
        if (profiles.length >= (Config.PROFILE_LIMIT || 3)) {
            this.openModal(`
                <h3 class="modal-title">Profile limit reached</h3>
                <p class="text-secondary">GAnime supports up to ${Config.PROFILE_LIMIT || 3} profiles. Delete one from Manage Profiles to add another.</p>
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
            `);
            return;
        }
        try { localStorage.setItem('ganime_last_route', JSON.stringify({ screen: 'add-profile', at: Date.now() })); } catch (e) {}
        this._editId = null;
        this._np = { name: '', avatarName: 'Bram', avatarUrl: '', usePrimaryAddons: false };
        document.getElementById('profilePickerScreen').classList.add('hidden');
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.remove('hidden');
        this.renderAddProfile();
    },

    closeAddProfile() {
        document.getElementById('addProfileScreen').classList.add('hidden');
        this.showProfilePicker();
    },

    renderAddProfile() {
        const root = document.getElementById('addProfileRoot');
        if (!root || !this._np) return;
        const np = this._np;
        /* Edit mode (2026-10-26): the same full form, pre-filled,
           with Save instead of Create. The Use Primary Addons row
           only makes sense for a secondary profile: it is hidden
           when creating the first profile (which becomes primary)
           and when editing the primary profile itself. */
        const editing = this._editId ? Storage.getProfile(this._editId) : null;
        const showPrimaryToggle = editing ? !editing.isPrimary : (Storage.getProfiles().length > 0);
        const av = Config.AVATAR_CATALOG.find(a => a.name === np.avatarName) || Config.AVATAR_CATALOG[0];
        const previewAvatar = (np.avatarUrl && /^https?:\/\//i.test(String(np.avatarUrl).trim()))
            ? `<span class="profile-avatar lg-avatar"><img src="${this.esc(np.avatarUrl)}" alt=""></span>`
            : `<span class="profile-avatar lg-avatar" style="background:${av.bg}">${av.emoji}</span>`;
        const catalog = Config.AVATAR_CATALOG.map(a => `
            <button class="avatar-option ${np.avatarName === a.name && !np.avatarUrl ? 'active' : ''}" title="${a.name}"
                style="background:${a.bg}" onclick="App.npSetAvatar('${a.name}')">${a.emoji}</button>
        `).join('');
        root.innerHTML = `
            <div class="subpage-header">
                ${Storage.getProfiles().length ? `<button class="back-btn" onclick="App.${editing ? 'closeEditProfilePage' : 'closeAddProfile'}()">←</button>` : ''}
                <h2 class="subpage-title">${editing ? 'Edit Profile' : 'Add Profile'}</h2>
            </div>
            ${Storage.getProfiles().length ? '' : '<p class="gate-subtext" style="margin-bottom:14px">Create your first profile to start using GAnime.</p>'}

            <div class="np-preview-card">
                ${previewAvatar}
                <div class="np-preview-text">
                    <div class="np-preview-title">${this.esc(np.name.trim()) || 'New profile'}</div>
                    <div class="setting-desc">${showPrimaryToggle ? `Primary addons ${np.usePrimaryAddons ? 'on' : 'off'}` : 'Primary profile'}</div>
                    <div class="setting-desc">Avatar: ${np.avatarUrl ? 'Custom URL' : av.name}</div>
                </div>
            </div>

            <input type="text" class="app-input" placeholder="Profile name" value="${this.esc(np.name)}"
                oninput="App.npSetName(this.value)">

            ${showPrimaryToggle ? `
            <div class="settings-group">
                <div class="setting-row">
                    <div class="setting-text">
                        <div class="setting-label">Use Primary Addons</div>
                        <div class="setting-desc">Share the main profile's addon setup instead of managing a separate list.</div>
                    </div>
                    <label class="switch">
                        <input type="checkbox" ${np.usePrimaryAddons ? 'checked' : ''} onchange="App.npSetPrimaryAddons(this.checked)">
                        <span class="switch-track"></span>
                    </label>
                </div>
            </div>` : ''}

            <div class="np-block">
                <div class="setting-label">Custom avatar URL</div>
                <div class="setting-desc">Paste an image link, or leave this empty to use the built-in avatar catalog.</div>
                <input type="text" class="app-input" placeholder="https://example.com/avatar.png" value="${this.esc(np.avatarUrl)}"
                    oninput="App.npSetUrl(this.value)">
            </div>

            <div class="np-block">
                <div class="setting-label">Choose an avatar</div>
                <div class="setting-desc">${np.avatarUrl ? 'Custom URL in use' : av.name}</div>
                <div class="avatar-grid">${catalog}</div>
            </div>

            ${editing ? `<button class="btn-primary" onclick="App.saveProfilePage()">Save</button>` : `<button class="btn-primary" onclick="App.createProfile()">Create Profile</button>`}
        `;
    },

    npSetName(value) {
        this._np.name = value;
        const title = document.querySelector('.np-preview-title');
        if (title) title.textContent = value.trim() || 'New profile';
    },

    npSetUrl(value) {
        this._np.avatarUrl = value.trim();
        this.renderAddProfile();
        const input = document.querySelector('#addProfileRoot .np-block .app-input');
        if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    },

    npSetAvatar(name) {
        this._np.avatarName = name;
        this._np.avatarUrl = '';
        this.renderAddProfile();
    },

    npSetPrimaryAddons(checked) {
        this._np.usePrimaryAddons = checked;
        this.renderAddProfile();
    },

    createProfile() {
        const profiles = Storage.getProfiles();
        if (profiles.length >= (Config.PROFILE_LIMIT || 3)) { this.openAddProfile(); return; }
        const preset = Config.ACCENT_PRESETS[profiles.length % Config.ACCENT_PRESETS.length];
        profiles.push({
            id: 'p' + Date.now(),
            name: this._np.name.trim() || this.nextProfileName(),
            isPrimary: profiles.length === 0,
            color: preset.color,
            avatarName: this._np.avatarName,
            avatarUrl: this._np.avatarUrl,
            usePrimaryAddons: this._np.usePrimaryAddons,
            pin: '',
            backgroundUrl: ''
        });
        Storage.saveProfiles(profiles);
        this.closeAddProfile();
    },

    openManageProfilesModal() {
        const profiles = Storage.getProfiles();
        const rows = profiles.map(p => `
            <div class="manage-row">
                ${this.profileAvatarHTML(p, 'small')}
                <span class="manage-name">${this.esc(p.name)}${p.isPrimary ? ' · PRIMARY' : ''}</span>
                <button class="btn-mini" onclick="App.editProfile('${this._sid(p.id)}')">Edit</button>
                ${profiles.length > 1 ? `<button class="btn-mini danger" onclick="App.deleteProfile('${this._sid(p.id)}')">Delete</button>` : ''}
            </div>
        `).join('');
        this.openModal(`
            <h3 class="modal-title">Manage Profiles</h3>
            <div class="manage-list">${rows}</div>
            <button class="btn-secondary" onclick="App.closeModal()">Done</button>
        `);
    },

    /* Full-page Edit (2026-10-26): Edit no longer opens a small
       name+avatar popup — it opens the SAME full form as Add
       Profile (name, custom avatar URL, avatar picker, and the
       Use Primary Addons row for secondary profiles), pre-filled,
       with Save instead of Create. Back returns to Manage
       Profiles, which lives on the picker screen. */
    editProfile(id) {
        this.openEditProfilePage(id);
    },

    openEditProfilePage(id) {
        const profile = Storage.getProfile(id);
        if (!profile) return;
        this.closeModal();
        this._editId = id;
        this._np = {
            name: profile.name || '',
            avatarName: profile.avatarName || Config.AVATAR_CATALOG[0].name,
            avatarUrl: profile.avatarUrl || '',
            usePrimaryAddons: !!profile.usePrimaryAddons
        };
        document.getElementById('profilePickerScreen').classList.add('hidden');
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('appViewport').classList.add('hidden');
        document.getElementById('floatingNav').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.remove('hidden');
        this.renderAddProfile();
    },

    closeEditProfilePage() {
        this._editId = null;
        document.getElementById('addProfileScreen').classList.add('hidden');
        document.getElementById('profilePickerScreen').classList.remove('hidden');
        this.openManageProfilesModal();
    },

    saveProfilePage() {
        const profile = Storage.getProfile(this._editId);
        if (!profile || !this._np) return;
        const profiles = Storage.getProfiles();
        const target = profiles.find(p => p.id === this._editId);
        if (!target) return;
        const name = (this._np.name || '').trim();
        if (name) target.name = name;
        target.avatarName = this._np.avatarName || target.avatarName;
        target.avatarUrl = this._np.avatarUrl || '';
        /* A primary profile never shares addons (its row is
           hidden), so its flag is forced off; a secondary
           follows the toggle. Other fields (id, isPrimary,
           color, pin, background) are preserved untouched. */
        target.usePrimaryAddons = target.isPrimary ? false : !!this._np.usePrimaryAddons;
        Storage.saveProfiles(profiles);
        this.renderProfiles();
        this.renderTopBar();
        this.closeEditProfilePage();
    },

    /* Delete rules (2026-10-26, his corrections):
       - Only 1 profile: no Delete button at all (the Manage
         modal hides it) — the last profile cannot be deleted.
       - 2+ profiles, deleting the primary: the first remaining
         profile becomes primary. If any remaining profile shares
         the primary's addons, a warning popup comes FIRST: on
         confirm, the primary's addon list is copied to the new
         primary (or unioned with its own live list if it was not
         sharing, so nothing is lost), and only then is the old
         primary deleted. A sharing profile's own stored key is
         stale by definition (its writes went to the primary),
         so it is never unioned back in. */
    deleteProfile(id) {
        const profiles = Storage.getProfiles();
        if (profiles.length <= 1) return;
        const target = profiles.find(p => p.id === id);
        if (!target) return;
        const remaining = profiles.filter(p => p.id !== id);
        if (target.isPrimary && remaining.some(p => p.usePrimaryAddons)) {
            const sharers = remaining.filter(p => p.usePrimaryAddons).map(p => p.name).join(', ');
            const next = remaining[0];
            this.openModal(`
                <h3 class="modal-title">Delete the primary profile?</h3>
                <p class="text-secondary">${this.esc(sharers)} use${remaining.filter(p => p.usePrimaryAddons).length > 1 ? '' : 's'} the primary profile's addons. Deleting it will copy that addon list to ${this.esc(next.name)}, which will become the new primary — nothing will be lost.</p>
                <div style="display:flex;gap:10px">
                    <button class="btn-secondary" style="color:#f87171; border-color:rgba(248,113,113,0.3)" onclick="App.deleteProfileConfirmed('${this._sid(id)}')">Delete anyway</button>
                    <button class="btn-secondary" onclick="App.openManageProfilesModal()">Cancel</button>
                </div>
            `);
            return;
        }
        if (!confirm('Delete this profile? Its settings will be removed.')) return;
        this._doDeleteProfile(id);
    },

    deleteProfileConfirmed(id) {
        this._doDeleteProfile(id);
    },

    _doDeleteProfile(id) {
        const profiles = Storage.getProfiles();
        const target = profiles.find(p => p.id === id);
        if (!target) return;
        /* Sync tombstone (2026-10-26): without this, the union
           merge resurrects the deleted profile from the other
           device's copy on the next sync. */
        try { if (typeof Sync !== 'undefined' && Sync.recordDeleted) Sync.recordDeleted('profiles', id, id); } catch (e) {}
        const remaining = profiles.filter(p => p.id !== id);
        const wasPrimary = !!target.isPrimary;
        const wasActive = Storage.getActiveProfileId() === id;
        /* Read the primary's addon list BEFORE deleting anything.
           For a primary, getAddonOwnerId returns itself, so this
           is its own live list. For a non-primary it is unused. */
        let primaryAddons = null;
        if (wasPrimary) {
            try { primaryAddons = Storage.getAddons(id) || []; } catch (e) { primaryAddons = []; }
        }
        /* Promote first remaining to primary (flag + sharing off)
           BEFORE writing its addon list, so saveAddons resolves
           to its own key, not the old primary's. */
        if (wasPrimary && remaining.length) {
            const next = remaining[0];
            const wasSharing = !!next.usePrimaryAddons;
            next.isPrimary = true;
            next.usePrimaryAddons = false;
            Storage.saveProfiles(remaining);
            if (primaryAddons && primaryAddons.length) {
                let own = [];
                if (!wasSharing) {
                    try { own = JSON.parse(localStorage.getItem('ganime_addons_' + next.id) || '[]') || []; } catch (e) { own = []; }
                }
                const seen = new Set(own.map(a => a.manifestUrl || a.id));
                const merged = own.slice();
                primaryAddons.forEach(a => {
                    const key = a.manifestUrl || a.id;
                    if (key && !seen.has(key)) { seen.add(key); merged.push(a); }
                });
                Storage.saveAddons(merged, next.id);
            }
        } else {
            Storage.saveProfiles(remaining);
        }
        for (const key of ['ganime_settings_', 'ganime_addons_', 'ganime_watched_', 'ganime_locallib_', 'ganime_tracking_', 'ganime_mylist_', 'ganime_resume_web_', 'ganime_unwatched_']) {
            localStorage.removeItem(key + id);
        }
        /* Purge this profile's TrackStore rows + queued tracker
           pushes (scoped by pid; other profiles untouched). */
        try { if (typeof TrackStore !== 'undefined' && TrackStore.deleteProfileData) TrackStore.deleteProfileData(id, (typeof Tracker !== 'undefined' && Tracker._scope) ? Tracker._scope().uid : null).catch(() => {}); } catch (e) {}
        try { if (typeof Tracker !== 'undefined' && Tracker.dropProfileOutbox) Tracker.dropProfileOutbox(id).catch(() => {}); } catch (e) {}
        /* Delete-done rule (2026-10-26 fix): a delete isn't done
           until its tombstone is in the cloud. Push right now
           instead of waiting for the 3s debounce — if it fails,
           the dirty flag plus the next sign-in pull send it.
           Guest deletes skip (pushOnly is signed-in-only). */
        try { if (typeof Sync !== 'undefined' && Sync.pushOnly) Sync.pushOnly().catch(() => {}); } catch (e) {}
        if (wasActive) {
            /* You deleted the profile you were using — back to
               the picker (the landing rule's home base), not a
               silent switch to somebody else's profile. */
            Storage.clearActiveProfileId();
            this.closeModal();
            const left = Storage.getProfiles();
            if (!left.length) { this.openAddProfile(); return; }
            this.showProfilePicker();
            return;
        }
        this.renderProfiles();
        this.openManageProfilesModal();
    },

    returnToProfilePicker() {
        this.showProfilePicker();
    },

    /* ---------- Device link (skeleton: shows a pairing code) ---------- */
    openDeviceLinkModal() {
        const code = 'GAN-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        this.openModal(`
            <h3 class="modal-title">Link with another device</h3>
            <p class="text-secondary">Open GAnime on your other device, choose "Link with another device", and enter this code:</p>
            <div class="device-code">${code}</div>
            <p class="text-secondary">Device linking is a skeleton in this build — the code is not verified yet.</p>
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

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
        const box = document.getElementById('tbSwap');
        if (!box) return;
        const profiles = Storage.getProfiles();
        const profile = Storage.getActiveProfile();
        if (!profile) { box.innerHTML = ''; return; }
        if (profiles.length <= 1) {
            /* Home avatar rule (2026-10-26): with a single profile
               there is no switcher to open, so the chip is a plain
               button straight to the picker page — no dropdown. */
            box.classList.remove('open');
            box.innerHTML = `<button class="tb-chip" title="Profiles" onclick="App.returnToProfilePicker()">${this.profileAvatarHTML(profile, 'tb-avatar')}<span class="tb-chip-name">${this.esc(profile.name)}</span></button>`;
            return;
        }
        const others = profiles.filter(p => p.id !== profile.id);
        box.innerHTML = `
            <button class="tb-chip" onclick="App.tbToggle(event)">${this.profileAvatarHTML(profile, 'tb-avatar')}<span class="tb-chip-name">${this.esc(profile.name)}</span><span class="tb-caret">▾</span></button>
            <span class="tb-alts">${others.map(p => `
                <button class="tb-alt" title="${this.esc(p.name)}" onclick="App.quickSwapProfile('${this._sid(p.id)}')">${this.profileAvatarHTML(p, 'tb-avatar')}<span class="tb-alt-name">${this.esc(p.name)}</span></button>`).join('')}
                <button class="tb-alt tb-alt-all" title="All profiles" onclick="App.returnToProfilePicker()">⋯</button>
            </span>`;
    },

    tbToggle(ev) {
        if (ev) ev.stopPropagation();
        const box = document.getElementById('tbSwap');
        if (!box) return;
        const opening = !box.classList.contains('open');
        box.classList.toggle('open', opening);
        if (opening) {
            const off = e => {
                if (!box.contains(e.target)) { this.tbClose(); document.removeEventListener('click', off); }
            };
            setTimeout(() => document.addEventListener('click', off), 0);
        }
    },

    tbClose() {
        const box = document.getElementById('tbSwap');
        if (box) box.classList.remove('open');
    },

    /* Top-bar logo click (his spec, 2026-10-24): play the FULL
       splash animation, refresh Home, and stay there. (The logo
       no longer opens the Profile page — that's the nav's
       Profile tab.) */
    logoHome() {
        this.tbClose();
        this.navigate('screen-home');
        window.scrollTo(0, 0);
        this.lastHomeFetch = 0;
        if (this.shellLaunched) this.loadLiveHome();
        this.replaySplash();
    },

    replaySplash() {
        const splash = document.getElementById('splashScreen');
        if (!splash) return;
        /* Restart the CSS animations by replacing the SVG node —
           a fresh node replays every keyframe from zero. */
        const svg = splash.querySelector('svg');
        if (svg) { const clone = svg.cloneNode(true); svg.replaceWith(clone); }
        document.documentElement.classList.remove('splash-skip');
        splash.classList.remove('hidden', 'splash-fading');
        clearTimeout(this._splashReplayTimer);
        this._splashReplayTimer = setTimeout(() => {
            splash.classList.add('splash-fading');
            setTimeout(() => {
                splash.classList.add('hidden');
                splash.classList.remove('splash-fading');
            }, 520);
        }, 1950);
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

    /* ---------- Calendar: day strip + week navigation + row list ---------- */
    calPool: null,        // live entries grouped by LOCAL DATE (YYYY-MM-DD); null = no data yet (skeletons)
    calLoading: false,      // a calendar fetch is in flight (prevents dupes)
    _calPoolAt: 0,          // when the shown pool was fetched / cached (drives the 30min rule mid-session)
    _calPoolWeek: '',       // Monday date-key of the week the pool covers (pools are per-week now)
    _calStale: false,       // cached pool older than 30min — show it, refresh behind it
    calFailed: false,       // last calendar fetch failed — tab visits retry, footer offers Retry
    calWeekOffset: 0,     // 0 = this week, -1 = last week, +1 = next week…
    calSelectedIdx: null, // 0 = Monday … 6 = Sunday (defaults to today)
    _calWeekCache: {},    // week -> {fetchedAt, ttl, data:{week,pool}} (RAM SWR)
    _calSeq: 0,           // sequence guard: only latest week fetch may paint/persist
    _calLoadingSeq: 0,
    _calLoadingWeek: '',
    _calFailedAt: 0,      // last calendar fetch failure (cooldown anchor)
    _calCooldownUntil: 0, // no auto-retry before this (60s min, honours 429 reset)
    _calPartial: false,   // shown week truncated at page cap
    _calFilter: null,     // all|upcoming|aired (per-profile persisted)
    _calTickTimer: null,  // 1-min countdown tick, calendar-visible only
    _calManualDay: false, // user picked a day (midnight rollover guard)
    _calSeenDay: '',      // last local date-key renderCalendar saw

    /* Local-date key (YYYY-MM-DD) for calendar pools. Local,
       not UTC: an episode airing Monday night IST must not
       land on Sunday via toISOString. */
    _calDateKey(date) {
        return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    },

    /* Calendar rebuild (2026-10-28): pools belong to ONE shown
       week — the Monday date-key of the week (offset weeks
       included). A pool from another week is never rendered. */
    _calWeekMonday() {
        const now = new Date();
        const monday = new Date(now);
        monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + this.calWeekOffset * 7);
        monday.setHours(0, 0, 0, 0);
        return monday;
    },

    /* Freshness windows (Test app parity): past weeks barely
       change, current week moves fast. */
    _calendarTtlMs(monday) {
        const m = monday || this._calWeekMonday();
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const thisMonday = new Date(today);
        thisMonday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        if (m.getTime() < thisMonday.getTime()) return 24 * 60 * 60 * 1000;
        if (m.getTime() > thisMonday.getTime()) return 15 * 60 * 1000;
        return 10 * 60 * 1000;
    },
    _calCooldownActive(now) { return (now || Date.now()) < (this._calCooldownUntil || 0); },
    /* Status derived from epoch at render — never baked strings. */
    _calEntryStatus(e, nowMs) {
        const at = e && Number(e.airingAt) ? Number(e.airingAt) * 1000 : null;
        if (!at) return { kind: 'unknown', label: '' };
        const diff = at - (nowMs || Date.now());
        if (diff > 0) {
            const mins = Math.round(diff / 60000);
            const label = mins < 60 ? 'In ' + Math.max(1, mins) + 'm'
                : mins < 1440 ? 'In ' + Math.floor(mins / 60) + 'h' + (mins % 60 ? ' ' + (mins % 60) + 'm' : '')
                : 'In ' + Math.floor(mins / 1440) + 'd' + (Math.floor((mins % 1440) / 60) ? ' ' + Math.floor((mins % 1440) / 60) + 'h' : '');
            return { kind: 'upcoming', label };
        }
        if (diff >= -30 * 60 * 1000) return { kind: 'airing', label: 'Airing now' };
        return { kind: 'aired', label: 'Aired' };
    },
    _calFilterValue() {
        if (this._calFilter) return this._calFilter;
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            const v = localStorage.getItem('ganime_cal_filter_' + pid);
            this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        } catch (e) { this._calFilter = 'all'; }
        return this._calFilter;
    },
    calSetFilter(v) {
        this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            localStorage.setItem('ganime_cal_filter_' + pid, this._calFilter);
        } catch (e) {}
        this.renderCalendar();
    },
    _calStartTick() {
        if (this._calTickTimer) return;
        this._calTickTimer = setInterval(() => {
            if (this.currentScreen !== 'screen-calendar') { this._calStopTick(); return; }
            this.renderCalendar();
        }, 60000);
    },
    _calStopTick() {
        if (this._calTickTimer) { clearInterval(this._calTickTimer); this._calTickTimer = null; }
    },

    _normalizeCalendarSnapshot(saved, week) {
        if (!saved || typeof saved !== 'object') return null;
        const env = this._unwrapCacheEnvelope(saved, Number(saved.at) || 0, this._calendarTtlMs());
        const data = env && env.data;
        if (!data || data.week !== week || !data.pool || typeof data.pool !== 'object' || Array.isArray(data.pool)) return null;
        /* v3 pools carry airingAt epochs. Older baked-string
           pools still render (sub fallback) but are forced stale
           so they rebuild with epochs behind the UI. */
        const baked = data.v !== 3;
        return { fetchedAt: baked ? 0 : (env.fetchedAt || 0), ttl: baked ? 0 : (env.ttl || this._calendarTtlMs()),
            data: { week, pool: data.pool, partial: !!data.partial }, legacy: !!env.legacy || baked };
    },

    _readCalendarSnapshot(week) {
        const ram = this._normalizeCalendarSnapshot(this._calWeekCache[week], week);
        if (ram) return ram;
        try {
            const snapshots = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
            let saved = snapshots && typeof snapshots === 'object' ? snapshots[week] : null;
            if (!saved) saved = JSON.parse(localStorage.getItem('ganime_cal_pool_v2') || 'null');
            const snap = this._normalizeCalendarSnapshot(saved, week);
            if (!snap) return null;
            this._calWeekCache[week] = this._cacheEnvelope(snap.data, snap.ttl, snap.fetchedAt);
            /* Legacy entries keep their original timestamp (or 0 =
               stale) and are healed into the envelope shape; they
               are shown instantly, then refreshed behind the UI. */
            if (snap.legacy) this._persistCalendarSnapshot(week, snap.data.pool, snap.fetchedAt, snap.ttl);
            return snap;
        } catch (e) { return null; }
    },

    _persistCalendarSnapshot(week, pool, fetchedAt, ttl, partial) {
        const envelope = this._cacheEnvelope({ week, pool, v: 3, partial: !!partial }, ttl || this._calendarTtlMs(), fetchedAt);
        this._calWeekCache[week] = envelope;
        let weeks = {};
        try {
            const parsed = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) weeks = parsed;
        } catch (e) {}
        weeks[week] = envelope;
        const entries = Object.entries(weeks).map(([key, value]) => {
            const snap = this._normalizeCalendarSnapshot(value, key);
            return snap ? [key, this._cacheEnvelope(Object.assign({ v: 3 }, snap.data), snap.ttl, snap.fetchedAt)] : null;
        }).filter(Boolean).sort((a, b) => (b[1].fetchedAt || 0) - (a[1].fetchedAt || 0));
        let kept = entries.slice(0, 5);
        const encode = list => JSON.stringify(Object.fromEntries(list));
        while (kept.length > 1 && encode(kept).length > 768 * 1024) kept.pop();
        this._storageSetWithEviction(localStorage, 'ganime_calendar_weeks', () => encode(kept), () => {
            try { localStorage.removeItem('ganime_cal_pool_v2'); } catch (e) {}
            kept = kept.slice(0, Math.max(1, Math.ceil(kept.length / 2)));
        });
        const keepKeys = new Set(kept.map(([key]) => key));
        Object.keys(this._calWeekCache).forEach(key => { if (!keepKeys.has(key) && key !== week) delete this._calWeekCache[key]; });
    },

    renderCalendar() {
        const root = document.getElementById('calendarRoot');
        if (!root) return;
        const now = new Date();
        /* Midnight rollover: tab left open overnight re-selects
           today unless the user manually picked a day today. */
        const todayKey = this._calDateKey(now);
        if (this._calSeenDay && this._calSeenDay !== todayKey) {
            this._calManualDay = false;
            if (this.calWeekOffset === 0) this.calSelectedIdx = (now.getDay() + 6) % 7;
        }
        this._calSeenDay = todayKey;
        if (this.calSelectedIdx === null) this.calSelectedIdx = (now.getDay() + 6) % 7;
        if (this.currentScreen === 'screen-calendar') this._calStartTick();
        const monday = this._calWeekMonday();
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const rangeLabel = monday.toLocaleString('en-US', { month: 'short', day: 'numeric' }) + ' – ' +
            sunday.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        /* Calendar fix (2026-10-28): pools are keyed by DATE,
           not weekday — weekday buckets showed the same titles
           on every week (next week = this week's shows) and the
           strip counts never changed across weeks. An old
           weekday-keyed pool is discarded, not rendered. */
        const week = this._calDateKey(monday);
        if (this._calPoolWeek !== week) this.calPool = null;
        if (!this.calPool) {
            const saved = this._readCalendarSnapshot(week);
            if (saved) {
                this.calPool = saved.data.pool;
                this._calPoolWeek = week;
                this._calPoolAt = saved.fetchedAt || 0;
                this._calPartial = !!saved.data.partial;
                this._calStale = !this._calPoolAt || Date.now() - this._calPoolAt > (saved.ttl || this._calendarTtlMs(monday));
            }
        }
        /* Calendar fix (2026-10-28): staleness is re-checked on
           every render, not just at cache-load time. Before,
           a pool loaded fresh stayed "fresh" for the whole
           session no matter how old it got, and a failed
           background refresh cleared the flag up front — so
           after one failure the calendar never tried AniList
           again. Now a >30min pool re-arms _calStale here,
           and only a successful fetch clears it. */
        if (this.calPool && (!this._calPoolAt || Date.now() - this._calPoolAt > this._calendarTtlMs(monday))) this._calStale = true;
        const pool = this.calPool || {};
        const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

        const strip = dayNames.map((name, i) => {
            const date = new Date(monday);
            date.setDate(monday.getDate() + i);
            const count = (pool[this._calDateKey(date)] || []).length;
            const isToday = date.toDateString() === now.toDateString();
            return `
                <button class="cal2-day ${i === this.calSelectedIdx ? 'selected' : ''} ${isToday ? 'is-today' : ''}" onclick="App.calSelect(${i})">
                    <span class="cal2-day-name">${name}</span>
                    <span class="cal2-day-date">${date.getDate()}</span>
                    <span class="cal2-day-count">${!this.calPool ? '-' : (count ? count + (count === 1 ? ' show' : ' shows') : '—')}</span>
                </button>`;
        }).join('');

        const selectedDate = new Date(monday);
        selectedDate.setDate(monday.getDate() + this.calSelectedIdx);
        const calFilter = this._calFilterValue();
        const nowMs = Date.now();
        const entries = (pool[this._calDateKey(selectedDate)] || []).slice()
            .sort((a, b) => (Number(a.airingAt) || 0) - (Number(b.airingAt) || 0) || (a.minutes || 0) - (b.minutes || 0))
            .filter(e => {
                if (calFilter === 'all') return true;
                const kind = this._calEntryStatus(e, nowMs).kind;
                return calFilter === 'upcoming' ? (kind === 'upcoming' || kind === 'airing') : kind === 'aired';
            });
        /* Layout Phase 3: no fake titles, ever. No pool + no
           failure = still loading -> skeletons. No pool +
           failure = no rows (the footer carries the error +
           Retry). A pool with an empty day = the honest
           "No releases" line. */
        const skelRow = `<div class="cal2-row cal2-skel"><div class="cal2-thumb"></div><div class="cal2-info"><div class="skl-line w70"></div><div class="skl-line w40"></div></div></div>`;
        let rows;
        if (!this.calPool && !this.calFailed) {
            rows = skelRow + skelRow + skelRow + skelRow;
        } else if (entries.length) {
            rows = entries.map(e => { const st = this._calEntryStatus(e, nowMs);
                const sub = e.airingAt ? ((e.episode ? 'EP ' + e.episode + ' · ' : 'Next EP · ') + new Date(e.airingAt * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) : (e.sub || '');
                return `
            <div class="cal2-row ${st.kind === 'aired' ? 'cal2-aired' : ''}" ${e.id ? `onclick="App.openDetails('${this._sid(e.id)}')"` : ''}>
                <div class="cal2-thumb" ${e.id ? `onmouseenter="App.hoverIn(this,'${this._sid(e.id)}')" onmouseleave="App.hoverOut()"` : ''}
                    style="background:linear-gradient(150deg, hsl(${e.hue} 65% 42%), hsl(${e.hue + 40} 70% 26%))">${this._safeImgUrl(e.poster) ? `<img class="cal-poster-img" src="${this._safeImgUrl(e.poster)}" alt="" loading="lazy">` : `<span>${this.esc(String(e.name||'?').charAt(0))}</span>`}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(e.name)}</div>
                    <div class="cal2-sub">${this.esc(sub)}</div>
                </div>
                ${st.label ? `<span class="cal2-pill cal2-pill-${st.kind}">${this.esc(st.label)}</span>` : ''}
                <span class="cal2-chevron">›</span>
            </div>`; }).join('');
        } else if (!this.calPool) {
            rows = '';
        } else {
            rows = '<div class="cal-none">' + (calFilter === 'all' ? 'No releases this day in the current data.' : 'No ' + calFilter + ' releases this day.') + '</div>';
        }

        root.innerHTML = `
            <div class="panel-title">Anime Release Calendar</div>
            <div class="cal2-nav">
                <button class="cal2-arrow" onclick="App.calNav(-1)">‹</button>
                <div class="cal2-range">${rangeLabel}${this.calWeekOffset === 0 ? ' · This week' : ''}</div>
                <button class="cal2-arrow" onclick="App.calNav(1)">›</button>
                ${selectedDate.toDateString() !== now.toDateString() ? '<button class="btn-mini" onclick="App.calToday()">Today</button>' : ''}
                <button class="btn-mini cal2-refresh" onclick="App.refreshCalendar()" title="Refresh schedule">↻</button>
            </div>
            <div class="cal2-strip">${strip}</div>
            <div class="cal2-filters">${['all', 'upcoming', 'aired'].map(f => `<button class="cal2-filter ${calFilter === f ? 'active' : ''}" onclick="App.calSetFilter('${f}')">${f === 'all' ? 'All' : f === 'upcoming' ? 'Upcoming' : 'Aired'}</button>`).join('')}</div>
            <div class="section-label" style="margin-top:18px">${selectedDate.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}${this.calPool ? ' · ANILIST' + (this._calPartial ? ' (PARTIAL)' : '') + (this._calPoolAt ? ' · UPDATED ' + (Math.max(0, Math.round((Date.now() - this._calPoolAt) / 60000)) < 1 ? 'JUST NOW' : Math.round((Date.now() - this._calPoolAt) / 60000) + 'M AGO') : ' · SAVED SCHEDULE') : ''}</div>
            <div class="cal2-rows">${rows}</div>
            ${this.calPool
                ? ''
                : (this.calFailed
                    ? `<p class="text-secondary" style="margin-top:14px">Couldn't load the live schedule - AniList may be rate-limiting.</p>
                       <button class="btn-primary" style="max-width:220px; margin-top:6px" onclick="App.retryCalendar()">↻ Retry Live Calendar</button>`
                    : '')}`;
        if ((!this.calPool || this._calStale) && !this.calLoading && !this._calCooldownActive()) {
            this.loadLiveCalendar();
        }
    },

    calNav(dir) {
        this.calWeekOffset += dir;
        this._calSeq++;
        this.calLoading = false;
        /* Cooldown survives navigation: week-hopping during a
           429 must not hammer AniList. Explicit Retry bypasses. */
        this.renderCalendar();
    },

    calSelect(idx) {
        this.calSelectedIdx = idx;
        this._calManualDay = true;
        this.renderCalendar();
    },

    calToday() {
        this.calWeekOffset = 0;
        this.calSelectedIdx = (new Date().getDay() + 6) % 7;
        this._calManualDay = false;
        this._calSeq++;
        this.calLoading = false;
        this.renderCalendar();
    },

    retryCalendar() {
        this.calFailed = false;
        this._calCooldownUntil = 0;
        this._calSeq++;
        this.calLoading = false;
        this._calStale = true;
        this.renderCalendar();
        if (!this.calLoading) this.loadLiveCalendar(true);
    },

    refreshCalendar() {
        this._calCooldownUntil = 0;
        this._calStale = true;
        this.loadLiveCalendar(true);
    },

    async loadLiveCalendar(force) {
        if (!force && this._calCooldownActive()) return;
        const monday = this._calWeekMonday();
        const week = this._calDateKey(monday);
        if (this.calLoading && this._calLoadingWeek === week) return;
        const seq = ++this._calSeq;
        this._calLoadingSeq = seq;
        this._calLoadingWeek = week;
        this.calLoading = true;
        try {
            /* Rebuild (2026-10-28): fetch the SHOWN week's actual
               schedule (every episode airing that week), not the
               top-50 popular list — the old source is why whole
               days like Nov 4 came up empty. Window is local
               Monday 00:00 to next Monday 00:00, as unix seconds. */
            const startSec = Math.floor(monday.getTime() / 1000);
            const followingMonday = new Date(monday);
            followingMonday.setDate(monday.getDate() + 7);
            const endSec = followingMonday.getTime() / 1000;
            const result = await AniList.weekSchedules(startSec, endSec);
            const rows = (result && result.rows) || [];
            if (seq !== this._calSeq || week !== this._calDateKey(this._calWeekMonday())) return;
            /* Thin calendar seeds: fetchedAt 0 = stale, so Details
               enriches via ensureTitle; never downgrade a fresh
               rich title already cached. */
            this.cacheTitles(rows.map(r => r.media).filter(t => t && (!this.titleCache[t.id] || this._titleIsStale(this.titleCache[t.id]))), { fetchedAt: 0 });
            const grouped = {};
            rows.forEach(r => {
                const t = r.media;
                if (!t) return;
                const d = new Date(r.airingAt * 1000);
                const key = this._calDateKey(d);
                if (!grouped[key]) grouped[key] = [];
                grouped[key].push({
                    name: t.title, episode: r.episode || null,
                    airingAt: r.airingAt, scheduleId: r.scheduleId != null ? r.scheduleId : null,
                    hue: t.hue, poster: t.poster, id: t.id
                });
            });
            Object.values(grouped).forEach(list => list.sort((a, b) => a.airingAt - b.airingAt));
            /* Success counts even if nothing had a next episode:
               an empty (truthy) pool stops renderCalendar from
               refetching on every nav click. Only non-empty pools
               are persisted, so an empty one never blocks a fresh
               fetch next session; the v2 cache carries a
               timestamp for the 6h / 30min rules. */
            this.calPool = grouped;
            this.calFailed = false;
            this._calFailedAt = 0;
            this._calCooldownUntil = 0;
            this._calPartial = !!(result && result.partial);
            /* Calendar fix (2026-10-28): the stale flag clears
               ONLY here, on success. Clearing it up front meant
               a failed refresh left the pool looking fresh, so
               the calendar never retried AniList again. */
            this._calPoolAt = Date.now();
            this._calStale = false;
            this._calPoolWeek = week;
            if (Object.keys(grouped).length) this._persistCalendarSnapshot(week, grouped, this._calPoolAt, this._calendarTtlMs(monday), this._calPartial);
            else this._calWeekCache[week] = this._cacheEnvelope({ week, pool: grouped, v: 3, partial: this._calPartial }, this._calendarTtlMs(monday), this._calPoolAt);
            this.renderCalendar();
        } catch (e) {
            if (seq !== this._calSeq || week !== this._calDateKey(this._calWeekMonday())) return;
            /* No pool -> skeletons give way to the error text +
               Retry; a cached pool stays on screen untouched and
               the next tab visit retries automatically (the
               stale flag survives the failure, so the trigger
               in renderCalendar fires again). */
            this.calFailed = true;
            this._calFailedAt = Date.now();
            /* Cooldown: 60s minimum, honour AniList 429 reset. */
            const gwBlock = (typeof AniList !== 'undefined' && AniList._gw && AniList._gw.blockedUntil) || 0;
            this._calCooldownUntil = Math.max(Date.now() + 60000, gwBlock, (e && e.blockedUntil) || 0);
            this.renderCalendar();
        } finally {
            if (this._calLoadingSeq === seq) {
                this.calLoading = false;
                this._calLoadingWeek = '';
            }
            if (seq === this._calSeq && week !== this._calDateKey(this._calWeekMonday())) this.renderCalendar();
        }
    },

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
        const prev = this.currentScreen;
        if (prev && prev !== 'screen-details' && prev !== 'screen-streams' && prev !== screenId) this._returnScreen = prev;
        this.currentScreen = screenId;
        if (screenId !== 'screen-calendar') this._calStopTick();
        this.hoverOut();
        if (screenId === 'screen-search' && !this.searchReady) this.renderSearch();
        // Continue Watching reflects the watched store EVERY time
        // Home is entered — it used to render only once at launch,
        // so episodes marked in Details never showed up here.
        if (screenId === 'screen-home') this.renderContinueWatching();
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

    /* ---------- Home (Stage 4) ---------- */
    heroIndex: 0,
    heroTimer: null,
    currentTitleId: null,

    titleCache: {},
    _titleCacheMeta: {}, // id -> {fetchedAt, ttl, lastAccess, bytes, richness}
    _titleAccessSeq: 0,
    _titlePersistTimer: null,
    _ensureTitleInFlight: {},
    heroList: null,      // live hero titles (AniList); null = sample fallback
    liveRails: null,     // live rails (AniList); null = not loaded yet
    homeLiveFailed: false, // true only after a fetch round produced nothing
    homeRefreshFailed: false, // a background refresh failed while old rails stay on screen
    _homeFetching: false, // in-flight guard (lastHomeFetch stamps only on success now)

    /* ---------- Cache envelopes / TTL / LRU (item 12) ----------
       Persisted caches use {v, fetchedAt, ttl, data}. Legacy
       shapes are read with their old timestamp when one exists,
       otherwise fetchedAt=0 (stale), shown instantly where SWR
       applies, and rewritten in envelope form. */
    _cacheEnvelope(data, ttl, fetchedAt) {
        return { v: 2, fetchedAt: Number(fetchedAt) || 0, ttl: Number(ttl) || 0, data };
    },

    _unwrapCacheEnvelope(value, legacyFetchedAt, legacyTtl) {
        if (!value || typeof value !== 'object') return null;
        if (Object.prototype.hasOwnProperty.call(value, 'data') &&
            (Object.prototype.hasOwnProperty.call(value, 'fetchedAt') || Object.prototype.hasOwnProperty.call(value, 'ttl'))) {
            return { data: value.data, fetchedAt: Number(value.fetchedAt) || 0, ttl: Number(value.ttl) || 0, legacy: false };
        }
        return { data: value, fetchedAt: Number(legacyFetchedAt) || 0, ttl: Number(legacyTtl) || 0, legacy: true };
    },

    _isQuotaError(e) {
        return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    },

    /* Quota-safe storage write: evict disposable cache once and
       retry once. Never throws into UI/render paths. */
    _storageSetWithEviction(storage, key, value, evict) {
        const payload = () => (typeof value === 'function' ? value() : value);
        try { storage.setItem(key, payload()); return true; } catch (e) {
            if (!this._isQuotaError(e)) return false;
        }
        try { if (evict) evict(); } catch (e) {}
        try { storage.setItem(key, payload()); return true; } catch (e) { return false; }
    },

    _evictDisposableLocalCaches(exceptKey) {
        try { localStorage.removeItem('ganime_cal_pool_v2'); } catch (e) {}
        if (exceptKey !== 'ganime_calendar_weeks') {
            try {
                const weeks = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
                const entries = Object.entries(weeks || {}).sort((a, b) =>
                    ((b[1] && (b[1].fetchedAt || b[1].at)) || 0) - ((a[1] && (a[1].fetchedAt || a[1].at)) || 0));
                localStorage.setItem('ganime_calendar_weeks', JSON.stringify(Object.fromEntries(entries.slice(0, 1))));
            } catch (e) { try { localStorage.removeItem('ganime_calendar_weeks'); } catch (e2) {} }
        }
        if (exceptKey !== 'ganime_home_snapshot') {
            try { localStorage.removeItem('ganime_home_snapshot'); } catch (e) {}
        }
    },

    _titleMeaningful(v) {
        if (v === null || v === undefined || v === '' || v === 0 || v === '—' || v === 'Loading…') return false;
        if (Array.isArray(v)) return v.length > 0;
        return true;
    },

    _titleRichness(t) {
        if (!t || t.isPlaceholder) return 0;
        const weights = { malId: 2, anilistId: 2, poster: 2, cover: 1, posterXL: 1, synopsis: 2,
            genres: 1, studio: 1, trailerId: 1, nextEp: 1, nextRelease: 1, score: 1, scorePct: 1,
            year: 1, eps: 1, status: 1, format: 1, season: 1, duration: 1, titleRomaji: 1 };
        return Object.entries(weights).reduce((sum, [k, w]) => sum + (this._titleMeaningful(t[k]) ? w : 0), 0);
    },

    _mergeTitle(oldTitle, incoming) {
        if (!oldTitle) return incoming;
        if (!incoming) return oldTitle;
        if (oldTitle.isPlaceholder && !incoming.isPlaceholder) return incoming;
        if (incoming.isPlaceholder && !oldTitle.isPlaceholder) return oldTitle;
        const incomingRichness = this._titleRichness(incoming);
        const oldRichness = this._titleRichness(oldTitle);
        const merged = Object.assign({}, oldTitle);
        Object.entries(incoming).forEach(([k, v]) => {
            if (!this._titleMeaningful(v)) return;
            /* A thin seed (CW/library/collection meta) may fill
               gaps, but must never overwrite richer AniList data.
               Equally rich/newer records update dynamic fields. */
            if (incomingRichness >= oldRichness || !this._titleMeaningful(merged[k])) merged[k] = v;
        });
        if (!merged.isPlaceholder && incoming.isPlaceholder) delete merged.isPlaceholder;
        return merged;
    },

    _titleTtlMs(t) {
        if (!t || t.isPlaceholder || this._titleRichness(t) < 6) return 0;
        if (t.status === 'RELEASING' || t.nextEp || t.nextRelease) return 6 * 60 * 60 * 1000;
        if (t.status === 'NOT_YET_RELEASED') return 24 * 60 * 60 * 1000;
        if (t.status === 'FINISHED' || t.status === 'CANCELLED') return 7 * 24 * 60 * 60 * 1000;
        return 24 * 60 * 60 * 1000;
    },

    _titleIsStale(t, now) {
        if (!t || t.isPlaceholder || this._titleRichness(t) < 6) return true;
        const meta = this._titleCacheMeta[t.id];
        if (!meta || !meta.fetchedAt || !meta.ttl) return true;
        const at = now || Date.now();
        if (t.nextRelease && new Date(t.nextRelease).getTime() <= at) return true;
        return at - meta.fetchedAt > meta.ttl;
    },

    _titleBytes(t) {
        try { return JSON.stringify(t).length * 2; } catch (e) { return 2048; }
    },

    _touchTitle(id) {
        const meta = this._titleCacheMeta[id];
        if (meta) {
            meta.lastAccess = ++this._titleAccessSeq;
            this._scheduleTitleCachePersist();
        }
    },

    _pruneTitleCache(protectId) {
        const maxEntries = 300;
        const maxBytes = 1536 * 1024;
        let ids = Object.keys(this.titleCache);
        let bytes = ids.reduce((sum, id) => sum + ((this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id])), 0);
        if (ids.length <= maxEntries && bytes <= maxBytes) return;
        ids.sort((a, b) => ((this._titleCacheMeta[a] && this._titleCacheMeta[a].lastAccess) || 0) -
            ((this._titleCacheMeta[b] && this._titleCacheMeta[b].lastAccess) || 0));
        for (const id of ids) {
            if (ids.length <= maxEntries && bytes <= maxBytes) break;
            if (id === protectId || id === this.currentTitleId) continue;
            bytes -= (this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id]);
            delete this.titleCache[id];
            delete this._titleCacheMeta[id];
            ids = ids.filter(x => x !== id);
        }
    },

    _scheduleTitleCachePersist() {
        if (this._titlePersistTimer) return;
        const schedule = (typeof setTimeout === 'function') ? setTimeout : null;
        if (!schedule) { this._persistTitleCache(); return; }
        this._titlePersistTimer = schedule(() => {
            this._titlePersistTimer = null;
            this._persistTitleCache();
        }, 250);
    },

    _persistTitleCache() {
        try {
            const ranked = Object.keys(this.titleCache)
                .filter(id => this.titleCache[id] && !this.titleCache[id].isPlaceholder)
                .sort((a, b) => ((this._titleCacheMeta[b] && this._titleCacheMeta[b].lastAccess) || 0) -
                    ((this._titleCacheMeta[a] && this._titleCacheMeta[a].lastAccess) || 0));
            const build = limit => {
                const entries = {};
                const meta = {};
                let bytes = 0;
                for (const id of ranked) {
                    if (Object.keys(entries).length >= limit) break;
                    const size = (this._titleCacheMeta[id] && this._titleCacheMeta[id].bytes) || this._titleBytes(this.titleCache[id]);
                    if (Object.keys(entries).length && bytes + size > 512 * 1024) continue;
                    entries[id] = this.titleCache[id];
                    meta[id] = this._titleCacheMeta[id] || { fetchedAt: 0, ttl: 0, lastAccess: 0, bytes: size, richness: this._titleRichness(this.titleCache[id]) };
                    bytes += size;
                }
                return JSON.stringify(this._cacheEnvelope({ entries, meta }, 7 * 24 * 60 * 60 * 1000, Date.now()));
            };
            let limit = 120;
            let payload = build(limit);
            const ok = this._storageSetWithEviction(sessionStorage, 'ganime_title_cache', () => payload, () => {
                limit = Math.max(10, Math.floor(limit / 2));
                payload = build(limit);
            });
            if (!ok) {
                /* Final smaller attempt; failure is silent by design. */
                try { sessionStorage.setItem('ganime_title_cache', build(20)); } catch (e) {}
            }
        } catch (e) { /* cache persistence is optional */ }
    },

    cacheTitles(list, opts) {
        const options = opts || {};
        let changed = false;
        (list || []).forEach(incoming => {
            if (!incoming || !incoming.id) return;
            const id = incoming.id;
            const old = this.titleCache[id];
            const merged = this._mergeTitle(old, incoming);
            this.titleCache[id] = merged;
            const oldMeta = this._titleCacheMeta[id] || {};
            const incomingRichness = this._titleRichness(incoming);
            const fetchedAt = Object.prototype.hasOwnProperty.call(options, 'fetchedAt')
                ? (Number(options.fetchedAt) || 0)
                : (incomingRichness >= 6 ? Date.now() : (oldMeta.fetchedAt || 0));
            this._titleCacheMeta[id] = {
                fetchedAt,
                ttl: fetchedAt ? (Number(options.ttl) || this._titleTtlMs(merged)) : 0,
                lastAccess: ++this._titleAccessSeq,
                bytes: this._titleBytes(merged),
                richness: this._titleRichness(merged)
            };
            changed = true;
            this._pruneTitleCache(id);
        });
        /* Debounced: library rendering may call this per card;
           one envelope write replaces hundreds of serialisations. */
        if (changed && options.persist !== false) this._scheduleTitleCachePersist();
    },

    loadTitleCache() {
        try {
            const raw = sessionStorage.getItem('ganime_title_cache');
            if (!raw) return;
            const parsed = JSON.parse(raw);
            const env = this._unwrapCacheEnvelope(parsed, 0, 0);
            const data = env && env.data;
            if (!data || typeof data !== 'object') return;
            const entries = (!env.legacy && data.entries && typeof data.entries === 'object') ? data.entries : data;
            const meta = (!env.legacy && data.meta && typeof data.meta === 'object') ? data.meta : {};
            Object.values(entries).forEach(t => {
                if (!t || !t.id) return;
                const m = meta[t.id] || {};
                this.cacheTitles([t], {
                    fetchedAt: env.legacy ? 0 : (Number(m.fetchedAt) || 0),
                    ttl: Number(m.ttl) || 0,
                    persist: false
                });
                if (m.lastAccess) {
                    this._titleCacheMeta[t.id].lastAccess = Number(m.lastAccess) || this._titleCacheMeta[t.id].lastAccess;
                    this._titleAccessSeq = Math.max(this._titleAccessSeq, this._titleCacheMeta[t.id].lastAccess);
                }
            });
            this._pruneTitleCache();
            /* Heal legacy plain-map cache into an envelope. Its
               entries remain stale (fetchedAt=0) until refetched. */
            this._scheduleTitleCachePersist();
        } catch (e) {}
    },

    /* Cold-boot hydration / stale-title refresh. Fresh rich
       titles are served from cache even without a MAL id; stale,
       thin, placeholder and air-passed titles refetch once
       (single-flight), with stale data retained on failure. */
    async ensureTitle(id, force) {
        if (!id) return null;
        const cached = this.titleCache[id];
        if (!force && cached && !this._titleIsStale(cached)) {
            this._touchTitle(id);
            return cached;
        }
        if (this._ensureTitleInFlight[id]) return this._ensureTitleInFlight[id];
        const job = (async () => {
            if (typeof AniList !== 'undefined' && typeof AniList.byId === 'function') {
                try {
                    const media = await AniList.byId(id);
                    if (media) {
                        this.cacheTitles([media]);
                        return this.titleCache[id] || media;
                    }
                } catch (e) { /* stale/placeholder already renders */ }
            }
            return this.titleById(id);
        })();
        this._ensureTitleInFlight[id] = job;
        try { return await job; }
        finally { if (this._ensureTitleInFlight[id] === job) delete this._ensureTitleInFlight[id]; }
    },

    titleById(id) {
        if (!id) return null;
        if (this.titleCache[id]) {
            this._touchTitle(id);
            return this.titleCache[id];
        }
        const sample = Config.SAMPLE_TITLES.find(t => t.id === id);
        if (sample) return sample;
        /* NEVER fall back to SAMPLE_TITLES[0] — that substitution
           is exactly the refresh-shows-Frieren bug. An unknown id
           renders as "Loading…" until ensureTitle() fills it in. */
        const numId = parseInt(String(id).replace(/^a/, ''), 10) || null;
        return {
            id, anilistId: numId, title: 'Loading…', poster: '', cover: '',
            year: '', score: '', eps: 0, type: 'TV', synopsis: '', genres: [],
            hue: ((numId || 1) * 47) % 360, isPlaceholder: true
        };
    },

    heroTitles() {
        if (this.heroList && this.heroList.length) return this.heroList;
        return Config.HERO_IDS.map(id => this.titleById(id));
    },

    posterArt(t, cls, inner) {
        const bg = `background:linear-gradient(155deg, hsl(${t.hue} 65% 44%), hsl(${t.hue + 45} 72% 24%))`;
        const _poster = this._safeImgUrl(t.poster);
        if (_poster) {
            /* Tracker layer Phase 4: a failed poster used to sit
               as a blank gradient forever. onerror now retries
               ONCE with a cache-busted URL (a stale edge cache
               serving a 404 is the common transient failure), then
               swaps to the letter tile. decoding="async" keeps
               image decode off the scroll path; loading="lazy"
               was already there. The tile already reserves its
               shape via .poster-art { aspect-ratio: 2/3 }, so no
               layout jump while the image loads. */
            const letter = this.esc((t.title || '?').charAt(0));
            return `<div class="poster-art ${cls || ''}" style="${bg}">${inner || ''}<img class="poster-img" src="${_poster}" alt="" loading="lazy" decoding="async" data-letter="${this.esc(letter)}" onerror="App._posterImgError(this)"></div>`;
        }
        return `<div class="poster-art ${cls || ''}" style="${bg}">${inner || ''}<span>${this.esc(String(t.title||'?').charAt(0))}</span></div>`;
    },

    /* Poster failure handler for posterArt tiles (Phase 4).
       First failure: one cache-busted retry, same URL + a query
       flag (new cache key, so a stale edge 404 doesn't repeat).
       Second failure: drop the broken img and append the letter
       span — exactly the no-poster tile, badge (if any) intact.
       The tile's lettered flag stops any duplicate span. */
    _posterImgError(img) {
        if (!img || !img.parentElement) return;
        const tile = img.parentElement;
        if (!img.dataset.retried) {
            img.dataset.retried = '1';
            img.src = img.src + (img.src.indexOf('?') !== -1 ? '&' : '?') + 'ganime-retry=1';
            return;
        }
        if (tile.dataset.lettered) return;
        tile.dataset.lettered = '1';
        if (img.remove) img.remove();
        else img.style.display = 'none';
        const s = document.createElement('span');
        s.textContent = (img.dataset && img.dataset.letter) || '?';
        tile.appendChild(s);
    },

    posterCardHTML(t, badgeHTML) {
        return `
            <div class="poster-card" data-tid="${this._sid(t.id)}" onclick="App.openDetails('${this._sid(t.id)}')"
                tabindex="0" role="button" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.openDetails('${this._sid(t.id)}');}"
                onmouseenter="App.hoverIn(this,'${this._sid(t.id)}')" onmouseleave="App.hoverOut()">
                ${this.posterArt(t, '', badgeHTML)}
                <div class="poster-title">${this.esc(t.title)}</div>
                <div class="poster-meta">★ ${t.score} · ${t.year}</div>
            </div>`;
    },

    /* ---------- Hover info panel (desktop, works everywhere) ---------- */
    hoverIn(el, id) {
        if (!window.matchMedia || !window.matchMedia('(pointer: fine)').matches) return;
        const t = this.titleById(id);
        const panel = document.getElementById('hoverPanel');
        if (!t || !panel || !el) return;
        const seasonLine = t.season
            ? t.season.charAt(0) + t.season.slice(1).toLowerCase() + ' ' + t.year
            : String(t.year);
        let airingLine;
        if (t.nextEp && t.nextRelease) {
            const ms = new Date(t.nextRelease).getTime() - Date.now();
            const days = Math.floor(ms / 86400000);
            const hrs = Math.floor((ms % 86400000) / 3600000);
            airingLine = ms > 0
                ? `EP ${t.nextEp} airing in ${days > 0 ? days + 'd ' : ''}${hrs}h`
                : `EP ${t.nextEp} just aired`;
        } else {
            airingLine = t.scorePct ? '★ ' + t.scorePct + '%' : '★ ' + t.score;
        }
        const formatLabel = { TV: 'TV Show', MOVIE: 'Movie', TV_SHORT: 'TV Short', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' }[t.format] || t.type;
        const countLine = t.type === 'Movie'
            ? formatLabel + (t.duration ? ' • ' + t.duration + ' min' : '')
            : formatLabel + (this.episodeTotal(t) ? ' • ' + this.episodeTotal(t) + ' episodes' : ' • Ongoing');
        panel.innerHTML = `
            <div class="hover-season">${seasonLine}</div>
            <div class="hover-score">${airingLine}</div>
            ${t.studio ? `<div class="hover-studio">${this.esc(t.studio)}</div>` : ''}
            <div class="hover-count">${countLine}</div>
            ${(t.genres && t.genres.length) ? `<div class="hover-genres">${t.genres.map(g => `<span class="hover-pill">${this.esc(String(g).toLowerCase())}</span>`).join('')}</div>` : ''}`;
        const rect = el.getBoundingClientRect();
        const pw = 240, ph = 190;
        let left = rect.right + 12;
        if (left + pw > window.innerWidth - 8) left = rect.left - pw - 12;
        if (left < 8) left = 8;
        let top = rect.top;
        if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
        if (top < 8) top = 8;
        panel.style.left = left + 'px';
        panel.style.top = top + 'px';
        panel.classList.remove('hidden');
    },

    hoverOut() {
        const panel = document.getElementById('hoverPanel');
        if (panel) panel.classList.add('hidden');
    },

    renderHome() {
        this.renderHero();
        this.renderContinueWatching();
        this.renderCollections();
        this.renderRails();
        this.loadLiveHome();
    },

    /* Continue Watching is REAL now: it lists only titles the user
       has marked episodes on (the eye / tick), newest activity
       first — no watched titles, no section. Data comes from the
       watched store's meta snapshots, so cards render even before
       AniList rails land. */
    renderContinueWatching() {
        const cw = document.getElementById('homeContinueWatching');
        if (!cw) return;
        const prefs = Storage.getSettings();
        if (prefs.showContinueWatching === false) { cw.innerHTML = ''; return; }
        cw.dataset.style = prefs.continueWatchingStyle || 'wide';
        const resumes = Storage.resumePositions();
        const map = Storage.getWatched();
        let entries = [...new Set([...Object.keys(map), ...Object.keys(resumes)])]
            .map(id => ({ id, eps: map[id]?.eps || [], resume: resumes[id], meta: resumes[id]?.meta || map[id]?.meta, updatedAt: Math.max(map[id]?.updatedAt || 0, resumes[id]?.at || 0) }))
            .filter(e => e.eps.length || e.resume)
            .sort((a, b) => b.updatedAt - a.updatedAt);
        /* Tracking merge: with AniList connected, its Watching and
           Rewatching progress joins in — the shown count is the
           further-along of local marks and tracker progress.
           The Tracking page's Data Source selector (Fix 8b) gates
           this: 'tracked' merges as below; 'cloud' shows only the
           app's own store (the future GAnime Cloud source). */
        if ((Storage.getSettings().continueWatchingSource || 'tracked') === 'tracked' && this.activeTrackerName() !== 'Local') {
            if ((!this.trackingLists || this.trackingListsProvider !== this.activeTrackerName() || Date.now() - this.trackingListsAt > 60000) && !this.trackingFetch) {
                this.fetchTrackingLists().then(lists => { if (lists && this.currentScreen === 'screen-home' && this.trackingListsProvider === this.activeTrackerName() && Date.now() - this.trackingListsAt < 60000) this.renderContinueWatching(); });
            }
            if (this.trackingLists && this.trackingListsProvider === this.activeTrackerName()) {
                const byId = {};
                entries.forEach(e => { byId[e.id] = e; });
                ['CURRENT', 'REPEATING'].forEach(key => {
                    const g = this.trackingLists[key];
                    if (!g) return;
                    (g.entries || []).forEach(le => {
                        if (!le.progress || !le.media) return;
                        const id = le.media.id;
                        const meta = { title: le.media.title, poster: le.media.poster, cover: le.media.cover, total: this.episodeTotal(le.media), anilistId: le.media.anilistId, year: le.media.year, hue: le.media.hue };
                        if (byId[id]) {
                            byId[id].trackerProgress = Math.max(byId[id].trackerProgress || 0, le.progress);
                            if (le.updatedAt) byId[id].updatedAt = Math.max(byId[id].updatedAt || 0, le.updatedAt * 1000);
                            if (!byId[id].meta) byId[id].meta = meta;
                        } else {
                            const ne = { id, eps: [], trackerProgress: le.progress, updatedAt: le.updatedAt ? le.updatedAt * 1000 : 1, meta };
                            entries.push(ne); byId[id] = ne;
                        }
                    });
                });
                entries.sort((a, b) => b.updatedAt - a.updatedAt);
            }
        }
        /* Completed titles leave Continue Watching (2026-10-28):
           a finished series is not something to continue. The
           math matches the card's own done rule (total known +
           watched >= total); unknown totals never count as done,
           so those titles stay. Runs after the tracker merge, so
           a tracker push that completes a title hides it too. */
        entries = entries.filter(e => {
            const meta = e.meta || {};
            const t = this.titleCache[e.id] || {};
            const total = Math.max(meta.total || 0, this.episodeTotal(t), t.nextEp || 0, meta.nextEp || 0);
            const watchedCount = Math.max(e.eps.length, e.trackerProgress || 0);
            return e.resume || !(total && watchedCount >= total);
        });
        /* P2 CW dismiss: hide-until-update, local per profile.
           A card hidden at time T reappears when its watched/
           resume/tracker updatedAt moves past T. Restore via
           the Show hidden toggle. Not synced (no cloud field). */
        const dismissed = this._cwDismissed();
        const isHidden = e => dismissed[e.id] && (e.updatedAt || 0) <= dismissed[e.id];
        const hiddenCount = entries.filter(isHidden).length;
        if (!this._cwShowHidden) entries = entries.filter(e => !isHidden(e));
        if (!entries.length && !hiddenCount) { cw.innerHTML = ''; return; }
        cw.innerHTML = `
            <div class="home-section">
                <div class="section-label">CONTINUE WATCHING${hiddenCount ? ` <button class="btn-mini cw-hidden-toggle" onclick="App.toggleCwHidden()">${this._cwShowHidden ? 'Hide hidden' : 'Show hidden (' + hiddenCount + ')'}</button>` : ''}</div>
                <div class="rail-row">
                    ${entries.map(e => {
                        const cached = this.titleCache[e.id];
                        const meta = e.meta || {};
                        if (!cached && meta.title) {
                            /* Seed a minimal title so Details/streams
                               can open this card in a fresh session.
                               Thin + stale: it fills gaps only and
                               ensureTitle() will hydrate it. */
                            this.cacheTitles([{
                                id: e.id, title: meta.title, poster: meta.poster || '', cover: meta.cover || '',
                                eps: meta.total || 0, anilistId: meta.anilistId || null, year: meta.year || '',
                                hue: meta.hue || 210, type: 'TV', score: '', synopsis: '', genres: [], studio: '', duration: 24
                            }], { fetchedAt: 0 });
                        }
                        const t = this.titleCache[e.id] || {};
                        const name = meta.title || t.title || 'Unknown title';
                        const total = Math.max(meta.total || 0, this.episodeTotal(t), t.nextEp || 0, meta.nextEp || 0);
                        const watchedCount = Math.max(e.eps.length, e.trackerProgress || 0);
                        let next = (e.trackerProgress || 0) + 1;
                        while (e.eps.includes(next)) next++;
                        if (e.resume) next = e.resume.ep || 1;
                        const epData = (meta.anilistId || t.anilistId) ? Storage.getEpisodeData(meta.anilistId || t.anilistId) : null;
                        const nextEp = epData && epData.eps ? epData.eps.find(x => x.n === next) : null;
                        const resumeTime = e.resume ? Math.floor(e.resume.seconds / 60) + ':' + String(Math.floor(e.resume.seconds % 60)).padStart(2, '0') : '';
                        const sub = e.resume
                            ? (t.type === 'Movie' ? 'Resume' : 'Resume EP ' + next) + ' at ' + resumeTime
                            : 'EP ' + next + (nextEp && nextEp.title ? ' · ' + this._escEp(nextEp.title) : '') + (total ? ' · ' + watchedCount + '/' + total + ' watched' : '');
                        const pct = total ? Math.max(0, Math.min(100, Math.round(watchedCount / total * 100))) : 0;
                        const art = this._safeImgUrl(meta.cover || t.cover)
                            ? `background-image:url('${this._safeImgUrl(meta.cover || t.cover)}'); background-size:cover; background-position:center 30%`
                            : `background:linear-gradient(150deg, hsl(${meta.hue || t.hue || 210} 60% 38%), hsl(${(meta.hue || t.hue || 210) + 45} 65% 20%))`;
                        const hidden = isHidden(e);
                        return `
                        <div class="cw-card${hidden ? ' cw-card-hidden' : ''}" onclick="App.openStreams('${this._sid(e.id)}', ${e.resume ? e.resume.ep : next})"
                            ${cached ? `onmouseenter="App.hoverIn(this,'${this._sid(e.id)}')" onmouseleave="App.hoverOut()"` : ''}>
                            <div class="cw-art" style="${art}"><span>▶</span><button class="cw-dismiss" title="${hidden ? 'Restore to Continue Watching' : 'Hide from Continue Watching'}" aria-label="${hidden ? 'Restore' : 'Hide'} ${this._escEp(name)}" onclick="event.stopPropagation(); App.${hidden ? 'restoreCw' : 'dismissCw'}('${this._sid(e.id)}')">${hidden ? '↩' : '✕'}</button></div>
                            <div class="cw-info">
                                <div class="cw-title">${this._escEp(name)}</div>
                                <div class="setting-desc">${sub}</div>
                                <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                            </div>
                        </div>`;
                    }).join('')}
                </div>
            </div>`;
    },

    _cwDismissedKey() { return 'ganime_cw_dismissed_' + (Storage.getActiveProfileId() || 'guest'); },
    _cwDismissed() {
        try { return JSON.parse(localStorage.getItem(this._cwDismissedKey()) || '{}') || {}; } catch (e) { return {}; }
    },
    dismissCw(id) {
        const d = this._cwDismissed();
        d[id] = Date.now();
        try { localStorage.setItem(this._cwDismissedKey(), JSON.stringify(d)); } catch (e) {}
        this.renderContinueWatching();
    },
    restoreCw(id) {
        const d = this._cwDismissed();
        delete d[id];
        try { localStorage.setItem(this._cwDismissedKey(), JSON.stringify(d)); } catch (e) {}
        this.renderContinueWatching();
    },
    toggleCwHidden() { this._cwShowHidden = !this._cwShowHidden; this.renderContinueWatching(); },

    renderCollections() {
        const root = document.getElementById('homeCollections');
        if (!root) return;
        const folders = Storage.getSettings().websiteCollections || [];
        root.innerHTML = folders.filter(folder => folder.items.length).map(folder => {
            folder.items.forEach(title => { if (!this.titleCache[title.id]) this.cacheTitles([title], { fetchedAt: 0 }); });
            return `<section class="home-section"><h3 class="section-label">${this.esc(folder.name)}</h3>
                <div class="rail-row">${folder.items.map(title => this.posterCardHTML(this.titleById(title.id))).join('')}</div></section>`;
        }).join('');
    },

    collectionPicker(forTitle = false) {
        const folders = Storage.getSettings().websiteCollections || [];
        const rows = folders.map((folder, i) => {
            if (!forTitle) return `<p>${this.esc(folder.name)} · ${folder.items.length} titles</p>`;
            const included = folder.items.some(t => t.id === this.currentTitleId);
            return `<button class="btn-secondary" onclick="App.toggleCollectionTitle(${i})">${included ? '✓ ' : ''}${this.esc(folder.name)}</button>`;
        });
        this.openModal(`<h3 class="modal-title">Collections</h3>${rows.join('')}
            <form onsubmit="event.preventDefault(); App.createCollection(this.elements.folder.value, ${forTitle})">
                <input class="app-input" name="folder" required maxlength="80" placeholder="Collection name" aria-label="Collection name">
                <button class="btn-secondary">Create collection</button></form>
            <button class="btn-primary" onclick="App.closeModal()">Done</button>`);
    },

    createCollection(name, forTitle) {
        const folders = Storage.getSettings().websiteCollections || [];
        name = name.trim();
        if (!name || folders.some(f => f.name === name)) return;
        Storage.updateSetting('websiteCollections', [...folders, { name, items: [] }]);
        this.collectionPicker(forTitle);
    },

    toggleCollectionTitle(index) {
        const folders = Storage.getSettings().websiteCollections || [];
        const folder = folders[index];
        const title = this.titleById(this.currentTitleId);
        if (!folder || !title || title.isPlaceholder) return;
        folder.items = folder.items.some(t => t.id === title.id)
            ? folder.items.filter(t => t.id !== title.id) : [...folder.items, title];
        Storage.updateSetting('websiteCollections', folders);
        this.renderCollections();
        this.collectionPicker(true);
    },

    railStore: {},      // key -> { title, items } for See-All pages
    dataSource: '',     // 'ANILIST' | 'KITSU' once live data lands

    railHeadHTML(key, title) {
        return `
            <div class="rail-head">
                <div class="section-label">${title.toUpperCase()}</div>
                <button class="viewall-link" onclick="App.openSeeAll('${key}')">View All</button>
            </div>`;
    },

    renderRails() {
        const rails = document.getElementById('homeRails');
        if (!rails) return;
        this.railStore = {};
        if (!this.liveRails && !this.homeLiveFailed) {
            /* Loading: neutral shimmer sections — NEVER the sample
               letter tiles (his complaint 2026-10-22: fake posters
               "not even same" flashing on every load). Samples are
               only an offline fallback after a failed fetch. */
            const titles = ['Trending Now', 'Popular This Season', 'Upcoming Next Season', 'All Time Popular', 'Top 100 Anime', 'Top 100 Movies'];
            rails.innerHTML = titles.map(title => `
                <div class="home-section">
                    <div class="rail-head"><div class="section-label">${title.toUpperCase()}</div></div>
                    <div class="rail-row">${'<div class="poster-card"><div class="skl-poster"></div></div>'.repeat(7)}</div>
                </div>`).join('');
            return;
        }
        if (this.liveRails) {
            /* A failed background refresh over old rails shows a
               Retry bar (same pattern as Library's chip) instead
               of leaving silent stale rails on screen. */
            const refreshBar = this.homeRefreshFailed
                ? `<div style="margin:0 0 12px"><span class="text-secondary">Couldn't refresh Home</span> <button class="btn-secondary" onclick="App.homeRefreshFailed=false; App.renderHome()">Retry</button></div>`
                : '';
            rails.innerHTML = refreshBar + this.liveRails.map((rail, i) => {
                const key = 'rail' + i;
                this.railStore[key] = rail;
                return `
                <div class="home-section">
                    ${this.railHeadHTML(key, rail.title)}
                    <div class="rail-row">${rail.items.map(t => this.posterCardHTML(t)).join('')}</div>
                </div>`;
            }).join('');
            return;
        }
        /* Failed + nothing cached: a Retry card, NEVER the fake
           sample tiles (his complaint: ugly colored blocks). */
        rails.innerHTML = `
                <div class="settings-group" style="margin-top:24px; padding:20px; text-align:center">
                    <div class="setting-label">Could not reach AniList right now</div>
                    <p class="text-secondary" style="margin:8px 0 14px">AniList may be rate-limiting or temporarily offline.</p>
                    <button class="btn-primary" style="max-width:220px; margin:0 auto" onclick="App.homeLiveFailed=false; App.renderHome()">↻ Retry Loading Home</button>
                </div>`;

    },

    /* ---------- See-All page (rail arrow → full grid) ---------- */
    /* See-All infinite scroll (2026-10-28): no fixed cap — the
       rail's 18 render instantly, page 1 (50) lands behind them,
       and every further page of 50 loads as the user scrolls
       near the bottom, until a short/empty page ends the list.
       Nothing is fetched all at once. */
    async openSeeAll(key) {
        const entry = this.railStore[key];
        if (!entry) return;
        entry._seeAllToken = (entry._seeAllToken || 0) + 1;
        this._renderSeeAll(key);
        this.navigate('screen-seeall');
        if (entry._seeAllDone) return;
        await this._seeAllLoadMore(key, entry._seeAllToken);
    },

    _renderSeeAll(key) {
        const entry = this.railStore[key];
        const box = document.getElementById('seeAllRoot');
        if (!entry || !box) return;
        const items = entry.items || [];
        let foot = '';
        if (!entry._seeAllDone) {
            if (entry._seeAllError) {
                foot = `<button class="btn-secondary" style="max-width:220px; margin:18px auto; display:block" onclick="App._seeAllLoadMore('${key}')">↻ Retry</button>`;
            } else if (typeof IntersectionObserver === 'undefined') {
                foot = `<button class="btn-secondary" style="max-width:220px; margin:18px auto; display:block" onclick="App._seeAllLoadMore('${key}')">Load more</button>`;
            } else {
                foot = `<div id="seeAllSentinel" class="seeall-sentinel">Loading more…</div>`;
            }
        }
        box.innerHTML = `
                <button class="back-btn" onclick="App.goBack()">←</button>
                <div class="panel-title" style="margin-top:14px">${entry.title}</div>
                <div class="section-label">${items.length} TITLES</div>
                <div class="search-grid">${items.map(t => this.posterCardHTML(t)).join('')}</div>${foot}`;
        this._observeSeeAllSentinel(key, entry._seeAllToken);
    },

    _observeSeeAllSentinel(key, token) {
        if (this._seeAllObserver) { try { this._seeAllObserver.disconnect(); } catch (e) {} this._seeAllObserver = null; }
        const entry = this.railStore[key];
        if (!entry || entry._seeAllDone || entry._seeAllError || typeof IntersectionObserver === 'undefined') return;
        const sentinel = document.getElementById('seeAllSentinel');
        if (!sentinel || typeof sentinel !== 'object') return;
        try {
            this._seeAllObserver = new IntersectionObserver((es) => {
                if (es.some(e => e.isIntersecting)) this._seeAllLoadMore(key, token);
            });
            this._seeAllObserver.observe(sentinel);
        } catch (e) { /* observer unavailable — the button path covers it */ }
    },

    async _seeAllLoadMore(key, token) {
        const entry = this.railStore[key];
        if (!entry || entry._seeAllDone || entry._seeAllLoading) return;
        if (token !== undefined && token !== entry._seeAllToken) return;
        entry._seeAllLoading = true;
        try {
            const cur = AniList.currentSeason();
            const nxt = AniList.nextSeason();
            const page = (entry._seeAllPage || 0) + 1;
            const items = await AniList.fetchSeeAllPage(entry.title, cur.season, cur.year, nxt.season, nxt.year, page);
            if (this.railStore[key] !== entry || (token !== undefined && token !== entry._seeAllToken)) return;
            if (!items) {
                entry._seeAllDone = true; // unknown rail: nothing to page
            } else if (items.length) {
                entry.items = page === 1 ? items : entry.items.concat(items);
                entry._seeAllPage = page;
                if (items.length < 50) entry._seeAllDone = true;
                entry._seeAllError = false;
            } else {
                entry._seeAllPage = page;
                entry._seeAllDone = true; // empty page ends the list, keep what loaded
            }
        } catch (e) {
            if (this.railStore[key] === entry && (token === undefined || token === entry._seeAllToken)) entry._seeAllError = true;
        } finally {
            entry._seeAllLoading = false;
        }
        if (this.railStore[key] === entry && (token === undefined || token === entry._seeAllToken)) this._renderSeeAll(key);
    },

    /* Fetch live data from AniList (sole source). Sample content
       stays on screen if AniList is unreachable. */
    lastHomeFetch: 0,

    _homeTtlMs() { return 120 * 1000; },

    _validHomeRails(rails) {
        return Array.isArray(rails) && rails.length > 0 && rails.every(r =>
            r && typeof r.title === 'string' && Array.isArray(r.items));
    },

    _readHomeSnapshot() {
        try {
            const raw = JSON.parse(localStorage.getItem('ganime_home_snapshot') || 'null');
            if (raw) {
                const env = this._unwrapCacheEnvelope(raw, Number(raw.at) || 0, this._homeTtlMs());
                const rails = env && env.data && (Array.isArray(env.data) ? env.data : env.data.rails);
                if (this._validHomeRails(rails)) {
                    return { rails, fetchedAt: env.fetchedAt || 0, ttl: env.ttl || this._homeTtlMs(), legacy: !!env.legacy };
                }
            }
        } catch (e) {}
        try {
            const rails = JSON.parse(sessionStorage.getItem('ganime_home_rails') || 'null');
            if (this._validHomeRails(rails)) {
                return { rails, fetchedAt: Number(sessionStorage.getItem('ganime_home_ts')) || 0, ttl: this._homeTtlMs(), legacy: true };
            }
        } catch (e) {}
        return null;
    },

    _persistHomeSnapshot(rails, fetchedAt) {
        if (!this._validHomeRails(rails)) return false;
        const payload = JSON.stringify(this._cacheEnvelope({ rails }, this._homeTtlMs(), fetchedAt || Date.now()));
        return this._storageSetWithEviction(localStorage, 'ganime_home_snapshot', payload,
            () => this._evictDisposableLocalCaches('ganime_home_snapshot'));
    },

    async loadLiveHome() {
        /* Instant restore: cached rails render immediately and a
           refresh within 120s costs ZERO AniList requests — the
           old 6-parallel-requests burst is what tripped the rate
           limit and collapsed Home into sample colored tiles. */
        if (!this.liveRails) {
            const snapshot = this._readHomeSnapshot();
            if (snapshot) {
                const cachedHome = snapshot.rails;
                /* Cached titles inherit the snapshot timestamp:
                   restoring old rails must not make them fresh. */
                cachedHome.forEach(r => this.cacheTitles(r.items, { fetchedAt: snapshot.fetchedAt || 0 }));
                this.liveRails = cachedHome;
                const trending = cachedHome.find(r => r.title === 'Trending Now') || cachedHome[0];
                this.heroList = trending.items.slice(0, 4);
                this.homeLiveFailed = false;
                this.renderHero();
                this.renderRails();
                this.lastHomeFetch = snapshot.fetchedAt || 0;
                if (snapshot.legacy) this._persistHomeSnapshot(cachedHome, snapshot.fetchedAt || 0);
                if (snapshot.fetchedAt && Date.now() - snapshot.fetchedAt < (snapshot.ttl || this._homeTtlMs())) return;
            }
        }
        /* In-flight guard: lastHomeFetch is stamped only on a
           successful fetch now (below), so without this a second
           Home visit during a fetch would fire a duplicate
           AniList request. */
        if (this._homeFetching) return;
        this._homeFetching = true;
        try {
            const cur = AniList.currentSeason();
            const nxt = AniList.nextSeason();
            const rails = await AniList.homeBatch(cur.season, cur.year, nxt.season, nxt.year);
            if (!rails || !rails.length) {
                if (!this.liveRails) this.homeLiveFailed = true;
                else this.homeRefreshFailed = true;
                this.renderHero();
                this.renderRails();
                return;
            }
            rails.forEach(r => this.cacheTitles(r.items));
            this._persistHomeSnapshot(rails, Date.now());
            this.homeLiveFailed = false;
            this.homeRefreshFailed = false;
            /* Stamp ONLY on success: the old pre-fetch stamp meant
               a failed refresh looked fresh for 45s, so the next
               Home visit did nothing and the stale rails just sat
               there with no error and no retry. A failure now
               keeps the old stamp, so the next visit retries at
               once. */
            this.lastHomeFetch = Date.now();
            this.dataSource = 'ANILIST';
            const trending = rails.find(r => r.title === 'Trending Now') || rails[0];
            this.heroList = trending.items.slice(0, 4);
            this.heroIndex = 0;
            this.liveRails = rails;
            this.renderHero();
            this.renderRails();
        } catch (e) {
            /* A cached Home keeps showing — only a cold boot with
               nothing cached may show the Retry card. With old
               rails on screen, the failure is now VISIBLE (a Retry
               bar above the rails) instead of silent stale data. */
            if (!this.liveRails) this.homeLiveFailed = true;
            else this.homeRefreshFailed = true;
            this.renderHero();
            this.renderRails();
        } finally {
            this._homeFetching = false;
        }
    },


    renderHero() {
        const box = document.getElementById('homeHero');
        if (!box) return;
        if (!this.heroList || !this.heroList.length) {
            box.innerHTML = this.homeLiveFailed ? '' : '<div class="skl-hero"></div>';
            return;
        }
        const heroes = this.heroList;
        if (this.heroIndex >= heroes.length) this.heroIndex = 0;
        const t = heroes[this.heroIndex];
        const localEntry = Storage.getLocalEntry(t.id);
        const inList = !!(localEntry && localEntry.status);
        const dots = heroes.map((h, i) =>
            `<button class="hero-dot ${i === this.heroIndex ? 'active' : ''}" onclick="App.heroGo(${i})"></button>`).join('');
        /* Mobile hero (2026-10-27, v3): the wide banner crops badly
           in a tall phone frame, so mobile uses the portrait poster
           instead; desktop keeps the banner. Falls back to the
           banner when a title has no poster. */
        const isMobileHero = typeof window !== 'undefined' && !!window.matchMedia &&
            window.matchMedia('(max-width: 640px)').matches;
        /* Phase 4: the mobile hero is a one-at-a-time big display
           like Details, so it takes the extraLarge variant when
           present and falls back to the grid poster otherwise —
           grid cards alone moved to large, hero quality unchanged. */
        const mobileArt = t.posterXL || t.poster;
        const heroBg = (isMobileHero && mobileArt) ? mobileArt : t.cover;
        const coverStyle = heroBg
            ? `background-image:url('${this._safeImgUrl(heroBg)}'); background-size:cover; background-position:center 22%`
            : `background:linear-gradient(160deg, hsl(${t.hue} 62% 36%), hsl(${t.hue + 50} 70% 14%) 70%)`;
        /* Hero per Fix 3 ("our new design"): chips row (score ·
           format · status · year), big title, second-language
           title line, CLICKABLE genre pills (→ Search with that
           genre selected), justified synopsis. */
        const statusLabel = t.status ? String(t.status).replace(/_/g, ' ') : '';
        box.innerHTML = `
            <div class="hero" style="${coverStyle}" onmouseenter="App._heroPaused=true" onmouseleave="App._heroPaused=false">
                <div class="hero-shade"></div>
                <div class="hero-content">
                    <div class="hero-chips">
                        <span class="hchip">★ ${t.score}</span>
                        <span class="hchip">${t.type}</span>
                        ${statusLabel ? `<span class="hchip">${statusLabel}</span>` : ''}
                        <span class="hchip">${t.year}</span>
                    </div>
                    <div class="hero-title">${this.esc(t.title)}</div>
                    ${(t.titleRomaji && t.titleRomaji !== t.title) ? `<div class="hero-title-sub">${this._escEp(t.titleRomaji)}</div>` : ''}
                    ${(t.genres && t.genres.length) ? `<div class="hero-genres">${t.genres.map(g => `<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')}</div>` : ''}
                    <div class="hero-synopsis justified">${this.esc(t.synopsis)}</div>
                    <div class="hero-actions">
                        <button class="btn-play" onclick="App.playTitle('${this._sid(t.id)}')">▶ Play</button>
                        <button class="btn-ghost btn-mylist" onclick="App.toggleMyList('${this._sid(t.id)}')">${inList ? '✓ ' + localEntry.status : '+ My List'}</button>
                        <button class="btn-ghost btn-details" onclick="App.openDetails('${this._sid(t.id)}')">Details</button>
                    </div>
                    <div class="hero-dots">${dots}</div>
                </div>
            </div>`;
        if (this.heroTimer) clearInterval(this.heroTimer);
        this.heroTimer = setInterval(() => {
            if (this.currentScreen !== 'screen-home') return;
            if (this._heroPaused) return;
            this.heroGo((this.heroIndex + 1) % this.heroList.length);
        }, 6000);
    },

    heroGo(i) {
        this.heroIndex = i;
        this.renderHero();
    },

    toggleMyList(id) {
        const t = this.titleById(id);
        const entry = Storage.getLocalEntry(id);
        const nextStatus = (entry && entry.status) ? null : 'Plan to Watch';
        Storage.setLocalStatus(id, nextStatus, t ? this.titleMeta(t) : null);
        if (this.currentScreen === 'screen-home') this.renderHero();
        if (this.currentScreen === 'screen-details') this.renderDetails();
        if (this.currentScreen === 'screen-library') this.renderLibrary();
    },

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

    /* ---------- Details (Stage 4 bridge) ---------- */
    openDetails(id) {
        this.currentTitleId = id;
        const t = this.titleById(id);
        const detailsUi = { range: null, design: Storage.getEpDesign(), filterOpen: false, epData: null, epLoadingFor: null, titleLoading: true };
        this.detailsUi = detailsUi;
        if (t) this.loadEpisodeData(t);
        this.renderDetails();
        this.navigate('screen-details');
        /* Refresh/new-tab path: the title was a placeholder —
           fetch the real record and re-render in place. The
           screen/id guard stops a stale fetch repainting a
           screen the user has already left. A title seeded from
           Continue Watching / Local / a restored session carries
           no malId, so it heals the same way — otherwise MAL
           scrobbling silently skips it and the editor reports
           "no MAL id for this title". */
        const airPassed = t && t.nextRelease && new Date(t.nextRelease).getTime() <= Date.now();
        if (!t || t.isPlaceholder || !t.malId || airPassed || this._titleIsStale(t)) {
            this.ensureTitle(id, !!airPassed).then(full => {
                if (this.currentScreen !== 'screen-details' || this.detailsUi !== detailsUi) return;
                if (full && !full.isPlaceholder) this.loadEpisodeData(full);
                detailsUi.titleLoading = false;
                this.renderDetails();
            });
        }
    },

    /* ---------- Details: episodes section (spec v3) ----------
       Watching Progress card + range bar ([Filter][All] pinned,
       ranges scroll) + Filter sheet expanding downward with two
       stacked designs: Minimal (picture only + EP/date inside)
       and Detailed (big cards). Episode data (titles, stills,
       air dates, runtimes, overviews) syncs live from
       AniList/ani.zip per title and caches in Storage. */
    detailsUi: { range: null, design: 'minimal', filterOpen: false, epData: null, epLoadingFor: null },

    esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    /* Phase 5.13: ids interpolated into inline handlers / data
       attributes come from the cloud doc and trackers, so a crafted
       id was stored XSS on every device. Real ids are a<digits>,
       p<timestamp>, mal_<digits> — strip anything outside that
       charset so a quote can never break out of the handler. */
    _sid(v) { return String(v == null ? '' : v).replace(/[^A-Za-z0-9_-]/g, ''); },

    /* Privacy (2026-10-25 final): display-only masking for addon
       manifest URLs. Configured Torrentio/AIO URLs can embed a debrid
       key in the path, so a shared screenshot must not show it.
       Storage is untouched — only the Addons page display is masked. */
    maskAddonUrl(url) {
        return String(url || '').replace(/(https?:\/\/[^/]+\/)([^/]+)(\/manifest\.json)/i, '$1••••••••$3');
    },

    /* Progress sync (2026-10-25 final): Details used local watched
       only, while Continue Watching merged tracker progress, so a
       title could show EP 5 on Home and EP 1 on Details. This helper
       merges the same way, but respects the continueWatchingSource
       gate ('tracked' merges, 'cloud' does not) and the active
       tracker, instead of merging unconditionally. */
    getEffectiveWatchedEps(t) {
        if (!t) return [];
        const local = ((Storage.getWatched()[t.id] || {}).eps || []).slice();
        // Local unwatch wins: a title the user explicitly unwatched
        // here must not come back as watched from tracker progress
        // on refresh. The flag itself never syncs.
        try { if (Storage.getUnwatched()[t.id]) return local.slice().sort((a, b) => a - b); } catch (e) {}
        let trackerProg = 0;
        try {
            if ((Storage.getSettings().continueWatchingSource || 'tracked') === 'tracked' && this.trackingLists) {
                Object.values(this.trackingLists).forEach(g => (g.entries || []).forEach(e => {
                    if (e.media && (e.media.id === t.id || (t.anilistId && e.media.anilistId === t.anilistId))) {
                        trackerProg = Math.max(trackerProg, e.progress || 0);
                    }
                }));
            }
        } catch (e) {}
        /* Tracker layer Phase 7: the local SET is truth, the
           tracker count is only the highest episode. A deliberate
           hole (an episode below the local max that local lacks
           — a middle unmark) is never refilled by the tracker
           range: the range only extends ABOVE the local max
           (episodes watched elsewhere that local never had).
           So: effective = local ∪ {localMax+1 .. trackerProg}
           when the tracker is ahead, else exactly local. A
           middle unmark therefore stays visible as unmarked
           (documented behaviour — trackers store counts, not
           sets, so they can't represent the hole; the count
           itself is unchanged by a middle unmark). */
        const localMax = local.length ? Math.max.apply(null, local) : 0;
        const merged = new Set(local);
        for (let n = localMax + 1; n <= trackerProg; n++) merged.add(n);
        return Array.from(merged).sort((a, b) => a - b);
    },

    _escEp(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    /* Inspection fix (2026-10-25): image URLs from AniList / ani.zip are
       interpolated into src="..." and url('...'). Only https:// URLs without
       quotes or whitespace are rendered; anything else falls back to the
       gradient, so a quote in a URL can never break out of the attribute. */
    _safeImgUrl(u) {
        const s = String(u || '');
        return (/^https?:\/\//i.test(s) && !/[\'"\s]/.test(s)) ? s : '';
    },

    formatEpDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        if (!m) return iso ? String(iso).slice(0, 10) : '';
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return parseInt(m[3], 10) + ' ' + months[parseInt(m[2], 10) - 1] + ' ' + m[1];
    },

    /* Phase 3.7: ONE episode-total model everywhere.
       total = max(AniList announced total, ani.zip highest
       episode number, nextEpisode). The old code capped the
       ani.zip list at the announced total (hiding announced-
       later/upcoming episodes — the Black Clover bug) and
       three screens computed three different totals. */
    episodeTotal(t, epData) {
        if (!t) return 0;
        if (t.type === 'Movie') return 1;
        const data = epData || (this.detailsUi && this.currentTitleId === t.id ? this.detailsUi.epData : null) || [];
        const zipMax = data.reduce((m, e) => Math.max(m, (e && e.n) || 0), 0);
        return Math.max(t.eps || 0, t.total || 0, zipMax, t.nextEp || 0);
    },

    /* Unaired = future air date, or at/past nextEpisode while
       its air time is still ahead (a passed nextRelease means
       the title record is stale and the episode has aired). */
    isUpcomingEp(t, n, ep) {
        if (!t || !(n >= 1) || t.type === 'Movie') return false;
        const date = (ep && ep.date) || (n === t.nextEp && t.nextRelease ? String(t.nextRelease).slice(0, 10) : '');
        if (date) {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const d = new Date(date + 'T00:00:00');
            if (!isNaN(d) && d > today) return true;
            if (!isNaN(d) && d < today) return false;
        }
        if (t.nextEp && n >= t.nextEp) {
            const rel = t.nextRelease ? new Date(t.nextRelease).getTime() : 0;
            return !rel || rel > Date.now();
        }
        return false;
    },

    /* Full 1..total list: ani.zip metadata overlay, gaps and
       announced-but-unlisted episodes supplemented. */
    buildEpisodeList(t, rawEps) {
        const total = this.episodeTotal(t, rawEps);
        const byN = {};
        (rawEps || []).forEach(e => { if (e && e.n >= 1) byN[e.n] = e; });
        const out = [];
        for (let n = 1; n <= total; n++) {
            const e = byN[n] || { n, title: '', img: '', date: '', runtime: null, overview: '' };
            const date = e.date || (n === t.nextEp && t.nextRelease ? String(t.nextRelease).slice(0, 10) : '');
            out.push(Object.assign({}, e, {
                n, date,
                title: e.title || ('Episode ' + n),
                upcoming: this.isUpcomingEp(t, n, Object.assign({}, e, { date }))
            }));
        }
        return out;
    },

    /* Epdata cache policy: finished shows keep metadata for
       30 days; airing shows refresh hourly and always after
       the next air time passes. A cache shorter than the
       current total is a truncated legacy entry — stale. */
    epCacheFresh(cached, t, now) {
        if (!cached || !cached.eps || !cached.eps.length || !cached.fetchedAt) return false;
        now = now || Date.now();
        const cachedMax = cached.eps.reduce((m, e) => Math.max(m, (e && e.n) || 0), 0);
        if (cachedMax < this.episodeTotal(t, cached.eps)) return false;
        const rel = t && t.nextRelease ? new Date(t.nextRelease).getTime() : 0;
        if (rel && rel <= now && cached.fetchedAt < rel) return false;
        const finished = t && (t.status === 'FINISHED' || (!t.nextEp && (t.eps || cachedMax) > 0 && cachedMax >= (t.eps || 0)));
        const ttl = finished ? 30 * 24 * 3600000 : 3600000;
        return now - cached.fetchedAt < ttl;
    },

    async loadEpisodeData(t) {
        if (!t || !t.anilistId) return;
        const cached = Storage.getEpisodeData(t.anilistId);
        if (cached && cached.eps && cached.eps.length && !t.isPlaceholder) {
            /* SWR: serve the cached list instantly (rebuilt to
               the full total, so legacy truncated caches heal
               visually), refresh in background when stale. */
            if (this.currentTitleId === t.id) {
                this.detailsUi.epData = this.buildEpisodeList(t, cached.eps);
                if (this.currentScreen === 'screen-details') this.renderDetails();
            }
            if (this.epCacheFresh(cached, t)) return;
        }
        const detailsUi = this.detailsUi;
        if (detailsUi.epLoadingFor === t.id) return;
        detailsUi.epLoadingFor = t.id;
        try {
            const r = await fetch('https://api.ani.zip/mappings?anilist_id=' + t.anilistId, { signal: AbortSignal.timeout(12000) });
            if (!r.ok) throw new Error('Episode lookup failed');
            const j = await r.json();
            if (!j?.titles && !j?.episodes) throw new Error('Episode lookup returned no metadata');
            const zm = (j && j.mappings) || {};
            if (zm.kitsu_id || zm.imdb_id) {
                /* Item 9: ani.zip (keyed by AniList id) is
                   authoritative — a stale/legacy cache entry must
                   never win over it. Cache v2 carries fetchedAt +
                   completeness so resolveAddonIds can expire it. */
                const idCache = Storage.getIdMap();
                const prevEntry = idCache[t.anilistId] || {};
                const prevFresh = prevEntry.fetchedAt && (Date.now() - prevEntry.fetchedAt < 30 * 24 * 3600000);
                const zep1 = j && j.episodes && j.episodes['1'];
                const zKitsu = (zm.kitsu_id && /^\d+$/.test(String(zm.kitsu_id))) ? String(zm.kitsu_id) : null;
                const zImdb = (zm.imdb_id && /^tt\d+$/.test(zm.imdb_id)) ? zm.imdb_id : null;
                const zSeason = (zep1 && Number.isInteger(zep1.seasonNumber) && zep1.seasonNumber > 0) ? zep1.seasonNumber : null;
                const entry = {
                    imdb: zImdb || (prevFresh && /^tt\d+$/.test(prevEntry.imdb || '') ? prevEntry.imdb : null),
                    kitsu: zKitsu || (prevFresh && /^\d+$/.test(String(prevEntry.kitsu || '')) ? String(prevEntry.kitsu) : null),
                    season: zSeason !== null ? zSeason : (prevFresh && Number.isInteger(prevEntry.season) ? prevEntry.season : null),
                    epOffset: (zep1 && Number.isInteger(zep1.absoluteEpisodeNumber) && zep1.absoluteEpisodeNumber > 1)
                        ? zep1.absoluteEpisodeNumber - 1
                        : (prevFresh && Number.isInteger(prevEntry.epOffset) && prevEntry.epOffset > 0 ? prevEntry.epOffset : 0),
                    fetchedAt: Date.now(),
                    source: 'ani.zip'
                };
                entry.complete = !!(entry.kitsu && (entry.season !== null || t.type === 'Movie'));
                idCache[t.anilistId] = entry;
                Storage.saveIdMap(idCache);
            }
            const raw = (j && j.episodes) || {};
            let eps = Object.keys(raw).filter(k => /^\d+$/.test(k)).map(k => {
                const e = raw[k] || {};
                return {
                    n: (typeof e.episodeNumber === 'number') ? e.episodeNumber : parseInt(k, 10),
                    title: (e.title && (e.title.en || e.title.ja)) || '',
                    img: e.image || '',
                    date: e.airDate || '',
                    runtime: e.runtime || null,
                    overview: e.overview || ''
                };
            }).filter(e => e.n >= 1).sort((a, b) => a.n - b.n);
            /* Cold-boot heal: if AniList was rate-limited, this
               title may still be a "Loading…" placeholder — but
               ani.zip (a different host, still answering) just
               returned the real title, images and episode count. */
            const cur = this.titleCache[t.id] || t;
            if (cur.isPlaceholder || !cur.cover || cur.title === 'Loading…') {
                const zTitles = (j && j.titles) || {};
                const zImages = (j && Array.isArray(j.images)) ? j.images : [];
                const fanart = (zImages.find(im => im.coverType === 'Fanart' || im.coverType === 'Banner') || {}).url || (eps[0] && eps[0].img) || '';
                const poster = (zImages.find(im => im.coverType === 'Poster') || {}).url || '';
                this.cacheTitles([Object.assign({}, cur, {
                    id: t.id, anilistId: t.anilistId, malId: cur.malId || zm.mal_id || null,
                    title: (cur.title && cur.title !== 'Loading…') ? cur.title : (zTitles.en || zTitles['x-jat'] || zTitles.ja || 'Anime #' + t.anilistId),
                    poster: cur.poster || poster || fanart,
                    cover: cur.cover || fanart || poster,
                    eps: cur.eps || (j && j.episodeCount) || eps.length || 0,
                    isPlaceholder: false
                })]);
            }
            const finalT = this.titleById(t.id) || t;
            const full = this.buildEpisodeList(finalT, eps);
            /* Never cache empty/failed/truncated: only a real
               ani.zip payload, stored as the FULL list. */
            if (eps.length && full.length) Storage.saveEpisodeData(t.anilistId, {
                eps: full, fetchedAt: Date.now(),
                total: this.episodeTotal(finalT, eps),
                nextEp: finalT.nextEp || null, nextRelease: finalT.nextRelease || null,
                status: finalT.status || null
            });
            if (this.detailsUi === detailsUi && full.length) detailsUi.epData = full;
        } catch (e) { /* AniList metadata can still render without episode details. */ }
        finally {
            detailsUi.epLoadingFor = null;
            if (this.detailsUi === detailsUi && this.currentScreen === 'screen-details') this.renderDetails();
        }
    },

    episodeChunkSize(total) {
        if (total > 300) return 100;
        if (total > 96) return 24;
        return 12;
    },

    episodeRanges(total) {
        const chunk = this.episodeChunkSize(total);
        const out = [];
        for (let s = 1; s <= total; s += chunk) {
            const e = Math.min(s + chunk - 1, total);
            out.push({ from: s, to: e, count: e - s + 1, label: s + ' - ' + e });
        }
        return out;
    },

    epDataFor(n) {
        const data = this.detailsUi.epData || [];
        return data.find(e => e.n === n) || null;
    },

    setEpRange(from) { this.detailsUi.range = from; this.renderDetails(); },
    toggleEpFilter() { this.detailsUi.filterOpen = !this.detailsUi.filterOpen; this.renderDetails(); },
    setEpDesign(design) {
        this.detailsUi.design = design;
        this.detailsUi.filterOpen = false;
        Storage.saveEpDesign(design);
        this.renderDetails();
    },
    toggleWatchedEp(titleId, n) {
        const t = this.titleById(titleId);
        if (!t) return;
        /* Unmarking must work on tracker-sourced progress too: the
           eye used to toggle local only, but the display merges
           tracker progress — so a tracker-sourced episode could
           never be unmarked (tapping it just re-added it locally,
           or the tracker merge put it straight back). Seed local
           from the merged list first. Every progress change now
           flows through Tracker.setProgress (local write,
           optimistic cache update, pending intent, re-render,
           push) — trackers store progress as a count, not a set,
           so unmarking a middle episode still refills from the
           count on the next fetch; top-down unmarks and
           clear-all are the ones that stick. */
        const effective = this.getEffectiveWatchedEps(t);
        const isWatched = effective.includes(n);
        const nextEps = isWatched ? effective.filter(x => x !== n) : effective.concat(n).sort((a, b) => a - b);
        const newProg = nextEps.length ? Math.max.apply(null, nextEps) : 0;
        Tracker.setProgress(t, newProg, undefined, { epsSet: nextEps, explicit: isWatched });
    },

    /* Add-only mark for the player auto-mark (Phase 1.1): the
       player used to check LOCAL watched, then call the toggle
       above, which acts on EFFECTIVE (local ∪ tracker) watched —
       so an episode counted on a tracker but not locally got
       UNMARKED at 85% and the lower count pushed everywhere.
       This path can only add: already-effective episodes are a
       no-op. Explicit unmark stays on toggleWatchedEp (eye tap).
       Returns true only when a new mark was written. */
    markWatchedEp(titleId, n) {
        const t = this.titleById(titleId);
        if (!t || !(n >= 1)) return false;
        const effective = this.getEffectiveWatchedEps(t);
        if (effective.includes(n)) return false;
        const nextEps = effective.concat(n).sort((a, b) => a - b);
        const newProg = Math.max.apply(null, nextEps);
        Tracker.setProgress(t, newProg, undefined, { epsSet: nextEps });
        return true;
    },

    wavePathD() {
        let d = 'M0 7 Q 18 1, 37 7';
        for (let x = 75; x <= 600; x += 37.5) d += ' T ' + x + ' 7';
        return d;
    },

    episodesSectionHtml(t) {
        const ui = this.detailsUi;
        const epData = ui.epData;
        const lastKnown = (epData || []).reduce((max, episode) => Math.max(max, episode.n || 0), 0);
        const total = this.episodeTotal(t, epData);
        if (!total) {
            return `<div class="section-label">EPISODES</div>
                <p class="text-secondary">${ui.epLoadingFor ? 'Fetching episode details…' : 'Episode information is unavailable.'}</p>
                ${ui.epLoadingFor ? '' : '<button class="btn-secondary" onclick="App.openDetails(App.currentTitleId)">Retry episodes</button>'}`;
        }
        if (ui.range === null) ui.range = total > 48 ? 1 : 'all';
        const ranges = this.episodeRanges(total);
        if (ui.range !== 'all' && !ranges.some(r => r.from === ui.range)) ui.range = 'all';
        const active = ui.range === 'all' ? { from: 1, to: total } : ranges.find(r => r.from === ui.range);
        const watchedEps = this.getEffectiveWatchedEps(t).filter(n => n <= total && !this.isUpcomingEp(t, n, this.epDataFor(n)));
        const savedEps = ((Storage.getLocalEntry(t.id) || {}).savedEps || []);
        const saveSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
        const pct = total ? Math.max(0, Math.min(100, Math.round(watchedEps.length / total * 100))) : 0;
        const wave = this.wavePathD();
        const nums = [];
        for (let n = active.from; n <= active.to; n++) nums.push(n);
        const fallbackArt = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 30%`
            : `background:linear-gradient(150deg, hsl(${t.hue} 55% 32%), hsl(${t.hue + 40} 60% 14%))`;
        const artFor = (ep) => (ep && this._safeImgUrl(ep.img))
            ? `background-image:url('${this._safeImgUrl(ep.img)}'); background-size:cover; background-position:center`
            : fallbackArt;

        /* Episode body per design — BOTH designs use the same
           View eye as the watched marker (his ask, 2026-10-22). */
        const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        let body = '';
        if (ui.design === 'details') {
            body = `<div class="ep-big-strip">` + nums.map(n => {
                const ep = this.epDataFor(n);
                const watched = watchedEps.includes(n);
                const upcoming = this.isUpcomingEp(t, n, ep);
                return `<div class="ep-big${upcoming ? ' ep-upcoming' : ''}" ${upcoming ? '' : `onclick="App.playTitle('${this._sid(t.id)}', ${n})"`}>
                    <div class="ep-big-still" style="${artFor(ep)}">
                        <div class="ep-big-shade"></div>
                        <button class="ep-save ${savedEps.includes(n) ? 'on' : ''}" title="${savedEps.includes(n) ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', ${n})">${saveSvg}</button>
                        ${upcoming ? '' : `<button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', ${n})">${eyeSvg}</button>`}
                        <div class="ep-big-body">
                            <span class="ep-chip">S1E${n}</span>${upcoming ? `<span class="ep-upcoming-badge">◷ Upcoming${ep && ep.date ? ' · ' + this.formatEpDate(ep.date) : ''}</span>` : ''}
                            <div class="ep-big-title">${ep && ep.title ? this._escEp(ep.title) : 'Episode ' + n}</div>
                            ${ep && ep.overview ? `<div class="ep-big-syn">${this._escEp(ep.overview)}</div>` : ''}
                            <div class="ep-big-foot"><span>${ep && ep.runtime ? ep.runtime + 'm' : (t.duration ? t.duration + 'm' : '')}</span><span>${ep ? this.formatEpDate(ep.date) : ''}</span></div>
                        </div>
                    </div>
                </div>`;
            }).join('') + `</div>`;
        } else {
            body = `<div class="ep-pic-grid">` + nums.map(n => {
                const ep = this.epDataFor(n);
                const watched = watchedEps.includes(n);
                const upcoming = this.isUpcomingEp(t, n, ep);
                return `<div class="ep-pic${upcoming ? ' ep-upcoming' : ''}" style="${artFor(ep)}" ${upcoming ? '' : `onclick="App.playTitle('${this._sid(t.id)}', ${n})"`}>
                    <button class="ep-save ${savedEps.includes(n) ? 'on' : ''}" title="${savedEps.includes(n) ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', ${n})">${saveSvg}</button>
                    ${upcoming ? '' : `<button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', ${n})">${eyeSvg}</button>`}
                    <span class="ep-badge">EP ${n}</span>
                    ${upcoming ? `<span class="ep-upcoming-badge">◷ Upcoming${ep && ep.date ? ' · ' + this.formatEpDate(ep.date) : ''}</span>` : (ep && ep.date ? `<span class="ep-date-badge">${this.formatEpDate(ep.date)}</span>` : '')}
                </div>`;
            }).join('') + `</div>`;
        }

        /* Filter menu (expands downward, compact original rows —
           the big stacked cards were reverted 2026-10-22: too big) */
        const previewEp = (epData && epData[0]) || null;
        const menuRow = (id, name, previewInner) => `
            <button class="ep-menu-row ${ui.design === id ? 'on' : ''}" onclick="App.setEpDesign('${this._sid(id)}')">
                <span class="ep-menu-prev" style="${artFor(previewEp)}">${previewInner}</span>
                <span class="ep-menu-name">${name}</span>
                ${ui.design === id ? '<span class="ep-menu-tick">✓</span>' : ''}
            </button>`;
        const sheet = ui.filterOpen ? `
            <div class="ep-menu">
                <div class="ep-menu-title">EPISODE DESIGN</div>
                ${menuRow('minimal', 'Minimal', '<span class="ep-menu-epb">EP 1</span>')}
                ${menuRow('details', 'Detailed', '<span class="ep-menu-ttl">Title…</span>')}
            </div>` : '';

        return `
            <div class="wp-card">
                <div class="wp-top"><span class="wp-lbl">Watching Progress</span><span class="wp-cnt">${watchedEps.length} / ${total}</span><button class="btn-mini" onclick="App.openTrackingEditor('${this._sid(t.id)}')">⚙ Tracking</button></div>
                <svg class="wp-wave" viewBox="0 0 600 14" preserveAspectRatio="none" aria-hidden="true">
                    <path d="${wave}" fill="none" stroke="var(--focus-bg)" stroke-width="5" stroke-linecap="round"/>
                    <path d="${wave}" pathLength="100" stroke-dasharray="${pct} 100" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>
                </svg>
            </div>
            <div class="section-label">EPISODES</div>
            <div class="ep-barwrap">
                <div class="ep-fixed">
                    <button class="ep-filter-btn ${ui.filterOpen ? 'open' : ''}" onclick="App.toggleEpFilter()">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2" fill="currentColor" stroke="none"/><circle cx="10" cy="17" r="2.2" fill="currentColor" stroke="none"/></svg>
                        Filter
                    </button>
                    <button class="ep-pill ${ui.range === 'all' ? 'on' : ''}" onclick="App.setEpRange('all')">All<span class="ep-pill-n">${total}</span></button>
                </div>
                <div class="ep-scroll">
                    ${ranges.map(r => `<button class="ep-pill ${ui.range === r.from ? 'on' : ''}" onclick="App.setEpRange(${r.from})">${r.label}<span class="ep-pill-n">${r.count}</span></button>`).join('')}
                </div>
            </div>
            ${sheet}
            ${body}
            ${ui.epLoadingFor ? '<p class="text-secondary" style="margin-top:14px">Fetching episode details…</p>' : ''}`;
    },

    /* Meta snapshot stored alongside Local/watched entries so
       Library + Continue Watching can render before the title
       is cached this session. */
    titleMeta(t) {
        return t ? {
            title: t.title, poster: t.poster || '', posterXL: t.posterXL || '', cover: t.cover || '',
            total: this.episodeTotal(t), anilistId: t.anilistId || null, malId: t.malId || null,
            year: t.year || '', hue: t.hue || 210, type: t.type || 'TV',
            nextEp: t.nextEp || null, nextRelease: t.nextRelease || null
        } : null;
    },

    renderDetails() {
        const box = document.getElementById('screen-details');
        if (!box || !this.currentTitleId) return;
        const t = this.titleById(this.currentTitleId);
        if (t.isPlaceholder) {
            const loading = this.detailsUi.titleLoading || this.detailsUi.epLoadingFor;
            box.innerHTML = `<div class="screen-pad">
                <button class="btn-secondary" onclick="App.goBack()">Back</button>
                <p role="status">${loading ? 'Loading anime details…' : 'Could not load anime details.'}</p>
                ${loading ? '' : '<button class="btn-secondary" onclick="App.openDetails(App.currentTitleId)">Retry details</button>'}
            </div>`;
            return;
        }
        const detailsCover = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 22%`
            : `background:linear-gradient(160deg, hsl(${t.hue} 62% 36%), hsl(${t.hue + 50} 70% 13%) 75%)`;
        const statusLabel = t.status ? String(t.status).replace(/_/g, ' ') : '';
        const watchedEps = this.getEffectiveWatchedEps(t);
        /* Same fallback as the episodes section and the mark button
           below: a title object without an episode count (e.g. an
           airing tracker entry) must not collapse nextEp to 1 while
           the section correctly shows 4/8 from episode data. */
        const total = this.episodeTotal(t, this.detailsUi.epData);
        let nextEp = 1;
        while (nextEp <= total && (watchedEps.includes(nextEp) || this.isUpcomingEp(t, nextEp, this.epDataFor(nextEp)))) nextEp++;
        const nextUpcoming = nextEp <= total ? null
            : Array.from({ length: total }, (_, i) => i + 1).find(n => this.isUpcomingEp(t, n, this.epDataFor(n)));
        if (nextEp > total) nextEp = nextUpcoming || 1;
        // Mark-watched toggle label uses LOCAL watched (same source as
        // the toggle) so the button and the action never disagree.
        const localWatchedEps = ((Storage.getWatched()[t.id] || {}).eps || []);
        const markTotal = total;
        const airedEps = Array.from({ length: markTotal }, (_, i) => i + 1).filter(n => !this.isUpcomingEp(t, n, this.epDataFor(n)));
        const allWatchedLocal = airedEps.length > 0 && airedEps.every(n => localWatchedEps.includes(n));
        const libEntry = Storage.getLocalEntry(t.id);
        const libStatuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const lower = t.type === 'Movie' ? this.movieSectionHtml(t) : this.episodesSectionHtml(t);
        box.innerHTML = `
            <div class="details-hero" style="${detailsCover}">
                <button class="back-btn" onclick="App.goBack()">←</button>
                <div class="hero-content">
                    <div class="hero-chips">
                        <span class="hchip">★ ${t.score}</span>
                        <span class="hchip">${t.type}</span>
                        ${statusLabel ? `<span class="hchip">${statusLabel}</span>` : ''}
                        <span class="hchip">${t.year}</span>
                        ${t.studio ? `<span class="hchip">${this._escEp(t.studio)}</span>` : ''}
                    </div>
                    <div class="hero-title">${this.esc(t.title)}</div>
                    ${(t.titleRomaji && t.titleRomaji !== t.title) ? `<div class="hero-title-sub">${this._escEp(t.titleRomaji)}</div>` : ''}
                    ${(t.genres && t.genres.length) ? `<div class="hero-genres">${t.genres.map(g => `<button class="gpill" data-genre="${this.esc(g)}" onclick="App.searchGenre(this.dataset.genre)">${this.esc(g)}</button>`).join('')}</div>` : ''}
                    <div class="hero-synopsis justified">${this.esc(t.synopsis)}</div>
                    <div class="hero-actions">
                        ${nextUpcoming ? `<button class="btn-play" disabled>◷ Ep ${nextUpcoming} upcoming${t.nextRelease ? ' · ' + this.formatEpDate(String(t.nextRelease).slice(0, 10)) : ''}</button>` : `<button class="btn-play" onclick="App.playTitle('${this._sid(t.id)}', ${nextEp})">${t.type === 'Movie' ? '▶ Play Movie' : '▶ Play Ep ' + nextEp}</button>`}
                        <div class="lib-wrap">
                            <button class="btn-ghost" onclick="App.toggleLibMenu(event)">${libEntry && libEntry.status ? '✓ ' + libEntry.status : 'Add to Library'} ▾</button>
                            <div class="lib-menu hidden" id="libMenu">
                                ${libStatuses.map(s => `<button class="lib-menu-row ${libEntry && libEntry.status === s ? 'active' : ''}" onclick="App.setLibraryStatus('${s}')">${s}</button>`).join('')}
                                ${libEntry && libEntry.status ? '<button class="lib-menu-row danger" onclick="App.setLibraryStatus(null)">Remove from Library</button>' : ''}
                            </div>
                        </div>
                        <button class="btn-ghost" onclick="App.markAllWatched()">${t.type === 'Movie' ? (localWatchedEps.includes(1) ? '✓ Watched' : 'Mark Watched') : (allWatchedLocal ? '✓ All Watched' : 'Mark All Watched')}</button>
                        ${t.trailerId ? `<button class="btn-ghost" onclick="App.openTrailer()">🎬 Trailer</button>` : ''}
                    </div>
                </div>
            </div>
            <div class="screen-pad">
                <button class="btn-secondary" onclick="App.collectionPicker(true)">Manage collections for this title</button>
            ${lower}
            </div>`;
        // Mobile inside layout v2 (2026-10-27): clean banner on top,
        // everything below it on dark. Desktop keeps everything
        // inside the hero, untouched.
        if (window.matchMedia('(max-width: 640px)').matches) {
            const hero = box.querySelector('.details-hero');
            const content = hero && hero.querySelector('.hero-content');
            const chips = content && content.querySelector('.hero-chips');
            const dTitle = content && content.querySelector('.hero-title');
            const sub = content && content.querySelector('.hero-title-sub');
            const genres = content && content.querySelector('.hero-genres');
            const syn = content && content.querySelector('.hero-synopsis');
            const acts = content && content.querySelector('.hero-actions');
            const play = acts && acts.querySelector('.btn-play');
            const mark = acts && acts.querySelector('button[onclick="App.markAllWatched()"]');
            const trailer = acts && acts.querySelector('button[onclick="App.openTrailer()"]');
            const libWrap = acts && acts.querySelector('.lib-wrap');
            if (hero && content && chips && dTitle && syn && acts) {
                const below = document.createElement('div');
                below.className = 'details-below';
                const divider = document.createElement('div');
                divider.className = 'details-divider';
                const aboutH = document.createElement('div');
                aboutH.className = 'details-about-h';
                aboutH.textContent = 'About this anime';
                below.append(chips, dTitle);
                if (sub) below.append(sub);
                if (genres) below.append(genres);
                below.append(divider, aboutH, syn);
                if (t.type !== 'Movie') {
                    const nextLine = document.createElement('div');
                    nextLine.className = 'details-next-ep';
                    nextLine.textContent = '◷ Episode ' + nextEp + ' · ' + (watchedEps.length ? 'Continue watching' : 'Start watching');
                    below.append(nextLine);
                }
                if (play) below.append(play);
                const row = document.createElement('div');
                row.className = 'details-btn-row';
                if (libWrap) {
                    // Icon-only library button: the picked status's logo,
                    // or a bookmark when the title is not in the library.
                    // Tapping it still opens the status menu, as before.
                    const libBtn = libWrap.querySelector('button');
                    const libStatus = libEntry && libEntry.status;
                    const bookmarkSVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>';
                    if (libBtn) libBtn.innerHTML = libStatus ? this.statusIconSVG(libStatus) : bookmarkSVG;
                    row.append(libWrap);
                }
                if (mark) {
                    // Icon-only tick: green while all watched, grey else.
                    mark.textContent = '✓';
                    mark.classList.toggle('is-watched', allWatchedLocal);
                    mark.title = allWatchedLocal ? 'All watched — tap to unwatch' : 'Mark watched';
                    row.append(mark);
                }
                if (trailer) { trailer.textContent = '🎬'; row.append(trailer); }
                below.append(row);
                hero.after(below);
                // Only the back button stays in the hero: clean banner.
                content.remove();
                // Full banner, never cut: swap the cropped background for
                // a real image fitted to mobile width. Gradient fallback
                // (no cover URL) keeps the old strip.
                const bg = hero.style.backgroundImage || '';
                const m = bg.match(/url\(['"]?(.*?)['"]?\)/);
                if (m && m[1]) {
                    const bannerImg = document.createElement('img');
                    bannerImg.className = 'details-banner-img';
                    bannerImg.src = m[1];
                    bannerImg.alt = '';
                    hero.style.backgroundImage = 'none';
                    hero.classList.add('has-banner-img');
                    hero.appendChild(bannerImg);
                }
            }
        }
    },

    toggleLibMenu(ev) {
        if (ev) ev.stopPropagation();
        const menu = document.getElementById('libMenu');
        if (!menu) return;
        const opening = menu.classList.contains('hidden');
        if (opening) {
            menu.classList.remove('hidden');
            const off = e => {
                if (!menu.contains(e.target)) { menu.classList.add('hidden'); document.removeEventListener('click', off); }
            };
            setTimeout(() => document.addEventListener('click', off), 0);
        } else {
            menu.classList.add('hidden');
        }
    },

    /* Add to Library writes to the LOCAL library (Fix 4c). */
    setLibraryStatus(status) {
        const t = this.titleById(this.currentTitleId);
        if (!t) return;
        Storage.setLocalStatus(t.id, status, this.titleMeta(t));
        const menu = document.getElementById('libMenu');
        if (menu) menu.classList.add('hidden');
        this.renderDetails();
        if (this.currentScreen === 'screen-library') this.renderLibrary();
    },

    markAllWatched() {
        const t = this.titleById(this.currentTitleId);
        if (!t) return;
        const total = this.episodeTotal(t, this.detailsUi.epData);
        if (!total) return;
        const watched = ((Storage.getWatched()[t.id] || {}).eps || []);
        const all = [];
        for (let n = 1; n <= total; n++) if (!this.isUpcomingEp(t, n, this.epDataFor(n))) all.push(n);
        if (!all.length) return;
        // Toggle: everything watched -> unwatch it all, else mark all.
        const allWatched = all.every(n => watched.includes(n));
        const next = allWatched ? [] : all;
        const changed = next.length !== watched.length || next.some(n => !watched.includes(n));
        // Revert does not sync: unwatching stays local only, tracker
        // progress is left alone. Marking still pushes, as before.
        // Both directions flow through the one funnel (push: false
        // for the revert keeps it local-only, flag included).
        if (changed) Tracker.setProgress(t, next.length ? Math.max.apply(null, next) : 0, undefined, { epsSet: next, push: next.length > 0 });
        this.renderDetails();
    },

    /* Save Episode (bookmark on episode cards) → Local library. */
    toggleSavedEp(titleId, n) {
        const t = this.titleById(titleId);
        Storage.toggleSavedEp(titleId, n, t ? this.titleMeta(t) : null);
        this.renderDetails();
    },

    isEpSaved(titleId, n) {
        const entry = Storage.getLocalEntry(titleId);
        return !!((entry && entry.savedEps) || []).includes(n);
    },

    /* Trailer: in-app YouTube embed modal (Fix 4d — ported from
       the reference build's approach: AniList trailer id →
       youtube-nocookie embed, backdrop/X dismiss). */
    openTrailer() {
        const t = this.titleById(this.currentTitleId);
        if (!t || !t.trailerId) return;
        /* Error 153 hardening: YouTube rejects embeds with a
           missing referrer policy (and file:// origins outright).
           The nocookie embed + an explicit referrerpolicy covers
           http(s); the Watch button is the escape hatch when the
           embed itself is refused, so you're never stuck. */
        const ytWatch = 'https://www.youtube.com/watch?v=' + encodeURIComponent(t.trailerId);
        const isFile = window.location.protocol === 'file:';
        this.openModal(`
            <h3 class="modal-title">${this._escEp(t.title)} — Trailer</h3>
            <div class="trailer-frame">
                <iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.trailerId)}?autoplay=1&rel=0" title="Trailer"
                    referrerpolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
            </div>
            ${isFile ? '<p class="text-secondary" style="font-size:12px">Running from a local file — if YouTube blocks the embed (Error 153), use the button below.</p>' : ''}
            <div style="display:flex; gap:10px">
                <button class="btn-primary" onclick="window.open('${this.esc(ytWatch)}', '_blank', 'noopener')">↗ Watch on YouTube</button>
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
            </div>
        `);
    },

    /* Movies / single-episode titles get the FULL Details
       treatment (Fix 9): progress card + one real episode card
       ("Complete Movie") — never a blank page. */
    movieSectionHtml(t) {
        const watchedEps = ((Storage.getWatched()[t.id] || {}).eps || []);
        const watched = watchedEps.includes(1);
        const pct = watched ? 100 : 0;
        const wave = this.wavePathD();
        const ep = this.epDataFor(1);
        const saved = this.isEpSaved(t.id, 1);
        const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        const saveSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
        const fallbackArt = this._safeImgUrl(t.cover)
            ? `background-image:url('${this._safeImgUrl(t.cover)}'); background-size:cover; background-position:center 30%`
            : `background:linear-gradient(150deg, hsl(${t.hue} 55% 32%), hsl(${t.hue + 40} 60% 14%))`;
        const art = (ep && this._safeImgUrl(ep.img)) ? `background-image:url('${this._safeImgUrl(ep.img)}'); background-size:cover; background-position:center` : fallbackArt;
        return `
            <div class="wp-card">
                <div class="wp-top"><span class="wp-lbl">Watching Progress</span><span class="wp-cnt">${watched ? 1 : 0} / 1</span><button class="btn-mini" onclick="App.openTrackingEditor('${this._sid(t.id)}')">⚙ Tracking</button></div>
                <svg class="wp-wave" viewBox="0 0 600 14" preserveAspectRatio="none" aria-hidden="true">
                    <path d="${wave}" fill="none" stroke="var(--focus-bg)" stroke-width="5" stroke-linecap="round"/>
                    <path d="${wave}" pathLength="100" stroke-dasharray="${pct} 100" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>
                </svg>
            </div>
            <div class="section-label">EPISODE</div>
            <div class="ep-big-strip">
                <div class="ep-big" onclick="App.playTitle('${this._sid(t.id)}', 1)">
                    <div class="ep-big-still" style="${art}">
                        <div class="ep-big-shade"></div>
                        <button class="ep-save ${saved ? 'on' : ''}" title="${saved ? 'Saved — tap to unsave' : 'Save this episode'}" onclick="event.stopPropagation(); App.toggleSavedEp('${this._sid(t.id)}', 1)">${saveSvg}</button>
                        <button class="ep-eye ${watched ? 'on' : ''}" title="${watched ? 'Viewed — tap to unmark' : 'Mark as viewed'}" onclick="event.stopPropagation(); App.toggleWatchedEp('${this._sid(t.id)}', 1)">${eyeSvg}</button>
                        <div class="ep-big-body">
                            <span class="ep-chip">S1 · E1</span>
                            <div class="ep-big-title">${ep && ep.title ? this._escEp(ep.title) : 'Complete Movie'}</div>
                            <div class="ep-big-syn">${ep && ep.overview ? this._escEp(ep.overview) : 'No episode overview available.'}</div>
                            <div class="ep-big-foot"><span>${ep && ep.runtime ? ep.runtime + 'm' : (t.duration ? t.duration + 'm' : '')}</span><span>${ep ? this.formatEpDate(ep.date) : (t.year || '')}</span></div>
                        </div>
                    </div>
                </div>
            </div>`;
    },

    /* ---------- Tracking editor (Fix 5) ----------
       Design adopted from the reference Tracker Tool popup (his
       ruling: take the design as-is, edits on request), skinned
       to GAnime and wired to REAL pushes only: AniList saves
       progress/status/score/dates/notes via its API; Simkl
       saves watched history; MAL saves status/episodes via the
       relay (scrobbling live since 2026-10-28).
       Save stays disabled until something is actually dirty,
       and every service reports its own result. */
    _teDraft: null,

    openTrackingEditor(titleId) {
        const t = this.titleById(titleId || this.currentTitleId);
        if (!t) return;
        const total = this.episodeTotal(t);
        const localCount = ((Storage.getWatched()[t.id] || {}).eps || []).length;
        /* AniList fields read AniList's own list only: the displayed
           slot may hold another provider's list (e.g. the Simkl
           tab), and loading that entry into AniList's fields mixed
           the two trackers. Simkl fields read Simkl's own cache. */
        let alEntry = null;
        if (this.trackingLists && this.trackingListsProvider === 'AniList') {
            Object.values(this.trackingLists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && e.media.id === t.id) alEntry = e;
            }));
        }
        let skEntry = null;
        const skCache = this.trackingCache && this.trackingCache['Simkl'];
        if (skCache && skCache.lists) {
            Object.values(skCache.lists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && (e.media.id === t.id || (t.anilistId && e.media.anilistId === t.anilistId))) skEntry = e;
            }));
        }
        const statusMap = { CURRENT: 'Watching', COMPLETED: 'Completed', PLANNING: 'Plan to Watch', PAUSED: 'On Hold', DROPPED: 'Dropped', REPEATING: 'Rewatching' };
        /* MAL entry: this session's MAL cache first (full entries,
           matched by AniList id or MAL id — MAL's own statuses
           have no Rewatching). The persisted TrackStore list
           upgrades the draft below when this session hasn't
           loaded MAL yet. */
        let malEntry = null;
        const malMem = this.trackingCache['MyAnimeList'];
        if (malMem && malMem.lists) {
            Object.values(malMem.lists).forEach(g => (g.entries || []).forEach(e => {
                if (e.media && (e.media.id === t.id || (t.malId && e.media.malId === t.malId))) malEntry = e;
            }));
        }
        const malStatusMap = { CURRENT: 'Watching', COMPLETED: 'Completed', PLANNING: 'Plan to Watch', PAUSED: 'On Hold', DROPPED: 'Dropped' };
        this._teDraft = {
            titleId: t.id, total,
            anilist: {
                status: alEntry ? (statusMap[alEntry.status] || 'Watching') : 'Watching',
                progress: alEntry ? (alEntry.progress || 0) : localCount,
                score: alEntry && alEntry.score ? alEntry.score : 0,
                start: '', finish: '', notes: '', dirty: false, touched: {}
            },
            /* Score seeds from Simkl's own entry (user_rating);
               memo/privacy aren't fetched, so they seed blank and
               are only sent when the user actually edits them. */
            simkl: { status: skEntry ? (statusMap[skEntry.status] || 'Watching') : 'Watching', origStatus: skEntry ? (statusMap[skEntry.status] || 'Watching') : null, statusTouched: false, progress: skEntry ? (skEntry.progress || 0) : localCount, origProgress: skEntry ? (skEntry.progress || 0) : null, score: skEntry ? (skEntry.score || 0) : 0, memo: '', priv: false, dirty: false, touched: {} },
            mal: {
                status: malEntry ? (malStatusMap[malEntry.status] || 'Watching') : 'Watching',
                progress: malEntry ? (malEntry.progress || 0) : localCount,
                /* Phase 7: MAL scores finally ride along — the
                   list entry already carries list_status.score. */
                score: malEntry ? (malEntry.score || 0) : 0,
                dirty: false, touched: {}
            },
            results: {}
        };
        this.renderTrackingEditor();
        /* Tracker layer Phase 1: no session cache for MAL yet —
           upgrade the MAL card from the persisted TrackStore list
           when it lands. Never overwrites an edit the user already
           made, and never reopens a closed editor. */
        if (!malEntry && typeof TrackStore !== 'undefined') {
            const pid = Storage.getActiveProfileId();
            TrackStore.getList('MyAnimeList', pid).then(stored => {
                const d = this._teDraft;
                if (!stored || !d || d.titleId !== t.id || d.mal.dirty) return;
                let found = null;
                Object.values(stored.lists).forEach(g => (g.entries || []).forEach(e => {
                    if ((e.anilistId && ('a' + e.anilistId) === t.id) || (t.malId && e.malId === t.malId)) found = e;
                }));
                if (found) {
                    d.mal.status = malStatusMap[found.status] || 'Watching';
                    d.mal.progress = found.progress || 0;
                    d.mal.score = found.score || 0;
                    this.renderTrackingEditor();
                }
            }).catch(() => {});
        }
    },

    _teDirtyCount() {
        const d = this._teDraft;
        if (!d) return 0;
        return (d.anilist.dirty ? 1 : 0) + (d.simkl.dirty ? 1 : 0) + (d.mal.dirty ? 1 : 0);
    },

    _teSyncFooter() {
        const n = this._teDirtyCount();
        const btn = document.getElementById('teSaveBtn');
        if (btn) btn.disabled = !n;
    },

    _teSet(service, field, value) {
        const d = this._teDraft;
        if (!d) return;
        d[service][field] = value;
        d[service].dirty = true;
        /* Dirty-field tracking: teSave sends only fields the
           user actually touched, so a seeded 0/blank can never
           wipe a real tracker value on a progress-only save. */
        if (!d[service].touched) d[service].touched = {};
        d[service].touched[field] = true;
        if (service === 'simkl' && field === 'status') d.simkl.statusTouched = true;
        this._teSyncFooter();
    },

    renderTrackingEditor() {
        const d = this._teDraft;
        if (!d) return;
        const t = this.titleById(d.titleId);
        if (!t) return;
        const alConn = Storage.getAnilistConn();
        const skConn = Storage.getSimklConn();
        const malConn = Storage.getMalConn();
        const alOk = !!(alConn && alConn.accessToken);
        const skOk = !!(skConn && skConn.accessToken);
        const malOk = !!(malConn && malConn.accessToken);
        const statuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const statusOpts = sel => statuses.map(s => `<option value="${s}" ${sel === s ? 'selected' : ''}>${s}</option>`).join('');
        const malStatuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped'];
        const malOpts = sel => malStatuses.map(s => `<option value="${s}" ${sel === s ? 'selected' : ''}>${s}</option>`).join('');
        const resLine = key => d.results[key] ? `<div class="te-result ${d.results[key].ok ? 'ok' : 'err'}">${this._escEp(d.results[key].msg)}</div>` : '';
        /* Simkl Phase 3: a plain-mark failure from earlier
           shows here too, with its reason and a Retry — the
           editor is where he looks when a title won't sync. */
        const pendingNote = key => {
            const prov = key === 'simkl' ? 'Simkl' : key === 'mal' ? 'MyAnimeList' : 'AniList';
            const p = (typeof Tracker !== 'undefined' && Tracker._outboxReasons) ? Tracker._outboxReasons[prov] : null;
            if (!p || p.titleId !== d.titleId) return '';
            return `<div class="te-result err">Unsynced change — ${this._escEp((p.reason || 'Sync failed').slice(0, 120))} <button class="btn-mini" onclick="Tracker.retryOutbox().then(() => App.renderTrackingEditor())">Retry</button></div>`;
        };
        const epRow = (svc, val) => `
            <div class="te-row">
                <span class="te-label">Watched Episodes</span>
                <span class="te-stepper">
                    <button class="btn-mini" onclick="App._teSet('${svc}','progress', Math.max(0, App._teDraft.${svc}.progress - 1)); App.renderTrackingEditor()">−</button>
                    <b id="te-${svc}-count">${val} / ${d.total || '?'}</b>
                    <button class="btn-mini" onclick="App._teSet('${svc}','progress', Math.min(App._teDraft.total || 9999, App._teDraft.${svc}.progress + 1)); App.renderTrackingEditor()">+</button>
                </span>
            </div>
            <input type="range" class="setting-range te-range" min="0" max="${d.total || 100}" value="${val}"
                oninput="App._teSet('${svc}','progress', parseInt(this.value, 10)); document.getElementById('te-${svc}-count').textContent = this.value + ' / ${d.total || '?'}'">`;
        this.openModal(`
            <div class="te-head">
                ${this._safeImgUrl(t.poster) ? `<img class="te-poster" src="${this._safeImgUrl(t.poster)}" alt="">` : ''}
                <div class="te-head-text">
                    <div class="te-chiprow"><span class="te-tool-chip">Tracker Tool</span><span class="te-score">★ ${t.score}</span></div>
                    <h3 class="modal-title" style="margin:4px 0 0">${this._escEp(t.title)}</h3>
                </div>
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand al">AL</span>
                    <span class="te-name">AniList</span>
                    <span class="te-conn">${alOk ? '@' + this.esc(alConn.user ? alConn.user.name : '') : 'Not Connected'}</span>
                    ${t.anilistId ? `<button class="btn-mini" onclick="window.open('https://anilist.co/anime/${this._sid(t.anilistId)}', '_blank')">Open ↗</button>` : ''}
                    ${alOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectAnilistOneClick()">Connect</button>'}
                </div>
                ${alOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('anilist','status', this.value)">${statusOpts(d.anilist.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (AniList scale 0–10.0) · <b id="te-al-score">${(d.anilist.score ?? '—')}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="0.1" value="${d.anilist.score}"
                            oninput="App._teSet('anilist','score', parseFloat(this.value)); document.getElementById('te-al-score').textContent = this.value">
                    </div>
                </div>
                ${epRow('anilist', d.anilist.progress)}
                <details class="te-adv">
                    <summary>Advanced Options</summary>
                    <div class="te-grid">
                        <div><div class="te-label">Start Date</div><input type="date" class="app-input" value="${d.anilist.start}" onchange="App._teSet('anilist','start', this.value)"></div>
                        <div><div class="te-label">Finish Date</div><input type="date" class="app-input" value="${d.anilist.finish}" onchange="App._teSet('anilist','finish', this.value)"></div>
                    </div>
                    <div class="te-label" style="margin-top:10px">Personal Notes</div>
                    <input type="text" class="app-input" placeholder="Add personal notes or impressions…" value="${this._escEp(d.anilist.notes)}" onchange="App._teSet('anilist','notes', this.value)">
                </details>` : ''}
                ${resLine('anilist')}${pendingNote('anilist')}
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand mal">MAL</span>
                    <span class="te-name">MyAnimeList</span>
                    <span class="te-conn">${malConn && malConn.user ? '@' + this.esc(malConn.user.name) : (malConn && malConn.accessToken ? 'Connected' : 'Not Connected')}</span>
                    ${t.malId ? `<button class="btn-mini" onclick="window.open('https://myanimelist.net/anime/${this._sid(t.malId)}', '_blank')">Open ↗</button>` : ''}
                    ${malOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectMalOneClick()">Connect</button>'}
                </div>
                ${malOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('mal','status', this.value)">${malOpts(d.mal.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (MAL scale 1–10) · <b id="te-mal-score">${d.mal.score || '—'}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="1" value="${d.mal.score}"
                            oninput="App._teSet('mal','score', parseInt(this.value, 10)); document.getElementById('te-mal-score').textContent = this.value === '0' ? '—' : this.value">
                    </div>
                </div>
                ${epRow('mal', d.mal.progress)}
                <div class="te-note">Status, watched episodes and score are pushed to MAL from this editor in one call (0 = leave your MAL score unchanged).</div>` : ''}
                ${resLine('mal')}${pendingNote('mal')}
            </div>
            <div class="te-card">
                <div class="te-card-head">
                    <span class="te-brand sk">SK</span>
                    <span class="te-name">Simkl</span>
                    <span class="te-conn">${skOk ? 'Connected' : 'Not Connected'}</span>
                    <button class="btn-mini" onclick="window.open('https://simkl.com/', '_blank')">Open ↗</button>
                    ${skOk ? '' : '<button class="btn-mini" onclick="App.closeModal(); App.connectSimklOneClick()">Connect</button>'}
                </div>
                ${skOk ? `
                <div class="te-grid">
                    <div>
                        <div class="te-label">Status</div>
                        <select class="setting-select" onchange="App._teSet('simkl','status', this.value)">${statusOpts(d.simkl.status)}</select>
                    </div>
                    <div>
                        <div class="te-label">Score (Simkl scale 1–10) · <b id="te-sk-score">${d.simkl.score || '—'}</b></div>
                        <input type="range" class="setting-range te-range" min="0" max="10" step="1" value="${d.simkl.score}"
                            oninput="App._teSet('simkl','score', parseInt(this.value, 10)); document.getElementById('te-sk-score').textContent = this.value">
                    </div>
                </div>
                ${epRow('simkl', d.simkl.progress)}
                <div class="te-label" style="margin-top:10px">Simkl Memo <span class="te-count">${(d.simkl.memo || '').length}/140</span></div>
                <input type="text" class="app-input" maxlength="140" placeholder="Memo note (max 140 chars)…" value="${this._escEp(d.simkl.memo)}" onchange="App._teSet('simkl','memo', this.value)">
                <div class="te-row" style="margin-top:10px">
                    <span class="te-label">🔒 Private Entry on Simkl</span>
                    <label class="switch"><input type="checkbox" ${d.simkl.priv ? 'checked' : ''} onchange="App._teSet('simkl','priv', this.checked)"><span class="switch-track"></span></label>
                </div>
                <div class="te-note">Watched episodes, status, score and memo (with its privacy) are pushed to Simkl from this editor — only fields you change are sent (score 0 leaves your Simkl rating unchanged).</div>` : ''}
                ${resLine('simkl')}${pendingNote('simkl')}
            </div>
            <div class="te-footer">
                <button class="btn-secondary" onclick="App.closeModal()">Close</button>
                <button class="btn-primary" id="teSaveBtn" ${this._teDirtyCount() ? '' : 'disabled'} onclick="App.teSave()">Save Progress</button>
            </div>
        `);
    },

    async teSave() {
        const d = this._teDraft;
        if (!d) return;
        const t = this.titleById(d.titleId);
        if (!t) return;
        const btn = document.getElementById('teSaveBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
        const fuzzy = v => {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
            return m ? { year: +m[1], month: +m[2], day: +m[3] } : null;
        };
        const apiStatus = { 'Watching': 'CURRENT', 'Completed': 'COMPLETED', 'Plan to Watch': 'PLANNING', 'On Hold': 'PAUSED', 'Dropped': 'DROPPED', 'Rewatching': 'REPEATING' };
        if (d.anilist.dirty) {
            const conn = Storage.getAnilistConn();
            if (conn && conn.accessToken && t.anilistId) {
                try {
                    const token = await this.anilistAccessToken();
                    /* Only touched fields ride along: an untouched
                       score slider (seeded 0 when no entry was
                       loaded) must never send scoreRaw:0 and wipe
                       the real AniList score. Explicitly setting
                       the slider to 0 still sends 0 = clear. */
                    const alTouched = d.anilist.touched || {};
                    await AniList.saveProgress(token, t.anilistId, d.anilist.progress, apiStatus[d.anilist.status] || 'CURRENT', {
                        score: alTouched.score ? d.anilist.score : null,
                        notes: alTouched.notes ? d.anilist.notes : null,
                        startedAt: alTouched.start ? fuzzy(d.anilist.start) : null,
                        completedAt: alTouched.finish ? fuzzy(d.anilist.finish) : null
                    });
                    /* Hole-preserving local write: fill 1..progress
                       but keep deliberate marks above it instead of
                       rewriting watched as a flat range. */
                    const epsSet = new Set(((Storage.getWatched()[t.id] || {}).eps || []).filter(n => n > d.anilist.progress));
                    for (let n = 1; n <= d.anilist.progress; n++) epsSet.add(n);
                    Storage.setWatchedEps(t.id, [...epsSet].sort((a, b) => a - b), this.titleMeta(t));
                    d.results.anilist = { ok: true, msg: 'AniList — saved ✓' };
                    d.anilist.dirty = false;
                    /* Phase 5: the confirmed save updates the cached
                       entry + visible card right now (the timestamp
                       invalidation below still forces a fresh fetch
                       next time — instant UI now, verified data
                       later). The editor can't use the full
                       setProgress funnel: its saves are
                       per-provider (with score/notes/dates here),
                       so it shares only the apply step. */
                    Tracker.applyLocal('AniList', t, d.anilist.progress, apiStatus[d.anilist.status] || 'CURRENT');
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.anilist = { ok: false, msg: 'AniList — ' + ((e && e.message) || 'save failed') };
                }
            } else {
                d.results.anilist = { ok: false, msg: 'AniList — not connected' };
            }
        }
        if (d.simkl.dirty) {
            const sk = Storage.getSimklConn();
            if (sk && sk.accessToken) {
                try {
                    /* Status rides the history call only when the
                       user actually changed it (touched the select,
                       or it differs from the cached entry): sending
                       the fallback 'Watching' on an episodes-only
                       save would wrongly flip a Completed show. */
                    const skTouched = d.simkl.touched || {};
                    /* Score/memo/privacy ride the same history call
                       (rating + memo{is_private}) — but only when
                       touched, so seeded blanks never overwrite.
                       Memo needs a status to attach to, so a
                       memo/rating-only save carries the current
                       status explicitly. Progress likewise only
                       sends when touched: a score-only edit must
                       not re-mark episodes. */
                    const skExtra = {};
                    if (skTouched.score && d.simkl.score > 0) skExtra.rating = d.simkl.score;
                    if (skTouched.memo || skTouched.priv) skExtra.memo = { text: d.simkl.memo || '', is_private: !!d.simkl.priv };
                    let statusToSend = (d.simkl.statusTouched || (d.simkl.origStatus && d.simkl.status !== d.simkl.origStatus)) ? d.simkl.status : null;
                    if (!statusToSend && (skExtra.memo || skExtra.rating)) statusToSend = d.simkl.origStatus || d.simkl.status;
                    const progressToSend = skTouched.progress ? d.simkl.progress : 0;
                    /* Explicit editor lowering: history-add can
                       only add episodes, so a lower count must
                       REMOVE the range above it or Simkl keeps
                       the old progress while we report saved. */
                    if (skTouched.progress && d.simkl.origProgress != null && d.simkl.progress < d.simkl.origProgress) {
                        await this._simklCall(sk, tok => Trackers.simklRemoveProgress(sk.clientId, tok, t, d.simkl.progress + 1, d.simkl.origProgress));
                        if (statusToSend || skExtra.rating || skExtra.memo) {
                            await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, 0, statusToSend, skExtra));
                        }
                    } else {
                        await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, progressToSend, statusToSend, skExtra));
                    }
                    d.results.simkl = { ok: true, msg: 'Simkl — saved ✓' };
                    d.simkl.dirty = false;
                    /* Phase 5: same instant apply as AniList above
                       (status only when actually changed — an
                       episodes-only save must not flip a Completed
                       show to Watching, same rule as the push). */
                    Tracker.applyLocal('Simkl', t, d.simkl.progress, statusToSend ? (apiStatus[d.simkl.status] || 'CURRENT') : null);
                    /* Same invalidation the AniList and MAL blocks
                       already do: without it, even a tab switch
                       within 60 s kept showing the old progress. */
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.simkl = { ok: false, msg: 'Simkl — ' + ((e && e.message) || 'save failed') };
                }
            } else {
                d.results.simkl = { ok: false, msg: 'Simkl — not connected' };
            }
        }
        if (d.mal.dirty) {
            const ml = Storage.getMalConn();
            if (ml && ml.accessToken && t.malId) {
                try {
                    const malApiStatus = { 'Watching': 'watching', 'Completed': 'completed', 'Plan to Watch': 'plan_to_watch', 'On Hold': 'on_hold', 'Dropped': 'dropped' };
                    /* Phase 7: score rides the SAME update call
                       (MAL's update is partial — a 0 slider means
                       "don't touch my score", so it is omitted,
                       never sent as a wipe). Needs relay v7 to
                       actually forward it; older relays ignore
                       the extra field harmlessly. */
                    const malBody = { access_token: ml.accessToken, anime_id: t.malId, status: malApiStatus[d.mal.status] || 'watching', num_watched_episodes: d.mal.progress, ...((d.mal.touched && d.mal.touched.score && d.mal.score > 0) ? { score: d.mal.score } : {}) };
                    let r = await this._malRelayPost('/mal/update', malBody);
                    if (!r.ok && r.status === 401) {
                        const fresh = await this._malRefreshAccess(ml);
                        if (fresh) r = await this._malRelayPost('/mal/update', { ...malBody, access_token: fresh });
                    }
                    if (!r.ok) throw new Error((r.data && (r.data.error || r.data.message)) || 'save failed');
                    d.results.mal = { ok: true, msg: 'MAL — saved ✓' };
                    d.mal.dirty = false;
                    /* Phase 5: same instant apply as above. */
                    Tracker.applyLocal('MyAnimeList', t, d.mal.progress, apiStatus[d.mal.status] || 'CURRENT', d.mal.score > 0 ? d.mal.score : null);
                    this.trackingListsAt = 0;
                    Object.values(this.trackingCache).forEach(e => { e.at = 0; });
                } catch (e) {
                    d.results.mal = { ok: false, msg: 'MAL — ' + ((e && e.message) || 'save failed') };
                }
            } else if (!t.malId) {
                d.results.mal = { ok: false, msg: 'MAL — no MAL id for this title' };
            } else {
                d.results.mal = { ok: false, msg: 'MAL — not connected' };
            }
        }
        this.renderTrackingEditor();
        if (this.currentScreen === 'screen-details') this.renderDetails();
        if (this.currentScreen === 'screen-home') this.renderContinueWatching();
    },

    /* ---------- Streams: ID bridge + Select Stream screen ---------- */
    streamsState: null,

    /* Addons speak IMDb / Kitsu / AniList / MAL ids; our catalog
       speaks AniList. Bridge: AniList gives the MAL id; Jikan
       (MAL's public API) exposes the IMDb link; Kitsu's mapping
       API resolves MAL -> Kitsu. Resolved once, then cached. */
    /* Item 9 ID-trust helpers. Unresolved beats guessed: a
       wrong id asks addons for a different show, while a
       missing dialect simply is not queried. */
    _normIdTitle(v) {
        return String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/&/g, ' and ')
            .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
    },
    _validKitsuId(v) { return /^\d+$/.test(String(v || '')) ? String(v) : null; },
    _validImdbId(v) { return /^tt\d+$/.test(String(v || '')) ? String(v) : null; },
    _validNumericId(v) { return /^\d+$/.test(String(v || '')) ? Number(v) : null; },
    /* Exact/normalized title + year (when known) + clear format
       agreement, and the match must be UNIQUE. Anything else is
       ambiguous and stays unresolved — never first-result. */
    _exactTitleMatch(candidates, t, titlesOf, yearOf, isMovieOf) {
        const want = this._normIdTitle(t && t.title);
        const wantRomaji = this._normIdTitle(t && t.titleRomaji);
        if (!want && !wantRomaji) return null;
        const year = (t && /^\d{4}$/.test(String(t.year || ''))) ? String(t.year) : null;
        const hits = (candidates || []).filter(c => {
            const titles = (titlesOf(c) || []).map(x => this._normIdTitle(x)).filter(Boolean);
            if (!titles.includes(want) && !(wantRomaji && titles.includes(wantRomaji))) return false;
            if (year && String(yearOf(c) || '') !== year) return false;
            if (t && t.type === 'Movie' && isMovieOf(c) === false) return false;
            if (t && t.type && t.type !== 'Movie' && isMovieOf(c) === true) return false;
            return true;
        });
        return hits.length === 1 ? hits[0] : null;
    },
    async _idFetchJson(url, deadline) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('id resolution deadline');
        const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(3500, remaining)) });
        if (!r.ok) throw new Error('id lookup ' + r.status);
        return r.json();
    },
    _idCacheFresh(entry, t) {
        if (!entry || !entry.fetchedAt) return false; /* legacy = stale, re-resolve */
        const age = Date.now() - entry.fetchedAt;
        if (age < 0) return false;
        const complete = !!(this._validKitsuId(entry.kitsu)
            && (Number.isInteger(entry.season) || (t && t.type === 'Movie')));
        if (complete) return age < 30 * 24 * 3600000;
        if (entry.kitsu || entry.imdb) return age < 6 * 3600000; /* partial: short */
        return age < 3600000; /* negative: shortest */
    },

    async resolveAddonIds(t) {
        const deadline = Date.now() + 5500;
        /* 0) Self-heal missing AniList/MAL ids ONLY on an exact,
           unique title+year match (or same known id). Ambiguous
           search results attach nothing. */
        if ((!t.anilistId || !t.malId) && t.title) {
            try {
                const found = await Promise.race([
                    AniList.search(t.title, 10),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('heal deadline')), Math.max(1, deadline - Date.now())))
                ]);
                let heal = null;
                if (t.anilistId) heal = (found || []).find(x => Number(x.anilistId) === Number(t.anilistId)) || null;
                else if (t.malId) heal = (found || []).find(x => Number(x.malId) === Number(t.malId)) || null;
                else heal = this._exactTitleMatch(found, t,
                    x => [x.title, x.titleRomaji], x => x.year,
                    x => x.type === 'Movie' ? true : (x.type ? false : null));
                if (heal) {
                    if (!t.anilistId) t.anilistId = this._validNumericId(heal.anilistId);
                    if (!t.malId) t.malId = this._validNumericId(heal.malId);
                }
            } catch (e) { /* unresolved — return what we have */ }
        }
        const ids = { tt: null, kitsu: null, anilist: this._validNumericId(t.anilistId),
            mal: this._validNumericId(t.malId), season: null, epOffset: 0 };
        if (!ids.anilist) return ids;
        const cache = Storage.getIdMap();
        const hit = cache[ids.anilist];
        if (this._idCacheFresh(hit, t)) {
            ids.tt = this._validImdbId(hit.imdb);
            ids.kitsu = this._validKitsuId(hit.kitsu);
            ids.season = Number.isInteger(hit.season) && hit.season > 0 ? hit.season : null;
            ids.epOffset = Number.isInteger(hit.epOffset) && hit.epOffset > 0 ? hit.epOffset : 0;
            return ids;
        }
        const sources = [];
        /* 1) PRIMARY: api.ani.zip keyed by AniList id — a direct
           mapping, not a search, so no title matching needed.
           Values are still shape-validated before use/cache. */
        try {
            const jz = await this._idFetchJson('https://api.ani.zip/mappings?anilist_id=' + ids.anilist, deadline);
            const m = (jz && jz.mappings) || {};
            ids.kitsu = this._validKitsuId(m.kitsu_id);
            ids.tt = this._validImdbId(m.imdb_id);
            if (!ids.mal) ids.mal = this._validNumericId(m.mal_id);
            const ep1 = jz && jz.episodes && jz.episodes['1'];
            if (ep1) {
                if (Number.isInteger(ep1.seasonNumber) && ep1.seasonNumber > 0) ids.season = ep1.seasonNumber;
                if (Number.isInteger(ep1.absoluteEpisodeNumber) && ep1.absoluteEpisodeNumber > 1) ids.epOffset = ep1.absoluteEpisodeNumber - 1;
            }
            if (ids.kitsu || ids.tt) sources.push('ani.zip');
        } catch (e) { /* ani.zip down — fallbacks below */ }
        /* 2) Kitsu mapping table by MAL/AniList id, in parallel.
           Deterministic priority; distinct ids across rows/hosts
           for the same query = ambiguous, refuse that query. */
        if (!ids.kitsu && Date.now() < deadline) {
            const queries = [];
            if (ids.mal) queries.push('filter[externalSite]=myanimelist/anime&filter[externalId]=' + ids.mal);
            queries.push('filter[externalSite]=anilist/anime&filter[externalId]=' + ids.anilist);
            const jobs = [];
            queries.forEach((q, qi) => ['https://kitsu.app', 'https://kitsu.io'].forEach((host, hi) => {
                jobs.push(this._idFetchJson(host + '/api/edge/mappings?' + q + '&include=item', deadline)
                    .then(j => ({ qi, hi, j })).catch(() => null));
            }));
            const results = (await Promise.all(jobs)).filter(Boolean)
                .sort((a, b) => a.qi - b.qi || a.hi - b.hi);
            for (const { j } of results) {
                const foundIds = [...new Set(((j && j.data) || []).map(row => {
                    const item = row && row.relationships && row.relationships.item && row.relationships.item.data;
                    if (!item || (item.type && item.type !== 'anime')) return null;
                    return this._validKitsuId(item.id);
                }).filter(Boolean))];
                if (foundIds.length === 1) { ids.kitsu = foundIds[0]; sources.push('kitsu-mapping'); break; }
                /* >1 distinct = ambiguous mapping; 0 = no mapping.
                   Either way this query resolves nothing. */
            }
        }
        /* 3) Kitsu title search: exact/normalized title + year,
           unique, or unresolved. A season-stripped query is only
           trusted when the year pins the exact entry. */
        if (!ids.kitsu && t.title && Date.now() < deadline) {
            const stripped = t.title.replace(/\s+Season\s+\d+.*$/i, '').trim();
            const tries = (stripped && stripped !== t.title && /^\d{4}$/.test(String(t.year || '')))
                ? [t.title, stripped] : [t.title];
            for (const qTitle of tries) {
                if (ids.kitsu || Date.now() >= deadline) break;
                try {
                    const j3 = await this._idFetchJson('https://kitsu.app/api/edge/anime?filter[text]='
                        + encodeURIComponent(qTitle) + '&page[limit]=10', deadline);
                    const match = this._exactTitleMatch((j3 && j3.data) || [],
                        Object.assign({}, t, { title: qTitle }),
                        item => {
                            const a = item.attributes || {};
                            const tt = a.titles || {};
                            return [a.canonicalTitle, tt.en, tt.en_jp, tt.ja_jp]
                                .concat(a.abbreviatedTitles || []);
                        },
                        item => {
                            const sd = item.attributes && item.attributes.startDate;
                            return sd ? String(sd).slice(0, 4) : null;
                        },
                        item => {
                            const sub = String((item.attributes || {}).subtype || '').toLowerCase();
                            return sub ? sub === 'movie' : null;
                        });
                    if (match) {
                        ids.kitsu = this._validKitsuId(match.id);
                        if (ids.kitsu) sources.push('kitsu-title');
                    }
                } catch (e) { /* unresolved kitsu — other ids still apply */ }
            }
        }
        /* 4) IMDb via Jikan external links: only a real
           imdb.com/title/tt… link, unique, bounded retry. */
        if (ids.mal && !ids.tt) {
            for (let attempt = 0; attempt < 2 && !ids.tt && Date.now() < deadline; attempt++) {
                try {
                    const j = await this._idFetchJson('https://api.jikan.moe/v4/anime/' + ids.mal + '/external', deadline);
                    const foundIds = [...new Set(((j && j.data) || []).map(e => {
                        const m = /imdb\.com\/title\/(tt\d+)/i.exec((e && e.url) || '');
                        return m ? m[1] : null;
                    }).filter(Boolean))];
                    if (foundIds.length === 1) { ids.tt = foundIds[0]; sources.push('jikan'); }
                    else if (foundIds.length > 1) break; /* ambiguous — refuse */
                } catch (e) { /* bridge source down */ }
                if (!ids.tt && attempt === 0 && deadline - Date.now() > 900) {
                    await new Promise(res => setTimeout(res, 700));
                }
            }
        }
        /* Cache v2: partial/negative entries are cached ONLY as
           incomplete with short TTL (see _idCacheFresh) — never
           as complete, never forever. This also overwrites any
           legacy poisoned entry for this title. */
        cache[ids.anilist] = {
            imdb: ids.tt, kitsu: ids.kitsu, season: ids.season, epOffset: ids.epOffset,
            fetchedAt: Date.now(), source: sources.join('+') || 'none',
            complete: !!(ids.kitsu && (ids.season !== null || t.type === 'Movie'))
        };
        Storage.saveIdMap(cache);
        return ids;
    },

    /* All id forms this addon understands, best first. Callers
       query EVERY candidate and merge (the aggregator strategy).
       CRITICAL dialect rule: IMDb ids take :season:episode, but
       Kitsu / AniList / MAL ids take ONLY :episode — each of
       those databases already splits seasons into separate
       entries, so a season segment makes the id unparseable
       and addons like Torrentio return empty lists. */
    streamIdsFor(addon, ids, t, episode) {
        const prefixes = addon.idPrefixes || [];
        const wants = p => !prefixes.length || prefixes.some(x => x.indexOf(p) === 0);
        const ep = episode || 1;
        const isMovie = t.type === 'Movie';
        const out = [];
        /* An IMDb id points at the WHOLE series, so a sequel entry
           ("Season 2", "2nd Season") must ask for its real season —
           hardcoding :1: fetched Season 1 for Black Clover Season 2
           (his live catch, 2026-10-23). Kitsu/AniList/MAL ids are
           per-season entries already and need no season number. */
        /* Item 9: IMDb coordinates only from a MEASURED season
           (ani.zip). No title-regex guess, no default season 1 —
           a "Part 2" cour or split season would ask for the
           wrong episodes. Unknown season = tt dialect simply
           not queried; kitsu/anilist/mal are per-entry exact. */
        const seasonNum = (Number.isInteger(ids.season) && ids.season > 0) ? ids.season : null;
        const kitsuId = this._validKitsuId(ids.kitsu);
        const ttId = this._validImdbId(ids.tt);
        const anilistId = this._validNumericId(ids.anilist);
        const malId = this._validNumericId(ids.mal);
        /* Kitsu first: it is season-exact for anime. No id is
           ever fabricated from another database's id. */
        if (kitsuId && wants('kitsu')) out.push(isMovie ? 'kitsu:' + kitsuId : 'kitsu:' + kitsuId + ':' + ep);
        if (ttId && wants('tt')) {
            if (isMovie) out.push(ttId);
            else if (seasonNum !== null) {
                out.push(ttId + ':' + seasonNum + ':' + ep);
                /* Long-running series are often indexed by absolute
                   episode under season 1 (ani.zip measured the
                   offset — no per-show magic numbers). */
                if (Number.isInteger(ids.epOffset) && ids.epOffset > 0) out.push(ttId + ':1:' + (ids.epOffset + ep));
            }
        }
        if (anilistId && wants('anilist')) out.push(isMovie ? 'anilist:' + anilistId : 'anilist:' + anilistId + ':' + ep);
        if (malId && wants('mal')) out.push(isMovie ? 'mal:' + malId : 'mal:' + malId + ':' + ep);
        return out;
    },

    playTitle(id, episode) {
        const t = this.titleById(id);
        if (t && episode && this.isUpcomingEp(t, episode, this.currentTitleId === id ? this.epDataFor(episode) : null)) return;
        this.openStreams(id, episode || null);
    },

    /* Streams back: normal flow just re-shows the already-rendered
       Details (preserves episode list state). Refresh flow: the
       Details section is still empty at boot, so a bare navigate
       would show a blank screen — render it properly instead. */
    backToDetails() {
        const st = this.streamsState;
        const titleId = st ? st.titleId : this.currentTitleId;
        if (!titleId) { this.goBack(); return; }
        const box = document.getElementById('screen-details');
        if (box && box.innerHTML.trim() && this.currentTitleId === titleId) {
            this.navigate('screen-details');
        } else {
            this.openDetails(titleId);
        }
    },

    openStreams(titleId, episode) {
        const guardT = this.titleById(titleId);
        if (guardT && episode && this.isUpcomingEp(guardT, episode, this.currentTitleId === titleId ? this.epDataFor(episode) : null)) return;
        /* Addon chips from the first frame (2026-10-26, iOS
           report): the chips row used to wait for loadStreams'
           heal + ID-bridge phases, so during the opening seconds
           of a search no installed addon showed at all — just the
           "Fetching…" text. Seeding the list synchronously here
           means every installed addon shows with its spinning
           circle for the WHOLE search, from tap to results. */
        const seedAddons = Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this.streamsState = { titleId, episode: episode || null, groups: [], flat: [], loading: true, tab: 'all', supportedOnly: false, addons: seedAddons };
        this.navigate('screen-streams');
        this.renderStreams();
        this.loadStreams();
    },

    /* Item 8 helpers: identity, ranking, background heal. */
    _streamKey(s) {
        if (!s) return '';
        if (s.url) return 'url:' + String(s.url).trim();
        if (s.infoHash) {
            const fi = (s.fileIdx !== undefined && s.fileIdx !== null) ? s.fileIdx
                : ((s.behaviorHints || {}).fileIdx !== undefined ? s.behaviorHints.fileIdx : '');
            return 'hash:' + String(s.infoHash).toLowerCase() + ':' + fi;
        }
        if (s.externalUrl) return 'ext:' + String(s.externalUrl).trim();
        return 'name:' + (s.name || '') + '|' + (s.title || s.description || '');
    },

    _streamResolution(s) {
        const text = ((s && s.name) || '') + ' ' + ((s && s.title) || '') + ' ' + ((s && s.description) || '');
        if (/\b(2160p?|4k|uhd)\b/i.test(text)) return 2160;
        if (/\b1440p?\b/i.test(text)) return 1440;
        if (/\b1080p?\b/i.test(text)) return 1080;
        if (/\b720p?\b/i.test(text)) return 720;
        if (/\b480p?\b/i.test(text)) return 480;
        if (/\b360p?\b/i.test(text)) return 360;
        return 0;
    },

    _streamSizeBytes(s) {
        const d = this.parseStreamDesc(s || {});
        const m = /([\d.]+)\s*([KMGT])B/i.exec(d.size || '');
        if (!m) return 0;
        const mult = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2].toUpperCase()] || 1;
        return parseFloat(m[1]) * mult;
    },

    /* Explainable rank, best first: browser-ready, resolution,
       seeders, size, then original addon order (stable seq).
       Groups themselves stay in the user's addon order. */
    _rankStreams(list) {
        return list.map((s, seq) => ({ s, seq })).sort((a, b) => {
            const sup = (this.isStreamSupported(b.s) ? 1 : 0) - (this.isStreamSupported(a.s) ? 1 : 0);
            if (sup) return sup;
            const res = this._streamResolution(b.s) - this._streamResolution(a.s);
            if (res) return res;
            const seed = (parseInt(String(this.parseStreamDesc(b.s).seeders || '0').replace(/,/g, ''), 10) || 0)
                - (parseInt(String(this.parseStreamDesc(a.s).seeders || '0').replace(/,/g, ''), 10) || 0);
            if (seed) return seed;
            const size = this._streamSizeBytes(b.s) - this._streamSizeBytes(a.s);
            if (size) return size;
            return a.seq - b.seq;
        }).map(x => x.s);
    },

    _dedupeStreams(list) {
        const seen = new Set();
        const out = [];
        for (const s of list || []) {
            const key = this._streamKey(s);
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            out.push(s);
        }
        return out;
    },

    /* Manifest heal runs in the BACKGROUND (never blocks opening
       streams), in parallel, at most once a week per addon —
       healedAt is stamped on success AND failure, so addons that
       legitimately declare no idPrefixes are not refetched on
       every open. Current search uses records as-is; the healed
       record benefits the next open. */
    _healAddonsInBackground(addons) {
        const WEEK = 7 * 24 * 60 * 60 * 1000;
        const stale = (addons || []).filter(a => !(a.idPrefixes || []).length
            && (!a.healedAt || (Date.now() - a.healedAt) > WEEK));
        if (!stale.length) return;
        this._addonHealInFlight = this._addonHealInFlight || new Set();
        const todo = stale.filter(a => !this._addonHealInFlight.has(a.manifestUrl));
        if (!todo.length) return;
        todo.forEach(a => this._addonHealInFlight.add(a.manifestUrl));
        (async () => {
            const results = await Promise.allSettled(todo.map(async (s) => {
                try {
                    const fresh = await Addons.fetchManifest(s.manifestUrl);
                    fresh.enabled = s.enabled;
                    fresh.addedAt = s.addedAt || 0;
                    fresh.healedAt = Date.now();
                    return { url: s.manifestUrl, record: fresh };
                } catch (e) {
                    return { url: s.manifestUrl, record: null };
                }
            }));
            try {
                const all = Storage.getAddons();
                let changed = false;
                for (const r of results) {
                    if (r.status !== 'fulfilled') continue;
                    const at = all.findIndex(x => x.manifestUrl === r.value.url);
                    if (at < 0) continue;
                    if (r.value.record) all[at] = r.value.record;
                    else all[at] = Object.assign({}, all[at], { healedAt: Date.now() });
                    changed = true;
                }
                if (changed) Storage.saveAddons(all);
            } catch (e) { /* healing is best-effort */ }
            todo.forEach(a => this._addonHealInFlight.delete(a.manifestUrl));
        })();
    },

    async loadStreams() {
        const st = this.streamsState;
        let t = this.titleById(st.titleId);
        const addons = Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this._healAddonsInBackground(addons);
        if (this.streamsState !== st) return;
        st.addons = addons;
        if (!addons.length) st.loading = false;
        this.renderStreams();
        if (t.isPlaceholder) {
            t = await this.ensureTitle(st.titleId);
            if (this.streamsState !== st) return;
            this.renderStreams();
        }
        if (!addons.length) return;
        let ids = { tt: null, kitsu: null, anilist: t.anilistId || null, mal: t.malId || null };
        try {
            ids = await Promise.race([
                this.resolveAddonIds(t),
                new Promise(resolve => setTimeout(() => resolve(ids), 6000))
            ]);
        } catch (e) { /* keep the fallback ids */ }
        if (this.streamsState !== st) return;
        /* Bounded concurrency across ALL candidate requests:
           addons and their ID forms run in parallel, but a user
           with many addons cannot fan out unbounded requests. */
        let active = 0;
        const waiters = [];
        const runLimited = async (fn) => {
            if (active >= 6) await new Promise(res => waiters.push(res));
            active++;
            try { return await fn(); }
            finally {
                active--;
                const next = waiters.shift();
                if (next) next();
            }
        };
        await Promise.allSettled(addons.map(async (addon, idx) => {
            const addonTypes = addon.types || [];
            const type = t.type === 'Movie' ? 'movie'
                : (addonTypes.includes('anime') && !addonTypes.includes('series')) ? 'anime' : 'series';
            const sids = this.streamIdsFor(addon, ids, t, st.episode);
            if (!sids.length) {
                st.groups.push({ addon, idx, streams: [], done: true, note: 'No compatible ID for this title — ' + addon.name + ' understands: ' + ((addon.idPrefixes || []).join(', ') || 'imdb ids') });
                if (this.streamsState === st) this.renderStreams();
                return;
            }
            /* Partial publish: group appears immediately and fills
               as each candidate settles, in stable ranked order.
               One candidate failing/timing out skips only itself. */
            const group = { addon, idx, streams: [], done: false, sidNote: 'Asked as ' + sids.join(' · ') };
            st.groups.push(group);
            const collected = [];
            let failures = 0;
            let firstError = null;
            await Promise.allSettled(sids.map(sid => runLimited(async () => {
                try {
                    const found = await Addons.getStreams(addon, type, sid, 25000);
                    for (const s of found || []) collected.push(s);
                } catch (e) {
                    failures++;
                    if (!firstError) firstError = e;
                }
                group.streams = this._rankStreams(this._dedupeStreams(collected));
                /* Throttled publish: partial results appear fast
                   without a full DOM rebuild per candidate. */
                if (!st._renderTimer) {
                    st._renderTimer = setTimeout(() => {
                        st._renderTimer = null;
                        if (this.streamsState === st) this.renderStreams();
                    }, 200);
                }
            })));
            group.done = true;
            group.streams = this._rankStreams(this._dedupeStreams(collected));
            if (!group.streams.length && failures) {
                group.note = 'Could not fetch: ' + ((firstError && firstError.message) || 'addon did not answer');
            } else if (failures) {
                group.note = 'Some ID forms did not answer — showing what arrived.';
            }
            if (this.streamsState === st) this.renderStreams();
        }));
        st.loading = false;
        if (this.streamsState === st) this.renderStreams();
    },

    setStreamTab(tab) {
        if (!this.streamsState) return;
        this.streamsState.tab = tab;
        this.renderStreams();
    },

    /* Re-fetch every addon's streams from scratch. The old
       loadStreams' identity guard (streamsState === st) means
       any late reply from the previous fetch is ignored. */
    refreshStreams() {
        if (!this.streamsState) return;
        const { titleId, episode, tab, supportedOnly } = this.streamsState;
        const seedAddons = Storage.getAddons().filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
        this.streamsState = { titleId, episode, groups: [], flat: [], loading: true, tab, supportedOnly: !!supportedOnly, addons: seedAddons };
        this.renderStreams();
        this.loadStreams();
    },

    toggleSupportedFilter() {
        if (!this.streamsState) return;
        this.streamsState.supportedOnly = !this.streamsState.supportedOnly;
        this.renderStreams();
    },

    /* Browser-playable = a direct URL, not flagged notWebReady,
       and no surround codec in the release text (same regex the
       audio badges use — the filter is the badges, enforced). */
    isStreamSupported(s) {
        if (!s || !s.url || !/^https?:\/\//i.test(s.url)) return false;
        if ((s.behaviorHints || {}).notWebReady) return false;
        const fullText = ((s.name || '') + ' ' + (s.title || '') + ' ' + (s.description || '')).toLowerCase();
        return !/\b(eac3|e-ac-3|ac3|ac-3|dts|truehd|atmos|5\.1|7\.1)\b/i.test(fullText);
    },

    renderStreams() {
        const box = document.getElementById('screen-streams');
        const st = this.streamsState;
        if (!box || !st) return;
        const t = this.titleById(st.titleId);
        const rawGroups = st.groups.slice().sort((a, b) => a.idx - b.idx);
        /* Cross-addon dedupe: identical stream (same URL, or same
           infoHash+fileIdx) shows once, under the earliest addon
           in the user's order. */
        const _seenGlobal = new Set();
        const groups = rawGroups.map(g => Object.assign({}, g, {
            streams: (g.streams || []).filter(s => {
                const key = this._streamKey(s);
                if (key && _seenGlobal.has(key)) return false;
                if (key) _seenGlobal.add(key);
                return true;
            })
        }));
        const total = groups.reduce((n, g) => n + g.streams.length, 0);
        const supportedTotal = groups.reduce((n, g) => n + g.streams.filter(s => this.isStreamSupported(s)).length, 0);
        st.flat = [];
        const visible = st.tab === 'all' ? groups : groups.filter(g => g.idx === st.tab);
        /* No streaming addons at all → the compact popup (Fix
           6b), worded DMCA-safe (Fix 6c): no "streaming", no
           brand names — just "No supported addon found". */
        if (!st.loading && !st.addons.length && !st._noAddonPopupShown) {
            st._noAddonPopupShown = true;
            setTimeout(() => {
                if (this.currentScreen === 'screen-streams') {
                    this.openModal(`
                        <h3 class="modal-title">No supported addon found</h3>
                        <p class="text-secondary">You have not installed any addons yet. Install an addon to discover community anime links.</p>
                        <button class="btn-primary" onclick="App.closeModal(); App.openAddonSettings()">Manage Addons</button>
                        <button class="btn-secondary" onclick="App.closeModal()">Close</button>
                    `);
                }
            }, 60);
        }
        const listHTML = (!st.loading && !st.addons.length) ? `
            <div class="settings-group" style="margin-top:16px">
                <div class="setting-label">No supported addon found</div>
                <button class="btn-primary" onclick="App.openAddonSettings()">Manage Addons</button>
            </div>`
            : (st.loading && !groups.length)
            ? '<p class="text-secondary" style="margin-top:14px">Fetching streams from your addons…</p>'
            : visible.map(g => {
                const shownStreams = st.supportedOnly ? g.streams.filter(s => this.isStreamSupported(s)) : g.streams;
                return `
            <div class="stream-group">
                <div class="stream-group-head">
                    ${(g.addon.logo && /^https?:\/\//i.test(g.addon.logo)) ? `<img class="stream-group-logo" src="${this.esc(g.addon.logo)}" alt="">` : ''}
                    <span>${this.esc(g.addon.name)}</span>
                    <span class="version-chip">${shownStreams.length}${st.supportedOnly ? ' / ' + g.streams.length : ''} streams</span>
                </div>
                ${g.note ? `<p class="text-secondary">${this.esc(g.note)}</p>` : ''}
                ${shownStreams.map(s => this.streamCardHTML(g.addon, s, st)).join('')}
                ${!g.note && !shownStreams.length ? `<p class="text-secondary">${st.supportedOnly && g.streams.length ? 'No browser-supported streams here — turn off the Supported filter to see all.' : 'No streams found for this title.'}</p>` : ''}
            </div>`;
            }).join('');
        box.innerHTML = `
            <div class="screen-pad">
                <div class="streams-head">
                    <button class="back-btn" onclick="App.backToDetails()">←</button>
                    ${this._safeImgUrl(t.poster) ? `<img class="streams-poster" src="${this._safeImgUrl(t.poster)}" alt="">` : ''}
                    <div style="flex:1; min-width:0">
                        <div class="streams-title">${this.esc(t.title)}</div>
                        <div class="setting-desc">${t.type === 'Movie' ? 'Movie' : 'Season 1 · Episode ' + (st.episode || 1)} · ${t.year} · ★ ${t.score}</div>
                        <div class="setting-desc">${st.loading ? 'Asking your addons…' : total + ' streams (' + supportedTotal + ' browser-ready) from ' + groups.length + ' addons'}</div>
                    </div>
                    <div class="streams-head-tools">
                        <button class="ftab ${st.supportedOnly ? 'active' : ''}" onclick="App.toggleSupportedFilter()" title="Show only browser-playable links">✓ Supported${!st.loading ? ' · ' + supportedTotal : ''}</button>
                        <button class="ftab" onclick="App.refreshStreams()" ${st.loading ? 'disabled' : ''} title="Refresh all streams">${st.loading ? '<span class="chip-spin"></span>' : '↻'} Refresh</button>
                    </div>
                </div>
                ${st.addons.length ? `<div class="stream-tabs">
                    <button class="ftab ${st.tab === 'all' ? 'active' : ''}" onclick="App.setStreamTab('all')">All · ${st.supportedOnly ? supportedTotal : total}</button>
                    ${st.addons.map((a, i) => {
                        /* Fix 6a: chips list STREAMING addons only
                           (loadStreams already filtered to the
                           stream resource), and a chip spins while
                           its addon is still searching. */
                        const done = groups.some(g => g.idx === i && g.done !== false);
                        const gObj = done ? groups.find(g => g.idx === i) : null;
                        const count = gObj ? (st.supportedOnly ? gObj.streams.filter(s => this.isStreamSupported(s)).length : gObj.streams.length) : null;
                        return `<button class="ftab ${st.tab === i ? 'active' : ''}" onclick="App.setStreamTab(${i})">${done ? '' : '<span class="chip-spin"></span>'}${this._escEp(a.name)}${done ? ' · ' + count : ''}</button>`;
                    }).join('')}
                </div>` : ''}
                ${Storage.getSettings().streamsSearchBar ? `<input class="app-input" type="search" aria-label="Filter streams" placeholder="Filter streams" value="${this.esc(st.query || '')}" oninput="App.filterStreamCards(this.value)">` : ''}
                <div id="streamList">${listHTML}</div>
            </div>`;
        if (st.query && Storage.getSettings().streamsSearchBar) this.filterStreamCards(st.query);
    },

    filterStreamCards(query) {
        this.streamsState.query = query;
        const needle = query.trim().toLowerCase();
        document.querySelectorAll('#streamList .stream-card').forEach(card => {
            card.style.display = card.textContent.toLowerCase().includes(needle) ? '' : 'none';
        });
    },

    /* Parse an addon stream's free-text description into the
       pieces the card design needs. Torrentio's shape:
         line 1: the release filename
         line 2: "👤 seeders 💾 size ⚙ source"
         rest:   subtitle / language lines
       Anything unrecognized falls back to filename + raw lines,
       so other addons' streams still render cleanly. */
    parseStreamDesc(s) {
        const lines = (s.title || s.description || '').split('\n').map(x => x.trim()).filter(Boolean);
        const out = { file: '', seeders: '', size: '', source: '', info: [] };
        lines.forEach((rawLine, i) => {
            const line = rawLine.replace(/️/g, '');
            if (/👤|💾|⚙/.test(line)) {
                const seed = /👤\s*([\d,]+)/.exec(line);
                const size = /💾\s*([\d.]+\s*[KMGT]B)/i.exec(line);
                const src = /⚙\s*([A-Za-z0-9._-]+)/.exec(line);
                if (seed) out.seeders = seed[1];
                if (size) out.size = size[1].replace(/\s+/g, ' ');
                if (src && !out.source) out.source = src[1];
            } else if (i === 0 && !out.file) {
                out.file = line;
            } else {
                out.info.push(line);
            }
        });
        return out;
    },

    streamCardHTML(addon, s, st) {
        const flatIndex = st.flat.length;
        st.flat.push({ addon, stream: s });
        const playable = !!s.url;
        const nameParts = (s.name || addon.name).split('\n');
        const addonName = nameParts[0] || addon.name;
        const quality = (nameParts[1] || '').trim();
        const qClass = /4k|2160/i.test(quality) ? 'q-gold' : /1080/.test(quality) ? 'q-blue' : /720/.test(quality) ? 'q-grey' : 'q-plain';
        const d = this.parseStreamDesc(s);
        const hints = s.behaviorHints || {};
        /* Browser audio intel: Chromium can't decode AC3/EAC3/
           DTS/TrueHD/Atmos, so surround releases play silent
           in-browser. AAC/Opus releases (SubsPlease, Erai-raws,
           WEB-DL) always have sound. Badges, not gates. */
        const fullText = ((s.name || '') + ' ' + (s.title || '') + ' ' + (s.description || '')).toLowerCase();
        const badAudio = /\b(eac3|e-ac-3|ac3|ac-3|dts|truehd|atmos|5\.1|7\.1)\b/i.test(fullText);
        const goodAudio = /\b(aac|opus|subsplease|erai-raws|horriblesubs)\b/i.test(fullText);
        /* Unsupported = the addon itself flags it not web-ready,
           or there is no direct URL to play (magnet/external only).
           Tapping an unsupported card opens the choice popup
           (Play in player / Redirect) instead of forcing a path. */
        const unsupported = !!hints.notWebReady || !playable;
        const cardAction = unsupported ? `App.openStreamChoice(${flatIndex})` : `App.playStreamAt(${flatIndex})`;
        /* Compact row: the action buttons sit vertically centred
           on the middle-left, the metadata flows on the right —
           the old bottom action row made every card ~35% taller
           for no information gain. All badges and handlers are
           unchanged; only the layout moved. */
        return `
            <div class="stream-card compact-row ${playable ? 'is-direct' : ''}" ${cardAction ? `onclick="${cardAction}"` : ''}>
                <div class="sc-right-body">
                    <div class="sc-top">
                        <span class="sc-kind">${playable ? '⚡' : '🧲'}</span>
                        <span class="sc-addon">${this._escEp(addonName)}</span>
                        ${quality ? `<span class="sc-quality ${qClass}">${this._escEp(quality)}</span>` : ''}
                        ${d.source ? `<span class="sc-source">${this._escEp(d.source)}</span>` : ''}
                        ${d.seeders ? `<span class="sc-stat"><span class="sc-stat-ic">👤</span>${d.seeders}</span>` : ''}
                        ${d.size ? `<span class="sc-stat"><span class="sc-stat-ic">💾</span>${d.size}</span>` : ''}
                    </div>
                    ${d.file ? `<div class="sc-file">${this._escEp(d.file)}</div>` : ''}
                    ${d.info.length ? `<div class="sc-info">${d.info.map(x => this._escEp(x)).join(' · ')}</div>` : ''}
                    <div class="stream-badges">
                        ${hints.notWebReady ? '<span class="stream-badge warn">Video may not work in this browser</span>' : ''}
                        ${badAudio ? '<span class="stream-badge warn">Surround audio (EAC3/5.1) — silent in browser, use MPV/VLC</span>' : ''}
                        ${goodAudio && !badAudio ? '<span class="stream-badge" style="color:#4ade80; border-color:#4ade8044">✓ Browser audio ready (AAC)</span>' : ''}
                        ${hints.bingeGroup ? `<span class="stream-badge">Binge: ${this._escEp(hints.bingeGroup)}</span>` : ''}
                        ${!playable && s.infoHash ? '<span class="stream-badge">Torrent — magnet only</span>' : ''}
                    </div>
                </div>
                <div class="sc-side-actions">
                    ${playable ? `<button class="btn-primary sc-play-btn" onclick="event.stopPropagation(); App.playStreamAt(${flatIndex})" title="Play stream">▶ Play</button>
                    <button class="btn-mini sc-copy-btn" onclick="event.stopPropagation(); App.copyStreamLinkAt(${flatIndex}, event)" title="Copy direct link">Copy</button>` : ''}
                    ${s.infoHash ? `<button class="btn-mini sc-copy-btn" onclick="event.stopPropagation(); App.copyMagnetAt(${flatIndex}, event)">🧲 Magnet</button>` : ''}
                    ${s.externalUrl ? `<button class="btn-mini sc-copy-btn" onclick="event.stopPropagation(); App.openExternalAt(${flatIndex})">↗ Ext</button>` : ''}
                </div>
            </div>`;
    },

    playStreamAt(i) {
        const st = this.streamsState;
        const entry = st && st.flat[i];
        if (!entry || !entry.stream.url || !/^https?:\/\//i.test(entry.stream.url)) return;
        const t = this.titleById(st.titleId);
        const label = t.title + (st.episode ? ' · Episode ' + st.episode : '');
        Player.open(entry.stream.url, label, entry.stream);
    },

    /* Tapping an UNSUPPORTED stream (addon-flagged not web-ready,
       or no direct URL — magnet/external only) pops a small
       choice window, Gemini-style: the user picks how to proceed
       instead of the app forcing a path.
         ▶ Play in player — try it in the built-in player anyway
           (shown whenever the stream carries a playable URL).
         ↗ Redirect — hand the link off outside the app: magnet →
           torrent client, externalUrl → that page, direct URL →
           the raw link in a new tab (external players pick it up).
       Redirect is always offered; Play only when a URL exists —
       a magnet has nothing the browser could play. */
    openStreamChoice(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry) return;
        const s = entry.stream;
        const d = this.parseStreamDesc(s);
        this.openModal(`
            <h3 class="modal-title">${this._escEp(entry.addon.name)} — may not play in the browser</h3>
            ${d.file ? `<p class="text-secondary" style="word-break:break-all">${this._escEp(d.file)}</p>` : ''}
            ${(d.seeders || d.size) ? `<p class="text-secondary">${d.seeders ? '👤 ' + d.seeders + ' seeders' : ''}${d.seeders && d.size ? ' · ' : ''}${d.size ? '💾 ' + d.size : ''}</p>` : ''}
            ${s.url ? `<button class="btn-primary" onclick="App.closeModal(); App.playStreamAt(${i})">▶ Play in player</button>` : ''}
            <button class="btn-secondary" onclick="App.redirectStreamAt(${i})">↗ Redirect</button>
            ${s.infoHash ? `<button class="btn-secondary" onclick="App.copyMagnetAt(${i}, event)">Copy magnet link</button>` : ''}
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    /* The Redirect half of the choice popup: hand the stream's
       link to whatever lives outside the app. */
    redirectStreamAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry) return;
        const s = entry.stream;
        this.closeModal();
        if (s.infoHash && !s.url) { this.openMagnetAt(i); return; }
        if (s.externalUrl && /^https?:\/\//i.test(s.externalUrl)) { window.open(s.externalUrl, '_blank', 'noopener,noreferrer'); return; }
        if (s.url && /^https?:\/\//i.test(s.url)) window.open(s.url, '_blank', 'noopener,noreferrer');
    },

    openMagnetAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.infoHash) return;
        const a = document.createElement('a');
        a.href = 'magnet:?xt=urn:btih:' + entry.stream.infoHash;
        document.body.appendChild(a);
        a.click();
        a.remove();
    },

    openExternalAt(i) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (entry && entry.stream.externalUrl && /^https?:\/\//i.test(entry.stream.externalUrl)) window.open(entry.stream.externalUrl, '_blank', 'noopener,noreferrer');
    },

    async copyMagnetAt(i, ev) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.infoHash) return;
        const magnet = 'magnet:?xt=urn:btih:' + entry.stream.infoHash;
        const btn = ev && ev.target;
        const done = label => {
            if (!btn) return;
            const old = btn.textContent;
            btn.textContent = label;
            setTimeout(() => { btn.textContent = old; }, 1800);
        };
        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(magnet); copied = true; } catch (e) { copied = false; }
        }
        if (copied) done('Copied ✓');
        else window.prompt('Copy this magnet link:', magnet);
    },

    /* Copy Link on stream cards (Fix 6d): copies the stream's
       direct URL — the handoff external players want. */
    async copyStreamLinkAt(i, ev) {
        const entry = this.streamsState && this.streamsState.flat[i];
        if (!entry || !entry.stream.url) return;
        const btn = ev && ev.target;
        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(entry.stream.url); copied = true; } catch (e) { copied = false; }
        }
        if (copied && btn) {
            const old = btn.textContent;
            btn.textContent = 'Copied ✓';
            setTimeout(() => { btn.textContent = old; }, 1800);
        } else if (!copied) {
            window.prompt('Copy this stream link:', entry.stream.url);
        }
    },

    openAddonSettings() {
        this.navigate('screen-profile');
        this.openSettingsPage('addons');
    },

    closePlayer() {
        Player.close();
    },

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
            <div class="section-label">CONTINUE WATCHING DATA SOURCE</div>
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

    /* --- AniList connect (Tracking stage): the user's own API
       client + the PIN flow, so this local app needs no server.
       Full steps live in the modal; credentials stay on-device. --- */
    /* If GAnime is served over http(s) and AniList redirected
       back with the token in the URL hash, finish the login
       automatically — true zero-typing. On file:// the PIN-page
       paste flow below is used instead. */
    /* Layout Phase 5: remember where the user was before the
       tracker sign-in redirect, so the return lands back there
       instead of always on Settings → Tracking. sessionStorage
       survives the same-tab redirect; the key is read-and-
       removed on landing, so a later profile switch can never
       be hijacked by a stale stash (item 16's fix). */
    _stashOAuthReturn() {
        const stash = {
            /* Phase 5.13: pid-scoped + expiring, so a return can
               never land/save under a different profile. */
            pid: (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : '',
            exp: Date.now() + 30 * 60 * 1000,
            currentScreen: this.currentScreen,
            settingsPage: this.settingsPage,
            settingsParent: this.settingsParent,
            mobileSettings: this.mobileSettings,
            librarySourceTab: this.librarySourceTab,
        };
        if (this.currentScreen === 'screen-details' && this.currentTitleId) stash.detailsId = this.currentTitleId;
        if (this.currentScreen === 'screen-streams' && this.streamsState && this.streamsState.titleId) {
            stash.streams = { id: this.streamsState.titleId, ep: this.streamsState.episode || null };
        }
        try { window.sessionStorage.setItem('ganime_oauth_return', JSON.stringify(stash)); } catch (e) {}
    },

    _landAfterOAuth() {
        let saved = null;
        try { saved = JSON.parse(window.sessionStorage.getItem('ganime_oauth_return') || 'null'); } catch (e) { saved = null; }
        try { window.sessionStorage.removeItem('ganime_oauth_return'); } catch (e) {}
        if (saved && ((saved.exp && saved.exp < Date.now()) ||
            (saved.pid && typeof Storage !== 'undefined' && Storage.getActiveProfileId &&
             saved.pid !== Storage.getActiveProfileId()))) saved = null;
        if (!saved) {
            /* No stash (an old redirect, or a return without one):
               fall back to the old landing — Profile → Tracking. */
            this.settingsPage = 'tracking';
            this.settingsParent = 'tracking';
            this.mobileSettings = 'tracking';
            this.navigate('screen-profile');
            this.renderSettings();
            return;
        }
        if (saved.detailsId) { this.openDetails(saved.detailsId); return; }
        if (saved.streams) { this.openStreams(saved.streams.id, saved.streams.ep); return; }
        if (saved.currentScreen === 'screen-home' || saved.currentScreen === 'screen-search' ||
            saved.currentScreen === 'screen-calendar' || saved.currentScreen === 'screen-library') {
            if (saved.currentScreen === 'screen-library' && saved.librarySourceTab) this.setLibrarySource(saved.librarySourceTab);
            this.navigate(saved.currentScreen);
            return;
        }
        /* Otherwise: back into Settings — the section left, or
           Tracking when nothing was stored. mobileSettings is
           what keeps a phone out of the menu view (item 14). */
        this.settingsPage = saved.settingsPage || 'tracking';
        this.settingsParent = saved.settingsParent || 'tracking';
        this.mobileSettings = saved.mobileSettings || saved.settingsParent || 'tracking';
        this.navigate('screen-profile');
        this.renderSettings();
    },

    async handleOAuthCallback() {
        /* Simkl / MAL one-tap return: ?provider=simkl|mal&code=&state=.
           The code is single-use, so strip the query first, then
           swap it for tokens through the relay. */
        try {
            /* Provider refused the login (e.g. Simkl's "PKCE S256
               is required"): show it instead of silently landing
               back on the profile page with the error in the URL. */
            const sp = new URLSearchParams(window.location.search || '');
            const errProvider = sp.get('provider');
            if ((errProvider === 'simkl' || errProvider === 'mal') && sp.get('error')) {
                const msg = sp.get('error_description') || sp.get('error') || 'Login failed';
                if (window.history && window.history.replaceState) {
                    window.history.replaceState(null, '', window.location.pathname);
                }
                try {
                    if (typeof this.openModal === 'function') {
                        this.openModal(`<h3 class="modal-title">${errProvider === 'simkl' ? 'Simkl' : 'MyAnimeList'} login did not finish</h3><p class="text-secondary">${this.esc(msg)}</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
                    }
                } catch (e2) { /* boot too early for a modal: stay silent */ }
                return;
            }
            const qp = this._oauthCallbackParams(window.location.search || '');
            if (qp) {
                if (window.history && window.history.replaceState) {
                    window.history.replaceState(null, '', window.location.pathname);
                }
                await this._finishOAuthCodeFlow(qp.provider, qp.code, qp.state);
                return;
            }
        } catch (e) { /* a bad code return just means: use the old flows */ }
        try {
            const hash = (window.location && window.location.hash) || '';
            if (!hash.includes('access_token=')) return;
            const params = new URLSearchParams(hash.slice(1));
            const token = params.get('access_token');
            if (window.history && window.history.replaceState) {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            if (!token) return;
            let savedState = null;
            try { savedState = JSON.parse(window.sessionStorage.getItem('ganime_oauth_anilist') || 'null'); } catch (e) { savedState = null; }
            try { window.sessionStorage.removeItem('ganime_oauth_anilist'); } catch (e) {}
            if (!savedState || savedState.state !== (params.get('state') || '') ||
                (savedState.exp && savedState.exp < Date.now()) ||
                (savedState.pid && savedState.pid !== Storage.getActiveProfileId())) return;
            const user = await AniList.viewer(token);
            Storage.saveAnilistConn({
                clientId: (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || '',
                accessToken: token,
                expiresAt: Date.now() + 365 * 86400 * 1000,
                user
            });
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.fetchTrackingLists(true);
            /* Late landing: if the shell already launched (slow
               viewer fetch), return to where the user left; if
               boot is still ahead, the boot block lands them
               once the shell exists. */
            if (this.shellLaunched) this._landAfterOAuth(); else this._pendingOAuthLanding = true;
        } catch (e) { /* a bad hash token just means: use the paste flow */ }
    },

    /* Connect AniList, one click: the client ID is baked into
       Config, so no form ever appears. On http(s) the browser
       goes to AniList and (if the client's redirect URL points
       back here) returns already logged in. On file:// the
       approval tab opens and a small paste box finishes it. */
    connectAnilistOneClick() {
        const cid = (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || (Storage.getAnilistConn() || {}).clientId || '';
        if (!cid) { this.openAnilistConnect(); return; }
        if (window.location.protocol !== 'file:') {
            /* Phase 5.13: state nonce stops login CSRF — a crafted
               #access_token link no longer silently connects an
               attacker's AniList to the active profile. */
            const state = this._randomOAuthString(32);
            try { window.sessionStorage.setItem('ganime_oauth_anilist', JSON.stringify({ state, pid: Storage.getActiveProfileId(), exp: Date.now() + 30 * 60 * 1000 })); } catch (e) {}
            this._stashOAuthReturn();
            window.location.href = AniList.authorizeUrl(cid, state);
            return;
        }
        window.open(AniList.authorizeUrl(cid), '_blank');
        this.openModal(`
            <h3 class="modal-title">Approve on AniList</h3>
            <p class="text-secondary">The AniList tab that just opened asks you to <b>Authorize</b> GAnime. It then shows a long <b>token</b> (starts with eyJ) — copy it and paste it here. If you see a web address instead, paste the whole address; GAnime finds the token inside.</p>
            <input id="alCode" class="app-input" placeholder="Paste the token from AniList" style="margin-top:10px">
            <div id="alError" class="form-error"></div>
            <button class="btn-primary" onclick="App.anilistFinishConnect()" style="margin-top:12px">Finish Login</button>
            <button class="btn-secondary" onclick="App.closeModal()">Cancel</button>
            <p class="text-secondary" style="margin-top:12px">The token lasts a year and never leaves this device except to AniList itself.</p>
        `);
    },

    /* --- Simkl / MAL one-tap (2026-10-27) ---
       Same idea as AniList one-tap, but with an authorization
       code: the app redirects to the provider, the provider
       returns ?provider=&code=&state=, and handleOAuthCallback
       swaps the code for tokens through the relay. On file://
       the old flows stay (the registered redirect is pages.dev,
       so a local file can never receive the return). */
    _oauthRedirect(provider) {
        return 'https://ganime.pages.dev/?provider=' + provider;
    },

    _oauthCallbackParams(search) {
        if (!search) return null;
        const p = new URLSearchParams(search);
        const provider = p.get('provider');
        const code = p.get('code');
        if ((provider !== 'simkl' && provider !== 'mal') || !code) return null;
        return { provider, code, state: p.get('state') || '' };
    },

    _randomOAuthString(len) {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let out = '';
        try {
            if (window.crypto && window.crypto.getRandomValues) {
                const buf = new Uint8Array(len);
                window.crypto.getRandomValues(buf);
                for (let i = 0; i < len; i++) out += chars.charAt(buf[i] % chars.length);
                return out;
            }
        } catch (e) { /* fall through to Math.random */ }
        for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
        return out;
    },

    _simklAuthorizeUrl(clientId, redirectUri, state, challenge) {
        // Simkl REQUIRES PKCE S256 (live error 2026-10-27:
        // "PKCE S256 is required") — without the challenge it
        // bounces the login before showing its own page.
        // Simkl Phase 1: WITHOUT a scope Simkl mints a READ-ONLY
        // token (the 2026-10-28 consent page proved it: profile +
        // read-only library, no write line), so every write 403s
        // with insufficient_scope. Refreshing cannot widen scope —
        // only a reconnect with the scope below can.
        return 'https://simkl.com/oauth2/authorize?response_type=code&client_id=' + encodeURIComponent(clientId) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&state=' + encodeURIComponent(state) + '&code_challenge=' + encodeURIComponent(challenge) + '&code_challenge_method=S256' + '&scope=' + encodeURIComponent('media:read media:write');
    },

    /* Simkl Phase 1: the token response echoes the granted scope
       (space-separated). Write access is what plain marks and the
       editor need — without media:write every write 403s. */
    _simklHasWriteScope(scope) {
        return !!(scope && scope.split(/\s+/).indexOf('media:write') !== -1);
    },

    /* PKCE S256 challenge: base64url(SHA-256(verifier)). Returns
       null when no WebCrypto is available (caller falls back). */
    async _pkceS256Challenge(verifier) {
        try {
            const subtle = (window.crypto && window.crypto.subtle) || (typeof crypto !== 'undefined' && crypto.subtle) || null;
            if (!subtle) return null;
            const digest = await subtle.digest('SHA-256', new TextEncoder().encode(verifier));
            const bytes = new Uint8Array(digest);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        } catch (e) { return null; }
    },

    _malAuthorizeUrl(clientId, redirectUri, verifier, state) {
        // MAL allows only the plain PKCE method: challenge == verifier.
        return 'https://myanimelist.net/v1/oauth2/authorize?response_type=code&client_id=' + encodeURIComponent(clientId) + '&state=' + encodeURIComponent(state) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&code_challenge=' + encodeURIComponent(verifier) + '&code_challenge_method=plain';
    },

    async connectSimklOneClick() {
        const cid = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || (Storage.getSimklConn() || {}).clientId || '';
        if (!cid) { this.openSimklConnect(); return; }
        if (window.location.protocol === 'file:') { this.openSimklConnect(); return; }
        const state = this._randomOAuthString(32);
        const verifier = this._randomOAuthString(128);
        const challenge = await this._pkceS256Challenge(verifier);
        if (!challenge) { this.openSimklConnect(); return; }
        try { window.sessionStorage.setItem('ganime_oauth_simkl', JSON.stringify({ state, verifier, pid: Storage.getActiveProfileId(), exp: Date.now() + 30 * 60 * 1000 })); } catch (e) { /* private mode: state check skipped */ }
        this._stashOAuthReturn();
        window.location.href = this._simklAuthorizeUrl(cid, this._oauthRedirect('simkl'), state, challenge);
    },

    connectMalOneClick() {
        const cid = (Config.OAUTH && Config.OAUTH.MAL_CLIENT_ID) || (Storage.getMalConn() || {}).clientId || '';
        if (!cid) { this.openMalConnect(); return; }
        if (window.location.protocol === 'file:') { this.openMalConnect(); return; }
        const state = this._randomOAuthString(32);
        const verifier = this._randomOAuthString(128);
        try { window.sessionStorage.setItem('ganime_oauth_mal', JSON.stringify({ state, verifier, pid: Storage.getActiveProfileId(), exp: Date.now() + 30 * 60 * 1000 })); } catch (e) { /* private mode: state check skipped */ }
        this._stashOAuthReturn();
        window.location.href = this._malAuthorizeUrl(cid, this._oauthRedirect('mal'), verifier, state);
    },

    async _finishOAuthCodeFlow(provider, code, state) {
        const stored = (window.sessionStorage && window.sessionStorage.getItem('ganime_oauth_' + provider)) || '';
        let saved = null;
        try { saved = stored ? JSON.parse(stored) : null; } catch (e) { saved = null; }
        if (window.sessionStorage) window.sessionStorage.removeItem('ganime_oauth_' + provider);
        if (!saved || saved.state !== state || (saved.exp && saved.exp < Date.now()) || (saved.pid && saved.pid !== Storage.getActiveProfileId())) return; // state/pid/expiry mismatch: refuse quietly
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        const redirectUri = this._oauthRedirect(provider);
        if (!relay) return;
        try {
            let simklScope = '';
            if (provider === 'simkl') {
                const cid = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || '';
                const verifier = saved.verifier || '';
                const res = await fetch(relay + '/exchange/simkl', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }) });
                const data = await res.json();
                if (!res.ok || !data.access_token) throw new Error((data && (data.error_description || data.error)) || 'Simkl exchange failed');
                const user = await Trackers.simklViewer(cid, data.access_token);
                /* Simkl Phase 1: keep the granted scope with the
                   connection, so a read-only token is visible
                   instead of failing writes mysteriously later.
                   Simkl Phase 2: keep the refresh token and the
                   expiry too — without them the connection dies
                   after ~7 days with no way back but a reconnect.
                   expiresAt 0 means "unknown" (old conns, PIN
                   conns): no proactive refresh, the 401 path
                   still covers them. */
                simklScope = data.scope || '';
                Storage.saveSimklConn({ clientId: cid, accessToken: data.access_token, refreshToken: data.refresh_token || '', expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0, scope: simklScope, user });
            } else {
                const cid = (Config.OAUTH && Config.OAUTH.MAL_CLIENT_ID) || '';
                const verifier = saved.verifier || '';
                const res = await fetch(relay + '/exchange/mal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }) });
                const data = await res.json();
                if (!res.ok || !data.access_token) throw new Error((data && (data.error || data.message)) || 'MAL exchange failed');
                /* Fetch the profile at connect time (the relay's
                   /mal/me): previously @name only filled in on the
                   first MAL tab visit, so the Tracking card showed
                   "Connected" with no name until then. A failed
                   profile fetch keeps user null — the first tab
                   load still fills it in, as before. */
                const me = await this._malRelayPost('/mal/me', { access_token: data.access_token });
                const malUser = (me.ok && me.data && me.data.name)
                    ? { id: me.data.id || '', name: me.data.name, avatar: me.data.picture || '' }
                    : null;
                Storage.saveMalConn({ clientId: cid, accessToken: data.access_token, refreshToken: data.refresh_token || '', expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0, user: malUser });
            }
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.fetchTrackingLists(true);
            if (this.shellLaunched) this._landAfterOAuth(); else this._pendingOAuthLanding = true;
            /* Simkl Phase 1: land first, then warn — a read-only
               token stays connected (reads still work), but the
               user must know writes will 403 until they reconnect
               with the scope. Shown after landing so the landing
               render cannot clobber the modal. */
            if (provider === 'simkl' && !this._simklHasWriteScope(simklScope)) {
                try {
                    if (typeof this.openModal === 'function') {
                        this.openModal(`<h3 class="modal-title">Simkl connected read-only</h3><p class="text-secondary">Simkl connected read-only - disconnect and reconnect</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
                    }
                } catch (e2) { /* boot too early for a modal: scope is still stored */ }
            }
        } catch (e) {
            /* Show the failure: a silent miss here would look like
               "nothing happened" on return, hiding a relay/config bug. */
            try {
                if (typeof this.openModal === 'function') {
                    this.openModal(`<h3 class="modal-title">${provider === 'simkl' ? 'Simkl' : 'MyAnimeList'} login did not finish</h3><p class="text-secondary">${this.esc(e.message || 'Exchange failed')}</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
                }
            } catch (e2) { /* boot too early for a modal: stay silent */ }
        }
    },

    openAnilistConnect() {
        const conn = Storage.getAnilistConn() || {};
        this.openModal(`
            <h3 class="modal-title">Connect AniList</h3>
            <p class="text-secondary">1 · On <b>anilist.co</b>: Settings → Developer → <b>Create Client</b>. Name it anything (e.g. GAnime) and paste this as the <b>Redirect URL</b>, exactly:</p>
            <p class="mono-box">${AniList.OAUTH_PIN_REDIRECT}</p>
            <p class="text-secondary">2 · Copy the <b>Client ID</b> AniList gives you (that's all we need — no Secret):</p>
            <input id="alClientId" class="app-input" placeholder="Client ID" value="${conn.clientId || ''}">
            <p class="text-secondary" style="margin-top:12px">3 · Approve on AniList — the page it lands on shows a long <b>token</b> (starts with eyJ). Copy it and paste it here. If you see a web address instead, paste the whole address — GAnime finds the token inside it:</p>
            <button class="btn-secondary" onclick="App.anilistOpenApproval()">Open AniList approval page</button>
            <input id="alCode" class="app-input" placeholder="Paste the token from AniList" style="margin-top:10px">
            <div id="alError" class="form-error"></div>
            <button class="btn-primary" onclick="App.anilistFinishConnect()" style="margin-top:12px">Connect</button>
            <button class="btn-secondary" onclick="App.closeModal()">Cancel</button>
            <p class="text-secondary" style="margin-top:12px">The token lasts a year and never leaves this device except to AniList itself.</p>
        `);
    },

    _alField(id) {
        const el = document.getElementById(id);
        return el ? el.value.trim() : '';
    },

    _alError(msg) {
        const el = document.getElementById('alError');
        if (el) el.textContent = msg;
    },

    anilistOpenApproval() {
        const clientId = this._alField('alClientId');
        if (!clientId) { this._alError('Enter your Client ID first (step 2).'); return; }
        const conn = Storage.getAnilistConn() || {};
        conn.clientId = clientId;
        Storage.saveAnilistConn(conn);
        this._alError('');
        window.open(AniList.authorizeUrl(clientId), '_blank');
    },

    async anilistFinishConnect() {
        const baked = (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || '';
        const field = document.getElementById('alClientId');
        const clientId = baked || (field ? field.value.trim() : '') || (Storage.getAnilistConn() || {}).clientId || '';
        const pasted = this._alField('alCode');
        if (!pasted) { this._alError('Paste the token AniList showed you.'); return; }
        this._alError('Connecting…');
        try {
            const { accessToken, user } = await AniList.verifyToken(pasted);
            Storage.saveAnilistConn({
                clientId,
                accessToken,
                expiresAt: Date.now() + 365 * 86400 * 1000,
                user
            });
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.closeModal();
            if (this.settingsPage === 'tracking') this.renderSettings();
            this.fetchTrackingLists(true).then(() => {
                if (this.currentScreen === 'screen-home') this.renderContinueWatching();
                if (this.currentScreen === 'screen-library') this.renderLibrary();
            });
        } catch (e) {
            this._alError(e.message || 'Could not connect — check the token and try again.');
        }
    },

    anilistDisconnect() {
        const conn = Storage.getAnilistConn() || {};
        // Keep only the client ID for an easy reconnect.
        Storage.saveAnilistConn({ clientId: conn.clientId || '' });
        try { Tracker.dropProviderOutbox('AniList'); } catch (e) {}
        this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
        if (this.settingsPage === 'tracking') this.renderSettings();
    },

    /* ---------- Simkl (PIN flow — fully in-browser) ---------- */
    openSimklConnect() {
        const conn = Storage.getSimklConn() || {};
        this.openModal(`
            <h3 class="modal-title">Connect Simkl</h3>
            <p class="text-secondary">1 · On <b>simkl.com</b>: profile menu → Settings → Developer → <b>New App</b>. Name it GAnime and copy the <b>Client ID</b>:</p>
            <input id="skClientId" class="app-input" placeholder="Simkl Client ID" value="${(Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || conn.clientId || ''}">
            <p class="text-secondary" style="margin-top:12px">2 · Get a PIN, then type it on the Simkl page that opens:</p>
            <button class="btn-secondary" onclick="App.simklGetPin()">Get Simkl PIN &amp; open approval page</button>
            <div id="skPinBox" style="display:none; margin-top:12px">
                <div class="device-code" id="skUserCode">-----</div>
                <p class="text-secondary" id="skPollStatus">Approve that code on Simkl — GAnime is listening and will finish by itself.</p>
            </div>
            <div id="skError" class="form-error"></div>
            <button class="btn-primary" onclick="App.simklFinishConnect()" style="margin-top:12px">Complete Connection</button>
            <button class="btn-secondary" onclick="App.simklCancelPoll()">Cancel</button>
        `);
    },

    _skError(msg) {
        const el = document.getElementById('skError');
        if (el) el.textContent = msg;
    },

    async simklGetPin() {
        const clientId = this._alField('skClientId');
        if (!clientId) { this._skError('Paste your Simkl Client ID first.'); return; }
        this._skError('Requesting PIN…');
        try {
            const pin = await Trackers.simklStartPin(clientId);
            this._simklPin = { clientId, userCode: pin.user_code };
            Storage.saveSimklConn({ clientId });
            const box = document.getElementById('skPinBox');
            const codeEl = document.getElementById('skUserCode');
            if (box) box.style.display = 'block';
            if (codeEl) codeEl.textContent = pin.user_code;
            this._skError('');
            window.open(pin.verification_url || 'https://simkl.com/pin/', '_blank');
            this.simklStartAutoPoll(clientId, pin.user_code, pin.interval);
        } catch (e) {
            this._skError(e.message || 'Could not get a Simkl PIN.');
        }
    },

    /* After the PIN is shown, poll Simkl until he approves —
       no "Complete Connection" click needed (it stays as a
       manual fallback). Polling stops on success, on Cancel,
       or after ~10 minutes. */
    simklStartAutoPoll(clientId, userCode, intervalSec) {
        this.simklStopAutoPoll();
        let checks = 0;
        const delay = this._skPollMs || Math.max(3, intervalSec || 5) * 1000;
        this._skPollTimer = setInterval(async () => {
            checks++;
            const status = document.getElementById('skPollStatus');
            if (status) status.textContent = 'Waiting for your approval on Simkl… (check ' + checks + ')';
            if (checks > 120) { this.simklStopAutoPoll(); return; }
            try {
                const token = await Trackers.simklCheckPin(clientId, userCode);
                if (!token) return;
                this.simklStopAutoPoll();
                const user = await Trackers.simklViewer(clientId, token);
                Storage.saveSimklConn({ clientId, accessToken: token, user });
                this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
                this.closeModal();
                if (this.settingsPage === 'tracking') this.renderSettings();
                this.fetchTrackingLists(true).then(() => {
                    if (this.currentScreen === 'screen-home') this.renderContinueWatching();
                    if (this.currentScreen === 'screen-library') this.renderLibrary();
                });
            } catch (e) { /* keep listening */ }
        }, delay);
    },

    simklStopAutoPoll() {
        if (this._skPollTimer) { clearInterval(this._skPollTimer); this._skPollTimer = null; }
    },

    simklCancelPoll() {
        this.simklStopAutoPoll();
        this.closeModal();
    },

    async simklFinishConnect() {
        const clientId = this._alField('skClientId') || (this._simklPin && this._simklPin.clientId);
        const userCode = this._simklPin && this._simklPin.userCode;
        if (!clientId || !userCode) { this._skError('Click "Get Simkl PIN" first.'); return; }
        this._skError('Checking approval with Simkl…');
        try {
            const token = await Trackers.simklCheckPin(clientId, userCode);
            if (!token) { this._skError('Not approved yet — approve the PIN on Simkl, then click Complete Connection again.'); return; }
            const user = await Trackers.simklViewer(clientId, token);
            Storage.saveSimklConn({ clientId, accessToken: token, user });
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.closeModal();
            if (this.settingsPage === 'tracking') this.renderSettings();
            this.fetchTrackingLists(true).then(() => {
                if (this.currentScreen === 'screen-home') this.renderContinueWatching();
                if (this.currentScreen === 'screen-library') this.renderLibrary();
            });
        } catch (e) {
            this._skError(e.message || 'Simkl connection failed.');
        }
    },

    simklDisconnect() {
        const conn = Storage.getSimklConn() || {};
        Storage.saveSimklConn({ clientId: conn.clientId || '' });
        try { Tracker.dropProviderOutbox('Simkl'); } catch (e) {}
        this.trackingLists = null; this.trackingListsAt = 0; this.trackingCache = {};
        if (this.settingsPage === 'tracking') this.renderSettings();
    },

    /* ---------- MyAnimeList (public-list sync via terminal) ---------- */
    openMalConnect() {
        const conn = Storage.getMalConn() || {};
        this.openModal(`
            <h3 class="modal-title">Connect MyAnimeList</h3>
            <p class="text-secondary">MAL's API doesn't answer browsers, so GAnime fetches your <b>public</b> list with one terminal command, then dresses it in AniList artwork. You need a free MAL Client ID: <b>myanimelist.net/apiconfig</b> → Create ID (any name; your list must be public).</p>
            <input id="malUser" class="app-input" placeholder="Your MAL username" value="${conn.user ? this.esc(conn.user.name) : ''}">
            <input id="malClientId" class="app-input" placeholder="MAL Client ID" value="${conn.clientId || ''}" style="margin-top:8px" oninput="App.malUpdateCmd()">
            <div id="malCmdWrap" style="display:none; margin-top:10px">
                <p class="text-secondary">Run this in a terminal:</p>
                <p class="mono-box" id="malCmdText"></p>
                <p class="text-secondary">Paste its output (one JSON line) here:</p>
                <textarea id="malJsonPaste" class="app-input" rows="3" placeholder='{"data":[...]}'></textarea>
            </div>
            <div id="malError" class="form-error"></div>
            <button class="btn-primary" onclick="App.malFinishConnect()" style="margin-top:12px">Connect &amp; Sync MAL</button>
            <button class="btn-secondary" onclick="App.closeModal()">Cancel</button>
        `);
        if (conn.clientId) setTimeout(() => this.malUpdateCmd(), 0);
    },

    malUpdateCmd() {
        const user = this._alField('malUser');
        const cid = String(this._alField('malClientId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const wrap = document.getElementById('malCmdWrap');
        const cmd = document.getElementById('malCmdText');
        if (!wrap || !cmd) return;
        if (!cid || !user) { wrap.style.display = 'none'; return; }
        wrap.style.display = 'block';
        cmd.textContent = 'curl -s "https://api.myanimelist.net/v2/users/' + encodeURIComponent(user) + '/animelist?limit=1000&fields=list_status,num_episodes,mean,start_season" -H "X-MAL-CLIENT-ID: ' + cid + '"';
    },

    async malFinishConnect() {
        const err = msg => { const el = document.getElementById('malError'); if (el) el.textContent = msg; };
        const username = this._alField('malUser');
        const clientId = this._alField('malClientId');
        const raw = this._alField('malJsonPaste');
        if (!username || !clientId) { err('Enter your MAL username and Client ID.'); return; }
        if (!raw) { this.malUpdateCmd(); err('Run the terminal command and paste its JSON output first.'); return; }
        err('Dressing your MAL list in AniList artwork…');
        try {
            const start = raw.indexOf('{');
            const end = raw.lastIndexOf('}');
            const parsed = JSON.parse(raw.slice(start, end + 1));
            const items = (parsed && parsed.data) || [];
            if (!Array.isArray(items)) throw new Error('That JSON has no data list — copy the terminal output whole.');
            const listsCache = await Trackers.malParseListJson(items);
            /* Merge, don't replace: a paste must never wipe a
               one-tap token, or the relay load would break until
               the next login. Tracker layer Phase 1: the pasted
               list goes to TrackStore (slim), never into the
               token blob — saveMalConn strips listsCache anyway. */
            const prev = Storage.getMalConn() || {};
            Storage.saveMalConn({ ...prev, clientId, user: { id: username, name: username, avatar: '' }, hasList: true });
            if (typeof TrackStore !== 'undefined') {
                try { await TrackStore.putList('MyAnimeList', Storage.getActiveProfileId(), listsCache); } catch (e) {}
            }
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.closeModal();
            if (this.settingsPage === 'tracking') this.renderSettings();
            this.fetchTrackingLists(true).then(() => {
                if (this.currentScreen === 'screen-home') this.renderContinueWatching();
                if (this.currentScreen === 'screen-library') this.renderLibrary();
            });
        } catch (e) {
            err(e.message || 'Could not read that MAL JSON.');
        }
    },

    malDisconnect() {
        const conn = Storage.getMalConn() || {};
        Storage.saveMalConn({ clientId: conn.clientId || '' });
        /* Tracker layer Phase 1: disconnect drops the persisted
           list too (the old conn rewrite dropped listsCache with
           it, so this preserves that behaviour). */
        try { if (typeof TrackStore !== 'undefined') TrackStore.deleteList('MyAnimeList', Storage.getActiveProfileId()).catch(() => {}); } catch (e) {}
        try { Tracker.dropProviderOutbox('MyAnimeList'); } catch (e) {}
        this.trackingLists = null; this.trackingListsAt = 0; this.trackingCache = {};
        if (this.settingsPage === 'tracking') this.renderSettings();
    },

    /* The stored implicit-grant token (1-year life; AniList
       has no refresh tokens — expiry means reconnecting). */
    async anilistAccessToken(pid) {
        const conn = Storage.getAnilistConn(pid);
        if (!conn || !conn.accessToken) return null;
        if (conn.expiresAt && Date.now() > conn.expiresAt) return null;
        return conn.accessToken;
    },

    /* The user's AniList lists, cached for a minute. */
    trackingLists: null,
    trackingListsProvider: null,
    trackingListsAt: 0,
    trackingError: '',
    /* Tracker layer Phase 2: a background refresh that fails while
       a list is on screen must not wipe it — it shows a small
       "couldn't refresh" chip instead. trackingError stays the
       full-page error for when nothing is displayed at all. */
    trackingRefreshError: '',
    trackingFetch: null,
    /* Per-provider memory: each tracker tab keeps its own last
       load, so switching tabs shows instantly instead of
       refetching (the displayed slot above still holds only the
       current tab — everything else reads it unchanged). */
    trackingCache: {},
    /* Tracker layer Phase 5: unconfirmed local marks, keyed by
       title id: {progress, status, at, lowered, anilistId,
       malId}. They ride on top of fetched lists until the push
       confirms or 10 minutes pass. _postMarkTimer is the
       debounced post-mark refresh (800ms, cooldown-free). */
    _pendingProgress: {},
    _postMarkTimer: 0,
    /* Tracker layer Phase 3: background hydration state. A fetch
       that started a hydration task marks its provider in flight
       until onDone (or a fetch failure) clears it; retry rounds
       count per list load and cap at 3. */
    _hydrationInFlight: {},
    _hydrationRounds: {},
    libraryFilter: 'ALL',
    librarySort: 'UPDATED_DESC',
    LIBRARY_SORTS: [
        ['UPDATED_DESC', 'Last Updated'],
        ['COMPLETED_DESC', 'Recently Finished'],
        ['ADDED_DESC', 'Last Added'],
        ['PROGRESS_DESC', 'Progress'],
        ['SCORE_DESC', 'Your Score'],
        ['AVG_SCORE_DESC', 'Average Score'],
        ['TITLE_ASC', 'Title (A-Z)'],
        ['YEAR_DESC', 'Release Year']
    ],

    /* MAL lists through the relay (no terminal paste): the one-tap
       token rides to the worker, which asks MAL's API and hands the
       list back. 401 once -> refresh the token via the relay and
       retry once. Any other failure returns null, and the caller
       falls back to the last pasted cache, then the paste message. */
    /* Relay POST wrapper shared by the MAL read + write paths:
       always { ok, status, data }, never throws — a dead relay is
       a null/failure, never a crash (the local save is the truth). */
    async _malRelayPost(path, body) {
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        if (!relay) return { ok: false, status: 0, data: {} };
        try {
            const res = await fetch(relay + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
            const data = await res.json().catch(() => ({}));
            return { ok: res.ok, status: res.status, data };
        } catch (e) { return { ok: false, status: 0, data: {} }; }
    },

    /* MAL token refresh via the relay (secret stays in the worker).
       Saves the new tokens and returns the new access token, or null. */
    async _malRefreshAccess(mal, pid) {
        if (!mal || !mal.refreshToken) return null;
        /* Item 11: single-flight per profile — MAL rotates the
           refresh token, parallel refreshes invalidate each
           other. Different profiles refresh independently. */
        this._malRefreshing = this._malRefreshing || {};
        const key = pid || '__active__';
        if (this._malRefreshing[key]) return this._malRefreshing[key];
        const run = (async () => {
            try {
                const ref = await this._malRelayPost('/mal/refresh', { refresh_token: mal.refreshToken });
                if (!ref.ok || !ref.data.access_token) return null;
                const token = ref.data.access_token;
                const fresh = Storage.getMalConn(pid) || mal;
                Storage.saveMalConn({ ...fresh, accessToken: token, refreshToken: ref.data.refresh_token || fresh.refreshToken, expiresAt: ref.data.expires_in ? Date.now() + ref.data.expires_in * 1000 : 0 }, pid);
                return token;
            } finally { delete this._malRefreshing[key]; }
        })();
        this._malRefreshing[key] = run;
        return run;
    },

    /* Simkl Phase 2: token refresh, mirroring _malRefreshAccess.
       One refresh at a time (single-flight): Simkl rotates the
       refresh token, so two parallel refreshes with the same old
       token would make the second fail invalid_grant. Returns
       the fresh token, null on a dead refresh (marks the
       connection needsReconnect + fires the prompt once per
       session — never silent), or false when the relay itself
       is too old to have /simkl/refresh (404): that is a deploy
       skew, not a dead login, so callers fall back to the
       stored token with no flag and no prompt. */
    async _simklRefreshAccess(sk, pid) {
        if (!sk || !sk.refreshToken) return null;
        if (this._simklRefreshing) return this._simklRefreshing;
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        this._simklRefreshing = (async () => {
            try {
                const res = await fetch(relay + '/simkl/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: sk.refreshToken }), signal: AbortSignal.timeout(12000) });
                const data = await res.json().catch(() => ({}));
                if (res.status === 404) return false;
                if (!res.ok || !data.access_token) throw new Error((data && (data.error_description || data.error)) || 'Simkl refresh failed');
                const fresh = Storage.getSimklConn(pid) || sk;
                Storage.saveSimklConn({ ...fresh, accessToken: data.access_token, refreshToken: data.refresh_token || fresh.refreshToken, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : fresh.expiresAt || 0, needsReconnect: false }, pid);
                return data.access_token;
            } catch (e) {
                const cur = Storage.getSimklConn(pid) || sk;
                Storage.saveSimklConn({ ...cur, needsReconnect: true }, pid);
                this._simklReconnectPrompt();
                return null;
            } finally {
                this._simklRefreshing = null;
            }
        })();
        return this._simklRefreshing;
    },

    /* Simkl Phase 2: the reconnect prompt — once per session, so
       a background refresh failure never spams modals. */
    _simklReconnectPrompt() {
        if (this._simklReconnectPrompted) return;
        this._simklReconnectPrompted = true;
        try {
            if (typeof this.openModal === 'function') {
                this.openModal(`<h3 class="modal-title">Simkl needs reconnect</h3><p class="text-secondary">Your Simkl login expired and could not be renewed. Disconnect and reconnect Simkl in Settings → Tracking to keep syncing.</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
            }
        } catch (e2) { /* boot too early for a modal: the flag still shows in Settings */ }
    },

    /* Simkl Phase 2: proactive refresh — when the token dies
       within the hour, renew it before the call instead of
       letting the call 401 first. Deliberately NOT async: the
       fast path returns the stored token as a plain value, so
       _simklCall invokes the call synchronously (the Library's
       stale-refresh test asserts the refresh is kicked on the
       same render tick); only the proactive path returns a
       promise. A failed renewal resolves null (prompt fired). */
    _simklFreshToken(sk, pid) {
        if (!sk || !sk.accessToken) return null;
        if (sk.expiresAt && sk.expiresAt - Date.now() < 3600 * 1000) {
            return this._simklRefreshAccess(sk, pid);
        }
        return sk.accessToken;
    },

    /* Simkl Phase 2: every Simkl call rides this — proactive
       refresh first, then one 401 retry after a refresh. The
       call itself is fn(token), so lists, saves and the outbox
       share one retry rule instead of four copies. */
    async _simklCall(sk, fn, pid) {
        let token = this._simklFreshToken(sk, pid);
        if (token && typeof token.then === 'function') token = await token;
        if (token === false) token = sk.accessToken; // relay too old: stored token, no flag
        if (!token) throw new Error('Simkl needs reconnect');
        try {
            return await fn(token);
        } catch (e) {
            if (e && e.simkl && e.simkl.status === 401) {
                const fresh = await this._simklRefreshAccess(Storage.getSimklConn(pid) || sk, pid);
                if (fresh && fresh !== false) return await fn(fresh);
            }
            throw e;
        }
    },

    async _fetchMalListsViaRelay(onDone) {
        const mal = Storage.getMalConn();
        if (!mal || !mal.accessToken) return null;
        let token = mal.accessToken;
        let r = await this._malRelayPost('/mal/list', { access_token: token });
        if (!r.ok && r.status === 401) {
            const fresh = await this._malRefreshAccess(mal);
            if (fresh) { token = fresh; r = await this._malRelayPost('/mal/list', { access_token: token }); }
        }
        if (!r.ok || !Array.isArray(r.data.data)) return null;
        const lists = await Trackers.malParseListJson(r.data.data, onDone);
        /* Fill in @name on the first relay load (login alone can't:
           MAL's name lookup needs this relay). Re-read first so a
           refresh-save above isn't clobbered. */
        const fresh = Storage.getMalConn() || mal;
        if (!fresh.user) {
            const me = await this._malRelayPost('/mal/me', { access_token: token });
            if (me.ok && me.data.name) Storage.saveMalConn({ ...fresh, user: { id: me.data.id || '', name: me.data.name, avatar: (me.data.picture || '') } });
        }
        return lists;
    },

    async fetchTrackingLists(force) {
        const active = this.activeTrackerName();
        if (active === 'Local') return null;
        if (!force && this.trackingLists && this.trackingListsProvider === active && Date.now() - this.trackingListsAt < 60000) return this.trackingLists;
        /* Reuse an in-flight fetch only when it is for the same
           provider: a tab switch mid-flight used to wait on the
           wrong provider's answer (and force was ignored, so a
           connect-time refresh could return a stale fetch). */
        const profileId = Storage.getActiveProfileId();
        if (!force && this.trackingFetch && this.trackingFetchProvider === active && this.trackingFetchProfile === profileId) return this.trackingFetch;
        this.trackingFetchProfile = profileId;
        this.trackingFetchProvider = active;
        /* A fetch that's actually starting clears the previous
           provider's error (placed after the guards, so a cached
           return or an in-flight fetch never wipes anything). */
        this.trackingError = '';
        this.trackingRefreshError = '';
        this.trackingFetch = (async () => {
            try {
                let lists = null;
                /* True when the list came from TrackStore (slim,
                   expanded) rather than a fresh fetch — those must
                   not feed cacheTitles (see the MAL branch). */
                let listsFromStore = false;
                if (active === 'AniList') {
                    const token = await this.anilistAccessToken();
                    const fresh = Storage.getAnilistConn();
                    if (token && fresh && fresh.user) lists = await AniList.myLists(token, fresh.user.id);
                    else if (fresh && fresh.accessToken) this.trackingError = 'AniList session expired — reconnect in Settings → Tracking.';
                } else if (active === 'Simkl') {
                    const sk = Storage.getSimklConn();
                    if (sk && sk.accessToken) {
                        /* Phase 3: fallback cards render now; the
                           background hydration upgrades them via
                           onDone (clears the in-flight flag too). */
                        this._hydrationInFlight['Simkl'] = true;
                        /* Simkl Phase 5: delta sync — a stored list
                           + cursor costs one small activities call
                           when nothing changed, and a date_from
                           merge when it did. RAM first; on a fresh
                           tab the TrackStore list seeds the merge.
                           Force (post-mark refresh) still takes
                           the full download, per the spec. */
                        let cachedLists = (this.trackingCache['Simkl'] || {}).lists || null;
                        if (!cachedLists && typeof TrackStore !== 'undefined') {
                            try {
                                const stored = await TrackStore.getList('Simkl', Storage.getActiveProfileId());
                                if (stored) cachedLists = TrackStore.expandLists(stored.lists);
                            } catch (e) {}
                        }
                        lists = await this._simklCall(sk, tok => Trackers.simklLists(sk.clientId, tok, (byMal, pending) => this._onHydrationDone('Simkl', byMal, pending), {
                            cursor: sk.simklActivitiesAt || null,
                            cachedLists: cachedLists,
                            force: !!force,
                            onCursor: (c) => { const fresh = Storage.getSimklConn(); if (fresh) Storage.saveSimklConn({ ...fresh, simklActivitiesAt: c }); }
                        }));
                    }
                } else if (active === 'MyAnimeList') {
                    const mal = Storage.getMalConn();
                    const pid = Storage.getActiveProfileId();
                    /* Tracker layer Phase 1: the persisted list
                       lives in TrackStore (slim), never in the
                       token blob. A TrackStore fallback is expanded
                       back to renderer-ready entries. */
                    const readStoredList = async () => {
                        if (typeof TrackStore === 'undefined') return null;
                        const stored = await TrackStore.getList('MyAnimeList', pid).catch(() => null);
                        if (!stored) return null;
                        listsFromStore = true;
                        return TrackStore.expandLists(stored.lists);
                    };
                    if (mal && mal.accessToken) {
                        /* One-tap token: load fresh through the relay,
                           no paste needed. A failed relay load keeps
                           the last good persisted list instead of
                           erroring. Phase 3: same background
                           hydration as Simkl; a null relay result
                           means no task started, so clear the flag
                           here (the success path clears via onDone). */
                        this._hydrationInFlight['MyAnimeList'] = true;
                        lists = await this._fetchMalListsViaRelay((byMal, pending) => this._onHydrationDone('MyAnimeList', byMal, pending));
                        if (lists) {
                            const fresh = Storage.getMalConn();
                            if (fresh && !fresh.hasList) Storage.saveMalConn({ ...fresh, hasList: true });
                        } else {
                            this._hydrationInFlight['MyAnimeList'] = false;
                            lists = await readStoredList();
                        }
                    } else {
                        /* No token (paste-only): the persisted list
                           is the only source. */
                        lists = await readStoredList();
                    }
                }
                if (Storage.getActiveProfileId() !== profileId) return null;
                if (lists) {
                    /* Phase 3: a fresh list resets the hydration
                       retry budget — its fallback cards get 3 new
                       rounds if they still need hydrating. */
                    this._hydrationRounds[active] = 0;
                    /* One batched cache write, not one per entry:
                       cacheTitles re-serializes the whole title cache
                       and hits sessionStorage on every call, so 500
                       entries meant 500 synchronous writes (seconds
                       of frozen UI on a phone). Same merge, one save.
                       Skipped for TrackStore fallbacks (thin media
                       must not overwrite good cached titles). */
                    if (!listsFromStore) {
                        const allMedia = [];
                        Object.values(lists).forEach(g => (g.entries || []).forEach(e => { if (e && e.media) allMedia.push(e.media); }));
                        this.cacheTitles(allMedia);
                    }
                    /* Per-provider memory: every loaded list is kept
                       under its own provider. The displayed slot
                       only takes the result when this fetch is still
                       for the current tab — a tab switched mid-flight
                       must not be clobbered by the old tab's late
                       answer (the map keeps the late data anyway). */
                    const now = Date.now();
                    this.trackingCache[active] = { lists, at: now };
                    /* Tracker layer Phase 2: persist EVERY
                       provider's list after a successful fetch
                       (Phase 1 only did MAL). Skipped for
                       TrackStore fallbacks — the data came from
                       the store, no need to write it back. */
                    if (!listsFromStore && typeof TrackStore !== 'undefined') {
                        try { await TrackStore.putList(active, profileId, lists); } catch (e) {}
                        if (Storage.getActiveProfileId() !== profileId) return null;
                    }
                    /* Tracker layer Phase 5: unconfirmed local
                       marks ride on top of every fetched list
                       (pending overlay), and the two-way
                       reconcile pulls remote progress up /
                       re-pushes local progress that is ahead —
                       never silently lowering, never letting a
                       stale fetch jump the bar back. Reconcile
                       runs on fresh fetches only, never on store
                       snapshots (those aren't remote data). */
                    Tracker._applyPendingOverlay(lists);
                    if (!listsFromStore) Tracker._reconcileFetched(lists, active);
                    if (this.activeTrackerName() === active) {
                        this.trackingLists = lists;
                        this.trackingListsProvider = active;
                        this.trackingListsAt = now;
                    }
                    this.trackingError = '';
                    this.trackingRefreshError = '';
                } else if (!this.trackingLists) {
                    if (!this.trackingError) this.trackingError = active === 'MyAnimeList'
                        ? 'MAL lists load from the paste sync in Settings → Tracking (MAL does not answer browsers).'
                        : 'Could not load your ' + active + ' lists.';
                } else {
                    /* Tracker layer Phase 2: a failed refresh with
                       a list on screen sets only the chip flag —
                       the displayed list stays untouched. */
                    this.trackingRefreshError = 'Could not refresh your ' + active + ' lists.';
                }
                return lists;
            } catch (e) {
                /* Same stale rule as the null branch: a failed
                   background refresh never wipes a displayed list.
                   Never resolve silently either: a bare null made
                   Library's skeleton branch re-fetch forever. A
                   throw also means no hydration task started, so
                   the in-flight flag must not stick (Phase 3). */
                if (this._hydrationInFlight) this._hydrationInFlight[active] = false;
                if (!this.trackingLists) this.trackingError = (e && e.message) || ('Could not load your ' + active + ' lists.');
                else this.trackingRefreshError = 'Could not refresh your ' + active + ' lists.';
                return null;
            }
        })();
        /* The finally above runs BEFORE this assignment lands when
           the fetch completes synchronously (MAL no-cache path), so
           the stale promise would otherwise survive forever and
           every later fetch would return it instead of refetching
           (Retry would loop again). Clear on settle, identity-
           checked, so the next fetch always runs fresh. */
        const currentFetch = this.trackingFetch;
        const clearFetch = () => { if (this.trackingFetch === currentFetch) this.trackingFetch = null; };
        currentFetch.then(clearFetch, clearFetch);
        return currentFetch;
    },

    /* Tracker layer Phase 3: a background hydration finished for
       a provider. Clear the in-flight flag, then upgrade any
       fallback cards it hydrated — in place, no full re-render. */
    _onHydrationDone(provider, byMal, pending) {
        if (this._hydrationInFlight) this._hydrationInFlight[provider] = false;
        this._applyHydrated(provider, byMal);
    },

    /* Swap hydrated media into fallback entries of one provider's
       cached list, patch the visible cards, and re-persist the
       upgraded list. Returns how many entries were upgraded. */
    _applyHydrated(provider, byMal) {
        if (!provider || !byMal) return 0;
        const cached = this.trackingCache[provider];
        if (!cached || !cached.lists) return 0;
        let patched = 0;
        Object.values(cached.lists).forEach(g => (g.entries || []).forEach(e => {
            if (!e || !e.media || !e.media.needsHydration || !e.media.malId) return;
            const fresh = byMal[e.media.malId];
            if (!fresh) return;
            const oldTid = e.media.id;
            e.media = fresh;
            this._patchLibraryCard(oldTid, fresh, e);
            patched++;
        }));
        if (patched && typeof TrackStore !== 'undefined') {
            try { TrackStore.putList(provider, Storage.getActiveProfileId(), cached.lists); } catch (err) {}
        }
        return patched;
    },

    /* Replace one Library card's art/title/meta in place (no grid
       rewrite, no scroll jump) and refresh its progress line. The
       card's data-tid and Details tap move to the hydrated id. */
    _patchLibraryCard(oldTid, media, entry) {
        const grid = document.getElementById('libraryGrid');
        if (!grid || !oldTid || !media) return;
        const card = grid.querySelector('.poster-card[data-tid="' + oldTid + '"]');
        if (!card) return;
        card.outerHTML = this.posterCardHTML(media);
        const fresh = grid.querySelector('.poster-card[data-tid="' + media.id + '"]');
        const prog = fresh && fresh.parentElement ? fresh.parentElement.querySelector('.lib-prog') : null;
        if (prog) prog.innerHTML = this.libProgHTML(entry);
    },

    /* Tracker layer Phase 3: retry hydration for fallback cards
       still waiting on AniList. Called on every Library render
       for a tracker tab; guarded by the in-flight flag and a
       3-round cap per list load, so renders can't storm AniList.
       Pending ids are the ones whose media still carries
       needsHydration — a retry round re-runs byMalIds (which is
       itself cache-first, so already-hydrated ids cost nothing). */
    _kickHydrationRetry(provider) {
        if (!provider || provider === 'Local') return;
        if (this._hydrationInFlight && this._hydrationInFlight[provider]) return;
        const rounds = (this._hydrationRounds && this._hydrationRounds[provider]) || 0;
        if (rounds >= 3) return;
        const cached = this.trackingCache[provider];
        if (!cached || !cached.lists) return;
        const pending = [];
        Object.values(cached.lists).forEach(g => (g.entries || []).forEach(e => {
            if (e && e.media && e.media.needsHydration && e.media.malId) pending.push(e.media.malId);
        }));
        if (!pending.length) return;
        if (typeof AniList === 'undefined' || !AniList.byMalIds) return;
        (this._hydrationRounds || (this._hydrationRounds = {}))[provider] = rounds + 1;
        (this._hydrationInFlight || (this._hydrationInFlight = {}))[provider] = true;
        AniList.byMalIds(pending).then(
            r => { this._hydrationInFlight[provider] = false; this._applyHydrated(provider, r.byMal); },
            () => { this._hydrationInFlight[provider] = false; }
        );
    },

    /* Push local watched progress up to AniList (fire-and-forget;
       the local save stays the on-device truth). */
    /* Push local progress to every connected tracker, in parallel.
       Phase 5: each push now reports 'skipped' (not applicable),
       true (confirmed) or false (failed) instead of swallowing
       everything — the caller needs to know whether the mark is
       confirmed, so the pending intent can clear. Returns
       {attempted, ok}. opts.skipInvalidate is for the fetch-time
       reconcile: zeroing fresh timestamps mid-fetch would force
       a pointless immediate refetch. */
    async pushAnilistProgress(t, opts) {
        if (!t) return;
        opts = opts || {};
        /* Batch collapse per title: marks landing while a push
           for the same title is in flight merge into ONE follow-up
           run (explicit intent wins; advance runs read the latest
           local max when they execute, so rapid marks collapse to
           the highest). Scope is part of the key — another
           profile's push never merges into this one. */
        const scope = opts.scope || (typeof Tracker !== 'undefined' ? Tracker._scope() : { uid: 'guest', pid: Storage.getActiveProfileId() });
        const flightKey = (scope.uid || '') + '|' + (scope.pid || '') + '|' + t.id;
        this._pushFlights = this._pushFlights || {};
        const flight = this._pushFlights[flightKey];
        if (flight) {
            flight.queued = {
                explicit: !!(flight.queued && flight.queued.explicit) || !!opts.explicit,
                known: opts.known || (flight.queued && flight.queued.known),
                scope: scope, skipInvalidate: opts.skipInvalidate
            };
            return flight.promise;
        }
        const run = async (runOpts) => {
            const eps = (Storage.getWatched()[t.id] || {}).eps || [];
            const progress = eps.length ? Math.max.apply(null, eps) : 0;
            const explicit = !!runOpts.explicit;
            const pid = scope.pid;
            const al = Storage.getAnilistConn(pid);
            const sk = Storage.getSimklConn(pid);
            const ml = Storage.getMalConn(pid);
            const reasons = {};
            /* Per-provider read-compare-write: known state comes
               from the pre-optimistic snapshot when given, else
               RAM/TrackStore. Scope is re-checked after every
               HTTP call: a profile switch mid-flight must not
               apply results (or cache invalidation) under the
               new scope; the request itself used this scope's
               own connections. */
            const scopeAlive = () => typeof Tracker === 'undefined' || Tracker._sameScope(Tracker._scope(), scope);
            const decide = async (provider) => {
                let known = runOpts.known && runOpts.known[provider];
                if (!known || !known.loaded) {
                    const asyncKnown = await Tracker._knownEntryAsync(provider, t, pid);
                    if (asyncKnown.loaded) known = asyncKnown;
                    else if (!known) known = asyncKnown;
                }
                return Tracker._funnelDecision(provider, t, progress, known, explicit);
            };
            const pushAl = async () => {
                if (!(al && al.accessToken && t.anilistId)) return 'skipped';
                const d = await decide('AniList');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.AniList = 'Tracker list not loaded yet — held to avoid regressing AniList'; return false; }
                try {
                    const token = await this.anilistAccessToken(pid);
                    if (!token) return false;
                    await AniList.saveProgress(token, t.anilistId, d.progress, d.status);
                    return true;
                } catch (e) { reasons.AniList = (e && e.message) || 'save failed'; return false; }
            };
            const pushSk = async () => {
                if (!(sk && sk.accessToken && (progress > 0 || explicit))) return 'skipped';
                const d = await decide('Simkl');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.Simkl = 'Tracker list not loaded yet — held to avoid regressing Simkl'; return false; }
                try {
                    if (d.removeFrom) {
                        await this._simklCall(sk, tok => Trackers.simklRemoveProgress(sk.clientId, tok, t, d.removeFrom, d.removeTo), pid);
                        if (d.progress === 0 || d.status) {
                            await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, 0, d.status), pid);
                        }
                    } else {
                        await this._simklCall(sk, tok => Trackers.simklSaveProgress(sk.clientId, tok, t, d.progress, d.status), pid);
                    }
                    return true;
                } catch (e) { reasons.Simkl = (e && e.message) || 'save failed'; return false; }
            };
            const pushMl = async () => {
                if (!(ml && ml.accessToken && t.malId)) return 'skipped';
                const d = await decide('MyAnimeList');
                if (d.action === 'skip') return 'skipped';
                if (d.action === 'hold') { reasons.MyAnimeList = 'Tracker list not loaded yet — held to avoid regressing MAL'; return false; }
                try {
                    const malStatusMap = { CURRENT: 'watching', COMPLETED: 'completed', PLANNING: 'plan_to_watch', PAUSED: 'on_hold', DROPPED: 'dropped', REPEATING: 'watching' };
                    const malStatus = malStatusMap[d.status] || 'watching';
                    let r = await this._malRelayPost('/mal/update', { access_token: ml.accessToken, anime_id: t.malId, status: malStatus, num_watched_episodes: d.progress });
                    if (!r.ok && r.status === 401 && scopeAlive()) {
                        const fresh = await this._malRefreshAccess(ml, pid);
                        if (fresh) r = await this._malRelayPost('/mal/update', { access_token: fresh, anime_id: t.malId, status: malStatus, num_watched_episodes: d.progress });
                    }
                    if (!r.ok) reasons.MyAnimeList = (r.data && (r.data.error || r.data.message)) || 'save failed';
                    return !!r.ok;
                } catch (e) { reasons.MyAnimeList = (e && e.message) || 'save failed'; return false; }
            };
            const settled = await Promise.allSettled([pushAl(), pushSk(), pushMl()]);
            const vals = settled.map(x => (x.status === 'fulfilled' ? x.value : false));
            const attempted = vals.filter(v => v !== 'skipped');
            const ok = attempted.every(v => v === true);
            ['AniList', 'Simkl', 'MyAnimeList'].forEach((prov, i) => { if (vals[i] === false && !reasons[prov]) reasons[prov] = 'Sync failed'; });
            if ((!runOpts.skipInvalidate) && scopeAlive()) {
                this.trackingListsAt = 0;
                Object.values(this.trackingCache).forEach(e => { e.at = 0; });
            }
            return { attempted: attempted.length, ok, results: { AniList: vals[0], Simkl: vals[1], MyAnimeList: vals[2] }, reasons: reasons };
        };
        const entry = { queued: null, promise: null };
        entry.promise = (async () => {
            try {
                let result = await run(opts);
                while (entry.queued) {
                    const q = entry.queued;
                    entry.queued = null;
                    result = await run(q);
                }
                return result;
            } finally {
                if (this._pushFlights[flightKey] === entry) delete this._pushFlights[flightKey];
            }
        })();
        this._pushFlights[flightKey] = entry;
        return entry.promise;
    },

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
        };
        return icons[key] || icons.ALL;
    },

    librarySourceTab: 'Local',
    localLibFilter: 'ALL',
    librarySortMenuOpen: false,

    setLibrarySource(src) {
        this.librarySourceTab = src;
        /* Errors belong to the previous tab: without this reset, a
           MAL error would keep showing on the Simkl tab (and every
           other tab) until Retry cleared it. */
        this.trackingError = '';
        if (src !== 'Local') {
            /* Same partial-overwrite bug as setCwSource — fixed
               the same way (merge one key, keep everything else). */
            Storage.updateSetting('librarySource', src);
            if (this.trackingListsProvider !== src) {
                /* Per-provider memory: a tab you already loaded
                   shows instantly from its own cache instead of
                   refetching. A cache older than 60 s still shows
                   instantly, then refreshes in the background. */
                const cached = this.trackingCache[src];
                if (cached) {
                    this.trackingLists = cached.lists;
                    this.trackingListsAt = cached.at;
                    this.trackingListsProvider = src;
                    if (Date.now() - cached.at > 60000) {
                        this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    }
                } else {
                    this.trackingLists = null;
                    this.trackingListsAt = 0;
                }
            }
        }
        this.renderLibrary();
    },

    setLocalLibFilter(key) {
        this.localLibFilter = key;
        this.renderLibrary();
    },

    /* The Local source (Fix 2/4c): statuses from Add to Library
       + the saved-episodes section. Bookmark is gone — saved
       episodes live here, inside Local. */
    libraryLocalHTML() {
        const lib = Storage.getLocalLibrary();
        const statuses = ['Watching', 'Completed', 'Plan to Watch', 'On Hold', 'Dropped', 'Rewatching'];
        const ids = Object.keys(lib);
        const counts = {};
        statuses.forEach(s => { counts[s] = ids.filter(id => lib[id].status === s).length; });
        const filter = this.localLibFilter || 'Watching';
        const chips = ['ALL'].concat(statuses).map(k => {
            const label = k === 'ALL' ? 'All' : k;
            const count = k === 'ALL' ? ids.filter(id => lib[id].status).length : counts[k];
            return `<button class="ftab ${filter === k ? 'active' : ''}" onclick="App.setLocalLibFilter('${k}')">${label} · ${count}</button>`;
        }).join('');
        const watchedMap = Storage.getWatched();
        const entryTitle = id => {
            const meta = (lib[id] && lib[id].meta) || {};
            const t = { id, title: meta.title || 'Unknown title', poster: meta.poster || '', cover: meta.cover || '', hue: meta.hue || 210, year: meta.year || '', type: meta.type || 'TV', eps: meta.total || 0, score: '—', anilistId: meta.anilistId || null };
            this.cacheTitles([t], { fetchedAt: 0 });
            return this.titleCache[id] || t;
        };
        const shown = ids.filter(id => lib[id].status && (filter === 'ALL' || lib[id].status === filter));
        /* Local sort (2026-10-27 fix): the sort button used to do
           nothing here — only tracker lists were sorted. Mirror
           sortLibraryEntries with local fields (updatedAt exists on
           every entry; addedAt/completedAt/score do not, so Added
           falls back to updatedAt, Completed puts finished titles
           first, and score sorts keep order when no score exists). */
        const sortMode = this.librarySort || 'UPDATED_DESC';
        const localSort = (a, b) => {
            const ea = lib[a], eb = lib[b];
            const ma = ea.meta || {}, mb = eb.meta || {};
            const seenA = ((watchedMap[a] || {}).eps || []).length, seenB = ((watchedMap[b] || {}).eps || []).length;
            const progA = ma.total ? seenA / ma.total : 0, progB = mb.total ? seenB / mb.total : 0;
            switch (sortMode) {
                case 'COMPLETED_DESC': {
                    const ca = ea.status === 'Completed' ? 1 : 0, cb = eb.status === 'Completed' ? 1 : 0;
                    return (cb - ca) || ((eb.updatedAt || 0) - (ea.updatedAt || 0));
                }
                case 'ADDED_DESC': return (eb.updatedAt || 0) - (ea.updatedAt || 0);
                case 'PROGRESS_DESC': return (progB - progA) || ((eb.updatedAt || 0) - (ea.updatedAt || 0));
                case 'SCORE_DESC':
                case 'AVG_SCORE_DESC': return (parseFloat(mb.scorePct) || parseFloat(mb.score) || 0) - (parseFloat(ma.scorePct) || parseFloat(ma.score) || 0);
                case 'YEAR_DESC': return (parseInt(mb.year, 10) || 0) - (parseInt(ma.year, 10) || 0);
                case 'TITLE_ASC': return (ma.title || '').localeCompare(mb.title || '');
                case 'UPDATED_DESC':
                default: return (eb.updatedAt || 0) - (ea.updatedAt || 0);
            }
        };
        shown.sort(localSort);
        const cards = shown.map(id => {
            const t = entryTitle(id);
            const total = this.episodeTotal(t);
            const seen = ((watchedMap[id] || {}).eps || []).length;
            /* Same caught-up rule as the tracker cards: no total +
               airing show fills against episodes out so far, and
               no bar at all when neither is known. */
            const aired = (!total && t.nextEp) ? (t.nextEp - 1) : 0;
            const denom = total || aired;
            const pct = denom ? Math.min(100, Math.round((seen / denom) * 100)) : 0;
            const bar = denom ? `<div class="lib-prog"><div class="wavy-track"><div class="wavy-fill" style="width:${pct}%"></div></div></div>` : '';
            const badge = `<span class="lib-ep-badge">${total ? seen + '/' + total : seen}</span>`;
            return `<div class="lib-item">${this.posterCardHTML(t, badge)}${bar}</div>`;
        }).join('');
        const savedIds = ids.filter(id => (lib[id].savedEps || []).length);
        const savedHTML = savedIds.length ? `
            <div class="section-head" style="margin-top:22px">SAVED EPISODES</div>
            <div class="search-grid">${savedIds.map(id => {
                const t = entryTitle(id);
                return `<div class="lib-item">${this.posterCardHTML(t)}<div class="lib-prog"><span>${lib[id].savedEps.slice().sort((a, b) => a - b).map(n => 'EP ' + n).join(' · ')}</span></div></div>`;
            }).join('')}</div>` : '';
        return `
            <div class="stream-tabs lib-status-row" style="margin-bottom:14px">${chips}</div>
            ${cards ? `<div class="search-grid">${cards}</div>` : `<p class="text-secondary">${filter === 'ALL' ? 'Nothing in your Local library yet — Add to Library on any title puts it here.' : 'No titles with this status yet.'}</p>`}
            ${savedHTML}`;
    },

    renderLibrary() {
        const controls = document.getElementById('libraryControls');
        const grid = document.getElementById('libraryGrid');
        if (!controls || !grid) return;
        const source = this.librarySourceTab || 'Local';
        const auth = Storage.getAuthState();
        const localLabel = auth && auth.signedIn ? 'Cloud' : 'Local';
        const srcBtn = (key, label) => `<button class="ftab ${source === key ? 'active' : ''}" onclick="App.setLibrarySource('${key}')">${label}</button>`;
        const sortMenu = this.librarySortMenuOpen ? `<div class="lib-sort-menu">${this.LIBRARY_SORTS.map(p => `<button class="lib-sort-row ${this.librarySort === p[0] ? 'on' : ''}" onclick="App.setLibrarySort('${p[0]}')">${p[1]}</button>`).join('')}</div>` : '';
        const headerHTML = `
            <div class="lib-head"><h2 class="screen-title">Library</h2></div>
            <div class="stream-tabs lib-sources">${srcBtn('Local', localLabel)}${srcBtn('AniList', 'AniList')}${srcBtn('MyAnimeList', 'MAL')}${srcBtn('Simkl', 'Simkl')}<button class="lib-sort-icon" onclick="App.toggleLibrarySortMenu()" title="Sort">${this.sortIconSVG()}</button></div>${sortMenu}
            <div style="margin-top:10px">${Tracker.syncIndicatorHTML()}</div>`;
        if (source === 'Local') {
            this._libRenderedSig = null;
            controls.innerHTML = headerHTML;
            grid.innerHTML = this.libraryLocalHTML();
            return;
        }
        /* Heal a tab/preference divergence: the visible tab is the
           user's selection, so when it names a connected tracker
           but the preference drifted (Back-button return after a
           profile switch, or a cloud settings merge reverting it),
           adopt the tab as the preference and restore its cached
           list — exactly as tapping the tab would. Without this,
           a connected tab showed the "not connected" card whenever
           the preference and the tab disagreed. */
        if (this.activeTrackerName() !== source) {
            const srcConn0 = source === 'AniList' ? Storage.getAnilistConn()
                : source === 'Simkl' ? Storage.getSimklConn()
                : source === 'MyAnimeList' ? Storage.getMalConn() : null;
            if (srcConn0 && (srcConn0.accessToken || (source === 'MyAnimeList' && srcConn0.hasList))) {
                this.trackingError = '';
                Storage.updateSetting('librarySource', source);
                const cached = this.trackingCache[source];
                if (cached) {
                    this.trackingLists = cached.lists;
                    this.trackingListsAt = cached.at;
                    this.trackingListsProvider = source;
                    if (Date.now() - cached.at > 60000) {
                        this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    }
                } else {
                    this.trackingLists = null;
                    this.trackingListsAt = 0;
                }
            }
        }
        const active = this.activeTrackerName();
        const conn = active === 'AniList' ? Storage.getAnilistConn()
            : active === 'Simkl' ? Storage.getSimklConn()
            : active === 'MyAnimeList' ? Storage.getMalConn() : null;
        if (active !== source || !conn) {
            this._libRenderedSig = null;
            const opener = source === 'AniList' ? 'App.connectAnilistOneClick()' : source === 'Simkl' ? 'App.connectSimklOneClick()' : 'App.connectMalOneClick()';
            controls.innerHTML = headerHTML;
            grid.innerHTML = `
                <div class="provider-card">
                    <div class="provider-brand">${source === 'MyAnimeList' ? 'MyAnimeList' : source} is not connected</div>
                    <button class="btn-white" onclick="${opener}">Connect ${source === 'MyAnimeList' ? 'MAL' : source}</button>
                </div>`;
            return;
        }
        /* Tracker layer Phase 2 (instant open): if the displayed
           slot is empty, restore this tab's list from RAM first —
           a Retry or a back-button return can leave the slot empty
           while RAM still holds the list. */
        if (!this.trackingLists || this.trackingListsProvider !== source) {
            const ram = this.trackingCache[source];
            if (ram) {
                this.trackingLists = ram.lists;
                this.trackingListsAt = ram.at;
                this.trackingListsProvider = source;
            }
        }
        const chips = [{ key: 'ALL', label: 'All' }].concat(AniList.LIST_STATUSES).map(s => {
            const count = s.key === 'ALL'
                ? Object.values(this.trackingLists || {}).reduce((n, g) => n + (g.entries || []).length, 0)
                : ((this.trackingLists || {})[s.key] || {}).entries?.length || 0;
            return `<button class="ftab ${this.libraryFilter === s.key ? 'active' : ''}" onclick="App.setLibraryFilter('${s.key}')">${s.label}${this.trackingLists ? ' · ' + count : ''}</button>`;
        }).join('');
        controls.innerHTML = headerHTML + `
            <p class="text-secondary" style="margin-bottom:12px">${active}${conn.user && conn.user.name ? ' · @' + this.esc(conn.user.name) : ''}</p>
            <div class="stream-tabs" style="align-items:center">${chips}</div>`;
        /* Full-page error only when nothing is displayed. A list
           on screen plus a failed refresh shows as a chip above
           the cards (see below), never a wipe. */
        if (this.trackingError && !this.trackingLists) {
            this._libRenderedSig = null;
            grid.innerHTML = `<p class="text-secondary">${this.esc(this.trackingError)}</p><button class="btn-secondary" onclick="App.retryLibrary()">Retry</button>`;
            return;
        }
        if (!this.trackingLists) {
            /* Tracker layer Phase 2: no skeleton if a persisted
               list exists. The store read is async, so this render
               returns WITHOUT touching the grid (previous content
               stays) and the read's callback either renders the
               cached list or falls back to skeleton + fetch. */
            if (typeof TrackStore !== 'undefined') {
                if (this._libStoreLoading && this._libStoreLoading[source]) return;
                (this._libStoreLoading || (this._libStoreLoading = {}))[source] = true;
                const pid = Storage.getActiveProfileId();
                const skeletonHTML = '<div class="search-grid">' + Array.from({ length: 12 }, () => '<div class="skl-card"></div>').join('') + '</div>';
                const showSkeletonAndFetch = () => {
                    this._libRenderedSig = null;
                    grid.innerHTML = skeletonHTML;
                    this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                };
                TrackStore.getList(source, pid).then(stored => {
                    delete this._libStoreLoading[source];
                    if (this.currentScreen !== 'screen-library' || this.librarySourceTab !== source) return;
                    if (stored) {
                        const lists = TrackStore.expandLists(stored.lists);
                        this.trackingCache[source] = { lists, at: stored.at };
                        this.trackingLists = lists;
                        this.trackingListsAt = stored.at;
                        this.trackingListsProvider = source;
                        this.renderLibrary();
                        /* Stale-while-revalidate: the cached list
                           is on screen now; refresh behind it
                           unless a fetch is already running. */
                        if (!this.trackingFetch) this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
                    } else if (!this.trackingLists) {
                        showSkeletonAndFetch();
                    }
                }).catch(() => {
                    delete this._libStoreLoading[source];
                    if (this.currentScreen !== 'screen-library' || this.librarySourceTab !== source || this.trackingLists) return;
                    showSkeletonAndFetch();
                });
                return;
            }
            this._libRenderedSig = null;
            grid.innerHTML = '<div class="search-grid">' + Array.from({ length: 12 }, () => '<div class="skl-card"></div>').join('') + '</div>';
            this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
            return;
        }
        /* Stale display: a mark on Details only zeroes the
           timestamps, it never re-fetches Library — so coming back
           here kept showing old bars until a tab switch. Mirror
           setLibrarySource: keep showing the stale list, refresh
           it in the background. The cooldown stops a failed
           refresh from re-kicking on every re-render. */
        const staleAt = this.trackingListsAt || 0;
        if (staleAt === 0 || Date.now() - staleAt > 60000) {
            if (!this.trackingFetch && Date.now() - (this._libBgAt || 0) > 30000) {
                this._libBgAt = Date.now();
                this.fetchTrackingLists().then(() => { if (this.currentScreen === 'screen-library') this.renderLibrary(); });
            }
        }
        const groups = this.libraryFilter === 'ALL'
            ? AniList.LIST_STATUSES.map(s => (this.trackingLists[s.key] || {}).entries || [])
            : [((this.trackingLists[this.libraryFilter] || {}).entries || [])];
        const entries = this.sortLibraryEntries([].concat.apply([], groups));
        /* Tracker layer Phase 3: a render with fallback cards
           still waiting on AniList retries them (max 3 rounds).
           Placed before the diff-skip, so even a render that
           changes nothing still gets its retry chance. */
        this._kickHydrationRetry(source);
        /* Tracker layer Phase 2: rewrite the grid only when
           something actually changed (list content, filter, sort,
           or the refresh-error state) — a background refresh that
           lands identical data must not rewrite hundreds of cards
           and flicker the screen. The chip rides on the same grid
           write, so a failed refresh adds it without wiping. */
        /* The sig also covers total + next episode: a refresh
           that only announces a total or drops a new episode
           used to leave the card's old text on screen, because
           status/progress alone hadn't changed. */
        const listSig = entries.map(e => e.entryId + ':' + e.status + ':' + (e.progress || 0) + ':' + ((e.media && e.media.eps) || 0) + ':' + ((e.media && e.media.nextEp) || 0)).join('|');
        const sig = source + '|' + this.libraryFilter + '|' + this.librarySort + '|' + (this.trackingRefreshError ? 'ERR' : '') + '|' + listSig;
        const refreshChip = this.trackingRefreshError
            ? `<div style="margin:0 0 12px"><span class="text-secondary">Couldn't refresh</span> <button class="btn-secondary" onclick="App.retryLibrary()">Retry</button></div>`
            : '';
        if (!entries.length) {
            grid.innerHTML = refreshChip + '<p class="text-secondary">This list is empty on ' + this.esc(active) + '.</p>';
            this._libRenderedSig = sig;
            return;
        }
        if (sig === this._libRenderedSig) return;
        grid.innerHTML = refreshChip + `<div class="search-grid">${entries.map(e => this.libraryCardHTML(e)).join('')}</div>`;
        this._libRenderedSig = sig;
    },

    /* The progress line under a Library card, factored out of
       libraryCardHTML so a hydrated card patch can refresh it
       without rebuilding the whole card (Phase 3). Output is
       identical to the old inline version. */
    libProgHTML(e) {
        const t = e.media;
        const total = this.episodeTotal(t);
        /* Caught-up bar (all tabs): with no announced total, an
           airing show fills against episodes out so far (nextEp -
           1), so the bar moves as you watch and as new episodes
           drop. With neither a total nor a next episode, no bar
           renders at all — a 0% bar would wrongly read as
           "nothing watched". */
        const aired = (!total && t.nextEp) ? (t.nextEp - 1) : 0;
        const denom = total || aired;
        const pct = denom ? Math.min(100, Math.round((e.progress / denom) * 100)) : 0;
        const bar = denom ? `<div class="wavy-track"><div class="wavy-fill" style="width:${pct}%"></div></div>` : '';
        return `${bar}
            <span>${e.progress}${total ? ' / ' + total : ''} eps</span>`;
    },

    libraryCardHTML(e) {
        return `<div class="lib-item">
            ${this.posterCardHTML(e.media)}
            <div class="lib-prog">${this.libProgHTML(e)}</div>
        </div>`;
    },

    setLibraryFilter(key) {
        this.libraryFilter = key;
        if (key === 'COMPLETED' && this.librarySort === 'UPDATED_DESC') this.librarySort = 'COMPLETED_DESC';
        this.renderLibrary();
    },

    retryLibrary() {
        /* Tracker layer Phase 2: Retry never wipes a displayed
           list — it clears the errors, forces the list stale, and
           re-renders (a displayed list stays up while the refresh
           runs; with nothing displayed, the store/skeleton path
           runs as usual). */
        this.trackingError = '';
        this.trackingRefreshError = '';
        this.trackingListsAt = 0;
        this._libBgAt = 0;
        this.renderLibrary();
    },

    /* --- General tab --- */
    pageLayout() {
        const s = Storage.getSettings();
        const themes = Config.ACCENT_PRESETS.map(p => `
            <button class="theme-choice ${s.accentId === p.id ? 'active' : ''}" onclick="App.setAccent('${this._sid(p.id)}')">
                <span class="theme-dot" style="background:${p.color}">${s.accentId === p.id ? '✓' : ''}</span>
                <span class="theme-name">${this.esc(p.name)}</span>
                <span class="theme-bar" style="background:${p.color}"></span>
            </button>
        `).join('');
        return `
            ${this.backHeader('Layout')}
            <div class="section-label">THEME</div>
            <div class="settings-group"><div class="theme-grid">${themes}</div></div>
            <div class="section-label">DISPLAY</div>
            <div class="settings-group">
                ${this.sToggle('amoledBlack', 'AMOLED Black', 'Use pure black backgrounds for OLED screens.')}
                ${this.sSelect('navBarPosition', 'Navigation Bar Position', ['bottom', 'top'])}
                ${this.sToggle('liquidGlassTab', 'Liquid Glass Tab Bar', 'Glass effect on the floating navigation bar')}
            </div>
            <div class="section-label">HOME & DETAILS</div>
            <div class="settings-group">
                ${this.sSelect('heroStyle', 'Hero Style', ['full_bleed', 'card'])}
                ${this.sToggle('showHero', 'Show featured anime on Home')}
                ${this.sRow('Collections', 'Create custom catalog groupings with folders shown on Home.', "App.collectionPicker()")}
                ${this.sToggle('showContinueWatching', 'Show Continue Watching')}
                ${this.sSelect('continueWatchingStyle', 'Continue Watching cards', ['cinema', 'wide', 'poster'])}
                ${this.sSelect('globalCatalogOrientation', 'Catalogue artwork', ['portrait', 'landscape'])}
            </div>
            <div class="section-label">STREAMS</div>
            <div class="settings-group">
                ${this.sToggle('streamsSearchBar', 'Search stream results')}
            </div>
            <div class="section-label">DETAIL PAGE</div>
            <div class="settings-group">
                <label class="setting-row">Episode layout <select class="setting-select" onchange="Storage.saveEpDesign(this.value)">
                    ${['minimal', 'details'].map(mode => `<option ${Storage.getEpDesign() === mode ? 'selected' : ''}>${mode}</option>`).join('')}
                </select></label>
            </div>`;
    },

    pagePlayback() {
        const langs = ['Device language', 'English', 'Japanese', 'Hindi'];
        const subLangs = ['None', 'English', 'Japanese', 'Hindi'];
        return `
            ${this.backHeader('Playback')}
            <div class="section-label">PLAYER</div>
            <div class="settings-group">
                ${this.sToggle('autoFullscreen', 'Auto Fullscreen on Play', 'Enter fullscreen the moment a stream starts — tap ⛶ or press F to leave it.')}
                ${this.sToggle('swipeToSeek', 'Swipe to Seek', 'Horizontal swipe scrubs, with haptic ticks')}
                ${this.sToggle('privateViewing', 'Private Viewing', 'Keep this session out of history and tracking')}
                ${this.sSlider('seekInterval', 'Seek Interval', 5, 30, 's')}
            </div>
            <div class="section-label">ANIME SKIPPING</div>
            <div class="settings-group">
                ${this.sRow('AniSkip Service', '', "App.openSettingsPage('aniskip')")}
            </div>
            <div class="section-label">SUBTITLE AND AUDIO</div>
            <div class="settings-group">
                ${this.sSelect('preferredAudioLanguage', 'Preferred Audio Language', langs)}
                ${this.sSelect('secondaryAudioLanguage', 'Secondary Audio Language', subLangs)}
                ${this.sSelect('preferredSubtitleLanguage', 'Preferred Subtitle Language', subLangs)}
                ${this.sToggle('preferredLanguagesOnly', 'Show Only Preferred Languages', 'Only show subtitles matching your preferred subtitle languages.')}
            </div>
            <div class="section-label">SUBTITLE RENDERING</div>
            <div class="settings-group">
                ${this.sSlider('subtitleSize', 'Subtitle Size', 10, 30, 'sp')}
                ${this.sSlider('subtitleBgTransparency', 'Subtitle Background Tint', 0, 100, '%')}
            </div>`;
    },

    /* Integrations (TMDB / MDBList / Connected Services) are a
       FUTURE settings round (his call, 2026-10-24) — the pages
       were removed with the MORE row, not just hidden. */

    /* AniSkip Service page (2026-10-24): every anime-skipping
       option. AniSkip's API returns community-voted intervals
       keyed by MAL ID + episode: op / mixed-op (opening),
       ed / mixed-ed (ending), recap. The player honours these
       toggles — button vs auto-skip per type. */
    pageAniskip() {
        return `
            ${this.backHeader('AniSkip Service')}
            <div class="settings-group">
                ${this.sInfo('Service', 'api.aniskip.com')}
                ${this.sToggle('aniskipEnabled', 'Enable AniSkip', 'Fetch community skip intervals for episodes.')}
                ${this.sToggle('aniskipAutoOp', 'Auto-skip Opening', 'Jump past the opening automatically instead of showing the button.')}
                ${this.sToggle('aniskipAutoEd', 'Auto-skip Ending', 'Jump past the ending automatically instead of showing the button.')}
                ${this.sToggle('aniskipAutoRecap', 'Auto-skip Recap', 'Jump past the previous-episode recap automatically.')}
                ${this.sToggle('aniskipRecap', 'Detect Recaps', 'Include recap intervals at all — off means recaps are never offered.')}
                ${this.sToggle('aniskipShowButton', 'Show Skip Button', 'When auto-skip is off for a type, show its Skip button inside the interval.')}
            </div>`;
    },

    openComingSoon(name) {
        this.openModal(`
            <h3 class="modal-title">${name}</h3>
            <p class="text-secondary">This page is mapped and arrives in a later settings round — the row is exactly where the real app keeps it.</p>
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    connectProvider(name) {
        if (name === 'AniList') { this.connectAnilistOneClick(); return; }
        if (name === 'Simkl') { this.connectSimklOneClick(); return; }
        if (name === 'MyAnimeList') { this.connectMalOneClick(); return; }
    },

    /* ---------- Addons manager (real app blueprint) ---------- */
    /* One-time-per-session detection of the Configure flag for
       addons installed before the flag was stored: re-reads the
       manifest in the background and re-renders once it lands.
       Refresh does the same thing manually. */
    detectAddonConfig(addons) {
        if (!this._configDetectTried) this._configDetectTried = new Set();
        addons.forEach(a => {
            if (a.configurable !== undefined || this._configDetectTried.has(a.uid)) return;
            this._configDetectTried.add(a.uid);
            Addons.fetchManifest(a.manifestUrl).then(fresh => {
                const list = Storage.getAddons();
                const idx = list.findIndex(x => x.uid === a.uid);
                if (idx >= 0) {
                    list[idx].configurable = fresh.configurable;
                    Storage.saveAddons(list);
                    if (this.settingsPage === 'addons') this.renderSettings();
                }
            }).catch(() => { /* stays unknown until next visit / Refresh */ });
        });
    },

    openAddonConfigure(index) {
        const a = (Storage.getAddons() || [])[index];
        if (!a) return;
        /* Stremio convention: the configure page lives at the
           addon's base URL + /configure. */
        const url = (a.baseUrl || Addons.baseOf(a.manifestUrl)) + '/configure';
        window.open(url, '_blank', 'noopener');
    },

    pageAddons() {
        const addons = Storage.getAddons();
        this.detectAddonConfig(addons);
        const ownerId = Storage.getAddonOwnerId();
        const sharing = ownerId !== Storage.getActiveProfileId();
        /* Monochrome trash icon (2026-10-27): the dustbin is an
           outline SVG in currentColor — never a coloured emoji. */
        const trashIco = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;
        const rows = addons.length ? addons.map((a, i) => `
            <div class="addon-card">
                <div class="addon-top">
                    <div class="addon-logo">${(a.logo && /^https:\/\//i.test(a.logo)) ? `<img src="${this.esc(a.logo)}" alt="">` : `<span>${this.esc(a.name.charAt(0))}</span>`}</div>
                    <div class="addon-name">${this.esc(a.name)} ${a.version ? `<span class="version-chip">v${this.esc(a.version)}</span>` : ''}</div>
                    <label class="switch" title="${a.enabled ? 'Enabled' : 'Disabled'}">
                        <input type="checkbox" ${a.enabled ? 'checked' : ''} onchange="App.setAddonEnabled(${i}, this.checked, this)">
                        <span class="switch-track"></span>
                    </label>
                </div>
                <div class="addon-acts">
                    <button class="addon-icobtn" title="Move up" ${i === 0 ? 'disabled' : ''} onclick="App.moveAddon(${i},-1)">↑</button>
                    <button class="addon-icobtn" title="Move down" ${i === addons.length - 1 ? 'disabled' : ''} onclick="App.moveAddon(${i},1)">↓</button>
                    <button class="addon-icobtn" title="Refresh" onclick="App.refreshAddon(${i})">↻</button>
                    ${a.configurable ? `<button class="addon-icobtn" title="Configure" onclick="App.openAddonConfigure(${i})">⚙</button>` : ''}
                    <button class="addon-icobtn" title="Remove" onclick="App.removeAddon(${i})">${trashIco}</button>
                </div>
                <div class="addon-pills">
                    <span class="addon-pill">${a.enabled ? 'Active' : 'Disabled'}</span>
                    ${(a.resources || []).map(r => `<span class="addon-pill">${this.esc(r)}</span>`).join('')}
                </div>
                ${a.description ? `<div class="addon-desc">${this.esc(a.description)}</div>` : ''}
                <div class="addon-url">${this.esc(this.maskAddonUrl(a.manifestUrl))}</div>
            </div>`).join('')
            : '';
        return `
            ${this.backHeader('Addons')}
            ${sharing ? '<p class="text-secondary" style="margin-bottom:12px">This profile uses the <b>primary profile\u2019s addons</b> — changes here edit that shared list.</p>' : ''}
            <div class="section-label" style="font-size:16px;font-weight:800">INSTALL ADDON</div>
            <div class="settings-group">
                <div class="addon-add-form">
                    <input type="text" id="addonUrlInput" class="app-input" placeholder="https://example.com/manifest.json">
                    <button class="btn-primary" onclick="App.installAddon()">Add Addon</button>
                </div>
                <div id="addonStatus" class="setting-desc" style="margin-top:8px"></div>
            </div>
            <div class="section-label">INSTALLED ADDONS — ${addons.length}</div>
            <div class="addon-list">${rows}</div>`;
    },

    addonStatus(msg) {
        const el = document.getElementById('addonStatus');
        if (el) el.textContent = msg;
    },

    async installAddon() {
        const input = document.getElementById('addonUrlInput');
        const url = input ? input.value : '';
        if (!url.trim()) { this.addonStatus('Paste an addon manifest URL first.'); return; }
        this.addonStatus('Fetching manifest…');
        try {
            const record = await Addons.fetchManifest(url);
            const addons = Storage.getAddons();
            if (addons.some(a => a.manifestUrl === record.manifestUrl)) {
                this.addonStatus(record.name + ' is already installed.');
                return;
            }
            /* Install timestamp (2026-10-26): the addon tombstone
               rule needs it — a re-install after a delete survives
               only because its addedAt beats the tombstone. */
            record.addedAt = Date.now();
            addons.push(record);
            Storage.saveAddons(addons);
            this.openSettingsPage('addons');
        } catch (e) {
            this.addonStatus('Could not install: ' + e.message);
        }
    },

    setAddonEnabled(index, checked, el) {
        const addons = Storage.getAddons();
        if (addons[index]) {
            addons[index].enabled = checked;
            Storage.saveAddons(addons);
        }
        /* Instant feedback (2026-10-24, card layout 2026-10-27): the
           state pill is rendered text, so before this fix it only
           changed on the next full render (page switch) — the toggle
           flipped natively, the pill lagged behind. Update it in
           place now. No full re-render here on purpose: it would
           wipe a half-typed install URL in the form above. */
        if (el && el.closest) {
            const card = el.closest('.addon-card');
            const pill = card && card.querySelector('.addon-pills .addon-pill');
            if (pill) pill.textContent = checked ? 'Active' : 'Disabled';
            const label = el.closest('.switch');
            if (label) label.title = checked ? 'Enabled' : 'Disabled';
        }
    },

    async refreshAddon(index) {
        const addons = Storage.getAddons();
        const current = addons[index];
        if (!current) return;
        this.addonStatus('Refreshing ' + current.name + '…');
        try {
            const fresh = await Addons.fetchManifest(current.manifestUrl);
            fresh.enabled = current.enabled;
            /* Keep the original install time: a refresh must not
               look like a re-install, or it would beat a delete
               tombstone it should obey. */
            fresh.addedAt = current.addedAt || 0;
            addons[index] = fresh;
            Storage.saveAddons(addons);
            this.openSettingsPage('addons');
        } catch (e) {
            this.addonStatus('Refresh failed: ' + e.message);
        }
    },

    removeAddon(index) {
        const addons = Storage.getAddons();
        const current = addons[index];
        if (!current) return;
        if (!confirm('Remove ' + current.name + '?')) return;
        /* Sync tombstone (2026-10-26): the list being edited
           belongs to the addon OWNER (sharing profiles edit the
           primary's list), so the tombstone is keyed by owner. */
        try {
            if (typeof Sync !== 'undefined' && Sync.recordDeleted) {
                Sync.recordDeleted('addons', Storage.getAddonOwnerId(), current.manifestUrl || current.id);
            }
        } catch (e) {}
        addons.splice(index, 1);
        Storage.saveAddons(addons);
        this.openSettingsPage('addons');
    },

    moveAddon(index, dir) {
        const addons = Storage.getAddons();
        const target = index + dir;
        if (target < 0 || target >= addons.length) return;
        const tmp = addons[index];
        addons[index] = addons[target];
        addons[target] = tmp;
        Storage.saveAddons(addons);
        this.openSettingsPage('addons');
    },

    /* ---------- Theme / settings effects ---------- */
    applyTheme() {
        const settings = Storage.getSettings();
        const preset = Config.ACCENT_PRESETS.find(p => p.id === settings.accentId) || Config.ACCENT_PRESETS[0];
        const rootStyle = document.documentElement.style;
        for (const [token, value] of Object.entries({
            '--bg-surface': preset.background, '--bg-card': preset.surface,
            '--bg-elevated': preset.surface, '--text-primary': preset.text
        })) {
            if (value) rootStyle.setProperty(token, value);
            else rootStyle.removeProperty(token);
        }
        document.documentElement.style.setProperty('--accent', preset.color);
        document.documentElement.style.setProperty('--accent-secondary', preset.secondary);
        document.documentElement.style.setProperty('--accent-glow', preset.color + '44');
        document.documentElement.style.setProperty('--on-accent', (typeof UI !== 'undefined' && UI.bestOnAccent) ? UI.bestOnAccent(preset.color) : ((preset.surface || preset.id === 'white' || preset.id === 'amber') ? '#101418' : '#ffffff'));
        document.body.classList.toggle('hero-card-mode', settings.heroStyle === 'card');
        document.body.classList.toggle('hide-home-hero', settings.showHero === false);
        document.body.classList.toggle('landscape-catalog', settings.globalCatalogOrientation === 'landscape');
        document.body.classList.toggle('amoled-black', !!settings.amoledBlack);
        document.body.classList.toggle('accent-gradient', !!settings.accentGradient);

        const nav = document.getElementById('floatingNav');
        const viewport = document.getElementById('appViewport');
        if (nav && viewport) {
            const isTop = settings.navBarPosition === 'top';
            nav.classList.toggle('pos-top', isTop);
            nav.classList.toggle('glass-off', settings.liquidGlassTab === false);
            document.body.classList.toggle('glass-off', settings.liquidGlassTab === false);
            nav.classList.toggle('pos-bottom', !isTop);
            viewport.classList.toggle('nav-top-pad', isTop);
        }
        const liveTvTab = document.getElementById('navTabLiveTv');
        if (liveTvTab) {
            liveTvTab.classList.toggle('hidden', !(settings.liveTvConfigured && settings.showLiveTvInNav));
        }
    },

    updateSetting(key, value) {
        Storage.updateSetting(key, value);
        this.applyTheme();
        if (['showContinueWatching', 'continueWatchingStyle'].includes(key)) this.renderContinueWatching();
    },

    setAccent(accentId) {
        this.updateSetting('accentId', accentId);
        this.renderSettings();
    },

    /* ---------- Modals ---------- */
    openModal(html) {
        const root = document.getElementById('modalRoot');
        /* P2 a11y: remember trigger for focus return, label
           dialog from its .modal-title when present. */
        this._modalReturnFocus = document.activeElement || null;
        root.innerHTML = `
            <div class="modal-backdrop" onclick="if(event.target===this) App.closeModal()">
                <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1">${html}</div>
            </div>`;
        const card = root.querySelector('.modal-card');
        const title = card && card.querySelector('.modal-title');
        if (title) title.id = 'modalTitle';
        else if (card) card.removeAttribute('aria-labelledby');
        this._bindModalKeys();
        const first = card && card.querySelector('input, select, textarea, button:not([disabled])');
        try { (first || card).focus(); } catch (e) {}
    },

    _bindModalKeys() {
        if (this._modalKeysBound) return;
        this._modalKeysBound = true;
        document.addEventListener('keydown', ev => {
            const card = document.querySelector('#modalRoot .modal-card');
            if (!card) return;
            if (ev.key === 'Escape') { ev.preventDefault(); this.closeModal(); return; }
            if (ev.key !== 'Tab') return;
            const focusable = [...card.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
                .filter(el => el.offsetParent !== null || el === document.activeElement);
            if (!focusable.length) { ev.preventDefault(); card.focus(); return; }
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
            else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
            else if (!card.contains(document.activeElement)) { ev.preventDefault(); first.focus(); }
        });
    },

    closeModal() {
        try { if (typeof this.simklStopAutoPoll === 'function') this.simklStopAutoPoll(); } catch (e) {}
        document.getElementById('modalRoot').innerHTML = '';
        const back = this._modalReturnFocus;
        this._modalReturnFocus = null;
        try { if (back && document.contains(back)) back.focus(); } catch (e) {}
    }
};

/* ============================================================
   TRACKER LAYER PHASE 5 — optimistic sync core.
   One funnel for every progress change: write local, update
   the cached lists, record the unconfirmed intent, re-render,
   then push. toggleWatchedEp, markAllWatched and the player
   auto-mark (via add-only markWatchedEp) all call setProgress; the
   editor's per-provider saves can't use the all-provider
   funnel (they carry per-provider values, plus AniList
   score/notes/dates), so they share applyLocal instead — the
   same cache-update + re-render steps, scoped to one provider.
   No other code path writes progress. */
const Tracker = {
    /* A pending intent lives at most 10 minutes: long enough to
       cover a slow push, short enough that a dead push can't
       pin the bar forever (Phase 6 retries from the outbox). */
    PENDING_TTL_MS: 10 * 60 * 1000,

    /* ---- Scope (Phase 2 item 4): every outbox/pending row is
       owned by one account+profile. uid is the Firebase uid, or
       'guest' for guest sessions (distinct from every account);
       pid is the profile id. A row without BOTH is legacy and
       quarantined: kept in storage, never flushed, never shown
       in the count — its owner cannot be guessed safely.
       _openScope is set only when a profile is actually open
       (launchShell/quickSwap); the picker/gate close it, so the
       boot worker can load rows but never flush before a
       profile is chosen. _scopeGen fences in-flight flushes:
       any open/close/switch bumps it, and a flush that sees a
       new generation stops without deleting or updating rows
       based on a result from the previous scope. ---- */
    _openScope: null,
    _scopeGen: 0,
    _memPending: new Map(),

    _scope() {
        let uid = 'guest', pid = null;
        try {
            const a = Storage.getAuthState();
            if (a && a.signedIn && !a.isGuest && a.uid) uid = String(a.uid);
            pid = Storage.getActiveProfileId() || null;
        } catch (e) {}
        return { uid: uid, pid: pid };
    },
    _scopeKey(scope) { return scope ? (scope.uid + '|' + (scope.pid || '')) : ''; },
    _sameScope(a, b) { return !!a && !!b && a.uid === b.uid && !!a.pid && a.pid === b.pid; },
    _rowScope(row) {
        return (row && row.uid && row.pid) ? { uid: String(row.uid), pid: String(row.pid) } : null;
    },
    _scopeOpened() {
        const scope = this._scope();
        if (!scope.pid) { this._scopeClosed(); return; }
        if (this._sameScope(this._openScope, scope)) return;
        this._openScope = scope;
        this._scopeGen++;
        this._refreshOutboxMirror();
        this.flushOutbox(false);
    },
    _scopeClosed() {
        if (!this._openScope) return;
        this._openScope = null;
        this._scopeGen++;
        this._outboxIds.clear();
        this._outboxCount = 0;
        this._outboxReasons = {};
        this._clearOutboxTick();
    },

    /* RAM pending is keyed by scope+title so Profile A's intent
       can never overlay Profile B's lists. _pending() returns
       the OPEN scope's records keyed by titleId (the shape the
       overlay/reconcile code reads); mutations go through
       _setPending/_clearPending, which also persist. */
    _pendingKey(scope, titleId) {
        return encodeURIComponent(scope.uid) + '|' + encodeURIComponent(scope.pid) + '|' + encodeURIComponent(titleId);
    },
    _pendingAll() {
        if (!App._pendingProgress) App._pendingProgress = {};
        return App._pendingProgress;
    },
    _pending() {
        const out = {};
        const scope = this._openScope;
        if (!scope) return out;
        const all = this._pendingAll();
        Object.keys(all).forEach(k => {
            const r = all[k];
            if (r && this._sameScope(this._rowScope(r), scope)) out[r.titleId] = r;
        });
        return out;
    },
    _prunePending() {
        const all = this._pendingAll();
        const now = Date.now();
        Object.keys(all).forEach(k => {
            const r = all[k];
            if (now - ((r && r.at) || 0) > this.PENDING_TTL_MS) {
                delete all[k];
                this._pendingDel(k);
            }
        });
    },
    async _pendingPut(key, rec) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.putPending) { await TrackStore.putPending(key, rec); return; }
        } catch (e) {}
        this._memPending.set(key, rec);
    },
    async _pendingDel(key) {
        this._memPending.delete(key);
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.deletePending) await TrackStore.deletePending(key);
        } catch (e) {}
    },
    async _pendingRows() {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getAllPending) return (await TrackStore.getAllPending()) || [];
        } catch (e) {}
        return Array.from(this._memPending.entries()).map(([key, v]) => ({ ...v, key: key }));
    },
    /* Record intent durably BEFORE the push starts: if the tab
       dies mid-push, boot restores this row and converts it to
       outbox items for the providers that were applicable. */
    _setPending(title, progress, status, lowered, providers, explicit) {
        const scope = this._scope();
        if (!scope.pid || this._wiping) return null;
        const rec = {
            uid: scope.uid, pid: scope.pid, titleId: title.id,
            progress: progress, status: status, at: Date.now(),
            lowered: !!lowered, explicit: !!explicit || !!lowered,
            anilistId: title.anilistId || null, malId: title.malId || null,
            eps: title.eps || 0, title: title.title || '',
            providers: providers || []
        };
        const key = this._pendingKey(scope, title.id);
        this._pendingAll()[key] = rec;
        this._pendingPut(key, rec);
        return rec;
    },
    _clearPending(titleId, scope) {
        const sc = scope || this._openScope || this._scope();
        if (!sc || !sc.pid) return;
        const key = this._pendingKey(sc, titleId);
        delete this._pendingAll()[key];
        this._pendingDel(key);
    },
    /* Providers a push for this title would actually attempt —
       mirrors pushAnilistProgress' applicability rules, so a
       restored intent enqueues exactly those, never skipped
       providers. */
    _applicableProviders(title, progress, explicit) {
        const out = [];
        try {
            const al = Storage.getAnilistConn();
            if (al && al.accessToken && title.anilistId) out.push('AniList');
            const sk = Storage.getSimklConn();
            /* Explicit unmark-to-zero must reach Simkl too: the
               old progress>0 gate silently dropped it there
               while AniList/MAL regressed. */
            if (sk && sk.accessToken && (progress > 0 || explicit)) out.push('Simkl');
            const ml = Storage.getMalConn();
            if (ml && ml.accessToken && title.malId) out.push('MyAnimeList');
        } catch (e) {}
        return out;
    },
    /* Boot restore: scoped rows return to RAM; a row whose push
       never completed (no outbox item for an applicable
       provider) becomes outbox items due immediately — the
       re-push carries the same progress, so a push that DID
       land before the tab died is harmlessly repeated.
       Legacy unscoped rows are left in storage untouched. */
    async _restorePending() {
        const rows = await this._pendingRows();
        const items = await this._obAll();
        for (const row of rows) {
            const scope = this._rowScope(row);
            if (!scope || !row.titleId) continue;
            const key = row.key || this._pendingKey(scope, row.titleId);
            this._pendingAll()[key] = row;
            const providers = Array.isArray(row.providers) ? row.providers : [];
            if (!providers.length) { this._clearPending(row.titleId, scope); continue; }
            for (const provider of providers) {
                const id = this._outboxId(scope, provider, row.titleId);
                if (items.some(x => x && x.id === id)) continue;
                await this.enqueueOutbox(
                    { id: row.titleId, title: row.title || '', eps: row.eps || 0, anilistId: row.anilistId || null, malId: row.malId || null },
                    row.progress, row.status, provider, 'Restored pending mark',
                    { scope: scope, due: true, restored: true, explicit: !!(row.explicit || row.lowered) });
            }
        }
        this._prunePending();
    },

    _entryMatches(entry, title) {
        const m = entry && entry.media;
        if (!m || !title) return false;
        return m.id === title.id ||
            (title.anilistId && m.anilistId === title.anilistId) ||
            (title.malId && m.malId === title.malId);
    },


    /* ---- Never-regress funnel (Phase 2 item 6) ----
       Every tracker write is decided per provider against that
       provider's OWN known entry (RAM cache, displayed slot, or
       persisted TrackStore list). Advance mode (marks, auto-mark,
       reconcile) pushes only when local progress is strictly
       greater than the tracker's; a tracker already ahead is a
       confirmed no-op, never a regression. Explicit mode (eye
       unmark, editor lowering) is the only path that may lower.
       Unknown state (list never loaded anywhere) is NOT assumed
       to be 0: advance writes hold as pending/outbox until the
       list loads, so a blind push can never regress a tracker
       we simply haven't read yet. Non-CURRENT statuses
       (PAUSED/DROPPED/PLANNING/REPEATING/COMPLETED) are preserved
       on advance writes unless the write completes the title. */
    _knownInLists(lists, title) {
        let found = null;
        Object.values(lists || {}).forEach(g => (g.entries || []).forEach(e => {
            if (this._entryMatches(e, title)) found = { progress: e.progress || 0, status: e.status || null };
        }));
        return found;
    },
    /* Sync known-state: {loaded, entry}. loaded=false means we
       have never seen this provider's list this session. */
    _knownEntry(provider, title) {
        const cached = App.trackingCache && App.trackingCache[provider];
        if (cached && cached.lists) return { loaded: true, entry: this._knownInLists(cached.lists, title) };
        if (App.trackingLists && App.trackingListsProvider === provider) {
            return { loaded: true, entry: this._knownInLists(App.trackingLists, title) };
        }
        return { loaded: false, entry: null };
    },
    async _knownEntryAsync(provider, title, pid) {
        const ram = this._knownEntry(provider, title);
        if (ram.loaded) return ram;
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getList && pid) {
                const stored = await TrackStore.getList(provider, pid);
                if (stored && stored.lists) {
                    return { loaded: true, entry: this._knownInLists(TrackStore.expandLists(stored.lists), title) };
                }
            }
        } catch (e) {}
        return { loaded: false, entry: null };
    },
    /* Decide one provider write. Returns
       {action:'push'|'skip'|'hold', progress, status, removeFrom, removeTo}
       status is the AniList-enum status to send (callers map it);
       removeFrom/removeTo set only for an explicit Simkl lowering. */
    _funnelDecision(provider, title, progress, known, explicit) {
        const total = (title && title.eps) || 0;
        const completes = total > 0 && progress >= total;
        if (explicit) {
            const status = completes ? 'COMPLETED' : (progress > 0 ? 'CURRENT' : 'PLANNING');
            const d = { action: 'push', progress: progress, status: status };
            if (provider === 'Simkl') {
                const knownProg = known && known.entry ? known.entry.progress : null;
                const upper = knownProg != null ? knownProg : total;
                if (upper > progress) { d.removeFrom = progress + 1; d.removeTo = upper; }
                else if (knownProg == null && !total) {
                    /* Cannot name the episodes to remove and must
                       not fake an unmark: hold for list load. */
                    return { action: 'hold', progress: progress, status: status };
                }
            }
            return d;
        }
        if (!known || !known.loaded) return { action: 'hold', progress: progress, status: null };
        const entry = known.entry;
        if (!entry) {
            /* List loaded, title absent = tracker progress is
               genuinely 0; only a positive mark is worth sending. */
            if (progress <= 0) return { action: 'skip', progress: progress, status: null };
            return { action: 'push', progress: progress, status: completes ? 'COMPLETED' : 'CURRENT' };
        }
        if (entry.progress >= progress && !(completes && entry.status !== 'COMPLETED' && entry.progress === progress)) {
            return { action: 'skip', progress: entry.progress, status: entry.status };
        }
        let status;
        if (completes) status = 'COMPLETED';
        else if (entry.status && entry.status !== 'CURRENT') status = entry.status;
        else status = 'CURRENT';
        return { action: 'push', progress: progress, status: status };
    },

    /* Update (or add) the title's entry in cached lists. Scope
       null = every provider's cache + the displayed slot; a
       provider name = just that provider's cache (+ the
       displayed slot when it shows that provider — the slot
       usually IS the cache object, the seen-set dedupes that).
       An entry is only added when a status is known (a
       status-less apply, like a Simkl episodes-only editor
       save, updates in place but never invents a group). */
    _updateCachedEntries(title, progress, status, scope, score, guard) {
        const nowSec = Math.floor(Date.now() / 1000);
        const seen = new Set();
        let touched = 0;
        const applyToLists = (lists, provider) => {
            if (!lists || seen.has(lists)) return;
            seen.add(lists);
            let found = false;
            Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
                if (!this._entryMatches(e, title)) return;
                found = true;
                /* Advance mode never lowers the cached tracker
                   entry or flips its status: the tracker may be
                   ahead of this device, and the optimistic UI
                   must not paint a regression that the funnel
                   will (correctly) refuse to send. Explicit
                   unmarks apply exactly. */
                if (guard && !guard.explicit) {
                    if (progress > (e.progress || 0)) {
                        e.progress = progress;
                        const total = title.eps || 0;
                        if (total > 0 && progress >= total) e.status = 'COMPLETED';
                        else if (!e.status || e.status === 'CURRENT') e.status = status || e.status;
                    }
                } else {
                    e.progress = progress;
                    if (status) e.status = status;
                }
                /* Phase 7: a user score rides along when given
                   (MAL editor save) — omitted otherwise, so an
                   unset score never clears an existing one. */
                if (typeof score === 'number') e.score = score;
                e.updatedAt = nowSec;
                touched++;
            }));
            if (!found && status && !(guard && !guard.explicit && progress <= 0)) {
                if (!lists[status]) lists[status] = { name: status, entries: [] };
                lists[status].entries.push({
                    entryId: title.anilistId || title.malId || 0,
                    status: status,
                    progress: progress,
                    score: (typeof score === 'number' ? score : 0),
                    updatedAt: nowSec,
                    createdAt: nowSec,
                    completedAt: status === 'COMPLETED' ? nowSec : 0,
                    media: title
                });
                touched++;
            }
        };
        if (scope) {
            const cached = App.trackingCache[scope];
            if (cached && cached.lists) applyToLists(cached.lists, scope);
        } else {
            Object.entries(App.trackingCache || {}).forEach(([prov, c]) => { if (c && c.lists) applyToLists(c.lists, prov); });
        }
        if (App.trackingLists && (!scope || App.trackingListsProvider === scope)) applyToLists(App.trackingLists, App.trackingListsProvider);
        return touched;
    },

    /* The one funnel. opts: {epsSet (explicit local set for the
       per-episode toggle — otherwise 1..progress), push (false
       = the mark-all revert: local only, no cache touch, no
       pending, no push, by ruling)}. Status: explicit, else
       COMPLETED when progress reaches the total, else CURRENT
       — the same status the push itself sends. */
    setProgress(title, progress, status, opts) {
        if (!title || !title.id) return;
        opts = opts || {};
        const pushing = opts.push !== false;
        progress = Math.max(0, Math.floor(progress) || 0);
        this._prunePending();
        let prevMax = 0;
        try {
            const eps = ((Storage.getWatched()[title.id] || {}).eps || []);
            prevMax = eps.length ? Math.max.apply(null, eps) : 0;
        } catch (e) {}
        // (1) Local first: the device is the truth.
        const epsSet = opts.epsSet ? opts.epsSet.slice().sort((a, b) => a - b)
            : (progress > 0 ? Array.from({ length: progress }, (_, i) => i + 1) : []);
        Storage.setWatchedEps(title.id, epsSet, App.titleMeta(title));
        try { Storage.setUnwatched(title.id, !epsSet.length); } catch (e) {}
        // (2) Optimistic cache update + (3) pending intent — only
        // for changes that will be pushed. A revert leaves tracker
        // data alone: the tracker tab keeps showing tracker truth
        // while Details shows local truth via the unwatch flag.
        const effStatus = status || ((title.eps && progress >= title.eps) ? 'COMPLETED' : 'CURRENT');
        const markScope = this._scope();
        /* Explicit intent: eye-unmark passes it; any local
           lowering is explicit by construction (auto-mark only
           adds). Everything else is advance mode and the funnel
           refuses to regress any tracker. Known per-provider
           state is snapshotted BEFORE the optimistic cache
           update overwrites it. */
        const explicit = !!opts.explicit || progress < prevMax;
        const knownSnapshot = {};
        ['AniList', 'Simkl', 'MyAnimeList'].forEach(prov => { knownSnapshot[prov] = this._knownEntry(prov, title); });
        if (pushing) {
            this._updateCachedEntries(title, progress, effStatus, null, undefined, { explicit: explicit });
            this._setPending(title, progress, effStatus, progress < prevMax,
                this._applicableProviders(title, progress, explicit), explicit);
        }
        // (4) Re-render immediately: the bar moves in this frame.
        if (App.currentScreen === 'screen-library') App.renderLibrary();
        if (App.currentScreen === 'screen-details') App.renderDetails();
        // (5) Push; on confirmation clear the intent and schedule
        // the debounced post-mark refresh (800ms, cooldown-free:
        // _libBgAt is reset so the refresh actually runs instead
        // of dying on the old 30s cooldown).
        if (!pushing) return;
        let pushP = null;
        try { pushP = App.pushAnilistProgress(title, { explicit: explicit, known: knownSnapshot, scope: markScope }); } catch (e) { pushP = null; }
        if (!pushP || !pushP.then) return;
        pushP.then(async res => {
            // Phase 6: every provider whose push actually failed
            // gets a durable outbox item (coalesced per
            // title+provider, latest progress wins). Skipped
            // providers are never enqueued.
            if (res && res.results) {
                for (const provider of ['AniList', 'Simkl', 'MyAnimeList']) {
                    if (res.results[provider] === false) {
                        try { await this.enqueueOutbox(title, progress, effStatus, provider, res.reasons && res.reasons[provider], { scope: markScope, explicit: explicit }); } catch (e) {}
                    }
                }
            }
            if (res && res.attempted === 0) { this._clearPending(title.id, markScope); }
            else if (res && res.ok) {
                this._clearPending(title.id, markScope);
                if (App._postMarkTimer) clearTimeout(App._postMarkTimer);
                App._postMarkTimer = setTimeout(() => {
                    if (!this._sameScope(this._openScope, markScope)) return;
                    App._libBgAt = 0;
                    App.fetchTrackingLists().then(() => {
                        if (App.currentScreen === 'screen-library') App.renderLibrary();
                    });
                }, 800);
            }
            // A failed push keeps its pending record: the overlay
            // holds the bar until it expires (10 min) or the
            // outbox worker confirms it.
            // Worker kick after every mark: flushes any DUE items
            // from earlier sessions (fresh failures aren't due —
            // their backoff hasn't elapsed — so this never
            // hammers a just-failed push).
            try { this.flushOutbox(false); } catch (e) {}
        }, () => {});
    },

    /* Shared apply step for confirmed editor saves: update one
       provider's cached entries (+ the visible card) right now.
       No local write, no pending, no push — the save already
       happened, directly, with its own result reporting. */
    applyLocal(provider, title, progress, status, score) {
        if (!provider || !title || !title.id) return;
        this._updateCachedEntries(title, progress, status || null, provider, score);
        if (App.currentScreen === 'screen-library') App.renderLibrary();
        if (App.currentScreen === 'screen-details') App.renderDetails();
    },

    /* Pending overlay: re-apply unconfirmed local marks on top
       of a freshly fetched list, so a stale fetch can never
       jump the bar back. A lowered intent (explicit unmark)
       sets the count exactly; a normal mark only ever raises
       it (remote higher still wins — the user watched more
       elsewhere). Status rides along when recorded. Returns
       how many entries were changed. */
    _applyPendingOverlay(lists) {
        if (!lists) return 0;
        this._prunePending();
        const pending = this._pending();
        const keys = Object.keys(pending);
        if (!keys.length) return 0;
        const byKey = {};
        keys.forEach(k => {
            const r = pending[k];
            byKey[k] = r;
            if (r.anilistId) byKey['a' + r.anilistId] = r;
            if (r.malId) byKey['mal_' + r.malId] = r;
        });
        let applied = 0;
        Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
            const m = e && e.media;
            if (!m) return;
            const rec = byKey[m.id];
            if (!rec) return;
            let changed = false;
            if (rec.lowered) {
                if (e.progress !== rec.progress) { e.progress = rec.progress; changed = true; }
            } else if (rec.progress > e.progress) {
                e.progress = rec.progress; changed = true;
            }
            if (rec.status && e.status !== rec.status) { e.status = rec.status; changed = true; }
            if (changed) {
                e.updatedAt = Math.max(e.updatedAt || 0, Math.floor(rec.at / 1000));
                applied++;
            }
        }));
        return applied;
    },

    /* Two-way reconcile on a fresh fetch, Aniyomi-style. Only
       titles with local state are touched (a first connect must
       not flood local watched with hundreds of remote entries).
       Remote ahead -> pull local up (union, so the set shape
       survives — holes stay holes). Local ahead with nothing
       pending -> re-push it (the offline-mark recovery path;
       fire-and-forget, skipInvalidate so the fresh fetch isn't
       immediately trashed). Explicit local unmarks (unwatch
       flag), pending intents, and outbox-queued titles always
       win over remote — the worker owns a queued title's
       retries, so reconcile must not double-push it. */
    _reconcileFetched(lists, active) {
        if (!lists) return;
        let watched = {};
        let unwatched = {};
        try { watched = Storage.getWatched() || {}; } catch (e) {}
        try { unwatched = Storage.getUnwatched() || {}; } catch (e) {}
        this._prunePending();
        const pending = this._pending();
        const pendingKeys = new Set();
        Object.keys(pending).forEach(k => {
            pendingKeys.add(k);
            const r = pending[k];
            if (r.anilistId) pendingKeys.add('a' + r.anilistId);
            if (r.malId) pendingKeys.add('mal_' + r.malId);
        });
        Object.values(lists).forEach(g => (g.entries || []).forEach(e => {
            const m = e && e.media;
            if (!m) return;
            const candidates = [m.id];
            if (m.anilistId) candidates.push('a' + m.anilistId);
            if (m.malId) candidates.push('mal_' + m.malId);
            const matched = candidates.filter(k => k && watched[k] && Array.isArray(watched[k].eps));
            if (!matched.length) return;
            if (matched.some(k => unwatched[k])) return;
            if (candidates.some(k => k && pendingKeys.has(k))) return;
            if (active && this._openScope && candidates.some(k => k && this._outboxIds.has(this._outboxId(this._openScope, active, k)))) return;
            let localMax = 0;
            matched.forEach(k => {
                const eps = watched[k].eps || [];
                if (eps.length) localMax = Math.max(localMax, Math.max.apply(null, eps));
            });
            const remote = e.progress || 0;
            if (remote > localMax) {
                /* Phase 7: pull up hole-preserving, like the
                   display merge — only episodes ABOVE each key's
                   own max are added (watched elsewhere, never
                   locally present, so no deliberate hole can
                   live there). A middle hole below the max is
                   never filled by a pull-up. */
                matched.forEach(k => {
                    const cur = watched[k].eps || [];
                    const curMax = cur.length ? Math.max.apply(null, cur) : 0;
                    const set = new Set(cur);
                    for (let n = curMax + 1; n <= remote; n++) set.add(n);
                    try { Storage.setWatchedEps(k, Array.from(set).sort((a, b) => a - b), null); } catch (err) {}
                });
            } else if (localMax > remote) {
                const t = { id: matched[0], eps: m.eps || 0, anilistId: m.anilistId || null, malId: m.malId || null };
                try {
                    const p = App.pushAnilistProgress(t, { skipInvalidate: true });
                    if (p && p.catch) p.catch(() => {});
                } catch (err) {}
            }
        }));
    },

    /* ============================================================
       TRACKER LAYER PHASE 6 — outbox with retry.
       A failed push is no longer a shrug: it becomes a durable
       item in TrackStore (one per title+provider, latest progress
       wins) and the worker retries it until the provider confirms.
       The worker runs on app start, after each mark, on 'online',
       on visibilitychange→visible, and every 30s while items
       exist. Backoff: 5s, 15s, 60s, 5min (capped). An item is
       deleted ONLY on confirmed success — never on a guess.
       When TrackStore isn't loaded (tests), a memory map holds
       the same items for the session. */
    _outboxIds: new Set(),
    /* Simkl Phase 3: latest failure per provider, kept in
       memory so the Library header and the editor can show
       the reason synchronously (TrackStore reads are async).
       Rebuilt from stored items whenever the queue changes. */
    _outboxReasons: {},
    _outboxCount: 0,
    _outboxSyncing: false,
    _flushing: false,
    _flushQueued: false,
    _forceNextFlush: false,
    _outboxTimer: 0,
    _outboxListeners: false,
    _memOutbox: new Map(),

    _backoffMs(attempts) {
        const table = [5000, 15000, 60000, 300000];
        return table[Math.min(Math.max(attempts, 1), 4) - 1];
    },

    _outboxId(scope, provider, titleId) {
        return encodeURIComponent(scope.uid) + '|' + encodeURIComponent(scope.pid)
            + '|' + encodeURIComponent(provider) + '|' + encodeURIComponent(titleId);
    },
    _isFlushable(item) {
        return !!item && this._sameScope(this._rowScope(item), this._openScope);
    },

    async _obAll() {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.getOutbox) return (await TrackStore.getOutbox()) || [];
        } catch (e) {}
        return Array.from(this._memOutbox.values());
    },
    async _obPut(item) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.putOutbox) { await TrackStore.putOutbox(item); return; }
        } catch (e) {}
        this._memOutbox.set(item.id, item);
    },
    async _obDel(id) {
        try {
            if (typeof TrackStore !== 'undefined' && TrackStore && TrackStore.deleteOutbox) { await TrackStore.deleteOutbox(id); return; }
        } catch (e) {}
        this._memOutbox.delete(id);
    },

    /* Enqueue (or coalesce) one failed push. The item records
       the attempt already made by the immediate push, so its
       first retry waits the 5s backoff instead of hammering.
       Simkl Phase 3: the failure reason rides on the item
       (latest wins on coalesce) and in the in-memory mirror
       the Library header reads. */
    async enqueueOutbox(title, progress, status, provider, reason, opts) {
        if (this._wiping) return null;
        if (!title || !title.id || !provider) return null;
        opts = opts || {};
        const scope = opts.scope || this._scope();
        if (!scope || !scope.pid) return null;
        const id = this._outboxId(scope, provider, title.id);
        let attempts = opts.due ? 0 : 1;
        /* Batch collapse per title+provider: an advance retry
           never replaces a queued higher progress with a lower
           one; an explicit intent always replaces (it is the
           user's latest word, including lowering). */
        let effProgress = progress, effStatus = status || null, effExplicit = !!opts.explicit;
        try {
            const all = await this._obAll();
            const existing = all.find(x => x && x.id === id);
            if (existing) {
                attempts = (existing.attempts || 0) + 1;
                const ep = existing.payload || {};
                if (!effExplicit && !ep.explicit && (ep.progress || 0) > effProgress) {
                    effProgress = ep.progress; effStatus = ep.status || effStatus;
                }
                if (ep.explicit && !effExplicit && effProgress <= (ep.progress || 0)) {
                    /* Queued explicit lowering stands: a later
                       advance mark at/below it must not resurrect
                       the episodes the user just unwatched. Only
                       re-watching ABOVE it supersedes. */
                    return existing;
                }
            }
        } catch (e) {}
        const item = {
            id: id, provider: provider, titleId: title.id,
            uid: scope.uid, pid: scope.pid,
            payload: {
                progress: effProgress, status: effStatus, explicit: effExplicit,
                eps: title.eps || 0, anilistId: title.anilistId || null,
                malId: title.malId || null, title: title.title || ''
            },
            attempts: attempts,
            nextAt: opts.due ? Date.now() : Date.now() + this._backoffMs(attempts),
            createdAt: Date.now(),
            lastError: reason || 'Sync failed'
        };
        await this._obPut(item);
        if (this._isFlushable(item)) {
            this._outboxIds.add(id);
            this._outboxCount = this._outboxIds.size;
            this._outboxReasons[provider] = { titleId: title.id, title: title.title || '', reason: item.lastError };
            this._scheduleOutboxTick();
        }
        this._renderSyncIndicator();
        return item;
    },

    /* Simkl Phase 3: rebuild the reason mirror from stored
       items — providers with nothing left lose their line,
       providers with items keep the latest one's reason. */
    _rebuildOutboxMirror(items) {
        const remaining = {};
        (items || []).forEach(x => { if (x && this._isFlushable(x)) remaining[x.provider] = x; });
        Object.keys(this._outboxReasons).forEach(p => { if (!remaining[p]) delete this._outboxReasons[p]; });
        Object.keys(remaining).forEach(p => {
            const x = remaining[p];
            this._outboxReasons[p] = { titleId: x.titleId, title: (x.payload && x.payload.title) || '', reason: x.lastError || (this._outboxReasons[p] && this._outboxReasons[p].reason) || 'Sync failed' };
        });
    },

    async _refreshOutboxMirror() {
        try {
            const items = await this._obAll();
            const mine = items.filter(x => x && x.id && this._isFlushable(x));
            this._outboxIds.clear();
            mine.forEach(x => this._outboxIds.add(x.id));
            this._outboxCount = mine.length;
            this._rebuildOutboxMirror(items);
            if (mine.length) this._scheduleOutboxTick(); else this._clearOutboxTick();
        } catch (e) {}
        this._renderSyncIndicator();
    },

    /* Disconnecting a tracker drops its queued pushes: without
       a token they could never succeed, and retrying them
       forever would pin the indicator at N pending. */
    async dropProviderOutbox(provider) {
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (item.provider === provider && this._isFlushable(item)) {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                }
            }
            this._outboxCount = this._outboxIds.size;
            /* Durable pending must not resurrect this provider
               on next boot: scrub it from the open scope's
               intents, clearing intents left with no providers. */
            const all = this._pendingAll();
            for (const k of Object.keys(all)) {
                const r = all[k];
                if (!r || !this._sameScope(this._rowScope(r), this._openScope)) continue;
                if (Array.isArray(r.providers) && r.providers.includes(provider)) {
                    r.providers = r.providers.filter(x => x !== provider);
                    if (r.providers.length) this._pendingPut(k, r);
                    else { delete all[k]; this._pendingDel(k); }
                }
            }
        } catch (e) {}
        delete this._outboxReasons[provider];
        this._renderSyncIndicator();
    },

    /* Profile delete: drop only that account+profile's queued
       pushes and pending intents. Legacy unscoped rows and the
       same pid under another account are left alone. */
    async dropProfileOutbox(pid) {
        if (!pid) return;
        const uid = this._scope().uid;
        try {
            const items = await this._obAll();
            for (const item of items) {
                if (item && item.pid === pid && item.uid === uid) {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                }
            }
            const all = this._pendingAll();
            Object.keys(all).forEach(k => {
                const r = all[k];
                if (r && r.pid === pid && r.uid === uid) { delete all[k]; this._pendingDel(k); }
            });
            await this._refreshOutboxMirror();
        } catch (e) {}
        this._renderSyncIndicator();
    },

    /* One outbox attempt. Returns true (confirmed — delete it),
       'drop' (unprocessable — delete it rather than retrying
       forever), or false (failed — back off and keep it). Every
       response is checked; nothing is assumed from a sent
       request. The AniList mutation response updates the local
       entry: the server's numbers are authoritative. */
    async _pushOutboxItem(item) {
        /* Defence in depth: flush filters, and the push itself
           refuses anything not owned by the open scope. Conns
           are read by the item's pid, never "whoever is active
           now", and token refresh saves back to that pid. */
        if (!this._isFlushable(item)) return false;
        const p = item.payload || {};
        /* Never-regress gate at flush time too: a queued advance
           item may be stale by the time it retries (tracker moved
           ahead on another device). Legacy items without the
           explicit flag are advance mode. Skip = confirmed
           no-op (delete); hold = keep retrying until the list
           loads, never blind-push. */
        const gateTitle = { id: item.titleId, eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null, title: p.title || '' };
        const known = await this._knownEntryAsync(item.provider, gateTitle, item.pid);
        const decision = this._funnelDecision(item.provider, gateTitle, p.progress || 0, known, !!p.explicit);
        if (decision.action === 'skip') return true;
        if (decision.action === 'hold') { item.lastError = 'Tracker list not loaded yet — held to avoid regressing ' + item.provider; return false; }
        try {
            if (item.provider === 'AniList') {
                const conn = Storage.getAnilistConn(item.pid);
                if (!conn || !conn.accessToken || !p.anilistId) return false;
                const token = await App.anilistAccessToken(item.pid);
                if (!token) return false;
                const res = await AniList.saveProgress(token, p.anilistId, decision.progress, decision.status || p.status || 'CURRENT');
                const saved = res && res.SaveMediaListEntry;
                if (saved && typeof saved.progress === 'number' && this._isFlushable(item)) {
                    this._updateCachedEntries({ id: item.titleId, anilistId: p.anilistId, malId: p.malId }, saved.progress, saved.status || null, 'AniList');
                    if (App.currentScreen === 'screen-library') App.renderLibrary();
                }
                return true;
            }
            if (item.provider === 'Simkl') {
                const conn = Storage.getSimklConn(item.pid);
                if (!conn || !conn.accessToken) return false;
                const t = { id: item.titleId, title: p.title || '', eps: p.eps || 0, anilistId: p.anilistId || null, malId: p.malId || null };
                /* Phase 7: same status-in-the-call rule as the
                   live funnel (stored AniList enum, or derived
                   from progress/total when an old item lacks it). */
                const skStatus = decision.status || p.status || ((p.eps && p.progress >= p.eps) ? 'COMPLETED' : 'CURRENT');
                if (decision.removeFrom) {
                    await App._simklCall(conn, tok => Trackers.simklRemoveProgress(conn.clientId, tok, t, decision.removeFrom, decision.removeTo), item.pid);
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, 0, skStatus), item.pid);
                } else {
                    await App._simklCall(conn, tok => Trackers.simklSaveProgress(conn.clientId, tok, t, decision.progress, skStatus), item.pid);
                }
                return true;
            }
            if (item.provider === 'MyAnimeList') {
                const conn = Storage.getMalConn(item.pid);
                if (!conn || !conn.accessToken || !p.malId) return false;
                const malStatusMap = { CURRENT: 'watching', COMPLETED: 'completed', PLANNING: 'plan_to_watch', PAUSED: 'on_hold', DROPPED: 'dropped', REPEATING: 'watching' };
                const malStatus = malStatusMap[decision.status] || ((p.status === 'COMPLETED') ? 'completed' : 'watching');
                const body = { access_token: conn.accessToken, anime_id: p.malId, status: malStatus, num_watched_episodes: decision.progress };
                let r = await App._malRelayPost('/mal/update', body);
                if (!r.ok && r.status === 401) {
                    const fresh = await App._malRefreshAccess(conn, item.pid);
                    if (fresh) r = await App._malRelayPost('/mal/update', { ...body, access_token: fresh });
                }
                return !!r.ok;
            }
            return 'drop';
        } catch (e) {
            item.lastError = (e && e.message) || 'push failed';
            return false;
        }
    },

    /* The worker. One flight at a time; a call during a flight
       queues one more run after it. force (tap-to-retry)
       attempts everything, even items inside backoff. */
    async flushOutbox(force) {
        if (this._wiping) return false;
        /* No profile open (boot/picker/gate) = no flush, ever.
           Rows wait in storage until their scope opens. */
        if (!this._openScope || !this._sameScope(this._openScope, this._scope())) return false;
        if (this._flushing) { this._flushQueued = true; return false; }
        const effForce = !!force || this._forceNextFlush;
        this._forceNextFlush = false;
        const gen = this._scopeGen;
        const scope = this._openScope;
        const fenced = () => gen !== this._scopeGen || !this._sameScope(this._openScope, scope);
        this._flushing = true;
        this._outboxSyncing = true;
        this._renderSyncIndicator();
        try {
            const items = await this._obAll();
            const now = Date.now();
            const deletedTitles = [];
            for (const item of items) {
                /* Only the open scope's rows: other profiles',
                   other accounts' and legacy unscoped rows are
                   skipped untouched (no attempt, no backoff). */
                if (!this._isFlushable(item)) continue;
                if (!effForce && item.nextAt && item.nextAt > now) continue;
                if (fenced()) break;
                let ok = false, failErr = null;
                try { ok = await this._pushOutboxItem(item); } catch (e) { ok = false; failErr = e; }
                /* Scope switched mid-flight: the request itself
                   used the item's own profile conn, but its
                   result must not delete/update rows or pending
                   under the new scope. Leave the item; it retries
                   (idempotently) when its scope reopens. */
                if (fenced()) { this._flushQueued = true; break; }
                if (ok === true || ok === 'drop') {
                    await this._obDel(item.id);
                    this._outboxIds.delete(item.id);
                    deletedTitles.push(item.titleId);
                } else {
                    item.attempts = (item.attempts || 0) + 1;
                    item.nextAt = Date.now() + this._backoffMs(item.attempts);
                    /* Simkl Phase 3: a retry failure refreshes
                       the stored reason (a 403 that became a
                       401 must not keep showing the old text). */
                    item.lastError = (failErr && failErr.message) || item.lastError || 'Sync failed';
                    await this._obPut(item);
                    this._outboxIds.add(item.id);
                }
            }
            if (!fenced()) {
                const rest = await this._obAll();
                const mine = rest.filter(x => x && x.id && this._isFlushable(x));
                this._outboxIds.clear();
                mine.forEach(x => this._outboxIds.add(x.id));
                this._outboxCount = mine.length;
                this._rebuildOutboxMirror(rest);
                deletedTitles.forEach(tid => {
                    if (!mine.some(x => x.titleId === tid)) this._clearPending(tid, scope);
                });
            }
        } catch (e) {
            /* The worker never throws: a storage hiccup just
               means this round did nothing; the timer retries. */
        } finally {
            this._flushing = false;
            this._outboxSyncing = false;
            this._renderSyncIndicator();
            if (this._outboxCount > 0) this._scheduleOutboxTick();
            else this._clearOutboxTick();
            if (this._flushQueued) {
                this._flushQueued = false;
                this.flushOutbox(false);
            }
        }
        return true;
    },

    /* Tap-to-retry: the next flush attempts everything, even
       items still inside their backoff window. Returns the
       flush promise so the editor can re-render after it. */
    retryOutbox() {
        this._forceNextFlush = true;
        return this.flushOutbox(false);
    },

    _scheduleOutboxTick() {
        this._clearOutboxTick();
        this._outboxTimer = setTimeout(() => { this.flushOutbox(false); }, 30000);
    },
    _clearOutboxTick() {
        if (this._outboxTimer) { clearTimeout(this._outboxTimer); this._outboxTimer = 0; }
    },

    /* Library header indicator: synced / syncing / N pending. */
    /* Simkl Phase 3: per-provider status — the count button
       stays, but each failed provider now names its reason
       underneath instead of a bare "pending". */
    syncIndicatorHTML() {
        if (this._outboxSyncing) return `<span class="text-secondary">Syncing…</span>`;
        const n = this._outboxCount || 0;
        if (n > 0) {
            const lines = Object.keys(this._outboxReasons || {}).map(p => {
                const r = this._outboxReasons[p];
                return `<div class="text-secondary">${App._escEp(p)} — ${App._escEp((r.reason || 'Sync failed').slice(0, 120))}</div>`;
            }).join('');
            return `<button class="btn-secondary" onclick="Tracker.retryOutbox()">${n} pending — tap to retry</button>${lines}`;
        }
        return `<span class="text-secondary">✓ Synced</span>`;
    },
    _renderSyncIndicator() {
        if (App.currentScreen === 'screen-library') App.renderLibrary();
    },

    /* Started once from App.init: loads the persisted queue,
       wires the triggers, and immediately flushes what's due
       (marks from a previous session that never landed). */
    async startOutboxWorker() {
        /* Boot: restore durable pending intent (converting
           unfinished pushes to scoped outbox rows) and load the
           mirror — but flush NOTHING until a profile opens
           (_scopeOpened kicks the first flush). Legacy rows
           stay quarantined in storage. */
        try { await this._restorePending(); } catch (e) {}
        try { await this._refreshOutboxMirror(); } catch (e) {}
        if (!this._outboxListeners) {
            this._outboxListeners = true;
            try {
                window.addEventListener('online', () => { this.flushOutbox(false); });
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') this.flushOutbox(false);
                });
            } catch (e) {}
        }
        this._renderSyncIndicator();
    }
};

window.addEventListener('DOMContentLoaded', () => App.init());
