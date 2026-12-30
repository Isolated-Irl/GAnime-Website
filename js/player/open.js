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

function ganimeVodPreloadBytes(nav) {
    // iPad Safari single-thread WASM + Range pressure: the 10MB
    // constrained preload amplified open failures; back to 5MB.
    if (ganimeIsIOSDevice(nav)) return 5 * 1024 * 1024;
    const mem = typeof navigator !== 'undefined' ? Number(navigator.deviceMemory || 0) : 0;
    const mobile = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: coarse)').matches;
    return (mobile || (mem > 0 && mem <= 4)) ? 10 * 1024 * 1024 : 16 * 1024 * 1024;
}

/* Source-open timeout scales with stream size/quality: a 14GB 2160p
   cold start legitimately needs longer than the 18s normal budget
   (regression: it played pre-timeout, then timed out twice).
   Hung normal streams still fail clean at 18s. */
function ganimeSourceOpenTimeoutMs(streamObj, url) {
    const text = [streamObj?.name, streamObj?.title, streamObj?.description, url]
        .filter(Boolean).join(' ');
    const size = /(\d+(?:\.\d+)?)\s*(GB|MB)\b/i.exec(text);
    const gb = size ? parseFloat(size[1]) * (/gb/i.test(size[2]) ? 1 : 1 / 1024) : 0;
    if (gb >= 8 || /\b(4320p|8k|2160p|4k)\b/i.test(text)) return 60000;
    if (gb >= 4 || /\b1440p\b/i.test(text)) return 45000;
    if (gb >= 2) return 30000;
    return GANIME_SOURCE_OPEN_TIMEOUT_MS;
}


/* iPad/iPhone Safari: native <video> plays MP4/HLS progressively
   without CORS, so route those there on iOS. MKV/WebM/AV1 cannot
   play natively, but Libmedia often plays them on iPad (user
   evidence: Black Clover S2 MKV played on test-material), so try
   Libmedia first — guidance only after an actual failure, never a
   blanket pre-play block (bc16adb regression). */
function ganimeIsIOSDevice(nav) {
    const n = nav || (typeof navigator !== 'undefined' ? navigator : {});
    const ua = n.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (n.platform === 'MacIntel' && Number(n.maxTouchPoints || 0) > 1);
}
/* Native fallback isolation (upstream comparison): OFF by default on
   test-nounou so it cannot mask Libmedia failures. Re-enable only
   explicitly: ?ganimeNativeFallback=on (also 1/true). Single active
   engine architecture preserved; native code retained behind flag. */
function ganimeNativeFallbackEnabled(search) {
    const s = search != null ? String(search)
        : (typeof location !== 'undefined' ? location.search : '');
    try {
        const v = new URLSearchParams(s.startsWith('?') ? s.slice(1) : s).get('ganimeNativeFallback');
        return /^(on|1|true)$/i.test(v || '');
    } catch (_) { return false; }
}
function ganimeNativeRoute(url, streamObj, nav, search) {
    if (!ganimeNativeFallbackEnabled(search)) return 'libmedia';
    if (!ganimeIsIOSDevice(nav)) return 'libmedia';
    const clean = String(url || '').split(/[?#]/)[0].toLowerCase();
    const text = [streamObj?.name, streamObj?.title, streamObj?.description, clean]
        .filter(Boolean).join(' ').toLowerCase();
    if (/\.(mkv|webm|avi|ogv|ogg|flv|m2ts|ts)$/.test(clean) || /\b(mkv|webm|avi|av1|vp9)\b/.test(text)) return 'libmedia';
    return 'native'; // mp4/mov/m4v/m3u8 and unknown containers: native progressive attempt
}
function ganimeFriendlyFailure(error, phase) {
    const raw = typeof error === 'string' ? error : (error?.message || '');
    try { if (raw) console.warn('[GAnime] player failure', phase || '', raw); } catch (_) {}
    if (error?.name === 'NotAllowedError') return 'Browser denied playback permission. Tap play again.';
    if (error?.name === 'TimeoutError') return (raw || 'Timed out waiting for stream response') + '. Try another source.';
    if (raw === 'CORS blocked') return 'Browser access was blocked by the source.';
    if (/ret:\s*-2097152\b/.test(raw)) return /last IPC exception:/i.test(raw) ? 'Libmedia worker request failed (see engine exception below).' : 'Libmedia worker request failed. The original engine exception is needed to identify the cause.';
    if (/ret:\s*-?\d+|taskId|AVPlayer\.ts|open stream failed/i.test(raw)) {
        return 'Libmedia could not open this source. The engine error and network probe are separate; neither alone identifies the cause.';
    }
    if (/cors|cross-origin|range/i.test(raw)) return 'Media request failed; check source permissions and byte-range responses.';
    if (/decode|codec|not supported/i.test(raw)) return 'This codec/container is not supported by this browser. Try an MP4/H.264 source or External player.';
    return 'Check source access, codec support and player assets. Try another source.';
}

/* Track (audio/subtitle) failures must never kill video playback:
   user evidence test-material iPad played ~7s, then stopped with
   "could not load track" when external/auto-selected tracks loaded. */
/* Preserve original Libmedia error codes/messages for diagnostics.
   Friendly UI text is separate; never reduce failure to generic only. */
function ganimeErrorDiagnostic(error, phase) {
    const raw = typeof error === 'number' ? 'ret: ' + error
        : (error?.message || String(error || 'unknown error'));
    const ret = /ret:\s*(-?\d+)/.exec(raw)?.[1] || null;
    return { phase: phase || null, raw, ret, name: error?.name || null,
        code: error?.code ?? null, at: new Date().toISOString() };
}
function ganimeBlockedSeekMessage(io, initiator) {
    if (initiator === 'resume-restore') return 'This source cannot seek. Playing from the start; saved resume kept.';
    if (io?.contentRangeNull) return 'Seeking is unavailable — server omitted the Content-Range header. Playback continues.';
    if (io?.rangeDowngradeReason === 'probe-200') return 'Seeking is unavailable — server returned HTTP 200 without byte ranges. Playback continues.';
    if (io?.acceptRanges === 'none') return 'Seeking is unavailable — server disabled byte ranges (Accept-Ranges: none). Playback continues.';
    return 'Seeking is unavailable — server did not confirm byte ranges. Playback continues.';
}
function ganimeFormatPlayerError(diag = {}, snap = {}, retryInfo = {}) {
    const d = diag || {};
    const io = snap?.io || d.io || {};
    const nv = snap?.nativeVideo || snap?.nativeAudio || {};
    const retNum = d.ret != null ? Number(d.ret) : (typeof d.code === 'number' && d.code < 0 ? d.code : null);
    const nativeCode = d.nativeErrorCode ?? nv.errorCode ?? null;
    const http = [io.httpStatus, io.sizeProbeStatus, io.headStatus, d.resolutionStatus]
        .map(v => Number(v || 0)).find(v => v >= 400) || null;
    const rawHttpPhase = io.httpPhase === 'size-HEAD' ? 'HEAD' : io.httpPhase === 'size-GET' ? 'size probe' : io.httpPhase;
    const netStage = io.headErr === 'TypeError' ? 'HEAD'
        : io.sizeProbeErr === 'TypeError' ? 'probe'
        : io.mediaOpenErr === 'TypeError' ? 'media-GET'
        : d.resolutionErr === 'TypeError' ? 'resolution'
        : (d.name === 'TypeError' ? (rawHttpPhase || 'network') : null);
    const timeoutPhase = io.ioTimeoutPhase || (d.name === 'TimeoutError' ? 'startup' : null);
    const elapsedMs = d.elapsed ?? io.mediaOpenElapsedMs ?? io.sizeProbeElapsedMs ?? io.headElapsedMs ?? null;
    const elapsedSec = elapsedMs != null ? (Math.round(Number(elapsedMs) / 100) / 10).toFixed(1) + 's' : null;
    let headline = 'Could not play this source in the browser player.';
    let tag = d.name || 'PlaybackError';
    if (nativeCode === 3 || d.name === 'MediaDecodeError') {
        headline = 'Browser could not decode this video/audio stream.';
        tag = 'MEDIA_ERR_DECODE (3)';
    } else if (nativeCode === 4 || d.name === 'MediaSourceNotSupportedError') {
        headline = 'This container or codec is not supported by this browser.';
        tag = 'MEDIA_ERR_SRC_NOT_SUPPORTED (4)';
    } else if (nativeCode === 2 || d.name === 'MediaNetworkError') {
        headline = 'Media playback interrupted by a browser network error.';
        tag = 'MEDIA_ERR_NETWORK (2)';
    } else if (http) {
        const reason = http === 403 ? 'access denied or expired token'
            : http === 404 || http === 410 ? 'file not found or expired'
            : http === 429 ? 'rate-limited by server'
            : http >= 500 ? 'upstream server error' : 'request rejected';
        headline = `Source returned HTTP ${http} (${reason}).`;
        tag = `HTTP ${http}`;
    } else if (netStage) {
        headline = netStage === 'network'
            ? 'Network or CORS request blocked.'
            : `Network or CORS request blocked during ${netStage}.`;
        tag = netStage === 'network' ? 'TypeError · Network' : `TypeError · ${netStage}`;
    } else if (timeoutPhase) {
        const phaseLabel = { head: 'HEAD 10s', 'size-probe': 'probe 10s', 'media-open': 'media-open 15s', 'body-read': 'body-read 15s', startup: 'startup' }[timeoutPhase] || timeoutPhase;
        headline = timeoutPhase === 'startup'
            ? `Timed out waiting to start playback${elapsedSec ? ` (${elapsedSec})` : ''}.`
            : `Stream timed out during ${phaseLabel}${elapsedSec ? ` after ${elapsedSec}` : ''}.`;
        tag = `Timeout · ${timeoutPhase}${elapsedSec ? ' · ' + elapsedSec : ''}`;
    } else if (retNum === -1048573) {
        headline = 'Stream ended early or IO read was aborted (-1048573).';
        tag = 'AVPlayer -1048573';
    } else if (retNum === -2097152) {
        headline = 'Libmedia worker request failed (-2097152).';
        tag = 'AVPlayer -2097152';
    } else if (retNum != null && retNum < 0) {
        headline = `Player engine failed with code ${retNum}.`;
        tag = `AVPlayer ${retNum}`;
    }
    const stage = (netStage && netStage !== 'network' ? netStage : null) || timeoutPhase || rawHttpPhase || d.phase || 'Playback';
    const errCode = nativeCode != null ? `MediaError #${nativeCode}` : (retNum != null ? `ret ${retNum}` : (d.name || 'Error'));
    const details = [
        ['Stage', String(stage)],
        ['HTTP', http ? String(http) : (io.httpStatus ? String(io.httpStatus) : '—')],
        ['Range', io.rangeEvidence || (io.supportRange === false ? 'unsupported' : '—')],
        ['Error / Code', String(errCode)],
        ['Pipeline', snap?.mse === true ? 'MSE (<video>)' : snap?.mse === false ? 'Decoder (<canvas>)' : '—'],
        ['Elapsed', elapsedSec || '—'],
        ['Auto-Retry', retryInfo?.attempt ? `${retryInfo.attempt}/1 (${retryInfo.reason || 'retried'})` : '0/1']
    ];
    const debugText = JSON.stringify({ headline, tag, stage, http: http || io.httpStatus || null, rangeEvidence: io.rangeEvidence || null, errCode, mse: snap?.mse ?? null, elapsedMs, autoRetryAttempt: retryInfo?.attempt || 0, autoRetryReason: retryInfo?.reason || null, build: d.build || null }, null, 2);
    return { headline, tag, details, debugText };
}
function ganimeShouldAutoRetry({ count = 0, started = false, closed = false, switching = false, engine = null, diag = {}, snap = {} } = {}) {
    if (closed || switching) return { retry: false, reason: 'aborted-or-closed' };
    if (engine?.stopPending || engine?.ganimeRecoveryClosed) return { retry: false, reason: 'aborted-or-closed' };
    if (count >= 1) return { retry: false, reason: 'retry-cap' };
    if (started) return { retry: false, reason: 'already-started' };
    const io = snap?.io || diag?.io || {};
    const nv = snap?.nativeVideo || snap?.nativeAudio || {};
    const nativeCode = diag?.nativeErrorCode ?? nv?.errorCode ?? null;
    const raw = String(diag?.raw || '');
    if ([3, 4].includes(nativeCode) || diag?.name === 'MediaDecodeError' || diag?.name === 'MediaSourceNotSupportedError' || /decode|codec|not supported/i.test(raw)) {
        return { retry: false, reason: 'codec-unsupported' };
    }
    const statuses = [io.httpStatus, io.headStatus, io.sizeProbeStatus, diag?.resolutionStatus].map(v => Number(v || 0));
    const permHttp = statuses.find(v => [401, 403, 404, 410].includes(v));
    if (permHttp) return { retry: false, reason: 'permanent-http' };
    const transHttp = statuses.find(v => [429, 502, 503, 504].includes(v));
    if (transHttp) return { retry: true, reason: 'http-' + transHttp };
    const isTypeErr = diag?.name === 'TypeError' || io.headErr === 'TypeError' || io.mediaOpenErr === 'TypeError' || diag?.resolutionErr === 'TypeError';
    if (isTypeErr && !(Number(io.ioStallRetryCount || 0) > 0)) {
        return { retry: true, reason: 'transient-typeerror' };
    }
    if ((diag?.name === 'TimeoutError' || io.ioTimeoutPhase) && Number(io.ioStallRetryCount || 0) < 2) {
        return { retry: true, reason: 'transient-timeout' };
    }
    const retNum = diag?.ret != null ? Number(diag.ret) : (typeof diag?.code === 'number' ? diag.code : null);
    if (retNum === -1048573) {
        return { retry: true, reason: 'transient-eof' };
    }
    return { retry: false, reason: 'non-transient' };
}
/* Safari MSE/MMS capability snapshot (code-path verification; real
   device verdict still required). MMS = ManagedMediaSource (iOS 17+). */
function ganimeMediaCapabilities(win) {
    const w = win || (typeof window !== 'undefined' ? window : {});
    const mse = typeof w.MediaSource !== 'undefined';
    const mms = typeof w.ManagedMediaSource !== 'undefined';
    const probe = (Ctor, type) => {
        try { return !!(Ctor && typeof Ctor.isTypeSupported === 'function' && Ctor.isTypeSupported(type)); }
        catch (_) { return false; }
    };
    const MS = w.MediaSource, MMS = w.ManagedMediaSource;
    return {
        mse, managedMediaSource: mms,
        h264AacMp4: probe(MS, 'video/mp4; codecs="avc1.640028,mp4a.40.2"') || probe(MMS, 'video/mp4; codecs="avc1.640028,mp4a.40.2"'),
        hevcMp4: probe(MS, 'video/mp4; codecs="hvc1.1.6.L120.90"') || probe(MMS, 'video/mp4; codecs="hvc1.1.6.L120.90"'),
        webCodecsVideo: typeof w.VideoDecoder !== 'undefined',
        webCodecsAudio: typeof w.AudioDecoder !== 'undefined',
        crossOriginIsolated: !!w.crossOriginIsolated,
        sharedArrayBuffer: typeof w.SharedArrayBuffer !== 'undefined',
        wasmSimd: (() => { try { return typeof WebAssembly !== 'undefined' && WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11])); } catch (_) { return false; } })()
    };
}
function ganimeIsTrackError(error) {
    const raw = typeof error === 'string' ? error : (error?.message || '');
    return /subtitle|caption|audio track|track.*(load|select|fail)|loadExternalSubtitle|selectAudio|selectSubtitle|select audio stream|safari not support switch stream in mse/i.test(raw);
}

/* Engine selection (test-nounou experimental): DEFAULT is patched
   Libmedia v1.4.0 + upstream PRs #77 #78 #79 #82 #85 #93 #94,
   vendored at vendor/libmedia-patched/ (matching chunks/workers/
   WASM beside avplayer.js, LGPL-3.0). Original published v1.4.0
   retained as comparison baseline only:
   ?ganimeLibmedia=v140 loads CDN 1.4.0. Single active engine;
   patched-load failure never silently falls back (would mask A/B). */
const GANIME_LIBMEDIA_BUILD = 'patched-1.4.0+pr77,78,79,82,85,93,94+ipc,size,lazycues,p2ui7';
function ganimeLibmediaUrl(search) {
    const s = search != null ? String(search)
        : (typeof location !== 'undefined' ? location.search : '');
    let v = null;
    try { v = new URLSearchParams(s.startsWith('?') ? s.slice(1) : s).get('ganimeLibmedia'); } catch (_) {}
    return v === 'v140'
        ? 'https://cdn.jsdelivr.net/npm/@libmedia/avplayer-ui@1.4.0/dist/esm/avplayer.js'
        : new URL('vendor/libmedia-patched/avplayer.js?build=p2ui7', typeof document !== 'undefined' && document.baseURI ? document.baseURI : (typeof location !== 'undefined' ? location.href : 'https://example.invalid/')).href;
}
/* Honest source-probe classification. A diagnostic 206 only proves
   one small range request succeeded — not sustained transfer,
   later ranges, or demux. An opaque no-cors HEAD success proves
   only reachability; it cannot confirm CORS is the cause. */
