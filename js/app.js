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
        // Preserve fresh-tab versus refresh routing independently of animation.
        let seen = false;
        try {
            seen = !!(sessionStorage.getItem('ganime_boot_seen') || sessionStorage.getItem('ganime_splash_played'));
            sessionStorage.setItem('ganime_boot_seen', '1');
        } catch (e) {}
        const proceed = async () => {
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
                   a FRESH tab landing (first boot in this tab) always goes to the profile picker page for
                   a session (account or guest), never straight
                   into Home, no matter how many profiles there
                   are — and to the gate when there is no session.
                   A REFRESH in the same tab is different: it
                   resumes where you were (Home stays Home, picker
                   stays picker), which is the 2026-10-24 resume
                   behaviour he saw yesterday inside a profile.
                   `seen` records whether this tab has previously booted. */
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
        proceed();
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
        if (window.matchMedia && !window.matchMedia('(pointer: fine)').matches) return;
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
        // Let vertical page scrolling flow naturally at horizontal rail edges.
        if (ev.deltaY < 0 && row.scrollLeft <= 0) return;
        if (ev.deltaY > 0 && row.scrollLeft + row.clientWidth >= row.scrollWidth - 1) return;
        row.scrollLeft += ev.deltaY;
        if (ev.preventDefault) ev.preventDefault();
    },

    /* Touch long-press on poster cards (Fix 12): the mobile
       counterpart of the desktop hover panel — a small action
       sheet instead of navigation. */
    bindTouchLongPress() {
        if(this._lpBound)return;this._lpBound=true;
        let timer=null,start=null,point=null,fired=false,suppress=null;
        const cardFor=target=>target?.closest?.('.poster-card[data-tid],.result-row[data-tid],.mh-lib-list-card[data-lib-tid]');
        const clear=()=>{if(timer)clearTimeout(timer);timer=null;start=null;point=null;fired=false;};
        document.addEventListener('touchstart',ev=>{
            clear();if(ev.touches.length!==1)return;
            const card=cardFor(ev.target);
            if(!card||card.classList.contains('mh-lib-legacy')||ev.target.closest('button,input,a,summary'))return;
            const id=card.dataset.tid||card.dataset.libTid,t=this.titleById(id);
            if(!t||t.isPlaceholder||/^local_/.test(id))return;
            start=card;point={x:ev.touches[0].clientX,y:ev.touches[0].clientY};
            timer=setTimeout(()=>{timer=null;if(!start?.isConnected)return;fired=!!this.openPosterActions(id,start);if(fired)suppress={card:start,until:Date.now()+900};},550);
        },{passive:true});
        document.addEventListener('touchmove',ev=>{if(!start)return;if(ev.touches.length!==1||Math.hypot(ev.touches[0].clientX-point.x,ev.touches[0].clientY-point.y)>8)clear();},{passive:true});
        document.addEventListener('touchcancel',clear,{passive:true});
        document.addEventListener('touchend',ev=>{if(fired&&ev.cancelable)ev.preventDefault();clear();},{passive:false});
        document.addEventListener('contextmenu',ev=>{if(start&&cardFor(ev.target)===start)ev.preventDefault();});
        document.addEventListener('click',ev=>{if(suppress&&Date.now()<suppress.until&&suppress.card.contains(ev.target)){ev.preventDefault();ev.stopImmediatePropagation();suppress=null;}},true);
    },

    openPosterActions(id,anchor) {
        const t=this.titleById(id);
        if(!anchor?.isConnected||!t||t.isPlaceholder||/^local_/.test(id)||anchor.classList.contains('mh-lib-legacy'))return null;
        const status=Storage.getLocalEntry(id)?.status||null;
        const statuses=['Watching','Plan to Watch','Completed','On Hold','Dropped','Rewatching'];
        return this.openPopover({anchor,id:'posterActionsPopover',ariaLabel:t.title+' actions',selected:status,items:[
            {label:'Open details',onClick:()=>this.openDetails(id)},
            {divider:true},
            ...statuses.map(value=>({value,label:value,onClick:()=>{
                const latest=this.titleById(id);if(!latest||latest.isPlaceholder)return;
                Storage.setLocalStatus(id,value,this.titleMeta(latest));
                if(this.currentScreen==='screen-library')this.renderLibrary();
                else if(this.currentScreen==='screen-home')this.renderContinueWatching();
            }}))
        ]});
    },

    /* Universal origin-anchored popover controller (Audit 03 UI consistency).
       Portaled to document.body so cards/rails with overflow:hidden never clip it. */
    _activePopover: null,
    _closingPopover: null,
    closePopover(restoreFocus = false, immediate = false) {
        const state = this._activePopover;
        if (!state) {
            if (immediate) this._closingPopover?.finish(false);
            return;
        }
        this._closingPopover?.finish(false);
        this._activePopover = null;
        if (state.raf) cancelAnimationFrame(state.raf);
        if (state.openRaf) cancelAnimationFrame(state.openRaf);
        document.removeEventListener('pointerdown', state.outside, true);
        document.removeEventListener('keydown', state.keydown, true);
        window.removeEventListener('resize', state.reposition);
        window.removeEventListener('scroll', state.reposition, true);
        window.visualViewport?.removeEventListener('resize', state.reposition);
        window.visualViewport?.removeEventListener('scroll', state.reposition);
        state.anchor?.setAttribute('aria-expanded', 'false');
        const el = state.el;
        let done = false, timer;
        const closing = {el,anchor:state.anchor,id:state.id,finish: (allowRestore = true) => {
            if (done) return;
            done = true; clearTimeout(timer); el.remove();
            if (this._closingPopover === closing) this._closingPopover = null;
            if (allowRestore && restoreFocus && !this._activePopover && state.anchor?.isConnected && state.anchor.getClientRects().length) {
                state.anchor.focus({preventScroll:true});
            }
        }};
        this._closingPopover = closing;
        state.onClose?.();
        if (immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !el.isConnected) {
            closing.finish(); return;
        }
        el.inert = true;
        el.setAttribute('aria-hidden','true');
        el.classList.remove('is-open');
        el.classList.add('is-closing');
        el.addEventListener('transitionend', ev => { if (ev.target === el && ev.propertyName === 'opacity') closing.finish(); });
        timer = setTimeout(closing.finish, 260);
    },

    openPopover({ anchor, id = '', items = [], selected = null, ariaLabel = 'Menu', role = 'menu', align = 'auto', onSelect = null, onClose = null, className = '', contentHTML = '' } = {}) {
        if (!anchor?.isConnected || !anchor.getClientRects().length) return null;
        if (this._activePopover?.anchor === anchor && (!id || this._activePopover.id === id)) {
            this.closePopover(true); return null;
        }
        // Reopening the same anchored menu resumes its in-flight visual pose.
        const closing=this._closingPopover;
        const resume=closing?.anchor===anchor&&closing.id===id&&closing.el?.isConnected
            ? {transform:getComputedStyle(closing.el).transform,opacity:getComputedStyle(closing.el).opacity} : null;
        this.closePopover(false, true);
        this._closingPopover?.finish(false);
        const el = document.createElement('div');
        el.className = 'ui-popover' + (className ? ' ' + className : '') + (anchor.closest('#screen-profile') ? ' stage2-settings-popover' : '');
        if (id) el.id = id;
        el.setAttribute('role',role); el.setAttribute('aria-label',ariaLabel);
        const body = document.createElement('div'); body.className='ui-popover-body';
        if (contentHTML) body.innerHTML = contentHTML;
        else for (const item of items) {
            if (!item) continue;
            if (item.divider) {
                const hr = document.createElement('div'); hr.className='ui-popover-sep'; hr.setAttribute('role','separator'); body.appendChild(hr); continue;
            }
            const btn=document.createElement('button'); btn.type='button';
            const chosen=selected!==null && String(item.value)===String(selected);
            btn.className='ui-popover-item'+(item.danger?' is-danger':'')+(chosen?' is-selected':'');
            btn.setAttribute('role',role==='listbox'?'option':selected!==null?'menuitemradio':'menuitem');
            if(role==='listbox') btn.setAttribute('aria-selected',String(chosen));
            else if(selected!==null) btn.setAttribute('aria-checked',String(chosen));
            btn.disabled=!!item.disabled;
            const label=document.createElement('span'); label.className='ui-popover-label'; label.textContent=item.label; btn.appendChild(label);
            if(chosen){const mark=document.createElement('span');mark.className='ui-popover-check';mark.setAttribute('aria-hidden','true');mark.textContent='✓';btn.appendChild(mark);}
            btn.addEventListener('click',ev=>{ev.stopPropagation();if(!item.keepOpen)this.closePopover(false);if(typeof item.onClick==='function')item.onClick(ev);else onSelect?.(item.value,item);});
            body.appendChild(btn);
        }
        el.appendChild(body); document.body.appendChild(el);
        const state={el,anchor,id,onClose,raf:0,openRaf:0,outside:null,keydown:null,reposition:null};
        this._activePopover=state;
        const place=()=>{
            if(this._activePopover!==state)return;
            if(!anchor.isConnected || !anchor.getClientRects().length){this.closePopover(false,true);return;}
            const rect=anchor.getBoundingClientRect(), vv=window.visualViewport, pad=12, gap=6;
            const vx=vv?.offsetLeft||0, vy=vv?.offsetTop||0, vw=vv?.width||window.innerWidth, vh=vv?.height||window.innerHeight;
            const x0=vx+pad,x1=vx+vw-pad; let y0=vy+pad,y1=vy+vh-pad;
            if(rect.bottom<vy || rect.top>vy+vh || rect.right<vx || rect.left>vx+vw){this.closePopover(false,true);return;}
            const dock=document.getElementById('floatingNav');
            if(dock?.getClientRects().length && getComputedStyle(dock).visibility!=='hidden'){
                const d=dock.getBoundingClientRect();
                if(d.height>0 && d.width>0 && d.bottom>y0 && d.top<y1){
                    if((d.top+d.bottom)/2 < vy+vh/2)y0=Math.max(y0,d.bottom+gap);
                    else y1=Math.min(y1,d.top-gap);
                }
            }
            const maxW=Math.max(1,x1-x0); el.style.maxWidth=maxW+'px';
            el.style.minWidth=Math.min(Math.max(rect.width,168),maxW)+'px';
            const popW=el.offsetWidth;
            let left=align==='end'?rect.right-popW:align==='start'?rect.left:(rect.left+popW>x1?rect.right-popW:rect.left);
            left=Math.max(x0,Math.min(left,x1-popW));
            body.style.maxHeight='none';
            const chrome=el.offsetHeight-body.offsetHeight;
            const desired=Math.min(body.scrollHeight,340)+chrome;
            const below=Math.max(0,y1-rect.bottom-gap),above=Math.max(0,rect.top-gap-y0);
            const up=below<desired && above>below;
            const available=up?above:below;
            const panelH=Math.min(desired, Math.max(0,available)>=64?available:Math.max(0,y1-y0));
            if(panelH<chrome+24){this.closePopover(false,true);return;}
            body.style.maxHeight=Math.max(0,panelH-chrome)+'px';
            const popH=el.offsetHeight;
            let top=up?rect.top-gap-popH:rect.bottom+gap;
            top=Math.max(y0,Math.min(top,y1-popH));
            el.style.left=Math.round(left)+'px'; el.style.top=Math.round(top)+'px';
            const ox=(rect.left+rect.right)/2-left;
            const oy=(rect.top+rect.bottom)/2-top;
            el.style.transformOrigin=Math.round(ox)+'px '+Math.round(oy)+'px';
        };
        anchor.setAttribute('aria-expanded','true');
        if(id)anchor.setAttribute('aria-controls',id);
        state.outside=ev=>{if(!el.contains(ev.target)&&!anchor.contains(ev.target))this.closePopover(false);};
        state.keydown=ev=>{
            if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();this.closePopover(true);return;}
            if(ev.key==='Tab'){if(role!=='dialog')this.closePopover(false);return;}
            if(role==='dialog'||/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName||''))return;
            if(!['ArrowDown','ArrowUp','Home','End'].includes(ev.key))return;
            if(!el.contains(document.activeElement)&&document.activeElement!==anchor)return;
            const buttons=[...el.querySelectorAll('button:not([disabled])')];if(!buttons.length)return;
            ev.preventDefault();const i=buttons.indexOf(document.activeElement);
            const j=ev.key==='Home'?0:ev.key==='End'?buttons.length-1:ev.key==='ArrowDown'?(i+1)%buttons.length:(i<0?buttons.length-1:(i+buttons.length-1)%buttons.length);
            buttons[j].focus({preventScroll:true}); buttons[j].scrollIntoView({block:'nearest',inline:'nearest'});
        };
        state.reposition=()=>{if(!state.raf)state.raf=requestAnimationFrame(()=>{state.raf=0;place();});};
        document.addEventListener('pointerdown',state.outside,true);document.addEventListener('keydown',state.keydown,true);
        window.addEventListener('resize',state.reposition,{passive:true});window.addEventListener('scroll',state.reposition,{capture:true,passive:true});
        window.visualViewport?.addEventListener('resize',state.reposition,{passive:true});window.visualViewport?.addEventListener('scroll',state.reposition,{passive:true});
        place(); if(this._activePopover!==state)return null;
        if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)el.classList.add('is-open');
        else {
            if(resume){el.style.transition='none';el.style.transform=resume.transform;el.style.opacity=resume.opacity;}
            el.getBoundingClientRect();
            state.openRaf=requestAnimationFrame(()=>{
                state.openRaf=0;if(this._activePopover!==state)return;
                el.style.transition='';el.style.transform='';el.style.opacity='';el.classList.add('is-open');
            });
        }
        if(document.activeElement===anchor && anchor.matches(':focus-visible')){
            const target=el.querySelector('.is-selected:not([disabled])') || el.querySelector('button:not([disabled])');
            target?.focus({preventScroll:true});
        }
        return state;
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
        this.setAuthMode('signin', false);
        document.getElementById('authGateScreen').classList.remove('hidden');
    },

    showProfilePicker() {
        this.tbClose();
        if(typeof GAnimePlus!=='undefined')GAnimePlus.closeRandomPicker(false);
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
        this.npManageMode(false);
        document.getElementById('authGateScreen').classList.add('hidden');
        document.getElementById('addProfileScreen').classList.add('hidden');
        document.getElementById('appViewport').classList.add('hidden');
        document.getElementById('floatingNav').classList.add('hidden');
        document.getElementById('profilePickerScreen').classList.remove('hidden');
    },

};
