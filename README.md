# GAnime

A free, anime-first web app / PWA powered by **AniList** — designed to work smoothly across **phones, iPad/iOS, Android, and laptops/desktops**. Discover anime, track your library and progress, follow the weekly airing calendar, view Taste DNA insights, and play streams from user-installed addons.

## Features

### Discovery & Home
- **Enhanced Hero Carousel** — Full-bleed or card style, touch swipe (mobile/iPad), desktop prev/next arrows, optional **muted trailer autoplay**, and **dynamic artwork background tint**.
- **Continue Watching** — Resume across devices with progress bars, quick **`+1` episode** button, and toggles to hide title/status text.
- **Quick Search Command Palette** — Press `/` or `Ctrl+K` (`Cmd+K`) anywhere to jump to anime, screens, or quick actions.
- **Random Anime Picker** — Spin from your *Plan to Watch* list or trending anime.
- **Weekly Airing Calendar** — Day-by-day schedule with local timezone display, countdowns, and **`.ics` calendar export**.

### Anime Details & AniList Superpowers
- **Relations & Watch Order** — Jump straight between prequels, sequels, side stories, OVAs, and movies.
- **Characters & Voice Actors** — Japanese / English VA toggle.
- **Staff, Tags & Spoiler-Safe Mode** — Blur unwatched episode art/synopses and spoiler tags until clicked.
- **Community Score Distribution & Quick 1–10 Rating** — Rate right on Details.
- **More Like This** — Horizontal rail plus full **View All** modal grid.
- **Sticky Episode Navigator** — Search episodes by number/title/overview, sort (`1 → Last`, `Last → 1`, `Unwatched first`), and toggle episode layouts.
- **In-App Airing Notifications** — Bell icon showing recent airing alerts when AniList is connected.
- **Library & Taste DNA Insights** — Searchable library, AniList / Simkl / MAL (read-only) tracking, plus total watch time, top genres, studios, and score distribution chart.

### Player & Smart Streams
- **Smart Streams Bar** — Sort (*Best match*, *Highest quality*, *Smallest/Largest file*), filter chips (`4K`, `1080p`, `720p`, `AAC`, `HEVC`, `Sub`, `Dub`, `Multi`), **Pinned sources**, **Last used** badge, and one-tap **Play Best**.
- **Universal Picture-in-Picture (PiP)** — Works on **iPad/iOS Safari** (`webkitSetPresentationMode`), Android, and desktop browsers.
- **MediaSession API** — Lock screen, Control Center, AirPods, and laptop media keys.
- **Web Audio Night Mode & Volume Boost** — Dialogue compression (`Light` / `Medium` / `Strong`) and boost up to `200%`.
- **Subtitle Polish** — Shadow, outline blur, background per line, bold, offset, **Sync by Ear (Heard/Saw)**, custom `.ttf`/`.otf`/`.woff2` font import, and local `.srt`/`.vtt` file loader.
- **AniSkip** — Community OP/ED/Recap skip buttons and auto-skip toggles.
- **Up Next Countdown & Fallback Retry** — 10-second next-episode countdown, configurable **Watched Threshold (80–99%)**, and automatic fallback prompt on error.
- **External Player Picker** — One tap to open in **Infuse**, **Outplayer**, **VLC**, **MPV**, **IINA**, download `.m3u`, or copy link.
- **Keyboard Shortcuts (`?`) & Double-Tap Seek** — Works great with touchscreens and laptop/iPad keyboards.

### Accounts, Cloud Sync & Appearance
- **Guest Mode & Firebase Auth** — Email/password sign-in or local-only guest usage.
- **Cloud Sync (Firestore Phase 2)** — Automatic owner-only sync (`users/{uid}`) for profiles, settings, watched episodes, library, addons, and tracking connections. See [README-FIRESTORE.md](README-FIRESTORE.md).
- **Themes & Glass UI** — 16 accent themes with WCAG-safe contrast calculation, AMOLED black, **Glass UI intensity levels** (`Off` / `Dark` / `Balanced` / `Vivid`), custom background URL, built-in & custom UI fonts.
- **Backup & Diagnostics** — Export/Import JSON backup, Addon speed/health tester, styled toast notifications & modals, offline banner, PWA install tip (including iPad/iOS *Share → Add to Home Screen*).

## Architecture (Zero-Build Vanilla Stack)
- `index.html`, `manifest.webmanifest`, `sw.js`, `_headers`
- `css/style.css` — base design system & layouts
- `css/enhanced.css` — Phases 1–5 responsive mobile/iPad/desktop polish layer
- `js/config.js`, `js/firebase.js`, `js/storage.js`, `js/trackstore.js`, `js/firestore.js`, `js/anilist.js`, `js/addons.js`, `js/player.js`, `js/app.js` — core foundation
- `js/ui-core.js` — logger, WCAG contrast, toasts, styled modals, offline banner, PWA, backups, `popstate`, diagnostics
- `js/anilist-extra.js` — relations, recs, characters/VAs, staff, stats, notifications, Taste DNA, `.ics` export
- `js/player-plus.js` — PiP, MediaSession, Night Mode, Volume Boost, Sync-by-Ear, fonts, external picker, Up Next
- `js/enhancements.js` — UI integration layer connecting Phases 1–5 cleanly

## Addons and streams
GAnime does not host, bundle, list, or recommend stream sources. Streams come only from addons the user installs themselves.

## Run it locally
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080` in your browser.

## Credits
- Built by **Isolated** (with **Muse** & **Gemini**).
- **movi-player** by MrUjjwalG — core playback engine.
- **AniList** — anime catalogue, metadata, airing schedules, and tracking API.
- Inspired by **[NuvioMobile-Enhanced](https://github.com/luqmanfadlli/NuvioMobile-Enhanced)** and **NuvioWeb**.

## Diagnosis & Roadmap
See [DIAGNOSIS_README.md](DIAGNOSIS_README.md) for the full A–Z audit and comparison.

## Status
Always free.
