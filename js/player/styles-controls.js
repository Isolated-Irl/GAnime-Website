// Player feature module — loaded in index.html order.
Object.assign(Player, {
    ensureStyles() {
        if (document.getElementById('ganimeMoviStyles')) return;
        const st = document.createElement('style');
        st.id = 'ganimeMoviStyles';
        st.textContent = `
            #playerOverlay { overscroll-behavior: none !important; overscroll-behavior-x: none !important; touch-action: none; }
            #moviContainer { position: absolute; inset: 0; background: #000; overscroll-behavior: none !important; overscroll-behavior-x: none !important; touch-action: none; }
            #moviContainer ganime-libmedia { width: 100%; height: 100%; display: block; background: #000; touch-action: manipulation; }
            /* Top overlay: bare logos ONLY. No background, no border,
               no circle, no text label — per the locked UI. */
            .gp-movi-top { position: absolute; top: 0; left: 0; right: 0; z-index: 60;
                display: flex; justify-content: flex-end; align-items: center; gap: 18px; padding: 14px 18px;
                pointer-events: none; opacity: 1; transition: opacity 0.28s cubic-bezier(0.4, 0, 0.2, 1); }
            .gp-movi-top.gp-idle { opacity: 0; pointer-events: none; }
            .gp-movi-top.gp-idle button { pointer-events: none; }
            .gp-movi-top button { pointer-events: auto; background: transparent; border: none;
                box-shadow: none; color: #fff; cursor: pointer;
                display: flex; align-items: center; justify-content: center;
                padding: 4px; opacity: 0.9; transition: opacity 0.15s ease, transform 0.15s ease; }
            .gp-movi-top button:hover { opacity: 1; transform: scale(1.08); }
            /* SVG icons need their own shadow: text-shadow does not
               apply to SVG strokes, so use drop-shadow to stay visible
               on bright video scenes. */
            .gp-movi-top button svg { filter: drop-shadow(0 2px 8px rgba(0,0,0,0.9)); display: block; }
            .gp-movi-top.gp-idle ~ #aniskipBtn { opacity: 0; pointer-events: none; }
            #aniskipBtn { transition: opacity 0.28s; }
            .gp-movi-top button { min-height: 44px; min-width: 44px; }
            @media (max-width: 590px) {
                #playerOverlay .gp-movi-top { gap: 2px; flex-wrap: nowrap; padding: 8px 6px; }
                #playerOverlay .gp-movi-top button { min-width: 36px; min-height: 36px; padding: 4px; }
            }
            @media (max-height: 460px) {
                #playerOverlay .gp-movi-top { padding: 6px 12px; gap: 10px; }
                #playerOverlay .gp-movi-top button { min-width: 38px; min-height: 38px; }
            }
            /* Prevent Libmedia bottom bar overflow on portrait phones & compact landscape */
            @media (max-width: 720px) {
                #moviContainer .avplayer-ui-control {
                    gap: 0 !important; padding: 0 2px !important; overflow-x: auto !important; scrollbar-width: none;
                }
                #moviContainer .avplayer-ui-control::-webkit-scrollbar { display: none; }
                #moviContainer .avplayer-ui-control-item { min-width: 28px !important; width: auto !important; padding: 0 2px !important; }
                #moviContainer .avplayer-ui-control-timer { font-size: 11px !important; white-space: nowrap; width: auto !important; }
                #moviContainer .avplayer-ui-footer-left,
                #moviContainer .avplayer-ui-footer-right { gap: 1px !important; }
            }
            @media (max-width: 480px) {
                #moviContainer .avplayer-ui-control-item:has(> .avplayer-ui-control-loop),
                #moviContainer .avplayer-ui-control-item:has(> .avplayer-ui-control-pip),
                #moviContainer .avplayer-ui-control-loop,
                #moviContainer .avplayer-ui-control-pip { display: none !important; }
                #moviContainer .avplayer-ui-control-item { min-width: 24px !important; width: auto !important; padding: 0 2px !important; }
                #moviContainer .avplayer-ui-control-play,
                #moviContainer .avplayer-ui-control-volume,
                #moviContainer .avplayer-ui-control-settings,
                #moviContainer .avplayer-ui-control-fullscreen { width: 26px !important; }
                #moviContainer .avplayer-ui-control-timer { padding: 0 4px !important; font-size: 10px !important; letter-spacing: -0.2px; }
                #moviContainer .avplayer-ui-time-label { width: auto !important; min-width: 0 !important; padding: 0 !important; margin: 0 !important; }
                #moviContainer .avplayer-ui-time-div { margin: 0 2px !important; width: auto !important; padding: 0 !important; }
                #moviContainer .avplayer-ui-control-video-track-value,
                #moviContainer .avplayer-ui-control-audio-track-value,
                #moviContainer .avplayer-ui-control-subtitle-track-value,
                #moviContainer .avplayer-ui-control-play-rate-value { font-size: 10.5px !important; padding: 0 3px !important; }
            }
            ganime-libmedia .gp-start {
                position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
                padding: 15px 28px; border: 0; border-radius: 28px; z-index: 90;
                background: #f5f5f5; color: #141414; white-space: nowrap;
                font: 700 16px system-ui; touch-action: manipulation; cursor: pointer;
            }
            ganime-libmedia.gp-seeking-frame video,
            ganime-libmedia.gp-seeking-frame canvas {
                opacity: 0 !important;
            }
            #playerOverlay.gp-buffering:not(.gp-noload):not(:has(#playerMsg.gp-failure)) ganime-libmedia::after {
                content: 'Buffering…'; position: absolute; bottom: 20%; left: 50%;
                transform: translateX(-50%); padding: 6px 12px; border-radius: 16px;
                background: #101014db; color: white; pointer-events: none;
            }
            /* Last-resort fullscreen (no native element fullscreen and
               no video fullscreen API — e.g. an exotic iOS browser):
               at least stack the already-fixed overlay above all else. */
            #playerOverlay.gp-pseudo-fs { z-index: 9999 !important; }
            /* Episode/Source triggers: MOVED 2026-10-25 at Isolated's order.
               They used to be dark-glass pills above movi's bottom bar.
               Now they are bare icons in the top cluster, same style as
               redirect/back (no background, no circle, no visible text).
               Order left to right: Episodes, Sources, Redirect, Back.
               Redirect stays immediately left of Back, as before. */
            /* AniSkip: dark-glass movi theme, NOT the old white pill. */
            #aniskipBtn { position: absolute; bottom: 92px; right: 20px; z-index: 60;
                background: rgba(14,14,19,0.78); color: #fff; border: 1px solid rgba(255,255,255,0.18);
                font-weight: 800; padding: 10px 18px; border-radius: 10px; cursor: pointer;
                font-size: 13px; box-shadow: 0 6px 20px rgba(0,0,0,0.55);
                backdrop-filter: blur(12px); display: none; }
            #playerMsg { position: absolute; left: 50%; transform: translateX(-50%); bottom: 150px; z-index: 61;
                max-width: 92vw; background: rgba(14,14,19,0.92); border: 1px solid rgba(255,255,255,0.16);
                border-radius: 14px; padding: 14px 16px; color: #fff; font-size: 13px; line-height: 1.5;
                box-shadow: 0 18px 50px rgba(0,0,0,0.6); }
            #playerOverlay #playerMsg.gp-failure {
                animation: none; top: 50%; bottom: auto; transform: translate(-50%, -50%);
                max-height: min(76vh, 320px); overflow-y: auto; width: min(92vw, 480px); z-index: 100;
                touch-action: pan-y; overscroll-behavior: contain;
            }
            #playerMsg.hidden { display: none; }
            #playerMsg .btn-primary, #playerMsg .btn-secondary { margin: 8px 6px 0 0; }
            /* Episode + Source popups: dark-glass overlays above movi. */
            .gp-movi-pop { position: absolute; left: 50%; transform: translateX(-50%); bottom: 110px; z-index: 70;
                width: 360px; max-width: 92vw; max-height: 62vh; overflow-y: auto;
                background: rgba(18,19,24,0.97); border: 1px solid rgba(255,255,255,0.14);
                border-radius: 14px; padding: 12px; display: none; box-shadow: 0 18px 50px rgba(0,0,0,0.6); }
            .gp-movi-pop.open { display: block; }
            .gp-movi-head { display: flex; align-items: center; justify-content: space-between;
                margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.12); }
            .gp-movi-title { font-size: 13.5px; font-weight: 800; color: #fff; }
            .gp-movi-close { background: rgba(255,255,255,0.1); border: none; color: #fff; width: 26px; height: 26px;
                border-radius: 50%; cursor: pointer; font-size: 12px; font-weight: 800; }
            .gp-movi-row { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
                background: transparent; border: 1px solid transparent; color: #fff;
                padding: 8px 10px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer; }
            .gp-movi-row:hover { background: rgba(255,255,255,0.08); }
            .gp-movi-row.active { border-color: var(--accent); background: rgba(255,255,255,0.06); }
            .gp-movi-row .gp-tag { margin-left: auto; font-size: 11px; color: #4ade80; font-weight: 700; white-space: nowrap; }
            .gp-movi-chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
            .gp-movi-chip { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #fff;
                font-size: 11.5px; font-weight: 700; padding: 5px 10px; border-radius: 8px; cursor: pointer; }
            .gp-movi-chip.active { background: var(--accent); color: var(--on-accent, #101418); border-color: var(--accent); }
            .gp-movi-sec { font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: #9a9aa5; margin: 8px 2px 6px; }
            .gp-movi-note { font-size: 12px; line-height: 1.5; color: #b7b7c2; padding: 8px 10px; }
            .gp-movi-note b { color: #fff; }
            .gp-src-back { position: absolute; inset: 0; z-index: 70; background: rgba(0,0,0,0.5); display: none; align-items: center; justify-content: center; }
            .gp-src-back.open { display: flex; }
            .gp-src { width: min(620px, 94vw); max-height: 82vh; display: flex; flex-direction: column; background: rgba(18,30,30,0.98);
                border: 1px solid rgba(255,255,255,0.12); border-radius: 22px; padding: 16px; box-shadow: 0 24px 70px rgba(0,0,0,0.65); }
            .gp-src-head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
            .gp-src-title { font-size: 20px; font-weight: 800; flex: 1; color: #fff; }
            .gp-src-btn { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.12); color: #fff; font-weight: 700; font-size: 13px; padding: 8px 14px; border-radius: 12px; cursor: pointer; }
            .gp-src-btn:hover { background: rgba(255,255,255,0.16); }
            .gp-src-chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 10px; flex-shrink: 0; }
            .gp-src-chip { white-space: nowrap; background: rgba(255,255,255,0.07); border: 1.5px solid transparent; color: #e8eeee; font-weight: 700; font-size: 13px; padding: 9px 16px; border-radius: 999px; cursor: pointer; }
            .gp-src-chip.active { border-color: var(--accent); background: rgba(255,255,255,0.16); }
            .gp-src-list { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
            .gp-src-card { text-align: left; background: rgba(255,255,255,0.05); border: 1.5px solid transparent; border-radius: 16px; padding: 12px 14px; color: #fff; cursor: pointer; }
            .gp-src-card:hover { background: rgba(255,255,255,0.1); }
            .gp-src-card.current { border-color: var(--accent); }
            .gp-src-name { font-weight: 800; font-size: 15px; white-space: pre-line; }
            .gp-src-desc { font-size: 12px; color: #c7d0d0; white-space: pre-line; margin-top: 4px; line-height: 1.45; word-break: break-word; }
            .gp-src-addon { font-size: 11px; color: #8fa6a6; margin-top: 6px; }
            .gp-src-badge { display: inline-block; font-size: 11px; font-weight: 800; margin-top: 6px; }
            .gp-src-badge.ok { color: #4ade80; }
            .gp-src-badge.warn { color: #fbbf24; }
            .gp-src-empty { color: #9fb0b0; font-size: 13px; padding: 14px 6px; }

            /* ===== 2026-10-26: one shared panel language, movi-themed ===== */
            #playerOverlay { --gp-bg: rgba(18,19,24,0.97); --gp-border: rgba(255,255,255,0.14); --gp-radius: 14px;
                --gp-shadow: 0 18px 50px rgba(0,0,0,0.6); --gp-dur: 0.22s; --gp-ease: cubic-bezier(0.4, 0, 0.2, 1);
                --gp-accent: var(--accent, #fff); --gp-on-accent: var(--on-accent, #101418);
                --gp-muted: #9a9aa5; --gp-hover: rgba(255,255,255,0.08); }
            .gp-movi-pop, .gp-src { background: var(--gp-bg); border: 1px solid var(--gp-border); border-radius: var(--gp-radius);
                box-shadow: var(--gp-shadow); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
            /* Open / close = fade + small lift, never display:none snapping. */
            .gp-movi-pop { display: block; visibility: hidden; opacity: 0; pointer-events: none;
                transform: translateX(-50%) translateY(10px) scale(0.98); transform-origin: 50% 100%;
                transition: opacity var(--gp-dur) var(--gp-ease), transform var(--gp-dur) var(--gp-ease), visibility 0s linear var(--gp-dur); }
            .gp-movi-pop.open { visibility: visible; opacity: 1; pointer-events: auto;
                transform: translateX(-50%) translateY(0) scale(1); transition-delay: 0s; }
            .gp-src-back { display: flex; visibility: hidden; opacity: 0; pointer-events: none; background: rgba(0,0,0,0.42);
                transition: opacity var(--gp-dur) var(--gp-ease), visibility 0s linear var(--gp-dur); }
            .gp-src-back.open { visibility: visible; opacity: 1; pointer-events: auto; transition-delay: 0s; }
            .gp-src { width: min(520px, 94vw); max-height: 78vh; padding: 12px;
                transform: translateY(12px) scale(0.98); transition: transform var(--gp-dur) var(--gp-ease); }
            .gp-src-back.open .gp-src { transform: none; }
            .gp-src-head { margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.12); }
            .gp-src-title { font-size: 13.5px; font-weight: 800; }
            .gp-src-btn { background: rgba(255,255,255,0.1); border: none; border-radius: 9px; font-size: 12px; padding: 6px 12px; }
            .gp-src-btn:hover { background: rgba(255,255,255,0.18); }
            .gp-src-chips { gap: 6px; flex-wrap: wrap; overflow: visible; padding-bottom: 10px; }
            .gp-src-chip { font-size: 11.5px; padding: 5px 10px; border-radius: 8px; background: rgba(255,255,255,0.08);
                border: 1px solid rgba(255,255,255,0.15); color: #fff; }
            .gp-src-chip.active, .gp-movi-chip.active { background: var(--gp-accent); color: var(--gp-on-accent); border-color: var(--gp-accent); }
            .gp-src-list { gap: 4px; }
            .gp-src-card { background: transparent; border: 1px solid transparent; border-radius: 9px; padding: 8px 10px; }
            .gp-src-card:hover { background: var(--gp-hover); }
            .gp-src-card.current, .gp-movi-row.active { border-color: var(--gp-accent); background: rgba(255,255,255,0.06); }
            .gp-src-name { font-size: 13px; font-weight: 700; }
            .gp-src-desc, .gp-src-addon, .gp-src-empty { color: var(--gp-muted); }
            .gp-src-desc { font-size: 11.5px; }
            .gp-movi-sec { color: var(--gp-muted); }
            #aniskipBtn { background: var(--gp-bg); border-color: var(--gp-border); box-shadow: var(--gp-shadow);
                border-radius: calc(var(--gp-radius) - 4px); animation: gpPopFade var(--gp-dur) var(--gp-ease); }
            #playerMsg { background: var(--gp-bg); border-color: var(--gp-border); box-shadow: var(--gp-shadow);
                border-radius: var(--gp-radius); }
            #playerMsg:not(.hidden) { animation: gpPopFadeMsg var(--gp-dur) var(--gp-ease); }
            @keyframes gpPopFade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
            @keyframes gpPopFadeMsg { from { opacity: 0; transform: translateX(-50%) translateY(6px); } to { opacity: 1; transform: translateX(-50%); } }
            @media (prefers-reduced-motion: reduce) {
                .gp-movi-pop, .gp-src-back, .gp-src { transition: none !important; }
                #aniskipBtn, #playerMsg:not(.hidden) { animation: none !important; }
            }

            /* ===== iOS pseudo fullscreen ===== */
            #playerOverlay.gp-pseudo-fs { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
                width: 100% !important; height: 100vh !important; height: -webkit-fill-available !important; height: 100dvh !important; z-index: 9999 !important; }
            html.gp-pfs-lock, html.gp-pfs-lock body { overflow: hidden !important; overscroll-behavior: none !important; }
            .gp-movi-top { padding-top: calc(14px + env(safe-area-inset-top, 0px)); padding-right: calc(18px + env(safe-area-inset-right, 0px)); }
            #aniskipBtn { right: calc(20px + env(safe-area-inset-right, 0px)); }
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

    /* Idle-hide for the top cluster (Fix 1, 2026-10-25 final).
       Fades after 2.8s idle while playing only; never hides while
       paused or while a popup is open. The popup check happens at
       TIMER-FIRE time, not just when the timer is set, so a popup
       opened mid-countdown suppresses the hide. Wake on mouse,
       touch (pointerdown) and key (key handler calls this). */
    _wakeTopBar() {
        const top = document.querySelector('#playerOverlay .gp-movi-top');
        if (!top) return;
        top.classList.remove('gp-idle');
        clearTimeout(this._idleTimer);
        if (this._sourcesOpen || this._episodesOpen) return;
        this._idleTimer = setTimeout(() => {
            if (this._sourcesOpen || this._episodesOpen) return;
            /* BUGFIX 2026-10-25 (live, Isolated's photo): the old code
               just returned here if movi was paused/loading, and the
               timer was dead forever — nothing re-armed it when play
               actually started, so the top bar stuck while movi's own
               bar faded. Now: re-arm instead of giving up. */
            if (this.movi && this.movi.paused) { this._wakeTopBar(); return; }
            top.classList.add('gp-idle');
        }, 3000);
    },

    /* Seek interval (2026-10-25): Settings → Playback → Seek Interval,
       seconds. Read fresh each time so a settings change applies on
       the next open without a code change. Default 5. */
    _seekInterval() {
        const v = Math.round(Number(this._settings().seekInterval) || 5);
        return Math.max(1, Math.min(60, v));
    },

    /* Centre-cluster icons (2026-10-26, iOS fix): inline SVG, never
       text glyphs — iOS renders ↩ ↪ ⏸ as blue emoji, breaking the
       movi monochrome theme. Bare strokes, currentColor, same
       drop-shadow treatment as the top icons. */
    _svgSeekBack() {
        return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>';
    },
    _svgSeekFwd() {
        return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10"></path></svg>';
    },
    _svgPlay() {
        return '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" stroke="none"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
    },
    _svgPause() {
        return '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';
    },
    _svgExpand() {
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M21 8V5a2 2 0 0 0-2-2h-3"></path><path d="M3 16v3a2 2 0 0 0 2 2h3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path></svg>';
    },
    _svgCompress() {
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"></path><path d="M21 8h-3a2 2 0 0 1-2-2V3"></path><path d="M3 16h3a2 2 0 0 1 2 2v3"></path><path d="M16 21v-3a2 2 0 0 1 2-2h3"></path></svg>';
    },


    /* ---------- iOS fullscreen (2026-10-26) ----------
       iOS browsers (all WKWebView) do NOT support element
       fullscreen: overlay.requestFullscreen is undefined and
       webkitRequestFullscreen on a div does nothing — so our
       auto-fullscreen and movi's own fullscreen button both fail
       silently there. The one path Apple allows is the VIDEO
       element's webkitEnterFullscreen (true native fullscreen,
       with Apple's own controls while active). movi's shadowRoot
       is reachable (same pattern as setAspect), so the video
       element can be found. This must run inside a tap (Apple
       requires a user gesture), which is why it lives on our own
       top-row button — auto-fullscreen on open cannot be
       gesture-synced with a video element created later. */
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
    _toggleVideoFullscreen() {
        const overlay = document.getElementById('playerOverlay');
        const video = this._moviVideo();
        if (video && video.webkitEnterFullscreen) {
            try {
                if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) video.webkitExitFullscreen();
                else video.webkitEnterFullscreen();
                return true;
            } catch (e) { /* Fall through to CSS fullscreen. */ }
        }
        /* Canvas output or unavailable native fullscreen: use
           pseudo fullscreen, which also locks page scroll. */
        if (overlay) this._setPseudoFs(!overlay.classList.contains('gp-pseudo-fs'));
        return true;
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

    /* "Pseudo" fullscreen: the overlay fills the whole visible
       viewport and the page behind cannot scroll. This is the most
       a website can do on iPhone Safari, which has no Fullscreen
       API for a div or a canvas (movi renders to a canvas). */
    _setPseudoFs(on) {
        const overlay = document.getElementById('playerOverlay');
        if (overlay) overlay.classList.toggle('gp-pseudo-fs', !!on);
        try { document.documentElement.classList.toggle('gp-pfs-lock', !!on); } catch (e) {}
        const btn = document.getElementById('gpFsBtn');
        if (btn) btn.innerHTML = on ? this._svgCompress() : this._svgExpand();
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
