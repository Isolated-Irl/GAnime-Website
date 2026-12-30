// Player feature module — loaded in index.html order.
Object.assign(Player, {
    async _fetchAniskipOnce(t, ep, gen) {
        if (gen == null) gen = this._gen;
        if (!this._genLive(gen)) return;
        if (this._aniskipFetched || !t || t.demo || !t.malId || !ep || ep < 1) return;
        const mp = this.movi;
        const dur = mp ? (mp.duration || 0) : 0;
        if (!dur || dur <= 0) return;
        this._aniskipFetched = true;
        const settings = this._settings();
        if (settings.aniskipEnabled === false) { this._skipIntervals = []; return; }
        const intervals = await this.fetchAniSkip(t.malId, ep, dur);
        /* Stale AniSkip for a previous episode/session: drop. */
        if (!this._genLive(gen)) return;
        this._skipIntervals = intervals;
    },

    _onTimeUpdate(t, ep, settings, ended, gen) {
        if (gen != null && !this._genLive(gen)) return;
        const mp = this.movi;
        if (!mp) return;
        /* Fresh settings every tick (improvement over the old
           player, which captured settings at open and ignored
           live toggles until reopen): */
        settings = this._settings();
        const cur = mp.currentTime || 0;
        const dur = mp.duration || 0;
        /* Played-seconds accumulation for the auto-mark guard:
           only small positive deltas count (normal playback,
           incl. faster rates); seek/AniSkip/resume jumps add
           nothing, backward seeks add nothing. */
        if (this._lastTickCur != null && cur > this._lastTickCur) {
            const delta = cur - this._lastTickCur;
            const rate = Number(mp.playbackRate) || 1;
            if (delta <= Math.max(2, rate * 2)) this._playedSecs += delta;
        }
        this._lastTickCur = cur;
        const btn = document.getElementById('aniskipBtn');
        if (btn) {
            const activeSkip = settings.aniskipEnabled === false
                ? null
                : (this._skipIntervals || []).find(sk => cur >= sk.start && cur < sk.end - 1);
            if (activeSkip) {
                const auto = (activeSkip.kind === 'op' && settings.aniskipAutoOp) ||
                    (activeSkip.kind === 'ed' && settings.aniskipAutoEd) ||
                    (activeSkip.kind === 'recap' && settings.aniskipAutoRecap);
                const key = activeSkip.kind + ':' + activeSkip.start;
                if (auto) {
                    if (!this._autoSkippedKeys) this._autoSkippedKeys = new Set();
                    if (!this._autoSkippedKeys.has(key)) {
                        this._autoSkippedKeys.add(key);
                        if (!mp._blockSeekIfUnsupported?.(Math.round(activeSkip.end*1000),'aniskip')) {
                            mp._diagEvent?.('seek-request',{initiator:'aniskip',targetMs:Math.round(activeSkip.end*1000)});
                            try { mp.currentTime = activeSkip.end; } catch (e) {}
                        }
                    }
                    btn.style.display = 'none';
                } else if (settings.aniskipShowButton !== false) {
                    btn.style.display = 'block';
                    btn.textContent = activeSkip.type + ' ⏭';
                    btn.onclick = () => {
                        if (mp._blockSeekIfUnsupported?.(Math.round(activeSkip.end * 1000), 'aniskip')) return;
                        mp._diagEvent?.('seek-request', { initiator: 'aniskip', targetMs: Math.round(activeSkip.end * 1000) });
                        try { mp.currentTime = activeSkip.end; } catch (e) {}
                    };
                } else {
                    btn.style.display = 'none';
                }
            } else {
                btn.style.display = 'none';
            }
        }
        /* Auto-mark (Phase 1.1, add-only): never in Private
           Viewing, never un-marking. Movies open with episode 0
           from the hero Play button, so they mark episode 1
           (same as the movie card's eye). Requires the position
           to be REACHED: at/after watchedThreshold (or a credible
           ended just below it) AND played credit — resume base +
           seconds actually played this session — of at least 50%
           of the duration, so seeking straight to the end marks
           nothing. */
        const threshPct = (typeof Storage !== 'undefined' && typeof Storage.getWatchedThreshold === 'function'
            ? Storage.getWatchedThreshold(settings)
            : Math.max(50, Math.min(100, Number(settings.watchedThreshold) || 85))) / 100;
        const markEp = ep >= 1 ? ep : (t && t.type === 'Movie' ? 1 : 0);
        const reached = dur > 60 && ((cur / dur) >= threshPct || (ended && (cur / dur) >= Math.max(0.45, threshPct - 0.05)));
        const credit = Math.min(this._playedBase || 0, dur * threshPct) + (this._playedSecs || 0);
        if (!this._autoMarked && !settings.privateViewing && t && !t.demo && markEp >= 1 && reached && credit >= dur * 0.5) {
            this._autoMarked = true;
            if (typeof App !== 'undefined' && App.markWatchedEp(t.id, markEp)) {
                this._showMsg(t.type === 'Movie' && ep < 1
                    ? 'Marked as watched ✓'
                    : 'Marked Episode ' + markEp + ' as watched ✓', 4000);
            }
        }
        if (t && !t.demo && settings.autoNextEp !== false && typeof PlayerPlus !== 'undefined' && PlayerPlus.maybeShowNextCard) {
            PlayerPlus.maybeShowNextCard(t, ep, cur, dur);
        }
    },

});
