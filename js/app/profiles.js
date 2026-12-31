// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Avatars ---------- */
    avatarOf(profile) {
        return Config.AVATAR_CATALOG.find(a => a.name === (profile && profile.avatarName)) || Config.AVATAR_CATALOG[0];
    },

    profileAvatarHTML(profile,cls){
    cls=cls||'';const a=this.avatarOf(profile),u=this.npUrl(profile&&profile.avatarUrl);
    if(u)return `<span class="profile-avatar ${cls}" style="background:${a.bg}"><img src="${this.npEscape(u)}" alt="" referrerpolicy="no-referrer" onerror="this.nextElementSibling.hidden=false;this.remove()"><span class="np-avatar-fallback" hidden>${this.npAvatarArt(a.name)}</span></span>`;
    return `<span class="profile-avatar ${cls}" style="background:${a.bg}">${this.npAvatarArt(a.name)}</span>`;
  },

    /* ---------- Profiles ---------- */
    npIcon(name){
    const paths={
      back:'<path d="m12 19-7-7 7-7M5 12h14"/>',edit:'<path d="m15 5 4 4M4 20l4-1 12-12-4-4L4 15z"/>',trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/>',plus:'<path d="M12 5v14M5 12h14"/>',chevron:'<path d="m9 6 6 6-6 6"/>',palette:'<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4 1.5 1.5 0 0 1 1-2h2a4 4 0 0 0 4-4c0-4-4-8-9-8Z"/><circle cx="7" cy="11" r=".7"/><circle cx="10" cy="7" r=".7"/><circle cx="15" cy="7" r=".7"/>',check:'<path d="m5 12 4 4L19 6"/>',shuffle:'<path d="M4 6h3c4 0 6 12 10 12h3m-4-4 4 4-4 4M4 18h3c4 0 6-12 10-12h3m-4-4 4 4-4 4"/>'
    };
    return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.plus}</svg>`;
  },

    npAvatarArt(name){
    const animal={
      Bram:'<circle cx="11" cy="12" r="5"/><circle cx="29" cy="12" r="5"/>',
      Moo:'<path d="m12 12-7-6 1 10m22-4 7-6-1 10"/><path d="M10 24h5m10 0h5"/>',
      Pig:'<path d="m10 13-3-7 10 5m13 2 3-7-10 5"/><ellipse cx="20" cy="25" rx="7" ry="4"/><path d="M18 25h.1m4 0h.1"/>',
      Owl:'<path d="m8 14 1-7 8 5m15 2-1-7-8 5"/><circle cx="14" cy="20" r="5"/><circle cx="26" cy="20" r="5"/><path d="m18 26 2 3 2-3"/>',
      Leo:'<path d="m20 4 5 3 6-1 2 6 5 4-2 6 1 6-6 3-4 5-7-2-7 2-4-5-6-3 1-6-2-6 5-4 2-6 6 1Z"/>',
      Cat:'<path d="M8 18 7 6l10 7m15 5L33 6l-10 7M5 23l7 1m-6 5 7-2m22-4-7 1m6 5-7-2"/>',
      Fox:'<path d="m8 18-2-13 13 9m13 4 2-13-13 9M9 23l11 9 11-9"/>',
      Bunny:'<path d="M13 14C6 0 16-1 19 13m8 1C34 0 24-1 21 13"/>',
      Panda:'<circle cx="10" cy="12" r="5" fill="currentColor"/><circle cx="30" cy="12" r="5" fill="currentColor"/><ellipse cx="14" cy="21" rx="4" ry="5"/><ellipse cx="26" cy="21" rx="4" ry="5"/>',
      Frog:'<circle cx="11" cy="13" r="6"/><circle cx="29" cy="13" r="6"/><path d="M11 26q9 7 18 0"/>',
      Monk:'<circle cx="7" cy="21" r="5"/><circle cx="33" cy="21" r="5"/><path d="M13 28q7 4 14 0"/>',
      Koala:'<circle cx="8" cy="14" r="6"/><circle cx="32" cy="14" r="6"/><ellipse cx="20" cy="24" rx="3" ry="5" fill="currentColor"/>',
      Penguin:'<path d="M9 19q0-10 11-10t11 10M10 26l-5 7m25-7 5 7"/><path d="m17 25 3 3 3-3Z"/>',
      Tiger:'<path d="M10 13 7 7l10 5m13 1 3-6-10 5M20 12v5M11 18l3 2m15-2-3 2"/>',
      Otter:'<circle cx="10" cy="13" r="4"/><circle cx="30" cy="13" r="4"/><path d="M13 25q7 8 14 0M7 24h5m16 0h5"/>',
      Wolf:'<path d="m8 18-1-13 11 8m14 5 1-13-11 8M10 27l10 6 10-6"/>',
      Deer:'<path d="M13 13 9 6 6 4m4 4 4-5m13 10 4-7 3-2m-4 4-4-5M9 16 5 11m26 5 4-5"/>'
    };
    const symbols={
      Ghost:'<path d="M8 31V18a12 12 0 0 1 24 0v13l-6-4-6 4-6-4z"/><circle cx="15" cy="19" r="1.7" fill="currentColor"/><circle cx="25" cy="19" r="1.7" fill="currentColor"/>',
      Bot:'<rect x="8" y="11" width="24" height="21" rx="6"/><path d="M20 11V6M5 18v7m30-7v7M15 26h10"/><circle cx="14" cy="19" r="2" fill="currentColor"/><circle cx="26" cy="19" r="2" fill="currentColor"/>',
      Uni:'<path d="m23 13 3-10 4 12M9 30l3-15 7-5 9 5 4 10-7 7H9Z"/><path d="m14 20 3-1m8 1h.1"/>',
      Drago:'<path d="m7 28 8-12-4-8 10 5 6-7 1 9 7 6-6 9-8 4-12-1z"/><path d="M23 20h.1m-8 9 6-4"/>',
      Alien:'<path d="M20 5C3 5 4 22 20 35 36 22 37 5 20 5Z"/><path d="m11 17 6 4m12-4-6 4M18 27h4"/>',
      Wizard:'<path d="m5 28 10-3 5-19 10 20 5 2-15 6z"/><path d="m16 21 4-2 6 3"/>',
      Crystal:'<circle cx="20" cy="17" r="12"/><path d="m11 31 3-4m15 4-3-4M8 34h24m-17-19 2 3 4 1-4 2-2 3"/>',
      Star:'<path d="m20 4 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z"/>',
      Moon:'<path d="M30 30A15 15 0 1 1 15 5a13 13 0 0 0 15 25Z"/><path d="M29 7v8m-4-4h8"/>',
      Sakura:'<path d="M20 19C8 2 3 14 13 21 0 29 12 38 20 26c8 12 20 3 7-5C37 14 32 2 20 19Z"/><circle cx="20" cy="22" r="2"/>',
      Comet:'<circle cx="27" cy="13" r="7"/><path d="M22 18 7 33m11-18L5 27m20-3-8 12"/>',
      Flame:'<path d="M20 4c3 8 12 11 12 20a12 12 0 0 1-24 0c0-5 4-10 7-12-1 6 2 8 3 8 5-5 3-11 2-16Z"/>',
      Cloud:'<path d="M11 30a8 8 0 0 1-1-16 11 11 0 0 1 21 4 6 6 0 0 1-1 12Z"/>',
      Rocket:'<path d="M14 26 9 21l5-8c7-8 17-8 20-7 1 3 1 13-7 20l-8 5zM12 26 5 34l9-3m5 2-3 5 11-9"/><circle cx="24" cy="16" r="4"/>',
      Sparkle:'<path d="m20 4 4 11 12 5-12 5-4 11-5-11-11-5 11-5zM32 4v8m-4-4h8"/>'
    };
    const common='<path d="M8 21c0-7 5-10 12-10s12 3 12 10c0 8-5 13-12 13S8 29 8 21Z"/><circle cx="15" cy="21" r="1.5" fill="currentColor"/><circle cx="25" cy="21" r="1.5" fill="currentColor"/><path d="m18 27 2 1 2-1"/>';
    return `<svg class="np-avatar-art" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]||(animal[name]||'')+common}</svg>`;
  },

    npFace(profile,cls=''){
    const a=this.avatarOf(profile),url=this.npUrl(profile&&profile.avatarUrl);
    return `<span class="np-face ${cls}" style="--avatar-color:${a.bg}"><span class="np-face-art"${url?' hidden':''}>${this.npAvatarArt(a.name)}</span>${url?`<img src="${this.npEscape(url)}" alt="" referrerpolicy="no-referrer" onerror="this.previousElementSibling.hidden=false;this.remove()">`:''}</span>`;
  },

    renderProfiles(){
    const grid=this.npEl('profilesGridContainer');if(!grid)return;
    const profiles=Storage.getProfiles(),limit=Config.PROFILE_LIMIT||3;
    grid.innerHTML=profiles.map(p=>`<button type="button" class="np-profile-choice" data-profile="${this.npEscape(p.id)}" onclick="App.selectProfile(this.dataset.profile)">${this.npFace(p)}<span class="np-profile-name">${this.npEscape(p.name)}</span><span class="np-profile-role">${p.isPrimary?'Primary':''}</span></button>`).join('')+(profiles.length<limit?`<button type="button" class="np-profile-choice np-add-choice" onclick="App.openAddProfile()"><span class="np-face">${this.npIcon('plus')}</span><span class="np-profile-name">Add profile</span><span class="np-profile-role"></span></button>`:'');
    const manager=this.npEl('npManageRows');
    if(manager)manager.innerHTML=profiles.map(p=>{
        const id=this.npEscape(p.id),name=this.npEscape(p.name);
        const edit=`data-profile="${id}" onclick="App.npCloseRowMenus();App.editProfile(this.dataset.profile)"`;
        const del=`data-profile="${id}" onclick="App.npCloseRowMenus();App.deleteProfile(this.dataset.profile)"`;
        return `<div class="np-manage-row">${this.npFace(p,'np-small')}<div class="np-manage-name"><strong>${name}</strong><small>${p.isPrimary?'Primary profile':p.usePrimaryAddons?'Shares primary addons':'Independent addons'}</small></div><button type="button" class="np-icon-btn np-wide-action" aria-label="Edit ${name}" ${edit}>${this.npIcon('edit')}</button>${profiles.length>1?`<button type="button" class="np-icon-btn np-wide-action np-danger" aria-label="Delete ${name}" ${del}>${this.npIcon('trash')}</button>`:''}<details class="np-row-menu" ontoggle="if(this.open)App.npCloseRowMenus(this)" onkeydown="if(event.key==='Escape'){this.open=false;this.querySelector('summary').focus();event.stopPropagation()}"><summary aria-label="Actions for ${name}"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></summary><div class="np-row-actions"><button type="button" ${edit}>${this.npIcon('edit')} Edit profile</button>${profiles.length>1?`<button type="button" class="np-danger" ${del}>${this.npIcon('trash')} Delete profile</button>`:''}</div></details></div>`;
    }).join('');
    if(!this._npMenuListener&&typeof document.addEventListener==='function'){
        document.addEventListener('click',e=>{if(!e.target.closest?.('.np-row-menu'))this.npCloseRowMenus();});
        this._npMenuListener=true;
    }
    const add=this.npEl('npManageAdd'),count=this.npEl('npManageCount');if(add)add.hidden=profiles.length>=limit;if(count)count.textContent=`${profiles.length} of ${limit} profiles`;
  },

    npCloseRowMenus(except=null){
        this.npEl('npManageRows')?.querySelectorAll('.np-row-menu[open]').forEach(menu=>{if(menu!==except)menu.open=false;});
    },

    npManageMode(manage){
    this._npManaging=!!manage;
    const picker=this.npEl('npPickerContent'),panel=this.npEl('npManageContent'),screen=this.npEl('profilePickerScreen');
    if(picker)picker.hidden=manage;if(panel)panel.hidden=!manage;if(screen){screen.setAttribute('aria-labelledby',manage?'npManageHeading':'npPickerHeading');screen.scrollTop=0;}
    this.renderProfiles();
  },

    npCloseManage(){
    this.npManageMode(false);
    this.npEl('npPickerHeading')?.focus();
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
        this._npReturnManage = !!this._npManaging;
        this._npView = 'editor';
        this._npSubviewSnapshot = null;
        this._editId = null;
        this._np = { name: this.nextProfileName(), avatarName: 'Bram', avatarUrl: '', usePrimaryAddons: false, accentId: Config.DEFAULT_SETTINGS.accentId };
        document.getElementById('profilePickerScreen').classList.add('hidden');
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.remove('hidden');
        this.renderAddProfile();
    },

    closeAddProfile() {
        const manage = this._npReturnManage;
        this._npReturnManage = false;
        this._npView = 'editor';
        document.getElementById('addProfileScreen').classList.add('hidden');
        if (manage && Storage.getProfiles().length) this.openManageProfilesModal();
        else this.showProfilePicker();
    },

    npEscape(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));},

    npEl(id){return document.getElementById(id);},

    npUrl(v){const s=String(v||'').trim();if(!s||s.length>2048||/\s/.test(s)||!/^https:\/\//i.test(s))return '';try{const u=new URL(s);return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password?u.href:'';}catch(e){return '';}},

    npCategory(a){return a.category||(['Ghost','Uni','Drago','Alien'].includes(a.name)?'Fantasy':a.name==='Bot'?'Icons':'Animals');},

    npAvatarItems(){
        const n=this._np;
        return Config.AVATAR_CATALOG.filter(a=>n.category==='All'||this.npCategory(a)===n.category);
    },

    npVisibleAvatars(){
        const all=this.npAvatarItems();
        if(this._npExpanded||all.length<=8)return all;
        const first=all.slice(0,8),selected=all.find(a=>a.name===this._np.avatarName);
        if(selected&&!first.includes(selected))first[7]=selected;
        return first;
    },

    npUpdateAvatarGrid(){
        const grid=this.npEl('npGrid'),more=this.npEl('npMoreAvatars');
        if(grid)grid.innerHTML=this.npOptions();
        const count=this.npAvatarItems().length;
        if(more){
            more.hidden=count<=8;
            more.setAttribute('aria-expanded',String(!!this._npExpanded));
            more.textContent=this._npExpanded?'Show fewer avatars':'More avatars ('+(count-8)+' more)';
        }
    },

    npToggleAvatars(){
        this._npExpanded=!this._npExpanded;
        this.npUpdateAvatarGrid();
        if(!this._npExpanded)this.npEl('npAvatarScroll')?.scrollTo(0,0);
    },

    npOptions(){
    const n=this._np;
    return this.npVisibleAvatars().map(a=>`<button type="button" class="np-avatar-choice" data-avatar="${this.npEscape(a.name)}" aria-label="${this.npEscape(a.name)}" aria-pressed="${a.name===n.avatarName&&!n.avatarUrl}" onclick="App.npSetAvatar(this.dataset.avatar)"><span class="np-face" style="--avatar-color:${a.bg}">${this.npAvatarArt(a.name)}<span class="np-check">${this.npIcon('check')}</span></span><span class="np-avatar-name">${this.npEscape(a.name)}</span></button>`).join('');
  },

    npEditorBack(){
    if(this._npView==='avatars'||this._npView==='theme'){this.npCloseSubview(false);return;}
    if(this._editId)this.closeEditProfilePage();else this.closeAddProfile();
  },

    npOpenSubview(view){
    if(!this._np||!['avatars','theme'].includes(view))return;
    this._npSubviewSnapshot={avatarName:this._np.avatarName,avatarUrl:this._np.avatarUrl,accentId:this._np.accentId};
    this._npView=view;this._npExpanded=false;if(view==='avatars')this._np.category='All';this.renderAddProfile();this.npEl('npHeading')?.focus();
  },

    npCloseSubview(apply){
    if(!this._np)return;
    if(apply&&this._npView==='avatars'&&!this.npPreviewUrl()){const custom=this.npEl('npCustom');if(custom)custom.open=true;this.npEl('npUrlInput')?.focus();return;}
    if(!apply&&this._npSubviewSnapshot)Object.assign(this._np,this._npSubviewSnapshot);
    this._npSubviewSnapshot=null;this._npView='editor';this.renderAddProfile();this.npEl('npHeading')?.focus();
  },

    renderAddProfile(){
    const root=this.npEl('addProfileRoot'),n=this._np;if(!root||!n)return;
    const profiles=Storage.getProfiles(),editing=this._editId?Storage.getProfile(this._editId):null,primary=editing?!!editing.isPrimary:profiles.length===0;
    const view=this._npView||'editor';root.dataset.view=view;this.npEl('addProfileScreen').dataset.view=view;
    const a=Config.AVATAR_CATALOG.find(a=>a.name===n.avatarName)||Config.AVATAR_CATALOG[0],theme=Config.ACCENT_PRESETS.find(p=>p.id===n.accentId)||Config.ACCENT_PRESETS[0];
    n.category=n.category||'All';n.accentId=theme.id;
    const back=(profiles.length||view!=='editor')?`<button type="button" class="np-icon-btn" aria-label="Back" onclick="App.npEditorBack()">${this.npIcon('back')}</button>`:'';
    const heading=view==='avatars'?'Choose avatar':view==='theme'?'Appearance':editing?'Edit profile':'Create profile';
    const header=`<header class="np-header">${back}<h1 id="npHeading" tabindex="-1">${heading}</h1></header>`;
    if(view==='avatars'){
      root.innerHTML=header+`<div class="np-subview np-avatar-subview"><div class="np-avatar-tools"><div class="np-subhead"><span id="npAvatarLabel">${this.npEscape(a.name)}</span><button type="button" class="np-text" onclick="App.npRandom()">${this.npIcon('shuffle')} Random</button></div><div class="np-chips" aria-label="Avatar categories">${['All','Animals','Fantasy','Icons'].map(c=>`<button type="button" class="np-chip" data-category="${c}" aria-pressed="${n.category===c}" onclick="App.npSetCategory(this.dataset.category)">${c}</button>`).join('')}</div></div><div class="np-avatar-scroll" id="npAvatarScroll" tabindex="0" aria-label="Avatar choices"><div id="npGrid" class="np-grid">${this.npOptions()}</div><button id="npMoreAvatars" type="button" class="np-text np-more" aria-controls="npGrid" aria-expanded="false" onclick="App.npToggleAvatars()">More avatars</button><details class="np-custom" id="npCustom"${n.avatarUrl?' open':''}><summary>Custom image <span aria-hidden="true">+</span></summary><label for="npUrlInput" class="np-label">Image URL</label><div class="np-url"><input type="url" id="npUrlInput" class="np-input" inputmode="url" maxlength="2048" autocomplete="off" placeholder="https://example.com/avatar.png" value="${this.npEscape(n.avatarUrl)}" oninput="App.npSetUrl(this.value)" onchange="App.npPreviewUrl()"><button type="button" class="np-text" onclick="App.npPreviewUrl()">Preview</button></div><div class="np-custom-preview"><span id="npAvatar" class="np-face np-small" style="--avatar-color:${a.bg}"><span id="npEmoji">${this.npAvatarArt(a.name)}</span><img id="npImage" hidden alt="" referrerpolicy="no-referrer" onload="App.npImageState(this,true)" onerror="App.npImageState(this,false)"></span><p id="npUrlMessage" class="np-muted" role="status">Optional HTTPS image link.</p></div><button type="button" class="np-text" onclick="App.npSetAvatar(App._np.avatarName)">Remove custom image</button></details></div><div class="np-avatar-footer"><button type="button" class="np-save" onclick="App.npCloseSubview(true)">Use avatar</button></div></div>`;this.npUpdateAvatarGrid();
    }else if(view==='theme'){
      root.innerHTML=header+`<div class="np-subview"><div class="np-theme-preview" id="npArt" style="--preview-accent:${theme.color}"><span id="npSwatch" style="background:${theme.color}"></span><strong id="npThemeName">${this.npEscape(theme.name)}</strong><small>Profile accent</small></div><div class="np-theme-grid">${Config.ACCENT_PRESETS.map(t=>`<button type="button" class="np-theme-choice" data-theme="${this.npEscape(t.id)}" aria-pressed="${t.id===theme.id}" onclick="App.npSetTheme(this.dataset.theme)"><span class="np-color" style="--theme-color:${t.color}">${this.npIcon('check')}</span><span>${this.npEscape(t.name)}</span></button>`).join('')}</div><button type="button" class="np-save" onclick="App.npCloseSubview(true)">Apply theme</button></div>`;
    }else{
      root.innerHTML=header+`<form class="np-editor" id="npForm" novalidate onsubmit="event.preventDefault();App.${editing?'saveProfilePage':'createProfile'}()"><div class="np-identity"><button type="button" class="np-change-face" aria-label="Change avatar" onclick="App.npOpenSubview('avatars')">${this.npFace(n,'np-large')}<span class="np-edit-bubble">${this.npIcon('edit')}</span></button><button type="button" class="np-text" onclick="App.npOpenSubview('avatars')">Change avatar</button><span class="np-muted">${primary?'Primary profile':'Secondary profile'}</span></div><div class="np-fields"><label class="np-label" for="npName">Profile name</label><input id="npName" class="np-input" name="profileName" required maxlength="40" autocomplete="off" placeholder="Enter a name" value="${this.npEscape(n.name)}" oninput="App.npSetName(this.value)"><div class="np-personal"><h2>Personalization</h2><button type="button" class="np-setting" onclick="App.npOpenSubview('theme')">${this.npIcon('palette')}<span><strong>Appearance</strong><small>${this.npEscape(theme.name)}</small></span><i class="np-swatch" style="background:${theme.color}"></i>${this.npIcon('chevron')}</button>${!primary?`<label class="np-setting np-sharing"><span><strong>Use primary addons</strong><small>Share the main profile's addon setup.</small></span><span class="np-switch"><input type="checkbox" ${n.usePrimaryAddons?'checked':''} onchange="App.npSetPrimaryAddons(this.checked)"><span aria-hidden="true"></span></span></label>`:''}</div><p id="npError" class="np-error" role="alert" hidden></p><button id="npSave" type="submit" class="np-save">${editing?'Save changes':'Create profile'}</button></div></form>`;
    }
    this.npRefresh();
    this.npEl('addProfileScreen').scrollTop=0;
  },

    npMessage(message=''){const e=this.npEl('npError');if(e){e.textContent=message;e.hidden=!message;}},

    npRefresh(){
    const n=this._np;if(!n)return;const a=Config.AVATAR_CATALOG.find(a=>a.name===n.avatarName)||Config.AVATAR_CATALOG[0],t=Config.ACCENT_PRESETS.find(p=>p.id===n.accentId)||Config.ACCENT_PRESETS[0],url=this.npUrl(n.avatarUrl);
    const av=this.npEl('npAvatar'),art=this.npEl('npArt'),sw=this.npEl('npSwatch'),im=this.npEl('npImage'),em=this.npEl('npEmoji'),label=this.npEl('npAvatarLabel'),tn=this.npEl('npThemeName');
    if(em)em.innerHTML=this.npAvatarArt(a.name);if(av)av.style.setProperty('--avatar-color',a.bg);if(art)art.style.setProperty('--preview-accent',t.color);if(sw)sw.style.backgroundColor=t.color;if(tn)tn.textContent=t.name;if(label)label.textContent=url?'Custom image':a.name;
    if(im&&em){if(!url){im.hidden=true;em.hidden=false;im.removeAttribute('src');}else if(im.getAttribute('src')!==url){im.hidden=true;em.hidden=false;im.setAttribute('src',url);}}
    const root=this.npEl('addProfileRoot');if(root){root.querySelectorAll('[data-avatar]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.avatar===n.avatarName&&!n.avatarUrl)));root.querySelectorAll('[data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===t.id)));}
  },

    npSetName(v){if(!this._np)return;this._np.name=v;const a=this.npEl('npPreviewName'),b=this.npEl('npChars');if(a)a.textContent=v.trim()||'New profile';if(b)b.textContent=v.length+'/40';this.npMessage();},

    npSetCategory(c){if(!this._np||!['All','Animals','Fantasy','Icons'].includes(c))return;this._np.category=c;this._npExpanded=false;const root=this.npEl('addProfileRoot');this.npUpdateAvatarGrid();this.npEl('npAvatarScroll')?.scrollTo(0,0);if(root)root.querySelectorAll('[data-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===c)));},

    npSetUrl(v){if(!this._np)return;this._np.avatarUrl=v.trim();this.npMessage();},

    npPreviewUrl(){if(!this._np)return false;const raw=this._np.avatarUrl,url=this.npUrl(raw),e=this.npEl('npUrlMessage');if(e)e.textContent=raw&&!url?'Enter a valid HTTPS image link.':url?'Loading image preview…':'Use an HTTPS image link.';this.npRefresh();const im=this.npEl('npImage');if(url&&im&&im.complete)this.npImageState(im,im.naturalWidth>0);return !raw||!!url;},

    npImageState(im,ok){if(im!==this.npEl('npImage')||!this._np||im.getAttribute('src')!==this.npUrl(this._np.avatarUrl))return;im.hidden=!ok;const em=this.npEl('npEmoji'),m=this.npEl('npUrlMessage');if(em)em.hidden=ok;if(m)m.textContent=ok?'Custom image preview is ready.':'Image unavailable. The built-in avatar will be used as a fallback.';},

    npSetAvatar(name){if(!this._np||!Config.AVATAR_CATALOG.some(a=>a.name===name))return;this._np.avatarName=name;this._np.avatarUrl='';const i=this.npEl('npUrlInput'),m=this.npEl('npUrlMessage');if(i)i.value='';if(m)m.textContent='Use an HTTPS image link.';this.npMessage();if(this._npView==='avatars'&&!this.npEl('npGrid')?.querySelector('[data-avatar="'+name+'"]'))this.npUpdateAvatarGrid();this.npRefresh();},

    npRandom(){if(!this._np)return;const n=this._np,items=Config.AVATAR_CATALOG.filter(a=>(n.category==='All'||this.npCategory(a)===n.category)&&a.name!==n.avatarName);if(items.length)this.npSetAvatar(items[Math.floor(Math.random()*items.length)].name);},

    npSetTheme(id){if(this._np&&Config.ACCENT_PRESETS.some(t=>t.id===id)){this._np.accentId=id;this.npMessage();this.npRefresh();}},

    npSetPrimaryAddons(v){if(this._np)this._np.usePrimaryAddons=!!v;},

    npDraft(){
    const n=this._np;if(!n)return null;const name=String(n.name||'').trim(),avatarUrl=this.npUrl(n.avatarUrl);
    if(!name||name.length>40){this.npMessage('Enter a profile name between 1 and 40 characters.');this.npEl('npName')?.focus();return null;}
    if(n.avatarUrl&&!avatarUrl){this.npOpenSubview('avatars');const custom=this.npEl('npCustom');if(custom)custom.open=true;this.npPreviewUrl();this.npEl('npUrlInput')?.focus();return null;}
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

    openManageProfilesModal(){
    if(this.npEl('modalRoot')?.querySelector('.modal-card'))this.closeModal();
    this.showProfilePicker();
    if(!Storage.getProfiles().length)return;
    this.npManageMode(true);
    this.npEl('npManageHeading')?.focus();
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
        this._npView = 'editor';
        this._npSubviewSnapshot = null;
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
    deleteProfile(id){
    const profiles=Storage.getProfiles(),target=profiles.find(p=>p.id===id);if(profiles.length<=1||!target)return;
    const next=profiles.filter(p=>p.id!==id)[0];
    this._npDeleteId=id;
    this.openModal(`<div class="np-delete-dialog"><span class="np-delete-icon">${this.npIcon('trash')}</span><h3 class="modal-title">Delete profile?</h3><p><strong>${this.npEscape(target.name)}</strong> and its local watch history, library and preferences will be permanently removed.</p>${target.isPrimary?`<p class="np-delete-warning">${this.npEscape(next.name)} will become primary. The current primary’s addon list will be transferred to that profile.</p>`:''}<div class="np-dialog-actions"><button type="button" class="np-text" onclick="App.npCancelDelete()">Cancel</button><button type="button" class="np-delete-btn" onclick="App.deleteProfileConfirmed(App._npDeleteId)">Delete</button></div></div>`);
    const card=this.npEl('modalRoot')?.querySelector('.modal-card');if(card){card.classList.add('np-delete-card');card.parentElement?.classList.add('np-delete-backdrop');}
  },

    npCancelDelete(){this._npDeleteId=null;this.closeModal();},

    deleteProfileConfirmed(id){
    if(id!==this._npDeleteId)return;this._npDeleteId=null;this.closeModal();this._doDeleteProfile(id);
  },

    _doDeleteProfile(id) {
        const profiles = Storage.getProfiles();
        if (profiles.length <= 1) return false;
        const target = profiles.find(p => p.id === id);
        if (!target) return false;
        const fail = (msg) => {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg || 'Could not delete profile. Check device storage.', 'error'); } catch (e) {}
            return false;
        };
        const profilesKey = typeof Storage._profilesKey === 'function' ? Storage._profilesKey() : null;
        let beforeProfilesRaw = null;
        if (profilesKey) {
            try { beforeProfilesRaw = localStorage.getItem(profilesKey); } catch (e) { beforeProfilesRaw = null; }
        }
        const beforeProfiles = profiles.map(p => ({ ...p }));
        const remaining = profiles.filter(p => p.id !== id).map(p => ({ ...p }));
        const wasPrimary = !!target.isPrimary;
        const wasActive = Storage.getActiveProfileId() === id;
        const next = (wasPrimary && remaining.length) ? remaining[0] : null;
        let primaryAddons = null;
        let beforeNextAddonsRaw = null;
        let transferredAddons = false;
        if (wasPrimary) {
            try { primaryAddons = Storage.getAddons(id) || []; } catch (e) { primaryAddons = []; }
        }
        if (next) {
            try { beforeNextAddonsRaw = localStorage.getItem('ganime_addons_' + next.id); } catch (e) { beforeNextAddonsRaw = null; }
        }
        const restoreNextAddons = () => {
            if (!next || !transferredAddons) return;
            try {
                if (beforeNextAddonsRaw === null) localStorage.removeItem('ganime_addons_' + next.id);
                else localStorage.setItem('ganime_addons_' + next.id, beforeNextAddonsRaw);
            } catch (e) {}
        };
        const rollback = () => {
            restoreNextAddons();
            if (profilesKey && beforeProfilesRaw !== null) {
                try { localStorage.setItem(profilesKey, beforeProfilesRaw); return; } catch (e) {}
            }
            try { Storage.saveProfiles(beforeProfiles); } catch (e) {}
        };
        /* Promote first remaining to primary (flag + sharing off)
           BEFORE writing its addon list, so saveAddons resolves
           to its own key, not the old primary's. */
        if (wasPrimary && next) {
            const wasSharing = !!next.usePrimaryAddons;
            next.isPrimary = true;
            next.usePrimaryAddons = false;
            if (Storage.saveProfiles(remaining) === false) return fail('Could not update profiles. Nothing was deleted.');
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
                if (Storage.saveAddons(merged, next.id) === false) {
                    rollback();
                    return fail('Could not transfer primary add-ons. Delete cancelled.');
                }
                transferredAddons = true;
            }
        } else {
            if (Storage.saveProfiles(remaining) === false) return fail('Could not update profiles. Nothing was deleted.');
        }
        /* Sync tombstone (2026-10-26): record ONLY after required
           writes succeed, and roll back if the tombstone itself
           cannot be persisted so the profile never silently
           resurrects on the next cloud sync. */
        if (typeof Sync !== 'undefined' && Sync.recordDeleted) {
            let tombOk = false;
            try { tombOk = Sync.recordDeleted('profiles', id, id) !== false; } catch (e) { tombOk = false; }
            if (!tombOk) {
                rollback();
                return fail('Could not save deletion marker. Delete cancelled.');
            }
        }
        for (const key of ['ganime_settings_', 'ganime_addons_', 'ganime_watched_', 'ganime_locallib_', 'ganime_tracking_', 'ganime_mylist_', 'ganime_resume_web_', 'ganime_unwatched_', 'ganime_cw_dismissed_', 'ganime_settings_ts_', 'ganime_mylist_ts_']) {
            try { localStorage.removeItem(key + id); } catch (e) {}
        }
        /* Purge this profile's TrackStore rows + queued tracker
           pushes (scoped by pid; other profiles untouched). */
        try { if (typeof TrackStore !== 'undefined' && TrackStore.deleteProfileData) TrackStore.deleteProfileData(id, (typeof Tracker !== 'undefined' && Tracker._scope) ? Tracker._scope().uid : null).catch(() => {}); } catch (e) {}
        try { if (typeof Tracker !== 'undefined' && Tracker.dropProfileOutbox) Tracker.dropProfileOutbox(id).catch(() => {}); } catch (e) {}
        /* Delete-done rule (2026-10-26 fix): push immediately so
           the tombstone reaches the cloud right away. */
        try { if (typeof Sync !== 'undefined' && Sync.pushOnly) Sync.pushOnly().catch(() => {}); } catch (e) {}
        if (wasActive) {
            Storage.clearActiveProfileId();
            this.closeModal();
            const left = Storage.getProfiles();
            if (!left.length) { this.openAddProfile(); return true; }
            this.showProfilePicker();
            return true;
        }
        this.renderProfiles();
        this.openManageProfilesModal();
        return true;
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
