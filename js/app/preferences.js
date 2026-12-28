// App feature module — loaded in index.html order.
Object.assign(App, {
    /* --- General tab --- */
    pageAppearance() {
        const s = Storage.getSettings();
        const themes = Config.ACCENT_PRESETS.map(p => `
            <button class="theme-choice ${s.accentId === p.id ? 'active' : ''}" onclick="App.setAccent('${this._sid(p.id)}')">
                <span class="theme-dot" style="background:${p.color}">${s.accentId === p.id ? '✓' : ''}</span>
                <span class="theme-name">${this.esc(p.name)}</span>
                
            </button>
        `).join('');
        return `
            ${this.backHeader('Appearance')}
            <div class="mh-theme-preview"><span>Theme preview</span><div class="mh-theme-preview-body"><strong>GAnime</strong><div><span class="mh-theme-primary">Primary action</span><span class="mh-theme-secondary">Secondary</span></div><div class="mh-theme-track"><span></span></div></div><div class="mh-theme-dock">${['user','search','grid','info'].map(i=>this._mhSettingsIcon(i)).join('')}<span>${this._mhSettingsIcon('palette')}</span></div></div>
            <div class="section-label">COLOR PALETTE</div>
            <div class="settings-group"><div class="theme-grid">${themes}</div></div>
            <div class="section-label">DISPLAY</div>
            <div class="settings-group">
                ${this.sToggle('amoledBlack', 'AMOLED Black', 'Use pure black backgrounds for OLED screens.')}
                ${this.sSelect('navBarPosition', 'Navigation Bar Position', ['bottom', 'top'])}
                ${this.sToggle('liquidGlassTab', 'Liquid Glass Tab Bar', 'Glass effect on the floating navigation bar')}
            </div>
`;
    },
    pageLayout(){return `
            ${this.backHeader('Layout')}
            <div class="section-label">SCREEN CUSTOMIZATION</div>
            <div class="settings-group">
                ${this.sRow('Home','Hero and catalog rows',"App.openSettingsPage('homescreen','layout')")}
                ${this.sRow('Poster customization','Size, shape and metadata',"App.openSettingsPage('posters','layout')")}
                ${this.sRow('Library','Layout and display preferences',"App.openSettingsPage('librarylayout','layout')")}
                ${this.sRow('Continue watching','Cards and progress',"App.openSettingsPage('homecw','layout')")}
                ${this.sRow('Collections', 'Create custom catalog groupings with folders shown on Home.', "App.collectionPicker()")}
            </div>
            <div class="section-label">STREAMS</div>
            <div class="settings-group">
                ${this.sToggle('streamsSearchBar', 'Search stream results')}
            </div>
            <div class="section-label">DETAIL PAGE</div><div class="settings-group">${this.sRow('Anime details & episodes','Episode layout and spoiler preferences', "App.openSettingsPage('episodeslayout','layout')")}</div>`;
    },
    pageEpisodesLayout(){return `${this.backHeader('Anime details & episodes')}<div class="settings-group"><label class="setting-row"><span class="setting-text">Episode layout</span><select class="setting-select" aria-label="Episode layout" onchange="Storage.saveEpDesign(this.value)">${[['minimal','Grid'],['list','List'],['details','Detailed']].map(([v,l])=>`<option value="${v}" ${Storage.getEpDesign()===v?'selected':''}>${l}</option>`).join('')}</select></label>${this.sToggle('spoilerSafe','Spoiler-safe mode','Hide unwatched episode metadata')}</div>`;},

    pageLibraryLayout(){
        return `${this.backHeader('Library')}<div class="settings-group">
        ${this.sSelect('libraryDefaultSource','Default library',['Local','AniList','MyAnimeList','Simkl'])}
        ${this.sSelect('libraryLayout','Default view',['grid','list'])}
        ${this.sToggle('libraryRemember','Remember source, status and view')}
        ${this.sToggle('libraryProgressBars','Show progress bars')}
        ${this.sToggle('libraryEpisodeBadge','Show episode badges')}
        ${this.sToggle('libraryStatusCounts','Show status counts')}
        ${this.sToggle('librarySavedEpisodes','Show saved episodes')}
        </div>`;
    },
    pageHomescreen(){
        const hidden=this.homeHidden(),rows=this.homeOrder();
        return `${this.backHeader('Home')}<div class="section-label">FEATURED HERO</div><div class="settings-group">
        ${this.sToggle('showHero','Show featured anime')}
        ${this.sSelect('heroStyle','Hero style',['full_bleed','card'])}
        ${this.sSelect('homeHeroArtwork','Artwork',['auto','poster','banner'])}
        ${this.sSelect('homeHeroHeight','Hero height',['compact','standard','expanded'])}
        ${this.sSelect('homeHeroSource','Hero source',this.homeCatalogNames())}
        ${this.sSelect('homeHeroCount','Featured titles',[3,4,5,6,7,8,9,10])}
        ${this.sToggle('homeHeroAutoRotate','Auto rotate')}
        ${this.sSlider('homeHeroInterval','Rotation interval',4,15,'s')}
        ${this.sToggle('homeHeroSynopsis','Show synopsis')}
        ${this.sToggle('homeHeroGenres','Show genres')}
        ${this.sToggle('homeHeroMetadata','Show metadata')}
        </div><div class="section-label">CATALOG ORDER</div><div class="settings-group mh-row-settings">
        ${rows.map((name,i)=>`<div class="setting-row"><label><input type="checkbox" ${hidden.includes(name)?'':'checked'} onchange="App.homeToggleRow(${i})"> ${this.esc(name)}</label><div><button class="btn-mini" aria-label="Move up" ${i===0?'disabled':''} onclick="App.homeMoveRow(${i},-1)">↑</button><button class="btn-mini" aria-label="Move down" ${i===rows.length-1?'disabled':''} onclick="App.homeMoveRow(${i},1)">↓</button></div></div>`).join('')}
        <button class="btn-text-link" onclick="App.homeResetRows()">Reset catalog order and visibility</button></div>`;
    },
    pagePosters(){
        const s=Storage.getSettings(),width=Number(s.homePosterWidth)||126,portrait=s.globalCatalogOrientation!=='landscape';
        return `${this.backHeader('Poster customization')}<div class="settings-group mh-poster-preview"><div class="poster-card"><div class="poster-art" style="width:${portrait?width:Math.round(width*180/110)}px;background:var(--bg-elevated);border:1px solid var(--border-subtle)">Preview</div><div class="poster-title">Title</div><div class="poster-meta">${portrait?'2:3':'16:9'}</div></div></div><div class="settings-group">
        ${this.sSelect('homePosterWidth','Poster width (px)',[104,112,120,126,134,140])}
        ${this.sSelect('homePosterRadius','Corner radius (px)',[0,4,8,12,16])}
        ${this.sSelect('homePosterGap','Poster spacing (px)',[8,10,12,16,20])}
        ${this.sSelect('globalCatalogOrientation','Artwork orientation',['portrait','landscape'])}
        ${this.sSelect('homeGridDensity','View All grid density',['adaptive','large','dense'])}
        ${this.sToggle('homePosterLabels','Show title')}
        ${this.sToggle('homePosterMetadata','Show score and year')}
        ${this.sToggle('homeLibraryBadge','Show library badge')}
        </div>`;
    },
    pageHomeCW(){
        return `${this.backHeader('Continue watching')}<div class="settings-group">
        ${this.sToggle('showContinueWatching','Show Continue Watching')}
        ${this.sSelect('continueWatchingStyle','Card style',['cinema','wide','poster'])}
        ${this.sToggle('cwShowTitle','Show title')}
        ${this.sToggle('cwShowBadge','Show episode / status text')}
        ${this.sToggle('homeCwProgress','Show progress bar')}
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
                ${this.sRow('AniSkip Service', '', "App.openSettingsPage('aniskip','playback')")}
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
