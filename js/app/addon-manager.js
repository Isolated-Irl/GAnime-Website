// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Addons manager (real app blueprint) ---------- */
    /* One-time-per-session detection of the Configure flag for
       addons installed before the flag was stored: re-reads the
       manifest in the background and re-renders once it lands.
       Refresh does the same thing manually. */
    _addonScope() {
        return { account: Storage._ownerSuffix(), profile: Storage.getActiveProfileId(), owner: Storage.getAddonOwnerId() };
    },
    _addonScopeLive(scope) {
        const now = this._addonScope();
        return now.account === scope.account && now.profile === scope.profile && now.owner === scope.owner;
    },
    _addonKey(a) { return a && (a.manifestUrl || a.id || a.uid); },
    _addonSame(a, b) {
        return !!a && !!b && this._addonKey(a) === this._addonKey(b) && (a.addedAt || 0) === (b.addedAt || 0);
    },
    _addonTarget(index) {
        const scope = this._addonScope();
        const list = Storage.getAddons(scope.owner);
        if (this._addonView && !this._addonScopeLive(this._addonView.scope)) return null;
        const shown = this._addonView ? this._addonView.addons[index] : list[index];
        const idx = list.findIndex(x => this._addonSame(x, shown));
        return idx < 0 ? null : { scope, list, idx, current: list[idx] };
    },
    _saveAddonList(list, scope) {
        if (!this._addonScopeLive(scope)) return false;
        if (Storage.saveAddons(list, scope.owner) === false) {
            this.addonStatus('Could not save changes. Check device storage and try again.');
            return false;
        }
        return true;
    },
    detectAddonConfig(addons) {
        if (!this._configDetectTried) this._configDetectTried = new Set();
        const scope = this._addonScope();
        addons.forEach(a => {
            const attempt = JSON.stringify([scope.account, scope.owner, this._addonKey(a), a.addedAt || 0]);
            if (a.configurable !== undefined || this._configDetectTried.has(attempt)) return;
            this._configDetectTried.add(attempt);
            Addons.fetchManifest(a.manifestUrl).then(fresh => {
                if (!this._addonScopeLive(scope)) return;
                const list = Storage.getAddons(scope.owner);
                const idx = list.findIndex(x => this._addonSame(x, a));
                if (idx >= 0 && list[idx].configurable === undefined) {
                    list[idx].configurable = fresh.configurable;
                    if (this._saveAddonList(list, scope) && this.settingsPage === 'addons') this.renderSettings();
                }
            }).catch(() => { /* stays unknown until next visit / Refresh */ });
        });
    },

    openAddonConfigure(index) {
        const a = this._addonTarget(index)?.current;
        if (!a) return;
        /* Stremio convention: the configure page lives at the
           addon's base URL + /configure. */
        const url = (a.baseUrl || Addons.baseOf(a.manifestUrl)) + '/configure';
        window.open(url, '_blank', 'noopener');
    },

    pageAddons() {
        const addons = Storage.getAddons();
        this._addonView = { scope: this._addonScope(), addons };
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
                    <button type="button" class="addon-icobtn" title="Remove" aria-label="Remove ${this.esc(a.name)}" onclick="App.removeAddon(${i})">${trashIco}</button>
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
            <div class="addon-list">${rows}</div>
            <div style="height:12px"></div>
            <button type="button" class="btn-secondary" onclick="if (typeof GAnimePlus !== 'undefined' && GAnimePlus.testAddons) GAnimePlus.testAddons()">⚡ Test Addon Speed & Health</button>`;
    },

    addonStatus(msg) {
        const el = document.getElementById('addonStatus');
        if (el) el.textContent = msg;
    },

    async installAddon() {
        const input = document.getElementById('addonUrlInput');
        const url = input ? input.value : '';
        if (!url.trim()) { this.addonStatus('Paste an addon manifest URL first.'); return; }
        const scope = this._addonScope();
        this.addonStatus('Fetching manifest…');
        try {
            const record = await Addons.fetchManifest(url);
            if (!this._addonScopeLive(scope)) return;
            const addons = Storage.getAddons(scope.owner);
            if (addons.some(a => a.manifestUrl === record.manifestUrl)) {
                this.addonStatus(record.name + ' is already installed.');
                return;
            }
            /* Install timestamp (2026-10-26): the addon tombstone
               rule needs it — a re-install after a delete survives
               only because its addedAt beats the tombstone. */
            record.addedAt = Date.now();
            addons.push(record);
            if (this._saveAddonList(addons, scope) && this.settingsPage === 'addons') this.openSettingsPage('addons');
        } catch (e) {
            if (this._addonScopeLive(scope)) this.addonStatus('Could not install the add-on. Check its URL and connection.');
        }
    },

    setAddonEnabled(index, checked, el) {
        const target = this._addonTarget(index);
        if (!target) { if (el) el.checked = !checked; return; }
        const { scope, list, idx } = target;
        list[idx].enabled = checked;
        if (!this._saveAddonList(list, scope)) { if (el) el.checked = !checked; return; }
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
        const target = this._addonTarget(index);
        if (!target) return;
        const { scope, current } = target;
        this.addonStatus('Refreshing ' + current.name + '…');
        try {
            const fresh = await Addons.fetchManifest(current.manifestUrl);
            if (!this._addonScopeLive(scope)) return;
            const list = Storage.getAddons(scope.owner);
            const idx = list.findIndex(x => this._addonSame(x, current));
            if (idx < 0) return; // Deleted or reinstalled while awaiting the manifest.
            list[idx] = { ...list[idx], ...fresh, enabled: list[idx].enabled, addedAt: list[idx].addedAt || 0 };
            if (this._saveAddonList(list, scope) && this.settingsPage === 'addons') this.openSettingsPage('addons');
        } catch (e) {
            if (this._addonScopeLive(scope)) this.addonStatus('Refresh failed. Check the connection and try again.');
        }
    },

    async removeAddon(index) {
        const target = this._addonTarget(index);
        if (!target) {
            if (this.settingsPage === 'addons') this.renderSettings();
            this.addonStatus('The add-on list changed. Please select the add-on again.');
            return;
        }
        const { scope, current } = target;
        const ok = typeof UI !== 'undefined' && typeof UI.confirm === 'function'
            ? await UI.confirm({ title: 'Remove add-on?', message: 'Remove ' + current.name + '?', confirmText: 'Remove', cancelText: 'Cancel', danger: true })
            : confirm('Remove ' + current.name + '?');
        if (!ok || !this._addonScopeLive(scope)) return;
        const list = Storage.getAddons(scope.owner);
        const idx = list.findIndex(x => this._addonSame(x, current));
        if (idx < 0) return;
        const addonsKey = 'ganime_addons_' + scope.owner;
        let prevRaw = null;
        try { prevRaw = localStorage.getItem(addonsKey); } catch (e) { prevRaw = null; }
        list.splice(idx, 1);
        if (!this._saveAddonList(list, scope)) return;
        let tombOk = true;
        if (typeof Sync !== 'undefined' && Sync.recordDeleted) {
            try { tombOk = Sync.recordDeleted('addons', scope.owner, this._addonKey(current)) !== false; }
            catch (e) { tombOk = false; }
        }
        if (!tombOk) {
            try {
                if (prevRaw === null) localStorage.removeItem(addonsKey);
                else localStorage.setItem(addonsKey, prevRaw);
            } catch (e) {}
            if (this.settingsPage === 'addons') {
                this.openSettingsPage('addons');
                this.addonStatus('Could not save deletion marker. Add-on was kept.');
            }
            return false;
        }
        if (this.settingsPage === 'addons') {
            this.openSettingsPage('addons');
            this.addonStatus('Add-on removed.');
        }
        return true;
    },

    moveAddon(index, dir) {
        const item = this._addonTarget(index);
        if (!item) return;
        const { scope, list, idx } = item;
        const target = idx + dir;
        if (target < 0 || target >= list.length) return;
        [list[idx], list[target]] = [list[target], list[idx]];
        if (this._saveAddonList(list, scope) && this.settingsPage === 'addons') this.openSettingsPage('addons');
    },

});