function ganimeProbeMessage(kind, status, contentType) {
    if (kind === 'range' && status === 206) return 'Diagnostic range probe: HTTP 206 ' + (contentType || 'unknown type') + ' — one small range worked; sustained transfer/demux may still fail (interrupted reads, later ranges, Matroska init).';
    if (kind === 'range' && status === 200) return 'Diagnostic range probe: HTTP 200 ' + (contentType || 'unknown type') + ' — no partial response. Manifests may legitimately return 200; byte-range support for media remains unconfirmed.';
    if (kind === 'range') return 'Diagnostic range probe: HTTP ' + status + ' ' + (contentType || 'unknown type') + '.';
    if (kind === 'opaque-head') return 'CORS range fetch failed; opaque no-cors HEAD reached host (reachability only — does not prove CORS is the cause; could be range, redirect, TLS or server policy).';
    if (kind === 'unreachable') return 'Source fetch blocked or unreachable (network/CORS/TLS — cause not distinguishable from browser).';
    return 'Source check inconclusive.';
}
// Sample only numeric counters exposed by the public getStats() API.
function ganimeEngineStats(engine) {
    const out = {};
    try {
        const stats = engine?.getStats?.();
        for (const key of ['bufferReceiveBytes','audioPacketCount','videoPacketCount',
            'audioFrameDecodeCount','videoFrameDecodeCount','audioFrameRenderCount',
            'videoFrameRenderCount','audioDecodeErrorPacketCount','videoDecodeErrorPacketCount']) {
            const value = stats?.[key];
            if (typeof value === 'number' || typeof value === 'bigint') {
                const n = Number(value);
                if (Number.isFinite(n) && n >= 0) out[key] = n;
            }
        }
    } catch (_) {}
    return out;
}

// Diagnostic-only recorder: allowlisted scalar fields, never raw errors or URLs.
const GANIME_DIAG_KEY='ganime_diag_ring_v1';
const GANIME_DIAG_FIELDS=new Set('at elapsed session event build phase status ret result name code clock actualClock duration paused started seeking targetMs op kind source initiator trackLoading stats bufferReceiveBytes audioPacketCount videoPacketCount audioFrameDecodeCount videoFrameDecodeCount audioFrameRenderCount videoFrameRenderCount audioDecodeErrorPacketCount videoDecodeErrorPacketCount audioPacketQueueLength videoPacketQueueLength audioCurrentTime videoCurrentTime audioFrameSize videoFrameDropCount width height sampleRate channels audioState mse suspended audioRendered videoRendered bufferedEnd readyState networkState options hardware webCodecs webGPU worker audioWorklet io loaderType supportRange httpStatus httpPhase rangeKind contentEncoding bandwidthReader flags demuxSeek streams type codecId profile level bitDepth bitrate resolution resolutionStatus crossOriginIsolated jsHeapBytes backend startup milestones seeks nextSeekId seekId engineSeekId seekTargetMs seekPhase innerErr demuxRet postClock resumeTargetMs resumePresent disposition firstIO contentRangeNull acceptRanges videoBackend audioBackend nativeVideo nativeAudio ranges rangeCount start end errorCode totalFrames dropped mseTrace videoPtsMs audioPtsMs keyframePtsMs audioPullCount syncExited firstAudioPtsMs firstRawAudioPtsMs firstRawAudioDtsMs rawAudioPtsMs rawAudioDtsMs seekGeneration syncExitReason stalePullsDropped sbEvent sbTrack sbError sbAbort sbAppendCount sbUpdateCount state expectedEngineSeekId lastEngineSeekId beforeSeekStep pendingPullCount beforeSeekElapsedMs audioSbUpdating videoSbUpdating sbResetErr timeoutEvents nativeErrorCode errorOrigin sizeProbeStatus sizeProbeRange sizeProbeReqRange sizeProbeRedirected reqRangeKind reqRangeLen ioRedirected ioResponseType ioCacheMode sizeProbeCacheMode rangeRestored rangeRestoreReason rangeEvidence rangeDowngradeReason usedFinalUrl finalUrlCrossOrigin retriedFinalUrlOn200 finalUrlFallbackToOrig hevcMux hevcMimeTag hevcBoxTag hevcStripInbandPs hevcExtHasPs drainAbortIssued drainAbortSettled postSeekPaused postSeekReadyState postSeekResumeIssued postSeekResumeErr playIntent postSeekNativeSeeking postSeekBufferAheadMs postSeekRecoveryEligible postSeekSkipReason playSkipReason playStartSkipReason resolutionErr resolutionElapsedMs resolutionAbortReason headStatus headErr headElapsedMs sizeProbeErr sizeProbeElapsedMs mediaOpenErr mediaOpenElapsedMs mediaOpenAttempt ioTimeoutPhase ioTimeoutCount ioStallRetryCount autoRetryAttempt autoRetryReason autoRetryFirstErr audioCtxStateAtOpen audioCtxStateAtLoaded audioCtxStateAtPlay videoMutedAtPlay audioSessionSet primedReusedOnRetry'.split(' '));
const GANIME_DIAG_STRINGS=new Set('p2ui7 p2ui6 p2ui5 p2ui4 p2ui3 p2ui2 p2ui1 p2lifecycle2 p2lifecycle1 p2seek5s2d p2tracks1 p2seek5s2a2 p2seek5s2c p2seek5s2b p2seek5s2a1 p2seek5s2a p2seek5s2 p2seek5s1 p2seek5a p2seek4r2 p2seek4r p2seek4 p2seek3c p2seek3 p2seek2 p2seek1 p2diag1 matched audio-already-ahead audio-eof video-eof timeout budget seek-terminal completed timed-out cancelled seek-blocked blocked published-1.4.0 open resolution init loading loaded play-start play-skipped played play-settled paused ended first-audio first-video seek-request seek-invoke seek-settled seek-rejected seeking seeked track-start track-settled track-failed error stall sample cold-start-warning close resume-restore aniskip adapter engine-ui addon embedded audio subtitle video off requested started complete failed unknown resolved not-configured timeout-or-cancel not-needed missing exact wildcard invalid identity gzip br deflate zstd other media-GET size-HEAD size-GET running suspended interrupted closed Error TypeError RangeError AbortError NetworkError InvalidStateError NotSupportedError SecurityError TimeoutError NotAllowedError not-allowed Loading-player-library Initializing-player Opening-media-source Starting-playback Playback Seeking Track Playback-stall p1diag1 resume-state native-mse bytes none demux-seek beforeSeek demux-return syncToKeyframe refill append updateend nativeSeek abort internal queued invoked settled rejected loops-stopped generation-advanced slots-released audio-flush audio-reset video-flush video-reset drain-start drain-complete drain-timeout beforeSeek-return beforeSeek-rpc-return demux-invoke seek-step seek-timeout QuotaExceededError InvalidAccessError InvalidModificationError OperationError native-media MediaNetworkError MediaDecodeError MediaSourceNotSupportedError probe-0-0 probe-0-1 bounded open-0 bounded-0 bounded-nonzero basic cors default opaque opaqueredirect no-store probe-200 probe-error probe-no-accept-ranges open-200 open-non206 resume-no-content-range invalid-content-range hvc1 hev1 SyntaxError http-429 http-502 http-503 http-504 transient-timeout transient-typeerror transient-eof non-transient permanent-http codec-unsupported aborted-or-closed already-started retry-cap absent'.split(' '));
function ganimeOpenErr(error){try{const name=error?.name;return ['TypeError','AbortError','TimeoutError','SyntaxError','NetworkError','SecurityError'].includes(name)?name:'other'}catch(_){return 'other'}}
function ganimeOpenMs(start){return Math.max(0,Math.round(ganimeDiagNow()-start))}
function ganimeParseSeason(t, streamObj, label) {
    const titleSources = [t?.title, label].filter(Boolean).map(String);
    for (const src of titleSources) {
        let m = /\bseason\s*(\d{1,2})\b/i.exec(src);
        if (m) return Math.max(1, Number(m[1]));
        m = /\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/i.exec(src);
        if (m) return Math.max(1, Number(m[1]));
        m = /\bS0?(\d{1,2})(?:\s*[·•:\-\s]?\s*E0?\d+|\b)/i.exec(src);
        if (m) return Math.max(1, Number(m[1]));
    }
    const metaSources = [streamObj?.name, streamObj?.title, streamObj?.description].filter(Boolean).map(String);
    for (const src of metaSources) {
        let m = /\bS0?(\d{1,2})\s*E0?\d+/i.exec(src);
        if (m) return Math.max(1, Number(m[1]));
        m = /\bseason\s*(\d{1,2})\b/i.exec(src);
        if (m) return Math.max(1, Number(m[1]));
    }
    return 1;
}
function ganimeDiagClean(value,depth=0){
    if(depth>9)return null;
    if(value===null||typeof value==='boolean')return value;
    if(typeof value==='number'||typeof value==='bigint'){const n=Number(value);return Number.isFinite(n)?n:null}
    if(typeof value==='string')return GANIME_DIAG_STRINGS.has(value)?value:'unknown';
    if(Array.isArray(value))return value.slice(0,12).map(v=>ganimeDiagClean(v,depth+1));
    if(value&&typeof value==='object'){const out={};for(const k of GANIME_DIAG_FIELDS)if(Object.prototype.hasOwnProperty.call(value,k)){const v=value[k];out[k]=['playIntent','postSeekNativeSeeking','postSeekRecoveryEligible','videoMutedAtPlay','audioSessionSet','primedReusedOnRetry'].includes(k)?(typeof v==='boolean'?v:null):k==='postSeekBufferAheadMs'?(Number.isSafeInteger(v)&&v>=0?v:null):['postSeekSkipReason','playSkipReason','playStartSkipReason'].includes(k)?(["user-paused","not-allowed","status-not-playing","superseded","closed","failed","native-seeking","not-ready","deferred-until-ready","no-recovery-needed","already-playing","engine-missing"].includes(v)?v:null):k==='rangeRestored'?(typeof v==='boolean'?v:null):k==='rangeRestoreReason'?(v==='validated-206-content-range'?v:null):k==='rangeEvidence'?(['confirmed','partial-unverified','rejected'].includes(v)?v:null):k==='ioTimeoutPhase'?(['head','size-probe','media-open','body-read'].includes(v)?v:null):k==='sizeProbeCacheMode'?(v==='no-store'||v==='default'?v:null):['resolutionErr','headErr','sizeProbeErr','mediaOpenErr'].includes(k)?(v===null?null:['TypeError','AbortError','TimeoutError','SyntaxError','NetworkError','SecurityError','other'].includes(v)?v:'other'):k==='resolutionAbortReason'?(v===null?null:['timeout','close','unknown'].includes(v)?v:'unknown'):k==='autoRetryReason'?(typeof v==='string'&&GANIME_DIAG_STRINGS.has(v)?v:v===null?null:'unknown'):k==='autoRetryFirstErr'?(typeof v==='string'?String(v).slice(0,64):null):['resolutionElapsedMs','headElapsedMs','sizeProbeElapsedMs','mediaOpenElapsedMs','mediaOpenAttempt','headStatus','ioTimeoutCount','ioStallRetryCount','autoRetryAttempt'].includes(k)?(Number.isSafeInteger(v)&&v>=0?v:null):ganimeDiagClean(v,depth+1)}return out}
    return null;
}
function ganimeDiagIsProtected(v){return !!v&&(v.event==='seek-timeout'||(v.event==='error'&&v.errorOrigin==='native-media'))}
function ganimeDiagAppend(ring,event){
    const next=(Array.isArray(ring)?ring.slice(-40):[]).map(v=>ganimeDiagClean(v));
    next.push(ganimeDiagClean(event));
    while(next.filter(ganimeDiagIsProtected).length>20){const i=next.findIndex(ganimeDiagIsProtected);if(i<0)break;next.splice(i,1)}
    while(next.length>40||JSON.stringify(next).length>16384){const i=next.findIndex(v=>!ganimeDiagIsProtected(v));next.splice(i<0?0:i,1)}
    return next;
}
const GANIME_DIAG_PIN_KEY='ganime_diag_pinned_v2';
const GANIME_DIAG_CLEAR_GEN_KEY='ganime_diag_clear_gen_v1';
const GANIME_DIAG_PIN_LIMIT=49152;
let ganimeDiagMemory=[],ganimeDiagPinned=[],ganimeDiagLoaded=false,ganimeDiagSerial=0,ganimeDiagClearGen=null,ganimeDiagClearPaused=false;
function ganimeDiagSyncClear(){
    try{
        if(typeof localStorage==='undefined')return;
        const gen=localStorage.getItem(GANIME_DIAG_CLEAR_GEN_KEY);
        if(!ganimeDiagLoaded){ganimeDiagClearGen=gen;return}
        const a=localStorage.getItem(GANIME_DIAG_KEY),b=localStorage.getItem(GANIME_DIAG_PIN_KEY);
        if(gen!==ganimeDiagClearGen||((a===null&&b===null)&&!ganimeDiagClearPaused)){
            ganimeDiagClearGen=gen;
            ganimeDiagMemory=[];
            ganimeDiagPinned=[];
            ganimeDiagLoaded=false;
            ganimeDiagClearPaused=false;
        }
    }catch(_){}
}
function ganimeSeekTerminal(state){return ['blocked','completed','failed','timed-out','cancelled','settled','rejected'].includes(state)}
function ganimeDiagPin(pinned,event){
    const next=Array.isArray(pinned)?pinned.slice(-3).map(v=>ganimeDiagClean(v)):[];
    const e=ganimeDiagClean(event);
    if(!e?.session)return next;
    let p=next.find(v=>v.session===e.session);
    if(!p){p={session:e.session,build:e.build,startup:{milestones:[]},seeks:[],nextSeekId:0};next.push(p)}
    const st=p.startup||(p.startup={milestones:[]});
    if(['open','resolution','init','loading','loaded','play-start','play-skipped','played','first-audio','first-video','resume-state','error','close'].includes(e.event)){
        const milestone={event:e.event,elapsed:e.elapsed,at:e.at};
        if(e.event==='error'){milestone.name=e.name??null;milestone.code=e.code??null;if(e.errorOrigin==='native-media'&&[2,3,4].includes(e.nativeErrorCode)){milestone.errorOrigin=e.errorOrigin;milestone.nativeErrorCode=e.nativeErrorCode}}
        const old=st.milestones.findIndex(v=>v.event===e.event);
        if(old<0)st.milestones.push(milestone);else if(e.event==='error'&&(milestone.errorOrigin==='native-media'||st.milestones[old].errorOrigin!=='native-media')&&(milestone.name!=null||milestone.code!=null||st.milestones[old].name==null&&st.milestones[old].code==null))st.milestones[old]=milestone;
    }
    const playedFired=st.milestones.some(v=>v.event==='played');
    for(const k of ['resolution','resolutionStatus','resumePresent','resumeTargetMs','mse','videoBackend','audioBackend','options','crossOriginIsolated','autoRetryAttempt','autoRetryReason','autoRetryFirstErr','audioCtxStateAtOpen','audioCtxStateAtLoaded','audioCtxStateAtPlay','videoMutedAtPlay','audioSessionSet','primedReusedOnRetry'])if(e[k]!=null)st[k]=e[k];
    if(e.playStartSkipReason!=null&&!playedFired&&st.playStartSkipReason==null)st.playStartSkipReason=e.playStartSkipReason;
    if(e.event==='resolution')for(const k of ['resolutionErr','resolutionElapsedMs','resolutionAbortReason'])if(Object.prototype.hasOwnProperty.call(e,k))st[k]=e[k];
    if(e.streams?.length)st.streams=e.streams;
    if(e.io){if(!st.firstIO&&e.io.httpPhase==='media-GET'&&e.io.httpStatus!=null)st.firstIO=e.io;st.io=e.io}
    if(e.nativeVideo)st.nativeVideo=e.nativeVideo;
    if(e.nativeAudio)st.nativeAudio=e.nativeAudio;
    if(e.mseTrace){st.mseTrace=e.mseTrace;if(e.mseTrace.hevcMux)st.hevcMux=e.mseTrace.hevcMux;}
    const seeks=p.seeks||(p.seeks=[]);
    const add=(target,initiator,state)=>{const v={seekId:++p.nextSeekId,targetMs:target,initiator,state,elapsed:e.elapsed};seeks.push(v);if(seeks.length>10)seeks.shift();return v};
    const findPending=target=>[...seeks].reverse().find(v=>v.targetMs===target&&!ganimeSeekTerminal(v.state));
    const byOp=()=>e.op==null?null:seeks.find(v=>v.op===e.op);
    const d=e.demuxSeek,id=e.engineSeekId||d?.seekId,target=e.seekTargetMs??d?.targetMs;
    let v=null;
    if(e.event==='seek-request'&&e.targetMs!=null){
        const prev=seeks.at(-1);
        if(prev?.state==='queued'&&prev.targetMs===e.targetMs&&prev.op==null&&e.initiator==='adapter'&&['resume-restore','aniskip'].includes(prev.initiator))v=prev;
        else v=add(e.targetMs,e.initiator||'unknown','queued');
        if(e.op!=null)v.op=e.op;
    }else if(e.event==='seek-blocked'&&e.targetMs!=null){
        v=[...seeks].reverse().find(x=>x.targetMs===e.targetMs&&x.state==='queued')||add(e.targetMs,e.initiator||'unknown','blocked');
        v.state='blocked';v.ret=-9;v.postClock=e.actualClock;
    }else if(e.event==='seek-invoke'&&e.targetMs!=null){
        v=byOp()||findPending(e.targetMs)||add(e.targetMs,'unknown','invoked');
        if(!ganimeSeekTerminal(v.state)){v.state='invoked';if(e.op!=null)v.op=e.op;if(e.expectedEngineSeekId!=null)v.expectedEngineSeekId=e.expectedEngineSeekId}
    }
    // A late snapshot may retain the previous engine seek ID even at the same target.
    if(id&&target!=null&&!['seek-request','seek-invoke','seek-blocked'].includes(e.event)){
        let q=seeks.find(x=>x.engineSeekId===id);
        if(!q){
            const candidate=byOp()||findPending(target);
            if(candidate?.state==='invoked'&&candidate.targetMs===target&&candidate.engineSeekId==null&&(candidate.expectedEngineSeekId==null||candidate.expectedEngineSeekId===id)){q=candidate;q.engineSeekId=id}
            else if(e.event==='sample'&&e.op==null&&id>(p.lastEngineSeekId||0)&&!seeks.some(x=>x.state==='invoked')){
                q=add(target,'internal','invoked');q.engineSeekId=id;
            }
        }
        p.lastEngineSeekId=Math.max(p.lastEngineSeekId||0,id);
        if(q&&!ganimeSeekTerminal(q.state)){
            if(d?.seekId===id&&d.targetMs===target)q.demuxRet=d.result;
            if(e.innerErr&&e.innerErr.targetMs===target)q.innerErr=e.innerErr;
            if(e.actualClock!=null)q.postClock=e.actualClock;
            if(e.seekPhase)q.seekPhase=e.seekPhase;
            if(e.beforeSeekStep)q.beforeSeekStep=e.beforeSeekStep;
            if(e.mseTrace)q.mseTrace=e.mseTrace;
            if(e.event==='seek-timeout')q.timeoutEvents=[...(q.timeoutEvents||[]),e].slice(-2);
            if(q.initiator==='internal'&&e.seekPhase==='complete')q.state=q.demuxRet<0||q.innerErr?'failed':'completed';
        }
    }
    if(e.event==='seek-terminal'||(!['p2seek2','p2seek3','p2seek3c','p2seek4','p2seek4r','p2seek4r2','p2seek5a','p2seek5s1','p2seek5s2','p2seek5s2a','p2seek5s2a1','p2seek5s2b','p2seek5s2c','p2seek5s2a2','p2tracks1','p2seek5s2d','p2lifecycle1','p2lifecycle2','p2ui1','p2ui2','p2ui3','p2ui4','p2ui5','p2ui6','p2ui7'].includes(e.build)&&['seek-settled','seek-rejected','seeked'].includes(e.event))){
        // Terminal events cannot create a request or overwrite a terminal result.
        const q=byOp()||(e.op==null&&id?seeks.find(x=>x.engineSeekId===id):null);
        if(q&&!ganimeSeekTerminal(q.state)){
            const negative=(q.demuxRet!=null&&q.demuxRet<0)||(e.ret!=null&&e.ret<0);
            let state=e.event==='seek-terminal'?e.state:e.event==='seek-rejected'||negative?'failed':e.seekPhase==='complete'?'completed':null;
            if(state==='completed'&&(negative||q.innerErr))state='failed';
            if(ganimeSeekTerminal(state)){
                q.state=state;
                if(e.ret!=null)q.ret=e.ret;
                if(e.name&&!q.innerErr)q.innerErr={name:e.name,code:e.code};
                if(e.postClock!=null)q.postClock=e.postClock;
                else if(e.actualClock!=null)q.postClock=e.actualClock;
            }
        }
    }
    while(next.length>3||JSON.stringify(next).length>GANIME_DIAG_PIN_LIMIT){if(next.length>1)next.shift();else if(next[0].seeks.length>1)next[0].seeks.shift();else break}
    return JSON.stringify(next).length<=GANIME_DIAG_PIN_LIMIT?next:[];
}
function ganimeDiagReadPinned(){ganimeDiagRead();return ganimeDiagPinned}
function ganimeDiagReport(){
    // Report tabs read current local storage rather than a stale in-memory copy.
    ganimeDiagSyncClear();
    try{const a=localStorage.getItem(GANIME_DIAG_KEY),b=localStorage.getItem(GANIME_DIAG_PIN_KEY);if(a===null)ganimeDiagMemory=[];else if(a.length<=16384){const v=JSON.parse(a);if(Array.isArray(v))ganimeDiagMemory=v.slice(-40).map(x=>ganimeDiagClean(x))}if(b===null)ganimeDiagPinned=[];else if(b.length<=GANIME_DIAG_PIN_LIMIT){const v=JSON.parse(b);if(Array.isArray(v))ganimeDiagPinned=v.slice(-3).map(x=>ganimeDiagClean(x))}}catch(_){}
    const hudTrace=(()=>{try{const raw=globalThis.__gpHudTrace;return Array.isArray(raw)?raw.slice(-8).map(x=>({t:Number(x?.t)||0,action:String(x?.action||'').slice(0,24),src:String(x?.src||'').slice(0,24)})):[]}catch(_){return []}})();
    return {build:'p2ui7',sessions:ganimeDiagReadPinned(),samples:ganimeDiagRead(),hudTrace};
}
function ganimeDiagClear(){
    ganimeDiagMemory=[];ganimeDiagPinned=[];ganimeDiagLoaded=true;ganimeDiagClearPaused=true;
    let ok=true;
    try{
        if(typeof localStorage!=='undefined'){
            const nextGen=String(Date.now())+':'+String(++ganimeDiagSerial)+':'+Math.random().toString(36).slice(2,8);
            localStorage.removeItem(GANIME_DIAG_KEY);
            localStorage.removeItem(GANIME_DIAG_PIN_KEY);
            localStorage.setItem(GANIME_DIAG_CLEAR_GEN_KEY,nextGen);
            ganimeDiagClearGen=nextGen;
        }
    }catch(_){ok=false}
    try{const area=typeof document!=='undefined'&&document.getElementById('ganimeDiagReport')?.querySelector?.('textarea');if(area)area.value=JSON.stringify(ganimeDiagReport(),null,2)}catch(_){}
    return ok;
}

