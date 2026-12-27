// ============================================================
// GAnime — player.js = VIDEO PLAYER (MOVI-ONLY TEST BUILD, 2026-10-25)
// This file is a TEST copy. It does NOT touch the original tree.
// The legacy player engine is gone here on purpose: every stream
// (HLS .m3u8, DASH .mpd, MP4, MKV) goes through one <movi-player>
// element, per movi docs (Shaka pipeline for .m3u8/.mpd,
// WebCodecs/WASM for MKV). movi's own UI is left untouched.
//
// ONLY GAnime additions on top of movi, per the locked UI:
//  (1) top-right bare logos, no circle backgrounds, no text:
//      external/redirect on the left, back on the right.
//  (2) AniSkip, dark-glass movi theme, NOT the old white pill.
//  (3) Episode + Source popups as GAnime overlays above movi,
//      also dark-glass. Tapping an item destroys movi and opens
//      that episode/source through the existing App logic.
//
// What movi's own menu already covers (do NOT rebuild it here):
//  Quality, Speed, Audio tracks, Subtitle tracks, Aspect.
//  Embedded MKV audio/subtitle switching is movi's job.
//
// Honest gaps in this build (see README, do not pretend otherwise):
//  - Addon subtitles are appended as <track> children. movi docs
//    prove <track> external subtitles for declared tracks; whether
//    movi picks up tracks appended AFTER load is UNPROVEN and must
//    be tested live. Stream-owned subtitles are declared before
//    src is set, so those are the safe path.
//  - TrueHD / DTS-HD MA sounding, HLS/DASH via movi, and addon
//    subtitle switching are UNPROVEN until Isolated tests them.
//    VLC/MPV via the top-left external icon stays the fallback.
//  - subtitleBold and subtitleOffset (px) from GAnime settings
//    have no movi equivalent and are NOT applied here.
//  - No code in this file may assume a <video> element exists:
//    movi paints to a canvas. All transport goes through the
//    movi element's HTMLMediaElement-parity properties.
// ============================================================
/* ------------------------------------------------------------
   2026-10-26 changes (player_2):
   1. Episodes + Sources popups now share ONE panel look and open /
      close with the same fade + lift as the rest of the player.
      Their colours, corner radius, shadow, accent and motion come
      from movi's own --movi-* theme variables, read live from the
      element (see _syncMoviTheme). If movi exposes nothing usable
      the dark-glass defaults below are used. The result is logged
      to the console as "[GAnime] movi theme sync".
   2. iPhone / iPad fullscreen. iOS Safari has NO element
      fullscreen for a <div> or <canvas>, and movi paints to a
      canvas, so auto-fullscreen could never fire. On iOS the
      overlay now goes "pseudo fullscreen" (fixed, full viewport,
      page scroll locked) automatically, and a one-time hint
      explains Add to Home Screen, the only way a website gets
      the browser bars hidden on iPhone.
   ------------------------------------------------------------ */
const Player = {
    movi: null,
    currentUrl: '',
    currentLabel: '',
    _streamObj: null,
    _streamSubs: [],
    _subChoice: { kind: 'off', id: null },
    _subManual: false,
    _subsLoading: false,
    _subsToken: 0,
    _skipIntervals: [],
    _autoSkippedKeys: null,
    _autoMarked: false,
    /* Reached-position guard (Phase 1.1): seconds actually played
       this session (small positive timeupdate deltas only — seek
       jumps add nothing), plus _playedBase = resume position
       restored at open (already-reached credit from earlier
       sessions). Auto-mark needs base+played >= 50% of duration. */
    _playedSecs: 0,
    _playedBase: 0,
    _lastTickCur: null,
    _rawUrl: '',
    _sourcesOpen: false,
    _srcFilter: 'all',
    _srcList: [],
    _srcPoll: null,
    _episodesOpen: false,
    _epRangeStart: 1,
    _tracksReadyDone: false,
    _tracksPoll: null,
    _aniskipFetched: false,
    _keyHandler: null,
    _moveHandler: null,
    _wheelHandler: null,
    _playHandler: null,
    _waitHandler: null,
    _idleTimer: null,
    _jumpingEp: false,
    /* Generation token (Phase 4.10): incremented on every open,
       close and episode jump. Every async continuation captures
       its generation and no-ops if a newer one owns the player,
       so close-mid-jump cannot reopen and stale stream/AniSkip/
       subtitle results cannot swap into a newer episode. */
    _gen: 0,
    _jumpSeq: 0,
    _resumeGuardCancel: null,
    _timeHandler: null,
    _endedHandler: null,
    _tracksHandler: null,
    _metaHandler: null,
    _errorHandler: null,

    _claimGen() { this._gen = (this._gen || 0) + 1; return this._gen; },
    _genLive(gen) { return gen != null && gen === this._gen; },

    _settings() {
        return (typeof Storage !== 'undefined' && Storage.getSettings()) || {};
    },

    _escLabel(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    _langCode(codeOrName) {
        const M = { english: 'en', eng: 'en', japanese: 'ja', jpn: 'ja', jp: 'ja', hindi: 'hi', hin: 'hi',
            spanish: 'es', spa: 'es', french: 'fr', fra: 'fr', fre: 'fr', german: 'de', deu: 'de', ger: 'de',
            italian: 'it', ita: 'it', portuguese: 'pt', por: 'pt', arabic: 'ar', ara: 'ar',
            korean: 'ko', kor: 'ko', chinese: 'zh', chi: 'zh', zho: 'zh', russian: 'ru', rus: 'ru',
            indonesian: 'id', ind: 'id', thai: 'th', tha: 'th', vietnamese: 'vi', vie: 'vi',
            turkish: 'tr', tur: 'tr', polish: 'pl', pol: 'pl', dutch: 'nl', nld: 'nl', dut: 'nl',
            malay: 'ms', msa: 'ms', may: 'ms', bengali: 'bn', ben: 'bn', tamil: 'ta', tam: 'ta', telugu: 'te', tel: 'te' };
        const k = String(codeOrName || '').trim().toLowerCase();
        if (M[k]) return M[k];
        if (k.length >= 2) return k.slice(0, 2);
        return '';
    },

    _langName(code) {
        const M = { eng: 'English', en: 'English', jpn: 'Japanese', ja: 'Japanese', jp: 'Japanese', hin: 'Hindi', hi: 'Hindi',
            spa: 'Spanish', es: 'Spanish', fre: 'French', fra: 'French', fr: 'French', ger: 'German', deu: 'German', de: 'German',
            ita: 'Italian', it: 'Italian', por: 'Portuguese', pt: 'Portuguese', pob: 'Portuguese (BR)', 'pt-br': 'Portuguese (BR)',
            ara: 'Arabic', ar: 'Arabic', kor: 'Korean', ko: 'Korean', chi: 'Chinese', zho: 'Chinese', zh: 'Chinese',
            rus: 'Russian', ru: 'Russian', ind: 'Indonesian', id: 'Indonesian', tha: 'Thai', th: 'Thai', vie: 'Vietnamese', vi: 'Vietnamese',
            tur: 'Turkish', tr: 'Turkish', pol: 'Polish', pl: 'Polish', dut: 'Dutch', nld: 'Dutch', nl: 'Dutch',
            may: 'Malay', msa: 'Malay', ms: 'Malay', ben: 'Bengali', bn: 'Bengali', tam: 'Tamil', ta: 'Tamil', tel: 'Telugu', te: 'Telugu' };
        const k = String(code || '').trim().toLowerCase();
        return M[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1) : 'Subtitle');
    },

};
