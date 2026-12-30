// Player feature module — loaded in index.html order.
Object.assign(Player, {
    ensureStyles() {
        if (document.getElementById('ganimeMoviStyles')) return;
        const st = document.createElement('style');
        st.id = 'ganimeMoviStyles';
        st.textContent = `
            #playerOverlay, #playerOverlay *, #playerOverlay *::before, #playerOverlay *::after {
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            #playerOverlay {
                overscroll-behavior: none !important;
                overscroll-behavior-x: none !important;
                touch-action: none;
                --gp-panel-bg: var(--ui-surface, #121216);
                --gp-pop-bg: #0e1016;
                --gp-pop-bg: var(--ui-surface, #121216);
                --gp-pill-bg: rgba(18,18,22,0.84);
                --gp-border: var(--ui-border, 1px solid rgba(255,255,255,0.10));
                --gp-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 24px rgba(0,0,0,0.48);
                --gp-active-bg: rgba(255,255,255,0.12);
                --gp-active-border: rgba(255,255,255,0.30);
                --gp-pad-x: calc(max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)) + 12px);
                --gp-pad-top: max(env(safe-area-inset-top, 0px), 10px);
                --gp-pad-bot: max(env(safe-area-inset-bottom, 0px), 10px);
                --gp-bottom-ctrl-h: calc(var(--gp-pad-bot) + 78px);
                --gp-bottom-ctrl-h: calc(var(--gp-pad-bot) + 84px);
                --gp-sub-lift: min(var(--gp-bottom-ctrl-h), 24vh);
                --gp-sub-lift: min(var(--gp-bottom-ctrl-h), 24dvh);
                --gp-in-ease: cubic-bezier(0.22, 1, 0.36, 1);
                --gp-out-ease: cubic-bezier(0.32, 0, 0.67, 0);
            }
            #moviContainer { position: absolute; inset: 0; background: #000; overscroll-behavior: none !important; overscroll-behavior-x: none !important; touch-action: none; }
            #moviContainer ganime-libmedia, #moviContainer ganime-native { width: 100%; height: 100%; display: block; background: #000; touch-action: manipulation; }

            /* Suppress ALL built-in Libmedia UI & container animations around controls */
            #moviContainer .avplayer-ui-container,
            #moviContainer .avplayer-ui-player,
            #moviContainer .avplayer-ui-container *,
            #moviContainer .avplayer-ui-container *::before,
            #moviContainer .avplayer-ui-container *::after {
                --libmedia-ui-transition-duration: 0s !important;
                transition: none !important;
                animation: none !important;
            }
            #moviContainer .avplayer-ui-header,
            #moviContainer .avplayer-ui-footer,
            #moviContainer .avplayer-ui-folder,
            #moviContainer .avplayer-ui-loading-mask,
            #moviContainer .avplayer-ui-loading-spinner,
            #moviContainer .avplayer-ui-loading-tip,
            #moviContainer .avplayer-ui-loading-message,
            #moviContainer .avplayer-ui-mask,
            #moviContainer .avplayer-ui-state,
            #moviContainer .avplayer-ui-control,
            #moviContainer .avplayer-ui-progress-container,
            #moviContainer .avplayer-ui-menu,
            #moviContainer .avplayer-ui-info,
            #moviContainer .avplayer-ui-info-panel,
            #moviContainer .avplayer-ui-settings,
            #moviContainer .avplayer-ui-settings-panel,
            #moviContainer .avplayer-ui-pcm-visualization,
            #playerOverlay.gp-has-track-controls #moviContainer .avplayer-ui-control-audio-track,
            #playerOverlay.gp-has-track-controls #moviContainer .avplayer-ui-control-subtitle-track,
            #playerOverlay.gp-has-track-controls #moviContainer .avplayer-ui-control-item:has(> .avplayer-ui-control-audio-track),
            #playerOverlay.gp-has-track-controls #moviContainer .avplayer-ui-control-item:has(> .avplayer-ui-control-subtitle-track) {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
            }

            /* Smoked Cinema Glass scrim + gesture canvas */
            .gp-scrim {
                position: absolute; inset: 0; z-index: 50; pointer-events: none;
                background: linear-gradient(to bottom, rgba(0,0,0,0.60) 0%, rgba(0,0,0,0.13) 25%, rgba(0,0,0,0.13) 72%, rgba(0,0,0,0.70) 100%);
                opacity: 1; transition: opacity 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-controls-idle .gp-scrim,
            #playerOverlay.gp-locked .gp-scrim {
                opacity: 0; transition: opacity 170ms var(--gp-out-ease);
            }
            .gp-gesture {
                position: absolute; inset: 0; z-index: 52;
                user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
                touch-action: manipulation;
            }

            /* Shared Smoked pill & circle styles */
            .gp-circle, .gp-pill, .gp-title-pill {
                background: var(--gp-pill-bg);
                border: var(--gp-border);
                box-shadow: var(--gp-shadow);
                color: #fff;
            }
            .gp-circle, .gp-pill {
                cursor: pointer; pointer-events: auto;
                display: inline-flex; align-items: center; justify-content: center; gap: 6px;
                touch-action: manipulation;
                transition: transform 130ms ease-out, opacity 130ms ease-out;
            }
            .gp-circle:active, .gp-pill:active, .gp-center-btn:active {
                transform: scale(0.91);
                transition-duration: 95ms;
            }
            .gp-circle {
                width: 42px; height: 42px; min-width: 42px; min-height: 42px;
                border-radius: 50%; padding: 0; flex-shrink: 0;
            }
            .gp-circle[hidden], .gp-pill[hidden] { display: none !important; }
            .gp-pill {
                padding: 8px 14px; min-height: 38px; border-radius: var(--r-pill, 999px);
                font: 700 12px/1.1 system-ui, -apple-system, sans-serif;
                white-space: nowrap;
            }

            /* Top bar */
            .gp-movi-top {
                position: absolute; top: 0; left: 0; right: 0; z-index: 60;
                width: 100%; max-width: 100%; box-sizing: border-box; overflow: hidden;
                display: flex; justify-content: space-between; align-items: center; gap: 10px;
                padding: var(--gp-pad-top) var(--gp-pad-x) 0 var(--gp-pad-x);
                pointer-events: none;
                opacity: 1; transform: translateY(0);
                transition: opacity 210ms var(--gp-in-ease), transform 210ms var(--gp-in-ease);
            }
            .gp-movi-top.gp-idle, #playerOverlay.gp-controls-idle .gp-movi-top, #playerOverlay.gp-locked .gp-movi-top {
                opacity: 0; transform: translateY(-12%); pointer-events: none;
                transition: opacity 170ms var(--gp-out-ease), transform 170ms var(--gp-out-ease);
            }
            .gp-movi-top.gp-idle *, #playerOverlay.gp-controls-idle .gp-movi-top * { pointer-events: none !important; }
            .gp-top-left {
                display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 0%; overflow: hidden; pointer-events: none;
            }
            .gp-title-pill {
                pointer-events: auto; flex: 0 1 auto; min-width: 0; max-width: min(56vw, 480px);
                border-radius: var(--r-control, 12px); padding: 7px 14px; overflow: hidden; box-sizing: border-box;
            }
            .gp-title-main {
                font: 800 14px/1.25 system-ui, -apple-system, sans-serif;
                color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .gp-title-main.is-overflowing {
                text-overflow: clip;
            }
            .gp-title-main.is-overflowing span {
                display: inline-block;
                padding-right: 36px;
                animation: gpMarquee 11s linear infinite;
            }
            @keyframes gpMarquee {
                0%, 20% { transform: translateX(0); }
                85%, 100% { transform: translateX(-50%); }
            }
            .gp-title-sub {
                font: 600 10.5px/1.25 system-ui, -apple-system, sans-serif;
                color: rgba(255,255,255,0.70); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                margin-top: 2px;
            }
            .gp-top-right {
                display: flex; align-items: center; gap: 8px; flex-shrink: 0; pointer-events: none;
            }
            .gp-secondary-tools { display: inline-flex; align-items: center; gap: 8px; }
            #gpMoreToolsBtn { display: none; }
            @media (max-width: 779px) {
                .gp-secondary-tools { display: none; }
                #gpMoreToolsBtn { display: inline-flex; }
            }
            @media (max-width: 599px) {
                #playerOverlay { --gp-pad-x: calc(max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)) + 10px); }
                .gp-movi-top { gap: 6px; }
                .gp-top-left { gap: 6px; }
                .gp-top-right { gap: 6px; }
                .gp-circle { width: 38px; height: 38px; min-width: 38px; min-height: 38px; }
                .gp-title-pill { padding: 6px 10px; max-width: 100%; }
                .gp-title-main { font-size: 13px; text-overflow: ellipsis; }
            }

            /* Center cluster */
            .gp-center {
                position: absolute; top: 50%; left: 50%; z-index: 58;
                transform: translate(-50%, -50%) scale(1);
                display: flex; align-items: center; justify-content: center; gap: 28px;
                pointer-events: none; opacity: 1;
                transition: opacity 210ms var(--gp-in-ease), transform 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-controls-idle .gp-center, #playerOverlay.gp-locked .gp-center {
                opacity: 0; transform: translate(-50%, -50%) scale(0.92); pointer-events: none;
                transition: opacity 170ms var(--gp-out-ease), transform 170ms var(--gp-out-ease);
            }
            #playerOverlay.gp-controls-idle .gp-center *, #playerOverlay.gp-locked .gp-center * { pointer-events: none !important; }
            .gp-center-btn {
                pointer-events: auto; cursor: pointer;
                background: rgba(16, 19, 26, 0.86); border: var(--gp-border); box-shadow: var(--gp-shadow);
                color: #fff; border-radius: 50%; padding: 0;
                display: inline-flex; align-items: center; justify-content: center; flex-direction: column;
                touch-action: manipulation;
                transition: transform 130ms ease-out, opacity 160ms ease-out;
            }
            .gp-center-seek { width: 54px; height: 54px; position: relative; }
            .gp-seek-arrow { transform-box: view-box; transform-origin: 12px 13px; }
            .gp-seek-txt {
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
                font-variant-numeric: tabular-nums; letter-spacing: -0.02em; user-select: none;
            }
            .gp-center-play-wrap { position: relative; display: inline-flex; flex-direction: column; align-items: center; }
            .gp-center-play { width: 68px; height: 68px; }
            .gp-center-play .gp-play-glyph { display: inline-flex; transition: transform 160ms var(--gp-in-ease), opacity 160ms ease; }
            .gp-center-seek.gp-spin-l .gp-seek-arrow { animation: gpSpinL 420ms var(--gp-in-ease); }
            .gp-center-seek.gp-spin-r .gp-seek-arrow { animation: gpSpinR 420ms var(--gp-in-ease); }
            @keyframes gpSpinL { 0% { transform: rotate(0deg); } 50% { transform: rotate(-38deg); } 100% { transform: rotate(0deg); } }
            @keyframes gpSpinR { 0% { transform: rotate(0deg); } 50% { transform: rotate(38deg); } 100% { transform: rotate(0deg); } }
            @media (max-width: 599px) {
                .gp-center { gap: 20px; }
                .gp-center-seek { width: 48px; height: 48px; }
                .gp-center-play { width: 60px; height: 60px; }
            }

            /* Crisp circular SVG buffering spinner + speed pill */
            .gp-buf-spin {
                display: none; width: 32px; height: 32px; pointer-events: none;
                animation: gpBufSpin 0.85s linear infinite;
            }
            .gp-buf-spin svg { display: block; width: 100%; height: 100%; }
            .gp-buf-speed {
                display: none; position: absolute; top: calc(100% + 10px); left: 50%; transform: translateX(-50%);
                padding: 4px 10px; border-radius: var(--r-pill, 999px); white-space: nowrap; pointer-events: none;
                background: rgba(16, 19, 26, 0.86); border: var(--gp-border); box-shadow: var(--gp-shadow);
                color: rgba(255,255,255,0.92); font: 700 11px/1.2 system-ui, -apple-system, sans-serif;
                font-variant-numeric: tabular-nums;
            }
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-scrim,
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-movi-top,
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-bottom,
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-center {
                opacity: 1 !important; transform: none;
            }
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-center {
                transform: translate(-50%, -50%) scale(1) !important;
            }
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)) .gp-center-play .gp-play-glyph {
                display: none;
            }
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)) .gp-center-play .gp-buf-spin,
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)):not(.gp-locked) .gp-buf-speed {
                display: block;
            }
            @keyframes gpBufSpin { to { transform: rotate(360deg); } }

            /* Bottom bar */
            .gp-bottom {
                position: absolute; left: 0; right: 0; bottom: 0; z-index: 60;
                padding: 0 var(--gp-pad-x) var(--gp-pad-bot) var(--gp-pad-x);
                pointer-events: none; opacity: 1; transform: translateY(0);
                transition: opacity 210ms var(--gp-in-ease), transform 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-controls-idle .gp-bottom, #playerOverlay.gp-locked .gp-bottom {
                opacity: 0; transform: translateY(12%); pointer-events: none;
                transition: opacity 170ms var(--gp-out-ease), transform 170ms var(--gp-out-ease);
            }
            #playerOverlay.gp-controls-idle .gp-bottom *, #playerOverlay.gp-locked .gp-bottom * { pointer-events: none !important; }

            .gp-seek-row {
                display: flex; align-items: center; gap: 10px; height: 40px; pointer-events: auto;
            }
            .gp-time {
                color: rgba(255,255,255,0.92); font: 700 12px/1 system-ui, -apple-system, sans-serif;
                font-variant-numeric: tabular-nums; user-select: none; flex-shrink: 0;
            }
            #gpTimeCur { width: 52px; text-align: left; }
            #gpTimeDur { width: 56px; text-align: right; cursor: pointer; }
            .gp-seek-wrap {
                flex: 1; height: 40px; display: flex; align-items: center; position: relative;
                cursor: pointer; touch-action: none; pointer-events: auto;
            }
            .gp-seek-rail {
                width: 100%; height: 4px; border-radius: 999px; background: rgba(255,255,255,0.22);
                position: relative; overflow: visible;
            }
            .gp-seek-buf {
                position: absolute; left: 0; top: 0; bottom: 0; width: 0%;
                background: rgba(255,255,255,0.34); border-radius: 999px; pointer-events: none;
            }
            .gp-seek-fill {
                position: absolute; left: 0; top: 0; bottom: 0; width: 0%;
                background: var(--accent, #fff); border-radius: 999px; pointer-events: none;
            }
            .gp-seek-chapters { position: absolute; inset: 0; pointer-events: none; }
            .gp-seek-chap {
                position: absolute; top: -1px; bottom: -1px; width: 3px; margin-left: -1.5px;
                background: rgba(12,14,19,0.92); border-radius: 1px;
            }
            .gp-seek-thumb {
                position: absolute; top: 50%; left: 0%; width: 14px; height: 14px;
                transform: translate(-50%, -50%); border-radius: 7px;
                background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.55); pointer-events: none;
            }

            .gp-pill-row {
                margin-top: 6px; display: flex; justify-content: space-between; align-items: center; gap: 8px;
                pointer-events: none;
            }
            .gp-pill-left, .gp-pill-right {
                display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; min-width: 0;
            }
            @media (max-width: 599px) {
                .gp-pill-row { gap: 6px; overflow-x: auto; scrollbar-width: none; pointer-events: auto; }
                .gp-pill-row::-webkit-scrollbar { display: none; }
                .gp-pill-left, .gp-pill-right { gap: 6px; flex-shrink: 0; }
                .gp-pill { padding: 7px 11px; font-size: 11.5px; }
            }

            /* Lock unlock pill */
            #gpUnlockBtn {
                position: absolute; left: calc(max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)) + 20px);
                bottom: calc(var(--gp-pad-bot) + 12px); z-index: 64;
                display: none; opacity: 1; transform: translateY(0);
                transition: opacity 210ms var(--gp-in-ease), transform 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-locked #gpUnlockBtn { display: inline-flex; }
            #playerOverlay.gp-locked.gp-lock-idle #gpUnlockBtn {
                opacity: 0; transform: translateY(12%); pointer-events: none;
                transition: opacity 170ms var(--gp-out-ease), transform 170ms var(--gp-out-ease);
            }

            /* Direct overlay track menus & sheets — Smoked Cinema Glass */
            #playerOverlay.gp-track-menu-open { touch-action:pan-y; }
            #playerOverlay .gp-track-controls {
                position: absolute; top: calc(var(--gp-pad-top) + 48px); right: var(--gp-pad-x); left: auto;
                z-index: 69; width: min(310px, calc(100% - 24px)); pointer-events: none;
                color: #fff; font: 600 13px system-ui;
            }
            #playerOverlay .gp-track-controls [hidden] { display: none !important; }
            #playerOverlay .gp-track-bar { display: none; gap: 8px; pointer-events: none; }
            #playerOverlay:not(:has(.gp-bottom)) .gp-track-bar { display: flex; }
            #playerOverlay .gp-track-trigger, #playerOverlay .gp-track-row {
                pointer-events: auto; touch-action: manipulation; cursor: pointer; min-height: 44px;
                color: #fff; font: inherit; border: var(--gp-border);
                border-radius: var(--r-control, 12px); background: var(--gp-pill-bg); padding: 8px 12px;
            }
            #playerOverlay .gp-track-panel {
                pointer-events: auto; background: #0e1016; background: var(--gp-pop-bg); border: var(--gp-border);
                border-radius: var(--r-panel, 16px); padding: 12px; margin-top: 6px; box-shadow: var(--gp-shadow);
            }
            #playerOverlay .gp-track-heading { padding: 4px 4px 8px; font-weight: 800; font-size: 13px; }
            #playerOverlay .gp-track-list {
                max-height: min(42vh, 300px); max-height: min(42dvh, 300px); overflow-y: auto;
                overscroll-behavior: contain; touch-action: pan-y; -webkit-overflow-scrolling: touch;
                display: flex; flex-direction: column; gap: 4px;
            }
            #playerOverlay .gp-track-row {
                width: 100%; text-align: left; flex-shrink: 0; white-space: normal; overflow-wrap: anywhere;
                background: transparent; border: 1px solid transparent; touch-action: pan-y;
            }
            #playerOverlay .gp-track-row:hover { background: rgba(255,255,255,0.08); }
            #playerOverlay .gp-track-row.active { background: var(--gp-active-bg); border-color: var(--gp-active-border); }
            #playerOverlay .gp-track-row:disabled { opacity: .55; cursor: default; }
            #playerOverlay .gp-track-status { margin-top: 6px; background: var(--gp-pill-bg); border: var(--gp-border); padding: 8px 10px; border-radius: var(--r-control, 12px); }
            @media (max-height: 460px) {
                #playerOverlay .gp-track-controls { top: calc(var(--gp-pad-top) + 44px); }
                #playerOverlay .gp-track-list { max-height: 34vh; }
            }

            ganime-libmedia .gp-start {
                position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
                padding: 14px 26px; border: var(--gp-border); border-radius: 999px; z-index: 90;
                background: var(--gp-panel-bg); color: #fff; white-space: nowrap;
                box-shadow: var(--gp-shadow); font: 700 15px system-ui; touch-action: manipulation; cursor: pointer;
            }
            ganime-libmedia .gp-start.gp-start-audio {
                top: calc(var(--gp-pad-top) + 60px); bottom: auto; left: 50%; transform: translateX(-50%);
                padding: 8px 16px; font: 700 13px/1.1 system-ui, -apple-system, sans-serif;
                background: var(--gp-pill-bg); z-index: 68; pointer-events: auto;
            }
            #playerOverlay.gp-ios-el-fs #gpPipBtn { display: none !important; }
            #playerOverlay.gp-ios-el-fs #gpFsBtn,
            #playerOverlay.gp-pseudo-fs.gp-ios-device #gpFsBtn { display: none !important; }
            #gpFsBtn { min-width: 38px; padding: 8px 10px; }
            @media (hover: none) and (pointer: coarse) {
                #gpHelpBtn, #gpToolsPop [data-tool="shortcuts"] { display: none !important; }
            }
            ganime-libmedia.gp-seeking-frame video,
            ganime-libmedia.gp-seeking-frame canvas { opacity: 0 !important; }

            /* AniSkip & Toasts */
            #aniskipBtn {
                position: absolute; bottom: calc(var(--gp-pad-bot) + 88px); right: calc(max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)) + 16px); z-index: 60;
                min-height: 40px;
                background: var(--ui-surface, #121216); color: #fff; border: var(--gp-border);
                font-weight: 800; padding: 10px 18px; border-radius: var(--r-control, 12px); cursor: pointer;
                font-size: 13px; box-shadow: var(--gp-shadow); display: none;
                transition: opacity 170ms var(--gp-out-ease), transform 170ms var(--gp-out-ease);
            }
            #playerOverlay.gp-controls-idle #aniskipBtn, #playerOverlay.gp-locked #aniskipBtn { opacity: 0; pointer-events: none; }

            #playerMsg {
                position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(var(--gp-pad-bot) + 104px); z-index: 72;
                max-width: min(92vw, 440px); background: var(--gp-panel-bg); border: var(--gp-border);
                border-radius: var(--r-panel, 16px); padding: 12px 16px; color: #fff; font-size: 13px; line-height: 1.45;
                box-shadow: var(--gp-shadow);
            }
            #playerOverlay #playerMsg.gp-failure {
                animation: none; top: 50%; bottom: auto; transform: translate(-50%, -50%);
                display: flex; flex-direction: column; max-height: min(82vh, 500px);
                max-height: min(82dvh, 500px); overflow: hidden; width: min(92vw, 480px); z-index: 100; padding: 16px 18px;
            }
            #playerOverlay #playerMsg.gp-failure.hidden { display: none; }
            #playerMsg.gp-failure .gp-failure-title, #playerMsg.gp-failure .player-msg-actions { flex-shrink: 0; }
            #playerMsg.gp-failure .player-msg-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
            #playerMsg.gp-failure .gp-failure-body {
                min-height: 0; overflow-y: auto; touch-action: pan-y; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
            }
            .gp-err-tag {
                display: inline-block; margin-top: 6px; padding: 3px 9px; border-radius: 999px;
                font: 700 11px/1.2 system-ui; background: rgba(248,113,113,0.16); border: 1px solid rgba(248,113,113,0.38); color: #fecaca;
            }
            .gp-err-details {
                margin-top: 10px; border: var(--gp-border); border-radius: var(--r-control, 12px);
                background: rgba(255,255,255,0.04); padding: 8px 10px; font-size: 12px;
            }
            .gp-err-details summary { cursor: pointer; font-weight: 700; color: rgba(255,255,255,0.88); user-select: none; }
            .gp-err-kv { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin-top: 8px; font-size: 11.5px; }
            .gp-err-kv span { color: rgba(255,255,255,0.62); }
            .gp-err-kv code { color: #fff; font-family: ui-monospace, monospace; word-break: break-word; }
            #playerMsg.hidden { display: none; }
            #playerMsg .btn-primary, #playerMsg .btn-secondary { margin: 4px 0 0 0; }

            /* Smoked popups: Episodes, Sources, Chapters, Secondary Tools */
            .gp-movi-pop {
                position: absolute; left: 50%; bottom: calc(var(--gp-pad-bot) + 88px); z-index: 70;
                width: 360px; max-width: 92vw; max-height: 62vh; overflow-y: auto;
                background: #0e1016; background: var(--gp-pop-bg); border: var(--gp-border);
                border-radius: var(--r-panel, 16px); padding: 12px; box-shadow: var(--gp-shadow);
                display: block; visibility: hidden; opacity: 0; pointer-events: none;
                transform: translateX(-50%) translateY(10px) scale(0.98); transform-origin: 50% 100%;
                transition: opacity 210ms var(--gp-in-ease), transform 210ms var(--gp-in-ease), visibility 0s linear 210ms;
            }
            .gp-movi-pop.open {
                visibility: visible; opacity: 1; pointer-events: auto;
                transform: translateX(-50%) translateY(0) scale(1); transition-delay: 0s;
            }
            .gp-sheet-right {
                left: auto; right: var(--gp-pad-x); top: calc(var(--gp-pad-top) + 50px); bottom: auto;
                width: min(300px, calc(100% - 24px)); max-height: min(56vh, 360px);
                transform: translateY(-6px) scale(0.98); transform-origin: 100% 0%;
            }
            .gp-sheet-right.open { transform: translateY(0) scale(1); }
            .gp-movi-head {
                display: flex; align-items: center; justify-content: space-between; gap: 10px;
                margin-bottom: 10px; padding-bottom: 8px; border-bottom: var(--gp-border);
            }
            .gp-movi-title { font-size: 13.5px; font-weight: 800; color: #fff; }
            .gp-movi-close {
                display: inline-flex; align-items: center; justify-content: center; flex: none;
                background: var(--ui-surface-2, #1c1c22); border: var(--gp-border); color: #fff;
                width: 36px; height: 36px; min-width: 36px; min-height: 36px;
                border-radius: var(--r-pill, 999px); cursor: pointer; font-size: 18px; line-height: 1; font-weight: 600;
            }
            .gp-movi-close:hover { background: rgba(255,255,255,0.12); }
            .gp-movi-row {
                display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
                min-height: 40px;
                background: transparent; border: 1px solid transparent; color: #fff;
                padding: 8px 10px; border-radius: var(--r-control, 12px); font-size: 13px; font-weight: 600; cursor: pointer;
            }
            .gp-movi-row:hover { background: rgba(255,255,255,0.08); }
            .gp-movi-row.active { border-color: var(--gp-active-border); background: var(--gp-active-bg); }
            .gp-movi-row .gp-tag { margin-left: auto; font-size: 11px; color: #4ade80; font-weight: 700; white-space: nowrap; }
            .gp-movi-chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
            .gp-movi-chip {
                min-height: 34px;
                background: var(--ui-surface-2, #1c1c22); border: var(--gp-border); color: #fff;
                font-size: 11.5px; font-weight: 700; padding: 5px 10px; border-radius: var(--r-control, 12px); cursor: pointer;
            }
            .gp-movi-chip.active { background: var(--accent, #fff); color: var(--on-accent, #101418); border-color: var(--accent, #fff); }
            .gp-movi-sec { font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: rgba(255,255,255,0.62); margin: 8px 2px 6px; }
            .gp-movi-note { font-size: 12px; line-height: 1.5; color: #b7b7c2; padding: 8px 10px; }

            .gp-src-back {
                position: absolute; inset: 0; z-index: 110; background: rgba(0,0,0,0.82);
                display: flex; align-items: center; justify-content: center;
                visibility: hidden; opacity: 0; pointer-events: none;
                transition: opacity 210ms var(--gp-in-ease), visibility 0s linear 210ms;
            }
            .gp-src-back.open { visibility: visible; opacity: 1; pointer-events: auto; transition-delay: 0s; }
            .gp-src {
                position: relative; z-index: 1;
                width: min(520px, 94vw); max-height: 78vh; padding: 12px; display: flex; flex-direction: column;
                background: #0e1016; background: var(--gp-pop-bg); border: var(--gp-border); border-radius: var(--r-panel, 16px); box-shadow: var(--gp-shadow);
                transform: translateY(12px) scale(0.98); transition: transform 210ms var(--gp-in-ease);
            }
            .gp-src-back.open .gp-src { transform: none; }
            .gp-src-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: var(--gp-border); }
            .gp-src-title { font-size: 13.5px; font-weight: 800; flex: 1; color: #fff; }
            .gp-src-btn { min-height: 36px; background: var(--ui-surface-2, #1c1c22); border: var(--gp-border); color: #fff; font-weight: 700; font-size: 12px; padding: 6px 12px; border-radius: var(--r-control, 12px); cursor: pointer; }
            .gp-src-btn:hover { background: rgba(255,255,255,0.12); }
            .gp-src-chips { display: flex; gap: 6px; flex-wrap: wrap; overflow: visible; padding-bottom: 10px; flex-shrink: 0; }
            .gp-src-chip { min-height: 34px; white-space: nowrap; font-size: 11.5px; font-weight: 700; padding: 5px 10px; border-radius: var(--r-control, 12px); background: var(--ui-surface-2, #1c1c22); border: var(--gp-border); color: #fff; cursor: pointer; }
            .gp-src-chip.active { background: var(--accent, #fff); color: var(--on-accent, #101418); border-color: var(--accent, #fff); }
            .gp-src-list { overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
            .gp-src-card { text-align: left; background: transparent; border: 1px solid transparent; border-radius: var(--r-control, 12px); padding: 9px 10px; color: #fff; cursor: pointer; }
            .gp-src-card:hover { background: rgba(255,255,255,0.08); }
            .gp-src-card.current { border-color: var(--gp-active-border); background: var(--gp-active-bg); }
            .gp-src-name { font-size: 13px; font-weight: 700; white-space: pre-line; }
            .gp-src-desc { font-size: 11.5px; color: rgba(255,255,255,0.70); white-space: pre-line; margin-top: 4px; line-height: 1.45; word-break: break-word; }
            .gp-src-addon { font-size: 11px; color: rgba(255,255,255,0.58); margin-top: 6px; }
            .gp-src-badge { display: inline-block; font-size: 11px; font-weight: 800; margin-top: 6px; }
            .gp-src-badge.ok { color: #4ade80; }
            .gp-src-badge.warn { color: #fbbf24; }
            .gp-src-empty { color: rgba(255,255,255,0.62); font-size: 13px; padding: 14px 6px; }

            /* Player-hosted modals & toasts (native fullscreen + pseudo-fullscreen safe, zero blur) */
            #playerOverlay .ga-dialog-backdrop,
            #playerOverlay .ga-dialog-card,
            #playerOverlay .ga-toast-root,
            #playerOverlay .ga-toast {
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            #playerOverlay .ga-dialog-backdrop {
                position: absolute; inset: 0; z-index: 12000;
                background: rgba(0,0,0,0.72);
            }
            #playerOverlay .ga-dialog-card {
                width: min(92vw, 520px);
                max-width: min(92vw, 520px);
                max-height: 84vh;
                max-height: min(84dvh, 560px);
                background: var(--gp-pop-bg) !important;
                border: var(--gp-border) !important;
                box-shadow: var(--gp-shadow) !important;
                touch-action: pan-y;
                -webkit-overflow-scrolling: touch;
            }
            #playerOverlay .ga-toast-root {
                position: absolute; z-index: 12100;
                bottom: calc(var(--gp-pad-bot) + 84px);
            }
            #playerOverlay .ga-toast {
                background: var(--gp-pop-bg);
                border: var(--gp-border);
                box-shadow: var(--gp-shadow);
            }

            /* Lift bottom-aligned subtitles cleanly above bottom controls when visible */
            #playerOverlay.gp-controls-idle,
            #playerOverlay.gp-locked {
                --gp-sub-lift: 0px;
            }
            #playerOverlay:not(.gp-controls-idle):not(.gp-locked) .ASS-box .ASS-dialogue[style*="--ass-align-v: 100%"],
            #playerOverlay:not(.gp-controls-idle):not(.gp-locked) .ASS-box .ASS-dialogue[style*="--ass-align-v:100%"] {
                transform: translate(calc(var(--ass-align-h, 50%) * -1), calc(var(--ass-align-v, 100%) * -1 - var(--gp-sub-lift, 0px)));
                transition: transform 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-controls-idle .ASS-box .ASS-dialogue[style*="--ass-align-v: 100%"],
            #playerOverlay.gp-controls-idle .ASS-box .ASS-dialogue[style*="--ass-align-v:100%"],
            #playerOverlay.gp-locked .ASS-box .ASS-dialogue[style*="--ass-align-v: 100%"],
            #playerOverlay.gp-locked .ASS-box .ASS-dialogue[style*="--ass-align-v:100%"] {
                transform: translate(calc(var(--ass-align-h, 50%) * -1), calc(var(--ass-align-v, 100%) * -1));
                transition: transform 170ms var(--gp-out-ease);
            }
            #playerOverlay:not(.gp-controls-idle):not(.gp-locked) video::-webkit-media-text-track-container {
                transform: translate3d(0, calc(-1 * var(--gp-sub-lift, 0px)), 0);
                transition: transform 210ms var(--gp-in-ease);
            }
            #playerOverlay.gp-controls-idle video::-webkit-media-text-track-container,
            #playerOverlay.gp-locked video::-webkit-media-text-track-container {
                transform: translate3d(0, 0, 0);
                transition: transform 170ms var(--gp-out-ease);
            }

            /* Pseudo fullscreen (iPhone/iOS fallback & viewport lock) */
            #playerOverlay.gp-pseudo-fs {
                position: fixed !important; inset: 0 !important;
                width: 100vw !important; width: 100dvw !important;
                height: 100vh !important; height: 100dvh !important; height: var(--gp-vvh, 100dvh) !important;
                z-index: 9999 !important;
            }
            html.gp-pfs-lock, html.gp-pfs-lock body { overflow: hidden !important; overscroll-behavior: none !important; touch-action: none !important; }

            @media (prefers-reduced-motion: reduce) {
                .gp-scrim, .gp-movi-top, .gp-center, .gp-bottom, .gp-movi-pop, .gp-src-back, .gp-src, #gpUnlockBtn, .gp-circle, .gp-pill, .gp-center-btn, #playerOverlay .ASS-box .ASS-dialogue, #playerOverlay video::-webkit-media-text-track-container { transition: none !important; }
                .gp-title-main.is-overflowing span, .gp-center-seek .gp-seek-arrow { animation: none !important; }
            }
        `;
        document.head.appendChild(st);
    },

    _showMsg(html, autoHideMs) {
        const msg = document.getElementById('playerMsg');
        if (!msg) return;
        msg.classList.remove('gp-failure');
        msg.innerHTML = html;
        msg.classList.remove('hidden');
        clearTimeout(this._msgTimer);
        if (autoHideMs) {
            this._msgTimer = setTimeout(() => { const m = document.getElementById('playerMsg'); if (m) m.classList.add('hidden'); }, autoHideMs);
        }
    },

    _hideMsg() {
        const msg = document.getElementById('playerMsg');
        if (msg) msg.classList.add('hidden');
    },

    _controlsShowing() {
        const ov = document.getElementById('playerOverlay');
        return !!ov && !ov.classList?.contains?.('gp-controls-idle');
    },

    _controlsShouldStayVisible() {
        const ov = document.getElementById('playerOverlay');
        const msg = document.getElementById('playerMsg');
        const mp = this.movi;
        if (!mp || !mp._started || mp.paused) return true;
        if (ov?.classList?.contains?.('gp-buffering')) return true;
        if (this._scrubbing || this._swiping) return true;
        if (this._sourcesOpen || this._episodesOpen || this._chaptersOpen || this._toolsOpen || this._trackUI?.kind) return true;
        if (document.getElementById('gaDialogBackdrop')) return true;
        if (msg && !msg.classList?.contains?.('hidden') && msg.classList?.contains?.('gp-failure')) return true;
        return false;
    },

    _traceHud(action, src = '') {
        try {
            const buf = Array.isArray(this._hudTrace) ? this._hudTrace : (this._hudTrace = []);
            buf.push({ t: Date.now(), action: String(action || ''), src: String(src || '') });
            while (buf.length > 8) buf.shift();
            if (typeof globalThis !== 'undefined') globalThis.__gpHudTrace = buf;
            if (typeof window !== 'undefined') window.__gpHudTrace = buf;
        } catch (_) {}
    },

    _wakeTopBar(keepHidden = false, src = '') {
        const ov = document.getElementById('playerOverlay');
        const top = ov?.querySelector?.('.gp-movi-top');
        const stay = !this._locked && this._controlsShouldStayVisible();
        if (ov && (!keepHidden || stay)) {
            ov.classList.remove('gp-controls-idle', 'gp-lock-idle');
            top?.classList.remove('gp-idle');
        }
        clearTimeout(this._idleTimer);
        this._idleTimer = null;
        if (stay) {
            if (src === 'wake:mouse' || src === 'pinned' || src === 'show:tap') this._traceHud('pinned', src);
            return;
        }
        if (src === 'wake:mouse' || src === 'show:tap') this._traceHud(src, src);
        this._idleTimer = setTimeout(() => {
            this._idleTimer = null;
            const curOv = document.getElementById('playerOverlay');
            const curTop = curOv?.querySelector?.('.gp-movi-top');
            if (!curOv) return;
            if (this._locked) {
                if (this._sourcesOpen || this._episodesOpen || this._chaptersOpen || this._toolsOpen || this._trackUI?.kind || document.getElementById('gaDialogBackdrop')) return;
                curOv.classList.add('gp-lock-idle');
                return;
            }
            if (this._controlsShouldStayVisible()) {
                curOv.classList.remove('gp-controls-idle', 'gp-lock-idle');
                curTop?.classList.remove('gp-idle');
                this._traceHud('pinned', 'idle-timer');
                return;
            }
            curOv.classList.add('gp-controls-idle');
            curTop?.classList.add('gp-idle');
            this._traceHud('hide:idle', 'idle-timer');
        }, 5000);
    },

    _formatBufSpeed(bps, { hasBytes = false, stalledMs = 0 } = {}) {
        if (!hasBytes && stalledMs < 2500) return 'Connecting…';
        if (stalledMs >= 2500 && !(bps > 0)) return '0 KB/s · Stalled';
        const val = Math.max(0, Number(bps) || 0);
        if (val <= 0) return stalledMs >= 2500 ? '0 KB/s · Stalled' : 'Connecting…';
        if (val >= 1024 * 1024) return '↓ ' + (val / (1024 * 1024)).toFixed(1) + ' MB/s';
        if (val >= 1024) return '↓ ' + Math.round(val / 1024) + ' KB/s';
        return '↓ ' + Math.max(1, Math.round(val)) + ' B/s';
    },

    _stopBufSpeedSampler() {
        clearInterval(this._bufSpeedTimer);
        this._bufSpeedTimer = null;
    },

    _startBufSpeedSampler(mp) {
        if (this._bufSpeedTimer) return;
        const speedEl = document.getElementById('gpBufSpeed');
        if (speedEl) speedEl.textContent = 'Connecting…';
        let lastBytes = null;
        let lastAt = Date.now();
        let lastByteAt = 0;
        let emaBps = 0;
        const startedAt = lastAt;
        const tick = () => {
            const ov = document.getElementById('playerOverlay');
            const curMp = this.movi;
            if (!curMp || (mp && curMp !== mp) || curMp._closed || curMp._failed || !ov || ov.classList.contains('hidden') || !ov.classList.contains('gp-buffering')) {
                this._stopBufSpeedSampler();
                return;
            }
            const el = document.getElementById('gpBufSpeed');
            if (!el) return;
            const now = Date.now();
            let bytes = 0;
            try {
                const raw = curMp.engine?.getStats?.()?.bufferReceiveBytes;
                bytes = (typeof raw === 'number' || typeof raw === 'bigint') ? Math.max(0, Number(raw)) : 0;
            } catch (_) { bytes = 0; }
            if (lastBytes === null) {
                lastBytes = bytes;
                lastAt = now;
                if (bytes > 0) lastByteAt = now;
            } else {
                const dt = Math.max(100, now - lastAt) / 1000;
                const delta = Math.max(0, bytes - lastBytes);
                if (delta > 0) {
                    const inst = delta / dt;
                    emaBps = emaBps > 0 ? (emaBps * 0.55 + inst * 0.45) : inst;
                    lastByteAt = now;
                } else if (now - (lastByteAt || startedAt) >= 2500) {
                    emaBps = 0;
                }
                lastBytes = bytes;
                lastAt = now;
            }
            const stalledMs = now - (lastByteAt || startedAt);
            el.textContent = this._formatBufSpeed(emaBps, { hasBytes: bytes > 0, stalledMs });
        };
        this._bufSpeedTimer = setInterval(tick, 500);
    },

    _bindPiPListeners(mp, explicitVideo) {
        const curMp = mp || this.movi;
        const sig = curMp?.requests?.signal;
        const v = explicitVideo || this._moviVideo?.();
        if (!curMp || !v || curMp._closed || v._gpPipBound === curMp) return;
        v._gpPipBound = curMp;
        const opts = sig ? { signal: sig } : undefined;
        const onEnter = () => {
            if (this.movi !== curMp || curMp._closed) return;
            this._inPiP = true;
        };
        const onLeave = () => {
            if (this.movi !== curMp || curMp._closed) return;
            this._inPiP = false;
            try {
                v.style.width = '100%';
                v.style.height = '100%';
                v.style.display = 'block';
            } catch (_) {}
            this._applyFitMode?.(this._FIT_MODES?.[this._fitIdx ?? this._savedFitIndex?.() ?? 0], false);
            if (v.paused) {
                curMp.paused = true;
                curMp._wantPlay = false;
                try { curMp.engine?.ganimeUpdatePlayIntent?.(false); } catch (_) {}
                try { if (curMp.engine?.status === 6) curMp.engine.pause?.(); } catch (_) {}
                try { curMp.emit?.('pause'); } catch (_) {}
            } else {
                curMp.paused = false;
                curMp._wantPlay = true;
                try { document.getElementById('playerOverlay')?.classList.remove('gp-buffering'); } catch (_) {}
                this._stopBufSpeedSampler?.();
                try { curMp.emit?.('playing'); } catch (_) {}
            }
            const ov = document.getElementById('playerOverlay');
            if (ov) {
                ov.classList.remove('hidden', 'gp-controls-idle', 'gp-lock-idle');
                ov.style.pointerEvents = '';
            }
            this._syncViewportLayout?.();
            this._syncGlassControls?.();
            this._wakeTopBar?.();
        };
        v.addEventListener?.('enterpictureinpicture', onEnter, opts);
        v.addEventListener?.('leavepictureinpicture', onLeave, opts);
        v.addEventListener?.('webkitpresentationmodechanged', () => {
            if (v.webkitPresentationMode === 'picture-in-picture') onEnter();
            else onLeave();
        }, opts);
    },

    _seekInterval() {
        const v = Math.round(Number(this._settings().seekInterval) || 5);
        return Math.max(1, Math.min(60, v));
    },

    _formatClock(sec) {
        const s = Math.max(0, Math.floor(Number(sec) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const rem = s % 60;
        if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
        return `${m}:${String(rem).padStart(2, '0')}`;
    },

    _svgSeekBack(sec) {
        const n = Math.max(1, Math.min(60, Math.round(Number(sec ?? this._seekInterval?.()) || 5)));
        return `<svg class="gp-seek-svg" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><g class="gp-seek-arrow"><path d="M4 13a8 8 0 1 0 7.8-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14.3 2.7L11.5 5l2.8 2.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g><text id="gpRwNum" class="gp-seek-txt" x="12" y="13.5" text-anchor="middle" dominant-baseline="central" font-size="8.5" font-weight="800" fill="currentColor">${n}</text></svg>`;
    },
    _svgSeekFwd(sec) {
        const n = Math.max(1, Math.min(60, Math.round(Number(sec ?? this._seekInterval?.()) || 5)));
        return `<svg class="gp-seek-svg" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><g class="gp-seek-arrow"><g transform="translate(24,0) scale(-1,1)"><path d="M4 13a8 8 0 1 0 7.8-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14.3 2.7L11.5 5l2.8 2.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></g><text id="gpFfNum" class="gp-seek-txt" x="12" y="13.5" text-anchor="middle" dominant-baseline="central" font-size="8.5" font-weight="800" fill="currentColor">${n}</text></svg>`;
    },
    _svgPlay() {
        return '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" stroke="none"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
    },
    _svgPause() {
        return '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';
    },
    _svgExpand() {
        return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M21 8V5a2 2 0 0 0-2-2h-3"></path><path d="M3 16v3a2 2 0 0 0 2 2h3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path></svg>';
    },
    _svgCompress() {
        return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"></path><path d="M21 8h-3a2 2 0 0 1-2-2V3"></path><path d="M3 16h3a2 2 0 0 1 2 2v3"></path><path d="M16 21v-3a2 2 0 0 1 2-2h3"></path></svg>';
    },

    _nativeFsAvailable(overlay) {
        try {
            return !!(overlay && (overlay.requestFullscreen || overlay.webkitRequestFullscreen));
        } catch (e) { return false; }
    },
    _moviVideo() {
        try {
            const mp = this.movi;
            if (!mp) return null;
            if (mp.shadowRoot) {
                const v = mp.shadowRoot.querySelector('video');
                if (v) return v;
            }
            return mp.querySelector('video')
                || document.querySelector('#moviContainer video')
                || null;
        } catch (e) { return null; }
    },
    _lockLandscape() {
        try {
            const p = typeof screen !== 'undefined' && screen.orientation?.lock?.('landscape');
            if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
    },
    _unlockOrientation() {
        try {
            if (typeof screen !== 'undefined' && typeof screen.orientation?.unlock === 'function') {
                screen.orientation.unlock();
            }
        } catch (_) {}
    },
    _isFullscreenActive() {
        const ov = document.getElementById('playerOverlay');
        return !!(document.fullscreenElement || document.webkitFullscreenElement || ov?.classList.contains('gp-pseudo-fs'));
    },
    _isIPhone() {
        try { return /iPhone|iPod/.test(navigator.userAgent || ''); } catch (_) { return false; }
    },
    _syncIosElFs() {
        const ov = document.getElementById('playerOverlay');
        if (!ov) return false;
        const elFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
        if (elFs) this._wasElFs = true;
        const active = elFs && !!this._isIOS?.();
        if (typeof ov.classList?.toggle === 'function') ov.classList.toggle('gp-ios-el-fs', active);
        else if (active) ov.classList?.add?.('gp-ios-el-fs');
        else ov.classList?.remove?.('gp-ios-el-fs');
        return active;
    },
    _syncFsBtn() {
        const active = this._isFullscreenActive();
        const btn = document.getElementById('gpFsBtn');
        if (btn) {
            btn.innerHTML = active ? this._svgCompress() : this._svgExpand();
            btn.setAttribute('aria-pressed', String(active));
            btn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
            btn.title = active ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)';
            btn.hidden = !!(active && this._isIOS?.());
        }
    },
    async _enterFullscreen() {
        const overlay = document.getElementById('playerOverlay');
        if (!overlay) return false;
        let nativeEntered = false;
        let nativePending = false;
        if (this._nativeFsAvailable(overlay) && !this._isIPhone()) {
            try {
                const fn = overlay.requestFullscreen || overlay.webkitRequestFullscreen;
                const p = fn.call(overlay);
                if (p && typeof p.then === 'function') {
                    await p;
                    nativeEntered = !!(document.fullscreenElement || document.webkitFullscreenElement);
                } else {
                    // WebKit webkitRequestFullscreen returns undefined and fires webkitfullscreenchange asynchronously.
                    nativeEntered = !!(document.fullscreenElement || document.webkitFullscreenElement);
                    nativePending = !nativeEntered;
                }
            } catch (_) { nativeEntered = false; nativePending = false; }
        }
        if (nativeEntered) this._wasElFs = true;
        if (!nativeEntered && !nativePending) this._setPseudoFs(true);
        this._syncIosElFs();
        this._lockLandscape();
        this._syncFsBtn();
        this._syncViewportLayout();
        return true;
    },
    async _exitFullscreen(opts = {}) {
        const overlay = document.getElementById('playerOverlay');
        const fromBtn = !!(opts && opts.fromFsBtn);
        if (fromBtn) {
            this._exitingFsOnly = true;
            clearTimeout(this._exitFsOnlyTimer);
            this._exitFsOnlyTimer = setTimeout(() => { this._exitingFsOnly = false; }, 1200);
        }
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            try {
                const exit = document.exitFullscreen || document.webkitExitFullscreen;
                const p = exit?.call(document);
                if (p && typeof p.then === 'function') await p;
            } catch (_) {}
        }
        if (overlay?.classList.contains('gp-pseudo-fs')) this._setPseudoFs(false);
        this._syncIosElFs();
        this._unlockOrientation();
        this._syncFsBtn();
        this._syncViewportLayout();
    },
    _toggleVideoFullscreen(opts = {}) {
        if (this._isFullscreenActive()) return this._exitFullscreen(opts);
        return this._enterFullscreen();
    },

    _isIOS() {
        try {
            const ua = navigator.userAgent || '';
            return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        } catch (e) { return false; }
    },

    _isStandalone() {
        try {
            return navigator.standalone === true || !!(window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
        } catch (e) { return false; }
    },

    _setPseudoFs(on) {
        const overlay = document.getElementById('playerOverlay');
        if (overlay) overlay.classList.toggle('gp-pseudo-fs', !!on);
        try { document.documentElement.classList.toggle('gp-pfs-lock', !!on); } catch (e) {}
        this._syncFsBtn();
        this._syncViewportLayout();
    },

    _syncTitleMarquee() {
        const title = document.getElementById('gpTitleMain');
        if (!title) return;
        const text = title.dataset.rawTitle || title.textContent || '';
        title.classList.remove('is-overflowing');
        title.textContent = text;
        const narrow = (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth <= 599) || title.clientWidth < 150;
        if (!narrow && title.scrollWidth > title.clientWidth + 4 && title.clientWidth > 0) {
            title.classList.add('is-overflowing');
            title.innerHTML = `<span>${this._escLabel(text)} &nbsp;&nbsp;&bull;&nbsp;&nbsp; ${this._escLabel(text)}</span>`;
        }
    },

    _syncViewportLayout() {
        const ov = document.getElementById('playerOverlay');
        if (!ov || ov.classList.contains('hidden')) return;
        if (typeof UI !== 'undefined' && UI._syncPortals) UI._syncPortals();
        try {
            const vv = window.visualViewport;
            if (vv && vv.height > 0) ov.style.setProperty('--gp-vvh', Math.round(vv.height) + 'px');
            else ov.style.removeProperty('--gp-vvh');
        } catch (_) {}
        this._syncIosElFs();
        this._syncFsBtn();
        this._syncTitleMarquee();
        const mp = this.movi;
        try {
            const cont = document.getElementById('moviContainer');
            if (cont && mp?.engine?.resize && !mp._closed) {
                mp.engine.resize(cont.clientWidth, cont.clientHeight);
            }
        } catch (_) {}
    },

    _bindViewportListeners(mp) {
        const sig = mp?.requests?.signal;
        if (!sig) return;
        const onChange = () => this._syncViewportLayout();
        const onFsChange = () => {
            const nowElFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
            if (nowElFs) {
                this._wasElFs = true;
                this._syncViewportLayout();
                return;
            }
            if (this._wasElFs) {
                this._wasElFs = false;
                if (this._exitingFsOnly) {
                    this._exitingFsOnly = false;
                    clearTimeout(this._exitFsOnlyTimer);
                    this._exitFsOnlyTimer = null;
                    this._syncViewportLayout();
                    return;
                }
                if (this.currentUrl && !this._closing && typeof this.close === 'function') {
                    this.close();
                    return;
                }
            }
            this._syncViewportLayout();
        };
        document.addEventListener('fullscreenchange', onFsChange, { signal: sig });
        document.addEventListener('webkitfullscreenchange', onFsChange, { signal: sig });
        window.addEventListener('orientationchange', onChange, { signal: sig });
        window.addEventListener('resize', onChange, { signal: sig });
        try { window.visualViewport?.addEventListener?.('resize', onChange, { signal: sig }); } catch (_) {}
    },

    /* ---------- Fit / Speed / Lock / Chapters / Seekbar ---------- */
    _FIT_MODES: [
        { key: 'contain', label: 'Fit' },
        { key: 'fill', label: 'Stretch' },
        { key: 'cover', label: 'Fill' },
        { key: 'zoom', label: 'Zoom' }
    ],
    _savedFitIndex() {
        try {
            const saved = localStorage.getItem('ganime_player_fit_v1');
            const idx = this._FIT_MODES.findIndex(m => m.key === saved || m.label === saved);
            return idx >= 0 ? idx : 0;
        } catch (_) { return 0; }
    },
    _applyFitMode(modeObj, toast = false) {
        const mp = this.movi;
        const m = modeObj || this._FIT_MODES[this._fitIdx || 0] || this._FIT_MODES[0];
        if (mp) {
            try { mp.engine?.setRenderMode?.(m.key === 'cover' || m.key === 'fill' ? 1 : 0); } catch (_) {}
            try {
                mp.querySelectorAll('canvas, video').forEach(el => {
                    el.style.objectFit = m.key === 'zoom' ? 'contain' : m.key;
                    el.style.transform = m.key === 'zoom' ? 'scale(1.15)' : '';
                });
            } catch (_) {}
        }
        const btn = document.getElementById('gpFitBtn');
        if (btn) btn.textContent = m.label;
        try { localStorage.setItem('ganime_player_fit_v1', m.key); } catch (_) {}
        if (toast) this._showMsg('Aspect: ' + m.label, 1400);
    },
    _cycleGlassFit() {
        this._fitIdx = ((this._fitIdx ?? this._savedFitIndex()) + 1) % this._FIT_MODES.length;
        this._applyFitMode(this._FIT_MODES[this._fitIdx], true);
    },
    _cycleSpeed() {
        const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
        const cur = Number(this.movi?.playbackRate) || 1;
        const curIdx = rates.findIndex(r => Math.abs(r - cur) < 0.05);
        const next = rates[(curIdx + 1) % rates.length];
        this.setRate(next);
        this._syncGlassControls();
    },
    _toggleLock() {
        this._locked = !this._locked;
        const ov = document.getElementById('playerOverlay');
        if (ov) {
            ov.classList.toggle('gp-locked', !!this._locked);
            ov.classList.remove('gp-lock-idle');
        }
        if (this._locked) {
            this.closeEpisodes();
            this.closeSources();
            this._closeChapters();
            this._closeToolsSheet();
            if (this._trackUI?.kind) { this._trackUI.kind = null; this._renderTrackMenu(); }
        }
        this._wakeTopBar();
    },
    _closeChapters() {
        this._chaptersOpen = false;
        const pop = document.getElementById('gpChaptersPop');
        if (pop) pop.classList.remove('open');
    },
    _toggleChapters() {
        if (this._chaptersOpen) { this._closeChapters(); this._wakeTopBar(); return; }
        this.closeEpisodes();
        this.closeSources();
        this._closeToolsSheet();
        if (this._trackUI?.kind) { this._trackUI.kind = null; this._renderTrackMenu(); }
        const pop = document.getElementById('gpChaptersPop');
        if (!pop) return;
        const chapters = this._getChapters();
        if (!chapters.length) return;
        const cur = this.movi?.currentTime || 0;
        let activeIdx = 0;
        chapters.forEach((c, i) => { if (cur >= c.start) activeIdx = i; });
        pop.innerHTML = `<div class="gp-movi-head"><span class="gp-movi-title">Chapters (${chapters.length})</span><button type="button" class="gp-movi-close" aria-label="Close" onclick="Player._closeChapters()">×</button></div>` +
            chapters.map((c, i) => `<button type="button" class="gp-movi-row ${i === activeIdx ? 'active' : ''}" data-chap-start="${c.start}"><span>${this._escLabel(c.title)}</span><span class="gp-tag">${this._formatClock(c.start)}</span></button>`).join('');
        pop.querySelectorAll('[data-chap-start]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = Number(btn.dataset.chapStart) || 0;
                const mp = this.movi;
                if (mp && !mp._blockSeekIfUnsupported?.(Math.round(target * 1000), 'adapter')) {
                    mp.currentTime = target;
                }
                this._closeChapters();
                this._wakeTopBar();
            });
        });
        this._chaptersOpen = true;
        pop.classList.add('open');
        this._wakeTopBar();
    },
    _closeToolsSheet() {
        this._toolsOpen = false;
        const pop = document.getElementById('gpToolsPop');
        if (pop) pop.classList.remove('open');
    },
    _toggleToolsSheet() {
        if (this._toolsOpen) { this._closeToolsSheet(); this._wakeTopBar(); return; }
        this.closeEpisodes();
        this.closeSources();
        this._closeChapters();
        if (this._trackUI?.kind) { this._trackUI.kind = null; this._renderTrackMenu(); }
        const pop = document.getElementById('gpToolsPop');
        if (!pop) return;
        pop.innerHTML = `
            <div class="gp-movi-head"><span class="gp-movi-title">Player Tools</span><button type="button" class="gp-movi-close" aria-label="Close" onclick="Player._closeToolsSheet()">×</button></div>
            <button type="button" class="gp-movi-row" data-tool="subtools"><span>Subtitle Sync & Local Subs</span></button>
            <button type="button" class="gp-movi-row" data-tool="info"><span>Playback Info</span></button>
            <button type="button" class="gp-movi-row" data-tool="shortcuts"><span>Keyboard Shortcuts</span></button>`;
        pop.querySelectorAll('[data-tool]').forEach(b => {
            b.addEventListener('click', () => {
                const act = b.dataset.tool;
                this._closeToolsSheet();
                if (typeof PlayerPlus !== 'undefined') {
                    if (act === 'subtools') PlayerPlus.openSubMenu();
                    else if (act === 'info') PlayerPlus.showPlaybackInfo();
                    else if (act === 'shortcuts') PlayerPlus.openShortcuts();
                }
            });
        });
        this._toolsOpen = true;
        pop.classList.add('open');
        this._wakeTopBar();
    },
    _getChapters() {
        try {
            const list = this.movi?.engine?.getChapters?.();
            if (!Array.isArray(list) || !list.length) return [];
            return list.map((ch, idx) => {
                const tb = ch.timeBase || { num: 1, den: 1000 };
                const startNum = Number(ch.start ?? 0);
                const sec = tb.den ? (startNum * Number(tb.num || 1)) / Number(tb.den) : startNum / 1000;
                const title = ch.metadata?.title || ch.metadata?.name || `Chapter ${idx + 1}`;
                return { title, start: Math.max(0, sec) };
            }).filter(c => Number.isFinite(c.start));
        } catch (_) { return []; }
    },
    _spinSeek(dir) {
        const btn = document.getElementById(dir < 0 ? 'gpRwBtn' : 'gpFfBtn');
        if (!btn) return;
        const cls = dir < 0 ? 'gp-spin-l' : 'gp-spin-r';
        btn.classList.remove(cls);
        void btn.offsetWidth;
        btn.classList.add(cls);
        clearTimeout(btn._spinTimer);
        btn._spinTimer = setTimeout(() => btn.classList.remove(cls), 430);
    },
    _syncGlassControls() {
        const mp = this.movi;
        const cur = this._scrubSec != null ? this._scrubSec : (mp?.currentTime || 0);
        const dur = mp?.duration || 0;
        const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
        const curEl = document.getElementById('gpTimeCur');
        const durEl = document.getElementById('gpTimeDur');
        if (curEl) curEl.textContent = this._formatClock(cur);
        if (durEl) {
            durEl.textContent = (this._showRemaining && dur > 0)
                ? '-' + this._formatClock(Math.max(0, dur - cur))
                : this._formatClock(dur);
        }
        const fill = document.getElementById('gpSeekFill');
        const thumb = document.getElementById('gpSeekThumb');
        const bufEl = document.getElementById('gpSeekBuf');
        if (fill) fill.style.width = pct.toFixed(3) + '%';
        if (thumb) thumb.style.left = pct.toFixed(3) + '%';
        if (bufEl && dur > 0) {
            let bufEnd = 0;
            try {
                const v = this._moviVideo();
                if (v?.buffered?.length) bufEnd = v.buffered.end(v.buffered.length - 1);
            } catch (_) {}
            bufEl.style.width = Math.max(pct, Math.min(100, (bufEnd / dur) * 100)).toFixed(3) + '%';
        }
        const playGlyph = document.getElementById('gpPlayGlyph');
        if (playGlyph) {
            const paused = !mp || mp.paused;
            const want = paused ? 'play' : 'pause';
            if (playGlyph.dataset.state !== want) {
                playGlyph.dataset.state = want;
                playGlyph.innerHTML = paused ? this._svgPlay() : this._svgPause();
            }
        }
        const speedBtn = document.getElementById('gpSpeedBtn');
        if (speedBtn) {
            const rate = Number(mp?.playbackRate) || 1;
            speedBtn.textContent = (Number.isInteger(rate) ? rate : Number(rate.toFixed(2))) + 'x';
        }
        const chBtn = document.getElementById('gpChaptersBtn');
        const chWrap = document.getElementById('gpSeekChapters');
        const chapters = this._getChapters();
        if (chBtn) chBtn.hidden = !chapters.length;
        if (chWrap && dur > 0 && chWrap.dataset.count !== String(chapters.length)) {
            chWrap.dataset.count = String(chapters.length);
            chWrap.innerHTML = chapters
                .filter(c => c.start > 0 && c.start < dur)
                .map(c => `<span class="gp-seek-chap" style="left:${((c.start / dur) * 100).toFixed(3)}%"></span>`)
                .join('');
        }
        const nextBtn = document.getElementById('gpNextBtn');
        if (nextBtn) {
            const st = (typeof App !== 'undefined' && App.streamsState) || null;
            const tNow = st && typeof App !== 'undefined' ? (App.titleById?.(st.titleId) || App.titleCache?.[st.titleId]) : null;
            const total = (typeof App !== 'undefined' && App.episodeTotal && tNow) ? App.episodeTotal(tNow) : (tNow?.eps || 0);
            const nextEp = (st?.episode || 0) + 1;
            const hasNext = !!(st && tNow && tNow.type !== 'Movie' && total && st.episode < total &&
                !(App.isUpcomingEp && App.isUpcomingEp(tNow, nextEp, App.epDataFor ? App.epDataFor(nextEp) : null)));
            nextBtn.hidden = !hasNext;
        }
        const step = this._seekInterval();
        const rwNum = document.getElementById('gpRwNum');
        const ffNum = document.getElementById('gpFfNum');
        if (rwNum) rwNum.textContent = String(step);
        if (ffNum) ffNum.textContent = String(step);
        const audioBtn = document.getElementById('gpAudioBtn');
        const subsBtn = document.getElementById('gpSubsBtn');
        if (audioBtn && this._trackUI) audioBtn.hidden = !!this._trackUI.audio.hidden;
        if (subsBtn && this._trackUI) subsBtn.hidden = !!this._trackUI.subs.hidden;
    },
    _bindGlassControls(mp) {
        const sig = mp?.requests?.signal;
        if (!sig) return;
        try { this._glassCtrlAbort?.abort(); } catch (_) {}
        const bindCtrl = typeof AbortController === 'function' ? new AbortController() : null;
        this._glassCtrlAbort = bindCtrl;
        const bindSig = bindCtrl ? bindCtrl.signal : sig;
        if (bindCtrl && sig !== bindSig) {
            if (sig.aborted) { bindCtrl.abort(); return; }
            sig.addEventListener?.('abort', () => bindCtrl.abort(), { once: true });
        }
        const live = () => !bindSig.aborted && !sig.aborted;
        const seekWrap = document.getElementById('gpSeekWrap');
        if (seekWrap) {
            const secFromClientX = (clientX) => {
                const r = seekWrap.getBoundingClientRect();
                const ratio = r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
                return ratio * (mp.duration || 0);
            };
            const finishScrub = (clientX) => {
                if (!live() || !this._scrubbing) return;
                const target = secFromClientX(clientX);
                this._scrubbing = false;
                this._scrubSec = null;
                if (mp.duration > 0 && !mp._blockSeekIfUnsupported?.(Math.round(target * 1000), 'adapter')) {
                    if (this._resumeGuardCancel) this._resumeGuardCancel();
                    mp.currentTime = target;
                }
                this._syncGlassControls();
                this._wakeTopBar();
            };
            seekWrap.addEventListener('pointerdown', (ev) => {
                if (!live() || this._locked || !mp.duration) return;
                ev.stopPropagation();
                this._scrubbing = true;
                this._scrubSec = secFromClientX(ev.clientX);
                try { seekWrap.setPointerCapture?.(ev.pointerId); } catch (_) {}
                this._syncGlassControls();
                this._wakeTopBar();
            }, { signal: bindSig });
            seekWrap.addEventListener('pointermove', (ev) => {
                if (!live() || !this._scrubbing) return;
                this._scrubSec = secFromClientX(ev.clientX);
                this._syncGlassControls();
            }, { signal: bindSig });
            seekWrap.addEventListener('pointerup', (ev) => finishScrub(ev.clientX), { signal: bindSig });
            seekWrap.addEventListener('pointercancel', () => { if (!live()) return; this._scrubbing = false; this._scrubSec = null; this._syncGlassControls(); }, { signal: bindSig });
        }

        const ov = document.getElementById('playerOverlay');
        const isControlTarget = (target) => {
            if (!target || typeof target.closest !== 'function') return false;
            return !!target.closest('.gp-movi-top, .gp-bottom, .gp-center, .gp-movi-pop, .gp-src-back, .gp-track-controls, #playerMsg, #gpUnlockBtn, #aniskipBtn, #gaNextCard, #gaDialogBackdrop, .gp-start, button, a, input, select, summary, details');
        };
        const unlockAudioOnTap = () => {
            try {
                if (mp?._resumeRequested || mp?._tapButton?._tapKind === 'audio' || (!mp?.engine?.isMSE?.() && mp?.engine?.isSuspended?.())) {
                    mp._unlockAudioFromGesture?.();
                    if (mp._tapButton?._tapKind === 'audio') mp._tryAutoResumeAudio?.();
                }
            } catch (_) {}
        };
        if (ov && !bindSig.aborted) {
            ov.addEventListener('pointerdown', (ev) => {
                if (!live()) return;
                if (ev?.pointerType && ev.pointerType !== 'mouse') this._lastNonMouseAt = Date.now();
                unlockAudioOnTap();
                if (isControlTarget(ev.target)) {
                    this._lastControlTouchAt = Date.now();
                    this._wakeTopBar();
                }
            }, { capture: true, passive: true, signal: bindSig });
            ov.addEventListener('touchstart', () => {
                if (!live()) return;
                this._lastNonMouseAt = Date.now();
                unlockAudioOnTap();
            }, { capture: true, passive: true, signal: bindSig });
            ov.addEventListener('click', (ev) => {
                if (!live()) return;
                unlockAudioOnTap();
                if (isControlTarget(ev.target)) {
                    this._lastControlTouchAt = Date.now();
                    this._wakeTopBar();
                }
            }, { capture: true, passive: true, signal: bindSig });
        }

        const gest = document.getElementById('gpGestureLayer');
        if (gest) {
            let tapTimer = null, tapCount = 0, tapSide = '', tapBaseTimer = null;
            let downX = 0, downY = 0, downAt = 0, downPointerId = null, mode = '', startVol = 1, holdTimer = null, savedRate = null, lastSeekSec = 0;
            const clearAccum = () => { tapCount = 0; tapSide = ''; clearTimeout(tapBaseTimer); tapBaseTimer = null; };
            const clearHold = () => {
                clearTimeout(holdTimer); holdTimer = null;
                if (savedRate != null) {
                    try { mp.playbackRate = savedRate; } catch (_) {}
                    savedRate = null;
                    this._syncGlassControls();
                }
            };
            bindSig.addEventListener?.('abort', () => {
                clearTimeout(tapTimer); tapTimer = null;
                clearAccum();
                clearHold();
            }, { once: true });
            gest.addEventListener('pointerdown', (ev) => {
                if (!live()) return;
                if (ev.isPrimary === false) return;
                if (ev.button && ev.button !== 0) return;
                if (ev?.pointerType && ev.pointerType !== 'mouse') this._lastNonMouseAt = Date.now();
                if (isControlTarget(ev.target)) return;
                if (Date.now() - (this._lastControlTouchAt || 0) < 350) return;
                if (this._sourcesOpen || this._episodesOpen || this._chaptersOpen || this._toolsOpen || this._trackUI?.kind || document.getElementById('gaDialogBackdrop')) return;
                downX = ev.clientX; downY = ev.clientY; downAt = Date.now();
                downPointerId = ev.pointerId ?? null;
                mode = '';
                startVol = Number(mp.volume ?? 1);
                if (!this._locked && !mp.paused) {
                    holdTimer = setTimeout(() => {
                        if (!live() || mode || this._locked || mp.paused) return;
                        mode = 'hold2x';
                        savedRate = Number(mp.playbackRate) || 1;
                        try { mp.playbackRate = 2; } catch (_) {}
                        this._syncGlassControls();
                        if (typeof PlayerPlus !== 'undefined') PlayerPlus.showHud('2x Speed ⏩');
                    }, 450);
                }
            }, { signal: bindSig });
            gest.addEventListener('pointermove', (ev) => {
                if (!live() || !downAt) return;
                if (downPointerId != null && ev.pointerId != null && ev.pointerId !== downPointerId) return;
                const dx = ev.clientX - downX, dy = ev.clientY - downY;
                if (!mode && (Math.abs(dx) > 22 || Math.abs(dy) > 22)) {
                    clearTimeout(holdTimer); holdTimer = null;
                    if (this._locked) return;
                    const rect = gest.getBoundingClientRect();
                    if (this._settings().swipeToSeek !== false && Math.abs(dx) > Math.abs(dy) * 1.25 && Math.abs(dx) > 24) {
                        if (mp._isSeekBlocked?.()) {
                            mode = 'blocked';
                            mp._blockSeekIfUnsupported?.(Math.round((mp.currentTime || 0) * 1000), 'adapter');
                        } else {
                            mode = 'seek';
                            this._swiping = true;
                            lastSeekSec = mp.currentTime || 0;
                        }
                    } else if (Math.abs(dy) > Math.abs(dx) * 1.25 && downX > rect.left + rect.width * 0.55) {
                        mode = 'vol';
                        this._swiping = true;
                    }
                }
                if (mode === 'seek' && mp.duration > 0) {
                    const rect = gest.getBoundingClientRect();
                    const deltaSec = (dx / Math.max(240, rect.width)) * Math.min(180, mp.duration * 0.25);
                    lastSeekSec = Math.max(0, Math.min(mp.duration, (mp.currentTime || 0) + deltaSec));
                    if (typeof PlayerPlus !== 'undefined') PlayerPlus.showHud(`${deltaSec >= 0 ? '+' : ''}${Math.round(deltaSec)}s (${this._formatClock(lastSeekSec)})`, deltaSec < 0 ? 'left' : 'right');
                } else if (mode === 'vol') {
                    const nv = Math.max(0, Math.min(1, startVol - dy / 180));
                    try { mp.volume = nv; } catch (_) {}
                    if (typeof PlayerPlus !== 'undefined') PlayerPlus.showHud(`Volume ${Math.round(nv * 100)}%`);
                }
            }, { signal: bindSig });
            gest.addEventListener('pointerup', (ev) => {
                if (!live()) return;
                if (downPointerId != null && ev.pointerId != null && ev.pointerId !== downPointerId) return;
                if (ev?.pointerType && ev.pointerType !== 'mouse') this._lastNonMouseAt = Date.now();
                const wasMode = mode;
                clearHold();
                this._swiping = false;
                if (!downAt) return;
                downAt = 0; downPointerId = null; mode = '';
                if (isControlTarget(ev.target) || Date.now() - (this._lastControlTouchAt || 0) < 350) return;
                if (wasMode === 'seek') {
                    if (!mp._blockSeekIfUnsupported?.(Math.round(lastSeekSec * 1000), 'adapter')) {
                        if (this._resumeGuardCancel) this._resumeGuardCancel();
                        mp.currentTime = lastSeekSec;
                    }
                    this._wakeTopBar();
                    return;
                }
                if (wasMode === 'vol' || wasMode === 'hold2x' || wasMode === 'blocked') {
                    this._wakeTopBar();
                    return;
                }
                if (document.getElementById('gaDialogBackdrop')) return;
                if (this._sourcesOpen) { this.closeSources(); return; }
                if (this._episodesOpen) { this.closeEpisodes(); return; }
                if (this._chaptersOpen) { this._closeChapters(); return; }
                if (this._toolsOpen) { this._closeToolsSheet(); return; }
                if (this._locked) {
                    const curOv = document.getElementById('playerOverlay');
                    if (curOv?.classList.contains('gp-lock-idle')) this._wakeTopBar(false, 'show:tap');
                    else { curOv?.classList.add('gp-lock-idle'); clearTimeout(this._idleTimer); this._idleTimer = null; }
                    return;
                }
                const rect = gest.getBoundingClientRect();
                const side = ev.clientX < rect.left + rect.width * 0.35 ? 'left' : (ev.clientX > rect.left + rect.width * 0.65 ? 'right' : 'mid');
                const allowDbl = this._settings().doubleTapSeek !== false;
                if (allowDbl && side !== 'mid' && tapSide === side && tapCount >= 1) {
                    clearTimeout(tapTimer); tapTimer = null;
                    tapCount++;
                    clearTimeout(tapBaseTimer);
                    tapBaseTimer = setTimeout(clearAccum, 650);
                    const step = this._seekInterval();
                    const dir = side === 'left' ? -1 : 1;
                    if (mp._isSeekBlocked?.()) {
                        mp._blockSeekIfUnsupported?.(Math.round(((mp.currentTime || 0) + dir * step) * 1000), 'adapter');
                        clearAccum();
                        return;
                    }
                    this.seekBy(dir * step, { silentHud: true });
                    if (this._controlsShowing()) this._spinSeek(dir);
                    if (typeof PlayerPlus !== 'undefined') PlayerPlus.showHud(dir < 0 ? `⟲ -${tapCount * step}s` : `+${tapCount * step}s ⟳`, side);
                    return;
                }
                clearAccum();
                if (allowDbl && side !== 'mid') {
                    tapSide = side; tapCount = 1;
                    tapBaseTimer = setTimeout(clearAccum, 650);
                    clearTimeout(tapTimer);
                    tapTimer = setTimeout(() => {
                        tapTimer = null;
                        if (live() && tapCount === 1) this._toggleHudVisibility('tap');
                        clearAccum();
                    }, 220);
                } else {
                    this._toggleHudVisibility('tap');
                }
            }, { signal: bindSig });
            gest.addEventListener('pointercancel', () => { if (!live()) return; downAt = 0; downPointerId = null; mode = ''; this._swiping = false; clearHold(); clearAccum(); }, { signal: bindSig });
        }
        this._bindViewportListeners(mp);
        this._bindPiPListeners(mp);
        this._syncViewportLayout();
    },

    _toggleHudVisibility(src = 'tap') {
        const ov = document.getElementById('playerOverlay');
        if (!ov) return;
        const now = Date.now();
        if (src === 'tap' && now - (this._lastTapToggleAt || 0) < 350) return;
        if (src === 'tap') this._lastTapToggleAt = now;
        this._lastHudToggleAt = now;
        if (ov.classList.contains('gp-controls-idle')) {
            this._wakeTopBar(false, 'show:tap');
        } else if (this._controlsShouldStayVisible()) {
            this._wakeTopBar(false, 'pinned');
        } else {
            ov.classList.add('gp-controls-idle');
            ov.querySelector('.gp-movi-top')?.classList.add('gp-idle');
            clearTimeout(this._idleTimer);
            this._idleTimer = null;
            this._traceHud('hide:tap', src);
        }
    },

    /* One-time hint: Safari cannot hide its own toolbar for a
       website; an installed Home Screen app has no toolbar at all. */
    _maybeShowIosHint() {
        let seen = false;
        try { seen = localStorage.getItem('ganime_ios_fs_hint_v1') === '1'; } catch (e) {}
        if (seen) return;
        const gen = this._gen;
        setTimeout(() => {
            if (!this._genLive(gen) || document.getElementById('gpLibError') || !document.getElementById('playerMsg') || !this.currentUrl) return;
            this._showMsg('<b>Want true fullscreen on iPhone?</b><br>Safari does not let websites hide its toolbar. '
                + 'Tap <b>Share → Add to Home Screen</b>, then open GAnime from that icon.<br>'
                + '<button class="btn-primary" onclick="Player._dismissIosHint()">Got it</button>');
        }, 1600);
    },

    _dismissIosHint() {
        try { localStorage.setItem('ganime_ios_fs_hint_v1', '1'); } catch (e) {}
        this._hideMsg();
    },

});
