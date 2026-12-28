// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- teardown ---------- */
    destroyInstance() {
        if (this._flushResume) this._flushResume();
        this._flushResume = null;
        this._resumeGuardCancel = null;
        clearTimeout(this._idleTimer);
        clearTimeout(this._msgTimer);
        const mp = this.movi;
        this.movi = null;
        if (mp && typeof PlayerPlus !== 'undefined') {
            PlayerPlus.resetAudio();
            PlayerPlus.clearNextCard();
        }
        mp?.remove();
    },

    close() {
        this.destroyInstance();
        // Flush progress before invalidating the outgoing generation.
        this._claimGen();
        this._jumpSeq = (this._jumpSeq || 0) + 1;
        this._setPseudoFs(false);
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            try { exit?.call(document)?.catch(() => {}); } catch (e) {}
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
        const gen = this._gen;
        const y = this._scrollY || 0;
        const fix = () => {
            if (!this._genLive(gen)) return;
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
