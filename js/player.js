// Libmedia AVPlayerUI is loaded lazily by player/open.js.
// The movi property is the legacy handle for the GAnime adapter.
// Libmedia may render to canvas or video. Use the adapter for transport.
const Player = {
    movi: null,
    currentUrl: '',
    currentLabel: '',
    _streamObj: null,
    _streamSubs: [],
    _subChoice: { kind: 'off', id: null },
    _subManual: false,
    _subtitleOff: false,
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
    _aniskipFetched: false,
    _keyHandler: null,
    _moveHandler: null,
    _wheelHandler: null,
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
