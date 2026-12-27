// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- movi tracks (no invented API) ---------- */
    /* Collect tracks from every source movi actually exposes:
       getAudioTracks/getSubtitleTracks if functions, the
       getAudioLangs/getSubtitleLangs pair if present (their
       active flag is the trustworthy one), and the
       HTMLMediaElement-parity audioTracks/textTracks lists.
       Probe tracks carry no per-track chosen flag — use the
       active flag from the langs/track lists instead. */
    async _collectTracks() {
        const mp = this.movi;
        if (!mp) return { audio: [], subs: [] };
        const audio = [], subs = [];
        const push = (list, kind) => {
            (Array.isArray(list) ? list : []).forEach((tr, i) => {
                if (!tr) return;
                const id = (tr.id !== undefined && tr.id !== null) ? tr.id : i;
                const lang = tr.language || tr.lang || '';
                const name = tr.label || tr.name || (kind === 'audio' ? ('Audio Track ' + (i + 1)) : ('Subtitle ' + (i + 1)));
                const item = { id, index: i, lang, name,
                    codec: tr.codec || tr.subtitleType || '',
                    active: !!(tr.active || tr.enabled) };
                if (kind === 'audio') { if (!audio.some(x => String(x.id) === String(id))) audio.push(item); }
                else if (!subs.some(x => String(x.id) === String(id))) subs.push(item);
            });
        };
        const tryFn = async (fnName, kind) => {
            try {
                if (mp[fnName] && typeof mp[fnName] === 'function') {
                    const r = mp[fnName]();
                    const v = (r && typeof r.then === 'function') ? await r : r;
                    push(v, kind);
                }
            } catch (e) {}
        };
        await tryFn('getAudioTracks', 'audio');
        await tryFn('getSubtitleTracks', 'subs');
        await tryFn('getAudioLangs', 'audio');
        await tryFn('getSubtitleLangs', 'subs');
        /* Fallback ONLY if movi's API returned nothing for that kind.
           Mixing textTracks in on MKV collides: textTrack index 0/1/2
           is not container track id 2/3 (Fix 3). */
        if (!audio.length) {
            try { if (mp.audioTracks && mp.audioTracks.length) push(Array.prototype.slice.call(mp.audioTracks), 'audio'); } catch (e) {}
        }
        if (!subs.length) {
        try {
            if (mp.textTracks && mp.textTracks.length) {
                const list = [];
                for (let i = 0; i < mp.textTracks.length; i++) {
                    const tt = mp.textTracks[i];
                    if (tt && (tt.kind === 'subtitles' || tt.kind === 'captions')) list.push({ id: i, language: tt.language || '', label: tt.label || tt.language || ('Subtitle ' + (i + 1)), active: tt.mode === 'showing' });
                }
                push(list, 'subs');
            }
        } catch (e) {}
        }
        return { audio, subs };
    },

    /* Poll for tracks-ready. NO fixed timer for auto-select:
       poll every 250ms until tracks appear or 15s pass. */
    _waitTracksReady(gen) {
        if (gen == null) gen = this._gen;
        clearInterval(this._tracksPoll);
        let waited = 0;
        this._tracksPoll = setInterval(async () => {
            if (!this._genLive(gen)) { clearInterval(this._tracksPoll); this._tracksPoll = null; return; }
            waited += 250;
            const tr = await this._collectTracks();
            if (!this._genLive(gen)) return;
            if ((tr.audio.length || tr.subs.length) || waited >= 15000) {
                clearInterval(this._tracksPoll); this._tracksPoll = null;
                this._onTracksReady(tr, gen);
            }
        }, 250);
    },

    async _onTracksReady(pre, gen) {
        if (gen == null) gen = this._gen;
        const tr = pre || await this._collectTracks();
        if (!this._genLive(gen)) return;
        if (!tr.audio.length && !tr.subs.length && !this.movi) return;
        if (this._tracksReadyDone) {
            /* Latch fix (audit bundle): the first call could fire
               before movi parsed its tracks, or with audio only.
               If NEW tracks appeared since, re-run auto-select —
               _autoSelectTracks respects a manual subtitle pick. */
            const prev = this._moviTracks || { audio: [], subs: [] };
            if (tr.subs.length > (prev.subs || []).length || tr.audio.length > (prev.audio || []).length) {
                this._moviTracks = tr;
                this._autoSelectTracks(tr);
            }
            return;
        }
        this._tracksReadyDone = true;
        this._moviTracks = tr;
        this._autoSelectTracks(tr);
    },

    _pickTrack(list, regexes) {
        for (const re of regexes) {
            if (!re) continue;
            const hit = list.find(x => re.test(x.name || '') || re.test(x.lang || ''));
            if (hit) return hit;
        }
        return null;
    },

    /* Auto-select, respecting real settings:
       Audio order: named preferred, named secondary, Japanese,
       then the first track. 'Device language' is NOT a named
       language, so it falls through to Japanese for anime.
       Subtitles: if preferred is 'None' (the default), pick
       NOTHING — movi keeps its own default and the user picks
       in movi's Subtitles menu. Named preferred first, then
       English, then nothing (never force a first track blindly
       when the user asked for a language). */
    _autoSelectTracks(tr) {
        if (!tr || this._subManual) { /* audio still runs below */ }
        const s = this._settings();
        const reFor = { English: /eng|english/i, Japanese: /jpn|japanese/i, Hindi: /hin|hindi/i };
        const audioRes = [reFor[s.preferredAudioLanguage], reFor[s.secondaryAudioLanguage], /jpn|japanese/i].filter(Boolean);
        const aHit = this._pickTrack(tr.audio || [], audioRes) || ((tr.audio || [])[0] || null);
        if (aHit && !aHit.active) this._applyAudioTrack(aHit);
        if (this._subManual) return;
        const pref = s.preferredSubtitleLanguage;
        if (!pref || pref === 'None') return;
        const prefRe = reFor[pref];
        const sHit = this._pickTrack(tr.subs || [], [prefRe, /eng|english/i].filter(Boolean));
        if (sHit && !sHit.active) this._applySubtitleTrack(sHit);
    },

    _applyAudioTrack(track) {
        const mp = this.movi;
        if (!mp || !track) return;
        try {
            if (typeof mp.selectAudioTrack === 'function') { const r = mp.selectAudioTrack(track.id); if (r && r.catch) r.catch(() => {}); return; }
        } catch (e) {}
        try {
            if (mp.audioTracks && mp.audioTracks.length) {
                for (let i = 0; i < mp.audioTracks.length; i++) {
                    try { mp.audioTracks[i].enabled = (String(mp.audioTracks[i].id !== undefined ? mp.audioTracks[i].id : i) === String(track.id) || i === track.index); } catch (e2) {}
                }
                return;
            }
        } catch (e) {}
    },

    _applySubtitleTrack(trackOrNull) {
        const mp = this.movi;
        if (!mp) return;
        try {
            if (typeof mp.selectSubtitleTrack === 'function') {
                const r = mp.selectSubtitleTrack(trackOrNull ? trackOrNull.id : null);
                if (r && r.catch) r.catch(() => {});
                if (trackOrNull) this._subChoice = { kind: 'movi', id: trackOrNull.id };
                else this._subChoice = { kind: 'off', id: null };
                return;
            }
        } catch (e) {}
        try {
            if (mp.textTracks && mp.textTracks.length) {
                for (let i = 0; i < mp.textTracks.length; i++) {
                    try { mp.textTracks[i].mode = (trackOrNull && (i === trackOrNull.index || String(i) === String(trackOrNull.id))) ? 'showing' : 'disabled'; } catch (e2) {}
                }
                if (trackOrNull) this._subChoice = { kind: 'movi', id: trackOrNull.id };
                else this._subChoice = { kind: 'off', id: null };
                return;
            }
        } catch (e) {}
    },

    /* Programmatic wrappers kept for callers / keyboard / tests.
       setAudioTrack(type, idx) is the legacy shape: type is
       ignored in movi mode, idx is the track's position in the
       collected list. */
    async setAudioTrack(type, idx) {
        const tr = await this._collectTracks();
        const hit = (tr.audio || [])[idx] || null;
        if (hit) this._applyAudioTrack(hit);
        if (this._episodesOpen) { /* no-op: movi menu owns tracks */ }
    },

    setSubtitleChoice(kind, idx) {
        this._subManual = true;
        if (kind === 'off') { this._applySubtitleTrack(null); return; }
        if (kind === 'movi') {
            this._collectTracks().then(tr => {
                const hit = (tr.subs || []).find(x => String(x.id) === String(idx)) || (tr.subs || [])[idx];
                if (hit) this._applySubtitleTrack(hit);
            });
            return;
        }
        if (kind === 'addon') {
            const sub = (this._streamSubs || [])[idx];
            if (sub) {
                const el = this._makeTrackEl(sub);
                try { if (this.movi) this.movi.appendChild(el); } catch (e) {}
                this._subChoice = { kind: 'addon', id: idx };
            }
        }
    },

    cycleSubtitle() {
        this._collectTracks().then(tr => {
            const list = [{ kind: 'off', id: null }].concat((tr.subs || []).map(x => ({ kind: 'movi', id: x.id })));
            const cur = this._subChoice || { kind: 'off', id: null };
            let pos = list.findIndex(x => x.kind === cur.kind && String(x.id) === String(cur.id));
            if (pos < 0) pos = 0;
            const next = list[(pos + 1) % list.length];
            this._subManual = true;
            if (next.kind === 'off') this._applySubtitleTrack(null);
            else {
                const hit = (tr.subs || []).find(x => String(x.id) === String(next.id));
                if (hit) this._applySubtitleTrack(hit);
            }
        });
    },

});
