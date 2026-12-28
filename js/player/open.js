// Libmedia owns decoding, rendering and the transport UI. Player.movi is
// the historical name of the app-facing adapter, never a second engine.
let ganimeAVPlayerPromise;
let ganimeAVPlayerClass = null;
let ganimePlayerReleased = Promise.resolve();

const GANIME_LIB_LOAD_TIMEOUT_MS = 15000;
const GANIME_SOURCE_OPEN_TIMEOUT_MS = 18000;
const GANIME_PLAY_START_TIMEOUT_MS = 18000;
const GANIME_RESOLVE_TIMEOUT_MS = 5000;
const GANIME_TEARDOWN_TIMEOUT_MS = 2500;
const GANIME_SEEK_STALL_TIMEOUT_MS = 28000;

function ganimeWait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function ganimeIsManifestUrl(url) {
    const clean = String(url || '').split(/[?#]/)[0].toLowerCase();
    return /\.(m3u8|mpd)$/i.test(clean);
}

function ganimeVodPreloadBytes() {
    const mem = typeof navigator !== 'undefined' ? Number(navigator.deviceMemory || 0) : 0;
    const mobile = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: coarse)').matches;
    return (mobile || (mem > 0 && mem <= 4)) ? 10 * 1024 * 1024 : 16 * 1024 * 1024;
}

function ganimeLoadAVPlayer() {
    if (!ganimeAVPlayerPromise) {
        if (!window.crossOriginIsolated) window.CHEAP_DISABLE_THREAD = true;
        let timer = null;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(Object.assign(new Error('Timed out loading player library'), { name: 'TimeoutError' }));
            }, GANIME_LIB_LOAD_TIMEOUT_MS);
        });
        ganimeAVPlayerPromise = Promise.race([
            import('https://cdn.jsdelivr.net/npm/@libmedia/avplayer-ui@1.4.0/dist/esm/avplayer.js'),
            timeout
        ])
            .then(m => {
                if (typeof m.default !== 'function') throw Error('AVPlayerUI unavailable');
                ganimeAVPlayerClass = m.default;
                return m.default;
            })
            .catch(error => { ganimeAVPlayerPromise = null; throw error; })
            .finally(() => clearTimeout(timer));
    }
    return ganimeAVPlayerPromise;
}

// Codec IDs mirror Libmedia @libmedia/avutil AVCodecID constants.
// MSE is preferred for hardware-friendly H.264/HEVC/AV1 + AAC/MP3 in MP4/MKV/HLS/DASH,
// while WebM/OGV/AVI and non-MSE audio codecs (Opus, Vorbis, AC3, EAC3, FLAC, DTS, PCM)
// route to Libmedia's WebCodecs + WASM decoder pipeline where they play reliably.
const GANIME_MSE_VIDEO_CODECS = new Set([27, 173, 225]); // H264, HEVC, AV1
const GANIME_MSE_AUDIO_CODECS = new Set([86018, 86017]); // AAC, MP3

function ganimeStreamMeta(s) {
    const cp = s?.codecparProxy || (typeof s?.codecpar === 'object' ? s.codecpar : null) || {};
    const type = cp.codecType ?? (s?.mediaType === 'Video' ? 0 : s?.mediaType === 'Audio' ? 1 : s?.mediaType === 'Subtitle' ? 3 : -1);
    return {
        type,
        codecId: cp.codecId ?? 0,
        sampleRate: cp.sampleRate ?? 0,
        channels: cp.chLayout?.nbChannels ?? cp.channels ?? 0
    };
}

