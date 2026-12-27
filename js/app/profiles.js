// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Avatars ---------- */
    avatarOf(profile) {
        return Config.AVATAR_CATALOG.find(a => a.name === (profile && profile.avatarName)) || Config.AVATAR_CATALOG[0];
    },

    profileAvatarHTML(profile,cls){
    cls=cls||'';const a=this.avatarOf(profile),u=this.npUrl(profile&&profile.avatarUrl);
    if(u)return `<span class="profile-avatar ${cls}" style="background:${a.bg}"><img src="${this.npEscape(u)}" alt="" referrerpolicy="no-referrer" onerror="this.nextElementSibling.hidden=false;this.remove()"><span class="np-avatar-fallback" hidden>${a.emoji}</span></span>`;
    return `<span class="profile-avatar ${cls}" style="background:${a.bg}">${a.emoji}</span>`;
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
        this._np = { name: this.nextProfileName(), avatarName: 'Bram', avatarUrl: '', usePrimaryAddons: false, accentId: Config.DEFAULT_SETTINGS.accentId };
        document.getElementById('profilePickerScreen').classList.add('hidden');
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.remove('hidden');
        this.renderAddProfile();
    },

    closeAddProfile() {
        document.getElementById('addProfileScreen').classList.add('hidden');
        this.showProfilePicker();
    },

    npEscape(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));},

    npEl(id){return document.getElementById(id);},

    npUrl(v){const s=String(v||'').trim();if(!s||s.length>2048||/\s/.test(s)||!/^https:\/\//i.test(s))return '';try{const u=new URL(s);return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password?u.href:'';}catch(e){return '';}},

    npCategory(a){return a.category||(['Ghost','Uni','Drago','Alien'].includes(a.name)?'Fantasy':a.name==='Bot'?'Icons':'Animals');},

    npOptions(){const n=this._np;return Config.AVATAR_CATALOG.filter(a=>n.category==='All'||this.npCategory(a)===n.category).map(a=>`<button type="button" class="np-avatar-choice" data-avatar="${this.npEscape(a.name)}" aria-label="${this.npEscape(a.name)}" aria-pressed="${a.name===n.avatarName&&!n.avatarUrl}" style="--avatar-color:${a.bg}" onclick="App.npSetAvatar(this.dataset.avatar)"><span aria-hidden="true">${a.emoji}</span><span class="np-check" aria-hidden="true">✓</span></button>`).join('');},

    renderAddProfile(){
    const root=this.npEl('addProfileRoot'),n=this._np;if(!root||!n)return;
    const profiles=Storage.getProfiles(),editing=this._editId?Storage.getProfile(this._editId):null,primary=editing?!!editing.isPrimary:profiles.length===0,limit=Config.PROFILE_LIMIT||3;
    const slot=editing?Math.max(1,profiles.findIndex(p=>p.id===editing.id)+1):n.savedId&&profiles.some(p=>p.id===n.savedId)?profiles.findIndex(p=>p.id===n.savedId)+1:Math.min(profiles.length+1,limit);
    const av=Config.AVATAR_CATALOG.find(a=>a.name===n.avatarName)||Config.AVATAR_CATALOG[0];
    n.category=n.category||this.npCategory(av);n.accentId=n.accentId||Config.DEFAULT_SETTINGS.accentId;
    const themes=Config.ACCENT_PRESETS.map(p=>`<option value="${this.npEscape(p.id)}"${p.id===n.accentId?' selected':''}>${this.npEscape(p.name)}</option>`).join('');
    const back=profiles.length?`<button type="button" class="np-back" aria-label="Back" onclick="App.${editing?'closeEditProfilePage':'closeAddProfile'}()">&#8592;</button>`:'';
    root.innerHTML=`
      <header class="np-head"><div class="np-top">${back}<span class="np-kicker">YOUR ANIME SPACE</span><span class="np-count">Profile ${slot} of ${limit}</span></div>
      <h1 id="npHeading">${editing?'Edit your profile':primary?'Make it yours.':'Create a profile'}</h1>
      <p>${editing?'Update your identity and preferences.':primary?'Create your first profile and make GAnime your own.':'A personal space for your anime, library and watch progress.'}</p>
      <div class="np-slots" aria-hidden="true">${Array.from({length:limit},(_,i)=>`<span class="${i===slot-1?'current':i<profiles.length?'used':''}"></span>`).join('')}</div></header>
      <div class="np-layout">
        <aside class="np-preview" aria-label="Live profile preview"><span class="np-kicker">LIVE PREVIEW</span>
          <div class="np-art" id="npArt"><div class="np-orbit" aria-hidden="true"></div><div id="npAvatar" class="np-avatar"><span id="npEmoji" aria-hidden="true">${av.emoji}</span><img id="npImage" alt="" hidden referrerpolicy="no-referrer" onload="App.npImageState(this,true)" onerror="App.npImageState(this,false)"></div></div>
          <div class="np-preview-title" id="npPreviewName">${this.npEscape(n.name.trim()||'New profile')}</div><span class="np-role">${primary?'Primary profile':'Secondary profile'}</span><p id="npMeta" class="np-muted"></p>
          <p class="np-muted">${primary?'Your main profile and shared addon setup.':'Your own watch history, library and preferences.'}</p>
        </aside>
        <form class="np-editor" id="npForm" novalidate onsubmit="event.preventDefault();App.${editing?'saveProfilePage':'createProfile'}()">
          <section class="np-section"><label class="np-label" for="npName">Profile name</label><input id="npName" class="np-input" name="profileName" required maxlength="40" autocomplete="off" placeholder="Enter a name" value="${this.npEscape(n.name)}" oninput="App.npSetName(this.value)"><div class="np-helper"><span>What should we call you?</span><span id="npChars">${n.name.length}/40</span></div></section>
          <section class="np-section"><div class="np-section-head"><div><h2>Choose an avatar</h2><p id="npAvatarLabel" class="np-muted"></p></div><button type="button" class="np-text" onclick="App.npRandom()">&#8635; Random</button></div>
          <div class="np-chips" aria-label="Avatar categories">${['All','Animals','Fantasy','Icons'].map(c=>`<button type="button" class="np-chip" data-category="${c}" aria-pressed="${n.category===c}" onclick="App.npSetCategory(this.dataset.category)">${c}</button>`).join('')}</div>
          <div id="npGrid" class="np-grid">${this.npOptions()}</div>
          <details id="npCustom" class="np-custom"${n.avatarUrl?' open':''}><summary>Use a custom image <span aria-hidden="true">+</span></summary><label for="npUrlInput" class="np-label">Image URL</label><div class="np-url"><input type="url" inputmode="url" id="npUrlInput" class="np-input" maxlength="2048" autocomplete="off" placeholder="https://example.com/avatar.png" value="${this.npEscape(n.avatarUrl)}" oninput="App.npSetUrl(this.value)" onchange="App.npPreviewUrl()"><button type="button" class="np-text" onclick="App.npPreviewUrl()">Preview</button></div><p id="npUrlMessage" class="np-muted" role="status">Use an HTTPS image link.</p><button type="button" class="np-text np-clear" onclick="App.npSetAvatar(App._np.avatarName)">Remove custom image</button></details></section>
          <section class="np-section"><h2>Profile theme</h2><p class="np-muted">Pick an accent color. You can change it later in Settings.</p><div class="np-theme"><span id="npSwatch" aria-hidden="true"></span><select id="npTheme" class="np-input" aria-label="Profile accent theme" onchange="App.npSetTheme(this.value)">${themes}</select></div></section>
          ${!primary?`<section class="np-section"><h2>Addon preferences</h2><label class="np-sharing"><span><strong>Use primary addons</strong><small>Share the main profile's addon setup instead of managing a separate list.</small></span><span class="np-switch"><input type="checkbox" ${n.usePrimaryAddons?'checked':''} onchange="App.npSetPrimaryAddons(this.checked)"><span aria-hidden="true"></span></span></label></section>`:''}
          <p id="npError" class="np-error" role="alert" hidden></p><button id="npSave" type="submit" class="np-save">${editing?'Save changes':'Create profile'} <span aria-hidden="true">&#8594;</span></button><p class="np-footer">Your preferences can be changed later.</p>
        </form></div>`;
    this.npRefresh();
  },

    npMessage(message=''){const e=this.npEl('npError');if(e){e.textContent=message;e.hidden=!message;}},

    npRefresh(){
    const n=this._np;if(!n)return;
    const a=Config.AVATAR_CATALOG.find(a=>a.name===n.avatarName)||Config.AVATAR_CATALOG[0],t=Config.ACCENT_PRESETS.find(p=>p.id===n.accentId)||Config.ACCENT_PRESETS[0],url=this.npUrl(n.avatarUrl);
    const set=(id,v)=>{const e=this.npEl(id);if(e)e.textContent=v;};set('npPreviewName',n.name.trim()||'New profile');set('npEmoji',a.emoji);set('npMeta',(url?'Custom image':a.name)+' · '+t.name);set('npAvatarLabel',url?'Custom image selected':a.name);
    const av=this.npEl('npAvatar'),art=this.npEl('npArt'),sw=this.npEl('npSwatch'),im=this.npEl('npImage'),em=this.npEl('npEmoji');
    if(av)av.style.setProperty('--avatar-color',a.bg);if(art)art.style.setProperty('--preview-accent',t.color);if(sw)sw.style.backgroundColor=t.color;
    if(im&&em){if(!url){im.hidden=true;em.hidden=false;im.removeAttribute('src');}else if(im.getAttribute('src')!==url){im.hidden=true;em.hidden=false;im.setAttribute('src',url);}}
    const grid=this.npEl('npGrid');if(grid)grid.querySelectorAll('[data-avatar]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.avatar===n.avatarName&&!n.avatarUrl)));
  },

    npSetName(v){if(!this._np)return;this._np.name=v;const a=this.npEl('npPreviewName'),b=this.npEl('npChars');if(a)a.textContent=v.trim()||'New profile';if(b)b.textContent=v.length+'/40';this.npMessage();},

    npSetCategory(c){if(!this._np||!['All','Animals','Fantasy','Icons'].includes(c))return;this._np.category=c;const grid=this.npEl('npGrid'),root=this.npEl('addProfileRoot');if(grid)grid.innerHTML=this.npOptions();if(root)root.querySelectorAll('[data-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===c)));},

    npSetUrl(v){if(!this._np)return;this._np.avatarUrl=v.trim();this.npMessage();},

    npPreviewUrl(){if(!this._np)return false;const raw=this._np.avatarUrl,url=this.npUrl(raw),e=this.npEl('npUrlMessage');if(e)e.textContent=raw&&!url?'Enter a valid HTTPS image link.':url?'Loading image preview…':'Use an HTTPS image link.';this.npRefresh();const im=this.npEl('npImage');if(url&&im&&im.complete)this.npImageState(im,im.naturalWidth>0);return !raw||!!url;},

    npImageState(im,ok){if(im!==this.npEl('npImage')||!this._np||im.getAttribute('src')!==this.npUrl(this._np.avatarUrl))return;im.hidden=!ok;const em=this.npEl('npEmoji'),m=this.npEl('npUrlMessage');if(em)em.hidden=ok;if(m)m.textContent=ok?'Custom image preview is ready.':'Image unavailable. The built-in avatar will be used as a fallback.';},

    npSetAvatar(name){if(!this._np||!Config.AVATAR_CATALOG.some(a=>a.name===name))return;this._np.avatarName=name;this._np.avatarUrl='';const i=this.npEl('npUrlInput'),m=this.npEl('npUrlMessage');if(i)i.value='';if(m)m.textContent='Use an HTTPS image link.';this.npMessage();this.npRefresh();},

    npRandom(){if(!this._np)return;const n=this._np,items=Config.AVATAR_CATALOG.filter(a=>(n.category==='All'||this.npCategory(a)===n.category)&&a.name!==n.avatarName);if(items.length)this.npSetAvatar(items[Math.floor(Math.random()*items.length)].name);},

    npSetTheme(id){if(this._np&&Config.ACCENT_PRESETS.some(t=>t.id===id)){this._np.accentId=id;this.npMessage();this.npRefresh();}},

    npSetPrimaryAddons(v){if(this._np)this._np.usePrimaryAddons=!!v;},

    npDraft(){
    const n=this._np;if(!n)return null;const name=String(n.name||'').trim(),avatarUrl=this.npUrl(n.avatarUrl);
    if(!name||name.length>40){this.npMessage('Enter a profile name between 1 and 40 characters.');this.npEl('npName')?.focus();return null;}
    if(n.avatarUrl&&!avatarUrl){this.npMessage('Enter a valid HTTPS image URL or select a built-in avatar.');const d=this.npEl('npCustom');if(d)d.open=true;this.npEl('npUrlInput')?.focus();return null;}
    return {name,avatarName:Config.AVATAR_CATALOG.some(a=>a.name===n.avatarName)?n.avatarName:Config.AVATAR_CATALOG[0].name,avatarUrl,accentId:Config.ACCENT_PRESETS.some(t=>t.id===n.accentId)?n.accentId:Config.DEFAULT_SETTINGS.accentId,usePrimaryAddons:!!n.usePrimaryAddons};
  },

    npSaveTheme(id,accent){if(Storage.getSettings(id).accentId!==accent)Storage.saveSettings({accentId:accent},id);return Storage.getSettings(id).accentId===accent;},

    npMatches(a,b){return !!a&&['id','name','avatarName','avatarUrl','isPrimary','usePrimaryAddons'].every(k=>a[k]===b[k]);},

    createProfile(){
    if(this._npSaving)return;const d=this.npDraft();if(!d)return;
    this._npSaving=true;const btn=this.npEl('npSave');if(btn)btn.disabled=true;
    try{
      const profiles=Storage.getProfiles(),prior=profiles.find(p=>p.id===this._np.savedId);
      if(!prior&&profiles.length>=(Config.PROFILE_LIMIT||3)){this.npMessage('All three profile slots are full. Return to Manage Profiles.');return;}
      const id=prior?prior.id:(this._np.savedId||'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,10));this._np.savedId=id;
      const primary=prior?!!prior.isPrimary:profiles.length===0,preset=Config.ACCENT_PRESETS.find(p=>p.id===d.accentId)||Config.ACCENT_PRESETS[0];
      const target={...(prior||{id,color:preset.color,pin:'',backgroundUrl:''}),name:d.name,avatarName:d.avatarName,avatarUrl:d.avatarUrl,isPrimary:primary,usePrimaryAddons:primary?false:d.usePrimaryAddons};
      Storage.saveProfiles(prior?profiles.map(p=>p.id===id?target:p):[...profiles,target]);
      if(!this.npMatches(Storage.getProfile(id),target)){this.npMessage('Could not save your profile. Check device storage and try again.');return;}
      if(!this.npSaveTheme(id,d.accentId)){this.npMessage('Your profile was saved, but the theme could not be saved. Try again to finish.');return;}
      this.closeAddProfile();
    }catch(e){this.npMessage('Could not finish saving. Please try again.');}finally{this._npSaving=false;if(btn)btn.disabled=false;}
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
            usePrimaryAddons: !!profile.usePrimaryAddons,
            accentId: Storage.getSettings(id).accentId,
            originalAccentId: Storage.getSettings(id).accentId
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

    saveProfilePage(){
    if(this._npSaving||!this._editId)return;const d=this.npDraft();if(!d)return;
    this._npSaving=true;const btn=this.npEl('npSave');if(btn)btn.disabled=true;
    try{
      const profiles=Storage.getProfiles(),p=profiles.find(p=>p.id===this._editId);
      if(!p){this.npMessage('This profile is no longer available. Return to profile selection.');return;}
      const target={...p,name:d.name,avatarName:d.avatarName,avatarUrl:d.avatarUrl,usePrimaryAddons:p.isPrimary?false:d.usePrimaryAddons};
      Storage.saveProfiles(profiles.map(x=>x.id===p.id?target:x));
      if(!this.npMatches(Storage.getProfile(p.id),target)){this.npMessage('Could not save changes. Check device storage.');return;}
      if(d.accentId!==this._np.originalAccentId&&!this.npSaveTheme(p.id,d.accentId)){this.npMessage('Profile changes were saved, but the theme could not be saved. Try again.');return;}
      this.renderProfiles();this.renderTopBar();this.closeEditProfilePage();
    }catch(e){this.npMessage('Could not finish saving. Please try again.');}finally{this._npSaving=false;if(btn)btn.disabled=false;}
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