function ganimeDiagRead(){
    ganimeDiagSyncClear();
    if(!ganimeDiagLoaded){ganimeDiagLoaded=true;try{const raw=localStorage.getItem(GANIME_DIAG_KEY);if(raw&&raw.length<=16384){const parsed=JSON.parse(raw);if(Array.isArray(parsed))ganimeDiagMemory=parsed.slice(-40).map(v=>ganimeDiagClean(v))}}catch(_){}}
        if(!ganimeDiagPinned.length){try{const raw=localStorage.getItem(GANIME_DIAG_PIN_KEY);if(raw&&raw.length<=GANIME_DIAG_PIN_LIMIT){const v=JSON.parse(raw);if(Array.isArray(v))ganimeDiagPinned=v.slice(-3).map(x=>ganimeDiagClean(x))}}catch(_){}}
    return ganimeDiagMemory;
}
function ganimeDiagRecord(event){
    try{
        ganimeDiagSyncClear();
        if(ganimeDiagClearPaused){if(event?.event==='sample')return;ganimeDiagClearPaused=false}
        ganimeDiagMemory=ganimeDiagAppend(ganimeDiagRead(),event);ganimeDiagPinned=ganimeDiagPin(ganimeDiagPinned,event);
        try{localStorage.setItem(GANIME_DIAG_KEY,JSON.stringify(ganimeDiagMemory));localStorage.setItem(GANIME_DIAG_PIN_KEY,JSON.stringify(ganimeDiagPinned))}catch(_){}
    }catch(_){}
}
function ganimeDiagError(error){try{if(error?.errorOrigin==='native-media'&&[2,3,4].includes(error.nativeErrorCode)){const code=error.nativeErrorCode;return{name:code===2?'MediaNetworkError':code===3?'MediaDecodeError':'MediaSourceNotSupportedError',code,nativeErrorCode:code,errorOrigin:'native-media'}}const m=String(error?.message||error||'').match(/\b(?:ret|code|HTTP)\s*:?\s*(-?\d{1,10})\b/i);return{name:error?.name||'Error',code:typeof error==='number'?error:m?Number(m[1]):null}}catch(_){return{name:'Error'}}}
function ganimeDiagNow(){try{return performance.now()}catch(_){return Date.now()}}
function ganimeDiagShow(){
    const previous=document.getElementById('ganimeDiagReport');
    if(previous){previous.querySelector('textarea').value=JSON.stringify(ganimeDiagReport(),null,2);return}
    const panel=document.createElement('div');panel.id='ganimeDiagReport';
    Object.assign(panel.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'#141414',color:'#fff',padding:'16px',display:'flex',flexDirection:'column',gap:'10px',boxSizing:'border-box'});
    const heading=document.createElement('strong');heading.textContent='GAnime diagnostics (p2ui7)';
    const note=document.createElement('p');note.textContent='Local report only. No media links, tokens or titles are recorded. Pinned startup and up to 10 seeks per recent session, plus up to 40 recent samples.';
    const area=document.createElement('textarea');area.readOnly=true;area.value=JSON.stringify(ganimeDiagReport(),null,2);
    Object.assign(area.style,{flex:'1',minHeight:'0',width:'100%',background:'#202020',color:'#fff',fontSize:'14px',fontFamily:'monospace'});
    const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',flexWrap:'wrap',gap:'10px'});
    const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.padding='10px';b.onclick=fn;actions.appendChild(b);return b};
    const copy=button('Copy report',async()=>{try{await navigator.clipboard.writeText(area.value);copy.textContent='Copied'}catch(_){area.focus();area.select();copy.textContent='Select and copy text'}});
    button('Refresh report',()=>{area.value=JSON.stringify(ganimeDiagReport(),null,2)});
    button('Clear report',()=>{ganimeDiagClear();area.value=JSON.stringify(ganimeDiagReport(),null,2)});
    button('Close',()=>panel.remove());
    panel.append(heading,note,area,actions);document.body.appendChild(panel);
}
try{globalThis.ganimeDiagShow=ganimeDiagShow;globalThis.ganimeDiagClear=ganimeDiagClear}catch(_){}
try{if(typeof location!=='undefined'&&new URLSearchParams(location.search).get('ganimeDiag')==='report'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ganimeDiagShow,{once:true});else ganimeDiagShow()}}catch(_){}

