// App feature module — loaded in index.html order.
Object.assign(App, {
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

});
