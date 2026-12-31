// Auth UI state and Firebase account actions. Cloud routing remains unchanged.
Object.assign(App, {
    _authMode: 'signin',
    _authPending: false,
    _authEl(id) { return document.getElementById(id); },
    _clearAuthPassword() {
        const pw = this._authEl('authPassword');
        if (pw) { pw.value = ''; pw.type = 'password'; }
        const reveal = this._authEl('authReveal');
        if (reveal) { reveal.setAttribute('aria-label', 'Show password'); reveal.setAttribute('aria-pressed', 'false'); }
    },
    toggleAuthPassword() {
        if (this._authPending) return;
        const pw = this._authEl('authPassword'), reveal = this._authEl('authReveal');
        const visible = pw.type === 'password';
        pw.type = visible ? 'text' : 'password';
        reveal.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
        reveal.setAttribute('aria-pressed', String(visible));
    },
    _authFeedback(state = '') {
        const form = this._authEl('authForm');
        if (state) form.setAttribute('data-feedback', state);
        else form.removeAttribute('data-feedback');
    },
    _authAnimateMode() {
        const gate = this._authEl('authGateScreen');
        if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (gate.classList.contains('hidden')) return;
        const targets = gate.querySelectorAll('.auth-heading,.auth-field,.auth-switch,#authGuestArea');
        for (const el of targets) {
            if (el.hidden || !el.animate) continue;
            el.getAnimations?.().forEach(a => a.cancel());
            el.animate([{opacity:0,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
    },
    _authMessage(message = '', success = false) {
        const el = this._authEl('authMessage');
        el.textContent = message; el.hidden = !message;
        el.classList.toggle('is-success', success);
        this._authFeedback(message ? (success ? 'success' : 'error') : '');
    },
    /* Entry-form presentation: preserve native constraints, expose errors
       in the page, and stop invalid requests before contacting Firebase. */
    _authFieldError(field, message = '') {
        const isEmail = field === 'email';
        const input = this._authEl(isEmail ? 'authEmail' : 'authPassword');
        const error = this._authEl(isEmail ? 'authEmailError' : 'authPasswordError');
        if (message) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
        error.textContent = message;
        error.hidden = !message;
    },
    _authFieldProblem(field) {
        const isEmail = field === 'email';
        const input = this._authEl(isEmail ? 'authEmail' : 'authPassword');
        if (input.disabled) return '';
        const value = isEmail ? input.value.trim() : input.value;
        if (!value) return isEmail ? 'Enter your email address.' : 'Enter your password.';
        if (isEmail && !input.validity.valid) return 'Enter a valid email address.';
        if (!isEmail && this._authMode === 'signup' && value.length < 6) return 'Use at least 6 characters.';
        if (!input.validity.valid) return isEmail ? 'Enter a valid email address.' : 'Check your password.';
        return '';
    },
    _authFieldEdited(field) {
        const input = this._authEl(field === 'email' ? 'authEmail' : 'authPassword');
        if (input.getAttribute('aria-invalid') === 'true') this._authFieldError(field, this._authFieldProblem(field));
        const form = this._authEl('authForm');
        if (['credentials','error','success'].includes(form.getAttribute('data-feedback'))) {
            this._authMessage();
            this._authEl('authSubmit').textContent = this._authMode === 'reset' ? 'Send reset link' : this._authMode === 'signup' ? 'Create account' : 'Sign in';
        } else if (form.getAttribute('data-feedback') === 'invalid' &&
            !['authEmail','authPassword'].some(id => this._authEl(id).getAttribute('aria-invalid') === 'true')) this._authFeedback();
    },
    _authValidate() {
        const email = this._authFieldProblem('email');
        const password = this._authMode === 'reset' ? '' : this._authFieldProblem('password');
        this._authFieldError('email', email);
        this._authFieldError('password', password);
        if (email || password) {
            this._authFeedback('invalid');
            this._authEl(email ? 'authEmail' : 'authPassword').focus();
            return false;
        }
        return true;
    },
    setAuthMode(mode = 'signin', focus = true) {
        if (this._authPending || !['signin','signup','reset'].includes(mode)) return;
        this._authMode = mode;
        const signup = mode === 'signup', reset = mode === 'reset';
        this._clearAuthPassword(); this._authMessage();
        this._authFieldError('email'); this._authFieldError('password');
        this._authEl('authEyebrow').textContent = reset ? 'ACCOUNT RECOVERY' : signup ? 'MAKE IT YOURS' : 'YOUR ANIME SPACE';
        this._authEl('authHeading').textContent = reset ? 'Reset password' : signup ? 'Create your account' : 'Welcome back';
        this._authEl('authSubtitle').textContent = reset ? 'Enter your email to receive a reset link.' : signup ? 'Keep your library and progress together.' : 'Sign in to continue your anime journey.';
        const pw = this._authEl('authPassword');
        pw.required = !reset; pw.disabled = reset; pw.autocomplete = signup ? 'new-password' : 'current-password';
        if (signup) pw.minLength = 6; else pw.removeAttribute('minlength');
        this._authEl('authPasswordRow').hidden = reset;
        this._authEl('authPasswordHelp').hidden = !signup;
        this._authEl('authForgot').hidden = mode !== 'signin';
        this._authEl('authSubmit').textContent = reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in';
        this._authEl('authSwitchText').textContent = reset ? 'Remember your password?' : signup ? 'Already have an account?' : 'New to GAnime?';
        this._authEl('authSwitch').textContent = mode === 'signin' ? 'Create account' : 'Back to sign in';
        this._authEl('authGuestArea').hidden = reset;
        if (focus) { this._authEl('authHeading').setAttribute('tabindex', '-1'); this._authEl('authHeading').focus(); this._authAnimateMode(); }
    },
    _authBusy(busy) {
        this._authPending = busy;
        this._authEl('authForm').setAttribute('aria-busy', String(busy));
        for (const id of ['authEmail','authPassword','authReveal','authForgot','authSubmit','authSwitch','authGuest']) {
            this._authEl(id).disabled = busy || (id === 'authPassword' && this._authMode === 'reset');
        }
        const success = this._authEl('authForm').getAttribute('data-feedback') === 'success';
        this._authEl('authSubmit').textContent = success ? (this._authMode === 'reset' ? 'Request received' : this._authMode === 'signup' ? 'Account created' : 'Welcome back') :
            busy ? (this._authMode === 'reset' ? 'Sending…' : this._authMode === 'signup' ? 'Creating account…' : 'Signing in…') :
            this._authMode === 'reset' ? 'Send reset link' : this._authMode === 'signup' ? 'Create account' : 'Sign in';
    },
    _authError(err, mode) {
        const code = String(err && err.code || '');
        if (/TIMEOUT/.test(code) || err instanceof TypeError) return 'Could not connect. Check your connection and try again.';
        if (/TOO_MANY|QUOTA/.test(code)) return 'Too many requests. Please try again later.';
        if (/INVALID_LOGIN|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED/.test(code)) return 'Incorrect email or password. Please try again.';
        if (/EMAIL_EXISTS/.test(code)) return 'An account with this email already exists. Try signing in.';
        if (/WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET/.test(code)) return 'Choose a stronger password and try again.';
        if (/INVALID_EMAIL/.test(code)) return 'Enter a valid email address.';
        return mode === 'signup' ? 'Could not create your account. Please try again.' : 'Could not sign in. Please try again.';
    },
    async handleAuthSubmit(event) {
        if (event) event.preventDefault();
        if (this._authPending) return;
        const mode = this._authMode;
        this._authMessage();
        if (!this._authValidate()) return;
        const email = this._authEl('authEmail').value.trim(), password = this._authEl('authPassword').value;
        this._authMessage();
        if (typeof FirebaseAuth === 'undefined' || !FirebaseAuth.isConfigured()) {
            this._authMessage('Account services are currently unavailable. You can still use guest mode.'); return;
        }
        this._authBusy(true);
        try {
            if (mode === 'reset') {
                const message = 'If an account exists for that email, a reset link will be sent.';
                try { await FirebaseAuth.sendPasswordReset(email); this._authMessage(message, true); }
                catch (err) {
                    if (/EMAIL_NOT_FOUND|USER_DISABLED/.test(String(err && err.code || ''))) this._authMessage(message, true);
                    else this._authMessage('Could not request a reset link. Please try again later.');
                }
                return;
            }
            const session = mode === 'signup' ? await FirebaseAuth.signUp(email, password) : await FirebaseAuth.signIn(email, password);
            this._clearAuthPassword();
            if (Storage.saveAuthState(session) === false) {
                this._authMessage('Could not save your session. Check device storage and try again.');
                return;
            }
            // Show confirmation while the existing cloud pull runs; never delay routing for animation.
            this._authFeedback('success');
            this._authEl('authSubmit').textContent = mode === 'signup' ? 'Account created' : 'Welcome back';
            await this._pullThenRoute();
        } catch (err) {
            this._authMessage(this._authError(err, mode));
            if (mode === 'signin' && /INVALID_LOGIN|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED/.test(String(err && err.code || ''))) this._authFeedback('credentials');
        }
        finally { this._authBusy(false); }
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

    enterGuestMode() {
        if (this._authPending) return;
        this._clearAuthPassword();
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