function ganimeCounterAdvanced(before, after, keys) {
    return keys.some(key => Number.isFinite(before?.[key]) &&
        Number.isFinite(after?.[key]) && after[key] > before[key]);
}
function ganimeExtendDeadline(deadline, cap, now, budget) {
    return Math.min(cap, Math.max(deadline, now + Math.max(4000, budget / 2)));
}
function ganimeActiveBuild(search) {
    const value = search != null ? String(search) : (typeof location !== 'undefined' ? location.search : '');
    return new URLSearchParams(value).get('ganimeLibmedia') === 'v140' ? 'published-1.4.0' : GANIME_LIBMEDIA_BUILD;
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
            import(ganimeLibmediaUrl()),
            timeout
        ])
            .then(m => {
                if (typeof m.default !== 'function') throw Error('AVPlayerUI unavailable');
                if (ganimeActiveBuild() !== 'published-1.4.0' && m.ganimeEngineBuild !== 'p2ui7') throw Error('Libmedia deployment version mismatch; refresh the page.');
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
        this._subtitleOff = false;
        this._subtitleChoiceVersion = 0;
        this._tracksLoaded = false;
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
        this._wantPlay = false;
        this._pausedAt = 0;
        this._trackLoading = 0;
        this._extSubLoads = 0;
        this._forceSubSrcs = new Set();
        this._lastTrackRecover = 0;
        this._playStartSettled = false;
        this._playStartSkipReason = null;
    }

    connectedCallback() {
        Object.assign(this.style, {display:'block', width:'100%', height:'100%', position:'relative', background:'#000'});
    }

    _diagEvent(event,data={}){
        try{if(!this._diagSession){this._diagSession=Date.now()*1000+(++ganimeDiagSerial%1000);this._diagStarted=ganimeDiagNow()}ganimeDiagRecord({event,at:Date.now(),elapsed:Math.round(ganimeDiagNow()-this._diagStarted),session:this._diagSession,build:ganimeActiveBuild()==='published-1.4.0'?'published-1.4.0':'p2ui7',...(this._retryMeta||{}),...data,...(event.startsWith('seek-')||event==='seeked'?(()=>{const e=this.engine;const x=e?.ganimeDiagnosticSnapshot?.()||{};return{actualClock:Number(e?.currentTime||0)/1000,demuxSeek:x.demuxSeek,engineSeekId:x.seekId,seekTargetMs:x.seekTargetMs,innerErr:x.innerErr,seekPhase:x.seekPhase,beforeSeekStep:x.beforeSeekStep,mseTrace:x.mseTrace}})():{})})}catch(_){}
    }
    _diagSample(event='sample'){
        try{
            const e=this.engine,snap=this._progressSnapshot(),stats={...snap.stats};
            try{const raw=e?.getStats?.();for(const k of ['audioPacketQueueLength','videoPacketQueueLength','audioCurrentTime','videoCurrentTime','audioFrameSize','videoFrameDropCount','width','height','sampleRate','channels']){const n=raw?.[k];if(typeof n==='number'||typeof n==='bigint')stats[k]=Number(n)}}catch(_){}
            const engine=e?.ganimeDiagnosticSnapshot?.()||{};
            const Base=e?Object.getPrototypeOf(e.constructor):null;
            let streams=[];
            try{if(event==='loaded'||event==='played')streams=(e?.getStreams?.()||[]).slice(0,12).map(s=>{const cp=s.codecparProxy||(typeof s.codecpar==='object'?s.codecpar:{});return{...ganimeStreamMeta(s),width:cp.width,height:cp.height,profile:cp.profile,level:cp.level,bitDepth:cp.bitsPerRawSample||cp.bitsPerCodedSample,bitrate:cp.bitrate||cp.bitRate,disposition:s.disposition}})}catch(_){}
            const clock=Number(e?.currentTime||0)/1000;
            const skipReason=(!this._started&&!this._playStartSettled)?(this._playStartSkipReason||e?.ganimePlayRecovery?.playSkipReason||null):(this._playStartSkipReason||null);
            const curCtxState=engine.audioState||Base?.audioContext?.state||((typeof Player!=='undefined'&&Player._primedAudioCtx?.state)||'absent');
            const mediaEl=e?.video||e?.audio||this.querySelector?.('video, audio')||null;
            const audioDiag={
                audioSessionSet:typeof Player!=='undefined'&&typeof Player._audioSessionSet==='boolean'?Player._audioSessionSet:null,
                primedReusedOnRetry:this._primedReusedOnRetry===true?true:false,
                ...(event==='loaded'?{audioCtxStateAtLoaded:curCtxState}:{}),
                ...(event==='played'?{audioCtxStateAtPlay:curCtxState,videoMutedAtPlay:mediaEl?!!mediaEl.muted:null}:{})
            };
            this._diagEvent(event,{op:this._activeSeek?.op,phase:String(this._phase||'unknown').replace(/ /g,'-'),clock:snap.clock,actualClock:clock,duration:this.duration,paused:this.paused,started:!!this._started,seeking:!!this._seeking,targetMs:this._seekTargetSec==null?null:this._seekTargetSec*1000,trackLoading:snap.trackLoading,mse:snap.mse,suspended:snap.suspended,audioRendered:snap.audioRendered,videoRendered:snap.videoRendered,bufferedEnd:snap.bufferedEnd,readyState:snap.readyState,networkState:snap.networkState,stats,streams,backend:'unknown',videoBackend:engine.videoBackend||'unknown',audioBackend:engine.audioBackend||'unknown',nativeVideo:engine.nativeVideo||null,nativeAudio:engine.nativeAudio||null,mseTrace:engine.mseTrace||null,seekPhase:engine.seekPhase||null,beforeSeekStep:engine.beforeSeekStep||null,engineSeekId:engine.seekId??null,seekTargetMs:engine.seekTargetMs??null,innerErr:engine.innerErr||null,audioState:engine.audioState||Base?.audioContext?.state||'unknown',io:engine.io||null,demuxSeek:engine.demuxSeek||null,options:engine.options||null,status:engine.status??null,playStartSkipReason:skipReason,...audioDiag,crossOriginIsolated:!!globalThis.crossOriginIsolated,jsHeapBytes:typeof performance!=='undefined'?performance.memory?.usedJSHeapSize??null:null});
            const bytes=stats.bufferReceiveBytes,frames=stats.videoFrameDecodeCount,now=ganimeDiagNow();
            if(clock===0&&frames===0&&Number.isFinite(bytes)&&!this.paused){if(!this._diagCold)this._diagCold={at:now,bytes};if(now-this._diagCold.at>=10000&&bytes>this._diagCold.bytes&&!this._diagCold.warned){this._diagCold.warned=true;this._diagEvent('cold-start-warning',{clock,stats})}}else this._diagCold=null;
        }catch(_){}
    }
    _clearTimers() {
        clearInterval(this._diagTimer);
        this._diagTimer = null;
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
        if (this._closed || this._failed || this._queuedSeekMs != null || this._seekInFlight) return;
        const engine=this.engine, epoch=this._seekEpoch||0;
        clearTimeout(this._seekMaskTimer);
        this._postSeekUnmask = true;
        const delay = this.paused ? 120 : 180;
        this._seekMaskTimer = setTimeout(() => {
            if (!this._seekLive(engine,epoch)) return;
            this._seekMaskTimer = null;
            this._postSeekUnmask = false;
            if (!this._seeking && this._queuedSeekMs == null && !this._seekInFlight) {
                this.classList?.remove?.('gp-seeking-frame');
            }
        }, delay);
    }

    _teardownEngine(engine, preservePrimed = false) {
        if (!engine) return Promise.resolve();
        const PlayerUI = engine.constructor;
        const context = PlayerUI.audioContext;
        if (preservePrimed && context && context.state !== 'closed' && typeof Player !== 'undefined') {
            Player._primedAudioCtx = context;
        }
        const destroyP = Promise.resolve().then(() => engine.destroy());
        destroyP.catch(() => {});
        return Promise.race([
            destroyP,
            ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)
        ]).catch(() => {}).finally(async () => {
            // Close AudioContext before stopPipelines() sets AVPlayer.audioContext = null,
            // preventing late statechange listeners from reading null.state.
            try {
                if (!preservePrimed && context && context.state !== 'closed') {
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

    _releaseEngine(waitQueue = false, preservePrimed = false) {
        const engine = this.engine;
        engine?.ganimeCancelDeferredRecovery?.('closed');
        this._terminateSeeks('cancelled');
        this.engine = null;
        if (!engine) return;
        // Never overlap destroy/stopPipelines with load/play/seek or a replacement engine,
        // and bound teardown so a wedged worker cannot deadlock subsequent Retry/Close.
        ganimePlayerReleased = Promise.resolve(ganimePlayerReleased).catch(() => {})
            .then(() => waitQueue
                ? Promise.race([this._queue.catch(() => {}), ganimeWait(GANIME_TEARDOWN_TIMEOUT_MS)])
                : undefined)
            .then(() => this._teardownEngine(engine, preservePrimed))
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

    /* Progress-aware variant: while the engine shows signs of life
       (streams/duration/clock changing), extend the deadline up to
       2x the base budget instead of killing a slow-but-working open
       (big files / iPad single-thread demux). Truly hung sources
       still fail at the base budget. */
    _withProgressTimeout(promise, ms, message, probe) {
        Promise.resolve(promise).catch(() => {});
        return new Promise((resolve, reject) => {
            let settled = false;
            const startedAt = Date.now();
            let deadline = startedAt + ms;
            const cap = startedAt + (ms >= 10000 ? Math.min(60000, Math.max(45000, ms * 2)) : ms * 2);
            const interval = Math.min(1000, Math.max(20, Math.floor(ms / 4) || 20));
            let lastProbe;
            try { lastProbe = probe?.(); } catch (_) {}
            const tick = () => {
                if (settled) return;
                let cur;
                try { cur = probe?.(); } catch (_) {}
                if (cur !== undefined && cur !== lastProbe) {
                    lastProbe = cur;
                    const now = Date.now();
                    deadline = Math.min(cap, Math.max(ganimeExtendDeadline(deadline, cap, now, ms), now + Math.min(ms, 15000)));
                }
                if (Date.now() >= deadline) {
                    settled = true;
                    reject(Object.assign(new Error(message), { name: 'TimeoutError' }));
                    return;
                }
                timer = setTimeout(tick, interval);
            };
            let timer = setTimeout(tick, interval);
            Promise.resolve(promise).then(
                v => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
                e => { if (!settled) { settled = true; clearTimeout(timer); reject(e); } }
            );
        });
    }

    /* Non-fatal track failure: toast via trackerror, keep video
       going, and resume if the engine paused itself for the track
       switch/load (the "plays then stops" bug). */
    _trackFailed(error) {
        this._diagEvent('track-failed',ganimeDiagError(error));
        this.lastDiagnostic = ganimeErrorDiagnostic(error, 'Track');
        try { console.warn('[GAnime] track load/select failed (non-fatal)', this.lastDiagnostic); } catch (_) {}
        if (this._closed || this._failed) return;
        this.emit('trackerror');
        const now = Date.now();
        const enginePausedForTrack = this.paused && this._pausedAt && (now - this._pausedAt < 5000);
        if (!this._started || !this._wantPlay || now - this._lastTrackRecover < 5000) return;
        if (!this.paused || enginePausedForTrack) {
            this._lastTrackRecover = now;
            this.enqueue(async e => {
                if (e && this._wantPlay && this.paused && !this._closed && !this._failed) await e.play();
            }, () => {});
        }
    }

    disconnectedCallback() {
        if (this._closed) return;
        this._terminateSeeks('cancelled');
        const preservePrimed = !!this._preservePrimedMedia;
        this.engine?.ganimeCancelDeferredRecovery?.('closed');
        this._closed = true;
        this._diagEvent('close');
        this.requests.abort();
        this._observer?.disconnect();
        this._clearTimers();
        this._queuedSeekMs = null;
        this._seekTargetSec = null;
        try { this._tapButton?.remove(); this._tapButton = null; } catch (_) {}
        try {
            if (preservePrimed && typeof Player !== 'undefined') {
                const reusableV = this._primedVideo || this.engine?.video || null;
                if (reusableV) {
                    try { reusableV.pause?.(); } catch (_) {}
                    try { if ('srcObject' in reusableV) reusableV.srcObject = null; } catch (_) {}
                    try { reusableV.removeAttribute?.('src'); } catch (_) {}
                    Player._primedVideo = reusableV;
                }
                this._primedVideo = null;
            } else if (this._primedVideo) {
                try { this._primedVideo.pause?.(); } catch (_) {}
                try { this._primedVideo.removeAttribute?.('src'); } catch (_) {}
                this._primedVideo = null;
            }
            for (const el of this.querySelectorAll?.('video, audio') || []) {
                if (preservePrimed && typeof Player !== 'undefined' && el === Player._primedVideo) continue;
                try { el.pause?.(); } catch (_) {}
                try { el.muted = true; } catch (_) {}
                try { if ('srcObject' in el) el.srcObject = null; } catch (_) {}
                try { el.removeAttribute?.('src'); } catch (_) {}
                try { el.load?.(); } catch (_) {}
            }
        } catch (_) {}
        this._releaseEngine(true, preservePrimed);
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

    _onEngineError(engine,error) {
        if(this.engine!==engine||this._closed||this._failed)return;
        if((engine?.stopPending||engine?.ganimeRecoveryClosed||0===engine?.status)&&ganimeDiagError(error).code===-1048573)return;
        const native=ganimeDiagError(error);
        if(native.errorOrigin==='native-media'){
            // Use only the fixed category and numeric code, never MediaError.message.
            const safe=Object.assign(new Error(native.name),native);
            this.fail(safe,{nativeErrorCode:native.nativeErrorCode,errorOrigin:native.errorOrigin});
        }else if(this._started&&ganimeIsTrackError(error))this._trackFailed(error);
        else this.fail(error);
    }

    fail(error, diagnostic) {
        if (this._closed || this._failed) return;
        if ((this.engine?.stopPending || this.engine?.ganimeRecoveryClosed || 0 === this.engine?.status) && ganimeDiagError(error).code === -1048573) return;
        if (!diagnostic && this._started && ganimeIsTrackError(error)) { this._trackFailed(error); return; }
        this.engine?.ganimeCancelDeferredRecovery?.('closed');
        this._terminateSeeks(error?.name === 'TimeoutError' && diagnostic?.phase === 'Seeking' ? 'timed-out' : 'failed',error);
        this._diagEvent('error',ganimeDiagError(error));
        this._diagSample('error');
        this._failed = true;
        this._loading = null;
        this._clearTimers();
        this._queuedSeekMs = null;
        this._seekTargetSec = null;
        this._seeking = false;
        this._seekStartedAt = 0;
        this._setSeekMask(false);
        try { this._tapButton?.remove(); this._tapButton = null; } catch (_) {}
        const reason = ganimeFriendlyFailure(typeof error === 'number' ? 'ret: ' + error : error, this._phase);
        this.lastDiagnostic = ganimeErrorDiagnostic(error, diagnostic?.phase || this._phase);
        if (diagnostic) Object.assign(this.lastDiagnostic, diagnostic);
        this.lastDiagnostic.build = ganimeActiveBuild();
        if (this._resolutionDiagnostic) this.lastDiagnostic.resolution = this._resolutionDiagnostic;
        try { this.lastDiagnostic.capabilities = ganimeMediaCapabilities(); } catch (_) {}
        try { console.warn('[GAnime] failure diagnostic', this.lastDiagnostic); } catch (_) {}
        this.lastFailure = (this.lastDiagnostic.phase || 'Playback') + ' — ' + reason +
            (this.lastDiagnostic.raw && this.lastDiagnostic.raw !== reason
                ? ' [' + this.lastDiagnostic.raw + ']' : '') +
            (this._resolutionDiagnostic ? ' · source resolution: ' + this._resolutionDiagnostic : '') +
            ' · engine ' + ganimeActiveBuild();
        // Abort any hung IO/demux workers immediately rather than waiting for overlay teardown.
        this._releaseEngine(false);
        this.emit('error');
    }

    get currentTime() {
        if (this._failedSeekClock != null) return this._failedSeekClock;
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

    // Task-scoped media response with disabled range capability. Unknown capability remains allowed.
    _isSeekBlocked() {
        try { return this.engine?.ganimeIsSeekBlocked?.() === true; } catch (_) { return false; }
    }

    _blockSeekIfUnsupported(targetMs, initiator='adapter') {
        if (!this._isSeekBlocked()) return false;
        this._diagEvent('seek-blocked',{targetMs:Number(targetMs),initiator,ret:-9,code:-9});
        const now = Date.now();
        if (!this._lastSeekBlockedNotice || now - this._lastSeekBlockedNotice >= 3000) {
            this._lastSeekBlockedNotice = now;
            this._seekBlockedInitiator = initiator;
            this.emit('seekblocked');
        }
        return true;
    }

    _seekLive(engine, epoch) {
        return !!engine && engine === this.engine && !this._closed && !this._failed && epoch === (this._seekEpoch || 0);
    }

    _finishSeek(tx, state, data={}) {
        if (!tx || tx.terminal) return;
        tx.terminal = state;
        this._diagEvent('seek-terminal',{op:tx.op,targetMs:Number(tx.target),state,...data});
    }

    _terminateSeeks(state, error) {
        const active = this._activeSeek;
        const queued = this._queuedSeekMs;
        if (active) {
            if (state === 'failed' || state === 'timed-out') this._failedSeekClock = active.beforeClock;
            this._finishSeek(active,state,{...(error?ganimeDiagError(error):{}),postClock:active.beforeClock});
        }
        if (queued != null) {
            this._finishSeek({op:this._queuedSeekOp,target:queued},active?'cancelled':state,error?ganimeDiagError(error):{});
        }
        if (active || queued != null || this._seekFlushScheduled || this._seeking) {
            this._seekEpoch = (this._seekEpoch || 0) + 1;
            try { this.engine?.ganimeCancelSeek?.(); } catch (_) {}
            this._activeSeek = null;
            this._queuedSeekOp = null;
            this._queuedSeekMs = null;
            this._seekTargetSec = null;
            this._seekInFlight = false;
            this._seekFlushScheduled = false;
            this._seekStartedAt = 0;
            this._seeking = false;
            this._setSeekMask(false);
        }
    }

    _onEngineSeeked(engine) {
        const tx = this._activeSeek;
        if (!tx || tx.terminal || !this._seekLive(engine,tx.epoch) || tx.engine !== engine) return;
        const snap = engine.ganimeDiagnosticSnapshot?.();
        if (snap && (snap.seekId !== tx.expectedId || snap.seekTargetMs !== Number(tx.target) || snap.seekPhase !== 'complete' || snap.demuxSeek?.result < 0 || (snap.innerErr&&snap.innerErr.targetMs===Number(tx.target)))) return;
        // Only the owning await may commit completion, never the event alone.
        tx.seeked = true;
    }

    _coalescedSeek(ms, initiator='adapter') {
        if (!this._started || this._closed || this._failed) return Promise.resolve();
        const targetMs = typeof ms === 'bigint' ? (ms < 0n ? 0n : ms) : BigInt(Math.max(0, Math.round(Number(ms) || 0)));
        if (this._blockSeekIfUnsupported(targetMs,initiator)) return Promise.resolve(-9);
        this.engine?.ganimeCancelDeferredRecovery?.('superseded');
        if (this._queuedSeekMs != null) this._finishSeek({op:this._queuedSeekOp,target:this._queuedSeekMs},'cancelled');
        this._queuedSeekOp = ++ganimeDiagSerial;
        this._diagEvent('seek-request',{op:this._queuedSeekOp,targetMs:Number(targetMs),initiator});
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
            const epoch = this._seekEpoch || 0, owner = this.engine;
            this._seekPromise = this.enqueue(engine => engine === owner ? this._flushQueuedSeeks(engine,epoch) : undefined);
        }
        return this._seekPromise || Promise.resolve();
    }

    async _flushQueuedSeeks(engine, epoch=this._seekEpoch || 0) {
        if (!this._seekLive(engine,epoch)) return;
        let completed=false;
        try {
            while (this._queuedSeekMs != null && this._seekLive(engine,epoch)) {
                completed=false;
                const target = this._queuedSeekMs, op = this._queuedSeekOp;
                this._queuedSeekMs = null;
                this._queuedSeekOp = null;
                // Capability can change while waiting behind another operation.
                if (this._blockSeekIfUnsupported(target,'adapter')) {
                    this._seeking = false;
                    this._seekStartedAt = 0;
                    this._seekTargetSec = null;
                    this._setSeekMask(false);
                    this.emit('timeupdate');
                    continue;
                }
                const snap=engine.ganimeDiagnosticSnapshot?.();
                const tx={target,op,epoch,engine,beforeClock:Number(engine.currentTime||0)/1000,expectedId:snap?(snap.seekId||0)+1:null};
                this._activeSeek = tx;
                this._seekInFlight = true;
                this._seeking = true;
                this._seekStartedAt = Date.now();
                try {
                    this._diagEvent('seek-invoke',{op,targetMs:Number(target),expectedEngineSeekId:tx.expectedId});
                    const invoke = this._nativeSeek ? this._nativeSeek(target) : engine.seek(target);
                    const result = await Promise.resolve(invoke);
                    if (!this._seekLive(engine,epoch) || tx.terminal || this._activeSeek !== tx) return;
                    const after=engine.ganimeDiagnosticSnapshot?.();
                    const ret=typeof result==='number'||typeof result==='bigint'?Number(result):null;
                    if (ret===-9 && after?.seekId!==tx.expectedId && this._isSeekBlocked()) {
                        this._finishSeek(tx,'blocked',{ret,postClock:tx.beforeClock});
                    } else {
                        if (ret!=null&&ret<0) throw Object.assign(new Error('Seek failed, ret: '+ret),{code:ret});
                        if (after?.demuxSeek?.result<0 && after.seekId===tx.expectedId) throw Object.assign(new Error('Demux seek failed, ret: '+after.demuxSeek.result),{code:after.demuxSeek.result});
                        if (!tx.seeked) throw Error('Seek did not complete');
                        this._finishSeek(tx,'completed',{ret});
                        completed=true;
                    }
                } catch(error) {
                    if (!this._seekLive(engine,epoch) || tx.terminal || this._activeSeek !== tx) return;
                    // Preparation already changed pipeline state; fail closed, not fake recovery.
                    this.fail(error,{phase:'Seeking'});
                    return;
                } finally {
                    if (this._seekLive(engine,epoch) && this._activeSeek===tx) {
                        this._activeSeek = null;
                        this._seekInFlight = false;
                        this._seeking = this._queuedSeekMs != null;
                        this._seekStartedAt = this._seeking ? Date.now() : 0;
                    }
                }
            }
        } finally {
            if (this._seekLive(engine,epoch)) {
                this._seekFlushScheduled = false;
                if (this._queuedSeekMs == null) {
                    this._seekTargetSec = null;
                    if (!this._seeking) this._scheduleSeekUnmask();
                    if (completed) this.emit('seeked');
                }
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
        this._diagEvent('init');
        clearInterval(this._diagTimer);
        this._diagTimer=setInterval(()=>{if(!this._closed&&!this._failed){this.engine?.ganimeCheckNativeMediaError?.();if(!this._closed&&!this._failed&&!ganimeDiagClearPaused)this._diagSample()}},2000);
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
        const BaseCtor = Object.getPrototypeOf(AVPlayer);
        if (typeof Player !== 'undefined' && Player._primedAudioCtx && BaseCtor && !BaseCtor.audioContext) {
            if (Player._primedAudioCtx.state !== 'closed') {
                BaseCtor.audioContext = Player._primedAudioCtx;
                if (this._retryMeta?.autoRetryAttempt > 0) this._primedReusedOnRetry = true;
            }
            Player._primedAudioCtx = null;
        }
        if (typeof Player !== 'undefined' && Player._primedVideo && !this._primedVideo) {
            this._primedVideo = Player._primedVideo;
            Player._primedVideo = null;
            if (this._retryMeta?.autoRetryAttempt > 0) this._primedReusedOnRetry = true;
        }
        const e = this.engine = new AVPlayer({
            container: mount,
            fullscreenDom: document.getElementById('playerOverlay'),
            preLoadTime: 2,
            checkUseMSE: streams => ganimeShouldUseMSE(streams, src),
            ui: {hasFolder:false, hasHeader:false, hasFooter:false}
        });
        if (typeof e.createVideo === 'function') {
            const origCreateVideo = e.createVideo.bind(e);
            e.createVideo = () => {
                const candidate = this._primedVideo || (typeof Player !== 'undefined' ? Player._primedVideo : null);
                if (candidate && !e.isMediaStreamMode?.()) {
                    this._primedVideo = null;
                    if (typeof Player !== 'undefined' && Player._primedVideo === candidate) Player._primedVideo = null;
                    if (e.video && e.video !== candidate) { try { e.options.container.removeChild(e.video); } catch (_) {} }
                    candidate.autoplay = true;
                    candidate.playsInline = true;
                    candidate.muted = !!this._muted;
                    candidate.className = 'avplayer-video';
                    candidate.style.cssText = 'width: 100%; height: 100%;';
                    e.options.container.appendChild(candidate);
                    e.video = candidate;
                    return;
                }
                return origCreateVideo();
            };
        }
        if (this._subtitleOff) e.ganimeSubtitleEnabled = false;
        let loadProgressSeq = 0;
        e.on?.('progress', () => { loadProgressSeq++; });
        e.ganimeSeekDiagnostic = event => { if(this.engine===e&&!this._closed&&!this._failed)this._diagEvent(event,{op:this._activeSeek?.op}); };
        if (typeof e.seek === 'function') {
            this._nativeSeek = e.seek.bind(e);
            e.ganimePlayIntent = () => this.engine===e && !this._closed && !this._failed && this._wantPlay;
            e.ganimeSetPlayIntent = want => { if(this.engine===e&&!this._closed&&!this._failed)this._wantPlay=want; };
            e.ganimeFinalSeek = () => this.engine===e && !this._closed && !this._failed && this._queuedSeekMs==null && (!this._seekInFlight || (this._activeSeek?.engine===e && !this._activeSeek.terminal && this._activeSeek.epoch===(this._seekEpoch||0)));
            const nativeSeek = this._nativeSeek;
            e.seek = ms => {
                if (this.engine!==e || this._closed || this._failed) return Promise.resolve();
                if (this._started) return this._coalescedSeek(ms,'engine-ui');
                if (this._blockSeekIfUnsupported(ms,'engine-ui')) return Promise.resolve(-9);
                return nativeSeek(ms).catch(error=>{if(this.engine===e&&!this._closed&&!this._failed)this.fail(error,{phase:'Seeking'});});
            };
        }
        // Prevent Libmedia's internal Keyboard handler from double-triggering GAnime shortcuts.
        try { e.keyboard?.destroy?.(); } catch (_) {}
        e.on('played', () => {
            if (this._closed || this._failed || this.engine !== e) return;
            if (!this._started) {
                this._playStartSettled = true;
                if (this._playStartSkipReason === 'user-paused') this._playStartSkipReason = null;
            }
            this._diagSample('played');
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
                this._subtitleEnabled = !this._subtitleOff && e.ganimeSubtitleEnabled !== false && (e.getSelectedSubtitleStreamId?.() ?? -1) >= 0;
                if (this._subtitleOff) e.setSubtitleEnable(false);
                this.emit('loadedmetadata');
                this.emit('durationchange');
                this.addSubtitles();
                this.emit('trackschange');
            }
            this.emit('play');
            this.emit('playing');
            this.watchPlayback();
            if (this._needsAudioResumePrompt(e)) this.promptResume();
            else this._tapButton?.remove();
        });
        e.on('paused', () => { this.paused = true; this._pausedAt = Date.now(); this.emit('pause'); });
        e.on('ended', () => {
            this.paused = true;
            this._wantPlay = false;
            this._seeking = false;
            this._seekStartedAt = 0;
            this._setSeekMask(false);
            clearInterval(this._stallWatch);
            this.emit('ended');
        });
        e.on('firstAudioRendered', () => { this._audioRendered = true; this._diagEvent('first-audio'); });
        e.on('firstVideoRendered', () => { this._videoRendered = true; this._diagEvent('first-video'); });
        e.on('time', () => {
            if (this.engine!==e || this._closed || this._failed) return;
            if (this._postSeekUnmask && !this._seeking && this._queuedSeekMs == null && !this._seekInFlight) {
                this._setSeekMask(false);
            }
            this.emit('timeupdate');
        });
        e.on('seeking', () => {
            if (!this._activeSeek || !this._seekLive(e,this._activeSeek.epoch) || this._activeSeek.engine!==e) return;
            this._diagEvent('seeking',{targetMs:this._seekTargetSec==null?null:this._seekTargetSec*1000});
            this._seeking = true;
            this._seekStartedAt = this._seekStartedAt || Date.now();
            this._setSeekMask(true);
            this.emit('waiting');
        });
        e.on('seeked', () => this._onEngineSeeked(e));
        e.on('changed', () => { if (this.engine === e && !this._closed) this.emit('trackschange'); });
        e.on('streamUpdate', () => { if (this.engine === e && !this._closed) this.emit('trackschange'); });
        // Native media errors are terminal; ordinary track errors remain non-fatal.
        e.on('error', error => this._onEngineError(e,error));
        // MSE may fall back to muted HTMLMediaElement playback before
        // 'played'. isSuspended() only reports the Web Audio context.
        e.on('resume', () => {
            if (this.engine !== e || this._closed || this._failed) return;
            this._resumeRequested = true;
            if (this._started && this._needsAudioResumePrompt(e)) this.promptResume();
        });
        e.on('audioContextRunning', () => {
            if (this.engine !== e || this._closed || this._failed) return;
            if (!e.isMSE()) this.clearResume();
        });
        this._phase = 'Opening media source';
        this._diagEvent('loading');
        // Libmedia IOLoader retryInterval is in seconds (Sleep(seconds)), not milliseconds.
        const ioLoaderOptions = ganimeIsManifestUrl(src)
            ? { retryCount: 2, retryInterval: 0.35 }
            : { preload: ganimeVodPreloadBytes(), retryCount: 2, retryInterval: 0.35 };
        await this._withProgressTimeout(
            e.load(src, { ioLoaderOptions }),
            Number(this._openTimeoutMs) || GANIME_SOURCE_OPEN_TIMEOUT_MS,
            'Timed out opening media source',
            () => { try { return loadProgressSeq + ':' + String(e.status || 0) + ':' + (e.getStreams?.() || []).length + ':' + String(e.getDuration?.() || 0) + ':' + JSON.stringify(ganimeEngineStats(e)) + ':' + String(e.ganimeLastIO?.mediaOpenAttempt || 0); } catch (_) { return undefined; } }
        );
        if (this._closed || this._failed || this.engine !== e) return;
        if (this._subtitleOff) e.ganimeSubtitleEnabled = false;
        this._preferDecoder = !ganimeShouldUseMSE(e.getStreams?.(), src);
        this._diagSample('loaded');
        this._tracksLoaded = true;
        this.emit('trackschange');
        this._observer = new MutationObserver(() => this.addSubtitles());
        this._observer.observe(this, {childList:true});
        this.emit('canplay');
        if (!this._wantPlay) this.requireTap('Tap to play', () => this.play(), 'play');
    }

    _needsAudioResumePrompt(engine = this.engine) {
        if (this._closed || this._failed || !engine || this._muted) return false;
        const Base = Object.getPrototypeOf(engine.constructor);
        const ctxState = Base?.audioContext?.state || engine.ganimeDiagnosticSnapshot?.()?.audioState || '';
        const isMse = !!engine.isMSE?.();
        if (isMse) {
            const media = engine.video || engine.audio || this.querySelector?.('video, audio') || null;
            if (media && media.muted === false && !media.paused) return false;
            return !!this._resumeRequested;
        }
        if (ctxState === 'running') return false;
        return !!engine.isSuspended?.();
    }

    _tryAutoResumeAudio() {
        if (this._closed || this._failed || this._autoResumingAudio) return;
        const e = this.engine;
        if (!e || (!this._resumeRequested && this._tapButton?._tapKind !== 'audio')) return;
        this._autoResumingAudio = true;
        this._unlockAudioFromGesture();
        this.enqueue(async eng => {
            if (!eng || this._closed || this._failed || (this.engine && eng !== this.engine)) return;
            await eng.resume?.();
            if (!eng || this._closed || this._failed || (this.engine && eng !== this.engine)) return;
            if (!eng.isMSE?.() && eng.isSuspended?.()) return;
            this.clearResume();
        }, () => {}).finally(() => { this._autoResumingAudio = false; });
    }

    _unlockAudioFromGesture() {
        if (this._closed || this._failed) return;
        try {
            if (typeof navigator !== 'undefined' && navigator.audioSession) {
                navigator.audioSession.type = 'playback';
                if (typeof Player !== 'undefined') Player._audioSessionSet = true;
            } else if (typeof Player !== 'undefined' && Player._audioSessionSet == null) {
                Player._audioSessionSet = false;
            }
        } catch (_) {
            if (typeof Player !== 'undefined') Player._audioSessionSet = false;
        }
        const primeSilentBuffer = (ctx) => {
            try {
                if (!ctx || ctx.state === 'closed' || ctx._gaSilentPrimed) return;
                if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
                    const buf = ctx.createBuffer(1, 1, 22050);
                    const src = ctx.createBufferSource();
                    src.buffer = buf;
                    src.connect(ctx.destination);
                    src.start(0);
                    ctx._gaSilentPrimed = true;
                }
            } catch (_) {}
        };
        try {
            const existingV = this._primedVideo || (typeof Player !== 'undefined' ? Player._primedVideo : null);
            if (!existingV && !this.engine?.video && typeof document !== 'undefined') {
                const v = document.createElement('video');
                if (v) {
                    v.playsInline = true;
                    v.setAttribute?.('playsinline', '');
                    v.setAttribute?.('webkit-playsinline', '');
                    v.muted = !!this._muted;
                    try { v.load?.(); } catch (_) {}
                    this._primedVideo = v;
                    if (typeof Player !== 'undefined') Player._primedVideo = v;
                }
            } else if (existingV && !this._primedVideo) {
                this._primedVideo = existingV;
            }
        } catch (_) {}
        const e = this.engine;
        const Base = e ? Object.getPrototypeOf(e.constructor) : ganimeAVPlayerClass;
        if (!Base) {
            try {
                const Ctx = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) || null;
                if (Ctx && typeof Player !== 'undefined') {
                    if (!Player._primedAudioCtx || Player._primedAudioCtx.state === 'closed') {
                        Player._primedAudioCtx = new Ctx();
                    }
                    if (Player._primedAudioCtx.state !== 'running') {
                        Player._primedAudioCtx.resume?.().catch?.(() => {});
                    }
                    primeSilentBuffer(Player._primedAudioCtx);
                }
            } catch (_) {}
            return;
        }
        try {
            if (Base.audioContext && Base.audioContext.state !== 'closed') {
                if (Base.audioContext.state !== 'running') {
                    Base.audioContext.resume().catch(() => {});
                }
                primeSilentBuffer(Base.audioContext);
            } else if (this._preferDecoder && typeof Base.startAudioPipeline === 'function') {
                // Synchronously constructs AVPlayer.audioContext inside the user tap before async decode startup.
                Base.startAudioPipeline(true).catch(() => {});
                Base.audioContext?.resume?.().catch(() => {});
                primeSilentBuffer(Base.audioContext);
            } else if (typeof Base.startAudioContext === 'function') {
                Base.startAudioContext().catch(() => {});
                Base.audioContext?.resume?.().catch(() => {});
                primeSilentBuffer(Base.audioContext);
            }
        } catch (_) {}
    }

    requireTap(label, action, kind = 'play') {
        if (this._closed) return;
        this._tapButton?.remove();
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.className = kind === 'audio' ? 'gp-start gp-start-audio' : 'gp-start';
        button._tapKind = kind;
        try { if (button.dataset) button.dataset.kind = kind; button.setAttribute?.('data-kind', kind); } catch (_) {}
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
        if (this._started && (!this._tapButton || this._tapButton._tapKind !== 'play')) this._tapButton?.remove();
    }

    promptResume() {
        if (this._closed || this._failed) return;
        if (this._tapButton && !this._tapButton.removed && this._tapButton._tapKind === 'play') return;
        if (!this._needsAudioResumePrompt(this.engine)) {
            if (this._tapButton?._tapKind === 'audio') this.clearResume();
            return;
        }
        this.requireTap('Tap to enable audio', () => {
            this.enqueue(async e => {
                if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) return;
                await e.resume();
                if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) return;
                if (!e.isMSE() && e.isSuspended()) this.promptResume();
                else this.clearResume();
            }, () => { if (!this._closed && !this._failed && this._needsAudioResumePrompt(this.engine)) this.promptResume(); });
        }, 'audio');
    }

    play() {
        this._wantPlay = true;
        if (!this._started && !this._playStartSettled) this._playStartSkipReason = null;
        if (this.engine && !this._closed && !this._failed) this.engine.ganimeUpdatePlayIntent?.(true);
        if (!this._loading) return this.load();
        return this.enqueue(async e => {
            if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) {
                if (!this._started && !this._playStartSettled) this._playStartSkipReason = this._closed ? 'closed' : this._failed ? 'failed' : 'engine-missing';
                return;
            }
            if (!this._wantPlay) {
                if (!this._started && !this._playStartSettled) {
                    this._playStartSkipReason = 'user-paused';
                    this._diagEvent('play-skipped', { playStartSkipReason: 'user-paused', playSkipReason: 'user-paused' });
                    this.emit('canplay');
                    this.emit('pause');
                    this.requireTap('Tap to play', () => this.play(), 'play');
                }
                return;
            }
            if (!this._started) {
                this._phase = 'Starting playback';
                this.emit('waiting');
            }
            const media = (e.useMSE || e.isMSE?.()) ? (e.video || e.audio) : null;
            const healthy = media && e.status === 6 && !media.paused && !media.seeking && media.readyState >= 3;
            if (this._wantPlay && (this.paused || (media && !healthy))) {
                if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) return;
                if (this._subtitleOff) e.ganimeSubtitleEnabled = false;
                this._tapButton?.remove();
                this._diagEvent('play-start');
                const startPlay = e.play();
                if (!this._started) {
                    await this._withProgressTimeout(startPlay, Number(this._openTimeoutMs) || GANIME_PLAY_START_TIMEOUT_MS, 'Timed out starting playback',
                        () => { try { return String(e.status || 0) + ':' + String(e.currentTime || 0) + ':' + String(e.getDuration?.() || 0) + ':' + JSON.stringify(ganimeEngineStats(e)); } catch (_) { return undefined; } });
                } else {
                    await startPlay;
                }
                if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) return;
            }
            if (this._wantPlay && healthy && !this.paused) e.ganimeRecordHealthyPlay?.();
            const engineSkip = e?.ganimePlayRecovery?.playSkipReason || null;
            if (engineSkip && !this._started && !this._playStartSettled) {
                this._playStartSkipReason = engineSkip;
                this._diagEvent('play-skipped', { playStartSkipReason: engineSkip, playSkipReason: engineSkip });
            }
            this._diagSample('play-settled');
            if (!this._closed && !this._failed && this._started && this._needsAudioResumePrompt(e)) this.promptResume();
        }, error => {
            if (this._closed || this._failed) return;
            if (error?.name === 'NotAllowedError') {
                if (!this._started && !this._playStartSettled) {
                    this._playStartSkipReason = 'not-allowed';
                    this._diagEvent('play-skipped', { playStartSkipReason: 'not-allowed', playSkipReason: 'not-allowed' });
                }
                this.emit('canplay');
                this.emit('pause');
                this.requireTap('Tap to play', () => this.play(), 'play');
            }
            else this.fail(error);
        });
    }

    pause() {
        this._wantPlay = false;
        if (!this._started && !this._playStartSettled) this._playStartSkipReason = 'user-paused';
        if (this.engine && !this._closed && !this._failed) this.engine.ganimeUpdatePlayIntent?.(false);
        return this.enqueue(e => {
            const media = (e.useMSE || e.isMSE?.()) ? (e.video || e.audio) : null;
            if (!this._wantPlay && this._started && (!this.paused || (media && (e.status === 6 || e.status === 9 || !media.paused)))) return e.pause();
        });
    }

    /* Progress-aware snapshot: clock + MSE buffered range + decoder
       frame counters + network/ready state where exposed. A frozen
       clock while buffered-ahead grows is network recovery, not a
       fatal decoder stall. */
    _progressSnapshot() {
        const e = this.engine;
        let bufferedEnd = null, readyState = null, networkState = null, dropped = null, totalFrames = null;
        try {
            const v = this.querySelector?.('video');
            if (v) {
                readyState = v.readyState; networkState = v.networkState;
                if (v.buffered?.length) bufferedEnd = v.buffered.end(v.buffered.length - 1);
                const q = v.getVideoPlaybackQuality?.();
                if (q) { dropped = q.droppedVideoFrames; totalFrames = q.totalVideoFrames; }
            }
        } catch (_) {}
        return {
            clock: this.currentTime, bufferedEnd, readyState, networkState,
            dropped, totalFrames, stats: ganimeEngineStats(e),
            mse: (() => { try { return !!e?.isMSE?.(); } catch (_) { return null; } })(),
            suspended: (() => { try { return !!e?.isSuspended?.(); } catch (_) { return null; } })(),
            audioRendered: !!this._audioRendered, videoRendered: !!this._videoRendered,
            trackLoading: this._trackLoading || 0,
            capabilities: this._capabilities || (this._capabilities = ganimeMediaCapabilities())
        };
    }
    watchPlayback() {
        clearInterval(this._stallWatch);
        let last = this.currentTime, stalled = 0, seekWarned = false, seekFailed = false;
        let lastSnap = this._progressSnapshot();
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
                    const snapshot = this._progressSnapshot();
                    const target = this._seekTargetSec;
                    this.fail(Object.assign(new Error('Timed out buffering seek position'), {name:'TimeoutError'}), {
                        phase:'Seeking',snapshot,target,actualSeconds:Number(e.currentTime || 0) / 1000
                    });
                    return;
                }
                stalled = 0;
                return;
            }
            seekWarned = false;
            seekFailed = false;
            const now = this.currentTime;
            const snap = this._progressSnapshot();
            const networkProgress = snap.bufferedEnd != null && lastSnap.bufferedEnd != null
                && snap.bufferedEnd > lastSnap.bufferedEnd + 0.05 ||
                ganimeCounterAdvanced(lastSnap.stats, snap.stats, ['bufferReceiveBytes','audioPacketCount','videoPacketCount']);
            const decoderProgress = snap.totalFrames != null && lastSnap.totalFrames != null
                && snap.totalFrames > lastSnap.totalFrames ||
                ganimeCounterAdvanced(lastSnap.stats, snap.stats, ['audioFrameDecodeCount','videoFrameDecodeCount','audioFrameRenderCount','videoFrameRenderCount']);
            lastSnap = snap;
            if (this._trackLoading > 0) { stalled = 0; last = now; return; }
            if (this.paused || Math.abs(now - last) > 0.05 || networkProgress || decoderProgress
                || (this.duration && now >= this.duration - 0.1)) {
                stalled = 0;
                last = now;
                return;
            }
            if (++stalled === 5) {
                this.emit('stalled');
                if (this._needsAudioResumePrompt(e)) this.promptResume();
            }
            // Initial stall is recoverable; only release after a prolonged
            // freeze with no observed clock, network or decoder progress.
            if (stalled >= 45 && !this._resumeRequested && (e.isMSE() || !e.isSuspended())) {
                this.fail(Object.assign(new Error('Playback made no progress for 45 seconds'), {name:'TimeoutError'}), {
                    phase:'Playback stall',snapshot:snap,actualSeconds:now
                });
                return;
            }
            if (stalled === 15 && !this._resumeRequested && (e.isMSE() || !e.isSuspended())) {
                this._diagSample('stall');
                this._stalledAt = now;
                this.lastDiagnostic = { phase: 'Playback stall', raw: 'clock+buffered+frames frozen 15s', snapshot: snap };
                try { console.warn('[GAnime] progress-aware stall', this.lastDiagnostic); } catch (_) {}
                this.lastFailure = 'Clock stopped at ' + now.toFixed(2) + ' s · ' +
                    (snap.mse ? 'MSE' : 'decoder') + ' · bufferedEnd ' + snap.bufferedEnd +
                    ' · readyState ' + snap.readyState + ' · networkState ' + snap.networkState +
                    ' · frames ' + snap.totalFrames + ' dropped ' + snap.dropped +
                    ' · received bytes ' + (snap.stats.bufferReceiveBytes ?? 'unknown') +
                    ' · decoded frames ' + (snap.stats.videoFrameDecodeCount ?? 'unknown') +
                    ' · first audio ' + snap.audioRendered + ' · first video ' + snap.videoRendered;
                this.emit('error');
            }
        }, 1000);
    }

    /* Optional subtitle NETWORK work runs OFF the serial engine
       queue, so a slow/404/CORS subtitle host cannot block seek,
       play/pause or track selection. Only the Libmedia call itself
       is sequenced on the queue (its async API requirement). */
    async _prepareSubtitleInput({source, lang, title}) {
        const isUrl = typeof source === 'string' && /^https?:\/\//i.test(source);
        const isVttFile = typeof File !== 'undefined' && source instanceof File && /\.vtt$/i.test(source.name || '');
        if (!isUrl && !isVttFile) return {source, lang, title};
        let raw, name;
        if (isVttFile) {
            raw = await source.text();
            name = source.name || 'external.vtt';
        } else {
            const request = new AbortController();
            const parent = this.requests.signal;
            const cancel = () => request.abort();
            if (parent?.aborted) cancel();
            else parent?.addEventListener('abort', cancel, {once:true});
            const timer = setTimeout(cancel, 10000);
            try {
                const resp = await fetch(source, {signal:request.signal, mode:'cors', credentials:'omit'});
                if (!resp.ok) throw Error('Subtitle HTTP ' + resp.status);
                raw = await resp.text();
            } finally {
                clearTimeout(timer);
                parent?.removeEventListener('abort', cancel);
            }
            name = (source.split(/[?#]/)[0].split('/').pop() || 'external.srt');
            if (!/\.(vtt|srt|ass|ssa)$/i.test(name)) name += '.srt';
        }
        if (/\.vtt$/i.test(name)) {
            const srtText = ganimeVttToSrt(raw);
            if (!srtText.trim()) throw Error('Empty WebVTT subtitle');
            return {source: new File([srtText], name.replace(/\.vtt$/i, '.srt'), {type: 'text/plain'}), lang, title};
        }
        if (!raw.trim()) throw Error('Empty subtitle file');
        return {source: new File([raw], name, {type: 'text/plain'}), lang, title};
    }
    async _loadSubtitleInput(engine, input) {
        const prepared = await this._prepareSubtitleInput(input);
        return engine.loadExternalSubtitle(prepared);
    }

    addSubtitles() {
        if (!this._started || this._closed) return;
        for (const track of this.querySelectorAll(':scope > track[src]')) {
            if (!track.src || this._subs.has(track.src)) continue;
            /* Cap auto-loaded external subtitles: addon batches can
               append dozens of tracks seconds into playback, and
               loading every one on the serial engine queue stalls/
               stops video ("could not load track" at ~7s). Tracks
               are pre-sorted preferred-language first, so load the
               first few; the rest load lazily when the user picks
               them in the subtitle menu (_forceSubSrcs). */
            const forced = this._forceSubSrcs.has(track.src);
            if (!forced && this._extSubLoads >= 3) continue;
            this._subs.add(track.src);
            this._extSubLoads++;
            const src = track.src;
            const op=++ganimeDiagSerial;
            this._diagEvent('track-start',{op,kind:'subtitle',source:'addon'});
            // Network first, off-queue; engine call sequenced after.
            this._prepareSubtitleInput({source:src, lang:track.srclang, title:track.label})
                .then(prepared => this.enqueue(async e => {
                    this._trackLoading++;
                    try {
                        const result = await e.loadExternalSubtitle(prepared);
                        this._diagEvent('track-settled',{op,kind:'subtitle',source:'addon',ret:result});
                        if (result !== 0) throw Error('Subtitle loadExternalSubtitle ret: ' + result);
                        if (this._subtitleOff) e.setSubtitleEnable(false);
                        this._subtitleEnabled = !this._subtitleOff && e.ganimeSubtitleEnabled !== false && (e.getSelectedSubtitleStreamId?.() ?? -1) >= 0;
                        this.emit('trackschange');
                    } finally {
                        this._trackLoading = Math.max(0, this._trackLoading - 1);
                    }
                }, error => { this._diagEvent('track-failed',{op,kind:'subtitle',source:'addon',...ganimeDiagError(error)});this._subs.delete(src); this._trackFailed(error); }))
                .catch(error => { if (!this._closed) { this._diagEvent('track-failed',{op,kind:'subtitle',source:'addon',...ganimeDiagError(error)});this._subs.delete(src); this._trackFailed(error); } });
        }
    }

    async tracks(audio) {
        const e = this.engine;
        if ((!this._started && !this._tracksLoaded) || !e) return [];
        const enabled = audio || (this._subtitleEnabled && !this._subtitleOff);
        const kind = audio ? 'Audio' : 'Subtitle';
        const manifest = e.isHls() || e.isDash();
        const selected = audio ? e.getSelectedAudioStreamId() : e.getSelectedSubtitleStreamId();
        const external = new Set((e.externalSubtitleTasks || []).map(t => t.streamId));
        const streams = e.getStreams().filter(s => ganimeStreamMeta(s).type === (audio ? 1 : 3));
        const embedded = streams.filter(s => !manifest || (!audio && external.has(s.id))).map((s, index) => {
            const meta = s.metadata || {};
            const language = meta.languageString || meta.language || '';
            const title = meta.title || meta.name || '';
            return {id:manifest ? 'external:' + s.id : s.id, language,
                label:title && language && title !== language ? title + ' · ' + language : title || language || kind + ' ' + (index + 1),
                active:enabled && s.id === selected};
        });
        if (!manifest) return embedded;
        const info = await (audio ? e.getAudioList() : e.getSubtitleList());
        if (this.engine !== e || this._closed) return [];
        return (info?.list || []).map((item, id) => ({
            id, language:item.lang || '', codec:item.codec,
            label:item.lang || kind + ' ' + (id + 1),
            active:enabled && id === info.selectedIndex && (audio || !external.has(selected))
        })).concat(embedded);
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
            label: (item.height ? item.height + 'p' + (item.height >= 1440 ? ' (Beta)' : '') : 'Level ' + (id + 1)) + (item.bandwidth ? ' (' + Math.round(item.bandwidth / 1000) + ' kbps)' : ''),
            active: id === info.selectedIndex
        }));
    }

    selectAudioTrack(id) {
        if (!this._started || this._closed || this._failed) return Promise.resolve(false);
        let ok = false;
        return this.enqueue(async e => {
            if (!e || this._closed || this._failed || (this.engine && e !== this.engine)) return false;
            let prev;
            try {
                prev = e.isHls?.() || e.isDash?.()
                    ? (await e.getAudioList())?.selectedIndex
                    : e.getSelectedAudioStreamId?.();
            } catch (prevErr) {
                this._diagEvent('track-failed', { op: ++ganimeDiagSerial, kind: 'audio', source: 'embedded', ...ganimeDiagError(prevErr) });
                try { console.warn('[GAnime] audio track pre-read failed', prevErr); } catch (_) {}
            }
            this._trackLoading++;
            try {
                const op=++ganimeDiagSerial;
                this._diagEvent('track-start',{op,kind:'audio',source:'embedded'});
                try {
                    const res = await e.selectAudio(Number(id));
                    if (res === false) throw Error('selectAudio rejected or busy');
                    this._diagEvent('track-settled',{op,kind:'audio',source:'embedded'});
                    ok = true;
                    return true;
                } catch(error) {
                    this._diagEvent('track-failed',{op,kind:'audio',source:'embedded',...ganimeDiagError(error)});
                    throw error;
                }
            } catch (error) {
                // Restore previous audio so a bad switch cannot leave
                // playback silent/stopped, then toast non-fatally.
                if (prev != null && Number(prev) >= 0 && Number(prev) !== Number(id) && !this._closed && !this._failed) {
                    try {
                        const rb = await e.selectAudio(Number(prev));
                        if (rb === false) throw Error('Audio rollback rejected');
                    } catch (rbErr) {
                        this._diagEvent('track-failed', { op: ++ganimeDiagSerial, kind: 'audio', source: 'embedded', ...ganimeDiagError(rbErr) });
                        try { console.warn('[GAnime] audio track rollback failed', rbErr); } catch (_) {}
                    }
                }
                throw error;
            } finally {
                this._trackLoading = Math.max(0, this._trackLoading - 1);
                this.emit('trackschange');
            }
        }, error => { this._trackFailed(error); return false; }).then(v => ok && v !== false);
    }

    selectVideoTrack(id) {
        if (this._started) return this.enqueue(e => e.selectVideo(Number(id)), error => this._trackFailed(error));
    }

    selectSubtitleTrack(id, {manual = true} = {}) {
        if (!this._started || (!manual && this._subtitleOff)) return Promise.resolve(!this._subtitleOff);
        const version = ++this._subtitleChoiceVersion;
        if (manual && id == null) {
            this._subtitleOff = true;
            this._subtitleEnabled = false;
            if (this.engine) this.engine.ganimeSubtitleEnabled = false;
        }
        let ok = false;
        return this.enqueue(async e => {
            if (version !== this._subtitleChoiceVersion) return false;
            const prevEnabled = this._subtitleEnabled, prevOff = this._subtitleOff;
            const op=++ganimeDiagSerial;
            this._diagEvent('track-start',{op,kind:'subtitle',source:'embedded'});
            this._trackLoading++;
            try {
                if (id != null) {
                    const external = typeof id === 'string' && id.startsWith('external:');
                    const target = Number(external ? id.slice(9) : id);
                    const manifest = e.isHls() || e.isDash();
                    if (manifest || e.getSelectedSubtitleStreamId?.() !== target || !e.subtitleRender) await e.selectSubtitle(target, external);
                    if ((!manifest || external) && e.getSelectedSubtitleStreamId?.() !== target) throw Error('selectSubtitle track unavailable');
                }
                if (this._closed || version !== this._subtitleChoiceVersion) return false;
                e.setSubtitleEnable(id != null);
                this._subtitleOff = manual ? id == null : prevOff;
                this._subtitleEnabled = id != null;
                this._diagEvent('track-settled',{op,kind:'subtitle',source:'embedded'});
                ok = true;
                return true;
            } catch (error) {
                this._diagEvent('track-failed',{op,kind:'subtitle',source:'embedded',...ganimeDiagError(error)});
                if (version === this._subtitleChoiceVersion) {
                    this._subtitleOff = prevOff;
                    this._subtitleEnabled = prevEnabled && !prevOff;
                    try { e.setSubtitleEnable(this._subtitleEnabled); } catch (_) {}
                }
                throw error;
            } finally {
                this._trackLoading = Math.max(0, this._trackLoading - 1);
                this.emit('trackschange');
            }
        }, error => { this._trackFailed(error); return false; }).then(v => ok && v !== false);
    }
}

