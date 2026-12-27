// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- teardown ---------- */
    destroyInstance() {
        if (this._flushResume) this._flushResume();
        this._flushResume = null;
        this._resumeGuardCancel = null;
        clearInterval(this._tracksPoll);
        this._tracksPoll = null;
        clearTimeout(this._idleTimer);
        this._idleTimer = null;
        const mp = this.movi;
        if (mp) {
            try { if (this._timeHandler) mp.removeEventListener('timeupdate', this._timeHandler); } catch (e) {}
            try { if (this._endedHandler) mp.removeEventListener('ended', this._endedHandler); } catch (e) {}
            try { if (this._tracksHandler) mp.removeEventListener('trackschange', this._tracksHandler); } catch (e) {}
            try { if (this._metaHandler) { mp.removeEventListener('loadedmetadata', this._metaHandler); mp.removeEventListener('durationchange', this._metaHandler); } } catch (e) {}
            try { if (this._errorHandler) { mp.removeEventListener('error', this._errorHandler); mp.removeEventListener('errordisplay', this._errorHandler); } } catch (e) {}
            try { mp.pause(); } catch (e) {}
            try { mp.remove(); } catch (e) {}
        }
        this.movi = null;
        this._timeHandler = this._endedHandler = this._tracksHandler = this._metaHandler = this._errorHandler = null;
        if (mp && this._playHandler) { try { mp.removeEventListener('play', this._playHandler); } catch (e) {} try { mp.removeEventListener('playing', this._playHandler); } catch (e) {} }
        this._playHandler = null;
        if (mp && this._pauseHandler) { try { mp.removeEventListener('pause', this._pauseHandler); } catch (e) {} }
        this._pauseHandler = null;
        if (mp && this._seekedHandler) { try { mp.removeEventListener('seeked', this._seekedHandler); } catch (e) {} }
        this._seekedHandler = null;
        if (mp && this._waitHandler) { try { mp.removeEventListener('waiting', this._waitHandler); } catch (e) {} try { mp.removeEventListener('stalled', this._waitHandler); } catch (e) {} }
        this._waitHandler = null;
    },

    close() {
        /* Invalidate every in-flight async continuation (jump,
           AniSkip, subs, resolve) before teardown. */
        this._claimGen();
        this._jumpSeq = (this._jumpSeq || 0) + 1;
        this._setPseudoFs(false);
        if (document.fullscreenElement && document.exitFullscreen) {
            try { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
        }
        this._sourcesOpen = false;
        this._episodesOpen = false;
        clearInterval(this._srcPoll);
        this._srcPoll = null;
        this._subsToken = (this._subsToken || 0) + 1;
        this._jumpingEp = false;
        clearTimeout(this._idleTimer); this._idleTimer = null;
        if (this._keyHandler) { try { document.removeEventListener('keydown', this._keyHandler); } catch (e) {} this._keyHandler = null; }
        const _ov = document.getElementById('playerOverlay');
        if (_ov) {
            if (this._moveHandler) { try { _ov.removeEventListener('mousemove', this._moveHandler); } catch (e) {} try { _ov.removeEventListener('pointerdown', this._moveHandler); } catch (e) {} }
            if (this._wheelHandler) { try { _ov.removeEventListener('wheel', this._wheelHandler); } catch (e) {} }
        }
        this._moveHandler = null; this._wheelHandler = null;
        if (_ov && this._epOutside) { try { _ov.removeEventListener('pointerdown', this._epOutside, true); } catch (e) {} this._epOutside = null; }
        this.destroyInstance();
        const overlay = document.getElementById('playerOverlay');
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('gp-pseudo-fs');
            overlay.innerHTML = '';
        }
        this.currentUrl = '';
        this._probing = null;
        this._skipIntervals = [];
        if (typeof PlayerPlus !== 'undefined') {
            PlayerPlus.clearMediaSession();
            PlayerPlus.clearNextCard();
            PlayerPlus.resetAudio();
        }
        this._restoreLayout();
    },

    /* Layout Phase 4: defensive reset for the return from the
       player. exitFullscreen() finishes asynchronously, so the
       viewport can change AFTER the overlay is gone and leave
       the fixed layers (top bar, nav, FAB) misplaced; the
       orientation may also stay locked and the scroll position
       lost. Run the fix on the next frame, again on the
       fullscreenchange that follows, and once more after 400ms
       so every ordering lands. */
    _restoreLayout() {
        const y = this._scrollY || 0;
        const fix = () => {
            try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
            document.documentElement.classList.remove('gp-pfs-lock');
            window.dispatchEvent(new Event('resize'));
            void document.body.offsetHeight;
            window.scrollTo(0, y);
        };
        requestAnimationFrame(fix);
        if (document.fullscreenElement) document.addEventListener('fullscreenchange', () => setTimeout(fix, 50), { once: true });
        setTimeout(fix, 400);
    }
});
