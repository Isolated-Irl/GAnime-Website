# GAnime — Complete A–Z Diagnosis, Audit & Improvement Roadmap

> **Reference comparison:** [NuvioMobile-Enhanced](https://github.com/luqmanfadlli/NuvioMobile-Enhanced) vs **GAnime** (`test` branch, commit `a708bd3`)  
> **Scope:** UI/UX, Anime/AniList features, Player, Streams, Library, Calendar, Settings, Profiles, Accessibility, Performance, Security, PWA, Architecture & Documentation  
> **Status:** Local audit only (no changes pushed to GitHub)

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [What GAnime Already Does Well](#2-what-ganime-already-does-well)
3. [Project Snapshot & Code Metrics](#3-project-snapshot--code-metrics)
4. [A–Z Diagnosis (Every Area Checked)](#4-az-diagnosis-every-area-checked)
   - [A. Architecture & Code Structure](#a-architecture--code-structure)
   - [B. Accessibility (a11y)](#b-accessibility-a11y)
   - [C. Addons & Stream Discovery](#c-addons--stream-discovery)
   - [D. AniList Integration & Anime Depth](#d-anilist-integration--anime-depth)
   - [E. Authentication, Profiles & Insights](#e-authentication-profiles--insights)
   - [F. Branding, Themes & Color Contrast](#f-branding-themes--color-contrast)
   - [G. Calendar & Airing Schedule](#g-calendar--airing-schedule)
   - [H. Continue Watching & Watch Progress](#h-continue-watching--watch-progress)
   - [I. CSS, Layout & Responsiveness](#i-css-layout--responsiveness)
   - [J. Dead Config & Unused Scaffolding](#j-dead-config--unused-scaffolding)
   - [K. Details Page & Episode Navigator](#k-details-page--episode-navigator)
   - [L. Documentation Accuracy](#l-documentation-accuracy)
   - [M. Error Handling & Resilience](#m-error-handling--resilience)
   - [N. External Players & Downloads](#n-external-players--downloads)
   - [O. Home Screen & Hero Carousel](#o-home-screen--hero-carousel)
   - [P. Library & List Management](#p-library--list-management)
   - [Q. Modals, Dialogs & User Feedback](#q-modals-dialogs--user-feedback)
   - [R. Navigation, Routing & Gestures](#r-navigation-routing--gestures)
   - [S. Performance & Caching](#s-performance--caching)
   - [T. Player & Subtitles](#t-player--subtitles)
   - [U. PWA, Offline & Install Experience](#u-pwa-offline--install-experience)
   - [V. Search & Discovery Filters](#v-search--discovery-filters)
   - [W. Security & CSP](#w-security--csp)
   - [X. SEO, Social Previews & Meta Tags](#x-seo-social-previews--meta-tags)
   - [Y. Settings UX & Missing Controls](#y-settings-ux--missing-controls)
   - [Z. Sync, Trackers & Outbox](#z-sync-trackers--outbox)
5. [Feature Comparison: NuvioMobile-Enhanced vs GAnime](#5-feature-comparison-nuviomobile-enhanced-vs-ganime)
6. [Web-Feasible vs Native-Only Features](#6-web-feasible-vs-native-only-features)
7. [Anime-First Features That Will Make GAnime Better Than Nuvio](#7-anime-first-features-that-will-make-ganime-better-than-nuvio)
8. [Immediate Bugs & Quick Wins Checklist](#8-immediate-bugs--quick-wins-checklist)
9. [Prioritized Implementation Roadmap](#9-prioritized-implementation-roadmap)
10. [Suggested First Sprint (Safe on `test` Branch)](#10-suggested-first-sprint-safe-on-test-branch)

---

## 1. Executive Summary

GAnime is **surprisingly strong under the hood** for a zero-build vanilla HTML/CSS/JS web app. You already have:
- Real **AniList GraphQL** integration + OAuth for AniList, Simkl, and MAL (read-only/relay)
- **Optimistic tracking sync + retry outbox** (Phases 5–6 in `js/app.js` & `js/trackstore.js`)
- **Firebase Auth + Firestore cloud sync** with per-store conflict resolution (`js/firestore.js`)
- **Lazy-loaded `movi-player`** with AniSkip (OP/ED/Recap) and 85% auto-watched marking
- **16 theme presets**, **theme pre-paint** (no green logo flash!), **multi-profile support**, **PWA shell**, and **hash routing**

Where GAnime falls behind **NuvioMobile-Enhanced** (and feels rougher to users) is **mostly UI/UX polish, anime-specific depth on the Details/Profile screens, stream management, player ergonomics, and code maintainability**—not the core engine:

1. **Half of `Config.DEFAULT_SETTINGS` is unused:** **33 out of 67** settings keys exist only in `js/config.js` with no UI or runtime wiring, and **4 more** (`accentGradient`, `loadingOverlay`, `subtitleOffset`, `subtitleBold`) are wired in code with no UI toggle/slider.
2. **Details & AniList depth is under-used:** `js/anilist.js` does not yet fetch `relations` (sequels/prequels/OVAs), `recommendations` (More Like This), `characters`, `staff`, `reviews`, `scoreDistribution`, or `statusDistribution`—even though `README.md` mentions recommendations.
3. **Nuvio-inspired polish is mostly missing:** Dynamic artwork-tinted background, hero trailer autoplay, episode search/jump/sort navigator, Smart Streams sorting/filtering/pinning/last-used badge, player PiP button, MediaSession lock-screen controls, Sync-subtitles-by-ear, Web Audio Night Mode, and Profile Taste DNA / Insights.
4. **User-facing rough edges:** **21 native browser dialogs** (`alert()` / `confirm()` / `prompt()`), **4 accent themes failing WCAG AA contrast**, hidden setting descriptions that make toggles confusing, and dead DOM scaffolding for `#screen-livetv` and `#screen-downloads`.
5. **Maintainability & security debt:** `js/app.js` is a **8,297-line (461 KB)** single file with **184 inline `onclick=` handlers**, **275 empty `catch {}` blocks**, **limited accessibility attributes**, and a **CSP `form-action` mismatch** in `_headers`.

---

## 2. What GAnime Already Does Well

Before changing anything, keep what already works great:
- **Zero-build simplicity:** Instant local testing (`python3 -m http.server 8080`) and easy deployment to Cloudflare Pages.
- **Pre-paint theme script (`index.html` L29–L53):** Prevents flashing the wrong accent color on initial load.
- **Animated SVG splash screen (`index.html` L61–L86):** Clean, lightweight, skips on repeat tab loads via `sessionStorage`, and respects `prefers-reduced-motion`.
- **Smart API discipline (`js/anilist.js`):** Separate slim `CAL_FIELDS` for calendar queries, rate-limit gateway helpers (`_gwWaitTurn`, `_gwNoteFailure`), and status-aware TTL caching.
- **Real offline-tolerant sync architecture:** `js/trackstore.js` + optimistic outbox with exponential backoff + Firestore REST merge conflict resolution (`js/firestore.js`).
- **Lazy-loaded player (`js/player.js` L814–L823):** `movi-player` only downloads when the user opens a video, keeping initial page loads fast.
- **Privacy-friendly addon model:** Zero hosted media, clean OAuth relay setup (`Config.OAUTH.RELAY_URL`), and `_headers` security baseline.
- **AniSkip built in:** Community OP/ED/Recap skipping with auto-skip toggles—something anime fans love.

---

## 3. Project Snapshot & Code Metrics

| File | Size | Lines | Role |
|---|---:|---:|---|
| `js/app.js` | 461 KB | 8,297 | Monolithic UI, routing, state, search, calendar, library, streams, settings, sync outbox |
| `js/player.js` | 114 KB | 1,987 | `movi-player` wrapper, tracks, subtitles, AniSkip, external player, episode/source drawers |
| `css/style.css` | 79 KB | 1,438 | Entire design system, themes, layout, responsive rules, splash animations |
| `js/firestore.js` | 65 KB | 1,303 | Firestore REST cloud sync + conflict merge |
| `js/anilist.js` | 60 KB | 1,085 | AniList GraphQL client, gateway queue, queries, OAuth |
| `js/storage.js` | 33 KB | 698 | `localStorage` wrapper, profiles, multi-tab sync, quota eviction |
| `js/trackstore.js` | 21 KB | 473 | IndexedDB + mirror store for tracker lists, title cache, outbox |
| `index.html` | 16 KB | 265 | App shell, SVG splash, gates, screens, floating nav |
| `js/config.js` | 12 KB | 198 | Constants, OAuth/Firebase config, 16 presets, 67 default settings |
| `js/firebase.js` | 10 KB | 208 | Firebase Auth REST client |
| `js/addons.js` | 6 KB | 127 | Stremio-style addon manifest/catalog/stream fetcher |
| `sw.js` | 2 KB | 54 | Network-first app-shell service worker |
| `_headers` | 1.7 KB | 30 | Cloudflare Pages security & cache headers |

**Key static audit counts:**
- Inline event handlers: **170 `onclick=`** (`app.js`) + **14 `onclick=`** (`player.js`) + **11 `oninput=`** + **14 `onchange=`** = **209 inline handlers**
- DOM HTML injection points: **54 `innerHTML` + 1 `outerHTML`** (`app.js`) + **7 `innerHTML`** (`player.js`)
- Empty `catch {}` blocks: **275** across `js/*.js` (`app.js`: 96, `player.js`: 96, `storage.js`: 28, `firestore.js`: 25, `trackstore.js`: 16, `anilist.js`: 11, `firebase.js`: 3)
- Native dialogs: **20** in `app.js` (`alert`/`confirm`/`prompt`) + **1** `prompt()` in `player.js`
- Accessibility attributes in JS: **9 `aria-`**, **3 `role=`**, **4 `tabindex`** in `app.js`; **0** in `player.js`
- CSS notes: **24 `backdrop-filter`**, **21 `!important`**, **1 `:focus-visible`**, `prefers-reduced-motion` **supported**, `prefers-color-scheme` **not used**

---

## 4. A–Z Diagnosis (Every Area Checked)

### A. Architecture & Code Structure
- **Issue:** `js/app.js` holds almost the entire app (8,297 lines). Finding bugs, changing UI, or letting collaborators work safely is hard.
- **Improvement:** Gradually split `js/app.js` into focused modules (no bundler required—plain ES modules or ordered `<script>` files):
  - `js/ui/home.js`, `js/ui/search.js`, `js/ui/calendar.js`, `js/ui/library.js`, `js/ui/details.js`, `js/ui/streams.js`, `js/ui/settings.js`, `js/ui/modals.js`
  - `js/sync/outbox.js`, `js/sync/tracker.js`
  - `js/utils/dom.js` (escaping, formatting, safe URLs)
- **Benefit:** Safer edits, cleaner code reviews, faster debugging.

### B. Accessibility (a11y)
- **Issues found:**
  - Only **9 `aria-*`**, **3 `role=`**, **4 `tabindex`**, and **1 `:focus-visible`** rule exist across the app.
  - Hero carousel dots (`js/app.js` L2440) have no `aria-label` (e.g., `aria-label="Slide 1 of 5"`).
  - Settings menu rows (`settingsMenuHTML`, L5031) are clickable `<div>` elements instead of `<button>` elements—unreachable by keyboard Tab/Enter.
  - Player overlay (`js/player.js`) has **0** `aria-*` labels or focus trapping for drawers.
  - No "Skip to main content" link in `index.html`.
- **Improvement:** Use `<button>` for all interactive rows/controls, add `aria-label` / `aria-pressed` / `aria-current="page"`, add focus trap in modals/drawers, and ensure strong `:focus-visible` rings across all controls.

### C. Addons & Stream Discovery
- **What exists:** Install, enable/disable, refresh, remove, reorder addons; `behaviorHints` support; background heal; basic `_rankStreams()` (browser-ready → resolution → seeders → size → addon order) and deduplication; optional search bar (`streamsSearchBar`).
- **Missing vs NuvioMobile-Enhanced:**
  1. **Smart Streams sorting selector:** Users cannot switch between *Best match*, *Highest quality*, *Smallest file*, *Largest file*, and *Addon order*.
  2. **Stream filter chips:** Filter by resolution (`4K`/`1080p`/`720p`), codec (`H.264`/`HEVC`/`AV1`), audio (`Sub`/`Dub`/`Multi`/`Dual Audio`), source type (`Blu-ray`/`WEB-DL`/`Remux`), max file size, *Instant / cached only*, and *Hide CAM/low quality*.
  3. **Pinned sources:** Pin a favorite addon or scraper group to always sort to the top per profile.
  4. **Last used badge:** Highlight the exact stream/group played last time for a title.
  5. **One-tap "Play best" / Smart auto-play with fallback:** Auto-pick top browser-ready stream and auto-try the next stream if playback fails, preferring the same release group for the next episode.
  6. **Preferred audio language ranking:** Boost `SUB`/`JAP` or `DUB`/`ENG`/`HIN` streams based on profile preference.
  7. **Device-aware ranking:** Warn/downrank `HEVC`/`AV1`/`MKV`/`10-bit` or huge files on browsers/devices likely to stutter (Safari vs Chrome vs mobile).
  8. **Addons health / test button:** Nuvio has a **Test providers** tool to see which addons return streams and how fast they respond.

### D. AniList Integration & Anime Depth
- **What currently exists in `js/anilist.js`:** Trending, top rated, most popular, top movies, seasonal, weekly airing schedules, search/browse, `MediaListCollection`, `Viewer`, `SaveMediaListEntry`, `studios` (main only), `trailer` (YouTube ID), `tags`, `bannerImage`, `nextAiringEpisode`, `idMal`, `averageScore`.
- **Missing AniList GraphQL data (`0` references in `js/anilist.js`):**
  - `relations` — **Sequels, Prequels, Side Stories, Spin-offs, Movies, Adapted Manga** (essential for anime watch order!)
  - `recommendations` — **"More Like This"** rail (currently claimed in `README.md`, not actually fetched!)
  - `characters` & voice actors (`voiceActors(language: JAPANESE / ENGLISH)`)
  - `staff` (Director, Music Composer, Original Creator)
  - `reviews` (community spoiler-safe reviews)
  - `scoreDistribution` & `statusDistribution` (visual rating bar chart!)
  - `meanScore`, `popularity`, `favourites`, `siteUrl`
  - `DeleteMediaListEntry` (ability to remove a show from AniList right inside GAnime)
  - `Notification` (new airing episode notifications inside the app!)
- **Note:** Because AniList is the core of GAnime, adding `relations` + `recommendations` + `characters` + `scoreDistribution` will instantly make GAnime feel *dramatically* more complete than generic movie trackers.

### E. Authentication, Profiles & Insights
- **What exists:** Firebase Auth (email/password + reset), Guest mode, up to **3 profiles**, custom avatar emoji catalog, quick profile switcher in top bar.
- **Missing vs NuvioMobile-Enhanced:**
  - **Profile Insights / Taste DNA page:** Total anime watched, total episodes, days/hours spent watching, average score, genre breakdown bars, top studios, format split (TV/Movie/OVA), completion rate, airing watchlist count—pulled straight from AniList/local library!
  - **Custom profile background & avatar upload/AniList avatar sync:** Auto-use the user's real AniList avatar + banner when connected.
  - **Optional Profile PIN lock:** Keep profiles separate on shared devices (e.g., family iPad/TV).
  - **In-app auth errors instead of `alert()`:** Inline red error banners + loading spinners on Sign In / Create Account / Forgot Password.
  - **Google Sign-In / Magic Link (optional future):** Easier onboarding than password-only.

### F. Branding, Themes & Color Contrast
- **Good:** 16 themes (9 anime-named Japanese palettes like *Sumi*, *Sakura*, *Tsuki*, *Take*, *Kurenai*, *Fuji*, *Koi*, *Yuki*, *Yoru* + 7 classic accents) plus AMOLED toggle.
- **WCAG AA Contrast Bugs Found (`--on-accent` check):**
  | Preset | Accent Hex | Current `--on-accent` | Contrast Ratio | Better Text Color | Better Ratio |
  |---|---|---|---:|---|---:|
  | `crimson` | `#ef2d3f` | `#ffffff` | **4.10:1 (FAIL)** | `#101418` | **4.51:1 (PASS)** |
  | `ocean` | `#2196f3` | `#ffffff` | **3.12:1 (FAIL)** | `#101418` | **5.92:1 (PASS)** |
  | `emerald` | `#4caf50` | `#ffffff` | **2.78:1 (FAIL)** | `#101418` | **6.65:1 (PASS)** |
  | `rose` | `#e91e63` | `#ffffff` | **4.35:1 (FAIL)** | Darken bg slightly or adjust | ≥4.5:1 |
  *(Fix: compute `--on-accent` dynamically from luminance instead of hardcoding preset IDs!)*
- **Missing vs NuvioMobile-Enhanced:**
  - **Dynamic background color:** Soft gradient tint across Home and Details extracted from the featured/current anime's cover art.
  - **Glass UI intensity levels:** `Off` / `Dark` / `Balanced` / `Vivid` (instead of only on/off on the tab bar).
  - **Custom app background image:** URL or local image behind screens (with adjustable dim/blur overlay).
  - **Custom interface font:** Upload `.ttf`/`.otf` or pick from clean web fonts (e.g., Inter, Outfit, Plus Jakarta Sans).
  - **Catalog accent underline** toggle (`catalogAccentUnderline` is already in `config.js`!).
  - **Expose `accentGradient` toggle** (already wired in `applyTheme()` and CSS, missing in Settings!).

### G. Calendar & Airing Schedule
- **What exists:** Live weekly airing schedule via `airingSchedules`, day selection, countdown tick, filter, cooldown, snapshot caching.
- **Improvements to add:**
  - **"My List Only" quick toggle** prominently at the top so users immediately see when *their* airing shows drop.
  - **Inline airing countdown badge** + local timezone label (e.g., `IST` / browser locale) clearly shown.
  - **"Library Calendar" indicator** inside the Library tab for ongoing shows (just like Nuvio Enhanced!).
  - **Optional filler/dub/delay badge** and one-click "Jump to latest aired episode".
  - **Browser notification / ICS export** ("Add airing schedule to Google/Apple Calendar").

### H. Continue Watching & Watch Progress
- **What exists:** Real Continue Watching driven by watched episode snapshots, dismiss/restore, `cinema`/`wide`/`poster` card styles, 85% auto-watched marking.
- **Missing vs NuvioMobile-Enhanced:**
  - **Card clutter toggles:** Hide title text or hide status badge while keeping the progress bar (`Show Title on Cards`, `Show Status Badge`).
  - **Configurable watched threshold:** Slider from **80%–99%** (instead of hardcoded `0.85` in `js/player.js`).
  - **Ended-early guard:** Don't mark an episode watched if playback drops/errors well before the end/credits.
  - **Save exact resume timestamp (`currentTime`)** clearly on Continue Watching cards ("14:22 / 24:10 · 8m left").
  - **Next Episode countdown:** Show "Ep 9 in 2d 4h" when caught up on an airing show!
  - **AniList-synced Continue Watching:** Pull `CURRENT` + `REPEATING` shows seamlessly even on a brand-new device with empty local watched history.

### I. CSS, Layout & Responsiveness
- **Issues found in `css/style.css`:**
  - **21 `!important` overrides** indicate specificity fights that make styling brittle.
  - **Typography relies on `"JetBrains Sans"`** (not a standard installed system font or loaded `@font-face`), so most visitors silently fall back to `"Inter"` / system fonts.
  - **Narrow breakpoint set:** `640px`, `760px`, `900px`, plus landscape short height (`480px`). Missing **large desktop / ultrawide (`1440px+`, `1920px+`)** grid optimization and **tablet landscape** density (Nuvio shows 6–7 posters per row in landscape!).
  - **`backdrop-filter` used 24 times:** Can cause frame drops on low-end Android phones and Safari when scrolling long grids.
- **Improvements:**
  - Add consistent spacing/typography/elevation CSS custom properties (design tokens).
  - Bundle/load a real display font (self-hosted WOFF2 to keep CSP clean) or clean system-font stack.
  - Add `content-visibility: auto` on off-screen rails/grids for smoother scrolling.
  - Add a "Reduce transparency / glass" toggle for low-end devices.

### J. Dead Config & Unused Scaffolding
**33 of 67 keys in `Config.DEFAULT_SETTINGS` (`js/config.js`) are never referenced anywhere in JS or HTML:**
```
contentWarnings, secondarySubtitleLanguage, stripSDH, useForcedSubtitles,
watchProgressSource, cloudLibrary, resolvePlayableLinks, navBarStyle,
heroTrailerAutoplay, heroTrailerSound, heroTrailerDelay, dynamicBackgroundColor,
catalogAccentUnderline, detailBudgetRevenue, detailIconActionRow, detailTrailerSound,
miniPlayer, includeWatchedRandom, seekBarThumbnails, movieRecommendations,
bufferMin, bufferMax, bufferStart, bufferAfterStall, bufferBack, bufferTargetSize,
tmdbEpisodeRatings, showDownloadButton, allowMobileData, downloadLocation,
epgAutoDetect, episodeReleaseAlerts, updateChannel
```
**4 more keys are wired in code but have NO Settings UI control:**
- `accentGradient` (`applyTheme()` L7249)
- `loadingOverlay` (`player.js` L652)
- `subtitleOffset` (`player.js` L30+)
- `subtitleBold` (`player.js` L30+)

**Dead HTML / placeholders:**
- `#screen-livetv`, `#navTabLiveTv`, and `#screen-downloads` exist in `index.html` with no rendering logic.
- `Config.SAMPLE_TITLES` (14 hardcoded titles in `js/config.js`) should be clearly marked fallback-only or removed if unused.
- `openComingSoon()` (`js/app.js` L7037) is still present as a stub modal.

**Recommendation:** Either **implement** the high-value anime/UI ones (listed in Section 9) or **prune** the native-only leftovers (`buffer*`, `downloadLocation`, `allowMobileData`, `epgAutoDetect`, `detailBudgetRevenue`) so `config.js` stays honest and clean.

### K. Details Page & Episode Navigator
- **What exists:** Hero banner, title, genres, synopsis, studio, trailer button, play, library status menu, mark-all-watched, episode list (`minimal` / `details` layouts), episode chunks/ranges, watched eye toggle, save/bookmark episode, movie section.
- **Big gaps vs NuvioMobile-Enhanced:**
  1. **Episode Navigator bar:** Add sticky **search episodes** (by title/number/plot), **jump to episode #**, and **sort** (First→Last, Last→First, Unwatched first, Newest aired).
  2. **Progress bars on episode cards** for partially watched episodes.
  3. **Icon action row** right beneath Play/Resume (Trailer, Tracking/Rate, Watchlist, Mark Watched, External, Random Episode, Share).
  4. **In-app 1–10 rating & quick status/progress editor** directly on Details (no burying inside a separate modal).
  5. **Relations / Watch Order rail** (Prequel → Main → Sequel → Movie → OVA).
  6. **Characters & Voice Actors + Staff** horizontal row.
  7. **Recommendations ("More Like This") rail + "View All" paged grid**.
  8. **Next airing episode countdown badge** right inside Details hero.
  9. **Metadata richness:** Season + Year, Format, Source (Manga/LN/Original), Episode duration, Average/Mean Score, Popularity, Favourites, and clickable AniList/MAL tags (with spoiler-tag blur toggle!).
  10. **Filler / Recap badges** on long-running anime (Naruto, One Piece, Bleach, etc.) — huge win for anime fans!

### L. Documentation Accuracy
Current `README.md` is outdated compared to the codebase:
- Says **cloud sync is "planned as a separate phase"**, but Phase 2 Firestore sync (`js/firestore.js`, 1,303 lines + `README-FIRESTORE.md`) is **already built**.
- Says **inspired by NuvioWeb**, while `js/config.js` mirrors **NuvioMobile-Enhanced** (and `pageAbout()` also still only credits NuvioWeb).
- Says **"open in an external player such as VLC or MPV"**, whereas `player.js` currently only has `vlc://` + `openInM3U()` (no direct `mpv://` / `iina://` / `infuse://` / `outplayer://` buttons).
- Says **"recommendations from AniList"**, whereas `js/anilist.js` does not query `recommendations`.
- Missing a quick architecture overview, troubleshooting FAQ, and contributor guide.

### M. Error Handling & Resilience
- **275 empty `catch {}` blocks** silently swallow errors across every JS module! When something breaks (storage quota, API parse error, Firestore reject, player crash), there is no clue why.
- **Improvement:**
  - Create a lightweight `Logger.debug()` / `Logger.warn()` gated by a Debug Mode toggle in Settings → About.
  - Replace silent failures on user actions (save, sync, stream load, addon install) with clear **toast notifications** and **Retry** buttons.
  - Add a global `window.addEventListener('unhandledrejection', ...)` & `error` boundary to catch unexpected crashes gracefully.
  - Add an explicit **offline banner** (`window.addEventListener('offline', ...)`) when the user loses internet.

### N. External Players & Downloads
- **What exists:** `openExternal()` launches `vlc://` (`player.js` L1884), `openInM3U()` downloads/opens an `.m3u` playlist, plus copy stream/magnet link.
- **Improvements:**
  - Add an **External Player Picker** supporting platform-appropriate URI schemes: `VLC` (`vlc://`), `MPV` (`mpv://`), `IINA` (`iina://weblink?url=`), `Infuse` (`infuse://x-callback-url/play?url=`), `Outplayer` (`outplayer://`), `MX Player` / `Android Intent`, plus `.m3u` download.
  - Remove or clearly explain `#screen-downloads` (web browsers cannot do true background OS-folder downloads like Android/iOS, though you *can* offer direct link download + "Copy aria2/yt-dlp command" for power users!).

### O. Home Screen & Hero Carousel
- **What exists:** Full-bleed or card hero, mobile portrait artwork swap (smart!), chips, Romaji subtitle, clickable genre pills, justified synopsis, Play / My List / Details, carousel dots, auto-advance every 6s paused on hover.
- **Issues & improvements:**
  - **Touch swipe support** on the hero carousel (mobile users expect left/right swipe!).
  - **Keyboard/arrow buttons** (prev/next chevron) on desktop hero.
  - **Noticeable UX quirk:** `hero-synopsis` uses `text-align: justified`, which creates awkward wide word gaps ("rivers") on narrow/mobile screens—use `left` alignment on mobile!
  - **Hero trailer autoplay** (muted preview after configurable delay, pause carousel while playing, mute/unmute button — matching Nuvio Enhanced!).
  - **Smart hero framing** & smooth crossfade transition between slides instead of hard `innerHTML` replacement every 6 seconds (currently re-creating the whole hero DOM causes image/text flicker!).
  - **Dynamic background tint** pulled from the current hero anime's cover art.
  - **Anime-specific home rails:** Add "Airing Today", "Your Current Season", "Hidden Gems", "Recently Updated", and user-editable rail order/visibility!
  - **Instant cached home** with subtle "Refreshing…" indicator instead of blank skeletons on repeat visits.

### P. Library & List Management
- **What exists:** AniList / Simkl / MAL / Local library sources, filter tabs, sorting, progress display, lazy hydration retry.
- **Improvements vs NuvioMobile-Enhanced:**
  - **Library Calendar badges:** Show "Ep X airs in 2d" directly on ongoing cards in Library.
  - **Quick +1 Episode button** on Watching cards (update progress without opening Details!).
  - **Quick filter/search bar inside Library** (find a show in a 300-item AniList library instantly!).
  - **Status counts** in tab chips (e.g., `Watching (14)`, `Planning (82)`).
  - **Remove / Delete entry** from AniList (`DeleteMediaListEntry`) and custom list support.
  - **Batch actions** (export/import library backup JSON, re-sync all).

### Q. Modals, Dialogs & User Feedback
- **Critical UX issue:** There are **21 native `alert()` / `confirm()` / `prompt()` calls** (`app.js`: 20, `player.js`: 1). These look jarring, break dark/theme styling, block JS execution, and feel broken in PWA standalone mode on iOS/Android.
- **Improvement:** Replace every single one with:
  - **Non-blocking Toast notifications** (success, info, warning, error + Undo button!)
  - **Styled Confirmation modal** (for Delete Profile, Remove Addon, Wipe Device Data)
  - **Inline form errors** (on Auth & Addon install forms)
  - **One-tap Copy with visual checkmark** (replacing `window.prompt('Copy this link:')`)

### R. Navigation, Routing & Gestures
- **What exists:** Bottom/top floating pill nav (`Home`, `Search`, `Calendar`, `Library`, conditional `Live TV`, `Settings`), hash routing, route persistence.
- **Issues & improvements:**
  - **Browser History (`popstate`):** Only `hashchange` is bound (no `popstate`), and modals/player overlay should push/pop history state so pressing the **Android/browser Back button closes the player or modal** instead of leaving the page!
  - **Hide unused `Live TV` tab slot** cleanly unless implemented.
  - **Desktop sidebar/top-nav option** or keyboard shortcuts (`/` or `Ctrl+K` for quick Search, `Esc` to close modals, `G H` / `G L` / `G C` optional power-user navigation).
  - **Swipe back gesture** on mobile Details/Streams screens.
  - **Preserve scroll position** when going Details → Back to Home/Search/Library!

### S. Performance & Caching
- **Good:** Lazy `movi-player` load, `IntersectionObserver` for See-All infinite scroll, `CAL_FIELDS` slim query, title cache pruning + quota eviction.
- **Opportunities:**
  - **461 KB single `app.js`:** Parsed all at once on every load—splitting or deferring non-critical views speeds up mobile Time to Interactive.
  - **Image optimization:** Add `loading="lazy" decoding="async"` systematically to all below-the-fold poster/episode images (currently only **4** `loading="lazy"` hits in `app.js`!).
  - **Reduce DOM churn:** `renderHero()` replaces the entire hero DOM every 6s; `renderSettings()` re-renders the whole settings panel on accent change; diff/update targeted nodes instead.
  - **Heavy glass blur:** Provide a performance mode / reduce `backdrop-filter` count on mobile scroll containers.
  - **Memory cap on `backdrop-filter` & image cache:** Revoke blob URLs promptly when closing player/subtitles.

### T. Player & Subtitles
- **What exists:** `movi-player@0.4.1`, HLS/DASH/direct, audio & subtitle track switching, addon subtitle merging, AniSkip OP/ED/Recap (manual button or auto-skip), seek interval slider, speed/aspect/fill controls, auto-fullscreen (plus iOS pseudo-FS hint), episode drawer, source switcher drawer, `loadingOverlay`, `subtitleOffset`, `subtitleBold`, `subtitleSize`, `subtitleBgTransparency`, `swipeToSeek` (`fastseek`), `privateViewing`, 85% auto-watched.
- **High-impact upgrades inspired by NuvioMobile-Enhanced:**
  1. **Picture-in-Picture (PiP) button** — currently disabled via `controlslist="nofullscreen nopip nocenterplay"` (`player.js` L797)! Enable a custom PiP button using `video.requestPictureInPicture()`.
  2. **MediaSession API (`navigator.mediaSession`)** — show anime title, episode, artwork, and play/pause/next/seek controls on phone lock screen, headset buttons, and desktop media keys!
  3. **HLS Quality Chooser** — let users pick `Auto / 1080p / 720p / 480p` explicitly.
  4. **Playback Info overlay** — codec, resolution, bitrate, dropped frames, buffered seconds, audio channels.
  5. **Web Audio Night Mode** — boost quiet dialogue via `DynamicsCompressorNode` (Light / Medium / Strong) right in the browser!
  6. **Subtitle polish:**
     - **Subtitle shadow** + **outline blur** + **background per line** toggle
     - **Custom `.ttf`/`.otf` subtitle font upload** (stored in IndexedDB!)
     - **Sync subtitles by ear** — tap **Heard** when you hear a line and **Saw** when the text appears → auto-computes the delay offset!
     - **Local `.srt`/`.ass`/`.vtt` file drag-and-drop** into the player
     - **Expose `subtitleBold` & `subtitleOffset`** controls in Settings and inside the player subtitle panel!
  7. **Next-Episode countdown card** (with "Play Now" & "Cancel" / Auto-next toggle) + **Ended-early guard**.
  8. **Skip Intro timing offset** (e.g., `-2s` to `+5s`) and right-aligned skip button placement.
  9. **Gesture readouts** (show seek target/delta, volume % while swiping) + **Touch controls** for double-tap left/right to seek ±10s.
  10. **Playback Retry & Auto-fallback button** on stream error (right now `retry` count in `player.js` is `0`!).
  11. **Customizable player button bar** & **Double-click to fullscreen** & **Volume boost (>100%) via Web Audio `GainNode`**.
  12. **Hardware keyboard shortcuts cheat sheet** (`?` overlay: `Space`, `←/→`, `↑/↓`, `M`, `F`, `C`, `N`, `S`, `Esc`).
  13. **Watch Progress Threshold slider** (80–99%, default 85%).
  14. **Stats / download speed indicator** on loading screen.

### U. PWA, Offline & Install Experience
- **What exists:** `manifest.webmanifest`, Apple touch icons, `sw.js` (network-first shell cache, `ganime-shell-v1`).
- **Missing:**
  - **Custom Install App button/banner** using `beforeinstallprompt` (currently `0` listeners).
  - **App update toast:** When a new service worker installs, prompt "New version available — Tap to reload".
  - **Manifest enhancements:** Add `categories: ["entertainment"]`, `shortcuts` (Quick jump to Search, Calendar, Library), `screenshots`, and `id`.
  - **Offline fallback banner** + graceful read-only mode showing cached Library & Calendar when offline.
  - **Versioning:** Bump `CACHE` version automatically or via a tiny version constant so old cached assets don't linger offline.

### V. Search & Discovery Filters
- **What exists:** Live search input, fuzzy local matching, AniList browse filters (genre, tag, year/status), sort, grid/list view, load more, genre click from hero/details.
- **Improvements:**
  - **Command-palette quick search (`/` or `Ctrl+K`)** from any screen on desktop!
  - **Search history / recent searches** + trending search chips.
  - **More anime filters:** Season (`Winter`/`Spring`/`Summer`/`Fall`), Format (`TV`/`Movie`/`OVA`/`ONA`/`Special`), Country (`JP`/`KR`/`CN`), Studio search, Score range, Episode count range, **Exclude My List / Already Watched**.
  - **Instant search debounce + AbortController** so slow earlier responses never overwrite newer queries.
  - **Voice/Romaji/Native/English synonym matching** note & "Not on AniList? Search again" helper.

### W. Security & CSP
- **Good:** Firebase Web API key note properly warns against Admin keys; OAuth secrets stay behind Cloudflare Worker relay; `_headers` sets `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`.
- **Issues found:**
  1. **`_headers` CSP `form-action` mismatch:** Enforcing policy allows `https://anilist.co https://simkl.com https://myanimelist.net`, while `Content-Security-Policy-Report-Only` only allows `form-action 'self'`. Fix this before promoting Report-Only!
  2. **2 unescaped interpolations spotted:**
     - `js/app.js` L7039: `openComingSoon(name)` inserts `${name}` without `this.esc(name)`.
     - `js/app.js` L2477: `renderHero()` inserts `localEntry.status` without `this.esc(...)`.
     *(Do a systematic sweep of all 62 `innerHTML`/`outerHTML` sites!)*
  3. **209 inline event handlers (`onclick=`/`oninput=`/`onchange=`):** Block tightening `script-src` to remove `'unsafe-inline'`. Long-term fix: event delegation via `data-action` attributes.
  4. **Unpinned/no-SRI CDN script:** `player.js` loads `https://cdn.jsdelivr.net/npm/movi-player@0.4.1/dist/element.js` without Subresource Integrity (`integrity="sha384-..."`). Adding SRI protects against CDN tampering!
  5. **Privacy clarity:** Make sure `README.md` / Privacy modal clearly explains that when Firestore sync is enabled, tracker tokens and addon URLs are stored in the user's owner-only Firestore doc (matching `README-FIRESTORE.md`).
  6. **`manifest`/font CSP:** When adding self-hosted fonts or user-imported font blobs, verify `font-src 'self' data: blob:;` in `_headers`.

### X. SEO, Social Previews & Meta Tags
`index.html` is currently missing:
- `<meta name="description" ...>`
- Open Graph tags (`og:title`, `og:description`, `og:image`, `og:type`)
- Twitter/X card tags (`twitter:card`, `twitter:title`, `twitter:image`)
- `<meta name="color-scheme" content="dark">`
- `<noscript>` message for JS-disabled browsers
- Clean `<link rel="canonical" ...>`

### Y. Settings UX & Missing Controls
- **UX issues:**
  - `sToggle` / `sSelect` / `sSlider` (`js/app.js` L5048–L5085) **intentionally hide description text**! For a beginner or casual user, labels like *Private Viewing*, *Liquid Glass Tab Bar*, or *Strip SDH* are unclear without a 1-line subtitle explaining what they do.
  - **Missing Settings search bar** (helpful as settings grow).
  - **Missing UI controls for already-wired features:** `accentGradient`, `loadingOverlay`, `subtitleOffset`, `subtitleBold`.
  - **Missing `AniSkip` in desktop Settings sidebar** (currently only reachable via Playback → AniSkip Service; fine, or add a small icon/subtitle on the row so it's discoverable).
  - **Data Export / Import JSON** button in Settings → Account (backup profiles, settings, local watched, addons, collections!).
  - **Debug / Diagnostics panel** in Settings → About (storage usage %, cache sizes, API rate-limit status, SW version, copy diagnostic report!).

### Z. Sync, Trackers & Outbox
- **What exists:** Strong Phase 5/6 optimistic sync + retry outbox + Firestore merge + manual Sync Now.
- **Improvements:**
  - **Surface sync status clearly:** Subtle badge/pill showing *Synced*, *Syncing…*, or *3 pending changes (offline)* + tap to view/retry failed items!
  - **Conflict transparency:** Log/show last sync timestamp per device and allow "Force Push" / "Force Pull" if a user gets confused.
  - **MAL write support:** Currently read-only; optionally support write via the Cloudflare relay or clearly mark "Read-only" badge with tooltip explaining why.
  - **Export/Backup before wipe:** Offer "Download backup first?" inside the Wipe Device Data confirmation modal.
  - **Outbox retry feedback:** Toast when queued offline updates successfully sync back to AniList!

---

## 5. Feature Comparison: NuvioMobile-Enhanced vs GAnime

| Feature | NuvioMobile-Enhanced | GAnime Today | Priority |
|---|---|---|---|
| Hero carousel | Full-bleed / Card, smart framing, trailer autoplay + delay | Full-bleed / Card, mobile poster swap | **High** (add swipe, smooth fade, trailer autoplay) |
| Dynamic artwork background | Yes (tints Home & Details from artwork) | Key exists (`dynamicBackgroundColor`), unused | **High** |
| Accent gradient on surfaces | Yes | Wired in CSS/JS, missing UI toggle | **Quick Win** |
| Glass UI levels | Dark / Balanced / Vivid | On/Off on nav bar only | **Medium** |
| Custom app background / font | Image URL/upload, `.ttf`/`.otf` | Not built | **Low–Medium** |
| AniList integration | Optional tracker + library | **Core identity** (better base!) | **Core Strength** |
| AniList Relations / Characters / Staff / Recs | Partial / TMDB-driven | **Not fetched yet** | **High** |
| Episode Navigator (search/jump/sort) | Sticky bar on Details | Range chunks only | **High** |
| Progress bar on episode cards | Yes | Watched eye toggle only | **Medium** |
| In-app 1–10 ratings on Details | Yes (syncs to AniList) | Inside Tracking Editor modal only | **Medium–High** |
| Icon action row on Details | Yes | Basic button row | **Medium** |
| Smart Streams (sort + filter chips) | Full sort/filter/device-aware | Basic auto-rank + optional search | **High** |
| Pinned sources & Last used badge | Yes | Not built | **High** |
| Smart auto-play + fallback | Yes | Not built | **Medium** |
| Player PiP button | Yes | Disabled (`nopip`) | **Quick Win** |
| MediaSession lock-screen controls | Native OS media controls | Not built | **High** |
| Hardware keyboard shortcuts | Space, Arrows, Esc | Partial (add cheat sheet + full set) | **Medium** |
| Subtitle shadow / outline blur / per-line bg | Yes | Size + bg tint (+ hidden bold/offset) | **Medium** |
| Sync subtitles by ear (Heard / Saw) | Yes | Not built | **High** |
| Night Mode (dialogue boost) | Yes (+6/+10/+15 dB) | Not built | **Medium** |
| Volume boost (>100%) | Yes | Not built | **Low–Medium** |
| HLS Quality Chooser | Yes | Not built | **Medium** |
| Playback Info overlay | Yes | Not built | **Medium** |
| Seek bar preview thumbnails | Yes | Key exists, unused | **Low–Medium** |
| Watch threshold slider (80–99%) | Yes | Hardcoded 85% | **Quick Win** |
| Ended-early guard | Yes | Not built | **Medium** |
| Skip Intro timing offset | Yes | Not built | **Low–Medium** |
| Profile Insights / Taste DNA | Overview + Taste breakdown | Not built | **High** |
| Library Calendar badges | Yes | Separate Calendar tab only | **Medium** |
| AniSkip OP/ED/Recap | Built-in skip segments | **Already built!** | **Keep & Polish** |
| Live TV (M3U / Xtream / Stalker) | Yes | Empty DOM stub only | **Prune or Phase 5** |
| Discord Rich Presence | Yes | Not built (needs desktop helper/extension) | **Skip on Web** |
| Offline Downloads to folder | Native SAF / Files app | Empty DOM stub only | **Prune on Web** |
| Custom external player picker | Any Android app | VLC + M3U only | **Quick Win** |
| Styled in-app dialogs/toasts | Native Compose dialogs | 21 `alert()`/`confirm()`/`prompt()` | **Quick Win** |

---

## 6. Web-Feasible vs Native-Only Features

Because GAnime is a **web app / PWA** (not a native Android/iOS app), be smart about what to copy from NuvioMobile-Enhanced:

### Great fit for GAnime (Build these!)
- Dynamic artwork background, Hero trailer autoplay, Hero touch swipe & smooth crossfade
- Episode Navigator (search, jump-to-episode, sort, unwatched-first filter, progress bars)
- Full AniList Details (Relations/Watch Order, Recommendations + View All, Characters & VAs, Staff, Score Distribution chart)
- Profile Insights / Taste DNA dashboard
- Smart Streams (sorting, filter chips, pinned sources, last-used badge, preferred audio ranking, auto-fallback)
- Player PiP button, MediaSession API, Web Audio Night Mode & Volume Boost, Playback Info overlay, HLS quality picker, Sync-subtitles-by-ear, custom `.ttf`/`.otf` subtitle font (via IndexedDB), local subtitle file drop
- Styled modals/toasts, `beforeinstallprompt`, Offline banner, Export/Import JSON backup, Accessibility & Contrast fixes

### Native-Only / Poor fit for Web (Don't waste time forcing these)
- iOS 26 system Morphed Liquid Glass tab bar & Notification Center backgrounding
- Biometric Face ID / Fingerprint app lock (WebAuthn exists, but overkill for local profiles)
- DNS over HTTPS inside the app (controlled by browser/OS)
- True background OS-folder video downloads (browsers block raw background torrent/folder writes)
- Direct Discord Rich Presence from browser (requires a desktop companion app or browser extension)
- Android ExoPlayer/libmpv hardware ClearKey/Widevine DRM & native Dolby Vision PiP
- Native Anime4K via libmpv (note: experimental **WebGPU Anime4K** exists for modern desktop Chrome, optional future bonus)

---

## 7. Anime-First Features That Will Make GAnime Better Than Nuvio

Since GAnime is **heavily anime-focused on AniList**, lean into things a general movie app like Nuvio won't nail as well:

1. **Interactive Franchise Watch Order / Relations Graph** — show Prequel → TV → OVA → Movie → Sequel right on Details so viewers never get lost in *Fate*, *Monogatari*, *JJK*, or *Bleach*.
2. **Filler & Recap Episode Badges** — mark filler/canon/recap episodes cleanly (e.g., via Jikan/MAL filler data or community lists) with a "Hide Filler" toggle.
3. **Sub / Dub Airing & Release Tracker** — clearly flag Dub-available streams and let users toggle preferred audio (`JP Sub` / `EN Dub` / `HI Dub`) once per profile.
4. **AniList Taste DNA & Seasonal Wrapped** — visual charts for genres, studios, eras, score distribution, total days watched, and favorite voice actors/directors.
5. **Spoiler-Safe Mode** — blur synopsis/thumbnails/tags for unwatched episodes and hide spoiler tags until clicked.
6. **Quick +1 Ep & One-Click Rating** — update AniList progress/score directly from Home Continue Watching and Library cards.
7. **In-App Airing Notifications** — pull AniList `Notification` feed (new episode aired for your Watching/Planning shows!).
8. **Seasonal Discovery Hub** — dedicated *Current Season / Next Season / Past Seasons* browser (`Winter 2026`, `Fall 2026`, etc.) with day-of-week jump.
9. **Random Anime Picker ("What should I watch?")** — spin from your *Planning* list or filtered genres so indecisive nights get solved in 1 click!
10. **Watchlist Health / Catch-Up Queue** — highlight shows where you are behind by 3+ newly aired episodes.

---

## 8. Immediate Bugs & Quick Wins Checklist

These are small, low-risk, high-payoff fixes we can knock out first on the `test` branch:

- [ ] Fix **WCAG contrast** on `crimson`, `ocean`, `emerald`, and `rose` presets by computing `--on-accent` from relative luminance (`index.html` + `js/app.js` `applyTheme()`).
- [ ] Escape the 2 unescaped HTML interpolations (`openComingSoon` L7039 and `renderHero` `localEntry.status` L2477).
- [ ] Fix `_headers` CSP `form-action` mismatch between enforcing and Report-Only policies.
- [ ] Add **SRI (`integrity`)** or verify pinning note for `movi-player@0.4.1`, and add SEO/OG meta tags + `<meta name="color-scheme" content="dark">` + `<noscript>` to `index.html`.
- [ ] Replace `alert()` / `confirm()` / `prompt()` (21 sites) with styled in-app confirmation modal & toast notifications.
- [ ] Restore concise **1-line descriptions** on confusing Settings rows (`sToggle`, `sSelect`, `sSlider`).
- [ ] Expose already-wired hidden settings (`accentGradient`, `loadingOverlay`, `subtitleOffset`, `subtitleBold`).
- [ ] Clean up dead DOM stubs (`#screen-livetv`, `#navTabLiveTv`, `#screen-downloads`) or mark them clearly hidden, and prune dead Nuvio-only keys from `Config.DEFAULT_SETTINGS`.
- [ ] Fix `hero-synopsis` `text-align: justified` on mobile (switch to left-aligned below `640px`).
- [ ] Add **External Player picker** (`VLC`, `MPV`, `IINA`, `Infuse`, `Outplayer`, `.m3u`).
- [ ] Add **PiP button** (remove `nopip` from `controlslist` and add custom control) + **MediaSession API**.
- [ ] Update `README.md` and `pageAbout()` to accurately reflect Firestore Phase 2 sync, NuvioMobile-Enhanced inspiration, and actual feature list.
- [ ] Add **Export / Import JSON backup** in Settings → Account.
- [ ] Add `popstate` / history handling so mobile Back closes Player & Modals smoothly.

---

## 9. Prioritized Implementation Roadmap

### Phase 1 — Quick Wins & Trustworthy Foundation *(Safe, fast, visible immediately)*
- Fix contrast bugs, 2 XSS escapes, `_headers` CSP mismatch, SEO/OG meta tags
- Styled Toasts + Confirm Modals (zero native `alert()`/`confirm()`/`prompt()`)
- Settings copy polish + expose `accentGradient`, `loadingOverlay`, `subtitleOffset`, `subtitleBold`
- Clean dead `DEFAULT_SETTINGS` keys & update `README.md` / About credits
- Add Export/Import JSON backup + offline banner + PWA install prompt

### Phase 2 — UI/UX Polish (NuvioMobile-Enhanced Feel)
- Hero carousel: touch swipe, desktop prev/next arrows, smooth crossfade, hero trailer autoplay (muted + delay)
- **Dynamic background color** pulled from hero/details artwork
- **Glass UI levels** (`Off` / `Dark` / `Balanced` / `Vivid`) + custom background image option
- **Continue Watching** polish: show exact timestamp, hide title/badge toggles, **+1 Ep** quick button
- **Accessibility pass:** `<button>` for interactive rows, `aria-*` labels, focus traps, skip-link
- **Ultrawide & tablet landscape** poster grid tuning + `loading="lazy" decoding="async"` sweep

### Phase 3 — AniList Superpowers (Details, Library & Profile)
- Extend `js/anilist.js` with `relations`, `recommendations`, `characters`, `staff`, `scoreDistribution`, `DeleteMediaListEntry`, and `Notification`
- **Details upgrade:** Relations / Watch Order rail, Characters & VAs row, Staff chips, More Like This + View All grid, Score Distribution bars, Icon action row, Inline 1–10 Rating
- **Episode Navigator:** Sticky search, jump-to-ep, sort (asc/desc/unwatched/newest), progress bars, spoiler-safe mode
- **Library upgrade:** Search box, status counts, inline airing badges, +1 Ep button, Delete entry
- **Profile Insights / Taste DNA** page (hours watched, genres, studios, score chart, completion rate)
- **Random Anime Picker** from Planning list / filters + **Seasonal Hub**

### Phase 4 — Player & Smart Streams
- **Smart Streams:** Sort selector, filter chips (res, codec, audio, source, size, instant), **Pinned sources**, **Last used badge**, preferred audio ranking, auto-fallback & next-ep release-group memory
- **Player upgrades:** PiP button, MediaSession API, HLS quality picker, Playback Info overlay, Web Audio Night Mode & Volume Boost, Retry button on error, configurable watched threshold (80–99%), ended-early guard
- **Subtitle upgrades:** Shadow, outline blur, per-line background, **Sync by ear (Heard/Saw)**, custom `.ttf`/`.otf` font upload, local `.srt`/`.ass`/`.vtt` drop
- **External player picker:** VLC, MPV, IINA, Infuse, Outplayer, `.m3u`
- **Keyboard shortcuts modal (`?`)** + double-tap seek on mobile

### Phase 5 — Modular Architecture & Long-Term Performance
- Split `js/app.js` (8,297 lines) into focused feature modules
- Migrate inline `onclick=`/`onchange=`/`oninput=` handlers to delegated listeners so CSP `script-src` can drop `'unsafe-inline'`
- Replace silent `catch {}` blocks with structured `Logger` + Diagnostics page in Settings → About
- Self-host a clean WOFF2 font + add automated smoke checks (HTML/JS syntax, unused config keys, contrast check)

---

## 10. Suggested First Sprint (Safe on `test` Branch)

If you want to start seeing real visual & usability improvements **right away** without breaking anything:

1. **Toast & Modal System** (remove all `alert()`/`confirm()`/`prompt()`)
2. **Contrast + Settings UX + Expose Hidden Toggles** (every theme readable, every setting clearly explained)
3. **Hero Carousel Upgrade** (touch swipe, smooth fade, desktop arrows, mobile left-aligned synopsis, Dynamic background tint)
4. **AniList Details Upgrade** (Relations / Watch Order + Recommendations + Characters + Episode Navigator bar)
5. **PiP + MediaSession + External Player Picker**

Everything stays strictly on your local **`test`** branch until you test it and tell me to push to GitHub.
