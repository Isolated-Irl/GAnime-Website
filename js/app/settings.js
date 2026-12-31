// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Settings: sidebar tabs + sub-pages (b8 OLED revamp) ----------
       Preserves all Step 1–4 invariants (tracker status, sync size,
       guest/signed-in gating, and player setting keys/hooks). */
    openSettingsPage(page, parent, highlightKey) {
        const tabs = ['account', 'appearance', 'tracking', 'layout', 'addons', 'playback', 'data', 'about'];
        if (tabs.includes(page)) {
            this.settingsPage = page;
            this.settingsParent = page;
        } else {
            this.settingsPage = page;
            this.settingsParent = parent || this.settingsParent || 'account';
        }
        /* Mobile: a tapped menu row (or deep link) opens that section. */
        this.mobileSettings = page;
        this._settingsSearchQuery = '';
        this._settingsScrollReset = true;
        this.renderSettings();
        window.scrollTo(0, 0);
        if (highlightKey) this._highlightSettingRow(highlightKey);
    },

    _highlightSettingRow(key) {
        if (typeof document === 'undefined' || !key) return;
        const apply = () => {
            const safe = String(key).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            const row = document.querySelector(`#settingsRoot [data-setting-key="${safe}"]`);
            if (!row) return;
            try { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { try { row.scrollIntoView(); } catch (_) {} }
            row.classList.remove('mh-settings-row-flash');
            void row.offsetWidth;
            row.classList.add('mh-settings-row-flash');
            clearTimeout(this._settingsFlashTimer);
            this._settingsFlashTimer = setTimeout(() => row.classList.remove('mh-settings-row-flash'), 1800);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(apply, 40));
        else setTimeout(apply, 40);
    },

    backToSettingsTab() {
        this.settingsPage = this.settingsParent || 'account';
        /* Mobile: back from a sub-page lands on its parent section. */
        this.mobileSettings = this.settingsParent || 'account';
        this._settingsScrollReset = true;
        this.renderSettings();
    },

    /* Mobile: back from a section lands on the Settings menu. */
    closeMobileSettings() {
        this.mobileSettings = null;
        this._settingsSearchQuery = '';
        this._settingsScrollReset = true;
        this.renderSettings();
    },

    renderSettings() {
        const root = document.getElementById('settingsRoot');
        if (!root) return;
        if (!this.settingsPage) this.settingsPage = 'account';
        this._settingSelectOpts = {};
        const oldPanel = root.querySelector('.settings-panel');
        const scroll = this._settingsScrollReset ? 0 : oldPanel?.scrollTop || 0;
        this._settingsScrollReset = false;
        /* Mobile menu: Settings opens on a tappable section list.
           Tapping a row calls openSettingsPage, which sets
           mobileSettings and re-renders into the section view below. */
        if (this._isMobileSettings() && this.mobileSettings == null) {
            root.innerHTML = this.settingsMenuHTML();
            return;
        }
        let panel = '';
        switch (this.settingsPage) {
            case 'account':        panel = this.pageAccountTab(); break;
            case 'tracking':       panel = this.pageTracking(); break;
            case 'appearance':     panel = this.pageAppearance(); break;
            case 'data':           panel = this.pageData(); break;
            case 'episodeslayout': panel = this.pageEpisodesLayout(); break;
            case 'layout':         panel = this.pageLayout(); break;
            case 'homescreen':     panel = this.pageHomescreen(); break;
            case 'posters':        panel = this.pagePosters(); break;
            case 'librarylayout':  panel = this.pageLibraryLayout(); break;
            case 'homecw':         panel = this.pageHomeCW(); break;
            case 'addons':         panel = this.pageAddons(); break;
            case 'playback':       panel = this.pagePlayback(); break;
            case 'aniskip':        panel = this.pageAniskip(); break;
            case 'about':          panel = this.pageAbout(); break;
            default:
                panel = this.pageAccountTab();
        }
        if (this._isMobileSettings()) {
            root.innerHTML = '<div class="settings-panel">' + panel + '</div>';
            return;
        }
        root.innerHTML = '<div class="settings-layout"><aside class="settings-sidebar"><h1 class="settings-side-title">Settings</h1>' + this._mhSettingsAccountCard(true) + this._mhSettingsSearch() + this._mhSettingsNav(true) + '<div class="settings-footer">' + this.esc(Config.APP_VERSION) + ' · Made by Isolated</div></aside><div class="settings-panel">' + panel + '</div></div>';
        const current = root.querySelector('.settings-panel');
        if (current) current.scrollTop = scroll;
    },

    _mhSettingsAccountCard(compact) {
        const auth = Storage.getAuthState() || {};
        const profile = Storage.getActiveProfile?.() || {};
        const active = compact && this.settingsPage === 'account';
        return '<button type="button" class="mh-settings-account' + (compact ? ' is-compact' : '') + (active ? ' is-active' : '') + '"' + (active ? ' aria-current="page"' : '') + ' onclick="App.openSettingsPage(\'account\')"><span class="mh-settings-avatar">' + this._mhSettingsIcon('user') + '</span><span class="mh-settings-nav-text"><b>' + this.esc(profile.name || 'Profile') + '</b><small>' + this.esc(auth.isGuest ? 'Guest · Local storage' : auth.email || 'Account') + '</small><small class="mh-settings-account-link">' + (auth.isGuest ? 'Sign in or create account' : 'Manage account') + '</small></span>' + (compact ? '' : '<span class="setting-chevron">›</span>') + '</button>';
    },

    _mhSettingsCategories() {
        return [
            ['account', 'Account', 'Profile and sign-in', 'user', ''],
            ['appearance', 'Appearance', 'Theme, glass and navigation', 'palette', 'Personalization'],
            ['layout', 'Layout', 'Home, posters, Library and episodes', 'grid', 'Personalization'],
            ['tracking', 'Tracking', 'AniList, MyAnimeList and Simkl', 'sync', 'Preferences'],
            ['playback', 'Playback', 'Player, audio and subtitles', 'play', 'Preferences'],
            ['addons', 'Add-ons', 'Existing integrations', 'puzzle', 'Preferences'],
            ['data', 'Data & backup', 'Import, export and insights', 'data', 'System'],
            ['about', 'About GAnime', 'Version, credits and diagnostics', 'info', 'System']
        ];
    },

    _mhSettingsSearchIndex() {
        // [page, parent, settingKey, title, desc, sectionLabel, icon, keywords]
        return [
            ['account', 'account', 'accountStatus', 'Status', 'Signed-in account or guest local mode', 'Account', 'user', 'email sign in sign out guest'],
            ['account', 'account', 'cloudSync', 'Cloud Sync', 'Cross-device sync status and manual sync', 'Account', 'user', 'firestore sync now'],
            ['account', 'account', 'syncSize', 'Sync size', 'Cloud payload size vs 950 KB limit', 'Account', 'user', 'quota limit storage bytes kb'],
            ['account', 'account', 'resetLocalData', 'Reset All Local Data', 'Clear all local browser data in guest mode', 'Account', 'user', 'wipe delete clear reset'],

            ['appearance', 'appearance', 'accentId', 'Color Palette', 'Choose accent color preset', 'Appearance', 'palette', 'theme color sumi sakura tsuki'],
            ['appearance', 'appearance', 'amoledBlack', 'AMOLED Black', 'Use pure black backgrounds for OLED screens.', 'Appearance', 'palette', 'oled pure black dark'],
            ['appearance', 'appearance', 'navBarPosition', 'Navigation Bar Position', 'Show navigation bar at bottom or top', 'Appearance', 'palette', 'dock top bottom nav'],
            ['appearance', 'appearance', 'liquidGlassTab', 'Liquid Glass Tab Bar', 'Glass effect on the floating navigation bar', 'Appearance', 'palette', 'blur glass tab bar'],
            ['appearance', 'appearance', 'accentGradient', 'Accent Gradient', 'Subtle gradient sheen on primary buttons and active accents.', 'Appearance', 'palette', 'gradient sheen'],
            ['appearance', 'appearance', 'dynamicBackgroundColor', 'Dynamic Background Tint', 'Tints Home and Details with colors pulled from anime artwork.', 'Appearance', 'palette', 'dynamic tint artwork'],
            ['appearance', 'appearance', 'glassLevel', 'Glass UI Style', 'Frosted glass intensity on navigation, sheets, and cards.', 'Appearance', 'palette', 'off dark balanced vivid blur'],
            ['appearance', 'appearance', 'catalogAccentUnderline', 'Catalog Accent Underline', 'Shows an accent bar beneath Home row headings.', 'Appearance', 'palette', 'underline heading'],
            ['appearance', 'appearance', 'uiFontPreset', 'Interface Font', 'Choose a built-in font family for the whole interface.', 'Appearance', 'palette', 'typography font mono rounded'],
            ['appearance', 'appearance', 'customUiFont', 'Custom Interface Font', 'Import a local .ttf, .otf, or .woff2 font file.', 'Appearance', 'palette', 'ttf otf woff2 font upload'],
            ['appearance', 'appearance', 'customBgUrl', 'Custom Background URL', 'Optional https:// image URL behind screens.', 'Appearance', 'palette', 'wallpaper background image'],

            ['layout', 'layout', 'streamsSearchBar', 'Search stream results', 'Show search input on the streams screen', 'Layout', 'grid', 'streams filter search'],
            ['homescreen', 'layout', 'showHero', 'Show featured anime', 'Display hero banner on Home', 'Home', 'grid', 'hero banner home'],
            ['homescreen', 'layout', 'heroStyle', 'Hero style', 'Full bleed or card hero presentation', 'Home', 'grid', 'full_bleed card'],
            ['homescreen', 'layout', 'homeHeroArtwork', 'Artwork', 'Hero artwork mode', 'Home', 'grid', 'auto poster banner'],
            ['homescreen', 'layout', 'homeHeroHeight', 'Hero height', 'Compact, standard, or expanded hero', 'Home', 'grid', 'height size'],
            ['homescreen', 'layout', 'homeHeroSource', 'Hero source', 'Catalog row feeding featured titles', 'Home', 'grid', 'trending source'],
            ['homescreen', 'layout', 'homeHeroCount', 'Featured titles', 'Number of slides in hero carousel', 'Home', 'grid', 'slides count'],
            ['homescreen', 'layout', 'homeHeroAutoRotate', 'Auto rotate', 'Cycle hero slides automatically', 'Home', 'grid', 'carousel rotate'],
            ['homescreen', 'layout', 'homeHeroInterval', 'Rotation interval', 'Seconds between hero slide changes', 'Home', 'grid', 'timer seconds'],
            ['homescreen', 'layout', 'homeHeroSynopsis', 'Show synopsis', 'Display synopsis on hero banner', 'Home', 'grid', 'description summary'],
            ['homescreen', 'layout', 'homeHeroGenres', 'Show genres', 'Display genre pills on hero banner', 'Home', 'grid', 'tags genres'],
            ['homescreen', 'layout', 'homeHeroMetadata', 'Show metadata', 'Display year, score, and type on hero', 'Home', 'grid', 'score year metadata'],
            ['homescreen', 'layout', 'homeCatalogOrder', 'Catalog order', 'Show, hide, and reorder Home catalog rows', 'Home', 'grid', 'rows reorder hidden'],
            ['homescreen', 'layout', 'heroTrailerAutoplay', 'Hero Trailer Autoplay', 'Plays YouTube trailers inside the Home hero carousel.', 'Home', 'grid', 'youtube video trailer'],
            ['homescreen', 'layout', 'heroTrailerSound', 'Start Trailer With Sound', 'Off keeps hero trailers muted by default.', 'Home', 'grid', 'mute audio trailer'],
            ['homescreen', 'layout', 'heroTrailerDelay', 'Trailer Start Delay', 'Wait time before trailer starts playing.', 'Home', 'grid', 'instant delay trailer'],

            ['posters', 'layout', 'homePosterWidth', 'Poster width (px)', 'Width of poster cards on Home', 'Posters', 'grid', 'card size width'],
            ['posters', 'layout', 'homePosterRadius', 'Corner radius (px)', 'Roundness of poster corners', 'Posters', 'grid', 'border radius rounded'],
            ['posters', 'layout', 'homePosterGap', 'Poster spacing (px)', 'Gap between posters in rails', 'Posters', 'grid', 'spacing gap'],
            ['posters', 'layout', 'globalCatalogOrientation', 'Artwork orientation', 'Portrait or landscape poster cards', 'Posters', 'grid', 'portrait landscape 16:9 2:3'],
            ['posters', 'layout', 'homeGridDensity', 'View All grid density', 'Adaptive, large, or dense grid columns', 'Posters', 'grid', 'columns grid'],
            ['posters', 'layout', 'homePosterLabels', 'Show title', 'Display title under posters', 'Posters', 'grid', 'labels caption'],
            ['posters', 'layout', 'homePosterMetadata', 'Show score and year', 'Display metadata under posters', 'Posters', 'grid', 'rating year'],
            ['posters', 'layout', 'homeLibraryBadge', 'Show library badge', 'Indicate titles already in Library', 'Posters', 'grid', 'badge status'],

            ['librarylayout', 'layout', 'libraryDefaultSource', 'Default library', 'Default source when opening Library', 'Library', 'grid', 'local anilist mal simkl'],
            ['librarylayout', 'layout', 'libraryLayout', 'Default view', 'Grid or list layout in Library', 'Library', 'grid', 'grid list'],
            ['librarylayout', 'layout', 'libraryRemember', 'Remember source, status and view', 'Persist last used Library filters', 'Library', 'grid', 'remember persist'],
            ['librarylayout', 'layout', 'libraryProgressBars', 'Show progress bars', 'Show watched progress bars on cards', 'Library', 'grid', 'progress bar'],
            ['librarylayout', 'layout', 'libraryEpisodeBadge', 'Show episode badges', 'Show episode progress count badges', 'Library', 'grid', 'badge count'],
            ['librarylayout', 'layout', 'libraryStatusCounts', 'Show status counts', 'Display item counts on status tabs', 'Library', 'grid', 'counts tabs'],
            ['librarylayout', 'layout', 'librarySavedEpisodes', 'Show saved episodes', 'Include saved episode shelf in Library', 'Library', 'grid', 'saved episodes'],

            ['homecw', 'layout', 'showContinueWatching', 'Show Continue Watching', 'Show Continue Watching row on Home', 'Continue watching', 'grid', 'cw resume home'],
            ['homecw', 'layout', 'continueWatchingStyle', 'Card style', 'Cinema, wide, or poster card style', 'Continue watching', 'grid', 'cinema wide poster'],
            ['homecw', 'layout', 'cwShowTitle', 'Show title', 'Display title on Continue Watching cards', 'Continue watching', 'grid', 'title label'],
            ['homecw', 'layout', 'cwShowBadge', 'Show episode / status text', 'Display episode badge on CW cards', 'Continue watching', 'grid', 'badge episode'],
            ['homecw', 'layout', 'homeCwProgress', 'Show progress bar', 'Display playback progress bar on CW cards', 'Continue watching', 'grid', 'progress bar'],

            ['episodeslayout', 'layout', 'epDesign', 'Episode layout', 'Grid, List, or Detailed episode cards', 'Anime details & episodes', 'grid', 'minimal list details'],
            ['episodeslayout', 'layout', 'spoilerSafe', 'Spoiler-safe mode', 'Hide unwatched episode metadata', 'Anime details & episodes', 'grid', 'spoiler blur hide unwatched'],

            ['tracking', 'tracking', 'trackerConnections', 'Connected Trackers', 'Connect and manage AniList, MyAnimeList, and Simkl', 'Tracking', 'sync', 'anilist mal simkl oauth reconnect'],
            ['tracking', 'tracking', 'librarySource', 'Preferred Tracker (Library & Continue Watching)', 'Primary tracker used for Library and Continue Watching', 'Tracking', 'sync', 'auto tracker source'],
            ['tracking', 'tracking', 'continueWatchingSource', 'Continue Watching Data Source', 'Switch between GAnime Cloud and Tracked Sync', 'Tracking', 'sync', 'cloud tracked cw'],

            ['playback', 'playback', 'autoFullscreen', 'Auto Fullscreen on Play', 'Enter fullscreen the moment a stream starts — tap ⛶ or press F to leave it.', 'Playback', 'play', 'fullscreen fs'],
            ['playback', 'playback', 'swipeToSeek', 'Swipe to Seek', 'Horizontal swipe scrubs, with haptic ticks', 'Playback', 'play', 'gesture scrub swipe'],
            ['playback', 'playback', 'privateViewing', 'Private Viewing', 'Keep this session out of history and tracking', 'Playback', 'play', 'incognito privacy history'],
            ['playback', 'playback', 'seekInterval', 'Seek Interval', 'Seconds skipped by seek buttons and arrows', 'Playback', 'play', 'rewind forward skip seconds'],
            ['playback', 'playback', 'loadingOverlay', 'Show Loading Overlay', 'Display spinner and status while stream buffers.', 'Playback', 'play', 'spinner buffering'],
            ['playback', 'playback', 'doubleTapSeek', 'Double-Tap to Seek', 'Double-tap left/right side on phone or iPad to jump.', 'Playback', 'play', 'gesture touch double tap'],
            ['playback', 'playback', 'watchedThreshold', 'Watched Threshold', 'Percentage watched before auto-marking complete.', 'Playback', 'play', 'auto mark percent complete'],
            ['playback', 'playback', 'nightMode', 'Night Mode (Dialogue Boost)', 'Compresses loud scenes and boosts quiet dialogue.', 'Playback', 'play', 'compressor audio drc dialogue'],
            ['playback', 'playback', 'volumeBoost', 'Volume Boost', 'Software boost above 100% via Web Audio.', 'Playback', 'play', 'gain loud amplify web audio'],
            ['playback', 'playback', 'autoNextEp', 'Auto-Play Next Episode', 'Shows a 10s Up Next countdown near the end.', 'Playback', 'play', 'next episode countdown autoplay'],
            ['playback', 'playback', 'preferredAudioLanguage', 'Preferred Audio Language', 'Default audio track language', 'Playback', 'play', 'japanese english hindi device'],
            ['playback', 'playback', 'secondaryAudioLanguage', 'Secondary Audio Language', 'Fallback audio track language', 'Playback', 'play', 'fallback audio'],
            ['playback', 'playback', 'preferredSubtitleLanguage', 'Preferred Subtitle Language', 'Default subtitle track language', 'Playback', 'play', 'subtitles captions language'],
            ['playback', 'playback', 'preferredLanguagesOnly', 'Show Only Preferred Languages', 'Only show subtitles matching your preferred subtitle languages.', 'Playback', 'play', 'filter subtitles'],
            ['playback', 'playback', 'subtitleSize', 'Subtitle Size', 'Caption font size (10–36px)', 'Playback', 'play', 'captions font size'],
            ['playback', 'playback', 'subtitleBgTransparency', 'Subtitle Background Tint', 'Opacity of caption background box', 'Playback', 'play', 'background opacity tint'],
            ['playback', 'playback', 'subtitleBold', 'Bold Subtitles', 'Heavier weight for easier reading.', 'Playback', 'play', 'weight bold'],
            ['playback', 'playback', 'subtitleShadow', 'Subtitle Shadow', 'Adds soft drop shadow behind text.', 'Playback', 'play', 'drop shadow'],
            ['playback', 'playback', 'subtitleOutlineBlur', 'Soft Outline Blur', 'Softens subtitle border glow on bright scenes.', 'Playback', 'play', 'outline glow blur'],
            ['playback', 'playback', 'subtitleBgPerLine', 'Background Per Line', 'Shows translucent box behind subtitle lines.', 'Playback', 'play', 'box per line'],
            ['playback', 'playback', 'subtitleOffset', 'Subtitle Bottom Offset', 'Adjust vertical height of captions.', 'Playback', 'play', 'offset height position bottom'],
            ['playback', 'playback', 'customSubFont', 'Custom Subtitle Font', 'Import a .ttf, .otf, or .woff2 font for captions.', 'Playback', 'play', 'ttf otf woff2 font upload'],

            ['aniskip', 'playback', 'aniskipEnabled', 'Enable AniSkip', 'Fetch community skip intervals for episodes.', 'AniSkip Service', 'play', 'aniskip intro outro op ed'],
            ['aniskip', 'playback', 'aniskipAutoOp', 'Auto-skip Opening', 'Jump past the opening automatically instead of showing the button.', 'AniSkip Service', 'play', 'op opening intro'],
            ['aniskip', 'playback', 'aniskipAutoEd', 'Auto-skip Ending', 'Jump past the ending automatically instead of showing the button.', 'AniSkip Service', 'play', 'ed ending outro'],
            ['aniskip', 'playback', 'aniskipAutoRecap', 'Auto-skip Recap', 'Jump past the previous-episode recap automatically.', 'AniSkip Service', 'play', 'recap'],
            ['aniskip', 'playback', 'aniskipRecap', 'Detect Recaps', 'Include recap intervals at all — off means recaps are never offered.', 'AniSkip Service', 'play', 'recap'],
            ['aniskip', 'playback', 'aniskipShowButton', 'Show Skip Button', 'When auto-skip is off for a type, show its Skip button inside the interval.', 'AniSkip Service', 'play', 'button skip'],

            ['addons', 'addons', 'addonUrlInput', 'Install Addon', 'Add a Stremio-compatible addon manifest URL', 'Add-ons', 'puzzle', 'manifest url install'],
            ['addons', 'addons', 'addonSpeedTest', 'Test Addon Speed & Health', 'Check latency and reachability of installed addons', 'Add-ons', 'puzzle', 'ping latency health speed'],

            ['data', 'data', 'insights', 'Taste DNA & Insights', 'Total watch time, genres, studios, and score chart.', 'Data & backup', 'data', 'stats analytics genres'],
            ['data', 'data', 'exportBackup', 'Export Backup (.json)', 'Save profiles, settings, history, and addons locally.', 'Data & backup', 'data', 'download json export'],
            ['data', 'data', 'importBackup', 'Import Backup (.json)', 'Restore a previously exported GAnime backup.', 'Data & backup', 'data', 'restore json import'],
            ['data', 'data', 'installPwa', 'Install GAnime App', 'Add to Home Screen on iPad, iPhone, Android, or PC.', 'Data & backup', 'data', 'pwa home screen install'],

            ['about', 'about', 'playbackDiagnostics', 'Playback diagnostics', 'Copy or clear local startup, seek and playback records', 'About GAnime', 'info', 'logs diagnostics copy clear'],
            ['about', 'about', 'debugLogs', 'Debug Logging', 'Print internal logs to browser console.', 'About GAnime', 'info', 'console verbose debug'],
            ['about', 'about', 'diagnosticReport', 'Copy Diagnostic Report', 'Useful when reporting bugs.', 'About GAnime', 'info', 'report bug diagnostics'],
            ['about', 'about', 'shortcuts', 'Keyboard Shortcuts', 'View player & navigation hotkeys.', 'About GAnime', 'info', 'hotkeys keys space']
        ];
    },

    _mhSettingsIcon(name) {
        const paths = {
            user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3-7 8-7s8 3 8 7"/>',
            palette: '<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4c-1-1 0-2 1-2h3a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z"/><path d="M7 10h.01M10 6h.01M15 6h.01M18 10h.01"/>',
            grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
            sync: '<path d="M20 7H6l3-3M4 17h14l-3 3M20 7l-3 3M4 17l3-3"/>',
            play: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
            puzzle: '<path d="M8 3h8v4h4v8h-4v5H8v-5H4V7h4z"/>',
            data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
            info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
            search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>'
        };
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.info) + '</svg>';
    },

    _mhSettingsSearch() {
        return '<div class="mh-settings-search">' + this._mhSettingsIcon('search') + '<input type="search" aria-label="Search settings" placeholder="Search settings" value="' + this.esc(this._settingsSearchQuery || '') + '" oninput="App.filterSettingsMenu(this.value)"></div>';
    },

    filterSettingsMenu(q) {
        this._settingsSearchQuery = String(q);
        const n = document.getElementById('mhSettingsNav');
        if (n) n.innerHTML = this._mhSettingsNavContent(!this._isMobileSettings());
    },

    _mhSettingsNav(sidebar) {
        return '<div id="mhSettingsNav" class="mh-settings-nav">' + this._mhSettingsNavContent(sidebar) + '</div>';
    },

    _mhSettingsNavContent(sidebar) {
        const q = String(this._settingsSearchQuery || '').trim().toLowerCase();
        const items = this._mhSettingsCategories();
        const subs = [
            ['homescreen', 'Home', 'Hero and catalog rows', 'grid', 'Layout', 'layout'],
            ['posters', 'Posters', 'Size, spacing and artwork orientation', 'grid', 'Layout', 'layout'],
            ['librarylayout', 'Library', 'Grid, progress and status counts', 'grid', 'Layout', 'layout'],
            ['homecw', 'Continue watching', 'Cards and progress', 'grid', 'Layout', 'layout'],
            ['episodeslayout', 'Anime details & episodes', 'Grid, list, detailed and spoilers', 'grid', 'Layout', 'layout'],
            ['aniskip', 'AniSkip', 'Opening and ending', 'play', 'Playback', 'playback']
        ];
        const row = ([page, title, desc, icon, group, parent, highlightKey]) => {
            const on = sidebar && !q && (this.settingsPage === page || this.settingsParent === page);
            const args = `'${this.esc(page)}','${this.esc(parent || page)}'${highlightKey ? `,'${this.esc(highlightKey)}'` : ''}`;
            return '<button type="button" class="mh-settings-nav-row ' + (on ? 'active' : '') + '" ' + (on ? 'aria-current="page"' : '') + ' onclick="App.openSettingsPage(' + args + ')"><span class="mh-settings-nav-icon">' + this._mhSettingsIcon(icon) + '</span><span class="mh-settings-nav-text"><b>' + this.esc(title) + '</b>' + (sidebar && !q ? '' : '<small>' + this.esc(desc) + '</small>') + (q && group ? '<small class="mh-settings-search-meta">' + this.esc(group) + '</small>' : '') + '</span>' + (sidebar ? '' : '<span class="setting-chevron">›</span>') + '</button>';
        };
        if (q) {
            const terms = q.split(/\s+/).filter(Boolean);
            const pageMatches = [...items, ...subs].filter(x => {
                const hay = [x[1], x[2], x[4]].join(' ').toLowerCase();
                return terms.every(t => hay.includes(t));
            });
            const settingMatches = this._mhSettingsSearchIndex().filter(x => {
                const hay = [x[3], x[4], x[5], x[7], x[2]].join(' ').toLowerCase();
                return terms.every(t => hay.includes(t));
            }).map(([page, parent, key, title, desc, sectionLabel, icon]) => [page, title, desc, icon, sectionLabel, parent, key]);
            const sections = [];
            if (pageMatches.length) sections.push('<div class="mh-settings-nav-section"><div class="mh-settings-section-label">Pages</div><div class="mh-settings-nav-group">' + pageMatches.map(row).join('') + '</div></div>');
            if (settingMatches.length) sections.push('<div class="mh-settings-nav-section"><div class="mh-settings-section-label">Settings</div><div class="mh-settings-nav-group">' + settingMatches.slice(0, 24).map(row).join('') + '</div></div>');
            return sections.length ? sections.join('') : '<p class="mh-settings-noresults">No matching settings</p>';
        }
        return ['', 'Personalization', 'Preferences', 'System'].filter(g => sidebar || g).map(g => '<div class="mh-settings-nav-section">' + (g ? '<div class="mh-settings-section-label">' + g + '</div>' : '') + '<div class="mh-settings-nav-group">' + items.filter(x => x[4] === g).map(row).join('') + '</div></div>').join('');
    },

    settingsMenuHTML() {
        return '<h1 class="mh-settings-title">Settings</h1>' + this._mhSettingsAccountCard(false) + this._mhSettingsSearch() + this._mhSettingsNav(false) + '<div class="settings-footer">' + this.esc(Config.APP_VERSION) + ' · Made by Isolated</div>';
    },

    /* --- Unified row helpers (b8) --- */
    sToggle(key, label, desc) {
        const s = Storage.getSettings();
        const safeKey = this.esc(key);
        const safeLabel = this.esc(label);
        const previewHook = key.startsWith('subtitle') ? '; App.updateSubtitlePreview && App.updateSubtitlePreview()' : '';
        return `
            <div class="setting-row" data-setting-key="${safeKey}">
                <div class="setting-text"><div class="setting-label">${safeLabel}</div>${desc ? `<div class="setting-desc">${this.esc(desc)}</div>` : ''}</div>
                <label class="switch">
                    <input type="checkbox" aria-label="${safeLabel}" ${s[key] ? 'checked' : ''} onchange="if(App.updateSetting('${safeKey}', this.checked)===false)this.checked=!this.checked;${previewHook}">
                    <span class="switch-track"></span>
                </label>
            </div>`;
    },

    _normalizeSelectOptions(options) {
        return (Array.isArray(options) ? options : []).map(o => {
            if (Array.isArray(o)) return { value: String(o[0]), label: String(o[1]) };
            if (o && typeof o === 'object') return { value: String(o.value), label: String(o.label ?? o.value) };
            return { value: String(o), label: String(o) };
        });
    },

    sSelect(key, label, options, desc, opts) {
        const s = Storage.getSettings();
        const norm = this._normalizeSelectOptions(options);
        const curVal = (opts && opts.value !== undefined) ? String(opts.value) : String(s[key] ?? '');
        const curHit = norm.find(o => o.value === curVal) || norm[0] || { value: curVal, label: curVal };
        const safeKey = this.esc(key);
        const safeLabel = this.esc(label);
        this._settingSelectOpts = this._settingSelectOpts || {};
        this._settingSelectOpts[key] = {
            key,
            label,
            options: norm,
            value: curHit.value,
            onChange: opts && typeof opts.onChange === 'function' ? opts.onChange : null
        };
        const chev = '<svg class="mh-ui-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        return `
            <div class="setting-row" data-setting-key="${safeKey}">
                <div class="setting-text"><div class="setting-label">${safeLabel}</div>${desc ? `<div class="setting-desc">${this.esc(desc)}</div>` : ''}</div>
                <button type="button" class="mh-settings-select-btn" data-select-key="${safeKey}" aria-label="${safeLabel}" aria-haspopup="listbox" aria-expanded="false" onclick="App.openSettingSelect(event, '${safeKey}')"><span>${this.esc(curHit.label)}</span>${chev}</button>
            </div>`;
    },

    openSettingSelect(ev, key) {
        const meta = this._settingSelectOpts && this._settingSelectOpts[key];
        const anchor = ev?.currentTarget || null;
        if (!meta) return;
        const applyChoice = (val, item) => {
            const result = meta.onChange ? meta.onChange(val, item) : this.updateSetting(key, val);
            if (result === false) return;
            meta.value = String(val);
            if (anchor && anchor.querySelector) {
                const span = anchor.querySelector('span');
                if (span) span.textContent = item ? item.label : String(val);
            }
            if (key.startsWith('subtitle') && typeof this.updateSubtitlePreview === 'function') this.updateSubtitlePreview();
        };
        if (anchor && typeof this.openPopover === 'function') {
            this.openPopover({
                anchor,
                id: 'settingSelect-' + key,
                role: 'listbox',
                ariaLabel: meta.label,
                selected: meta.value,
                items: meta.options.map(o => ({ value: o.value, label: o.label })),
                onSelect: (val, item) => applyChoice(val, item)
            });
            return;
        }
        // Fallback when App.openPopover is unavailable (e.g. stripped test harness).
        const curIdx = meta.options.findIndex(o => o.value === String(meta.value));
        const next = meta.options[(curIdx + 1) % meta.options.length];
        if (next) applyChoice(next.value, next);
    },

    sSlider(key, label, min, max, unit, desc, step) {
        const s = Storage.getSettings();
        const safeKey = this.esc(key);
        const safeLabel = this.esc(label);
        const safeUnit = this.esc(unit || '');
        const stepAttr = step != null ? ` step="${this.esc(step)}"` : '';
        const val = s[key];
        const previewHook = key.startsWith('subtitle') ? '; App.updateSubtitlePreview && App.updateSubtitlePreview()' : '';
        return `
            <div class="setting-row" data-setting-key="${safeKey}">
                <div class="setting-text"><div class="setting-label">${safeLabel}</div>${desc ? `<div class="setting-desc">${this.esc(desc)}</div>` : ''}</div>
                <input type="range" class="setting-range" aria-label="${safeLabel}" min="${this.esc(min)}" max="${this.esc(max)}"${stepAttr} value="${this.esc(val)}"
                    oninput="if(App.updateSetting('${safeKey}', parseFloat(this.value))===false)this.value=Storage.getSettings()['${safeKey}']; const _sv=document.getElementById('sliderVal-${safeKey}'); if(_sv) _sv.textContent = this.value + '${safeUnit}'${previewHook}">
                <span class="slider-value" id="sliderVal-${safeKey}">${this.esc(val)}${safeUnit}</span>
            </div>`;
    },

    sRow(label, desc, onclick, key) {
        const keyAttr = key ? ` data-setting-key="${this.esc(key)}"` : '';
        return `
            <div class="setting-row clickable"${keyAttr} onclick="${onclick}">
                <div class="setting-text"><div class="setting-label">${this.esc(label)}</div>${desc ? `<div class="setting-desc">${this.esc(desc)}</div>` : ''}</div>
                <span class="setting-chevron">›</span>
            </div>`;
    },

    sInfo(label, value, desc, key) {
        const keyAttr = key ? ` data-setting-key="${this.esc(key)}"` : '';
        return `
            <div class="setting-row"${keyAttr}>
                <div class="setting-text"><div class="setting-label">${this.esc(label)}</div>${desc ? `<div class="setting-desc">${this.esc(desc)}</div>` : ''}</div>
                <span class="setting-value">${value}</span>
            </div>`;
    },

    /* Mobile Settings breakpoint (matches the <=900px sidebar collapse). */
    _isMobileSettings() {
        return typeof window !== 'undefined' && !!window.matchMedia &&
            window.matchMedia('(max-width: 900px)').matches;
    },

    backHeader(title) {
        const topTabs = ['account', 'appearance', 'tracking', 'layout', 'addons', 'playback', 'data', 'about'];
        if (topTabs.includes(this.settingsPage) && this._isMobileSettings() && this.mobileSettings != null) {
            return `
            <div class="subpage-header">
                <button type="button" class="back-btn" aria-label="Go back" onclick="App.closeMobileSettings()">←</button>
                <h2 class="subpage-title">${this.esc(title)}</h2>
            </div>`;
        }
        if (topTabs.includes(this.settingsPage)) {
            return `<div class="panel-title">${this.esc(title)}</div>`;
        }
        return `
            <div class="subpage-header">
                <button type="button" class="back-btn" aria-label="Go back" onclick="App.backToSettingsTab()">←</button>
                <h2 class="subpage-title">${this.esc(title)}</h2>
            </div>`;
    },

    /* --- Account tab (preserves Step 2 Cloud Sync + Sync size + Guest/Signed-in rules) --- */
    pageAccountTab() {
        const auth = Storage.getAuthState();
        const isGuest = !!auth.isGuest;
        const status = isGuest ? 'Guest (Local Only)' : (auth.email || 'Signed in');
        let syncBlock = '';
        if (isGuest) {
            syncBlock = `<div class="settings-group">${this.sInfo('Cloud Sync', 'Off — guest mode does not sync. Sign in to sync.', '', 'cloudSync')}</div><div style="height:14px"></div>`;
        } else {
            let syncText = 'Never synced yet';
            try {
                const last = (typeof Sync !== 'undefined' && Sync.getLast()) || null;
                if (last) syncText = (last.status === 'synced' ? 'Last synced ' : 'Last sync: ' + last.status + ' — ')
                    + new Date(last.at).toLocaleString() + (last.detail ? ' · ' + last.detail : '');
                else if (Sync && Sync.lastError) syncText = 'Error: ' + Sync.lastError;
            } catch (e) {}
            let sizeLine = '';
            try {
                if (typeof Sync !== 'undefined' && typeof Sync.getPayloadSizeBytes === 'function') {
                    const bytes = Sync.getPayloadSizeBytes();
                    const kb = Math.round(bytes / 1000);
                    const limitKb = 950;
                    let note = '';
                    let style = '';
                    if (bytes >= 950000) {
                        note = ' · Over limit (sync blocked)';
                        style = 'color:var(--ui-danger, #f87171)';
                    } else if (bytes >= 750000) {
                        note = ' · Approaching limit';
                        style = 'color:#fbbf24';
                    }
                    sizeLine = this.sInfo('Sync size', `<span${style ? ` style="${style}"` : ''}>${this.esc(kb + ' KB / ' + limitKb + ' KB' + note)}</span>`, '', 'syncSize');
                }
            } catch (e) {}
            syncBlock = `<div class="settings-group">
                ${this.sInfo('Cloud Sync', this.esc(syncText), '', 'cloudSync')}
                ${sizeLine}
                <button type="button" class="btn-white" onclick="App.syncNowManual()">Sync Now</button>
            </div><div style="height:14px"></div>`;
        }
        return `
            ${this.backHeader('Account')}
            <div class="settings-group">
                ${this.sInfo('Status', this.esc(status), '', 'accountStatus')}
            </div>
            <div style="height:14px"></div>
            ${syncBlock}
            ${isGuest
                ? `<button type="button" class="btn-white" onclick="App.signOut()">Sign In / Create Account</button>`
                : `<button type="button" class="btn-white" onclick="App.signOut()">Sign Out</button>`}
            <div style="height:10px"></div>
            ${isGuest
                ? `<div class="section-label mh-settings-danger-label">DEVICE DATA</div><button type="button" class="btn-secondary mh-settings-danger" data-setting-key="resetLocalData" onclick="App.wipeDeviceData()">Reset All Local Data</button>`
                : ''}`;
    },

    /* Manual Phase 2 sync from Settings → Account. */
    async syncNowManual() {
        const notify = (title, message, kind = 'info') => {
            if (typeof UI !== 'undefined' && typeof UI._customModal === 'function' && kind === 'error') {
                const { wrap, close } = UI._customModal(`
                    <h3 class="modal-title">${UI.esc(title)}</h3>
                    <p class="text-secondary ga-dialog-msg">${UI.esc(message)}</p>
                    <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-ok">Close</button></div>`);
                wrap.querySelector('.ga-dlg-ok')?.addEventListener('click', () => close());
            } else if (typeof UI !== 'undefined' && typeof UI.toast === 'function') {
                UI.toast(message, kind);
            } else if (typeof alert === 'function') {
                alert(message);
            }
        };
        if (typeof Sync === 'undefined') { notify('Cloud Sync', 'Cloud sync is not loaded in this build.', 'warn'); return; }
        const r = await Sync.syncNow({ manual: true });
        const msg = r.message || ('Sync: ' + r.status);
        notify('Cloud Sync', msg, r.status === 'error' ? 'error' : (r.status === 'synced' ? 'success' : 'info'));
        try { this.renderSettings(); } catch (e) {}
    },

    /* Reset All Local Data — the ONLY wipe in the app, behind a styled confirm(). */
    async wipeDeviceData() {
        const msg = 'Reset all local data on this browser? This will permanently delete your profiles, installed addons, watch history, and local library.';
        let ok = false;
        if (typeof UI !== 'undefined' && typeof UI.confirm === 'function') {
            ok = await UI.confirm({ title: 'Reset All Local Data?', message: msg, confirmText: 'Reset Local Data', cancelText: 'Cancel', danger: true });
        } else if (typeof confirm === 'function') {
            ok = confirm(msg);
        }
        if (!ok) return;
        try {
            if (typeof Tracker !== 'undefined') {
                Tracker._wiping = true;
                Tracker._clearOutboxTick();
                Tracker._memOutbox.clear();
                Tracker._outboxIds.clear();
                Tracker._outboxCount = 0;
                Tracker._outboxReasons = {};
                Tracker._outboxSnapshot = [];
                Tracker._memProviderState = {};
                Tracker._memPending.clear();
                Tracker._openScope = null;
                Tracker._scopeGen = (Tracker._scopeGen || 0) + 1;
                this._pendingProgress = {};
            }
        } catch (e) {}
        try {
            if (typeof Sync !== 'undefined') {
                if (Sync._pushTimer) { clearTimeout(Sync._pushTimer); Sync._pushTimer = null; }
                Sync._dirty = false;
            }
        } catch (e) {}
        try { if (typeof TrackStore !== 'undefined' && TrackStore.clearAll) await TrackStore.clearAll(); } catch (e) {}
        Object.keys(localStorage).forEach(k => {
            if (k.startsWith('ganime_')) localStorage.removeItem(k);
        });
        try { sessionStorage.clear(); } catch (e) {}
        window.location.hash = '';
        window.location.reload();
    },

    /* Data & backup page (consolidated from enhancements.js). */
    pageData() {
        return `
            ${this.backHeader('Data & backup')}
            <div class="section-label">INSIGHTS & BACKUP</div>
            <div class="settings-group">
                ${this.sRow('Taste DNA & Insights', 'Total watch time, genres, studios, and score chart.', "typeof GAnimePlus !== 'undefined' && GAnimePlus.openInsightsModal()", 'insights')}
                ${this.sRow('Export Backup (.json)', 'Save profiles, settings, history, and addons locally.', "typeof UI !== 'undefined' && UI.exportBackup()", 'exportBackup')}
                ${this.sRow('Import Backup (.json)', 'Restore a previously exported GAnime backup.', "typeof UI !== 'undefined' && UI.importBackup()", 'importBackup')}
                ${this.sRow('Install GAnime App', 'Add to Home Screen on iPad, iPhone, Android, or PC.', "typeof UI !== 'undefined' && UI.promptInstall()", 'installPwa')}
            </div>`;
    },

    /* About & Credits + Diagnostics & Tools (consolidated from enhancements.js). */
    pageAbout() {
        const card = (title, body) => `
            <div class="credit-card">
                <div class="credit-title">${title}</div>
                <div class="credit-body">${body}</div>
            </div>`;
        const d = (typeof UI !== 'undefined' && typeof UI.getDiagnostics === 'function') ? UI.getDiagnostics() : null;
        const diagTools = d ? `
            <div class="section-label" style="margin-top:20px">DIAGNOSTICS & TOOLS</div>
            <div class="settings-group">
                ${this.sInfo('Platform', this.esc(d.platform + (d.standalone ? ' (PWA)' : ' (Browser)')))}
                ${this.sInfo('Viewport', this.esc(d.viewport))}
                ${this.sInfo('Local Storage', `${d.storageKB} KB (${d.storageKeys} keys)`)}
                ${this.sInfo('Picture-in-Picture', d.pipSupported ? 'Supported' : 'Unavailable')}
                ${this.sInfo('MediaSession', d.mediaSessionSupported ? 'Supported' : 'Unavailable')}
                <div class="setting-row" data-setting-key="debugLogs">
                    <div class="setting-text"><div class="setting-label">Debug Logging</div><div class="setting-desc">Print internal logs to browser console.</div></div>
                    <label class="switch">
                        <input type="checkbox" aria-label="Debug Logging" ${d.debugLogs ? 'checked' : ''} onchange="UI.log.setDebug(this.checked); UI.toast('Debug logging ' + (this.checked ? 'enabled' : 'disabled'), 'info')">
                        <span class="switch-track"></span>
                    </label>
                </div>
                ${this.sRow('Copy Diagnostic Report', 'Useful when reporting bugs.', "UI.copyText(JSON.stringify(UI.getDiagnostics(), null, 2), 'Diagnostics copied')", 'diagnosticReport')}
                ${this.sRow('Keyboard Shortcuts', 'View player & navigation hotkeys.', "typeof PlayerPlus !== 'undefined' && PlayerPlus.openShortcuts()", 'shortcuts')}
            </div>` : '';
        return `
            ${this.backHeader('About & Credits')}
            <div class="credit-card wide" data-setting-key="playbackDiagnostics">
                <div class="credit-title">Playback diagnostics</div>
                <div class="credit-body">Local startup, seek and playback records. No media URLs, tokens or titles are included.</div>
                <div class="mh-settings-actions">
                    <button class="btn-mini" type="button" onclick="globalThis.ganimeDiagShow?.()">Copy Diagnostics</button>
                    <button class="btn-mini" type="button" onclick="this.textContent=globalThis.ganimeDiagClear?.()===true?'Cleared':'Clear failed'">Clear Diagnostics</button>
                </div>
            </div>
            <p class="text-secondary" style="margin-bottom:16px">A client-side anime web app with zero backend video hosting. All catalogue metadata is retrieved directly via public GraphQL and REST APIs.</p>
            <div class="credit-grid">
                ${card('AniList GraphQL API', 'Provides comprehensive anime metadata, rankings, airing schedules, and cover imagery.')}
                ${card('ani.zip API', 'Cross-database mappings between AniList, MyAnimeList, TVDb, and IMDb IDs.')}
                ${card('AniSkip Service', 'Crowdsourced timestamp intervals for opening (OP) and ending (ED) skip buttons.')}
                ${card('Libmedia (patched)', 'Active WebCodecs/WASM playback engine supporting HLS, MPEG-DASH, and direct file playback inside GAnime.')}
                ${card('movi-player by MrUjjwalG', 'Creator of movi-player — the foundational player architecture behind GAnime, credited here and in the GitHub About. Without it, the app would be just a fancy showcase.')}
                ${card('Built with Muse & Gemini', 'Designed and built by Isolated in a three-way collaboration — Muse (build & verification) and Gemini (analysis & benchmarking).')}
            </div>
            <div class="credit-card wide">
                <div class="credit-title">♥ NuvioWeb Inspiration</div>
                <div class="credit-body">UI and player design inspired by NuvioWeb — modern glass styling, floating control pills, and a sleek dark aesthetic.</div>
            </div>
            ${diagTools}`;
    },

    setCwSource(value) {
        if (this.updateSetting('continueWatchingSource', value) === false) return;
        this.renderSettings();
        this.renderContinueWatching();
    },

    _trackerStatusHTML(providerName, inModal) {
        if (typeof Tracker === 'undefined' || !Tracker.getProviderSummary) return '';
        const sum = Tracker.getProviderSummary(providerName);
        if (!sum) return '';
        const parts = [];
        const now = Date.now();
        const refreshJs = inModal ? 'App.closeModal(); App.renderSettings();' : 'App.renderSettings();';
        if (sum.needsAuth > 0) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${sum.needsAuth} change${sum.needsAuth === 1 ? '' : 's'} waiting — reconnect to send</div>`);
        } else if (sum.providerNeedsAuth && sum.authReason) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${this.esc(sum.authReason)}</div>`);
        }
        if (sum.pausedUntil && sum.pausedUntil > now) {
            const mins = Math.max(1, Math.ceil((sum.pausedUntil - now) / 60000));
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">Paused (${mins}m)${sum.pauseReason ? ' — ' + this.esc(sum.pauseReason.slice(0, 90)) : ''}</div>`);
        }
        if (sum.failedPermanent > 0) {
            (sum.failedItems || []).forEach(x => {
                const label = (x.payload && x.payload.title) || x.titleId;
                parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">Failed: ${this.esc(label)} — ${this.esc((x.lastError || 'Rejected').slice(0, 80))} <button type="button" class="btn-mini" onclick="Tracker.dismissOutboxItem(${this.esc(JSON.stringify(x.id))}).then(() => { ${refreshJs} })">Dismiss</button></div>`);
            });
        }
        if (sum.heldMismatch > 0) {
            parts.push(`<div class="text-secondary" style="font-size:12px; margin-top:4px">${sum.heldMismatch} change${sum.heldMismatch === 1 ? '' : 's'} held from previous account <button type="button" class="btn-mini" onclick="Tracker.discardHeldOutbox(${this.esc(JSON.stringify(providerName))}).then(() => { ${refreshJs} })">Discard</button></div>`);
        }
        return parts.join('');
    },

    pageTracking() {
        const s = Storage.getSettings();
        const al = Storage.getAnilistConn();
        const mal = Storage.getMalConn();
        const sk = Storage.getSimklConn();
        const statCard = (name, ok, who, onclick) => `
            <div class="tracker-stat-card">
                <div class="tsc-top"><span class="tsc-name">${name}</span><span class="tsc-dot ${ok ? 'on' : ''}"></span></div>
                <div class="tsc-state">${ok ? this.esc(who || 'Connected') : 'Not configured'}</div>
                ${this._trackerStatusHTML(name, false)}
                <button type="button" class="btn-mini" onclick="${onclick}">${ok ? 'Manage' : 'Connect'}</button>
            </div>`;
        const cw = s.continueWatchingSource || 'tracked';
        return `
            ${this.backHeader('Tracking')}
            <div class="tracker-stat-row" data-setting-key="trackerConnections">
                ${statCard('AniList', !!(al && al.accessToken), al && al.user ? '@' + al.user.name : '', (al && al.accessToken) ? "App.openTrackerManage('anilist')" : 'App.connectAnilistOneClick()')}
                ${statCard('MyAnimeList', !!(mal && (mal.accessToken || mal.hasList)), mal && mal.user ? '@' + mal.user.name : '', (mal && (mal.accessToken || mal.hasList)) ? "App.openTrackerManage('mal')" : 'App.connectMalOneClick()')}
                ${statCard('Simkl', !!(sk && sk.accessToken), sk && sk.user ? '@' + sk.user.name : '', (sk && sk.accessToken) ? "App.openTrackerManage('simkl')" : 'App.connectSimklOneClick()')}
            </div>
            <div class="section-label">PREFERRED TRACKER</div>
            <div class="settings-group">${this.sSelect('librarySource', 'Preferred Tracker (Library & Continue Watching)', ['Auto', 'AniList', 'MyAnimeList', 'Simkl'], 'Primary tracker used for Library and Continue Watching.')}</div>
            <div class="section-label">CONTINUE WATCHING DATA SOURCE</div>
            <div class="cw-source-row" data-setting-key="continueWatchingSource">
                <button type="button" class="cw-source-card ${cw === 'cloud' ? 'active' : ''}" onclick="App.setCwSource('cloud')">
                    <span class="cw-source-name">GAnime Cloud</span>
                    <span class="cw-source-sub">Cross-device sync store</span>
                </button>
                <button type="button" class="cw-source-card ${cw === 'tracked' ? 'active' : ''}" onclick="App.setCwSource('tracked')">
                    <span class="cw-source-name">Tracked Sync</span>
                    <span class="cw-source-sub">AniList / MAL / Simkl</span>
                </button>
            </div>`;
    },

    /* Manage modal for a CONNECTED tracker. */
    openTrackerManage(provider) {
        const conns = {
            anilist: { name: 'AniList', conn: Storage.getAnilistConn() || {}, disc: 'App.anilistDisconnect()', recon: 'App.connectAnilistOneClick()' },
            mal: { name: 'MyAnimeList', conn: Storage.getMalConn() || {}, disc: 'App.malDisconnect()', recon: 'App.connectMalOneClick()' },
            simkl: { name: 'Simkl', conn: Storage.getSimklConn() || {}, disc: 'App.simklDisconnect()', recon: 'App.connectSimklOneClick()' }
        };
        const p = conns[provider];
        if (!p) return;
        const who = p.conn.user ? this.esc(p.conn.user.name) : 'Connected';
        const syncLine = (provider === 'simkl' && p.conn.needsReconnect) ? 'login expired — reconnect to keep syncing.' : 'sync is live.';
        const statusHtml = this._trackerStatusHTML(p.name, true);
        this.openModal(`
            <h3 class="modal-title">${this.esc(p.name)}</h3>
            <p class="text-secondary">Connected as <b>${who}</b> — ${syncLine}</p>
            ${statusHtml ? `<div style="margin-top:8px">${statusHtml}</div>` : ''}
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:14px">
                ${provider === 'mal' ? `<button type="button" class="btn-secondary" onclick="App.closeModal(); App.openMalConnect()">Sync / Update</button>` : ''}
                <button type="button" class="btn-secondary" onclick="App.closeModal(); ${p.recon}">Reconnect</button>
                <button type="button" class="btn-primary" onclick="App.closeModal(); ${p.disc}">Disconnect</button>
                <button type="button" class="btn-secondary" onclick="App.closeModal()">Close</button>
            </div>
        `);
    },

    /* Which tracker currently powers Library / Continue Watching. */
    activeTrackerName() {
        const pref = Storage.getSettings().librarySource;
        const al = Storage.getAnilistConn();
        const mal = Storage.getMalConn();
        const simkl = Storage.getSimklConn();
        const alOk = !!(al && al.accessToken);
        const malOk = !!(mal && (mal.accessToken || mal.hasList));
        const skOk = !!(simkl && simkl.accessToken);
        if (pref === 'AniList' && alOk) return 'AniList';
        if (pref === 'MyAnimeList' && malOk) return 'MyAnimeList';
        if (pref === 'Simkl' && skOk) return 'Simkl';
        if (alOk) return 'AniList';
        if (skOk) return 'Simkl';
        if (malOk) return 'MyAnimeList';
        return 'Local';
    },

});
