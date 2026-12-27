// ============================================================
// GAnime — config.js (Step 2: core foundation)
// App constants, accent presets, default profiles, default settings.
// Settings defaults follow the real Nuvio Enhanced app defaults.
// ============================================================
const Config = {
    APP_NAME: 'GAnime',
    APP_VERSION: 'GAnime 0.1.0',

    /* GAnime's own OAuth client IDs, baked in so connecting a
       tracker never asks the user to type developer details.
       AniList (54686), Simkl and MAL are Isolated's official
       apps, all redirecting to ganime.pages.dev with a
       ?provider= tag. Simkl/MAL token swaps run through the
       Cloudflare relay (RELAY_URL) so no secret ever ships
       in this public code. */
    OAUTH: {
        ANILIST_CLIENT_ID: '54686',
        SIMKL_CLIENT_ID: '49dfaf44602c7464026066ff52eb2e4fb797f26a136a2107c250e5d9f73f8a7b',
        MAL_CLIENT_ID: 'f15fbfc461e31b1674c0747f5e680f01',
        RELAY_URL: 'https://ganime-relay.gp237372.workers.dev'
    },

    /* Firebase Auth (Spark, REST, Phase 1 login only).
       Fill these from Firebase console > Project settings > Your apps
       (Web </>). apiKey is the PUBLIC web key, not a secret — but set
       Authorized Domains in Firebase console to the live Pages URL
       (+ localhost for testing). NEVER put a service-account / Admin
       SDK key here. Leave apiKey empty and the gate falls back to
       Guest mode only (no fake sign-in) until a project exists. */
    FIREBASE: {
        apiKey: 'AIzaSyAQoVcRZ1pd6RTBGjdDOTYdIlBv7B-0SVM',
        authDomain: 'ganime-1a0a1.firebaseapp.com',
        projectId: 'ganime-1a0a1',
        appId: '1:556800923220:web:36c9511b40d604bf03bfc1'
    },
    DATA_VERSION: 3,   // marker only — getProfiles() writes it and resets nothing

    // Theme swatches exactly as the real app's Layout page names them.
    ACCENT_PRESETS: [
        { id: 'sumi', name: 'Sumi', color: '#FFFFFF', secondary: '#BDBDBD', surface: '#181818', text: '#EEEEEE', background: '#000000' },
        { id: 'sakura', name: 'Sakura', color: '#FF8FAB', secondary: '#CDB4DB', surface: '#35202D', text: '#FFF0F3', background: '#000000' },
        { id: 'tsuki', name: 'Tsuki', color: '#89B4FA', secondary: '#B4BEFE', surface: '#24283B', text: '#CDD6F4', background: '#000000' },
        { id: 'take', name: 'Take', color: '#50C878', secondary: '#A8E6CF', surface: '#142820', text: '#D8F3DC', background: '#000000' },
        { id: 'kurenai', name: 'Kurenai', color: '#FF4757', secondary: '#FF8A80', surface: '#30151B', text: '#FFE4E6', background: '#000000' },
        { id: 'fuji', name: 'Fuji', color: '#BB9AF7', secondary: '#CBA6F7', surface: '#231A35', text: '#E8D5FF', background: '#000000' },
        { id: 'koi', name: 'Koi', color: '#FFB86C', secondary: '#F6C177', surface: '#302418', text: '#FFF1D6', background: '#000000' },
        { id: 'yuki', name: 'Yuki', color: '#A5D8FF', secondary: '#D8DEE9', surface: '#202830', text: '#F8FAFC', background: '#000000' },
        { id: 'yoru', name: 'Yoru', color: '#00E5FF', secondary: '#FF79C6', surface: '#1A1B26', text: '#CDD6F4', background: '#000000' },
        { id: 'white',   name: 'White',   color: '#ffffff', secondary: '#d4d4d4' },
        { id: 'crimson', name: 'Crimson', color: '#ef2d3f', secondary: '#b91c1c' },
        { id: 'ocean',   name: 'Ocean',   color: '#2196f3', secondary: '#1565c0' },
        { id: 'violet',  name: 'Violet',  color: '#9c27b0', secondary: '#6a1b9a' },
        { id: 'emerald', name: 'Emerald', color: '#4caf50', secondary: '#2e7d32' },
        { id: 'amber',   name: 'Amber',   color: '#ff9800', secondary: '#e65100' },
        { id: 'rose',    name: 'Rose',    color: '#e91e63', secondary: '#ad1457' }
    ],

    // Avatar catalog for the Add Profile screen. Bram the bear is the real
    // app's default (first) avatar; the rest are placeholder catalog entries.
    AVATAR_CATALOG: [
        { name: 'Bram',  emoji: '🐻', bg: '#f48fb1' },
        { name: 'Moo',   emoji: '🐮', bg: '#b39ddb' },
        { name: 'Pig',   emoji: '🐷', bg: '#64b5f6' },
        { name: 'Owl',   emoji: '🦉', bg: '#4db6ac' },
        { name: 'Leo',   emoji: '🦁', bg: '#dce775' },
        { name: 'Cat',   emoji: '🐱', bg: '#ba68c8' },
        { name: 'Fox',   emoji: '🦊', bg: '#ffb74d' },
        { name: 'Bunny', emoji: '🐰', bg: '#e57373' },
        { name: 'Panda', emoji: '🐼', bg: '#ffa726' },
        { name: 'Ghost', emoji: '👻', bg: '#4dd0e1' },
        { name: 'Bot',   emoji: '🤖', bg: '#90a4ae' },
        { name: 'Frog',  emoji: '🐸', bg: '#81c784' },
        { name: 'Monk',  emoji: '🐵', bg: '#a1887f' },
        { name: 'Uni',   emoji: '🦄', bg: '#f06292' },
        { name: 'Drago', emoji: '🐲', bg: '#7986cb' },
        { name: 'Alien', emoji: '👽', bg: '#aed581' },
        {"name":"Koala","emoji":"🐨","bg":"#b7c4d8","category":"Animals"},
        {"name":"Penguin","emoji":"🐧","bg":"#9ec7e6","category":"Animals"},
        {"name":"Tiger","emoji":"🐯","bg":"#f6be78","category":"Animals"},
        {"name":"Otter","emoji":"🦦","bg":"#b6a093","category":"Animals"},
        {"name":"Wolf","emoji":"🐺","bg":"#a8afc6","category":"Animals"},
        {"name":"Deer","emoji":"🦌","bg":"#dfb699","category":"Animals"},
        {"name":"Wizard","emoji":"🧙","bg":"#b5a3eb","category":"Fantasy"},
        {"name":"Crystal","emoji":"🔮","bg":"#c4a1e6","category":"Fantasy"},
        {"name":"Star","emoji":"🌟","bg":"#f3d589","category":"Icons"},
        {"name":"Moon","emoji":"🌙","bg":"#a9b7eb","category":"Icons"},
        {"name":"Sakura","emoji":"🌸","bg":"#f8b8cb","category":"Icons"},
        {"name":"Comet","emoji":"☄️","bg":"#94b9df","category":"Icons"},
        {"name":"Flame","emoji":"🔥","bg":"#ef9b80","category":"Icons"},
        {"name":"Cloud","emoji":"☁️","bg":"#9dcbd8","category":"Icons"},
        {"name":"Rocket","emoji":"🚀","bg":"#b3b6e2","category":"Icons"},
        {"name":"Sparkle","emoji":"✨","bg":"#d5c2a2","category":"Icons"}
    ],

    // SAMPLE catalog for Home / Details (Stage 4). Placeholder meta + gradient
    // poster art — the AniList step replaces all of this with real data.
    SAMPLE_TITLES: [
        { id: 'frieren',   title: 'Frieren: Beyond Journey\u2019s End', year: 2023, score: 9.4, eps: 28,   type: 'TV',    hue: 160, genres: ['Adventure', 'Drama', 'Fantasy'], synopsis: 'An elf mage outlives her hero party and sets out to understand the humans she barely knew.' },
        { id: 'solo',      title: 'Solo Leveling',                      year: 2024, score: 8.5, eps: 25,   type: 'TV',    hue: 262, genres: ['Action', 'Fantasy'], synopsis: 'The weakest hunter of all mankind gains a system that lets him level up without limit.' },
        { id: 'jjk',       title: 'Jujutsu Kaisen',                     year: 2020, score: 8.6, eps: 47,   type: 'TV',    hue: 275, genres: ['Action', 'Supernatural'], synopsis: 'A student swallows a cursed finger and joins a school of sorcerers who fight curses.' },
        { id: 'bleach',    title: 'Bleach: Thousand-Year Blood War',    year: 2022, score: 9.0, eps: 40,   type: 'TV',    hue: 210, genres: ['Action', 'Supernatural'], synopsis: 'The Soul Society faces its oldest enemy in a war a thousand years in the making.' },
        { id: 'onepiece',  title: 'One Piece',                          year: 1999, score: 8.9, eps: 1150, type: 'TV',    hue: 8,   genres: ['Adventure', 'Action', 'Comedy'], synopsis: 'Luffy and the Straw Hats sail the Grand Line hunting the legendary One Piece.' },
        { id: 'demonslayer', title: 'Demon Slayer',                     year: 2019, score: 8.7, eps: 55,   type: 'TV',    hue: 190, genres: ['Action', 'Supernatural'], synopsis: 'Tanjiro joins the Demon Slayer Corps to avenge his family and save his sister.' },
        { id: 'spyfamily', title: 'Spy x Family',                       year: 2022, score: 8.4, eps: 37,   type: 'TV',    hue: 340, genres: ['Comedy', 'Action', 'Slice of Life'], synopsis: 'A spy, an assassin and a telepath form a fake family — none know the others\u2019 secrets.' },
        { id: 'chainsaw',  title: 'Chainsaw Man',                       year: 2022, score: 8.5, eps: 12,   type: 'TV',    hue: 24,  genres: ['Action', 'Horror'], synopsis: 'A broke devil hunter merges with his pet devil and becomes Chainsaw Man.' },
        { id: 'aot',       title: 'Attack on Titan',                    year: 2013, score: 9.0, eps: 89,   type: 'TV',    hue: 20,  genres: ['Action', 'Drama'], synopsis: 'Humanity hides behind walls from man-eating Titans — until the walls fall.' },
        { id: 'apothecary', title: 'The Apothecary Diaries',            year: 2023, score: 8.6, eps: 48,   type: 'TV',    hue: 96,  genres: ['Drama', 'Mystery'], synopsis: 'A poison-obsessed apothecary solves mysteries inside the imperial court.' },
        { id: 'edgerunners', title: 'Cyberpunk: Edgerunners',           year: 2022, score: 8.3, eps: 10,   type: 'TV',    hue: 318, genres: ['Sci-Fi', 'Action'], synopsis: 'A street kid in Night City gambles everything on becoming an edgerunner.' },
        { id: 'yourname',  title: 'Your Name',                          year: 2016, score: 8.9, eps: 1,    type: 'Movie', hue: 230, genres: ['Romance', 'Drama', 'Fantasy'], synopsis: 'Two teenagers who have never met begin waking up in each other\u2019s bodies.' },
        { id: 'spirited',  title: 'Spirited Away',                      year: 2001, score: 8.8, eps: 1,    type: 'Movie', hue: 130, genres: ['Fantasy', 'Adventure'], synopsis: 'A girl trapped in a bathhouse for spirits must work to free her parents.' },
        { id: 'mhm',       title: 'My Happy Marriage',                  year: 2023, score: 8.2, eps: 25,   type: 'TV',    hue: 350, genres: ['Romance', 'Drama', 'Fantasy'], synopsis: 'A mistreated daughter is married off to a commander rumoured to be cold-hearted.' }
    ],

    // No default profile (2026-10-23 ruling): the app seeds NOTHING.
    // A new user creates their first profile to use the app; the
    // first profile created becomes Primary. Limit: 3 profiles.
    DEFAULT_PROFILES: [],
    PROFILE_LIMIT: 3,

    // Per-profile settings defaults (names mirror the real app's settings map)
    DEFAULT_SETTINGS: {
        // Appearance / theme
        accentId: 'sumi',
        accentGradient: false,
        amoledBlack: false,

        // Playback page (real app)
        loadingOverlay: true,
        contentWarnings: true,
        preferredAudioLanguage: 'Device language',
        secondaryAudioLanguage: 'None',
        preferredSubtitleLanguage: 'English',
        secondarySubtitleLanguage: 'None',
        stripSDH: false,
        useForcedSubtitles: false,
        preferredLanguagesOnly: false,
        subtitleSize: 18,
        subtitleOffset: 20,
        subtitleBold: false,

        // AniSkip (anime skipping — api.aniskip.com community timestamps)
        aniskipEnabled: true,
        aniskipAutoOp: false,
        aniskipAutoEd: false,
        aniskipAutoRecap: false,
        aniskipRecap: true,
        aniskipShowButton: true,

        // Tracking sources (real app Tracking page)
        librarySource: 'Auto',
        libraryDefaultSource: 'Local',
        libraryRemember: true,
        libraryLayout: 'grid',
        libraryProgressBars: true,
        libraryEpisodeBadge: true,
        libraryStatusCounts: true,
        librarySavedEpisodes: true,
        watchProgressSource: 'Local',
        continueWatchingSource: 'tracked',   // 'tracked' | 'cloud' (Fix 8b selector)

        // Connected Services (real app)
        cloudLibrary: false,
        resolvePlayableLinks: false,

        // Layout
        navBarStyle: 'floating_pill',
        navBarPosition: 'bottom',       // 'bottom' | 'top'
        liquidGlassTab: true,
        showHero: true,
        homeHeroSource: 'Trending Now',
        homeHeroCount: 5,
        homeHeroArtwork: 'auto',
        homeHeroHeight: 'standard',
        homeHeroAutoRotate: true,
        homeHeroInterval: 8,
        homeHeroSynopsis: true,
        homeHeroMetadata: true,
        homeHeroGenres: true,
        homePosterWidth: 126,
        homePosterRadius: 12,
        homePosterGap: 12,
        homePosterLabels: true,
        homePosterMetadata: true,
        homeLibraryBadge: true,
        homeCatalogOrder: [],
        homeHiddenCatalogs: [],
        homeGridDensity: 'adaptive',
        homeCwProgress: true,
        globalCatalogOrientation: 'portrait',
        showContinueWatching: true,
        continueWatchingStyle: 'wide',
        heroStyle: 'full_bleed',        // 'full_bleed' | 'card'
        heroTrailerAutoplay: false,
        heroTrailerSound: false,
        heroTrailerDelay: 'Instant',
        dynamicBackgroundColor: true,
        catalogAccentUnderline: false,
        detailBudgetRevenue: true,
        detailIconActionRow: true,
        detailTrailerSound: false,
        streamsSearchBar: false,

        // Playback
        swipeToSeek: true,
        seekInterval: 5,   // centre seek buttons + ArrowLeft/Right, seconds (5/10/15/30 via slider)
        miniPlayer: false,
        privateViewing: false,
        autoFullscreen: true,
        includeWatchedRandom: false,
        seekBarThumbnails: true,
        movieRecommendations: true,
        bufferMin: 15,
        bufferMax: 50,
        bufferStart: 2.5,
        bufferAfterStall: 5,
        bufferBack: 30,
        bufferTargetSize: 64,
        subtitleBgTransparency: 50,

        // Content & Discovery
        tmdbEpisodeRatings: true,

        // Downloads
        showDownloadButton: true,
        allowMobileData: false,
        downloadLocation: 'Internal Storage',

        // Integrations (Live TV)
        showLiveTvInNav: true,
        liveTvConfigured: false,        // true once an M3U / Xtream / Stalker source is added
        epgAutoDetect: true,

        // Notifications
        episodeReleaseAlerts: false,

        // Phases 1–4 Enhancements
        glassLevel: 'balanced',         // 'off' | 'dark' | 'balanced' | 'vivid'
        uiFontPreset: 'Default',        // 'Default' | 'System' | 'Rounded' | 'Mono'
        customBgUrl: '',
        cwShowTitle: true,
        cwShowBadge: true,
        spoilerSafe: false,
        doubleTapSeek: true,
        watchedThreshold: 85,           // 80–99%
        nightMode: 'Off',               // 'Off' | 'Light' | 'Medium' | 'Strong'
        volumeBoost: 100,               // 100–200%
        autoNextEp: true,
        subtitleShadow: false,
        subtitleOutlineBlur: false,
        subtitleBgPerLine: true,

        // About
        updateChannel: 'Beta'
    }
};