if (!customElements.get('ganime-libmedia')) customElements.define('ganime-libmedia', GAnimeAVPlayer);


/* Native <video> adapter for iOS: same app-facing interface as the
   Libmedia adapter (currentTime/duration/paused/play/pause/events,
   resume + auto-mark hooks in Player.open keep working). No
   crossorigin attribute: progressive playback does not need CORS,
   unlike Libmedia fetch demuxing. Native controls shown. */
class GAnimeNativePlayer extends HTMLElement {
    constructor() {
        super();
        this.paused = true;
        this.duration = 0;
        this._volume = 1; this._rate = 1; this._muted = false;
        this._closed = false; this._failed = false; this._started = false;
        this.requests = new AbortController();
        this._subs = new Set();
    }
    connectedCallback() {
        Object.assign(this.style, {display:'block', width:'100%', height:'100%', position:'relative', background:'#000'});
        this._ensureVideo();
    }
    _ensureVideo() {
        if (this._video) return this._video;
        const v = document.createElement('video');
        v.controls = true;
        v.playsInline = true;
        v.setAttribute('playsinline', '');
        v.setAttribute('webkit-playsinline', '');
        v.preload = 'auto';
        Object.assign(v.style, {width:'100%', height:'100%', display:'block', background:'#000', objectFit:'contain'});
        const fwd = (name, fn) => v.addEventListener(name, () => { if (!this._closed) { if (fn) fn(); this.dispatchEvent(new Event(name)); } });
        fwd('loadedmetadata', () => { this.duration = Number(v.duration) || 0; this._started = true; this.dispatchEvent(new Event('durationchange')); this.dispatchEvent(new Event('trackschange')); });
        fwd('durationchange', () => { this.duration = Number(v.duration) || 0; });
        fwd('canplay');
        fwd('playing', () => { this.paused = false; this._tapButton?.remove(); });
        fwd('play', () => { this.paused = false; });
        fwd('pause', () => { this.paused = true; });
        fwd('ended', () => { this.paused = true; });
        fwd('timeupdate'); fwd('waiting'); fwd('stalled'); fwd('seeked'); fwd('seeking');
        v.addEventListener('error', () => {
            if (this._closed || this._failed) return;
            this._failed = true;
            const code = v.error?.code;
            this.lastFailure = 'Opening media source — ' + (code === 4
                ? 'This container/codec is not supported on iPad/iPhone. Pick an MP4 (H.264) or HLS source, or use External player.'
                : code === 2 ? 'Network error loading this source. Try another source.'
                : 'This source could not be opened on iPad/iPhone. Try an MP4/HLS source or External player.');
            try { console.warn('[GAnime] native player error', code, v.error?.message); } catch (_) {}
            this.dispatchEvent(new Event('error'));
        });
        this._video = v;
        this.appendChild(v);
        this._moveTracks();
        this._observer = new MutationObserver(() => this._moveTracks());
        this._observer.observe(this, {childList:true});
        return v;
    }
    _moveTracks() {
        if (!this._video) return;
        for (const track of this.querySelectorAll(':scope > track[src]')) {
            if (this._subs.has(track.src)) { track.remove(); continue; }
            this._subs.add(track.src);
            this._video.appendChild(track);
        }
    }
    disconnectedCallback() {
        if (this._closed) return;
        this._closed = true;
        this.requests.abort();
        this._observer?.disconnect();
        try { this._tapButton?.remove(); } catch (_) {}
        if (this._video) { try { this._video.pause(); this._video.removeAttribute('src'); this._video.load(); } catch (_) {} }
    }
    get currentTime() { return Number(this._video?.currentTime || 0); }
    set currentTime(seconds) {
        const v = this._ensureVideo();
        const target = Math.max(0, Number(seconds) || 0);
        try { v.currentTime = target; } catch (_) {}
    }
    get volume() { return this._video ? this._video.volume : this._volume; }
    set volume(value) { this._volume = Math.max(0, Math.min(1, Number(value) || 0)); if (this._video) this._video.volume = this._volume; }
    get muted() { return this._video ? this._video.muted : this._muted; }
    set muted(value) { this._muted = !!value; if (this._video) this._video.muted = this._muted; }
    get playbackRate() { return this._video ? this._video.playbackRate : this._rate; }
    set playbackRate(value) { this._rate = Number(value) || 1; if (this._video) this._video.playbackRate = this._rate; }
    load() {
        if (!this._loading) {
            this._loading = Promise.resolve().then(() => {
                if (this._closed || this._failed) return;
                const v = this._ensureVideo();
                if (this._closed || this._failed) return;
                const src = this.getAttribute('src') || '';
                if (src && v.getAttribute('src') !== src) v.setAttribute('src', src);
                v.load();
                if (this._wantPlay) this.play();
                else this.requireTap('Tap to play', () => this.play());
            });
        }
        return this._loading;
    }
    requireTap(label, action) {
        if (this._closed) return;
        this._tapButton?.remove();
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.className = 'gp-start';
        button.addEventListener('click', event => { event.stopPropagation(); button.remove(); action(); }, {once:true});
        this._tapButton = button;
        this.appendChild(button);
    }
    play() {
        if (this._closed || this._failed) return Promise.resolve();
        this._wantPlay = true;
        const v = this._ensureVideo();
        if (!v.getAttribute('src')) return this.load();
        this._tapButton?.remove();
        const p = v.play();
        if (p && p.catch) p.catch(error => {
            if (!this._closed && !this._failed && error?.name === 'NotAllowedError') this.requireTap('Tap to play', () => this.play());
        });
        return Promise.resolve(p).catch(() => {});
    }
    pause() { this._wantPlay = false; try { this._video?.pause(); } catch (_) {} return Promise.resolve(); }
    async getAudioTracks() { return []; }
    async getSubtitleTracks() { return []; }
    async getVideoTracks() { return []; }
    selectAudioTrack() {}
    selectVideoTrack() {}
    selectSubtitleTrack() {}
}
if (!customElements.get('ganime-native')) customElements.define('ganime-native', GAnimeNativePlayer);

// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async open(url, label, streamObj, openOpts = {}) {
        if (!url || !/^https?:\/\//i.test(url)) return;
        clearTimeout(this._autoRetryTimer);
        this._autoRetryTimer = null;
        const retryCount = Number(openOpts?._autoRetryCount || 0);
        this.destroyInstance({ preservePrimedMedia: retryCount > 0 });
        const gen = this._claimGen();
        const profile = Storage.getActiveProfileId();
        this._jumpSeq = (this._jumpSeq || 0) + 1;
        this._scrollY = window.scrollY;
        this.currentUrl = url;
        this.currentLabel = label || 'Stream';
        this._locked = false;
        this._chaptersOpen = false;
        this._toolsOpen = false;
        this._scrubbing = false;
        this._scrubSec = null;
        const overlay = document.getElementById('playerOverlay');
        if (!overlay) return;
        /* Layout Phase 4: returning to the app (tab switch, app
           switch) while the player is open can leave the fixed
           layers misplaced the same way a close can — run the
           same reset. Registered once; the currentUrl guard
           makes it a no-op once the player is closed. */
        if (!this._visHandler) {
            this._visHandler = () => {
                if (!document.hidden && this.currentUrl) {
                    if (this._inPiP || document.pictureInPictureElement || this._moviVideo?.()?.webkitPresentationMode === 'picture-in-picture') {
                        this._syncViewportLayout?.();
                        this._syncGlassControls?.();
                        this._wakeTopBar?.();
                        return;
                    }
                    this._restoreLayout();
                }
            };
            document.addEventListener('visibilitychange', this._visHandler);
        }
        const settings = this._settings();

        /* Sync auto-fullscreen FIRST, before any await, while the
           click gesture from App.playStreamAt is still alive. */
        overlay.classList.remove('hidden', 'gp-locked', 'gp-lock-idle', 'gp-controls-idle');
        overlay.classList.toggle('gp-noload', settings.loadingOverlay === false);
        overlay.classList.toggle('gp-ios-device', !!this._isIOS?.());
        this._sourcesOpen = false;
        this._episodesOpen = false;
        clearInterval(this._srcPoll);
        if (settings.autoFullscreen !== false && !document.fullscreenElement && !document.webkitFullscreenElement) {
            if (typeof this._enterFullscreen === 'function') {
                this._enterFullscreen();
            } else if (this._nativeFsAvailable(overlay) && !this._isIPhone?.()) {
                try {
                    const fn = overlay.requestFullscreen || overlay.webkitRequestFullscreen;
                    const fp = fn?.call(overlay);
                    if (fp && fp.catch) fp.catch(() => {});
                } catch (e) {}
            } else {
                this._setPseudoFs?.(true);
            }
        }

        this.ensureStyles();
        const st = (typeof App !== 'undefined' && App.streamsState) || {};
        const t = st.titleId && typeof App !== 'undefined' ? App.titleById(st.titleId) : null;
        const labelEp = Number((/(?:Episode|Ep\.?)\s*(\d+)/i.exec(String(label || '')) || [])[1] || 0);
        const ep = labelEp || st.episode || 0;
        const nameLines = ((streamObj && streamObj.name) || '').split('\n');
        const addonName = (nameLines[0] || '').trim();
        const parsedRes = typeof App !== 'undefined' && App._streamResolution ? App._streamResolution(streamObj) : 0;
        const rawQual = (nameLines[1] || '').trim();
        const quality = parsedRes === 4320 && (!rawQual || /\b(2160p?|4k|uhd)\b/i.test(rawQual))
            ? '4320p'
            : (rawQual || ((/(4320|2160|1440|1080|720|480)p/i.exec(url) || [])[0] || ''));
        const subParts = [];
        if (quality) subParts.push(quality);
        if (addonName) subParts.push(addonName);
        if (t && t.type !== 'Movie' && ep) subParts.push('S' + ganimeParseSeason(t, streamObj, label) + ' · E' + ep);
        const baseSubText = subParts.join(' · ') || 'Stream';
        this._baseSubText = baseSubText;
        const esc = s => this._escLabel ? this._escLabel(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        const titleText = (t && t.title) || this.currentLabel || 'Stream';
        const statusText = retryCount > 0 ? 'Retrying source (2/2)…' : (subParts.join(' · ') || 'Loading…');
        const stepSec = this._seekInterval ? this._seekInterval() : 5;
        const fitIdx = this._savedFitIndex ? this._savedFitIndex() : 0;
        const fitLabel = (this._FIT_MODES && this._FIT_MODES[fitIdx]?.label) || 'Fit';
        const fsActive = this._isFullscreenActive?.() || overlay.classList?.contains?.('gp-pseudo-fs');
        const hideFsBtn = !!(fsActive && this._isIOS?.());

        overlay.innerHTML = `
            <div id="moviContainer"></div>
            <div class="gp-scrim" aria-hidden="true"></div>
            <div id="gpGestureLayer" class="gp-gesture"></div>
            <div class="gp-movi-top">
                <div class="gp-top-left">
                    <button id="gpBack" class="gp-circle" type="button" title="Back" aria-label="Back"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg></button>
                    <div id="gpTitlePill" class="gp-title-pill">
                        <div id="gpTitleMain" class="gp-title-main" data-raw-title="${esc(titleText)}">${esc(titleText)}</div>
                        <div id="gpTitleSub" class="gp-title-sub">${esc(statusText)}</div>
                    </div>
                </div>
                <div class="gp-top-right">
                    <button id="gpChaptersBtn" class="gp-circle" type="button" title="Chapters" aria-label="Chapters" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg></button>
                    <button id="gpAudioBtn" class="gp-circle" type="button" title="Audio Tracks" aria-label="Audio Tracks" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg></button>
                    <button id="gpSubsBtn" class="gp-circle" type="button" title="Subtitles (C)" aria-label="Subtitles" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"></rect><path d="M7 15h4M15 15h2M7 11h2M13 11h4"></path></svg></button>
                    <button id="gpExt" class="gp-circle" type="button" title="Open in External Player (VLC / MPV / Infuse)" aria-label="External Player"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></button>
                    <span class="gp-secondary-tools"></span>
                    <button id="gpMoreToolsBtn" class="gp-circle" type="button" title="More Tools" aria-label="More Tools"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.75"></circle><circle cx="12" cy="12" r="1.75"></circle><circle cx="19" cy="12" r="1.75"></circle></svg></button>
                </div>
            </div>
            <div class="gp-center">
                <button id="gpRwBtn" class="gp-center-btn gp-center-seek" type="button" title="Rewind ${stepSec}s" aria-label="Rewind ${stepSec} seconds">${this._svgSeekBack?.(stepSec) || ''}</button>
                <div class="gp-center-play-wrap">
                    <button id="gpPlayCenter" class="gp-center-btn gp-center-play" type="button" title="Play / Pause (Space)" aria-label="Play or Pause"><span id="gpPlayGlyph" class="gp-play-glyph" data-state="play">${this._svgPlay?.() || ''}</span><span class="gp-buf-spin" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/><circle cx="18" cy="18" r="14" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="56 36"/></svg></span></button>
                    <div id="gpBufSpeed" class="gp-buf-speed" aria-live="polite">Connecting…</div>
                </div>
                <button id="gpFfBtn" class="gp-center-btn gp-center-seek" type="button" title="Forward ${stepSec}s" aria-label="Forward ${stepSec} seconds">${this._svgSeekFwd?.(stepSec) || ''}</button>
            </div>
            <div class="gp-bottom">
                <div class="gp-seek-row">
                    <span id="gpTimeCur" class="gp-time">0:00</span>
                    <div id="gpSeekWrap" class="gp-seek-wrap" role="slider" aria-label="Seek position">
                        <div class="gp-seek-rail">
                            <div id="gpSeekBuf" class="gp-seek-buf"></div>
                            <div id="gpSeekFill" class="gp-seek-fill"></div>
                            <div id="gpSeekChapters" class="gp-seek-chapters"></div>
                            <div id="gpSeekThumb" class="gp-seek-thumb"></div>
                        </div>
                    </div>
                    <span id="gpTimeDur" class="gp-time" title="Tap to toggle remaining time">0:00</span>
                </div>
                <div class="gp-pill-row">
                    <div class="gp-pill-left">
                        <button id="gpLockBtn" class="gp-pill" type="button" title="Lock Controls">Lock</button>
                        <button id="gpSpeedBtn" class="gp-pill" type="button" title="Playback Speed">1x</button>
                        <button id="gpFitBtn" class="gp-pill" type="button" title="Aspect Fit">${esc(fitLabel)}</button>
                    </div>
                    <div class="gp-pill-right">
                        <button id="gpMoviSrcBtn" class="gp-pill" type="button" title="Sources (S)">Sources</button>
                        <button id="gpMoviEpBtn" class="gp-pill" type="button" title="Episodes (E)">Episodes</button>
                        <button id="gpNextBtn" class="gp-pill" type="button" title="Next Episode (N)" hidden>Next Ep</button>
                        <button id="gpFsBtn" class="gp-pill" type="button" title="${fsActive ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}" aria-label="${fsActive ? 'Exit fullscreen' : 'Enter fullscreen'}" aria-pressed="${!!fsActive}"${hideFsBtn ? ' hidden' : ''}>${fsActive ? (this._svgCompress?.() || '') : (this._svgExpand?.() || '')}</button>
                    </div>
                </div>
            </div>
            <button id="gpUnlockBtn" class="gp-pill" type="button">Tap to Unlock</button>
            <button id="aniskipBtn"></button>
            <div id="playerMsg" class="player-msg hidden"></div>
            <div class="gp-movi-pop gp-sheet-right" id="gpChaptersPop"></div>
            <div class="gp-movi-pop gp-sheet-right" id="gpToolsPop"></div>
            <div class="gp-movi-pop" id="gpMoviEp"></div>
            <div class="gp-src-back" id="gpSrcBack"></div>`;
        document.getElementById('gpFsBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this.toggleFullscreen?.({ fromFsBtn: true }); this._wakeTopBar?.(); });
        document.getElementById('gpBack')?.addEventListener('click', () => this.close());
        document.getElementById('gpExt')?.addEventListener('click', () => this.openInM3U());
        document.getElementById('gpMoviEpBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this.toggleEpisodes(); });
        document.getElementById('gpMoviSrcBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this.toggleSources(); });
        document.getElementById('gpRwBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); const s = this._seekInterval?.() || 5; this.seekBy(-s); this._spinSeek?.(-1); this._wakeTopBar?.(); });
        document.getElementById('gpFfBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); const s = this._seekInterval?.() || 5; this.seekBy(s); this._spinSeek?.(1); this._wakeTopBar?.(); });
        document.getElementById('gpPlayCenter')?.addEventListener('click', (ev) => { ev.stopPropagation(); this.togglePlay(); this._wakeTopBar?.(); });
        document.getElementById('gpLockBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._toggleLock?.(); });
        document.getElementById('gpUnlockBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._toggleLock?.(); });
        document.getElementById('gpSpeedBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._cycleSpeed?.(); this._wakeTopBar?.(); });
        document.getElementById('gpFitBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._cycleGlassFit?.(); this._wakeTopBar?.(); });
        document.getElementById('gpNextBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this.nextEpisode?.(); });
        document.getElementById('gpChaptersBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._toggleChapters?.(); });
        document.getElementById('gpMoreToolsBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._toggleToolsSheet?.(); });
        document.getElementById('gpAudioBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._trackUI?.audio?.click?.(); });
        document.getElementById('gpSubsBtn')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._trackUI?.subs?.click?.(); });
        document.getElementById('gpTimeDur')?.addEventListener('click', (ev) => { ev.stopPropagation(); this._showRemaining = !this._showRemaining; this._syncGlassControls?.(); this._wakeTopBar?.(); });
        if (typeof PlayerPlus !== 'undefined') {
            PlayerPlus.attachOverlayControls();
            PlayerPlus.updateMediaSession(t, ep);
        }

        if (this._keyHandler) document.removeEventListener('keydown', this._keyHandler);
        this._keyHandler = (ev) => {
            const ov = document.getElementById('playerOverlay');
            if (!ov || ov.classList.contains('hidden')) return;
            if (document.getElementById('gaDialogBackdrop')) return;
            if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
            if (ev.target?.isContentEditable) return;
            this._wakeTopBar();
            if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
            const k = ev.key;
            if (k === 'Escape') {
                if (this._sourcesOpen) { ev.preventDefault(); this.closeSources(); }
                else if (this._episodesOpen) { ev.preventDefault(); this.closeEpisodes(); }
                else if (this._chaptersOpen) { ev.preventDefault(); this._closeChapters?.(); }
                else if (this._toolsOpen) { ev.preventDefault(); this._closeToolsSheet?.(); }
                else if (this._isFullscreenActive?.()) {
                    ev.preventDefault();
                    this._exitFullscreen?.({ fromFsBtn: true });
                } else {
                    ev.preventDefault();
                    this.close();
                }
            } else if (this._sourcesOpen || document.getElementById('gpSrcBack')?.classList?.contains?.('open')) {
                return;
            } else if (k === ' ' || k === 'k' || k === 'K') { ev.preventDefault(); this.togglePlay();
            } else if (k === 'ArrowLeft') { ev.preventDefault(); this.seekBy(-this._seekInterval());
            } else if (k === 'ArrowRight') { ev.preventDefault(); this.seekBy(this._seekInterval());
            } else if (k === 'j' || k === 'J') { ev.preventDefault(); this.seekBy(-10);
            } else if (k === 'l' || k === 'L') { ev.preventDefault(); this.seekBy(10);
            } else if (k === 'ArrowUp') { ev.preventDefault(); this.adjustVolume(0.1);
            } else if (k === 'ArrowDown') { ev.preventDefault(); this.adjustVolume(-0.1);
            } else if (k === 'm' || k === 'M') { ev.preventDefault(); this.toggleMute();
            } else if (k === 'f' || k === 'F') { ev.preventDefault(); this.toggleFullscreen({ fromFsBtn: true });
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
        if (this._touchTrackHandler) {
            try { overlay.removeEventListener('pointerdown', this._touchTrackHandler, true); } catch (e) {}
            try { overlay.removeEventListener('touchstart', this._touchTrackHandler, true); } catch (e) {}
        }
        this._touchTrackHandler = (ev) => {
            if (ev?.type === 'touchstart' || (ev?.pointerType && ev.pointerType !== 'mouse')) {
                this._lastNonMouseAt = Date.now();
            }
        };
        overlay.addEventListener('pointerdown', this._touchTrackHandler, { capture: true, passive: true });
        overlay.addEventListener('touchstart', this._touchTrackHandler, { capture: true, passive: true });
        if (this._moveHandler) {
            try { overlay.removeEventListener('mousemove', this._moveHandler); } catch (e) {}
            try { overlay.removeEventListener('pointermove', this._moveHandler); } catch (e) {}
            try { overlay.removeEventListener('pointerdown', this._moveHandler); } catch (e) {}
        }
        let lastMoveX = -1, lastMoveY = -1;
        this._moveHandler = (ev) => {
            if (ev?.type === 'pointermove' && ev.pointerType && ev.pointerType !== 'mouse') return;
            if (ev?.type === 'mousemove' || ev?.type === 'pointermove') {
                const now = Date.now();
                if (now - (this._lastNonMouseAt || 0) < 800) return;
                if (now - (this._lastHudToggleAt || 0) < 400) return;
                if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
                    if (ev.clientX === lastMoveX && ev.clientY === lastMoveY) return;
                    lastMoveX = ev.clientX;
                    lastMoveY = ev.clientY;
                }
                this._wakeTopBar(false, 'wake:mouse');
                return;
            }
            this._wakeTopBar();
        };
        overlay.addEventListener('mousemove', this._moveHandler, { passive: true });
        overlay.addEventListener('pointermove', this._moveHandler, { passive: true });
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
        /* Boot: null unless explicit Off or preferred None was persisted
           across episode switch — do not disable auto-select otherwise. */
        const keepSubOff = !!this._subtitleOff || settings.preferredSubtitleLanguage === 'None';
        this._subChoice = keepSubOff ? { kind: 'off', id: null } : null;
        this._subManual = !!this._subtitleOff;
        this._audioManual = false;
        this._trackAutoReady = false;
        this._streamObj = streamObj || null;
        this._streamSubs = [];
        this._mergeSubs(this._normalizeSubs(streamObj && streamObj.subtitles, 'Stream'));

        // Libmedia is the only active playback engine.
        const container = document.getElementById('moviContainer');
        if (!container) return;
        const route = ganimeNativeRoute(url, streamObj);
        const mp = document.createElement(route === 'native' ? 'ganime-native' : 'ganime-libmedia');
        if (keepSubOff) mp._subtitleOff = true;
        if (retryCount > 0) {
            mp._retryMeta = {
                autoRetryAttempt: retryCount,
                autoRetryReason: openOpts._autoRetryReason || 'transient-timeout',
                autoRetryFirstErr: openOpts._autoRetryFirstErr || ''
            };
        }
        mp._openTimeoutMs = ganimeSourceOpenTimeoutMs(streamObj, url);
        (this._streamSubs || []).forEach(sub => { try { mp.appendChild(this._makeTrackEl(sub)); } catch(e) {} });
        container.appendChild(mp);
        this.movi = mp;
        mp._unlockAudioFromGesture?.();
        this._bindGlassControls?.(mp);
        this._applyFitMode?.(this._FIT_MODES?.[this._savedFitIndex?.() ?? 0], false);
        if (route !== 'native') this._mountTrackControls(overlay, mp, gen);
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
        mp._resolutionDiagnostic = null;
        const resolutionDiag={resolutionErr:null,resolutionElapsedMs:null,resolutionAbortReason:null};
        let resolutionStart=null;
        const openCtxState=(()=>{try{return this._primedAudioCtx?.state||mp.engine?.constructor?.audioContext?.state||(typeof ganimeAVPlayerClass!=='undefined'?ganimeAVPlayerClass?.audioContext?.state:null)||'absent'}catch(_){return 'absent'}})();
        mp._diagEvent?.('open',{
            audioCtxStateAtOpen:openCtxState,
            audioSessionSet:typeof this._audioSessionSet==='boolean'?this._audioSessionSet:null,
            primedReusedOnRetry:!!(typeof openOpts!=='undefined'&&Number(openOpts?._autoRetryCount||0)>0&&(mp._primedReusedOnRetry||this._primedAudioCtx||this._primedVideo))
        });
        if (url.startsWith('https://torrentio.strem.fun/resolve/')) {
            try {
                const relay = (typeof Config !== 'undefined' && Config.OAUTH && Config.OAUTH.RELAY_URL) || '';
                if (relay) {
                    resolutionStart=ganimeDiagNow();
                    const rc = new AbortController();
                    mp.requests?.signal?.addEventListener?.('abort', () => {if(!rc.signal.aborted)resolutionDiag.resolutionAbortReason='close';rc.abort()}, { once: true });
                    const rt = setTimeout(() => {if(!rc.signal.aborted)resolutionDiag.resolutionAbortReason='timeout';rc.abort()}, GANIME_RESOLVE_TIMEOUT_MS);
                    try {
                        const r = await fetch(relay + '/resolve', {
                            method: 'POST', signal: rc.signal,
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ url }),
                        });
                        const d = await r.json().catch(e => {resolutionDiag.resolutionErr=ganimeOpenErr(e);if(resolutionDiag.resolutionErr==='AbortError'&&!resolutionDiag.resolutionAbortReason)resolutionDiag.resolutionAbortReason='unknown';return {}});
                        if (r.ok && typeof d.location === 'string' && d.location.startsWith('https://')) {
                            playUrl = d.location;
                            mp._resolutionDiagnostic = 'resolved';
                        } else mp._resolutionDiagnostic = 'redirect resolution failed (HTTP ' + r.status + ')';
                    } finally {
                        clearTimeout(rt);
                    }
                } else mp._resolutionDiagnostic = 'redirect resolver not configured';
            } catch (e) {
                resolutionDiag.resolutionErr=ganimeOpenErr(e);
                if(resolutionDiag.resolutionErr==='AbortError'&&!resolutionDiag.resolutionAbortReason)resolutionDiag.resolutionAbortReason='unknown';
                mp._resolutionDiagnostic = e?.name === 'AbortError' ? 'redirect resolution cancelled or timed out' : 'redirect resolution failed';
            } finally {if(resolutionStart!==null)resolutionDiag.resolutionElapsedMs=ganimeOpenMs(resolutionStart)}
        }
        /* Closed while waiting for the CDN? Do not start playback
           on a torn-down player. */
        if (!this._genLive(gen) || this.movi !== mp || this.currentUrl !== url) {if(resolutionStart!==null)mp._diagEvent?.('resolution',resolutionDiag);return}
        if (profile !== Storage.getActiveProfileId()) return this.close();

        const rd=mp._resolutionDiagnostic||'';
        mp._diagEvent?.('resolution',{resolution:rd==='resolved'?'resolved':rd.includes('not configured')?'not-configured':rd.includes('timed out')?'timeout-or-cancel':rd?'failed':'not-needed',resolutionStatus:Number(rd.match(/HTTP (\d+)/)?.[1])||null,...resolutionDiag});
        const episode = ep || 0;
        const resume = t && !t.demo && !settings.privateViewing ? Storage.resumePositions()[t.id] : null;
        let restore = resume?.ep === episode ? resume.seconds : 0;
        mp._diagEvent?.('resume-state',{resumePresent:!!restore,resumeTargetMs:restore?Math.round(restore*1000):null});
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
           wins); reaching >=watchedThreshold/ended still clears. */
        const restoreTarget = restore || 0;
        let resumeVerified = !restoreTarget;
        let resumeSkipped = false;
        let seekAttemptedAt = 0;
        const verifyResume = () => {
            if (resumeVerified || !restoreTarget) return true;
            if (mp._failed || mp._seeking || mp._seekInFlight || mp._seekFlushScheduled) return false;
            const cur = mp.currentTime || 0;
            if (cur >= restoreTarget - (resumeSkipped ? 0 : 3)) { resumeVerified = true; return true; }
            /* Seek clearly failed (still far below target well
               after the attempt): drop the played-credit base —
               that position was not reached this session — but
               keep suppressing saves so the old spot survives. */
            if (seekAttemptedAt && Date.now() - seekAttemptedAt > 20000 && cur < restoreTarget - 30) {
                this._playedBase = 0;
            }
            return false;
        };
        this._resumeGuardCancel = () => { if (!mp._isSeekBlocked?.()) resumeVerified = true; };
        let lastSave = 0;
        const record = (ended = false, force = false) => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            if (!t || t.demo || profile !== Storage.getActiveProfileId() || this._settings().privateViewing) return;
            if (mp._failed || mp._seeking || mp._seekInFlight || mp._seekFlushScheduled) return;
            const seconds = mp.currentTime;
            const verified = verifyResume();
            const curSettings = this._settings();
            const threshPct = (typeof Storage !== 'undefined' && typeof Storage.getWatchedThreshold === 'function'
                ? Storage.getWatchedThreshold(curSettings)
                : Math.max(50, Math.min(100, Number(curSettings.watchedThreshold) || 85))) / 100;
            const resumeMetaTitle = (t.expectedEpMinutes != null || t.isDemoFixture != null)
                ? t
                : { ...t, expectedEpMinutes: (t.duration != null ? t.duration : undefined) };
            if (verified && (ended || (mp.duration > 15 && seconds >= mp.duration * threshPct))) {
                Storage.saveResume(resumeMetaTitle, episode, 0, mp.duration);
            } else if (verified && seconds >= 1 && (force || Date.now() - lastSave >= 5000)) {
                Storage.saveResume(resumeMetaTitle, episode, seconds, mp.duration);
                lastSave = Date.now();
            }
        };
        this._flushResume = () => record(false, true);
        const active = () => this._genLive(gen) && this.movi === mp;
        const clearRetrySub = () => {
            const subEl = document.getElementById('gpTitleSub');
            if (subEl && /^Retrying source/.test(subEl.textContent || '')) subEl.textContent = baseSubText;
        };
        const ready = () => {
            if (active()) {
                clearRetrySub();
                const wasBuffering = !!overlay.classList?.contains?.('gp-buffering');
                overlay.classList.remove('gp-buffering');
                this._stopBufSpeedSampler?.();
                this._syncGlassControls?.();
                if (wasBuffering) this._wakeTopBar?.();
            }
        };
        const update = ended => {
            if (!active() || mp._failed || profile !== Storage.getActiveProfileId()) return;
            ready();
            if (ended) this._wakeTopBar?.();
            if (mp._stalledAt != null && Math.abs(mp.currentTime - mp._stalledAt) > 0.05) {
                mp._stalledAt = null;
                mp._diagnosing = false;
                if (document.getElementById('gpLibError')) this._hideMsg();
            }
            this._onTimeUpdate(t, ep, settings, ended, gen);
            this._syncGlassControls?.();
            record(ended);
        };
        const onTracks = () => { if (this._genLive(gen) && this.movi === mp) this._onTracksReady(null, gen); };
        const onMeta = () => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            if (restore && Number.isFinite(mp.duration) && mp.duration > 0) {
                if (restore < mp.duration && !this._settings().privateViewing) {
                    if (mp._blockSeekIfUnsupported?.(Math.round(restore*1000),'resume-restore')) {
                        // Retain the old resume until playback genuinely reaches it.
                        resumeSkipped = true;
                        this._playedBase = 0;
                    } else {
                        seekAttemptedAt = Date.now();
                        mp._diagEvent?.('seek-request',{initiator:'resume-restore',targetMs:Math.round(restore*1000)});
                        try { mp.currentTime = restore; } catch (e) { /* guard keeps old spot */ }
                        verifyResume();
                    }
                } else {
                    /* Target beyond duration / private: nothing to
                       restore, saves may proceed normally. */
                    resumeVerified = true;
                }
                restore = 0;
            }
            if (typeof PlayerPlus !== 'undefined') {
                PlayerPlus.applyAudioSettings();
                PlayerPlus.applySubtitleCSS?.();
            }
            this._applyFitMode?.(this._FIT_MODES?.[this._savedFitIndex?.() ?? 0], false);
            this._syncGlassControls?.();
            this._fetchAniskipOnce(t, ep, gen);
            this._onTracksReady(null, gen);
        };
        const renderErrorCard = (errDiag, engSnap) => {
            clearRetrySub();
            const formatted = ganimeFormatPlayerError(errDiag, engSnap, {
                attempt: retryCount,
                reason: openOpts?._autoRetryReason || null
            });
            const kvRows = formatted.details.map(([k, v]) =>
                `<span>${esc(k)}</span><code>${esc(v)}</code>`).join('');
            this._showMsg(
                `<div class="gp-failure-title"><b>${esc(formatted.headline)}</b><div><span class="gp-err-tag">${esc(formatted.tag)}</span></div></div>` +
                '<div class="gp-failure-body"><p id="gpLibError" style="margin:8px 0 4px;overflow-wrap:anywhere"></p>' +
                '<p id="gpLibNetwork" style="font-size:12px;opacity:.85;margin:4px 0">Checking source access…</p>' +
                `<details class="gp-err-details"><summary>Details</summary><div class="gp-err-kv">${kvRows}</div></details></div>` +
                '<div class="player-msg-actions">' +
                '<button class="btn-primary" type="button" onclick="Player.open(Player.currentUrl, Player.currentLabel, Player._streamObj)">Retry</button>' +
                '<button class="btn-secondary" type="button" onclick="Player.toggleSources()">Sources</button>' +
                '<button class="btn-secondary" type="button" onclick="typeof PlayerPlus!==\'undefined\'?PlayerPlus.openExternalPicker():Player.openInM3U()">External</button>' +
                '<button class="btn-secondary" id="gpErrCopyBtn" type="button">Copy Debug</button>' +
                '<button class="btn-secondary" type="button" onclick="Player.close()">Close</button>' +
                '</div>'
            );
            document.getElementById('playerMsg')?.classList.add('gp-failure');
            this._wakeTopBar?.();
            const detail = document.getElementById('gpLibError');
            if (detail) detail.textContent = mp.lastFailure || formatted.headline;
            document.getElementById('gpErrCopyBtn')?.addEventListener('click', () => {
                if (typeof UI !== 'undefined' && UI.copyText) UI.copyText(formatted.debugText, 'Debug info copied');
                else try { navigator.clipboard?.writeText?.(formatted.debugText); } catch (_) {}
            });
            return formatted;
        };
        const onErr = () => {
            if (!this._genLive(gen) || this.movi !== mp) return;
            ready();
            const engSnap = (() => { try { return mp.engine?.ganimeDiagnosticSnapshot?.() || {}; } catch (_) { return {}; } })();
            const errDiag = mp.lastDiagnostic || {};
            if (mp._diagnosing && document.getElementById('gpLibError')) {
                // A recoverable stall may escalate while its first overlay is visible.
                if (mp._failed) renderErrorCard(errDiag, engSnap);
                return;
            }
            const retryDecision = ganimeShouldAutoRetry({
                count: retryCount,
                started: !!mp._started,
                closed: !this._genLive(gen),
                switching: !!this._jumpingEp,
                engine: mp.engine,
                diag: errDiag,
                snap: engSnap
            });
            if (retryDecision.retry) {
                const firstFmt = ganimeFormatPlayerError(errDiag, engSnap, { attempt: retryCount });
                mp._diagEvent?.('open', {
                    autoRetryAttempt: retryCount + 1,
                    autoRetryReason: retryDecision.reason,
                    autoRetryFirstErr: firstFmt.tag
                });
                const subEl = document.getElementById('gpTitleSub');
                if (subEl) subEl.textContent = 'Retrying source (2/2)…';
                this.destroyInstance({ preservePrimedMedia: true });
                this._showMsg('Retrying source (2/2)…', 0);
                this._autoRetryTimer = setTimeout(() => {
                    this._autoRetryTimer = null;
                    if (!this._genLive(gen) || this.currentUrl !== url) return;
                    this.open(url, label, streamObj, {
                        _autoRetryCount: retryCount + 1,
                        _autoRetryReason: retryDecision.reason,
                        _autoRetryFirstErr: firstFmt.tag
                    });
                }, 900);
                return;
            }
            renderErrorCard(errDiag, engSnap);
            mp._diagnosing=true;
            const probeUrl=mp.getAttribute('src');
            const probe = async options => {
                const controller = new AbortController();
                const parent = mp.requests?.signal;
                const cancel = () => controller.abort();
                if (parent?.aborted) cancel();
                else parent?.addEventListener?.('abort', cancel, {once:true});
                const timer = setTimeout(cancel,6000);
                try {
                    const response = await fetch(probeUrl, {...options, signal:controller.signal, credentials:'omit'});
                    const info = {status:response.status,type:response.headers.get('content-type'),
                        range:response.headers.get('content-range'),encoding:response.headers.get('content-encoding')};
                    try { await response.body?.cancel(); } catch (_) {}
                    return info;
                } finally {
                    clearTimeout(timer);
                    parent?.removeEventListener?.('abort', cancel);
                }
            };
            const report = text => {
                const el = document.getElementById('gpLibNetwork');
                if (this._genLive(gen) && this.movi === mp && el) el.textContent = text;
            };
            (async () => {
                try {
                    const info = await probe({headers:{Range:'bytes=0-1023'},mode:'cors'});
                    if (!active()) return;
                    if (mp.lastDiagnostic) mp.lastDiagnostic.probe = info;
                    report(ganimeProbeMessage('range',info.status,info.type) +
                        (info.status === 206 ? ' · Content-Range: ' + (info.range || 'not visible') : '') +
                        (info.encoding ? ' · encoding: ' + info.encoding : ''));
                } catch (error) {
                    if (!active()) return;
                    if (error?.name === 'AbortError') { report('Source check timed out.'); return; }
                    try {
                        await probe({method:'HEAD',mode:'no-cors'});
                        report(ganimeProbeMessage('opaque-head'));
                    } catch (_) { report(ganimeProbeMessage('unreachable')); }
                }
            })();
        };
        // A single abort signal removes every session listener on disconnect.
        const listen = (name, handler) => mp.addEventListener(name, handler, {signal:mp.requests.signal});
        listen('timeupdate', () => update(false));
        listen('ended', () => { update(true); this._syncGlassControls?.(); });
        listen('trackschange', onTracks);
        listen('loadedmetadata', () => { clearRetrySub(); onMeta(); this._bindPiPListeners?.(mp); });
        listen('error', onErr);
        listen('canplay', ready);
        listen('playing', () => {
            ready();
            this._bindPiPListeners?.(mp);
            const subEl = document.getElementById('gpTitleSub');
            if (subEl && subParts.length) subEl.textContent = subParts.join(' · ');
            this._applyFitMode?.(this._FIT_MODES?.[this._savedFitIndex?.() ?? 0], false);
            this._wakeTopBar();
        });
        listen('pause', () => { ready(); record(false, true); this._wakeTopBar(); });
        listen('seeked', () => { ready(); verifyResume(); this._syncGlassControls?.(); });
        listen('waiting', () => { overlay.classList.add('gp-buffering'); this._startBufSpeedSampler?.(mp); this._wakeTopBar?.(); });
        listen('stalled', () => { overlay.classList.add('gp-buffering'); this._startBufSpeedSampler?.(mp); this._wakeTopBar?.(); });
        listen('seekblocked', () => {
            if (!this._genLive(gen) || this.movi !== mp || document.getElementById('gpLibError')) return;
            const io = mp.engine?.ganimeDiagnosticSnapshot?.()?.io || {};
            this._showMsg(ganimeBlockedSeekMessage(io, mp._seekBlockedInitiator), 3800);
        });
        listen('trackerror', () => {
            if (this._genLive(gen) && this.movi === mp) this._showMsg('This track could not be loaded. Playback continues.', 3500);
        });
        overlay.classList.add('gp-buffering');
        this._startBufSpeedSampler?.(mp);
        this._wakeTopBar?.();
        mp.setAttribute('src', playUrl);
        mp._unlockAudioFromGesture?.();
        mp.load();
        if (openOpts?.autoplay !== false) mp.play();
        if (!t?.demo) this.loadAddonSubs(t, ep, gen);
    },

});
