// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- transport via the Libmedia adapter ---------- */
    toggleFullscreen(opts = {}) {
        const overlay = document.getElementById('playerOverlay');
        if (!overlay) return Promise.resolve(false);
        if (this._isFullscreenActive?.()) {
            return this._exitFullscreen ? this._exitFullscreen(opts) : Promise.resolve(false);
        }
        if (this._enterFullscreen) return this._enterFullscreen();
        if (!this._nativeFsAvailable?.(overlay)) { this._toggleVideoFullscreen?.(); return Promise.resolve(true); }
        try {
            if (!document.fullscreenElement) {
                if (overlay.requestFullscreen) { const p = overlay.requestFullscreen(); if (p && p.catch) p.catch(() => {}); }
                else if (overlay.webkitRequestFullscreen) overlay.webkitRequestFullscreen();
            } else if (document.exitFullscreen) {
                const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {});
            }
        } catch (e) {}
        return Promise.resolve(true);
    },

    seekBy(sec, opts = {}) {
        const mp = this.movi;
        if (!mp) return;
        try {
            const dur = mp.duration || 99999;
            const target = Math.max(0, Math.min(dur, (mp.currentTime || 0) + sec));
            if (mp._blockSeekIfUnsupported?.(Math.round(target*1000),'adapter')) return;
            if (this._resumeGuardCancel) this._resumeGuardCancel();
            mp.currentTime = target;
            this._syncGlassControls?.();
            if (!opts?.silentHud) {
                if (typeof PlayerPlus !== 'undefined' && PlayerPlus.showHud) {
                    PlayerPlus.showHud(sec < 0 ? `⟲ ${sec}s` : `+${sec}s ⟳`, sec < 0 ? 'left' : 'right');
                } else {
                    this._showMsg((sec > 0 ? '+' : '') + sec + 's', 650);
                }
            }
        } catch (e) {}
    },

    togglePlay() {
        const mp = this.movi;
        if (!mp) return;
        try {
            if (mp.paused) {
                if (mp.duration > 0 && mp.currentTime >= mp.duration - 0.25) mp.currentTime = 0;
                const p = mp.play();
                if (p && p.catch) p.catch(() => {});
            } else {
                mp.pause();
            }
        } catch (e) {}
    },

    adjustVolume(d) {
        const mp = this.movi;
        if (!mp) return;
        try { mp.volume = Math.max(0, Math.min(1, (mp.volume || 0) + d)); } catch (e) {}
    },

    toggleMute() {
        const mp = this.movi;
        if (!mp) return;
        try {
            const next = !mp.muted;
            mp.muted = next;
            this._showMsg(next ? 'Muted' : 'Unmuted', 1400);
            this._syncGlassControls?.();
        } catch (e) {}
    },

    setRate(r) {
        const mp = this.movi;
        if (!mp) return;
        try { mp.playbackRate = r; } catch (e) {}
        this._syncGlassControls?.();
        this._showMsg('Speed: ' + r + 'x', 2000);
    },

    setAspect(mode) {
        const mp = this.movi;
        if (!mp) return;
        const fit = (mode === 'cover' || mode === 'fill' || mode === 'zoom') ? mode : 'contain';
        try { mp.engine?.setRenderMode?.(fit === 'cover' || fit === 'fill' ? 1 : 0); } catch (e) {}
        mp.querySelectorAll('canvas, video').forEach(el => {
            el.style.objectFit = fit === 'zoom' ? 'contain' : fit;
            el.style.transform = fit === 'zoom' ? 'scale(1.15)' : '';
        });
        try { localStorage.setItem('ganime_player_fit_v1', fit); } catch (_) {}
        const fitLbl = fit === 'fill' ? 'Stretch' : fit === 'cover' ? 'Fill' : 'Fit';
        const btn = document.getElementById('gpFitBtn');
        if (btn) btn.textContent = fitLbl;
        this._showMsg('Aspect: ' + fitLbl, 2000);
    },

    cycleFill() {
        if (typeof this._cycleGlassFit === 'function') { this._cycleGlassFit(); return; }
        const modes = ['contain', 'cover', 'fill', 'zoom'];
        this._fillIdx = ((this._fillIdx || 0) + 1) % modes.length;
        this.setAspect(modes[this._fillIdx]);
    },

    nextEpisode() {
        const st = (typeof App !== 'undefined' && App.streamsState) || null;
        const tNow = st && typeof App !== 'undefined' && App.titleCache ? App.titleCache[st.titleId] : null;
        const total = (typeof App !== 'undefined' && App.episodeTotal) ? App.episodeTotal(tNow) : (tNow && tNow.eps) || 0;
        if (!st || !tNow || tNow.type === 'Movie' || !total || !(st.episode < total)) return;
        if (App.isUpcomingEp && App.isUpcomingEp(tNow, st.episode + 1, App.epDataFor ? App.epDataFor(st.episode + 1) : null)) return;
        this.jumpEpisode(st.episode + 1);
    },

    /* Seamless episode switch (Fix 5, reworked from Gemini's nuke):
       - Preferred addon comes from streamsState.groups (the real
         source), NOT _srcList (popup-only, cap 80, empty unless opened).
       - Fetches the target episode via the existing Addons.getStreams
         + App.streamIdsFor, with a 12s overall timeout race so a slow
         addon cannot hang the jump forever.
       - Updates streamsState.episode/groups so the Sources popup
         after a jump shows the NEW episode, not the old one.
       - Scores: same addon 100, bingeGroup 60, release group 35,
         resolution 25, codec 10, browser-supported 5. If no signature
         matches, the same-addon score still decides; if no candidates
         at all, falls back honestly to the link page. */
    async jumpEpisode(targetEp) {
        const st = (typeof App !== 'undefined' && App.streamsState) || null;
        if (!st || !st.titleId || typeof App === 'undefined') return;
        const jumpT = App.titleById ? App.titleById(st.titleId) : null;
        if(jumpT?.demo){
            const groups=App._demoSourceGroups(targetEp);if(!groups.length)return;
            const previous = App._demoSourceGroups(st.episode).find(group =>
                group.streams.some(stream => stream.url === this.currentUrl));
            const match = (groups.find(group => group.addon.uid === previous?.addon.uid) || groups[0]).streams[0];
            this.closeEpisodes();st.episode=Number(targetEp);st.groups=groups;st.addons=groups.map(g=>g.addon);st.loading=false;st.flat=[];App.renderStreams();return this.open(match.url,jumpT.title+' · Episode '+targetEp,match);
        }
        if (jumpT && App.isUpcomingEp && App.isUpcomingEp(jumpT, targetEp, App.epDataFor ? App.epDataFor(targetEp) : null)) return;
        /* Claim a generation (Phase 4.10): a rapid second jump
           supersedes this one (last wins); close() claims a newer
           generation too, so a jump resolving after close is a
           no-op instead of reopening the player. State below is
           only mutated in the atomic swap once candidates exist
           and this generation is still live. */
        const jumpToken = (this._jumpSeq = (this._jumpSeq || 0) + 1);
        const jumpLive = () => jumpToken === this._jumpSeq;
        this._jumpingEp = true;
        this.closeEpisodes();
        this.closeSources();
        this._showMsg('Loading Episode ' + targetEp + '…', 0);
        const prevStream = this._streamObj || {};
        const prevText = ((prevStream.name || '') + '\n' + (prevStream.title || prevStream.description || '')).toLowerCase();
        let preferredAddonUid = null, preferredAddonName = '';
        if (Array.isArray(st.groups)) {
            for (const g of st.groups) {
                if ((g.streams || []).some(x => x && x.url === this.currentUrl)) { preferredAddonUid = g.addon && g.addon.uid; preferredAddonName = (g.addon && g.addon.name) || ''; break; }
            }
        }
        const prevBinge = (prevStream.behaviorHints && prevStream.behaviorHints.bingeGroup) || '';
        const prevRes = (/(2160p|1440p|1080p|720p|480p|4k)/i.exec(prevText) || [])[0] || '';
        const prevGroup = (/(subsplease|erai-raws|judas|ember|asw|commie|horriblesubs|bilibili|crunchyroll)/i.exec(prevText) || [])[0] || '';
        const prevCodec = (/(hevc|x265|avc|x264|av1|aac|opus)/i.exec(prevText) || [])[0] || '';
        try {
            const t = App.titleById(st.titleId);
            const addons = (Storage.getAddons() || []).filter(a => a.enabled && (!a.resources.length || a.resources.includes('stream')));
            if (!t || !addons.length) throw new Error('No addons');
            let ids = { tt: null, kitsu: null, anilist: t.anilistId || null, mal: t.malId || null, season: null, epOffset: 0 };
            try { ids = await Promise.race([App.resolveAddonIds(t), new Promise(res => setTimeout(() => res(ids), 6000))]); } catch (e) {}
            if (!jumpLive()) return;
            const sortedAddons = addons.slice().sort((a, b) => {
                const ap = (preferredAddonUid && a.uid === preferredAddonUid) || (preferredAddonName && a.name === preferredAddonName) ? 0 : 1;
                const bp = (preferredAddonUid && b.uid === preferredAddonUid) || (preferredAddonName && b.name === preferredAddonName) ? 0 : 1;
                return ap - bp;
            });
            const fetchAll = Promise.allSettled(sortedAddons.map(async (addon) => {
                const addonTypes = addon.types || [];
                const type = t.type === 'Movie' ? 'movie' : (addonTypes.includes('anime') && !addonTypes.includes('series')) ? 'anime' : 'series';
                const sids = App.streamIdsFor(addon, ids, t, targetEp);
                if (!sids.length) return { addon, idx: addons.indexOf(addon), streams: [] };
                const merged = [], seen = new Set();
                for (const sid of sids) {
                    try {
                        const found = await Addons.getStreams(addon, type, sid);
                        for (const x of found) { const key = x.url || x.infoHash || ((x.name || '') + '|' + (x.title || '')); if (!seen.has(key)) { seen.add(key); merged.push(x); } }
                    } catch (e) {}
                }
                return { addon, idx: addons.indexOf(addon) >= 0 ? addons.indexOf(addon) : 0, streams: merged };
            }));
            const settled = await Promise.race([fetchAll, new Promise(res => setTimeout(() => res(null), 12000))]);
            if (!jumpLive()) return;
            if (!settled) throw new Error('Jump fetch timed out');
            const newGroups = settled.filter(r => r.status === 'fulfilled').map(r => r.value).sort((a, b) => a.idx - b.idx);
            const candidates = [];
            newGroups.forEach(g => { (g.streams || []).filter(x => x && x.url && !App.isStreamHiddenForDevice?.(x)).forEach(x => candidates.push({ addon: g.addon, stream: x })); });
            if (!candidates.length) {
                if (!jumpLive()) return;
                this._jumpingEp = false; this.close(); App.openStreams(st.titleId, targetEp); return;
            }
            let best = candidates[0], bestScore = -999;
            candidates.forEach(item => {
                const x = item.stream;
                const txt = ((x.name || '') + '\n' + (x.title || x.description || '')).toLowerCase();
                let score = 0;
                if ((preferredAddonUid && item.addon.uid === preferredAddonUid) || (preferredAddonName && item.addon.name === preferredAddonName)) score += 100;
                if (prevBinge && x.behaviorHints && x.behaviorHints.bingeGroup === prevBinge) score += 60;
                if (prevGroup && txt.includes(prevGroup.toLowerCase())) score += 35;
                if (prevRes && txt.includes(prevRes.toLowerCase())) score += 25;
                if (prevCodec && txt.includes(prevCodec.toLowerCase())) score += 10;
                if (typeof App.isStreamSupported === 'function' && App.isStreamSupported(x)) score += 5;
                if (score > bestScore) { bestScore = score; best = item; }
            });
            if (!jumpLive()) return;
            /* Atomic swap under this generation: episode, groups,
               route and stream change together; open() claims the
               next generation for the new session (AniSkip/mark/
               resume state reset inside open). */
            st.episode = Number(targetEp);
            st.groups = newGroups;
            st.addons = newGroups.map(g => g.addon);
            st.loading = false;
            st.flat = [];
            this._srcList = [];
            if (typeof App.renderStreams === 'function') App.renderStreams();
            if (typeof App.persistRoute === 'function') App.persistRoute();
            if (typeof App.syncHash === 'function') App.syncHash();
            this._jumpingEp = false;
            const newLabel = (t.title || 'Stream') + ' · Episode ' + targetEp;
            const openedGen = this._gen + 1;
            await this.open(best.stream.url, newLabel, best.stream);
            if (this._genLive(openedGen) && this._sourcesOpen) this.renderSources?.();
        } catch (e) {
            if (!jumpLive()) return;
            this._jumpingEp = false;
            this.close();
            App.openStreams(st.titleId, targetEp);
        } finally {
            if (jumpLive()) this._jumpingEp = false;
        }
    },

});
