// App feature module — loaded in index.html order.
Object.assign(App, {
    /* --- General tab --- */
    pageLayout() {
        const s = Storage.getSettings();
        const themes = Config.ACCENT_PRESETS.map(p => `
            <button class="theme-choice ${s.accentId === p.id ? 'active' : ''}" onclick="App.setAccent('${this._sid(p.id)}')">
                <span class="theme-dot" style="background:${p.color}">${s.accentId === p.id ? '✓' : ''}</span>
                <span class="theme-name">${this.esc(p.name)}</span>
                <span class="theme-bar" style="background:${p.color}"></span>
            </button>
        `).join('');
        return `
            ${this.backHeader('Layout')}
            <div class="section-label">THEME</div>
            <div class="settings-group"><div class="theme-grid">${themes}</div></div>
            <div class="section-label">DISPLAY</div>
            <div class="settings-group">
                ${this.sToggle('amoledBlack', 'AMOLED Black', 'Use pure black backgrounds for OLED screens.')}
                ${this.sSelect('navBarPosition', 'Navigation Bar Position', ['bottom', 'top'])}
                ${this.sToggle('liquidGlassTab', 'Liquid Glass Tab Bar', 'Glass effect on the floating navigation bar')}
            </div>
            <div class="section-label">HOME & DETAILS</div>
            <div class="settings-group">
                ${this.sSelect('heroStyle', 'Hero Style', ['full_bleed', 'card'])}
                ${this.sToggle('showHero', 'Show featured anime on Home')}
                ${this.sRow('Collections', 'Create custom catalog groupings with folders shown on Home.', "App.collectionPicker()")}
                ${this.sToggle('showContinueWatching', 'Show Continue Watching')}
                ${this.sSelect('continueWatchingStyle', 'Continue Watching cards', ['cinema', 'wide', 'poster'])}
                ${this.sSelect('globalCatalogOrientation', 'Catalogue artwork', ['portrait', 'landscape'])}
            </div>
            <div class="section-label">STREAMS</div>
            <div class="settings-group">
                ${this.sToggle('streamsSearchBar', 'Search stream results')}
            </div>
            <div class="section-label">DETAIL PAGE</div>
            <div class="settings-group">
                <label class="setting-row">Episode layout <select class="setting-select" onchange="Storage.saveEpDesign(this.value)">
                    ${['minimal', 'details'].map(mode => `<option ${Storage.getEpDesign() === mode ? 'selected' : ''}>${mode}</option>`).join('')}
                </select></label>
            </div>`;
    },

    pagePlayback() {
        const langs = ['Device language', 'English', 'Japanese', 'Hindi'];
        const subLangs = ['None', 'English', 'Japanese', 'Hindi'];
        return `
            ${this.backHeader('Playback')}
            <div class="section-label">PLAYER</div>
            <div class="settings-group">
                ${this.sToggle('autoFullscreen', 'Auto Fullscreen on Play', 'Enter fullscreen the moment a stream starts — tap ⛶ or press F to leave it.')}
                ${this.sToggle('swipeToSeek', 'Swipe to Seek', 'Horizontal swipe scrubs, with haptic ticks')}
                ${this.sToggle('privateViewing', 'Private Viewing', 'Keep this session out of history and tracking')}
                ${this.sSlider('seekInterval', 'Seek Interval', 5, 30, 's')}
            </div>
            <div class="section-label">ANIME SKIPPING</div>
            <div class="settings-group">
                ${this.sRow('AniSkip Service', '', "App.openSettingsPage('aniskip')")}
            </div>
            <div class="section-label">SUBTITLE AND AUDIO</div>
            <div class="settings-group">
                ${this.sSelect('preferredAudioLanguage', 'Preferred Audio Language', langs)}
                ${this.sSelect('secondaryAudioLanguage', 'Secondary Audio Language', subLangs)}
                ${this.sSelect('preferredSubtitleLanguage', 'Preferred Subtitle Language', subLangs)}
                ${this.sToggle('preferredLanguagesOnly', 'Show Only Preferred Languages', 'Only show subtitles matching your preferred subtitle languages.')}
            </div>
            <div class="section-label">SUBTITLE RENDERING</div>
            <div class="settings-group">
                ${this.sSlider('subtitleSize', 'Subtitle Size', 10, 30, 'sp')}
                ${this.sSlider('subtitleBgTransparency', 'Subtitle Background Tint', 0, 100, '%')}
            </div>`;
    },

    /* Integrations (TMDB / MDBList / Connected Services) are a
       FUTURE settings round (his call, 2026-10-24) — the pages
       were removed with the MORE row, not just hidden. */

    /* AniSkip Service page (2026-10-24): every anime-skipping
       option. AniSkip's API returns community-voted intervals
       keyed by MAL ID + episode: op / mixed-op (opening),
       ed / mixed-ed (ending), recap. The player honours these
       toggles — button vs auto-skip per type. */
    pageAniskip() {
        return `
            ${this.backHeader('AniSkip Service')}
            <div class="settings-group">
                ${this.sInfo('Service', 'api.aniskip.com')}
                ${this.sToggle('aniskipEnabled', 'Enable AniSkip', 'Fetch community skip intervals for episodes.')}
                ${this.sToggle('aniskipAutoOp', 'Auto-skip Opening', 'Jump past the opening automatically instead of showing the button.')}
                ${this.sToggle('aniskipAutoEd', 'Auto-skip Ending', 'Jump past the ending automatically instead of showing the button.')}
                ${this.sToggle('aniskipAutoRecap', 'Auto-skip Recap', 'Jump past the previous-episode recap automatically.')}
                ${this.sToggle('aniskipRecap', 'Detect Recaps', 'Include recap intervals at all — off means recaps are never offered.')}
                ${this.sToggle('aniskipShowButton', 'Show Skip Button', 'When auto-skip is off for a type, show its Skip button inside the interval.')}
            </div>`;
    },

    openComingSoon(name) {
        this.openModal(`
            <h3 class="modal-title">${name}</h3>
            <p class="text-secondary">This page is mapped and arrives in a later settings round — the row is exactly where the real app keeps it.</p>
            <button class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    connectProvider(name) {
        if (name === 'AniList') { this.connectAnilistOneClick(); return; }
        if (name === 'Simkl') { this.connectSimklOneClick(); return; }
        if (name === 'MyAnimeList') { this.connectMalOneClick(); return; }
    },

});
