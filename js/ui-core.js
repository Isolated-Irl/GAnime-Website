// ============================================================
// GAnime — ui-core.js (Phases 1 & 5)
// Reusable core UI & resilience helpers:
//   - Structured Logger (debug mode aware)
//   - WCAG luminance contrast calculator (--on-accent)
//   - Styled Toast notifications (replaces alert())
//   - Styled Confirm & Copy modals (replaces confirm()/prompt())
//   - Offline/Online status banner
//   - PWA install prompt + iOS/iPadOS Add to Home Screen tip
//   - Service worker update prompt
//   - Export / Import JSON backup
//   - History / Back-button (popstate) modal & player guard
//   - Dynamic artwork dominant color extractor (CORS-safe)
//   - Diagnostics summary builder
// ============================================================
const UI = {
    _toastTimer: null,
    _deferredInstall: null,
    _backHandlers: [],
    _colorCache: new Map(),

    /* ---------- Structured Logger ---------- */
    log: {
        _debug() {
            try { return localStorage.getItem('ganime_debug_logs') === '1'; } catch (e) { return false; }
        },
        info(...args) { if (this._debug()) console.info('[GAnime]', ...args); },
        warn(...args) { if (this._debug()) console.warn('[GAnime]', ...args); },
        error(...args) { console.error('[GAnime]', ...args); },
        setDebug(on) {
            try { localStorage.setItem('ganime_debug_logs', on ? '1' : '0'); } catch (e) {}
        }
    },

    /* ---------- Safe Escaping ---------- */
    esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /* ---------- WCAG Relative Luminance Contrast ---------- */
    hexLuminance(hex) {
        const h = String(hex || '').replace('#', '').trim();
        if (!/^[0-9a-f]{6}$/i.test(h)) return 0.5;
        const rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
        const lin = rgb.map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    },
    contrastRatio(a, b) {
        const la = this.hexLuminance(a);
        const lb = this.hexLuminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    },
    bestOnAccent(hex) {
        const dark = '#101418';
        const light = '#ffffff';
        return this.contrastRatio(hex, dark) >= this.contrastRatio(hex, light) ? dark : light;
    },

    /* ---------- Platform Detection ---------- */
    isIOS() {
        const ua = navigator.userAgent || '';
        return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    },
    isStandalone() {
        return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
            window.navigator.standalone === true;
    },

    /* ---------- Player / Fullscreen Portal Target ---------- */
    _modalPortalRoot() {
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        if (fs && fs.nodeType === 1) return fs;
        const ov = document.getElementById('playerOverlay');
        if (ov && !ov.classList.contains('hidden')) return ov;
        return document.body;
    },
    _syncPortals() {
        const target = this._modalPortalRoot();
        const root = document.getElementById('gaToastRoot');
        if (root && root.parentNode !== target) target.appendChild(root);
        const dlg = document.getElementById('gaDialogBackdrop');
        if (dlg && dlg.parentNode !== target) {
            dlg.classList.toggle('ga-in-player', target !== document.body);
            target.appendChild(dlg);
        }
    },
    closeActiveModal(result = false, immediate = false) {
        if (typeof this._activeModalClose === 'function') {
            this._activeModalClose(result, immediate);
            return true;
        }
        const prev = document.getElementById('gaDialogBackdrop');
        if (prev) { prev.remove(); return true; }
        return false;
    },

    /* ---------- Styled Toast Notifications ---------- */
    ensureToastRoot() {
        const target = this._modalPortalRoot();
        let root = document.getElementById('gaToastRoot');
        if (!root) {
            root = document.createElement('div');
            root.id = 'gaToastRoot';
            root.className = 'ga-toast-root';
            root.setAttribute('aria-live', 'polite');
            root.setAttribute('aria-atomic', 'false');
        }
        if (root.parentNode !== target) target.appendChild(root);
        return root;
    },

    toast(message, kind = 'info', opts = {}) {
        const root = this.ensureToastRoot();
        const el = document.createElement('div');
        el.className = `ga-toast ga-toast-${kind}`;
        el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
        const icon = kind === 'success' ? '✓' : kind === 'error' ? '!' : kind === 'warn' ? '⚠' : 'i';
        const actionBtn = (opts.actionLabel && typeof opts.onAction === 'function')
            ? `<button type="button" class="ga-toast-action">${this.esc(opts.actionLabel)}</button>` : '';
        el.innerHTML = `<span class="ga-toast-ic" aria-hidden="true">${icon}</span><span class="ga-toast-msg">${this.esc(message)}</span>${actionBtn}<button type="button" class="ga-toast-x" aria-label="Dismiss notification">×</button>`;
        const remove = () => {
            el.classList.remove('show');
            setTimeout(() => el.remove(), 220);
        };
        el.querySelector('.ga-toast-x').addEventListener('click', remove);
        if (actionBtn) {
            el.querySelector('.ga-toast-action').addEventListener('click', () => {
                try { opts.onAction(); } catch (e) { this.log.error(e); }
                remove();
            });
        }
        root.appendChild(el);
        // Keep max 4 toasts stacked cleanly
        while (root.children.length > 4) root.firstChild.remove();
        requestAnimationFrame(() => el.classList.add('show'));
        const dur = opts.duration != null ? opts.duration : (kind === 'error' ? 5200 : 3400);
        if (dur > 0) setTimeout(remove, dur);
        return el;
    },

    /* ---------- Styled Alert / Confirm / Copy Modals ---------- */
    _customModal(html, onClose) {
        if (typeof this._activeModalClose === 'function') this._activeModalClose(false, true);
        const prev = document.getElementById('gaDialogBackdrop');
        if (prev) prev.remove();
        const wrap = document.createElement('div');
        wrap.id = 'gaDialogBackdrop';
        wrap.className = 'ga-dialog-backdrop';
        wrap.setAttribute('role', 'dialog');
        wrap.setAttribute('aria-modal', 'true');
        wrap.innerHTML = `<div class="ga-dialog-card">${html}</div>`;
        let closed = false;
        const close = (result, immediate = false) => {
            if (closed) return;
            closed = true;
            if (this._activeModalClose === close) this._activeModalClose = null;
            document.removeEventListener('keydown', onKey, true);
            wrap.classList.remove('show');
            if (immediate) wrap.remove();
            else setTimeout(() => wrap.remove(), 180);
            if (typeof onClose === 'function') onClose(result);
        };
        const onKey = (ev) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation?.();
                close(false);
            }
        };
        wrap.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (ev.target === wrap) close(false);
        });
        this._activeModalClose = close;
        document.addEventListener('keydown', onKey, true);
        const target = this._modalPortalRoot();
        wrap.classList.toggle('ga-in-player', target !== document.body);
        target.appendChild(wrap);
        requestAnimationFrame(() => wrap.classList.add('show'));
        return { wrap, close };
    },

    confirm({ title = 'Are you sure?', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
        return new Promise((resolve) => {
            const { wrap, close } = this._customModal(`
                <h3 class="modal-title">${this.esc(title)}</h3>
                ${message ? `<p class="text-secondary ga-dialog-msg">${this.esc(message)}</p>` : ''}
                <div class="ga-dialog-actions">
                    <button type="button" class="btn-secondary ga-dlg-cancel">${this.esc(cancelText)}</button>
                    <button type="button" class="${danger ? 'btn-danger' : 'btn-primary'} ga-dlg-ok">${this.esc(confirmText)}</button>
                </div>`, resolve);
            const okBtn = wrap.querySelector('.ga-dlg-ok');
            const cancelBtn = wrap.querySelector('.ga-dlg-cancel');
            okBtn.addEventListener('click', () => close(true));
            cancelBtn.addEventListener('click', () => close(false));
            setTimeout(() => okBtn.focus(), 40);
        });
    },

    promptCopy(title, value) {
        const { wrap, close } = this._customModal(`
            <h3 class="modal-title">${this.esc(title || 'Copy link')}</h3>
            <input type="text" class="app-input ga-copy-input" value="${this.esc(value)}" readonly aria-label="${this.esc(title || 'Link')}">
            <div class="ga-dialog-actions">
                <button type="button" class="btn-secondary ga-dlg-close">Close</button>
                <button type="button" class="btn-primary ga-dlg-copy">Copy</button>
            </div>`);
        const inp = wrap.querySelector('.ga-copy-input');
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
        wrap.querySelector('.ga-dlg-copy').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(value);
                this.toast('Copied to clipboard', 'success');
                close();
            } catch (e) {
                inp.select();
                this.toast('Tap and hold to copy the selected link', 'info');
            }
        });
        setTimeout(() => inp.select(), 40);
    },

    /* ---------- Clipboard Helper ---------- */
    async copyText(text, label = 'Copied to clipboard') {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                this.toast(label, 'success');
                return true;
            }
        } catch (e) { this.log.warn('Clipboard API failed:', e); }
        this.promptCopy('Copy link', text);
        return false;
    },

    /* ---------- Offline / Online Status Banner ---------- */
    bindNetworkStatus() {
        let banner = document.getElementById('gaOfflineBanner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'gaOfflineBanner';
            banner.className = 'ga-offline-banner hidden';
            banner.setAttribute('role', 'status');
            banner.innerHTML = '<span>⚡ You are offline — showing cached library & calendar</span>';
            document.body.prepend(banner);
        }
        const update = () => {
            const off = navigator.onLine === false;
            banner.classList.toggle('hidden', !off);
            document.body.classList.toggle('is-offline', off);
        };
        window.addEventListener('online', () => {
            update();
            this.toast('Back online — syncing changes', 'success');
            if (typeof Tracker !== 'undefined' && Tracker.flushOutbox) Tracker.flushOutbox();
        });
        window.addEventListener('offline', () => {
            update();
            this.toast('You went offline. Changes stay queued locally.', 'warn');
        });
        update();
    },

    /* ---------- PWA Install + iPad/iOS Add to Home Screen ---------- */
    bindPwa() {
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            this._deferredInstall = e;
            this.renderInstallBanner();
        });
        window.addEventListener('appinstalled', () => {
            this._deferredInstall = null;
            this.toast('GAnime installed to your device!', 'success');
            const b = document.getElementById('gaInstallTip');
            if (b) b.remove();
        });
        // Show gentle one-time iPad/iOS tip when running in Safari browser
        if (this.isIOS() && !this.isStandalone()) {
            let dismissed = false;
            try { dismissed = localStorage.getItem('ganime_ios_a2hs_dismissed') === '1'; } catch (e) {}
            if (!dismissed) setTimeout(() => this.showIosInstallTip(), 8000);
        }
        // Listen for service worker updates
        if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
            navigator.serviceWorker.ready.then(reg => {
                reg.addEventListener('updatefound', () => {
                    const nw = reg.installing;
                    if (!nw) return;
                    nw.addEventListener('statechange', () => {
                        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                            this.toast('A new version of GAnime is ready.', 'info', {
                                duration: 0,
                                actionLabel: 'Reload',
                                onAction: () => location.reload()
                            });
                        }
                    });
                });
            }).catch(e => this.log.warn('SW ready:', e));
        }
    },

    renderInstallBanner() {
        if (!this._deferredInstall) return;
        const old = document.getElementById('gaInstallTip');
        if (old) old.remove();
        const bar = document.createElement('div');
        bar.id = 'gaInstallTip';
        bar.className = 'ga-install-tip';
        bar.innerHTML = `<span>Install GAnime for faster launch & fullscreen mode</span>
            <button type="button" class="btn-primary btn-xs" id="gaInstallGo">Install</button>
            <button type="button" class="ga-toast-x" id="gaInstallX" aria-label="Dismiss install tip">×</button>`;
        document.body.appendChild(bar);
        bar.querySelector('#gaInstallGo').addEventListener('click', () => this.promptInstall());
        bar.querySelector('#gaInstallX').addEventListener('click', () => bar.remove());
    },

    async promptInstall() {
        if (!this._deferredInstall) {
            if (this.isIOS() && !this.isStandalone()) {
                this.showIosInstallTip(true);
            } else {
                this.toast('Use your browser menu to install or add GAnime to your Home Screen.', 'info');
            }
            return;
        }
        this._deferredInstall.prompt();
        try { await this._deferredInstall.userChoice; } catch (e) {}
        this._deferredInstall = null;
        const bar = document.getElementById('gaInstallTip');
        if (bar) bar.remove();
    },

    showIosInstallTip(force = false) {
        if (!force && document.getElementById('gaInstallTip')) return;
        const old = document.getElementById('gaInstallTip');
        if (old) old.remove();
        const bar = document.createElement('div');
        bar.id = 'gaInstallTip';
        bar.className = 'ga-install-tip';
        bar.innerHTML = `<span>Tip for iPad / iPhone: tap <strong>Share</strong> → <strong>Add to Home Screen</strong> for fullscreen app mode.</span>
            <button type="button" class="ga-toast-x" id="gaInstallX" aria-label="Dismiss tip">×</button>`;
        document.body.appendChild(bar);
        bar.querySelector('#gaInstallX').addEventListener('click', () => {
            try { localStorage.setItem('ganime_ios_a2hs_dismissed', '1'); } catch (e) {}
            bar.remove();
        });
    },

    /* ---------- Global Error Guard ---------- */
    bindErrorGuards() {
        window.addEventListener('unhandledrejection', (ev) => {
            const msg = ev.reason && (ev.reason.message || String(ev.reason));
            this.log.warn('Unhandled promise rejection:', msg);
        });
        window.addEventListener('error', (ev) => {
            if (ev.message && /Script error/i.test(ev.message)) return;
            this.log.warn('Runtime error:', ev.message, ev.filename, ev.lineno);
        });
    },

    /* ---------- History / Back-button Support ---------- */
    bindBackSupport() {
        document.addEventListener('fullscreenchange', () => this._syncPortals());
        document.addEventListener('webkitfullscreenchange', () => this._syncPortals());
        window.addEventListener('popstate', () => {
            if (document.getElementById('gaDialogBackdrop')) { this.closeActiveModal(false, true); return; }
            const cmd = document.getElementById('gaCmdPalette');
            if (cmd && !cmd.classList.contains('hidden')) { cmd.classList.add('hidden'); return; }
            const player = document.getElementById('playerOverlay');
            if (player && !player.classList.contains('hidden') && typeof Player !== 'undefined') {
                if (Player._sourcesOpen) { Player.closeSources(); return; }
                if (Player._episodesOpen) { Player.closeEpisodes(); return; }
                Player.close();
                return;
            }
            const modalRoot = document.getElementById('modalRoot');
            if (modalRoot && modalRoot.children.length > 0 && typeof App !== 'undefined' && App.closeModal) {
                App.closeModal();
            }
        });
    },

    /* ---------- Export / Import JSON Backup ---------- */
    _backupScope() {
        return { owner: Storage._ownerSuffix(), ids: new Set(Storage.getProfiles().map(p => String(p.id || '')).filter(Boolean)) };
    },
    _backupAllowed(key, scope) {
        if (['ganime_ep_design', 'ganime_profiles_' + scope.owner, 'ganime_active_' + scope.owner,
            'ganime_deleted_' + scope.owner, 'ganime_sync_meta_' + scope.owner].includes(key)) return true;
        const m = /^ganime_(?:settings_ts|mylist_ts|settings|addons|watched|locallib|mylist|resume_web|cw_dismissed|unwatched)_(.+)$/.exec(key);
        return !!m && scope.ids.has(m[1]);
    },
    async exportBackup() {
        try {
            const scope = this._backupScope();
            const ok = await this.confirm({title: 'Export private backup?', message: 'This backup includes your current account’s profiles, history, settings and installed add-on URLs, which may contain private access keys. Keep the file private. Sign-in and tracker tokens are excluded.', confirmText: 'Export', cancelText: 'Cancel'});
            if (!ok || this._backupScope().owner !== scope.owner) return;
            const dump = {
                app: 'GAnime',
                version: (typeof Config !== 'undefined' && Config.APP_VERSION) || '0.2.0',
                exportedAt: new Date().toISOString(),
                owner: scope.owner,
                localStorage: {}
            };
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k || !this._backupAllowed(k, scope)) continue;
                dump.localStorage[k] = localStorage.getItem(k);
            }
            const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `ganime-backup-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            this.toast('Backup exported successfully', 'success');
        } catch (e) {
            this.log.error('Backup export failed:', e);
            this.toast('Failed to export backup: ' + (e.message || e), 'error');
        }
    },

    _validateBackupRecord(k, profileKey, value) {
        const isFiniteNum = v => typeof v === 'number' && Number.isFinite(v);
        if (k === profileKey) {
            return Array.isArray(value) && value.every(p => p && typeof p === 'object' && typeof p.id === 'string' && p.id.length > 0
                && (p.name === undefined || typeof p.name === 'string')
                && (p.avatarName === undefined || typeof p.avatarName === 'string')
                && (p.avatarUrl === undefined || typeof p.avatarUrl === 'string')
                && (p.isPrimary === undefined || typeof p.isPrimary === 'boolean')
                && (p.usePrimaryAddons === undefined || typeof p.usePrimaryAddons === 'boolean'));
        }
        if (k.startsWith('ganime_addons_')) {
            return Array.isArray(value) && value.every(a => a && typeof a === 'object'
                && ((typeof a.manifestUrl === 'string' && a.manifestUrl.length > 0) || (typeof a.id === 'string' && a.id.length > 0))
                && (a.enabled === undefined || typeof a.enabled === 'boolean'));
        }
        if (k.startsWith('ganime_mylist_') && !k.startsWith('ganime_mylist_ts_')) {
            return Array.isArray(value) && value.every(id => typeof id === 'string' && id.length > 0);
        }
        if (k.startsWith('ganime_mylist_ts_') || k.startsWith('ganime_settings_ts_') || k.startsWith('ganime_cw_dismissed_') || k.startsWith('ganime_unwatched_')) {
            return value && typeof value === 'object' && !Array.isArray(value)
                && Object.values(value).every(v => isFiniteNum(v) && v >= 0);
        }
        if (k.startsWith('ganime_watched_')) {
            return value && typeof value === 'object' && !Array.isArray(value)
                && Object.values(value).every(v => Array.isArray(v)
                    ? v.every(isFiniteNum)
                    : (!!v && typeof v === 'object' && Array.isArray(v.eps) && v.eps.every(isFiniteNum)));
        }
        if (k.startsWith('ganime_locallib_')) {
            return value && typeof value === 'object' && !Array.isArray(value)
                && Object.values(value).every(v => !!v && typeof v === 'object'
                    && (v.status === undefined || v.status === null || typeof v.status === 'string')
                    && (v.savedEps === undefined || (Array.isArray(v.savedEps) && v.savedEps.every(isFiniteNum))));
        }
        if (k.startsWith('ganime_resume_web_')) {
            return value && typeof value === 'object' && !Array.isArray(value)
                && Object.values(value).every(v => !!v && typeof v === 'object'
                    && isFiniteNum(v.ep) && v.ep >= 1 && isFiniteNum(v.seconds) && v.seconds >= 0);
        }
        if (k.startsWith('ganime_settings_')) {
            return !!value && typeof value === 'object' && !Array.isArray(value);
        }
        return true;
    },

    importBackup() {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const file = inp.files && inp.files[0];
            if (!file) return;
            try {
                const raw = await file.text();
                const parsed = JSON.parse(raw);
                if (!parsed || parsed.app !== 'GAnime' || !parsed.localStorage || typeof parsed.localStorage !== 'object' || Array.isArray(parsed.localStorage)) {
                    this.toast('Invalid backup file.', 'error');
                    return;
                }
                const scope = this._backupScope();
                if (parsed.owner != null && parsed.owner !== scope.owner) {
                    this.toast('This backup belongs to another account.', 'error');
                    return;
                }
                const data = parsed.localStorage;
                const profileKey = 'ganime_profiles_' + scope.owner;
                if (Object.prototype.hasOwnProperty.call(data, profileKey)) {
                    const profiles = JSON.parse(data[profileKey]);
                    if (!Array.isArray(profiles) || profiles.some(p => !p || typeof p.id !== 'string' || !p.id)) throw new Error('Invalid profile list');
                    profiles.forEach(p => scope.ids.add(p.id));
                }
                const keys = Object.keys(data).filter(k => this._backupAllowed(k, scope));
                if (!keys.length) { this.toast('No matching account data in this backup.', 'error'); return; }
                for (const k of keys) {
                    if (typeof data[k] !== 'string') throw new Error('Invalid saved value');
                    if (k === 'ganime_ep_design') {
                        if (!['minimal','list','details'].includes(data[k])) throw new Error('Invalid episode layout');
                    } else if (k === 'ganime_active_' + scope.owner) {
                        // Active profile storage is a raw id.
                        if (data[k] && !scope.ids.has(data[k])) throw new Error('Invalid active profile');
                    } else {
                        const value = JSON.parse(data[k]);
                        const arrayStore = k === profileKey || (/^ganime_(addons|mylist)_/.test(k) && !k.startsWith('ganime_mylist_ts_'));
                        if (!value || typeof value !== 'object' || Array.isArray(value) !== arrayStore) throw new Error('Invalid saved data');
                        if (!this._validateBackupRecord(k, profileKey, value)) throw new Error('Invalid record schema: ' + k);
                    }
                }
                const ok = await this.confirm({
                    title: 'Restore backup?',
                    message: `This will import ${keys.length} saved items from ${parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString() : 'this file'} and reload GAnime.`,
                    confirmText: 'Restore & Reload'
                });
                if (!ok || this._backupScope().owner !== scope.owner) return;
                const before = new Map(keys.map(k => [k, localStorage.getItem(k)]));
                const written = [];
                try {
                    for (const k of keys) { localStorage.setItem(k, data[k]); written.push(k); }
                } catch (e) {
                    let rollbackFailed = false;
                    for (const k of written.reverse()) {
                        try { const old = before.get(k); if (old === null) localStorage.removeItem(k); else localStorage.setItem(k, old); }
                        catch (_) { rollbackFailed = true; }
                    }
                    this.toast(rollbackFailed ? 'Restore failed and some data may have changed. Keep your backup.' : 'Restore failed. Previous data was preserved.', 'error');
                    return;
                }
                this.toast('Backup restored — reloading…', 'success');
                setTimeout(() => location.reload(), 650);
            } catch (e) {
                this.log.error('Backup import failed:', e);
                this.toast('Could not read backup file.', 'error');
            }
        };
        inp.click();
    },

    /* ---------- Dynamic Artwork Dominant Color (CORS-safe) ---------- */
    extractDominantColor(url, fallbackHue) {
        const fb = `hsl(${fallbackHue || 200} 62% 38%)`;
        if (!url) return Promise.resolve(fb);
        if (this._colorCache.has(url)) return Promise.resolve(this._colorCache.get(url));
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            let done = false;
            const finish = (c) => {
                if (done) return;
                done = true;
                this._colorCache.set(url, c);
                resolve(c);
            };
            const timer = setTimeout(() => finish(fb), 2600);
            img.onload = () => {
                clearTimeout(timer);
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = 24;
                    canvas.height = 24;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, 24, 24);
                    const data = ctx.getImageData(0, 0, 24, 24).data;
                    let r = 0, g = 0, b = 0, count = 0;
                    for (let i = 0; i < data.length; i += 4) {
                        const pr = data[i], pg = data[i + 1], pb = data[i + 2];
                        const lum = (pr * 0.299 + pg * 0.587 + pb * 0.114);
                        // Skip near-black and near-white pixels for richer tint
                        if (lum < 28 || lum > 228) continue;
                        r += pr; g += pg; b += pb; count++;
                    }
                    if (count > 8) {
                        finish(`rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`);
                    } else {
                        finish(fb);
                    }
                } catch (e) {
                    finish(fb);
                }
            };
            img.onerror = () => { clearTimeout(timer); finish(fb); };
            img.src = url;
        });
    },

    /* ---------- Diagnostics Builder ---------- */
    getDiagnostics() {
        let lsBytes = 0, lsKeys = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('ganime_')) {
                lsKeys++;
                lsBytes += k.length + (localStorage.getItem(k) || '').length;
            }
        }
        const addons = (typeof Storage !== 'undefined' && Storage.getAddons) ? Storage.getAddons() : [];
        const settings = (typeof Storage !== 'undefined' && Storage.getSettings) ? Storage.getSettings() : {};
        return {
            version: (typeof Config !== 'undefined' && Config.APP_VERSION) || 'unknown',
            userAgent: navigator.userAgent,
            viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}x`,
            platform: this.isIOS() ? 'iOS / iPadOS' : (/Android/i.test(navigator.userAgent) ? 'Android' : 'Desktop / Other'),
            standalone: this.isStandalone(),
            online: navigator.onLine !== false,
            storageKeys: lsKeys,
            storageKB: Math.round(lsBytes / 1024),
            addonsCount: addons.length,
            enabledAddons: addons.filter(a => a.enabled !== false).length,
            tracker: (typeof App !== 'undefined' && App.activeTrackerName) ? App.activeTrackerName() : 'Unknown',
            accentId: settings.accentId || 'sumi',
            glassLevel: settings.glassLevel || 'balanced',
            debugLogs: this.log._debug(),
            swSupported: 'serviceWorker' in navigator,
            pipSupported: !!(document.pictureInPictureEnabled || ('webkitSupportsPresentationMode' in HTMLVideoElement.prototype)),
            mediaSessionSupported: 'mediaSession' in navigator,
            time: new Date().toISOString()
        };
    },

    init() {
        this.bindErrorGuards();
        this.bindNetworkStatus();
        this.bindPwa();
        this.bindBackSupport();
        this.ensureToastRoot();
    }
};
window.UI = UI;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => UI.init());
} else {
    UI.init();
}
