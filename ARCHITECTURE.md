# GAnime modular foundation

Phase 1 only: preserve current UI, storage, integrations and behavior.

## Source layout

- `js/app.js`: initial App state and boot helpers.
- `js/app/`: feature-specific App methods, including navigation, profiles, pages, cache, settings and dialogs.
- `js/tracker/`: tracking state, progress and durable outbox.
- `js/player.js` and `js/player/`: player state, controls, lifecycle, tracks, subtitles and panels.
- `css/`: original styles divided by feature; the link order in index.html preserves the original cascade.
- Other existing service and enhancement files remain unchanged.

## Loading contract

Classic scripts intentionally retain the existing App, Tracker and Player interfaces and inline event handlers. Feature modules extend these objects with Object.assign; they must load in index.html order. App boot is registered only after all App and Tracker fragments are loaded. Do not convert individual scripts to ES modules until their callers and inline handlers have been migrated. Update the service-worker shell list and cache version whenever adding or moving a shell asset.

No visual redesign or behavior changes are included in this phase. The eventual Material design system is a separate phase.