function ganimeShouldUseMSE(streams, srcUrl) {
    const cleanUrl = String(srcUrl || '').split(/[?#]/)[0].toLowerCase();
    if (/\.(webm|ogv|ogg|avi|flv)$/i.test(cleanUrl)) return false;
    const list = Array.isArray(streams) ? streams : [];
    const videos = list.map(ganimeStreamMeta).filter(x => x.type === 0);
    const audios = list.map(ganimeStreamMeta).filter(x => x.type === 1);
    if (videos.some(v => v.codecId && !GANIME_MSE_VIDEO_CODECS.has(v.codecId))) return false;
    if (audios.some(a => a.codecId && !GANIME_MSE_AUDIO_CODECS.has(a.codecId))) return false;
    // Safari MSE throws on audio stream switches across differing codec/rate/channel parameters.
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/i.test(ua);
    if (isSafari && audios.length > 1) {
        const first = audios[0];
        if (audios.some(a => a.codecId !== first.codecId || a.sampleRate !== first.sampleRate || a.channels !== first.channels)) {
            return false;
        }
    }
    return true;
}

// Convert WebVTT subtitles to SRT because Libmedia v1.4.0's IWebVttFormat fails
// on VTT files lacking a trailing blank line after the final cue (ret: -2).
function ganimeVttToSrt(vttText) {
    const text = String(vttText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = text.split(/\n{2,}/);
    const out = [];
    let num = 1;
    const normTs = ts => {
        const clean = ts.trim().replace(',', '.');
        const p = clean.split(':');
        let h = '00', m = '00', s = '00.000';
        if (p.length === 3) { h = p[0].padStart(2, '0'); m = p[1].padStart(2, '0'); s = p[2]; }
        else if (p.length === 2) { m = p[0].padStart(2, '0'); s = p[1]; }
        else return null;
        const [sec, ms = '000'] = s.split('.');
        return `${h}:${m}:${sec.padStart(2, '0')},${ms.padEnd(3, '0').slice(0, 3)}`;
    };
    for (const raw of blocks) {
        const block = raw.trim();
        if (!block || /^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(block)) continue;
        const lines = block.split('\n');
        const timingIdx = lines.findIndex(l => l.includes('-->'));
        if (timingIdx < 0) continue;
        const parts = lines[timingIdx].split('-->');
        if (parts.length < 2) continue;
        const start = normTs(parts[0]);
        const end = normTs(parts[1].trim().split(/\s+/)[0]);
        if (!start || !end) continue;
        const body = lines.slice(timingIdx + 1).join('\n').replace(/<\/?[^>]+>/g, '').trim();
        if (!body) continue;
        out.push(`${num++}\n${start} --> ${end}\n${body}`);
    }
    return out.join('\n\n') + (out.length ? '\n' : '');
}

class GAnimeAVPlayer extends HTMLElement {
    constructor() {
        super();
        this.paused = true;
        this.duration = 0;
        this._volume = 1;
        this._rate = 1;
        this._muted = false;
        this._closed = false;
        this._failed = false;
        this._subtitleEnabled = false;
        this._subs = new Set();
        this._queue = Promise.resolve();
        this.requests = new AbortController();
        this._queuedSeekMs = null;
        this._seekTargetSec = null;
        this._seekFlushScheduled = false;
        this._seekInFlight = false;
        this._seekStartedAt = 0;
        this._seekMaskTimer = null;
        this._postSeekUnmask = false;
    }

    connectedCallback() {
        Object.assign(this.style, {display:'block', width:'100%', height:'100%', position:'relative', background:'#000'});
    }

    _clearTimers() {
        clearInterval(this._stallWatch);
        this._stallWatch = null;
        clearTimeout(this._seekMaskTimer);
        this._seekMaskTimer = null;
    }

    _setSeekMask(on) {
        clearTimeout(this._seekMaskTimer);
        this._seekMaskTimer = null;
        this._postSeekUnmask = false;
        this.classList?.toggle?.('gp-seeking-frame', !!on);
    }

    _scheduleSeekUnmask() {
        if (this._closed || this._queuedSeekMs != null || this._seekInFlight) return;
        clearTimeout(this._seekMaskTimer);
        this._postSeekUnmask = true;
        const delay = this.paused ? 120 : 180;
        this._seekMaskTimer = setTimeout(() => {
            this._seekMaskTimer = null;
            this._postSeekUnmask = false;
            if (!this._seeking && this._queuedSeekMs == null && !this._seekInFlight) {
                this.classList?.remove?.('gp-seeking-frame');
            }
        }, delay);
    }

    _teardownEngine(engine) {
        if (!engine) return Promise.resolve();
        const PlayerUI = engine.constructor;
        const context = PlayerUI.audioContext;
        const destroyP = Promise.resolve().then(() => engine.destroy());
        destroyP.catch(() => {});
        return Promise.race([
            destroyP,
            ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)
        ]).catch(() => {}).finally(async () => {
            // Close AudioContext before stopPipelines() sets AVPlayer.audioContext = null,
            // preventing late statechange listeners from reading null.state.
            try {
                if (context && context.state !== 'closed') {
                    const closeP = Promise.resolve(context.close());
                    closeP.catch(() => {});
                    await Promise.race([closeP, ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)]);
                }
            } catch (_) {}
            try {
                const stopP = Promise.resolve(PlayerUI.stopPipelines());
                stopP.catch(() => {});
                await Promise.race([stopP, ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)]);
            } catch (_) {}
        });
    }

    _releaseEngine(waitQueue = false) {
        const engine = this.engine;
        this.engine = null;
        if (!engine) return;
        // Never overlap destroy/stopPipelines with load/play/seek or a replacement engine,
        // and bound teardown so a wedged worker cannot deadlock subsequent Retry/Close.
        ganimePlayerReleased = Promise.resolve(ganimePlayerReleased).catch(() => {})
            .then(() => waitQueue
                ? Promise.race([this._queue.catch(() => {}), ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)])
                : undefined)
            .then(() => this._teardownEngine(engine))
            .catch(() => console.warn('[GAnime] Libmedia teardown failed'));
    }

    _withTimeout(promise, ms, message) {
        // Silence late rejections (e.g. 'ipc port close' after abort/destroy) once timeout wins the race.
        Promise.resolve(promise).catch(() => {});
        let timer = null;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(Object.assign(new Error(message), { name: 'TimeoutError' }));
            }, ms);
        });
        return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
    }

    disconnectedCallback() {
        if (this._closed) return;
        this._closed = true;
        this.requests.abort();
        this._observer?.disconnect();
        this._clearTimers();
        this._queuedSeekMs = null;
        this._seekTargetSec = null;
        try { this._tapButton?.remove(); this._tapButton = null; } catch (_) {}
        this._releaseEngine(true);
    }

    // Libmedia requires sequential async calls. Keep the tail usable after
    // rejection, including when a track or an external subtitle fails.
    enqueue(action, onError = error => this.fail(error)) {
        const next = this._queue.then(() => {
            if (!this._closed && !this._failed) return action(this.engine);
        });
        this._queue = next.catch(error => { if (!this._closed && !this._failed) onError(error); });
        return this._queue;
    }

    emit(name) {
        if (!this._closed) this.dispatchEvent(new Event(name));
    }

    fail(error) {
        if (this._closed || this._failed) return;
        this._failed = true;
        this._loading = null;
        this._clearTimers();
        this._queuedSeekMs = null;
        this._seekTargetSec = null;
        this._seeking = false;
        this._seekStartedAt = 0;
        this._setSeekMask(false);
        try { this._tapButton?.remove(); this._tapButton = null; } catch (_) {}
        const reason = error?.name === 'NotAllowedError' ? 'Browser denied playback permission'
            : error?.name === 'TimeoutError' ? (error.message || 'Timed out waiting for stream response')
            : error?.message === 'CORS blocked' ? 'Cross-origin (CORS) access denied by stream host'
            : typeof error === 'number' ? 'Engine error ' + error
            : (error?.message || 'Check source access, codec support and player assets');
        this.lastFailure = (this._phase || 'Playback') + ' — ' + reason;
        // Abort any hung IO/demux workers immediately rather than waiting for overlay teardown.
        this._releaseEngine(false);
        this.emit('error');
    }

    get currentTime() {
        if (this._seekTargetSec != null && (this._seekFlushScheduled || this._seekInFlight || this._seeking)) {
            return this._seekTargetSec;
        }
        return Number(this.engine?.currentTime || 0) / 1000;
    }
    set currentTime(seconds) {
        if (!this._started || this._closed || this._failed || !Number.isFinite(Number(seconds))) return;
        const clamped = Math.max(0, Number(seconds));
        const ms = BigInt(Math.round(clamped * 1000));
        this._coalescedSeek(ms);
    }

    _coalescedSeek(ms) {
        if (!this._started || this._closed || this._failed) return Promise.resolve();
        const targetMs = typeof ms === 'bigint' ? (ms < 0n ? 0n : ms) : BigInt(Math.max(0, Math.round(Number(ms) || 0)));
        this._queuedSeekMs = targetMs;
        this._seekTargetSec = Number(targetMs) / 1000;
        if (!this._seeking) {
            this._seeking = true;
            this._seekStartedAt = Date.now();
            this._setSeekMask(true);
            this.emit('waiting');
        }
        if (!this._seekFlushScheduled) {
            this._seekFlushScheduled = true;
            this._seekPromise = this.enqueue(engine => this._flushQueuedSeeks(engine));
        }
        return this._seekPromise || Promise.resolve();
    }

    async _flushQueuedSeeks(engine) {
        try {
            while (this._queuedSeekMs != null && !this._closed && !this._failed && engine === this.engine) {
                const target = this._queuedSeekMs;
                this._queuedSeekMs = null;
                this._seekInFlight = true;
                try {
                    const invoke = this._nativeSeek ? this._nativeSeek(target) : engine?.seek?.(target);
                    await Promise.resolve(invoke);
                } finally {
                    this._seekInFlight = false;
                }
            }
        } finally {
            this._seekFlushScheduled = false;
            if (this._queuedSeekMs == null) {
                this._seekTargetSec = null;
                if (!this._seeking) this._scheduleSeekUnmask();
            } else if (!this._closed && !this._failed) {
                this._seekFlushScheduled = true;
                this._seekPromise = this.enqueue(nextEngine => this._flushQueuedSeeks(nextEngine));
            }
        }
    }

    get volume() { return this._started && !this._muted && this.engine ? this.engine.getVolume() : this._volume; }
    set volume(value) {
        this._volume = Math.max(0, Math.min(1, Number(value) || 0));
        if (this._started) this.engine?.setVolume(this._muted ? 0 : this._volume);
    }
    get muted() { return this._muted || this.volume === 0; }
    set muted(value) {
        if (!this._muted && this.volume > 0) this._volume = this.volume;
        this._muted = !!value;
        if (this._started) this.engine?.setVolume(this._muted ? 0 : this._volume);
    }
    get playbackRate() { return this.engine?.getPlaybackRate() || this._rate; }
    set playbackRate(value) {
        this._rate = Number(value) || 1;
        if (this._started) this.engine?.setPlaybackRate(this._rate);
    }

    load() {
        if (!this._loading) this._loading = this.enqueue(() => this.init());
        return this._loading;
    }

    async init() {
        this.emit('waiting');
        this._phase = 'Loading player library';
        const [AVPlayer] = await this._withTimeout(
            Promise.all([ganimeLoadAVPlayer(), ganimePlayerReleased]),
            GANIME_LIB_LOAD_TIMEOUT_MS,
            'Timed out loading player library'
        );
        if (this._closed || this._failed) return;
        const mount = document.createElement('div');
        Object.assign(mount.style, {position:'absolute', inset:'0'});
        mount.inert = true;
        this.appendChild(mount);
        this._phase = 'Initializing player';
        const src = this.getAttribute('src') || '';
        const e = this.engine = new AVPlayer({
            container: mount,
            fullscreenDom: document.getElementById('playerOverlay'),
            preLoadTime: 2,
            checkUseMSE: streams => ganimeShouldUseMSE(streams, src),
            ui: {hasFolder:false, hasHeader:false, hasFooter:true}
        });
        if (typeof e.seek === 'function') {
            this._nativeSeek = e.seek.bind(e);
            e.seek = ms => (this._started ? this._coalescedSeek(ms) : this._nativeSeek(ms));
        }
        // Prevent Libmedia's internal Keyboard handler from double-triggering GAnime shortcuts.
        try { e.keyboard?.destroy?.(); } catch (_) {}
        e.on('played', () => {
            if (this._closed || this._failed || this.engine !== e) return;
            mount.inert = false;
            if (!this._started) {
                if (this._muted || this._volume !== 1) e.setVolume(this._muted ? 0 : this._volume);
                if (this._rate !== 1) e.setPlaybackRate(this._rate);
            }
            this.paused = false;
            this._phase = 'Playback';
            if (!this._started) {
                this._started = true;
                this.duration = Number(e.getDuration()) / 1000;
                this._subtitleEnabled = (e.getSelectedSubtitleStreamId?.() ?? -1) >= 0;
                this.emit('loadedmetadata');
                this.emit('durationchange');
                this.addSubtitles();
                this.emit('trackschange');
            }
            this.emit('play');
            this.emit('playing');
            this.watchPlayback();
            if (this._resumeRequested || (!e.isMSE() && e.isSuspended())) this.promptResume();
            else this._tapButton?.remove();
        });
        e.on('paused', () => { this.paused = true; this.emit('pause'); });
        e.on('ended', () => {
            this.paused = true;
            this._seeking = false;
            this._seekStartedAt = 0;
            this._setSeekMask(false);
            clearInterval(this._stallWatch);
            this.emit('ended');
        });
        e.on('firstAudioRendered', () => { this._audioRendered = true; });
        e.on('firstVideoRendered', () => { this._videoRendered = true; });
        e.on('time', () => {
            if (this._postSeekUnmask && !this._seeking && this._queuedSeekMs == null && !this._seekInFlight) {
                this._setSeekMask(false);
            }
            this.emit('timeupdate');
        });
        e.on('seeking', () => {
            this._seeking = true;
            this._seekStartedAt = this._seekStartedAt || Date.now();
            this._setSeekMask(true);
            this.emit('waiting');
        });
        e.on('seeked', () => {
            this._seeking = false;
            this._seekStartedAt = 0;
            if (this._queuedSeekMs == null && !this._seekInFlight) this._seekTargetSec = null;
            this._scheduleSeekUnmask();
            this.emit('seeked');
        });
        e.on('changed', () => this.emit('trackschange'));
        e.on('streamUpdate', () => this.emit('trackschange'));
        e.on('error', error => { if (this.engine === e) this.fail(error); });
        // MSE may fall back to muted HTMLMediaElement playback before
        // 'played'. isSuspended() only reports the Web Audio context.
        e.on('resume', () => {
            this._resumeRequested = true;
            if (this._started) this.promptResume();
        });
        e.on('audioContextRunning', () => {
            if (!e.isMSE()) this.clearResume();
        });
        this._phase = 'Opening media source';
        // Libmedia IOLoader retryInterval is in seconds (Sleep(seconds)), not milliseconds.
        const ioLoaderOptions = ganimeIsManifestUrl(src)
            ? { retryCount: 2, retryInterval: 0.35 }
            : { preload: ganimeVodPreloadBytes(), retryCount: 2, retryInterval: 0.35 };
        await this._withTimeout(
            e.load(src, { ioLoaderOptions }),
            GANIME_SOURCE_OPEN_TIMEOUT_MS,
            'Timed out opening media source'
        );
        if (this._closed || this._failed || this.engine !== e) return;
        this._preferDecoder = !ganimeShouldUseMSE(e.getStreams?.(), src);
        this._observer = new MutationObserver(() => this.addSubtitles());
        this._observer.observe(this, {childList:true});
        this.emit('canplay');
        this.requireTap('Tap to play', () => this.play());
    }

    _unlockAudioFromGesture() {
        const e = this.engine;
        const Base = e ? Object.getPrototypeOf(e.constructor) : ganimeAVPlayerClass;
        if (!Base) return;
        try {
            if (Base.audioContext && Base.audioContext.state !== 'closed') {
                if (Base.audioContext.state !== 'running') {
                    Base.audioContext.resume().catch(() => {});
                }
            } else if (this._preferDecoder && typeof Base.startAudioPipeline === 'function') {
                // Synchronously constructs AVPlayer.audioContext inside the user tap before async decode startup.
                Base.startAudioPipeline(true).catch(() => {});
                Base.audioContext?.resume?.().catch(() => {});
            }
        } catch (_) {}
    }

    requireTap(label, action) {
        if (this._closed) return;
        this._tapButton?.remove();
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.className = 'gp-start';
        button.addEventListener('click', event => {
            event.stopPropagation();
            this._unlockAudioFromGesture();
            button.remove();
            action();
        }, {once:true});
        this._tapButton = button;
        this.appendChild(button);
    }

    clearResume() {
        this._resumeRequested = false;
        if (this._started) this._tapButton?.remove();
    }

    promptResume() {
        this.requireTap('Tap to enable audio', () => {
            this.enqueue(async e => {
                await e.resume();
                if (!e.isMSE() && e.isSuspended()) this.promptResume();
                else this.clearResume();
            }, () => this.promptResume());
        });
    }

    play() {
        if (!this._loading) return this.load();
        return this.enqueue(async e => {
            if (!this._started) {
                this._phase = 'Starting playback';
                this.emit('waiting');
            }
            if (this.paused) {
                const startPlay = e.play();
                if (!this._started) {
                    await this._withTimeout(startPlay, GANIME_PLAY_START_TIMEOUT_MS, 'Timed out starting playback');
                } else {
                    await startPlay;
                }
            }
            if (!this._closed && !this._failed && this._started && !e.isMSE() && e.isSuspended()) this.promptResume();
        }, error => {
            if (error?.name === 'NotAllowedError') {
                this.emit('canplay');
                this.requireTap('Tap to play', () => this.play());
            }
            else this.fail(error);
        });
    }

    pause() {
        return this.enqueue(e => {
            if (this._started && !this.paused) return e.pause();
        });
    }

    watchPlayback() {
        clearInterval(this._stallWatch);
        let last = this.currentTime, stalled = 0, seekWarned = false, seekFailed = false;
        this._stallWatch = setInterval(() => {
            const e = this.engine;
            if (!e || this._closed || this._failed || document.hidden) {
                stalled = 0;
                seekWarned = false;
                seekFailed = false;
                return;
            }
            if (this._seeking) {
                const seekAge = this._seekStartedAt ? Date.now() - this._seekStartedAt : 0;
                if (seekAge >= 8000 && !seekWarned) {
                    seekWarned = true;
                    this.emit('stalled');
                }
                if (seekAge >= GANIME_SEEK_STALL_TIMEOUT_MS && !seekFailed) {
                    seekFailed = true;
                    this._stalledAt = this.currentTime;
                    this.lastFailure = 'Seeking — Timed out buffering seek position';
                    this.emit('error');
                }
                stalled = 0;
                return;
            }
            seekWarned = false;
            seekFailed = false;
            const now = this.currentTime;
            if (this.paused || Math.abs(now - last) > 0.05 || (this.duration && now >= this.duration - 0.1)) {
                stalled = 0;
                last = now;
                return;
            }
            if (++stalled === 5) {
                this.emit('stalled');
                if (this._resumeRequested || (!e.isMSE() && e.isSuspended())) this.promptResume();
            }
            if (stalled === 15 && !this._resumeRequested && (e.isMSE() || !e.isSuspended())) {
                this._stalledAt = now;
                this.lastFailure = 'Clock stopped at ' + now.toFixed(2) + ' s · ' +
                    (e.isMSE() ? 'MSE' : 'decoder') + ' · first audio frame ' +
                    !!this._audioRendered + ' · first video frame ' + !!this._videoRendered;
                this.emit('error');
            }
        }, 1000);
    }

    async _loadSubtitleInput(engine, {source, lang, title}) {
        const isVttUrl = typeof source === 'string' && /\.vtt(?:[?#]|$)/i.test(source);
        const isVttFile = source instanceof File && /\.vtt$/i.test(source.name || '');
        if (isVttUrl || isVttFile) {
            let raw = '';
            if (isVttFile) {
                raw = await source.text();
            } else {
                const resp = await fetch(source, {signal: this.requests.signal, mode: 'cors', credentials: 'omit'});
                if (!resp.ok) throw Error('Subtitle HTTP ' + resp.status);
                raw = await resp.text();
            }
            const srtText = ganimeVttToSrt(raw);
            if (!srtText.trim()) throw Error('Empty WebVTT subtitle');
            const name = ((isVttFile ? source.name : 'external.vtt') || 'external.vtt').replace(/\.vtt$/i, '.srt');
            const srtFile = new File([srtText], name, {type: 'text/plain'});
            return engine.loadExternalSubtitle({source: srtFile, lang, title});
        }
        return engine.loadExternalSubtitle({source, lang, title});
    }

    addSubtitles() {
        if (!this._started || this._closed) return;
        for (const track of this.querySelectorAll(':scope > track[src]')) {
            if (!track.src || this._subs.has(track.src)) continue;
            this._subs.add(track.src);
            this.enqueue(async e => {
                const result = await this._loadSubtitleInput(e, {source:track.src, lang:track.srclang, title:track.label});
                if (result !== 0) throw Error('Subtitle load failed');
                this.emit('trackschange');
            }, () => {
                this._subs.delete(track.src);
                this.emit('trackerror');
            });
        }
    }

    async tracks(audio) {
        const e = this.engine;
        if (!this._started || !e) return [];
        const enabled = audio || this._subtitleEnabled;
        const kind = audio ? 'Audio' : 'Subtitle';
        if (e.isHls() || e.isDash()) {
            // Manifest selectors take rendition indices, never demux stream IDs.
            const info = await (audio ? e.getAudioList() : e.getSubtitleList());
            return (info?.list || []).map((item, id) => ({
                id, language:item.lang || '', codec:item.codec,
                label:item.lang || kind + ' ' + (id + 1),
                active:enabled && id === info.selectedIndex
            }));
        }
        const targetType = audio ? 1 : 3;
        const selected = audio ? e.getSelectedAudioStreamId() : e.getSelectedSubtitleStreamId();
        return e.getStreams().filter(s => ganimeStreamMeta(s).type === targetType)
            .map(({id, metadata = {}}, index) => ({
                id, language:metadata.language || metadata.languageString || '',
                label:metadata.title || metadata.languageString || metadata.language || metadata.name || kind + ' ' + (index + 1),
                active:enabled && id === selected
            }));
    }

    getAudioTracks() { return this.tracks(true); }
    getSubtitleTracks() { return this.tracks(false); }
    async getVideoTracks() {
        const e = this.engine;
        if (!this._started || !e || !(e.isHls() || e.isDash())) return [];
        const info = await e.getVideoList().catch(() => null);
        return (info?.list || []).map((item, id) => ({
            id,
            width: item.width || 0,
            height: item.height || 0,
            bitrate: item.bandwidth || item.bitrate || 0,
            codecs: item.codecs || '',
            label: (item.height ? item.height + 'p' : 'Level ' + (id + 1)) + (item.bandwidth ? ' (' + Math.round(item.bandwidth / 1000) + ' kbps)' : ''),
            active: id === info.selectedIndex
        }));
    }

    selectAudioTrack(id) {
        if (this._started) return this.enqueue(e => e.selectAudio(Number(id)), () => this.emit('trackerror'));
    }

    selectVideoTrack(id) {
        if (this._started) return this.enqueue(e => e.selectVideo(Number(id)), () => this.emit('trackerror'));
    }

    selectSubtitleTrack(id) {
        if (this._started) return this.enqueue(async e => {
            if (id != null) {
                const target = Number(id);
                const isManifest = e.isHls() || e.isDash();
                if (isManifest || e.getSelectedSubtitleStreamId?.() !== target) {
                    await e.selectSubtitle(target);
                }
            }
            if (this._closed) return;
            e.setSubtitleEnable(id != null);
            this._subtitleEnabled = id != null;
        }, () => this.emit('trackerror'));
    }
}

if (!customElements.get('ganime-libmedia')) customElements.define('ganime-libmedia', GAnimeAVPlayer);

// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async open(url, label, streamObj) {
        if (!url || !/^https?:\/\//i.test(url)) return;
        this.destroyInstance();
        const gen = this._claimGen();
        const profile = Storage.getActiveProfileId();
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
           unavailable (iOS WKWebView) — elsewhere Libmedia's own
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
            <button id="aniskipBtn"></button>
            <div id="playerMsg" class="player-msg hidden"></div>
            <div class="gp-movi-pop" id="gpMoviEp"></div>
            <div class="gp-src-back" id="gpSrcBack"></div>`;
        if (document.getElementById('gpFsBtn')) document.getElementById('gpFsBtn').addEventListener('click', () => { this._toggleVideoFullscreen(); this._wakeTopBar(); });
        if (document.getElementById('gpBack')) document.getElementById('gpBack').addEventListener('click', () => this.close());
        if (document.getElementById('gpExt')) document.getElementById('gpExt').addEventListener('click', () => this.openInM3U());
        if (document.getElementById('gpMoviEpBtn')) document.getElementById('gpMoviEpBtn').addEventListener('click', () => this.toggleEpisodes());
        if (document.getElementById('gpMoviSrcBtn')) document.getElementById('gpMoviSrcBtn').addEventListener('click', () => this.toggleSources());
        if (typeof PlayerPlus !== 'undefined') {
            PlayerPlus.attachOverlayControls();
            PlayerPlus.updateMediaSession(t, ep);
        }

        if (this._keyHandler) document.removeEventListener('keydown', this._keyHandler);
        this._keyHandler = (ev) => {
            const ov = document.getElementById('playerOverlay');
            if (!ov || ov.classList.contains('hidden')) return;
            if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
            if (ev.target?.isContentEditable) return;
            this._wakeTopBar();
            if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
            const k = ev.key;
            if (k === 'Escape') {
                if (this._sourcesOpen) { ev.preventDefault(); this.closeSources(); }
                else if (this._episodesOpen) { ev.preventDefault(); this.closeEpisodes(); }
                else if (document.fullscreenElement || document.webkitFullscreenElement) {
                    ev.preventDefault();
                    try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch(() => {}); } catch (e) {}
                } else if (ov.classList.contains('gp-pseudo-fs')) {
                    ev.preventDefault();
                    this._setPseudoFs(false);
                } else {
                    ev.preventDefault();
                    this.close();
                }
            } else if (k === ' ' || k === 'k' || k === 'K') { ev.preventDefault(); this.togglePlay();
            } else if (k === 'ArrowLeft') { ev.preventDefault(); this.seekBy(-this._seekInterval());
            } else if (k === 'ArrowRight') { ev.preventDefault(); this.seekBy(this._seekInterval());
            } else if (k === 'j' || k === 'J') { ev.preventDefault(); this.seekBy(-10);
            } else if (k === 'l' || k === 'L') { ev.preventDefault(); this.seekBy(10);
            } else if (k === 'ArrowUp') { ev.preventDefault(); this.adjustVolume(0.1);
            } else if (k === 'ArrowDown') { ev.preventDefault(); this.adjustVolume(-0.1);
            } else if (k === 'm' || k === 'M') { ev.preventDefault(); this.toggleMute();
            } else if (k === 'f' || k === 'F') { ev.preventDefault(); this.toggleFullscreen();
            } else if (k === 'c' || k === 'C') { ev.preventDefault(); this.cycleSubtitle();
            } else if (k === 'n' || k === 'N') { ev.preventDefault(); this.nextEpisode();
            } else if (k === 'e' || k === 'E') { ev.preventDefault(); this.toggleEpisodes();
            } else if (k === 's' || k === 'S') { ev.preventDefault(); this.toggleSources();
            } else if ((k === 'p' || k === 'P') && typeof PlayerPlus !== 'undefined') { ev.preventDefault(); PlayerPlus.togglePiP();
            } else if ((k === 'i' || k === 'I') && typeof PlayerPlus !== 'undefined') { ev.preventDefault(); PlayerPlus.showPlaybackInfo();
            } else if (k === '?' && typeof PlayerPlus !== 'undefined') { ev.preventDefault(); PlayerPlus.openShortcuts(); }
        };
        document.addEventListener('keydown', this._keyHandler);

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
        overlay.classList.remove('gp-buffering');
        this._wakeTopBar();
        this._autoMarked = false;
        this._playedSecs = 0;
        this._playedBase = 0;
        this._lastTickCur = null;
        this._skipIntervals = [];
        this._autoSkippedKeys = new Set();
        this._aniskipFetched = false;
        this._moviTracks = null;
        this._rawUrl = url;
        /* Boot: null, NOT 'off' — do not disable Libmedia's own soft-sub
           track before auto-select runs (Fix 3). */
        this._subChoice = null;
        this._subManual = false;
        this._streamObj = streamObj || null;
        this._streamSubs = [];
        this._mergeSubs(this._normalizeSubs(streamObj && streamObj.subtitles, 'Stream'));

        // Libmedia is the only active playback engine.
        const container = document.getElementById('moviContainer');
        if (!container) return;
        const mp = document.createElement('ganime-libmedia');
        (this._streamSubs || []).forEach(sub => { try { mp.appendChild(this._makeTrackEl(sub)); } catch(e) {} });
        container.appendChild(mp);
        this.movi = mp;
        /* Torrentio resolve: /resolve/ links are redirects the
           browser player cannot follow (generic "can't load"
           error), while direct links play fine. Resolve first
           via the relay — it returns only the Location header,
           video never passes through it — and hand Libmedia the
           final URL. Any failure keeps the original link.
           Placed AFTER the fullscreen request above (that call
           must stay inside the click gesture) and BEFORE Libmedia
           gets its src below. currentUrl/_rawUrl stay the
           original link (sources list, external handoff, copy). */
        let playUrl = url;
        if (url.startsWith('https://torrentio.strem.fun/resolve/')) {
            try {
                const relay = (typeof Config !== 'undefined' && Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
                if (relay) {
                    const rc = new AbortController();
                    mp.requests?.signal?.addEventListener?.('abort', () => rc.abort(), { once: true });
                    const rt = setTimeout(() => rc.abort(), GANIME_RESOLVE_TIMEOUT_MS);
                    try {
                        const r = await fetch(relay + '/resolve', {
                            method: 'POST', signal: rc.signal,
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ url }),
                        });
                        const d = await r.json().catch(() => ({}));
                        if (r.ok && typeof d.location === 'string' && d.location.startsWith('https://')) playUrl = d.location;
                    } finally {
                        clearTimeout(rt);
                    }
                }
            } catch (e) { /* fall back to the original link */ }
        }
        /* Closed while waiting for the CDN? Do not start playback
           on a torn-down player. */
        if (!this._genLive(gen) || this.movi !== mp || this.currentUrl !== url) return;
        if (profile !== Storage.getActiveProfileId()) return this.close();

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
        const active = () => this._genLive(gen) && this.movi === mp;
        const ready = () => { if (active()) overlay.classList.remove('gp-buffering'); };
        const update = ended => {
            if (!active() || profile !== Storage.getActiveProfileId()) return;
            ready();
            if (mp._stalledAt != null && Math.abs(mp.currentTime - mp._stalledAt) > 0.05) {
                mp._stalledAt = null;
                mp._diagnosing = false;
                if (document.getElementById('gpLibError')) this._hideMsg();
            }
            this._onTimeUpdate(t, ep, settings, ended, gen);
            record(ended);
        };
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
            if (typeof PlayerPlus !== 'undefined') PlayerPlus.applyAudioSettings();
            this._fetchAniskipOnce(t, ep, gen);
            this._onTracksReady(null, gen);
        };
        const onErr = () => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            ready();
            if (mp._diagnosing && document.getElementById('gpLibError')) return;
            this._showMsg(
                '<div><b>Could not play this source in the browser player.</b></div>' +
                '<p id="gpLibError" style="margin:8px 0;overflow-wrap:anywhere"></p>' +
                '<p id="gpLibNetwork" style="font-size:12px;opacity:.85">Checking source access…</p>' +
                '<div class="player-msg-actions">' +
                '<button class="btn-primary" type="button" onclick="Player.open(Player.currentUrl, Player.currentLabel, Player._streamObj)">Retry</button>' +
                '<button class="btn-secondary" type="button" onclick="Player.toggleSources()">Sources</button>' +
                '<button class="btn-secondary" type="button" onclick="typeof PlayerPlus!==\'undefined\'?PlayerPlus.openExternalPicker():Player.openInM3U()">External</button>' +
                '<button class="btn-secondary" type="button" onclick="Player.close()">Close</button>' +
                '</div>'
            );
            document.getElementById('playerMsg')?.classList.add('gp-failure');
            const detail=document.getElementById('gpLibError');
            if(detail)detail.textContent=mp.lastFailure||'Unknown playback error';
            mp._diagnosing=true;
            const probeUrl=mp.getAttribute('src');
            const controller=new AbortController();
            mp.requests?.signal?.addEventListener?.('abort', () => controller.abort(), {once:true});
            const timer=setTimeout(()=>controller.abort(),6000);
            fetch(probeUrl,{headers:{Range:'bytes=0-1023'},signal:controller.signal,mode:'cors',credentials:'omit'})
                .then(r=>{const el=document.getElementById('gpLibNetwork');if(this._genLive(gen)&&el)el.textContent='Source HTTP '+r.status+' · '+(r.headers.get('content-type')||'unknown type')+(r.status===206?' · range request succeeded':r.status===200?' · range not confirmed':'');return r.body?.cancel();})
                .catch(async e=>{
                    const el=document.getElementById('gpLibNetwork');
                    if(!this._genLive(gen)||!el)return;
                    if(e.name==='AbortError'){el.textContent='Source check timed out.';return;}
                    try{
                        await fetch(probeUrl,{method:'HEAD',mode:'no-cors',credentials:'omit',signal:controller.signal});
                        if(this._genLive(gen)&&el)el.textContent='Host reached, but cross-origin (CORS) access is blocked for browser playback. Try another source or External Player.';
                    }catch(_){
                        if(this._genLive(gen)&&el)el.textContent='Source fetch blocked or unreachable (network/CORS).';
                    }
                })
                .finally(()=>clearTimeout(timer));
        };
        // A single abort signal removes every session listener on disconnect.
        const listen = (name, handler) => mp.addEventListener(name, handler, {signal:mp.requests.signal});
        listen('timeupdate', () => update(false));
        listen('ended', () => update(true));
        listen('trackschange', onTracks);
        listen('loadedmetadata', onMeta);
        listen('error', onErr);
        listen('canplay', ready);
        listen('playing', () => { ready(); this._wakeTopBar(); });
        listen('pause', () => { ready(); record(false, true); this._wakeTopBar(); });
        listen('seeked', () => { ready(); verifyResume(); });
        listen('waiting', () => overlay.classList.add('gp-buffering'));
        listen('stalled', () => overlay.classList.add('gp-buffering'));
        listen('trackerror', () => {
            if (this._genLive(gen) && this.movi === mp) this._showMsg('This track could not be loaded.', 3500);
        });
        mp.setAttribute('src', playUrl);
        mp.load();
        if (!t?.demo) this.loadAddonSubs(t, ep, gen);
    },

});
