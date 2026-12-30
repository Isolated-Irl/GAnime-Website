// ============================================================
// GAnime — player-plus.js (Phase 4: Player & Smart Streams+)
// Works across Mobile, iPadOS/iOS Safari, Android, and Desktop:
//   - Picture-in-Picture (standard + iPad webkitSetPresentationMode)
//   - MediaSession API (lock screen, Control Center, AirPods, media keys)
//   - Web Audio Night Mode (dialogue compressor) & Volume Boost (>100%)
//   - Subtitle Sync-by-Ear (Heard / Saw offset calculator)
//   - Subtitle style upgrades (shadow, outline blur, per-line bg)
//   - Custom .ttf/.otf subtitle font loader (IndexedDB)
//   - Local .srt/.vtt/.ass subtitle file drop/picker
//   - Playback Info overlay (resolution, buffer, rate, dropped frames)
//   - External Player Picker (Infuse, Outplayer, VLC, MPV, IINA, .m3u)
//   - Next-Episode countdown card with cancel & auto-play
//   - Double-tap left/right to seek on touch devices + HUD readout
//   - Hardware Keyboard shortcuts cheat sheet (?)
// ============================================================
const PlayerPlus = {
    _audioCtx: null,
    _sourceNode: null,
    _compNode: null,
    _gainNode: null,
    _connectedEl: null,
    _subDelaySec: 0,
    _nextTimer: null,
    _nextShownFor: null,
    _lastTapTime: 0,
    _lastTapSide: '',
    _customFontUrl: null,
    _lastHudTimer: null,
    _CUSTOM_FONT_DB: 'ganime_fonts_db',

    /* ---------- Universal PiP (Desktop + Android + iPad/iOS Safari) ---------- */
    canPiP(video) {
        if (video) {
            return !!(
                (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') ||
                (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture'))
            );
        }
        const mp = (typeof Player !== 'undefined' && Player.movi) || null;
        if (mp?._started && !mp.engine?.isMSE?.()) return !!('documentPictureInPicture' in window);
        return !!(document.pictureInPictureEnabled || ('webkitSupportsPresentationMode' in HTMLVideoElement.prototype));
    },

    async togglePiP() {
        if (this._pipBusy) return;
        this._pipBusy = true;
        try {
            const video = (typeof Player !== 'undefined' && Player._moviVideo) ? Player._moviVideo() : null;
            const mp = (typeof Player !== 'undefined' && Player.movi) || null;
            if (!video) {
                const pipBtn = mp?.querySelector('.avplayer-ui-control-pip');
                if (mp?._started && pipBtn && ('documentPictureInPicture' in window)) {
                    try { pipBtn.click(); return; } catch (e) {}
                }
                if (typeof UI !== 'undefined') {
                    UI.toast(mp?._started ? 'Picture-in-Picture is not supported in software/canvas mode on this browser.' : 'Video element not ready for Picture-in-Picture yet.', 'warn');
                }
                return;
            }
            if (typeof Player !== 'undefined' && Player._bindPiPListeners) Player._bindPiPListeners(mp, video);
            // iPadOS / iOS / macOS Safari native presentation mode
            if (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture')) {
                const next = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
                video.webkitSetPresentationMode(next);
                return;
            }
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else if (typeof video.requestPictureInPicture === 'function') {
                await video.requestPictureInPicture();
            } else if (typeof UI !== 'undefined') {
                UI.toast('Picture-in-Picture is not supported on this browser.', 'warn');
            }
        } catch (e) {
            if (typeof UI !== 'undefined') UI.toast('Could not enter Picture-in-Picture.', 'warn');
        } finally {
            this._pipBusy = false;
        }
    },

    /* ---------- MediaSession (Lock screen, Control Center, AirPods) ---------- */
    updateMediaSession(t, ep) {
        if (!('mediaSession' in navigator) || !t) return;
        try {
            const artUrl = t.posterXL || t.poster || t.cover || '';
            navigator.mediaSession.metadata = new MediaMetadata({
                title: t.type === 'Movie' ? t.title : `${t.title} — Ep ${ep || 1}`,
                artist: t.studio || 'GAnime',
                album: t.year ? `${t.type} · ${t.year}` : t.type,
                artwork: artUrl ? [
                    { src: artUrl, sizes: '256x256', type: 'image/jpeg' },
                    { src: artUrl, sizes: '512x512', type: 'image/jpeg' }
                ] : []
            });
            const bind = (action, fn) => {
                try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) {}
            };
            bind('play', () => { if (typeof Player !== 'undefined' && Player.movi) Player.movi.play(); });
            bind('pause', () => { if (typeof Player !== 'undefined' && Player.movi) Player.movi.pause(); });
            bind('seekbackward', (d) => {
                const s = (d && d.seekOffset) || (typeof Player !== 'undefined' ? Player._seekInterval() : 5);
                if (typeof Player !== 'undefined') Player.seekBy(-s);
            });
            bind('seekforward', (d) => {
                const s = (d && d.seekOffset) || (typeof Player !== 'undefined' ? Player._seekInterval() : 5);
                if (typeof Player !== 'undefined') Player.seekBy(s);
            });
            bind('nexttrack', () => {
                if (typeof Player !== 'undefined' && Player.nextEpisode) Player.nextEpisode();
            });
            bind('stop', () => {
                if (typeof Player !== 'undefined' && Player.close) Player.close();
            });
        } catch (e) {}
    },

    clearMediaSession() {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.metadata = null;
            ['play', 'pause', 'seekbackward', 'seekforward', 'nexttrack', 'stop'].forEach(a => {
                try { navigator.mediaSession.setActionHandler(a, null); } catch (e) {}
            });
        } catch (e) {}
    },

    /* ---------- Web Audio Night Mode & Volume Boost ---------- */
    _ensureAudioGraph() {
        const video = (typeof Player !== 'undefined' && Player._moviVideo) ? Player._moviVideo() : null;
        if (!video) return false;
        if (this._connectedEl === video && this._audioCtx) return true;
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return false;
            if (!this._audioCtx) this._audioCtx = new Ctx();
            // Connecting a media element to a suspended graph silences it.
            if (this._audioCtx.state !== 'running') {
                const context = this._audioCtx;
                context.resume().then(() => {
                    if (context === this._audioCtx && context.state === 'running' &&
                        Player._moviVideo() === video) this.applyAudioSettings();
                }).catch(() => {});
                return false;
            }
            this._sourceNode = this._audioCtx.createMediaElementSource(video);
            this._compNode = this._audioCtx.createDynamicsCompressor();
            this._gainNode = this._audioCtx.createGain();
            this._sourceNode.connect(this._compNode);
            this._compNode.connect(this._gainNode);
            this._gainNode.connect(this._audioCtx.destination);
            this._connectedEl = video;
            return true;
        } catch (e) {
            if (typeof UI !== 'undefined') UI.log.warn('Audio effects unavailable');
            return false;
        }
    },

    applyAudioSettings() {
        const s = (typeof Storage !== 'undefined' && Storage.getSettings) ? Storage.getSettings() : {};
        const night = s.nightMode || 'Off';
        const boost = Math.max(100, Math.min(200, Number(s.volumeBoost) || 100));
        if (night === 'Off' && boost === 100 && !this._connectedEl) return;
        if (!this._ensureAudioGraph()) return;
        try {
            const comp = this._compNode;
            const gain = this._gainNode;
            if (night === 'Light') {
                comp.threshold.value = -24; comp.knee.value = 24; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.18;
            } else if (night === 'Medium') {
                comp.threshold.value = -32; comp.knee.value = 30; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.22;
            } else if (night === 'Strong') {
                comp.threshold.value = -40; comp.knee.value = 32; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.25;
            } else {
                comp.threshold.value = 0; comp.ratio.value = 1;
            }
            const nightMakeup = night === 'Light' ? 1.35 : night === 'Medium' ? 1.65 : night === 'Strong' ? 2.0 : 1;
            gain.gain.value = (boost / 100) * nightMakeup;
        } catch (e) {}
    },

    resetAudio() {
        for (const node of [this._sourceNode, this._compNode, this._gainNode]) {
            try { node?.disconnect(); } catch (_) {}
        }
        try {
            if (this._audioCtx && this._audioCtx.state !== 'closed') {
                Promise.resolve(this._audioCtx.close()).catch(() => {});
            }
        } catch (_) {}
        this._audioCtx = null;
        this._subDelaySec = 0;
        this._connectedEl = null;
        this._sourceNode = null;
        this._compNode = null;
        this._gainNode = null;
    },

    /* ---------- Subtitle Style Injection (Shadow, Blur, Per-line, Bold, Custom Font) ---------- */
    applySubtitleCSS() {
        const s = (typeof Storage !== 'undefined' && Storage.getSettings) ? Storage.getSettings() : {};
        let tag = document.getElementById('gaSubPlusCSS');
        if (!tag) {
            tag = document.createElement('style');
            tag.id = 'gaSubPlusCSS';
            document.head.appendChild(tag);
        }
        const size = Math.max(10, Math.min(36, Number(s.subtitleSize) || 18));
        const offset = Math.max(0, Math.min(120, Number(s.subtitleOffset) || 0));
        const alpha = (Number(s.subtitleBgTransparency != null ? s.subtitleBgTransparency : 50)) / 100;
        const bold = s.subtitleBold ? '700' : '500';
        const shadow = s.subtitleShadow
            ? `0 2px 6px rgba(0,0,0,0.95), 0 0 ${s.subtitleOutlineBlur ? 10 : 3}px rgba(0,0,0,0.95)`
            : (s.subtitleOutlineBlur ? '0 0 6px rgba(0,0,0,0.9)' : '1px 1px 2px rgba(0,0,0,0.9)');
        const bg = s.subtitleBgPerLine !== false ? `rgba(0,0,0,${alpha.toFixed(2)})` : 'transparent';
        const fontFam = this._customFontUrl ? `'GAnimeCustomSub', sans-serif` : 'inherit';
        tag.textContent = `
            #playerOverlay {
                --ga-sub-offset: ${offset}px;
            }
            #playerOverlay video::cue {
                font-size: ${size}px !important;
                font-weight: ${bold} !important;
                text-shadow: ${shadow} !important;
                background-color: ${bg} !important;
                font-family: ${fontFam} !important;
            }
            #playerOverlay .ASS-box {
                padding-bottom: ${offset}px !important;
            }
            #playerOverlay .avplayer-ui-subtitle {
                margin-bottom: ${offset}px !important;
            }
            #playerOverlay .ASS-box .ASS-dialogue span {
                font-size: ${size}px !important;
                font-weight: ${bold} !important;
                text-shadow: ${shadow} !important;
                ${s.subtitleBgPerLine !== false && alpha > 0 ? `background-color: ${bg}; padding: 1px 6px; border-radius: 4px;` : ''}
                ${this._customFontUrl ? `font-family: 'GAnimeCustomSub', sans-serif !important;` : ''}
            }
        `;
    },

    /* ---------- Custom Subtitle Font (IndexedDB) ---------- */
    _openFontDb() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this._CUSTOM_FONT_DB, 1);
            req.onupgradeneeded = () => { req.result.createObjectStore('fonts'); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    },

    async importCustomFont(kind = 'sub') {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.ttf,.otf,.woff2';
        inp.onchange = async () => {
            const file = inp.files && inp.files[0];
            if (!file) return;
            if (file.size > 10 * 1024 * 1024) {
                if (typeof UI !== 'undefined') UI.toast('Font file must be 10 MB or smaller.', 'warn');
                return;
            }
            try {
                const buf = await file.arrayBuffer();
                const db = await this._openFontDb();
                await new Promise((res, rej) => {
                    const tx = db.transaction('fonts', 'readwrite');
                    tx.objectStore('fonts').put({ name: file.name, data: buf, type: file.type }, kind);
                    tx.oncomplete = res;
                    tx.onerror = () => rej(tx.error);
                });
                await this.loadStoredFonts();
                if (typeof UI !== 'undefined') UI.toast(`Loaded custom font: ${file.name}`, 'success');
            } catch (e) {
                if (typeof UI !== 'undefined') UI.toast('Could not save font file.', 'error');
            }
        };
        inp.click();
    },

    async removeCustomFont(kind = 'sub') {
        try {
            const db = await this._openFontDb();
            await new Promise((res, rej) => {
                const tx = db.transaction('fonts', 'readwrite');
                tx.objectStore('fonts').delete(kind);
                tx.oncomplete = res;
                tx.onerror = () => rej(tx.error);
            });
            if (kind === 'sub') {
                if (this._customFontUrl) URL.revokeObjectURL(this._customFontUrl);
                this._customFontUrl = null;
                this.applySubtitleCSS();
            } else {
                document.documentElement.style.removeProperty('--ga-ui-font');
            }
            if (typeof UI !== 'undefined') UI.toast('Custom font removed.', 'info');
        } catch (e) {}
    },

    async loadStoredFonts() {
        try {
            const db = await this._openFontDb();
            const get = (k) => new Promise((res) => {
                const tx = db.transaction('fonts', 'readonly');
                const r = tx.objectStore('fonts').get(k);
                r.onsuccess = () => res(r.result || null);
                r.onerror = () => res(null);
            });
            const sub = await get('sub');
            if (sub && sub.data) {
                if (this._customFontUrl) URL.revokeObjectURL(this._customFontUrl);
                this._customFontUrl = URL.createObjectURL(new Blob([sub.data]));
                const ff = new FontFace('GAnimeCustomSub', `url(${this._customFontUrl})`);
                await ff.load();
                document.fonts.add(ff);
                this.applySubtitleCSS();
            }
            const ui = await get('ui');
            if (ui && ui.data) {
                const url = URL.createObjectURL(new Blob([ui.data]));
                const ff = new FontFace('GAnimeCustomUI', `url(${url})`);
                await ff.load();
                document.fonts.add(ff);
                document.documentElement.style.setProperty('--ga-ui-font', `'GAnimeCustomUI', sans-serif`);
            }
        } catch (e) {}
    },

    /* ---------- Sync Subtitles By Ear (Heard / Saw) ---------- */
    openSyncByEar() {
        let heardAt = null;
        let sawAt = null;
        const { wrap, close } = UI._customModal(`
            <div class="gp-movi-head"><h3 class="modal-title" style="margin:0">Sync Subtitles by Ear</h3><button type="button" class="gp-movi-close ga-dlg-x" aria-label="Close">×</button></div>
            <p class="text-secondary ga-dialog-msg">Tap <strong>Heard</strong> when you hear a line, and <strong>Saw</strong> when the matching subtitle appears (in either order).</p>
            <div class="ga-ear-row">
                <button type="button" class="btn-secondary" id="gaEarHeard">👂 Heard line</button>
                <button type="button" class="btn-secondary" id="gaEarSaw">💬 Saw subtitle</button>
            </div>
            <div class="ga-ear-readout" id="gaEarOut">Current offset: ${this._subDelaySec >= 0 ? '+' : ''}${this._subDelaySec.toFixed(1)}s</div>
            <div class="ga-ear-nudge">
                <button type="button" class="ftab" data-d="-0.5">-0.5s</button>
                <button type="button" class="ftab" data-d="-0.1">-0.1s</button>
                <button type="button" class="ftab" data-d="reset">Reset</button>
                <button type="button" class="ftab" data-d="0.1">+0.1s</button>
                <button type="button" class="ftab" data-d="0.5">+0.5s</button>
            </div>
            <div class="ga-dialog-actions">
                <button type="button" class="btn-primary ga-dlg-done">Done</button>
            </div>`);
        wrap.querySelector('.ga-dlg-x')?.addEventListener('click', () => close());
        const out = wrap.querySelector('#gaEarOut');
        const applyDelta = (sec) => {
            this._subDelaySec = sec;
            Player.movi?.engine?.setSubtitleDelay(Math.round(sec * 1000));
            out.textContent = `Current offset: ${sec >= 0 ? '+' : ''}${sec.toFixed(1)}s`;
        };
        const compute = () => {
            if (heardAt != null && sawAt != null) {
                const diff = (heardAt - sawAt) / 1000;
                if (Math.abs(diff) < 15) {
                    applyDelta(Math.round((this._subDelaySec + diff) * 10) / 10);
                    UI.toast(`Adjusted subtitles by ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}s`, 'success');
                }
                heardAt = null; sawAt = null;
            }
        };
        wrap.querySelector('#gaEarHeard').addEventListener('click', () => {
            heardAt = performance.now();
            out.textContent = 'Heard! Now tap "Saw subtitle"…';
            compute();
        });
        wrap.querySelector('#gaEarSaw').addEventListener('click', () => {
            sawAt = performance.now();
            out.textContent = 'Saw! Now tap "Heard line"…';
            compute();
        });
        wrap.querySelectorAll('.ga-ear-nudge button').forEach(btn => {
            btn.addEventListener('click', () => {
                const d = btn.dataset.d;
                applyDelta(d === 'reset' ? 0 : Math.round((this._subDelaySec + parseFloat(d)) * 10) / 10);
            });
        });
        wrap.querySelector('.ga-dlg-done').addEventListener('click', () => close());
    },

    /* ---------- Local Subtitle File Picker (.vtt / .srt / .ass / .ssa) ---------- */
    loadLocalSubtitle() {
        const mp = Player.movi;
        if (!mp?._started) { UI.toast('Start playback first.', 'warn'); return; }
        if (!mp.enqueue) { UI.toast('Local subtitles need the Libmedia player (not iPad native).', 'warn'); return; }
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.vtt,.srt,.ass,.ssa';
        inp.onchange = () => {
            const file = inp.files?.[0];
            if (!file || mp !== Player.movi) return;
            mp.enqueue(async engine => {
                const loader = mp._loadSubtitleInput ? mp._loadSubtitleInput(engine, {source:file, title:file.name}) : engine.loadExternalSubtitle({source:file, title:file.name});
                const result = await loader;
                if (result !== 0) throw Error('Subtitle load failed');
                mp.emit('trackschange');
                if (mp === Player.movi) UI.toast('Subtitle added. Select it in the subtitle menu.', 'success');
            }, error => { UI.toast('Could not load subtitle file. Playback continues.', 'error'); mp._trackFailed?.(error); });
        };
        inp.click();
    },

    /* ---------- Playback Info Overlay ---------- */
    showPlaybackInfo() {
        const video = (typeof Player !== 'undefined' && Player._moviVideo) ? Player._moviVideo() : null;
        const mp = (typeof Player !== 'undefined' && Player.movi) || null;
        const canvas = !video && mp ? mp.querySelector('canvas') : null;
        const url = (typeof Player !== 'undefined' && Player.currentUrl) || '';
        const streams = mp?.engine?.getStreams?.() || [];
        const vStream = streams.find(s => s?.mediaType === 'Video' || s?.codecparProxy?.codecType === 0);
        const aStream = streams.find(s => s?.id === mp?.engine?.getSelectedAudioStreamId?.()) || streams.find(s => s?.mediaType === 'Audio' || s?.codecparProxy?.codecType === 1);
        const codecLabel = id => ({27:'H.264/AVC',173:'H.265/HEVC',225:'AV1',167:'VP9',139:'VP8',86018:'AAC',86017:'MP3',86076:'Opus',86021:'Vorbis',86019:'AC3',86056:'EAC3',86028:'FLAC',86020:'DTS'}[id] || (id ? 'Codec #' + id : '—'));
        const resW = (video && video.videoWidth) || vStream?.codecparProxy?.width || canvas?.width || 0;
        const resH = (video && video.videoHeight) || vStream?.codecparProxy?.height || canvas?.height || 0;
        let bufferedAhead = '—';
        try {
            if (video && video.buffered && video.buffered.length) {
                const cur = video.currentTime || 0;
                for (let i = 0; i < video.buffered.length; i++) {
                    if (video.buffered.start(i) <= cur + 0.5 && video.buffered.end(i) >= cur) {
                        bufferedAhead = (video.buffered.end(i) - cur).toFixed(1) + 's';
                        break;
                    }
                }
            }
        } catch (e) {}
        let dropped = '—';
        try {
            if (video && typeof video.getVideoPlaybackQuality === 'function') {
                const q = video.getVideoPlaybackQuality();
                dropped = `${q.droppedVideoFrames} / ${q.totalVideoFrames}`;
            }
        } catch (e) {}
        const fmtTime = (s) => {
            s = Math.max(0, Math.floor(s || 0));
            return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
        };
        const rows = [
            ['Resolution', resW && resH ? `${resW} × ${resH}` : 'Unknown'],
            ['Codecs', `${codecLabel(vStream?.codecparProxy?.codecId)} / ${codecLabel(aStream?.codecparProxy?.codecId)}`],
            ['Position', `${fmtTime(mp?.currentTime)} / ${fmtTime(mp?.duration)}`],
            ['Pipeline', mp?._started ? (!mp.engine ? 'Native (<video>)' : mp.engine.isMSE() ? 'MSE (<video>)' : 'Decoder (<canvas>)') : 'Starting'],
            ['Web Audio', mp?.engine?.constructor.audioContext?.state || 'Unused'],
            ['Buffered Ahead', bufferedAhead],
            ['Playback Rate', `${(mp && mp.playbackRate) || 1}x`],
            ['Dropped Frames', dropped],
            ['PiP Available', this.canPiP(video) ? 'Yes' : 'No'],
            ['Night Mode', (Storage.getSettings().nightMode || 'Off')],
            ['Stream Host', (() => { try { return new URL(url).hostname; } catch (e) { return '—'; } })()]
        ];
        const { wrap, close } = UI._customModal(`
            <div class="gp-movi-head"><h3 class="modal-title" style="margin:0">Playback Info</h3><button type="button" class="gp-movi-close ga-dlg-x" aria-label="Close">×</button></div>
            <div class="ga-info-grid">${rows.map(([k, v]) => `<div class="ga-info-row"><span>${UI.esc(k)}</span><strong>${UI.esc(v)}</strong></div>`).join('')}</div>
            <div class="ga-dialog-actions">
                <button type="button" class="btn-secondary ga-dlg-copy">Copy URL</button>
                <button type="button" class="btn-primary ga-dlg-close">Close</button>
            </div>`);
        wrap.querySelector('.ga-dlg-x')?.addEventListener('click', () => close());
        wrap.querySelector('.ga-dlg-copy').addEventListener('click', () => UI.copyText(url, 'Stream link copied'));
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- External Player Picker (iPad/iOS, Android, Desktop) ---------- */
    openExternalPicker(urlOverride) {
        const url = urlOverride || (typeof Player !== 'undefined' && Player.currentUrl) || '';
        if (!url) { UI.toast('No stream link available.', 'warn'); return; }
        const enc = encodeURIComponent(url);
        const players = [
            { name: 'Infuse', tag: 'iPad / iOS / Mac', href: `infuse://x-callback-url/play?url=${enc}` },
            { name: 'Outplayer', tag: 'iPad / iPhone', href: `outplayer://${url}` },
            { name: 'VLC', tag: 'iOS / Android / PC', href: `vlc://${url}` },
            { name: 'MPV', tag: 'Desktop / Mobile', href: `mpv://${url}` },
            { name: 'IINA', tag: 'macOS', href: `iina://weblink?url=${enc}` },
            { name: 'Download .m3u', tag: 'Universal playlist', action: 'm3u' },
            { name: 'Copy Link', tag: 'Paste anywhere', action: 'copy' }
        ];
        const { wrap, close } = UI._customModal(`
            <div class="gp-movi-head"><h3 class="modal-title" style="margin:0">Open in External Player</h3><button type="button" class="gp-movi-close ga-dlg-x" aria-label="Close">×</button></div>
            <p class="text-secondary ga-dialog-msg">Best for heavy MKV, HEVC, or surround-audio anime files on iPad, iPhone, Android, or laptop.</p>
            <div class="ga-ext-grid">
                ${players.map(p => p.action
                    ? `<button type="button" class="ga-ext-btn" data-act="${p.action}"><strong>${p.name}</strong><span>${p.tag}</span></button>`
                    : `<a class="ga-ext-btn" href="${UI.esc(p.href)}"><strong>${p.name}</strong><span>${p.tag}</span></a>`).join('')}
            </div>
            <div class="ga-dialog-actions">
                <button type="button" class="btn-secondary ga-dlg-close">Close</button>
            </div>`);
        wrap.querySelector('.ga-dlg-x')?.addEventListener('click', () => close());
        wrap.querySelectorAll('[data-act]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (btn.dataset.act === 'copy') UI.copyText(url, 'Stream link copied');
                else if (btn.dataset.act === 'm3u' && typeof Player !== 'undefined' && Player.openInM3U) Player.openInM3U();
                close();
            });
        });
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- Keyboard Shortcuts Cheat Sheet ---------- */
    openShortcuts() {
        const rows = [
            ['Space / K', 'Play or Pause'],
            ['← / →', 'Seek back / forward'],
            ['↑ / ↓', 'Volume up / down'],
            ['F', 'Toggle fullscreen'],
            ['M', 'Mute / Unmute'],
            ['P', 'Picture-in-Picture'],
            ['E', 'Episodes drawer'],
            ['S', 'Sources drawer'],
            ['I', 'Playback info'],
            ['?', 'Show this help'],
            ['Esc', 'Close drawer or player'],
            ['/ or Ctrl+K', 'Quick search (outside player)']
        ];
        const { wrap, close } = UI._customModal(`
            <div class="gp-movi-head"><h3 class="modal-title" style="margin:0">Keyboard Shortcuts</h3><button type="button" class="gp-movi-close ga-dlg-x" aria-label="Close">×</button></div>
            <div class="ga-info-grid">${rows.map(([k, v]) => `<div class="ga-info-row"><kbd class="ga-kbd">${k}</kbd><span>${v}</span></div>`).join('')}</div>
            <div class="ga-dialog-actions"><button type="button" class="btn-primary ga-dlg-close">Got it</button></div>`);
        wrap.querySelector('.ga-dlg-x')?.addEventListener('click', () => close());
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- Brief Gesture / Action HUD ---------- */
    showHud(text, side) {
        const ov = document.getElementById('playerOverlay');
        if (!ov) return;
        let hud = document.getElementById('gaPlayerHud');
        if (!hud) {
            hud = document.createElement('div');
            hud.id = 'gaPlayerHud';
            hud.className = 'ga-player-hud';
            ov.appendChild(hud);
        }
        hud.classList.remove('hud-left', 'hud-right');
        if (side === 'left' || side === 'right') hud.classList.add('hud-' + side);
        hud.textContent = text;
        hud.classList.add('show');
        clearTimeout(this._lastHudTimer);
        this._lastHudTimer = setTimeout(() => hud.classList.remove('show'), 650);
    },

    /* ---------- Next Episode Countdown Card ---------- */
    maybeShowNextCard(t, ep, cur, dur) {
        if (!t || t.type === 'Movie' || !dur || dur < 90) return;
        const remaining = dur - cur;
        if (remaining > 22 || remaining < 0.5) return;
        const key = `${t.id}:${ep}`;
        if (this._nextShownFor === key) return;
        const total = (typeof App !== 'undefined' && App.episodeTotal) ? App.episodeTotal(t, App.detailsUi && App.detailsUi.epData) : (t.eps || 0);
        if (total && ep >= total) return;
        this._nextShownFor = key;
        const ov = document.getElementById('playerOverlay');
        if (!ov) return;
        const old = document.getElementById('gaNextCard');
        if (old) old.remove();
        const card = document.createElement('div');
        card.id = 'gaNextCard';
        card.className = 'ga-next-card';
        let secs = 10;
        card.innerHTML = `<div class="ga-next-txt"><strong>Up Next: Episode ${ep + 1}</strong><span id="gaNextCount">Playing in ${secs}s</span></div>
            <div class="ga-next-btns">
                <button type="button" class="btn-secondary btn-xs" id="gaNextCancel">Cancel</button>
                <button type="button" class="btn-primary btn-xs" id="gaNextNow">Play Now</button>
            </div>`;
        ov.appendChild(card);
        const stop = () => { clearInterval(this._nextTimer); card.remove(); };
        card.querySelector('#gaNextCancel').addEventListener('click', stop);
        card.querySelector('#gaNextNow').addEventListener('click', () => {
            stop();
            if (typeof Player !== 'undefined' && Player.jumpEpisode) Player.jumpEpisode(ep + 1);
        });
        clearInterval(this._nextTimer);
        this._nextTimer = setInterval(() => {
            secs--;
            const el = document.getElementById('gaNextCount');
            if (!el) { clearInterval(this._nextTimer); return; }
            if (secs <= 0) {
                stop();
                if (typeof Player !== 'undefined' && Player.jumpEpisode) Player.jumpEpisode(ep + 1);
            } else {
                el.textContent = `Playing in ${secs}s`;
            }
        }, 1000);
    },

    clearNextCard() {
        clearInterval(this._nextTimer);
        const old = document.getElementById('gaNextCard');
        if (old) old.remove();
        this._nextShownFor = null;
    },

    /* ---------- Enhance Player Overlay Controls (after Player.open) ---------- */
    attachOverlayControls() {
        const ov = document.getElementById('playerOverlay');
        if (!ov) return;
        const top = ov.querySelector('.gp-secondary-tools') || ov.querySelector('.gp-movi-top');
        if (top && !document.getElementById('gpPipBtn')) {
            const btn = (id, title, svg, onClick) => {
                const b = document.createElement('button');
                b.id = id;
                b.type = 'button';
                b.className = 'gp-circle';
                b.title = title;
                b.setAttribute('aria-label', title);
                b.innerHTML = svg;
                b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); if (Player._wakeTopBar) Player._wakeTopBar(); });
                return b;
            };
            const first = top.firstChild;
            const pipBtn = btn('gpPipBtn', 'Picture-in-Picture (P)', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/></svg>', () => this.togglePiP());
            const infoBtn = btn('gpInfoBtn', 'Playback Info (I)', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>', () => this.showPlaybackInfo());
            const subToolsBtn = btn('gpSubToolsBtn', 'Subtitle Sync & Local Subs', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>', () => this.openSubMenu());
            const helpBtn = btn('gpHelpBtn', 'Shortcuts (?)', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>', () => this.openShortcuts());
            top.insertBefore(helpBtn, first);
            top.insertBefore(subToolsBtn, first);
            top.insertBefore(infoBtn, first);
            top.insertBefore(pipBtn, first);
        }

        // Re-wire External button to our smart picker
        const ext = document.getElementById('gpExt');
        if (ext && !ext.dataset.plusWired) {
            ext.dataset.plusWired = '1';
            ext.title = 'Open in Infuse / Outplayer / VLC / MPV';
            const clone = ext.cloneNode(true);
            ext.replaceWith(clone);
            clone.addEventListener('click', (e) => { e.stopPropagation(); this.openExternalPicker(); });
        }

        // Double-tap left/right seek for mobile & iPad touch (skip if Smoked gesture layer handles it)
        if (!ov.dataset.dblTapWired && !ov.querySelector('.gp-gesture')) {
            ov.dataset.dblTapWired = '1';
            ov.addEventListener('touchend', (ev) => {
                if (ev.target && ev.target.closest('button, a, input, select, .gp-movi-pop, .gp-src-back, .ga-next-card')) return;
                const s = (typeof Storage !== 'undefined' && Storage.getSettings) ? Storage.getSettings() : {};
                if (s.doubleTapSeek === false) return;
                const t = ev.changedTouches && ev.changedTouches[0];
                if (!t) return;
                const rect = ov.getBoundingClientRect();
                const side = t.clientX < rect.left + rect.width * 0.38 ? 'left' : (t.clientX > rect.left + rect.width * 0.62 ? 'right' : 'mid');
                if (side === 'mid') return;
                const now = Date.now();
                if (this._lastTapSide === side && now - this._lastTapTime < 290) {
                    const sec = (typeof Player !== 'undefined' && Player._seekInterval) ? Player._seekInterval() : 5;
                    if (typeof Player !== 'undefined' && Player.seekBy) {
                        Player.seekBy(side === 'left' ? -sec : sec, { silentHud: true });
                        this.showHud(side === 'left' ? `⟲ -${sec}s` : `+${sec}s ⟳`, side);
                    }
                    this._lastTapTime = 0;
                } else {
                    this._lastTapSide = side;
                    this._lastTapTime = now;
                }
            }, { passive: true });
        }

        this.applySubtitleCSS();

    },

    openSubMenu() {
        const s = Storage.getSettings();
        const { wrap, close } = UI._customModal(`
            <div class="gp-movi-head"><h3 class="modal-title" style="margin:0">Subtitle & Audio Tools</h3><button type="button" class="gp-movi-close ga-dlg-x" aria-label="Close">×</button></div>
            <div class="ga-ext-grid">
                <button type="button" class="ga-ext-btn" id="gaSubEar"><strong>Sync by Ear</strong><span>Heard / Saw offset</span></button>
                <button type="button" class="ga-ext-btn" id="gaSubFile"><strong>Load Local Sub</strong><span>SRT, WebVTT, ASS or SSA</span></button>
                <button type="button" class="ga-ext-btn" id="gaSubFont"><strong>Custom Font</strong><span>Import .ttf / .otf</span></button>
                <button type="button" class="ga-ext-btn" id="gaNightCycle"><strong>Night Mode: ${UI.esc(s.nightMode || 'Off')}</strong><span>Tap to cycle boost</span></button>
            </div>
            <div class="ga-dialog-actions"><button type="button" class="btn-secondary ga-dlg-close">Close</button></div>`);
        wrap.querySelector('.ga-dlg-x')?.addEventListener('click', () => close());
        wrap.querySelector('#gaSubEar').addEventListener('click', () => { close(); this.openSyncByEar(); });
        wrap.querySelector('#gaSubFile').addEventListener('click', () => { close(); this.loadLocalSubtitle(); });
        wrap.querySelector('#gaSubFont').addEventListener('click', () => { close(); this.importCustomFont('sub'); });
        wrap.querySelector('#gaNightCycle').addEventListener('click', () => {
            const modes = ['Off', 'Light', 'Medium', 'Strong'];
            const next = modes[(modes.indexOf(s.nightMode || 'Off') + 1) % modes.length];
            Storage.updateSetting('nightMode', next);
            this.applyAudioSettings();
            UI.toast(`Night Mode: ${next}`, 'info');
            close();
        });
        wrap.querySelector('.ga-dlg-close').addEventListener('click', () => close());
    },

    /* ---------- Try Next Fallback Stream on Error ---------- */
    tryNextFallbackStream() {
        if (typeof App === 'undefined' || !App.streamsState || !App.streamsState.flat) return false;
        const flat = App.streamsState.flat;
        const curUrl = typeof Player !== 'undefined' ? Player.currentUrl : '';
        const idx = flat.findIndex(x => x && x.stream && x.stream.url === curUrl);
        for (let i = idx + 1; i < flat.length; i++) {
            const cand = flat[i];
            if (cand && cand.stream && cand.stream.url && App.isStreamSupported(cand.stream)) {
                UI.toast('Trying next stream automatically…', 'info');
                App.playStreamAt(i);
                return true;
            }
        }
        return false;
    },

    init() {
        this.loadStoredFonts();
        // P / I / ? shortcuts are owned solely by Player.open() keydown handler (js/player/open.js).
    }
};
window.PlayerPlus = PlayerPlus;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => PlayerPlus.init());
} else {
    PlayerPlus.init();
}
