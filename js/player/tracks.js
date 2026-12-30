// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async _collectTracks() {
        const mp = this.movi;
        const normalize = list => list.map((track, index) => ({
            id:track.id, index, lang:track.language, name:track.label,
            codec:track.codec || '', active:track.active
        }));
        if (!mp) return {audio:[], subs:[]};
        const prev = mp._lastCollectedTracks || {audio:[], subs:[]};
        const reportTrackEnumErr = (kind, err) => {
            try { mp._diagEvent?.('track-failed', { kind, source: 'embedded', name: err?.name || 'Error' }); } catch (_) {}
            try { console.warn('[GAnime] track enumeration failed', kind, err); } catch (_) {}
            try {
                if (typeof mp.emit === 'function') mp.emit('trackerror');
                else if (typeof Event === 'function' && typeof mp.dispatchEvent === 'function') mp.dispatchEvent(new Event('trackerror'));
            } catch (_) {}
        };
        let audioOk = true, subsOk = true;
        const audio = await mp.getAudioTracks().catch(err => { audioOk = false; reportTrackEnumErr('audio', err); return null; });
        if (this.movi !== mp) return {audio:[], subs:[]};
        const subs = await mp.getSubtitleTracks().catch(err => { subsOk = false; reportTrackEnumErr('subtitle', err); return null; });
        if (this.movi !== mp) return {audio:[], subs:[]};
        const out = {
            audio: audioOk && Array.isArray(audio) ? normalize(audio) : (prev.audio || []),
            subs: subsOk && Array.isArray(subs) ? normalize(subs) : (prev.subs || [])
        };
        mp._lastCollectedTracks = out;
        return out;
    },

    async _onTracksReady(pre, gen = this._gen) {
        const mp = this.movi;
        const serial = this._trackRefreshSerial = (this._trackRefreshSerial || 0) + 1;
        const tracks = pre || await this._collectTracks();
        if (!mp || mp !== this.movi || !this._genLive(gen) || serial !== this._trackRefreshSerial) return;
        const previous = this._trackAutoReady ? this._moviTracks : null;
        this._moviTracks = tracks;
        this._renderTrackMenu();
        if (!mp._started) return;
        this._trackAutoReady = true;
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

    _mountTrackControls(overlay, mp, gen) {
        const make = (tag, cls, text) => {
            const el = document.createElement(tag);
            el.className = cls;
            if (text) el.textContent = text;
            if (tag === 'button') el.type = 'button';
            return el;
        };
        const root = make('div','gp-track-controls'), bar = make('div','gp-track-bar');
        const audio = make('button','gp-track-trigger','Audio'), subs = make('button','gp-track-trigger','Subtitles');
        const panel = make('div','gp-track-panel'), title = make('div','gp-track-heading'), list = make('div','gp-track-list'), status = make('div','gp-track-status');
        status.setAttribute('role','status');
        audio.hidden = subs.hidden = panel.hidden = status.hidden = true;
        panel.id = 'gpTrackPanel';
        panel.setAttribute('role','region');
        for (const btn of [audio,subs]) { btn.setAttribute('aria-expanded','false'); btn.setAttribute('aria-controls',panel.id); }
        panel.append(title,list); bar.append(audio,subs); root.append(bar,panel,status);
        overlay.appendChild(root);
        overlay.classList.add('gp-has-track-controls');
        const ui = {root,audio,subs,panel,title,list,status,overlay,mp,gen,kind:null};
        this._trackUI = ui;
        const live = () => this._trackUI === ui && this.movi === mp && this._genLive(gen);
        const opts = {signal:mp.requests.signal};
        const toggle = kind => {
            if (!live()) return;
            ui.kind = ui.kind === kind ? null : kind;
            if (ui.kind) {
                this._closeChapters?.();
                this._closeToolsSheet?.();
            }
            status.hidden = true;
            this._renderTrackMenu();
            this._wakeTopBar?.();
        };
        audio.addEventListener('click', () => toggle('audio'), opts);
        subs.addEventListener('click', () => toggle('subs'), opts);
        overlay.addEventListener('pointerdown', ev => {
            if (live() && ui.kind && !root.contains(ev.target) && !ev.target?.closest?.('#gpAudioBtn, #gpSubsBtn')) { ui.kind = null; this._renderTrackMenu(); }
        }, opts);
        document.addEventListener('keydown', ev => {
            if (live() && ui.kind && ev.key === 'Escape') {
                ev.preventDefault(); ev.stopPropagation(); ui.kind = null; this._renderTrackMenu();
            }
        }, {...opts,capture:true});
        root.addEventListener('click', ev => ev.stopPropagation(), opts);
        mp.addEventListener('trackerror', () => {
            if (live()) { status.textContent = 'Could not switch or load track. Playback continues.'; status.hidden = false; }
        }, opts);
        mp.requests.signal.addEventListener('abort', () => {
            root.remove();
            if (this._trackUI === ui) {
                this._trackUI = null;
                overlay.classList.remove('gp-has-track-controls','gp-track-menu-open');
            }
        }, {once:true});
        this._renderTrackMenu();
    },

    _renderTrackMenu() {
        const ui = this._trackUI;
        if (!ui || ui.mp !== this.movi || !this._genLive(ui.gen)) return;
        const tracks = this._moviTracks || {audio:[],subs:[]};
        ui.audio.hidden = !tracks.audio.length;
        ui.subs.hidden = !tracks.subs.length;
        this._syncGlassControls?.();
        if (ui.kind && !tracks[ui.kind].length) ui.kind = null;
        ui.panel.hidden = !ui.kind;
        ui.audio.setAttribute('aria-expanded',String(ui.kind === 'audio'));
        ui.subs.setAttribute('aria-expanded',String(ui.kind === 'subs'));
        ui.overlay.classList.toggle('gp-track-menu-open',!!ui.kind);
        if (!ui.kind) return;
        const kind = ui.kind;
        ui.title.textContent = kind === 'audio' ? 'Audio' : 'Subtitles';
        ui.panel.setAttribute('aria-label',ui.title.textContent);
        ui.list.replaceChildren();
        const choices = kind === 'subs' ? [{id:null,name:'Off',active:!tracks.subs.some(x=>x.active)},...tracks.subs] : tracks.audio;
        for (const track of choices) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gp-track-row' + (track.active ? ' active' : '');
            btn.textContent = track.name || track.lang || (kind === 'audio' ? 'Audio' : 'Subtitle');
            btn.setAttribute('aria-pressed',String(!!track.active));
            btn.disabled = !ui.mp._started;
            btn.addEventListener('click', async () => {
                if (this._trackUI !== ui || this.movi !== ui.mp || !this._genLive(ui.gen)) return;
                ui.kind = null;
                this._renderTrackMenu();
                try {
                    if (kind === 'audio') {
                        const prevAudioManual = this._audioManual;
                        const ok = await this._applyAudioTrack(track);
                        if (ok === false) {
                            this._audioManual = prevAudioManual;
                            if (this._trackUI === ui) { ui.status.textContent = 'Could not switch track. Playback continues.'; ui.status.hidden = false; }
                        } else {
                            this._audioManual = true;
                        }
                    } else {
                        const prevSubManual = this._subManual;
                        const prevSubOff = this._subtitleOff;
                        this._subManual = true;
                        this._subtitleOff = track.id == null;
                        const ok = await this._applySubtitleTrack(track.id == null ? null : track);
                        if (ok === false) {
                            this._subManual = prevSubManual;
                            this._subtitleOff = prevSubOff;
                            if (this._trackUI === ui) { ui.status.textContent = 'Could not switch track. Playback continues.'; ui.status.hidden = false; }
                        }
                    }
                    if (this._trackUI === ui) await this._onTracksReady(null,ui.gen);
                } catch (_) {
                    if (this._trackUI === ui) { ui.status.textContent = 'Could not switch track. Playback continues.'; ui.status.hidden = false; }
                }
            });
            ui.list.appendChild(btn);
        }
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
        const deviceLang = (typeof navigator !== 'undefined' && navigator && navigator.language) ? String(navigator.language).toLowerCase() : '';
        const deviceRe = deviceLang.startsWith('ja') ? reFor.Japanese : deviceLang.startsWith('hi') ? reFor.Hindi : deviceLang.startsWith('en') ? reFor.English : null;
        const prefAudioRe = s.preferredAudioLanguage === 'Device language' ? deviceRe : reFor[s.preferredAudioLanguage];
        const audioRes = [prefAudioRe, reFor[s.secondaryAudioLanguage], reFor.Japanese].filter(Boolean);
        const aHit = this._pickTrack(tr.audio || [], audioRes) || ((tr.audio || [])[0] || null);
        if (aHit && !aHit.active && !this._audioManual) this._applyAudioTrack(aHit);
        if (this._subManual || this._subtitleOff || this.movi?._subtitleOff) return;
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
        return this.movi?.selectSubtitleTrack(track?.id ?? null, {manual:this._subManual === true});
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
        if (hit) {
            const prevAudioManual = this._audioManual;
            const ok = await this._applyAudioTrack(hit);
            this._audioManual = ok === false ? prevAudioManual : true;
        }
    },

    setSubtitleChoice(kind, idx) {
        this._subManual = true;
        if (kind === 'off') { this._subtitleOff = true; this._applySubtitleTrack(null); return; }
        if (kind === 'movi') {
            this._collectTracks().then(tr => {
                const hit = (tr.subs || []).find(x => String(x.id) === String(idx)) || (tr.subs || [])[idx];
                if (hit) {
                    this._subtitleOff = false;
                    this._applySubtitleTrack(hit);
                }
            });
            return;
        }
        if (kind === 'addon') {
            const sub = (this._streamSubs || [])[idx];
            if (sub) {
                this._subtitleOff = false;
                if (this.movi) {
                    this.movi._subtitleOff = false;
                    if (this.movi.engine) this.movi.engine.ganimeSubtitleEnabled = true;
                }
                const el = this._makeTrackEl(sub);
                // User-picked track loads lazily even past the auto-load cap.
                try { this.movi?._forceSubSrcs?.add(el.src); } catch (e) {}
                try { if (this.movi) this.movi.appendChild(el); } catch (e) {}
                try { this.movi?.addSubtitles?.(); } catch (e) {}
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
            if (next.kind === 'off') { this._subtitleOff = true; this._applySubtitleTrack(null); }
            else {
                const hit = (tr.subs || []).find(x => String(x.id) === String(next.id));
                if (hit) { this._subtitleOff = false; this._applySubtitleTrack(hit); }
            }
        });
    },

});
