// App feature module — loaded in index.html order.
Object.assign(App, {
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

});
