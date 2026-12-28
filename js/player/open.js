// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async open(url, label, streamObj) {
        if (!url || !/^https?:\/\//i.test(url)) return;
        const gen = this._claimGen();
        this._jumpSeq = (this._jumpSeq || 0) + 1;
        this._scrollY = window.scrollY;
        this.currentUrl = url;
        this.currentLabel = label || 'Stream';
        const overlay = document.getElementById('playerOverlay');
        if (!overlay) return;
        /* Layout Phase 4: returning to the app (tab switch, app
           switch) while the player is open can leave the fixed
           layers misplaced the same way a close can — run the
           same reset. Registered once; the currentUrl guard
           makes it a no-op once the player is closed. */
        if (!this._visHandler) {
            this._visHandler = () => { if (!document.hidden && this.currentUrl) this._restoreLayout(); };
            document.addEventListener('visibilitychange', this._visHandler);
        }
        const settings = this._settings();

        /* Sync auto-fullscreen FIRST, before any await, while the
           click gesture from App.playStreamAt is still alive. */
        overlay.classList.remove('hidden');
        overlay.classList.toggle('gp-noload', settings.loadingOverlay === false);
        this._sourcesOpen = false;
        this._episodesOpen = false;
        clearInterval(this._srcPoll);
        if (settings.autoFullscreen !== false && !document.fullscreenElement && !document.webkitFullscreenElement) {
            try {
                const fp = overlay.requestFullscreen ? overlay.requestFullscreen() : (overlay.webkitRequestFullscreen ? overlay.webkitRequestFullscreen() : null);
                if (fp && fp.catch) fp.catch(() => {});
            } catch (e) {}
            if (!this._nativeFsAvailable(overlay)) {
                /* iPhone: no element fullscreen exists at all. */
                this._setPseudoFs(true);
            } else if (this._isIOS()) {
                /* iPad: the API exists but may silently refuse. */
                setTimeout(() => {
                    if (!document.fullscreenElement && !document.webkitFullscreenElement && this._genLive(gen) && this.currentUrl === url) this._setPseudoFs(true);
                }, 450);
            }
            if (this._isIOS() && !this._isStandalone()) this._maybeShowIosHint();
        }

        this.ensureStyles();
        const _iv = this._seekInterval();
        const st = (typeof App !== 'undefined' && App.streamsState) || {};
        const t = st.titleId && typeof App !== 'undefined' ? App.titleById(st.titleId) : null;
        const ep = st.episode || 0;
        const nameLines = ((streamObj && streamObj.name) || '').split('\n');
        const addonName = (nameLines[0] || '').trim();
        const quality = (nameLines[1] || '').trim() || ((/(2160|1440|1080|720|480)p/i.exec(url) || [])[0] || '');
        const subParts = [];
        if (quality) subParts.push(quality);
        if (addonName) subParts.push(addonName);
        if (t && t.type !== 'Movie' && ep) subParts.push('S1 · E' + ep);

        /* Fullscreen button: ONLY when element fullscreen is
           unavailable (iOS WKWebView) — elsewhere movi's own
           fullscreen button works, so the row stays at 4 icons.
           Placed leftmost so the existing Episodes → Sources →
           External → Back order (and External-left-of-Back) is
           untouched. It fades with the row via gp-idle, like the
           other top buttons. */
        const showFsBtn = !this._nativeFsAvailable(overlay);
        overlay.innerHTML = `
            <div id="moviContainer"></div>
            <div class="gp-movi-top">
                ${showFsBtn ? `<button id="gpFsBtn" title="Fullscreen">${overlay.classList.contains('gp-pseudo-fs') ? this._svgCompress() : this._svgExpand()}</button>` : ''}
                <button id="gpMoviEpBtn" title="Episodes (E)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><circle cx="4" cy="6" r="1.5" fill="currentColor"></circle><circle cx="4" cy="12" r="1.5" fill="currentColor"></circle><circle cx="4" cy="18" r="1.5" fill="currentColor"></circle></svg></button>
                <button id="gpMoviSrcBtn" title="Sources (S)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>
                <button id="gpExt" title="Open in MPV / VLC (.m3u)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></button>
                <button id="gpBack" title="Back"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>
            </div>
            <div id="gpSeekCenter">
                <button id="gpSeekBack" title="Back">${this._svgSeekBack()}<span>${_iv}s</span></button>
                <button id="gpSeekPlay" class="gp-seek-play" title="Play / Pause">${this._svgPause()}</button>
                <button id="gpSeekFwd" title="Forward"><span>${_iv}s</span>${this._svgSeekFwd()}</button>
            </div>
            <button id="aniskipBtn"></button>
            <div id="playerMsg" class="player-msg hidden"></div>
            <div class="gp-movi-pop" id="gpMoviEp"></div>
            <div class="gp-src-back" id="gpSrcBack"></div>`;
        if (document.getElementById('gpFsBtn')) document.getElementById('gpFsBtn').addEventListener('click', () => { this._toggleVideoFullscreen(); this._wakeTopBar(); });
        if (document.getElementById('gpBack')) document.getElementById('gpBack').addEventListener('click', () => this.close());
        if (document.getElementById('gpExt')) document.getElementById('gpExt').addEventListener('click', () => this.openInM3U());
        if (document.getElementById('gpMoviEpBtn')) document.getElementById('gpMoviEpBtn').addEventListener('click', () => this.toggleEpisodes());
        if (document.getElementById('gpMoviSrcBtn')) document.getElementById('gpMoviSrcBtn').addEventListener('click', () => this.toggleSources());
        if (document.getElementById('gpSeekBack')) document.getElementById('gpSeekBack').addEventListener('click', () => { this.seekBy(-this._seekInterval()); this._wakeTopBar(); });
        if (document.getElementById('gpSeekFwd')) document.getElementById('gpSeekFwd').addEventListener('click', () => { this.seekBy(this._seekInterval()); this._wakeTopBar(); });
        if (document.getElementById('gpSeekPlay')) document.getElementById('gpSeekPlay').addEventListener('click', () => { this.togglePlay(); this._wakeTopBar(); });
        if (typeof PlayerPlus !== 'undefined') {
            PlayerPlus.attachOverlayControls();
            PlayerPlus.updateMediaSession(t, ep);
        }

        if (this._keyHandler) document.removeEventListener('keydown', this._keyHandler);
        this._keyHandler = (ev) => {
            const ov = document.getElementById('playerOverlay');
            if (!ov || ov.classList.contains('hidden')) return;
            if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
            this._wakeTopBar();
            const k = ev.key;
            if (k === 'Escape') {
                if (this._sourcesOpen) { ev.preventDefault(); this.closeSources(); }
                else if (this._episodesOpen) { ev.preventDefault(); this.closeEpisodes(); }
                else if (!document.fullscreenElement) { ev.preventDefault(); this.close(); }
            } else if (k === ' ' || k === 'k' || k === 'K') { ev.preventDefault(); this.togglePlay();
            } else if (k === 'ArrowLeft') { ev.preventDefault(); this.seekBy(-this._seekInterval());
            } else if (k === 'ArrowRight') { ev.preventDefault(); this.seekBy(this._seekInterval());
            } else if (k === 'ArrowUp') { ev.preventDefault(); this.adjustVolume(0.1);
            } else if (k === 'ArrowDown') { ev.preventDefault(); this.adjustVolume(-0.1);
            } else if (k === 'f' || k === 'F') { ev.preventDefault(); this.toggleFullscreen();
            } else if (k === 'm' || k === 'M') { ev.preventDefault(); this.toggleMute();
            } else if (k === 'c' || k === 'C') { ev.preventDefault(); this.cycleSubtitle();
            } else if (k === 'n' || k === 'N') { ev.preventDefault(); this.nextEpisode();
            } else if (k === 'e' || k === 'E') { ev.preventDefault(); this.toggleEpisodes();
            } else if (k === 's' || k === 'S') { ev.preventDefault(); this.toggleSources(); }
        };
        document.addEventListener('keydown', this._keyHandler);

        this.destroyInstance();
        /* Move/wheel listeners live on the overlay element itself and
           are removed only in close(), NOT in destroyInstance(), so
           adding them here (after destroy) is safe — destroy will not
           remove its own new listeners. Wheel trap blocks horizontal
           trackpad swipes only; it never seeks (Fix 2). */
        if (this._moveHandler) {
            try { overlay.removeEventListener('mousemove', this._moveHandler); } catch (e) {}
            try { overlay.removeEventListener('pointerdown', this._moveHandler); } catch (e) {}
        }
        this._moveHandler = () => this._wakeTopBar();
        overlay.addEventListener('mousemove', this._moveHandler, { passive: true });
        overlay.addEventListener('pointerdown', this._moveHandler, { passive: true });
        if (this._wheelHandler) { try { overlay.removeEventListener('wheel', this._wheelHandler); } catch (e) {} }
        this._wheelHandler = (ev) => {
            if (this._sourcesOpen || this._episodesOpen) return;
            if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { ev.preventDefault(); ev.stopPropagation(); }
        };
        overlay.addEventListener('wheel', this._wheelHandler, { passive: false });
        overlay.classList.add('gp-seek-hidden');
        this._wakeTopBar();
        this._autoMarked = false;
        this._playedSecs = 0;
        this._playedBase = 0;
        this._lastTickCur = null;
        this._skipIntervals = [];
        this._autoSkippedKeys = new Set();
        this._aniskipFetched = false;
        this._tracksReadyDone = false;
        this._rawUrl = url;
        /* Boot: null, NOT 'off' — do not disable movi's own soft-sub
           track before auto-select runs (Fix 3). */
        this._subChoice = null;
        this._subManual = false;
        this._streamObj = streamObj || null;
        this._streamSubs = [];
        this._mergeSubs(this._normalizeSubs(streamObj && streamObj.subtitles, 'Stream'));

        /* Create the movi element. Stream-owned subtitles are
           declared as <track> children BEFORE src is set, which
           is the documented external-subtitle path. */
        const container = document.getElementById('moviContainer');
        if (!container) return;
        const mp = document.createElement('movi-player');
        try { mp.setAttribute('controls', ''); } catch (e) {}
        try { mp.setAttribute('theme', 'dark'); } catch (e) {}
        /* Single keyboard owner: GAnime's handler above. movi's
           own fullscreen/PiP buttons are off so the overlay
           fullscreen (which keeps the top icons + popups visible)
           is the only fullscreen path. */
        try { mp.setAttribute('nohotkeys', ''); } catch (e) {}
        try { mp.setAttribute('controlslist', 'nofullscreen nocenterplay'); } catch (e) {}
        try { mp.setAttribute('fastseek', settings.swipeToSeek === false ? 'none' : 'gestures'); } catch (e) {}
        /* Subtitle look from GAnime settings, mapped to movi's
           own attributes. Size is a multiplier (20px = 1.0).
           Bold and px offset have no movi equivalent: not mapped. */
        try {
            const sz = settings.subtitleSize || 20;
            mp.setAttribute('subtitlesize', String(sz / 20));
            const bg = (100 - (settings.subtitleBgTransparency ?? 50)) / 100 * 0.85;
            mp.setAttribute('subtitlebg', String(bg.toFixed(2)));
        } catch (e) {}
        (this._streamSubs || []).forEach(sub => {
            try { mp.appendChild(this._makeTrackEl(sub)); } catch (e) {}
        });
        container.appendChild(mp);
        this.movi = mp;

        /* P2 lazy movi: inject the CDN module only now that the
           player is opening (was eager in index.html). Idempotent
           across opens; failure falls through to the timeout. */
        try {
            if (!window.customElements || !customElements.get('movi-player')) {
                if (!this._moviScriptPromise) {
                    this._moviScriptPromise = new Promise(resolve => {
                        const sc = document.createElement('script');
                        sc.type = 'module';
                        sc.src = 'https://cdn.jsdelivr.net/npm/movi-player@0.4.1/dist/element.js';
                        sc.onload = () => resolve(true);
                        sc.onerror = () => { this._moviScriptPromise = null; resolve(false); };
                        document.head.appendChild(sc);
                    });
                }
                await Promise.race([this._moviScriptPromise, new Promise(res => setTimeout(res, 8000))]);
            }
        } catch (e) {}
        /* Wait for the element definition (module script), but do
           not stall forever if the CDN is slow. */
        try {
            if (window.customElements && customElements.whenDefined) {
                await Promise.race([
                    customElements.whenDefined('movi-player'),
                    new Promise(res => setTimeout(res, 8000))
                ]);
            }
        } catch (e) {}
        try { this._syncMoviTheme(); setTimeout(() => { if (this._genLive(gen)) this._syncMoviTheme(); }, 900); } catch (e) {}
        /* Torrentio resolve: /resolve/ links are redirects the
           browser player cannot follow (generic "can't load"
           error), while direct links play fine. Resolve first
           via the relay — it returns only the Location header,
           video never passes through it — and hand Movi the
           final URL. Any failure keeps the original link.
           Placed AFTER the fullscreen request above (that call
           must stay inside the click gesture) and BEFORE Movi
           gets its src below. currentUrl/_rawUrl stay the
           original link (sources list, external handoff, copy). */
        let playUrl = url;
        if (url.startsWith('https://torrentio.strem.fun/resolve/')) {
            try {
                const relay = (typeof Config !== 'undefined' && Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
                if (relay) {
                    const r = await fetch(relay + '/resolve', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url }),
                    });
                    const d = await r.json().catch(() => ({}));
                    if (r.ok && typeof d.location === 'string' && d.location.startsWith('https://')) playUrl = d.location;
                }
            } catch (e) { /* fall back to the original link */ }
        }
        /* Closed while waiting for the CDN? Do not start playback
           on a torn-down player. */
        if (!this._genLive(gen) || !this.movi || this.currentUrl !== url) return;

        const profile = Storage.getActiveProfileId();
        const episode = ep || 0;
        const resume = t && !t.demo && !settings.privateViewing ? Storage.resumePositions()[t.id] : null;
        let restore = resume?.ep === episode ? resume.seconds : 0;
        /* Resume position was reached in an earlier session, so it
           counts toward the auto-mark played credit (capped in
           _onTimeUpdate); a fresh seek this session does not. */
        this._playedBase = restore || 0;
        /* Resume guard (Phase 4.10): the stored spot is only
           overwritten after the seek is VERIFIED — rendered
           position actually reaches near the target. Until then
           position saves are suppressed entirely (saved spot
           stays the old reached position), so a failed/unseekable
           restore cannot be clobbered by early near-zero saves.
           An explicit user seek cancels the guard (user intent
           wins); reaching >=85%/ended still clears as before. */
        const restoreTarget = restore || 0;
        let resumeVerified = !restoreTarget;
        let seekAttemptedAt = 0;
        const verifyResume = () => {
            if (resumeVerified || !restoreTarget) return true;
            const cur = mp.currentTime || 0;
            if (cur >= restoreTarget - 3) { resumeVerified = true; return true; }
            /* Seek clearly failed (still far below target well
               after the attempt): drop the played-credit base —
               that position was not reached this session — but
               keep suppressing saves so the old spot survives. */
            if (seekAttemptedAt && Date.now() - seekAttemptedAt > 20000 && cur < restoreTarget - 30) {
                this._playedBase = 0;
            }
            return false;
        };
        this._resumeGuardCancel = () => { resumeVerified = true; };
        let lastSave = 0;
        const record = (ended = false, force = false) => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            if (!t || t.demo || profile !== Storage.getActiveProfileId() || this._settings().privateViewing) return;
            const seconds = mp.currentTime;
            const verified = verifyResume();
            if ((ended && verified) || (mp.duration > 60 && seconds >= mp.duration * 0.85)) Storage.saveResume(t, episode, 0);
            else if (verified && seconds >= 1 && (force || Date.now() - lastSave >= 5000)) {
                Storage.saveResume(t, episode, seconds);
                lastSave = Date.now();
            }
        };
        this._flushResume = () => record(false, true);
        const onTime = () => { if (!this._genLive(gen) || this.movi !== mp) return; const _ov3 = document.getElementById('playerOverlay'); if (_ov3 && this.movi && (this.movi.currentTime || 0) > 0.05) { _ov3.classList.remove('gp-seek-hidden'); _ov3.classList.remove('gp-buffering'); } this._onTimeUpdate(t, ep, settings, false, gen); record(); };
        const onEnded = () => { if (!this._genLive(gen) || this.movi !== mp) return; this._onTimeUpdate(t, ep, settings, true, gen); record(true); };
        const onTracks = () => { if (this._genLive(gen) && this.movi === mp) this._onTracksReady(null, gen); };
        const onMeta = () => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            if (restore && Number.isFinite(mp.duration) && mp.duration > 0) {
                if (restore < mp.duration && !this._settings().privateViewing) {
                    seekAttemptedAt = Date.now();
                    try { mp.currentTime = restore; } catch (e) { /* source is not seekable; guard keeps old spot */ }
                    verifyResume();
                } else {
                    /* Target beyond duration / private: nothing to
                       restore, saves may proceed normally. */
                    resumeVerified = true;
                }
                restore = 0;
            }
            this._fetchAniskipOnce(t, ep, gen);
            this._onTracksReady(null, gen);
        };
        const onErr = () => { if (this._genLive(gen) && this.movi === mp) this.showError(); };
        this._timeHandler = onTime; this._endedHandler = onEnded;
        this._tracksHandler = onTracks; this._metaHandler = onMeta; this._errorHandler = onErr;
        try { mp.addEventListener('timeupdate', onTime); } catch (e) {}
        try { mp.addEventListener('ended', onEnded); } catch (e) {}
        try { mp.addEventListener('trackschange', onTracks); } catch (e) {}
        try { mp.addEventListener('loadedmetadata', onMeta); } catch (e) {}
        try { mp.addEventListener('durationchange', onMeta); } catch (e) {}
        try { mp.addEventListener('error', onErr); } catch (e) {}
        try { mp.addEventListener('errordisplay', onErr); } catch (e) {}
        /* Re-arm idle-hide when playback actually starts — this is
           the second half of the live fix: play starting must wake
           (and re-time) the top bar, not just mouse/key. */
        /* Reveal gate (Gemini catch, verified): 'play' fires on intent,
           before any frame is decoded, so revealing here put our buttons
           on a black screen over movi's spinner. Reveal only when real
           frames are painting: playing AND currentTime > 0.05. */
        this._playHandler = () => { const _ov2 = document.getElementById('playerOverlay'); if (_ov2 && this.movi && (this.movi.currentTime || 0) > 0.05) { _ov2.classList.remove('gp-seek-hidden'); _ov2.classList.remove('gp-buffering'); } this._wakeTopBar(); this._updateSeekPlayBtn(); };
        try { mp.addEventListener('play', this._playHandler); } catch (e) {}
        try { mp.addEventListener('playing', this._playHandler); } catch (e) {}
        /* Inspection fix (2026-10-25): pause via movi's own bar left the
           centre button stuck on pause, and seek-to-0 left the centre
           hidden (gate needs time > 0.05). Pause and seeked both clear
           the hidden/buffering classes, so controls are reachable. */
        this._pauseHandler = () => { if (!this._genLive(gen) || this.movi !== mp) return; record(false, true); const _ov5 = document.getElementById('playerOverlay'); if (_ov5) { _ov5.classList.remove('gp-seek-hidden'); _ov5.classList.remove('gp-buffering'); } this._wakeTopBar(); this._updateSeekPlayBtn(); };
        try { mp.addEventListener('pause', this._pauseHandler); } catch (e) {}
        this._seekedHandler = () => { if (!this._genLive(gen) || this.movi !== mp) return; verifyResume(); const _ov6 = document.getElementById('playerOverlay'); if (_ov6) { _ov6.classList.remove('gp-seek-hidden'); _ov6.classList.remove('gp-buffering'); } };
        try { mp.addEventListener('seeked', this._seekedHandler); } catch (e) {}
        this._waitHandler = () => { const _ov4 = document.getElementById('playerOverlay'); if (_ov4) _ov4.classList.add('gp-buffering'); };
        try { mp.addEventListener('waiting', this._waitHandler); } catch (e) {}
        try { mp.addEventListener('stalled', this._waitHandler); } catch (e) {}

        try { mp.setAttribute('src', playUrl); } catch (e) { try { mp.src = playUrl; } catch (e2) {} }
        try { if (typeof mp.load === 'function') mp.load(); } catch (e) {}
        try {
            const p = (typeof mp.play === 'function') ? mp.play() : null;
            if (p && p.catch) p.catch(() => {});
        } catch (e) {}

        /* Addon subtitles in the background. When they arrive they
           are appended as <track> children (best effort — whether
           movi picks up late-added tracks is UNPROVEN, see README).
           Stream-owned tracks above are the safe path. */
        this.loadAddonSubs(t, ep, gen);
        this._waitTracksReady(gen);
    },

});
