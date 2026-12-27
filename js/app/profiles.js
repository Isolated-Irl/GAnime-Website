// App feature module — loaded in index.html order.
Object.assign(App, {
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

});
