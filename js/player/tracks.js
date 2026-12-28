// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async _collectTracks() {
        const mp = this.movi;
        const normalize = list => list.map((track, index) => ({
            id:track.id, index, lang:track.language, name:track.label,
            codec:track.codec || '', active:track.active
        }));
        if (!mp) return {audio:[], subs:[]};
        const audio = await mp.getAudioTracks().catch(() => []);
        if (this.movi !== mp) return {audio:[], subs:[]};
        const subs = await mp.getSubtitleTracks().catch(() => []);
        if (this.movi !== mp) return {audio:[], subs:[]};
        return {audio:normalize(audio), subs:normalize(subs)};
    },

    async _onTracksReady(pre, gen = this._gen) {
        const mp = this.movi;
        const tracks = pre || await this._collectTracks();
        if (!mp || mp !== this.movi || !this._genLive(gen)) return;
        const previous = this._moviTracks;
        this._moviTracks = tracks;
        if (!this._subChoice) {
            const activeSub = (tracks.subs || []).find(x => x.active);
            if (activeSub) this._subChoice = { kind: 'movi', id: activeSub.id };
        }
        // A late subtitle should never undo a manual audio change.
        const added = kind => tracks[kind].some(track =>
            !previous?.[kind].some(old => old.id === track.id));
        this._autoSelectTracks({
            audio:added('audio') ? tracks.audio : [],
            subs:added('subs') ? tracks.subs : []
        });
    },

    _pickTrack(list, regexes) {
        for (const re of regexes) {
            if (!re) continue;
            const hit = list.find(x => re.test(x.name || '') || re.test(x.lang || ''));
            if (hit) return hit;
        }
        return null;
    },

    _autoSelectTracks(tr) {
        const s = this._settings();
        const reFor = { English: /^(en|eng)(-|$)|english/i, Japanese: /^(ja|jpn)(-|$)|japanese/i, Hindi: /^(hi|hin)(-|$)|hindi/i };
        const audioRes = [reFor[s.preferredAudioLanguage], reFor[s.secondaryAudioLanguage], reFor.Japanese].filter(Boolean);
        const aHit = this._pickTrack(tr.audio || [], audioRes) || ((tr.audio || [])[0] || null);
        if (aHit && !aHit.active) this._applyAudioTrack(aHit);
        if (this._subManual) return;
        const pref = s.preferredSubtitleLanguage;
        if (!pref || pref === 'None') {
            if ((tr.subs || []).some(x => x.active)) this._applySubtitleTrack(null);
            return;
        }
        const prefRe = reFor[pref];
        const sHit = this._pickTrack(tr.subs || [], [prefRe, reFor.English].filter(Boolean));
        if (sHit && !sHit.active) this._applySubtitleTrack(sHit);
    },

    _applyAudioTrack(track) {
        return this.movi?.selectAudioTrack(track.id);
    },

    _applySubtitleTrack(track) {
        this._subChoice = track ? {kind:'movi', id:track.id} : {kind:'off', id:null};
        return this.movi?.selectSubtitleTrack(track?.id ?? null);
    },

    getQualityTracks() {
        return this.movi?.getVideoTracks?.() || Promise.resolve([]);
    },

    setQualityTrack(idx) {
        return this.movi?.selectVideoTrack?.(idx);
    },

    async setAudioTrack(type, idx) {
        const tr = await this._collectTracks();
        const hit = (tr.audio || [])[idx] || null;
        if (hit) this._applyAudioTrack(hit);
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
