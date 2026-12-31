// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Theme / settings effects ---------- */
    applyTheme() {
        const settings = Storage.getSettings();
        const preset = Config.ACCENT_PRESETS.find(p => p.id === settings.accentId) || Config.ACCENT_PRESETS[0];
        const rootStyle = document.documentElement.style;
        for (const [token, value] of Object.entries({
            '--bg-surface': preset.background, '--bg-card': preset.surface,
            '--bg-elevated': preset.surface, '--text-primary': preset.text
        })) {
            if (value) rootStyle.setProperty(token, value);
            else rootStyle.removeProperty(token);
        }
        document.documentElement.style.setProperty('--accent', preset.color);
        document.documentElement.style.setProperty('--accent-secondary', preset.secondary);
        document.documentElement.style.setProperty('--accent-glow', preset.color + '44');
        document.documentElement.style.setProperty('--on-accent', (typeof UI !== 'undefined' && UI.bestOnAccent) ? UI.bestOnAccent(preset.color) : ((preset.surface || preset.id === 'white' || preset.id === 'amber') ? '#101418' : '#ffffff'));
        document.body.classList.toggle('hero-card-mode', settings.heroStyle === 'card');
        document.body.classList.toggle('hide-home-hero', settings.showHero === false);
        document.body.classList.toggle('landscape-catalog', settings.globalCatalogOrientation === 'landscape');
        document.body.classList.toggle('amoled-black', !!settings.amoledBlack);
        document.body.classList.toggle('accent-gradient', !!settings.accentGradient);

        const num=(v,d,min,max)=>Number.isFinite(Number(v))?Math.max(min,Math.min(max,Number(v))):d;
        const width=num(settings.homePosterWidth,126,104,140);
        rootStyle.setProperty('--mh-poster-width',width+'px');
        rootStyle.setProperty('--mh-landscape-width',(width*180/110)+'px');
        rootStyle.setProperty('--mh-poster-radius',num(settings.homePosterRadius,12,0,16)+'px');
        rootStyle.setProperty('--mh-poster-gap',num(settings.homePosterGap,12,8,20)+'px');
        document.body.dataset.mhHeroHeight=['compact','standard','expanded'].includes(settings.homeHeroHeight)?settings.homeHeroHeight:'standard';
        document.body.dataset.mhGrid=['adaptive','large','dense'].includes(settings.homeGridDensity)?settings.homeGridDensity:'adaptive';
        document.body.classList.toggle('mh-hide-poster-labels',settings.homePosterLabels===false);
        document.body.classList.toggle('mh-hide-poster-meta',settings.homePosterMetadata===false);
        document.body.classList.toggle('mh-hide-cw-progress',settings.homeCwProgress===false);
        const nav = document.getElementById('floatingNav');
        const viewport = document.getElementById('appViewport');
        if (nav && viewport) {
            const isTop = settings.navBarPosition === 'top';
            nav.classList.toggle('pos-top', isTop);
            nav.classList.toggle('glass-off', settings.liquidGlassTab === false);
            document.body.classList.toggle('glass-off', settings.liquidGlassTab === false);
            nav.classList.toggle('pos-bottom', !isTop);
            viewport.classList.toggle('nav-top-pad', isTop);
        }
        const liveTvTab = document.getElementById('navTabLiveTv');
        if (liveTvTab) {
            liveTvTab.classList.toggle('hidden', !(settings.liveTvConfigured && settings.showLiveTvInNav));
        }
    },

    updateSetting(key, value) {
        if (Storage.updateSetting(key, value) === false) {
            if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not save setting. Check device storage.', 'error');
            return false;
        }
        if(['libraryDefaultSource','libraryLayout','libraryRemember'].includes(key)){this._libContextKey=null;if(key==='libraryLayout')Storage.updateSetting('libraryViews',{});if(key==='libraryDefaultSource')Storage.updateSetting('libraryLastSource',value);}
        this.applyTheme();
        if (['showContinueWatching','continueWatchingStyle','cwShowTitle','cwShowBadge','homeCwProgress'].includes(key)) this.renderContinueWatching();
        if (key==='homeHeroSource')this.heroIndex=0;
        if (key.startsWith('homeHero')||['showHero','heroStyle','heroTrailerAutoplay','heroTrailerSound','heroTrailerDelay','dynamicBackgroundColor'].includes(key)){
            if(this.currentScreen==='screen-home')this.renderHero();else this.homeStopHero();
        }
        if(['globalCatalogOrientation','homeLibraryBadge'].includes(key)){this.renderCollections();this.renderRails();}
        if(key==='homeLibraryBadge'||key==='globalCatalogOrientation')this.searchReady=false;
        if(['subtitleSize','subtitleOffset','subtitleBgTransparency','subtitleBold','subtitleShadow','subtitleOutlineBlur','subtitleBgPerLine'].includes(key)&&typeof PlayerPlus!=='undefined'&&PlayerPlus.applySubtitleCSS)PlayerPlus.applySubtitleCSS();
        if(['nightMode','volumeBoost'].includes(key)&&typeof PlayerPlus!=='undefined'&&PlayerPlus.applyAudioSettings)PlayerPlus.applyAudioSettings();
        if (['homePosterWidth','homePosterRadius','globalCatalogOrientation'].includes(key) && this.updatePosterPreview) this.updatePosterPreview();
        if(key==='aniskipEnabled'&&value===false){const b=typeof document!=='undefined'&&document.getElementById?document.getElementById('aniskipBtn'):null;if(b)b.style.display='none';}
        return true;
    },

    setAccent(accentId) {
        this.updateSetting('accentId', accentId);
        this.renderSettings();
    },

    /* ---------- Modals ---------- */
    openModal(html) {
        const root = document.getElementById('modalRoot');
        /* P2 a11y: remember trigger for focus return, label
           dialog from its .modal-title when present. */
        this._modalReturnFocus = document.activeElement || null;
        root.innerHTML = `
            <div class="modal-backdrop" onclick="if(event.target===this) App.closeModal()">
                <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1">${html}</div>
            </div>`;
        const card = root.querySelector('.modal-card');
        const title = card && card.querySelector('.modal-title');
        if (title) title.id = 'modalTitle';
        else if (card) card.removeAttribute('aria-labelledby');
        this._bindModalKeys();
        const first = card && card.querySelector('input, select, textarea, button:not([disabled])');
        try { (first || card).focus(); } catch (e) {}
    },

    _bindModalKeys() {
        if (this._modalKeysBound) return;
        this._modalKeysBound = true;
        document.addEventListener('keydown', ev => {
            const card = document.querySelector('#modalRoot .modal-card');
            if (!card) return;
            if (ev.key === 'Escape') { ev.preventDefault(); this.closeModal(); return; }
            if (ev.key !== 'Tab') return;
            const focusable = [...card.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
                .filter(el => el.offsetParent !== null || el === document.activeElement);
            if (!focusable.length) { ev.preventDefault(); card.focus(); return; }
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
            else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
            else if (!card.contains(document.activeElement)) { ev.preventDefault(); first.focus(); }
        });
    },

    closeModal() {
        try { if (typeof this.simklStopAutoPoll === 'function') this.simklStopAutoPoll(); } catch (e) {}
        document.getElementById('modalRoot').innerHTML = '';
        const back = this._modalReturnFocus;
        this._modalReturnFocus = null;
        try { if (back && document.contains(back)) back.focus(); } catch (e) {}
    }
});
