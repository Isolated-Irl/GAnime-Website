// App feature module — loaded in index.html order.
Object.assign(App, {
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
            const returnedState = params.get('state') || '';
            if (!savedState || !returnedState || savedState.state !== returnedState ||
                (savedState.exp && savedState.exp < Date.now()) ||
                (savedState.pid && savedState.pid !== Storage.getActiveProfileId())) {
                this._showOAuthStateError('AniList');
                return;
            }
            const user = await AniList.viewer(token);
            const pid = Storage.getActiveProfileId();
            const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('AniList', pid) : { accountId: '', username: '' };
            Storage.saveAnilistConn({
                clientId: (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || '',
                accessToken: token,
                expiresAt: Date.now() + 365 * 86400 * 1000,
                user
            }, pid);
            try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('AniList', { accountId: user && user.id != null ? String(user.id) : '', username: (user && user.name) || '' }, prevAcct, pid); } catch (e) {}
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.fetchTrackingLists(true);
            /* Late landing: if the shell already launched (slow
               viewer fetch), return to where the user left; if
               boot is still ahead, the boot block lands them
               once the shell exists. */
            if (this.shellLaunched) this._landAfterOAuth(); else this._pendingOAuthLanding = true;
        } catch (e) { /* a bad hash token just means: use the paste flow */ }
    },

    _OAUTH_PROD_ORIGIN: 'https://ganime.pages.dev',

    _canUseBrowserOAuth() {
        if (typeof window === 'undefined' || !window.location) return false;
        return window.location.origin === this._OAUTH_PROD_ORIGIN;
    },

    _showOAuthOriginError() {
        const msg = 'Browser OAuth only completes on https://ganime.pages.dev. Open https://ganime.pages.dev in this browser to connect a tracker.';
        try {
            if (typeof this.openModal === 'function') {
                this.openModal(`<h3 class="modal-title">Open GAnime on ganime.pages.dev</h3><p class="text-secondary">${this.esc(msg)}</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
                return;
            }
        } catch (e) {}
        try { if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg, 'warn'); } catch (e) {}
    },

    _showOAuthStateError(providerName) {
        const msg = 'Login session expired or opened in a different tab — retry in the same tab.';
        try {
            if (typeof this.openModal === 'function') {
                this.openModal(`<h3 class="modal-title">${this.esc(providerName)} login could not be verified</h3><p class="text-secondary">${this.esc(msg)}</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
                return;
            }
        } catch (e) {}
        try { if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg, 'warn'); } catch (e) {}
    },

    /* Connect AniList, one click: the client ID is baked into
       Config, so no form ever appears. On https://ganime.pages.dev
       the browser redirects to AniList and returns via /app-oauth.
       On file:// the approval tab opens and a small paste box finishes it. */
    connectAnilistOneClick() {
        const cid = (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || (Storage.getAnilistConn() || {}).clientId || '';
        if (!cid) { this.openAnilistConnect(); return; }
        if (window.location.protocol !== 'file:') {
            if (!this._canUseBrowserOAuth()) { this._showOAuthOriginError(); return; }
            /* Phase 5.13: web_-prefixed state nonce stops login CSRF
               and tells /app-oauth to bounce back to the web app. */
            const state = 'web_' + this._randomOAuthString(32);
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
       Pinned to https://ganime.pages.dev/app-oauth?provider=<provider>
       so both web and native app share one registered redirect URI.
       NEVER derive this from window.location.origin. */
    _oauthRedirect(provider) {
        return this._OAUTH_PROD_ORIGIN + '/app-oauth?provider=' + provider;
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
        if (!this._canUseBrowserOAuth()) { this._showOAuthOriginError(); return; }
        const state = 'web_' + this._randomOAuthString(32);
        const verifier = this._randomOAuthString(128);
        const challenge = await this._pkceS256Challenge(verifier);
        if (!challenge) { this.openSimklConnect(); return; }
        try {
            window.sessionStorage.setItem('ganime_oauth_simkl', JSON.stringify({ state, verifier, pid: Storage.getActiveProfileId(), exp: Date.now() + 30 * 60 * 1000 }));
        } catch (e) {
            this._showOAuthStateError('Simkl');
            return;
        }
        this._stashOAuthReturn();
        window.location.href = this._simklAuthorizeUrl(cid, this._oauthRedirect('simkl'), state, challenge);
    },

    connectMalOneClick() {
        const cid = (Config.OAUTH && Config.OAUTH.MAL_CLIENT_ID) || (Storage.getMalConn() || {}).clientId || '';
        if (!cid) { this.openMalConnect(); return; }
        if (window.location.protocol === 'file:') { this.openMalConnect(); return; }
        if (!this._canUseBrowserOAuth()) { this._showOAuthOriginError(); return; }
        const state = 'web_' + this._randomOAuthString(32);
        const verifier = this._randomOAuthString(128);
        try {
            window.sessionStorage.setItem('ganime_oauth_mal', JSON.stringify({ state, verifier, pid: Storage.getActiveProfileId(), exp: Date.now() + 30 * 60 * 1000 }));
        } catch (e) {
            this._showOAuthStateError('MyAnimeList');
            return;
        }
        this._stashOAuthReturn();
        window.location.href = this._malAuthorizeUrl(cid, this._oauthRedirect('mal'), verifier, state);
    },

    _normalizeSimklToken(data, prev) {
        const base = prev || {};
        const d = data || {};
        const expiresIn = Number(d.expires_in) || 0;
        const expiresAt = expiresIn > 0 ? Date.now() + expiresIn * 1000 : (Number(d.expiresAt) || Number(base.expiresAt) || 0);
        return {
            accessToken: d.access_token || base.accessToken || '',
            refreshToken: d.refresh_token || base.refreshToken || '',
            expiresAt,
            scope: (d.scope != null && d.scope !== '') ? String(d.scope) : String(base.scope || '')
        };
    },

    _warnSimklReadOnlyScope(scope) {
        if (this._simklHasWriteScope(scope)) return;
        try {
            if (typeof this.openModal === 'function') {
                this.openModal(`<h3 class="modal-title">Simkl connected read-only</h3><p class="text-secondary">Simkl did not grant write scope (media:write). Disconnect and reconnect to enable progress sync.</p><button class="btn-secondary" onclick="App.closeModal()">Close</button>`);
            }
        } catch (e2) { /* boot too early for a modal: scope is still stored */ }
    },

    async _finishOAuthCodeFlow(provider, code, state) {
        const stored = (window.sessionStorage && window.sessionStorage.getItem('ganime_oauth_' + provider)) || '';
        let saved = null;
        try { saved = stored ? JSON.parse(stored) : null; } catch (e) { saved = null; }
        try { if (window.sessionStorage) window.sessionStorage.removeItem('ganime_oauth_' + provider); } catch (e) {}
        if (!saved || !state || saved.state !== state || (saved.exp && saved.exp < Date.now()) || (saved.pid && saved.pid !== Storage.getActiveProfileId())) {
            this._showOAuthStateError(provider === 'simkl' ? 'Simkl' : 'MyAnimeList');
            return;
        }
        const relay = (Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
        const redirectUri = this._oauthRedirect(provider);
        if (!relay) return;
        try {
            let simklScope = '';
            const pid = Storage.getActiveProfileId();
            if (provider === 'simkl') {
                const cid = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || '';
                const verifier = saved.verifier || '';
                const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('Simkl', pid) : { accountId: '', username: '' };
                const res = await fetch(relay + '/exchange/simkl', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }) });
                const data = await res.json();
                if (!res.ok || !data.access_token) throw new Error((data && (data.error_description || data.error)) || 'Simkl exchange failed');
                const user = await Trackers.simklViewer(cid, data.access_token);
                const tok = this._normalizeSimklToken(data, null);
                simklScope = tok.scope;
                Storage.saveSimklConn({ clientId: cid, accessToken: tok.accessToken, refreshToken: tok.refreshToken, expiresAt: tok.expiresAt, scope: tok.scope, user, needsReconnect: false }, pid);
                try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('Simkl', { accountId: user && user.id != null ? String(user.id) : '', username: (user && user.name) || '' }, prevAcct, pid); } catch (e) {}
            } else {
                const cid = (Config.OAUTH && Config.OAUTH.MAL_CLIENT_ID) || '';
                const verifier = saved.verifier || '';
                const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('MyAnimeList', pid) : { accountId: '', username: '' };
                const res = await fetch(relay + '/exchange/mal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }) });
                const data = await res.json();
                if (!res.ok || !data.access_token) throw new Error((data && (data.error || data.message)) || 'MAL exchange failed');
                const me = await this._malRelayPost('/mal/me', { access_token: data.access_token });
                const malUser = (me.ok && me.data && me.data.name)
                    ? { id: me.data.id || '', name: me.data.name, avatar: me.data.picture || '' }
                    : null;
                Storage.saveMalConn({ clientId: cid, accessToken: data.access_token, refreshToken: data.refresh_token || '', expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0, user: malUser }, pid);
                try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('MyAnimeList', { accountId: malUser && malUser.id != null ? String(malUser.id) : '', username: (malUser && malUser.name) || '' }, prevAcct, pid); } catch (e) {}
            }
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.fetchTrackingLists(true);
            if (this.shellLaunched) this._landAfterOAuth(); else this._pendingOAuthLanding = true;
            if (provider === 'simkl') this._warnSimklReadOnlyScope(simklScope);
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
            const pid = Storage.getActiveProfileId();
            const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('AniList', pid) : { accountId: '', username: '' };
            Storage.saveAnilistConn({
                clientId,
                accessToken,
                expiresAt: Date.now() + 365 * 86400 * 1000,
                user
            }, pid);
            try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('AniList', { accountId: user && user.id != null ? String(user.id) : '', username: (user && user.name) || '' }, prevAcct, pid); } catch (e) {}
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
        const pid = Storage.getActiveProfileId();
        const conn = Storage.getAnilistConn(pid) || {};
        const baked = (Config.OAUTH && Config.OAUTH.ANILIST_CLIENT_ID) || '';
        const customClientId = (conn.clientId && conn.clientId !== baked) ? conn.clientId : '';
        if (Storage.disconnectTracker) Storage.disconnectTracker('AniList', pid, customClientId);
        else Storage.saveAnilistConn(null, pid);
        try { Tracker.dropProviderOutbox('AniList'); } catch (e) {}
        try { if (Tracker.clearProviderState) Tracker.clearProviderState('AniList', pid); } catch (e) {}
        this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
        if (this.settingsPage === 'tracking') this.renderSettings();
    },

    /* ---------- Simkl (legacy PIN/device flow) ---------- */
    openSimklConnect() {
        const conn = Storage.getSimklConn() || {};
        const baked = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || '';
        const customId = (conn.clientId && conn.clientId !== baked) ? conn.clientId : '';
        this.openModal(`
            <h3 class="modal-title">Connect Simkl (Legacy PIN Flow)</h3>
            <p class="text-secondary"><b>Note:</b> The default browser Simkl Client ID cannot use <code>/oauth/pin</code> or <code>/oauth2/device</code>. Use one-tap browser OAuth on <b>https://ganime.pages.dev</b>, or enter a <b>separate device-flow Client ID</b> below.</p>
            <input id="skClientId" class="app-input" placeholder="Device-flow Simkl Client ID" value="${this.esc(customId)}">
            <p class="text-secondary" style="margin-top:12px">Get a PIN, then type it on the Simkl page that opens:</p>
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
        const baked = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || '';
        if (!clientId) { this._skError('Enter a separate device-flow Simkl Client ID first.'); return; }
        if (baked && clientId === baked) { this._skError('The default browser Client ID cannot use /oauth/pin. Enter a separate device-flow Client ID or use one-tap OAuth on https://ganime.pages.dev.'); return; }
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

    /* After the PIN is shown, poll Simkl until approved. */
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
                const rawTok = Trackers.simklCheckPinFull ? await Trackers.simklCheckPinFull(clientId, userCode) : await Trackers.simklCheckPin(clientId, userCode);
                if (!rawTok) return;
                const tokData = typeof rawTok === 'string' ? { access_token: rawTok } : rawTok;
                this.simklStopAutoPoll();
                const pid = Storage.getActiveProfileId();
                const prev = Storage.getSimklConn(pid) || {};
                const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('Simkl', pid) : { accountId: '', username: '' };
                const user = await Trackers.simklViewer(clientId, tokData.access_token);
                const tok = this._normalizeSimklToken(tokData, prev);
                Storage.saveSimklConn({ clientId, accessToken: tok.accessToken, refreshToken: tok.refreshToken, expiresAt: tok.expiresAt, scope: tok.scope, user, needsReconnect: false }, pid);
                try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('Simkl', { accountId: user && user.id != null ? String(user.id) : '', username: (user && user.name) || '' }, prevAcct, pid); } catch (e) {}
                this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
                this.closeModal();
                if (this.settingsPage === 'tracking') this.renderSettings();
                if (tok.scope) this._warnSimklReadOnlyScope(tok.scope);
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
            const rawTok = Trackers.simklCheckPinFull ? await Trackers.simklCheckPinFull(clientId, userCode) : await Trackers.simklCheckPin(clientId, userCode);
            if (!rawTok) { this._skError('Not approved yet — approve the PIN on Simkl, then click Complete Connection again.'); return; }
            const tokData = typeof rawTok === 'string' ? { access_token: rawTok } : rawTok;
            const pid = Storage.getActiveProfileId();
            const prev = Storage.getSimklConn(pid) || {};
            const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('Simkl', pid) : { accountId: '', username: '' };
            const user = await Trackers.simklViewer(clientId, tokData.access_token);
            const tok = this._normalizeSimklToken(tokData, prev);
            Storage.saveSimklConn({ clientId, accessToken: tok.accessToken, refreshToken: tok.refreshToken, expiresAt: tok.expiresAt, scope: tok.scope, user, needsReconnect: false }, pid);
            try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('Simkl', { accountId: user && user.id != null ? String(user.id) : '', username: (user && user.name) || '' }, prevAcct, pid); } catch (e) {}
            this.trackingLists = null; this.trackingListsAt = 0; this.trackingError = ''; this.trackingCache = {};
            this.closeModal();
            if (this.settingsPage === 'tracking') this.renderSettings();
            if (tok.scope) this._warnSimklReadOnlyScope(tok.scope);
            this.fetchTrackingLists(true).then(() => {
                if (this.currentScreen === 'screen-home') this.renderContinueWatching();
                if (this.currentScreen === 'screen-library') this.renderLibrary();
            });
        } catch (e) {
            this._skError(e.message || 'Simkl connection failed.');
        }
    },

    simklDisconnect() {
        const pid = Storage.getActiveProfileId();
        const conn = Storage.getSimklConn(pid) || {};
        const baked = (Config.OAUTH && Config.OAUTH.SIMKL_CLIENT_ID) || '';
        const customClientId = (conn.clientId && conn.clientId !== baked) ? conn.clientId : '';
        if (Storage.disconnectTracker) Storage.disconnectTracker('Simkl', pid, customClientId);
        else Storage.saveSimklConn(null, pid);
        try { Tracker.dropProviderOutbox('Simkl'); } catch (e) {}
        try { if (Tracker.clearProviderState) Tracker.clearProviderState('Simkl', pid); } catch (e) {}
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
            const pid = Storage.getActiveProfileId();
            const prev = Storage.getMalConn(pid) || {};
            const prevAcct = Storage.getTrackerAccount ? Storage.getTrackerAccount('MyAnimeList', pid) : { accountId: '', username: '' };
            const malUser = { id: username, name: username, avatar: '' };
            Storage.saveMalConn({ ...prev, clientId, user: malUser, hasList: true }, pid);
            try { if (typeof Tracker !== 'undefined' && Tracker.onProviderConnected) Tracker.onProviderConnected('MyAnimeList', { accountId: username, username }, prevAcct, pid); } catch (e) {}
            if (typeof TrackStore !== 'undefined') {
                try { await TrackStore.putList('MyAnimeList', pid, listsCache); } catch (e) {}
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
        const pid = Storage.getActiveProfileId();
        const conn = Storage.getMalConn(pid) || {};
        const baked = (Config.OAUTH && Config.OAUTH.MAL_CLIENT_ID) || '';
        const customClientId = (conn.clientId && conn.clientId !== baked) ? conn.clientId : '';
        if (Storage.disconnectTracker) Storage.disconnectTracker('MyAnimeList', pid, customClientId);
        else Storage.saveMalConn(null, pid);
        try { if (typeof TrackStore !== 'undefined') TrackStore.deleteList('MyAnimeList', pid).catch(() => {}); } catch (e) {}
        try { Tracker.dropProviderOutbox('MyAnimeList'); } catch (e) {}
        try { if (Tracker.clearProviderState) Tracker.clearProviderState('MyAnimeList', pid); } catch (e) {}
        this.trackingLists = null; this.trackingListsAt = 0; this.trackingCache = {};
        if (this.settingsPage === 'tracking') this.renderSettings();
    },

});
