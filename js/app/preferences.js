// App feature module — loaded in index.html order.
Object.assign(App, {
    /* --- Appearance tab (consolidated from enhancements.js for b8) --- */
    pageAppearance() {
        const s = Storage.getSettings();
        const themes = Config.ACCENT_PRESETS.map(p => `
            <button type="button" class="theme-choice ${s.accentId === p.id ? 'active' : ''}" onclick="App.setAccent('${this._sid(p.id)}')">
                <span class="theme-dot" style="background:${p.color}">${s.accentId === p.id ? '✓' : ''}</span>
                <span class="theme-name">${this.esc(p.name)}</span>
            </button>
        `).join('');
        return `
            ${this.backHeader('Appearance')}
            <div class="mh-theme-preview"><span>Theme preview</span><div class="mh-theme-preview-body"><strong>GAnime</strong><div><span class="mh-theme-primary">Primary action</span><span class="mh-theme-secondary">Secondary</span></div><div class="mh-theme-track"><span></span></div></div><div class="mh-theme-dock">${['user', 'search', 'grid', 'info'].map(i => this._mhSettingsIcon(i)).join('')}<span>${this._mhSettingsIcon('palette')}</span></div></div>
            <div class="section-label">COLOR PALETTE</div>
            <div class="settings-group" data-setting-key="accentId"><div class="theme-grid">${themes}</div></div>
            <div class="section-label">DISPLAY</div>
            <div class="settings-group">
                ${this.sToggle('amoledBlack', 'AMOLED Black', 'Use pure black backgrounds for OLED screens.')}
                ${this.sSelect('navBarPosition', 'Navigation Bar Position', ['bottom', 'top'], 'Place the floating navigation bar at the bottom or top.')}
                ${this.sToggle('liquidGlassTab', 'Liquid Glass Tab Bar', 'Glass effect on the floating navigation bar.')}
            </div>
            <div class="section-label">APPEARANCE & POLISH</div>
            <div class="settings-group">
                ${this.sToggle('accentGradient', 'Accent Gradient', 'Subtle gradient sheen on primary buttons and active accents.')}
                ${this.sToggle('dynamicBackgroundColor', 'Dynamic Background Tint', 'Tints Home and Details with colors pulled from anime artwork.')}
                ${this.sSelect('glassLevel', 'Glass UI Style', ['off', 'dark', 'balanced', 'vivid'], 'Frosted glass intensity on navigation, sheets, and cards.')}
                ${this.sToggle('catalogAccentUnderline', 'Catalog Accent Underline', 'Shows an accent bar beneath Home row headings.')}
                ${this.sSelect('uiFontPreset', 'Interface Font', ['Default', 'System', 'Rounded', 'Mono'], 'Choose a built-in font family for the whole interface.')}
                <div class="setting-row" data-setting-key="customUiFont">
                    <div class="setting-text"><div class="setting-label">Custom Interface Font</div><div class="setting-desc">Import a local .ttf, .otf, or .woff2 font file.</div></div>
                    <div class="mh-row-order-controls">
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.importCustomFont('ui')">Import</button>
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.removeCustomFont('ui')">Reset</button>
                    </div>
                </div>
                <div class="setting-row" data-setting-key="customBgUrl">
                    <div class="setting-text"><div class="setting-label">Custom Background URL</div><div class="setting-desc">Optional https:// image URL behind screens.</div></div>
                    <input type="url" class="app-input ga-inline-inp" aria-label="Custom Background URL" placeholder="https://…" value="${this.esc(s.customBgUrl || '')}" onchange="if(App.updateSetting('customBgUrl', this.value.trim())===false)this.value=Storage.getSettings().customBgUrl||''">
                </div>
            </div>`;
    },

    pageLayout() {
        return `
            ${this.backHeader('Layout')}
            <div class="section-label">SCREEN CUSTOMIZATION</div>
            <div class="settings-group">
                ${this.sRow('Home', 'Hero and catalog rows', "App.openSettingsPage('homescreen','layout')", 'homescreen')}
                ${this.sRow('Poster customization', 'Size, shape and metadata', "App.openSettingsPage('posters','layout')", 'posters')}
                ${this.sRow('Library', 'Layout and display preferences', "App.openSettingsPage('librarylayout','layout')", 'librarylayout')}
                ${this.sRow('Continue watching', 'Cards and progress', "App.openSettingsPage('homecw','layout')", 'homecw')}
                ${this.sRow('Collections', 'Create custom catalog groupings with folders shown on Home.', "App.collectionPicker()", 'collections')}
            </div>
            <div class="section-label">STREAMS</div>
            <div class="settings-group">
                ${this.sToggle('streamsSearchBar', 'Search stream results', 'Show search input above stream results.')}
            </div>
            <div class="section-label">DETAIL PAGE</div>
            <div class="settings-group">
                ${this.sRow('Anime details & episodes', 'Episode layout and spoiler preferences', "App.openSettingsPage('episodeslayout','layout')", 'episodeslayout')}
            </div>`;
    },

    pageEpisodesLayout() {
        return `
            ${this.backHeader('Anime details & episodes')}
            <div class="settings-group">
                ${this.sSelect('epDesign', 'Episode layout', [['minimal', 'Grid'], ['list', 'List'], ['details', 'Detailed']], 'Choose how episodes appear on Details.', {
                    value: Storage.getEpDesign(),
                    onChange: (val) => {
                        if (Storage.saveEpDesign(val) === false) {
                            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not save episode layout. Check device storage.', 'error'); } catch (e) {}
                            return false;
                        }
                        return true;
                    }
                })}
                ${this.sToggle('spoilerSafe', 'Spoiler-safe mode', 'Hide unwatched episode metadata.')}
            </div>`;
    },

    pageLibraryLayout() {
        return `
            ${this.backHeader('Library')}
            <div class="settings-group">
                ${this.sSelect('libraryDefaultSource', 'Default library', ['Local', 'AniList', 'MyAnimeList', 'Simkl'], 'Source opened when visiting Library.')}
                ${this.sSelect('libraryLayout', 'Default view', ['grid', 'list'], 'Card grid or compact list layout.')}
                ${this.sToggle('libraryRemember', 'Remember source, status and view', 'Keep last selected Library filters.')}
                ${this.sToggle('libraryProgressBars', 'Show progress bars', 'Display episode progress bars on cards.')}
                ${this.sToggle('libraryEpisodeBadge', 'Show episode badges', 'Display watched/total episode badges.')}
                ${this.sToggle('libraryStatusCounts', 'Show status counts', 'Display item counts on status filter tabs.')}
                ${this.sToggle('librarySavedEpisodes', 'Show saved episodes', 'Include saved episode shelf in Library.')}
            </div>`;
    },

    pageHomescreen() {
        const hidden = this.homeHidden();
        const rows = this.homeOrder();
        return `
            ${this.backHeader('Home')}
            <div class="section-label">FEATURED HERO</div>
            <div class="settings-group">
                ${this.sToggle('showHero', 'Show featured anime', 'Display hero carousel at the top of Home.')}
                ${this.sSelect('heroStyle', 'Hero style', ['full_bleed', 'card'], 'Edge-to-edge banner or rounded card hero.')}
                ${this.sSelect('homeHeroArtwork', 'Artwork', ['auto', 'poster', 'banner'], 'Preferred image type for hero slides.')}
                ${this.sSelect('homeHeroHeight', 'Hero height', ['compact', 'standard', 'expanded'], 'Vertical height of the hero section.')}
                ${this.sSelect('homeHeroSource', 'Hero source', this.homeCatalogNames(), 'Catalog row used to populate featured slides.')}
                ${this.sSelect('homeHeroCount', 'Featured titles', [3, 4, 5, 6, 7, 8, 9, 10], 'Maximum number of slides in the carousel.')}
                ${this.sToggle('homeHeroAutoRotate', 'Auto rotate', 'Advance hero slides automatically.')}
                ${this.sSlider('homeHeroInterval', 'Rotation interval', 4, 15, 's', 'Seconds between automatic slide transitions.', 1)}
                ${this.sToggle('homeHeroSynopsis', 'Show synopsis', 'Display short description in the hero.')}
                ${this.sToggle('homeHeroGenres', 'Show genres', 'Display genre pills in the hero.')}
                ${this.sToggle('homeHeroMetadata', 'Show metadata', 'Display year, score, and type in the hero.')}
            </div>
            <div class="section-label">HERO TRAILERS</div>
            <div class="settings-group">
                ${this.sToggle('heroTrailerAutoplay', 'Hero Trailer Autoplay', 'Plays YouTube trailers inside the Home hero carousel.')}
                ${this.sToggle('heroTrailerSound', 'Start Trailer With Sound', 'Off keeps hero trailers muted by default.')}
                ${this.sSelect('heroTrailerDelay', 'Trailer Start Delay', ['Instant', '2s', '4s', '6s'], 'Wait time before trailer starts playing.')}
            </div>
            <div class="section-label">CATALOG ORDER</div>
            <div class="settings-group mh-row-settings" data-setting-key="homeCatalogOrder">
                ${rows.map((name, i) => `
                    <div class="setting-row">
                        <div class="setting-text"><div class="setting-label">${this.esc(name)}</div></div>
                        <div class="mh-row-order-controls">
                            <button type="button" class="btn-mini" aria-label="Move up" ${i === 0 ? 'disabled' : ''} onclick="App.homeMoveRow(${i},-1)">↑</button>
                            <button type="button" class="btn-mini" aria-label="Move down" ${i === rows.length - 1 ? 'disabled' : ''} onclick="App.homeMoveRow(${i},1)">↓</button>
                            <label class="switch">
                                <input type="checkbox" aria-label="Show ${this.esc(name)}" ${hidden.includes(name) ? '' : 'checked'} onchange="App.homeToggleRow(${i})">
                                <span class="switch-track"></span>
                            </label>
                        </div>
                    </div>`).join('')}
                <button type="button" class="btn-text-link" onclick="App.homeResetRows()">Reset catalog order and visibility</button>
            </div>`;
    },

    updatePosterPreview() {
        const preview = document.querySelector('.mh-poster-preview');
        if (!preview) return;
        const s = Storage.getSettings();
        const width = Number(s.homePosterWidth) || 126;
        const portrait = s.globalCatalogOrientation !== 'landscape';
        const art = preview.querySelector('.poster-art');
        if (art) {
            art.style.width = (portrait ? width : Math.round(width * 180 / 110)) + 'px';
            art.style.aspectRatio = portrait ? '2 / 3' : '16 / 9';
            art.style.borderRadius = Math.max(0, Math.min(16, Number(s.homePosterRadius ?? 12))) + 'px';
        }
        const meta = preview.querySelector('.poster-meta');
        if (meta) meta.textContent = portrait ? '2:3' : '16:9';
    },

    pagePosters() {
        const s = Storage.getSettings();
        const width = Number(s.homePosterWidth) || 126;
        const portrait = s.globalCatalogOrientation !== 'landscape';
        return `
            ${this.backHeader('Poster customization')}
            <div class="settings-group mh-poster-preview"><div class="poster-card"><div class="poster-art" style="width:${portrait ? width : Math.round(width * 180 / 110)}px;aspect-ratio:${portrait ? '2 / 3' : '16 / 9'};border-radius:${Math.max(0, Math.min(16, Number(s.homePosterRadius ?? 12)))}px;background:var(--ui-surface-2);border:var(--ui-border)">Preview</div><div class="poster-title">Title</div><div class="poster-meta">${portrait ? '2:3' : '16:9'}</div></div></div>
            <div class="settings-group">
                ${this.sSelect('homePosterWidth', 'Poster width (px)', [104, 112, 120, 126, 134, 140], 'Base width for poster cards on Home.')}
                ${this.sSelect('homePosterRadius', 'Corner radius (px)', [0, 4, 8, 12, 16], 'Roundness of poster corners.')}
                ${this.sSelect('homePosterGap', 'Poster spacing (px)', [8, 10, 12, 16, 20], 'Space between cards in horizontal rails.')}
                ${this.sSelect('globalCatalogOrientation', 'Artwork orientation', ['portrait', 'landscape'], 'Portrait (2:3) or landscape (16:9) cards.')}
                ${this.sSelect('homeGridDensity', 'View All grid density', ['adaptive', 'large', 'dense'], 'Column density in View All grids.')}
                ${this.sToggle('homePosterLabels', 'Show title', 'Show title below each poster card.')}
                ${this.sToggle('homePosterMetadata', 'Show score and year', 'Show score and year metadata below titles.')}
                ${this.sToggle('homeLibraryBadge', 'Show library badge', 'Highlight anime already in your Library.')}
            </div>`;
    },

    pageHomeCW() {
        return `
            ${this.backHeader('Continue watching')}
            <div class="settings-group">
                ${this.sToggle('showContinueWatching', 'Show Continue Watching', 'Display the Continue Watching rail on Home.')}
                ${this.sSelect('continueWatchingStyle', 'Card style', ['cinema', 'wide', 'poster'], 'Visual style for Continue Watching cards.')}
                ${this.sToggle('cwShowTitle', 'Show title', 'Display series title on CW cards.')}
                ${this.sToggle('cwShowBadge', 'Show episode / status text', 'Display episode number or status badge.')}
                ${this.sToggle('homeCwProgress', 'Show progress bar', 'Display playback progress bar on CW cards.')}
            </div>`;
    },

    /* --- Live CSS-only Subtitle Preview --- */
    _subtitlePreviewStyle() {
        const s = Storage.getSettings();
        const size = Math.max(10, Math.min(36, Number(s.subtitleSize) || 18));
        const alpha = Math.max(0, Math.min(100, Number(s.subtitleBgTransparency != null ? s.subtitleBgTransparency : 50))) / 100;
        const bold = s.subtitleBold ? '700' : '500';
        const shadow = s.subtitleShadow
            ? `0 2px 6px rgba(0,0,0,0.95), 0 0 ${s.subtitleOutlineBlur ? 10 : 3}px rgba(0,0,0,0.95)`
            : (s.subtitleOutlineBlur ? '0 0 6px rgba(0,0,0,0.9)' : '1px 1px 2px rgba(0,0,0,0.9)');
        const hasBg = s.subtitleBgPerLine !== false && alpha > 0;
        const bg = hasBg ? `rgba(0,0,0,${alpha.toFixed(2)})` : 'transparent';
        const hasCustomFont = typeof PlayerPlus !== 'undefined' && !!PlayerPlus._customFontUrl;
        const fontFam = hasCustomFont ? "'GAnimeCustomSub', sans-serif" : 'inherit';
        return `font-size:${size}px;font-weight:${bold};text-shadow:${shadow};background:${bg};font-family:${fontFam};padding:${hasBg ? '2px 8px' : '0'};`;
    },

    _subtitlePreviewHTML() {
        return `<div class="mh-sub-preview" aria-label="Live subtitle preview"><span id="mhSubPreviewLine" class="mh-sub-preview-line" style="${this._subtitlePreviewStyle()}">Wait — did you hear that?</span></div>`;
    },

    updateSubtitlePreview() {
        const el = typeof document !== 'undefined' ? document.getElementById('mhSubPreviewLine') : null;
        if (el) el.setAttribute('style', this._subtitlePreviewStyle());
    },

    /* --- Playback tab (consolidated from enhancements.js for b8) --- */
    pagePlayback() {
        const langs = ['Device language', 'English', 'Japanese', 'Hindi'];
        const subLangs = ['None', 'English', 'Japanese', 'Hindi'];
        return `
            ${this.backHeader('Playback')}
            <div class="section-label">PLAYER</div>
            <div class="settings-group">
                ${this.sToggle('autoFullscreen', 'Auto Fullscreen on Play', 'Enter fullscreen the moment a stream starts — tap ⛶ or press F to leave it.')}
                ${this.sToggle('swipeToSeek', 'Swipe to Seek', 'Horizontal swipe scrubs, with haptic ticks.')}
                ${this.sToggle('privateViewing', 'Private Viewing', 'Keep this session out of history and tracking.')}
                ${this.sSlider('seekInterval', 'Seek Interval', 5, 30, 's', 'Seconds jumped by skip buttons and arrow keys.', 1)}
            </div>
            <div class="section-label">ADVANCED PLAYER & AUDIO</div>
            <div class="settings-group">
                ${this.sToggle('loadingOverlay', 'Show Loading Overlay', 'Display spinner and status while stream buffers.')}
                ${this.sToggle('doubleTapSeek', 'Double-Tap to Seek', 'Double-tap left/right side on phone or iPad to jump.')}
                ${this.sSlider('watchedThreshold', 'Watched Threshold', 50, 100, '%', 'Percentage watched before auto-marking complete.', 1)}
                ${this.sSelect('nightMode', 'Night Mode (Dialogue Boost)', ['Off', 'Light', 'Medium', 'Strong'], 'Compresses loud scenes and boosts quiet dialogue.')}
                ${this.sSlider('volumeBoost', 'Volume Boost', 100, 200, '%', 'Software boost above 100% via Web Audio.', 1)}
                ${this.sToggle('autoNextEp', 'Auto-Play Next Episode', 'Shows a 10s Up Next countdown near the end.')}
            </div>
            <div class="section-label">ANIME SKIPPING</div>
            <div class="settings-group">
                ${this.sRow('AniSkip Service', 'Opening, ending, and recap skip rules.', "App.openSettingsPage('aniskip','playback')", 'aniskip')}
            </div>
            <div class="section-label">SUBTITLE AND AUDIO</div>
            <div class="settings-group">
                ${this.sSelect('preferredAudioLanguage', 'Preferred Audio Language', langs, 'Preferred audio track selected on playback start.')}
                ${this.sSelect('secondaryAudioLanguage', 'Secondary Audio Language', subLangs, 'Fallback audio language if primary is unavailable.')}
                ${this.sSelect('preferredSubtitleLanguage', 'Preferred Subtitle Language', subLangs, 'Preferred subtitle track selected on playback start.')}
                ${this.sToggle('preferredLanguagesOnly', 'Show Only Preferred Languages', 'Only show subtitles matching your preferred subtitle languages.')}
            </div>
            <div class="section-label">SUBTITLE RENDERING</div>
            ${this._subtitlePreviewHTML()}
            <div class="settings-group">
                ${this.sSlider('subtitleSize', 'Subtitle Size', 10, 36, 'px', 'Caption text size (10–36px).', 1)}
                ${this.sSlider('subtitleBgTransparency', 'Subtitle Background Tint', 0, 100, '%', 'Opacity of translucent caption background.', 1)}
                ${this.sToggle('subtitleBold', 'Bold Subtitles', 'Heavier weight for easier reading.')}
                ${this.sToggle('subtitleShadow', 'Subtitle Shadow', 'Adds soft drop shadow behind text.')}
                ${this.sToggle('subtitleOutlineBlur', 'Soft Outline Blur', 'Softens subtitle border glow on bright scenes.')}
                ${this.sToggle('subtitleBgPerLine', 'Background Per Line', 'Shows translucent box behind subtitle lines.')}
                ${this.sSlider('subtitleOffset', 'Subtitle Bottom Offset', 0, 120, 'px', 'Adjust vertical height of captions.', 1)}
                <div class="setting-row" data-setting-key="customSubFont">
                    <div class="setting-text"><div class="setting-label">Custom Subtitle Font</div><div class="setting-desc">Import a .ttf, .otf, or .woff2 font for captions.</div></div>
                    <div class="mh-row-order-controls">
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.importCustomFont('sub')">Import</button>
                        <button type="button" class="btn-secondary btn-xs" onclick="PlayerPlus.removeCustomFont('sub')">Reset</button>
                    </div>
                </div>
            </div>`;
    },

    /* AniSkip Service page: every anime-skipping option. */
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
            <h3 class="modal-title">${this.esc(name)}</h3>
            <p class="text-secondary">This page is mapped and arrives in a later settings round — the row is exactly where the real app keeps it.</p>
            <button type="button" class="btn-secondary" onclick="App.closeModal()">Close</button>
        `);
    },

    connectProvider(name) {
        if (name === 'AniList') { this.connectAnilistOneClick(); return; }
        if (name === 'Simkl') { this.connectSimklOneClick(); return; }
        if (name === 'MyAnimeList') { this.connectMalOneClick(); return; }
    },

});
