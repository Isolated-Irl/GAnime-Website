// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- teardown ---------- */
    destroyInstance(opts = {}) {
        const preservePrimed = !!(opts && opts.preservePrimedMedia);
        clearTimeout(this._autoRetryTimer);
        this._autoRetryTimer = null;
        this._stopBufSpeedSampler?.();
        if (this._flushResume) this._flushResume();
        this._flushResume = null;
        this._resumeGuardCancel = null;
        this._scrubbing = false;
        this._scrubSec = null;
        this._inPiP = false;
        clearTimeout(this._idleTimer);
        this._idleTimer = null;
        clearTimeout(this._msgTimer);
        try { this._glassCtrlAbort?.abort(); } catch (_) {}
        this._glassCtrlAbort = null;
        const mp = this.movi;
        this.movi = null;
        if (mp && preservePrimed) mp._preservePrimedMedia = true;
        try {
            if (mp && typeof PlayerPlus !== 'undefined') {
                try { PlayerPlus.clearNextCard(); } catch (_) {}
                PlayerPlus.resetAudio();
            }
        } finally {
            mp?.remove();
        }
    },

    close() {
        if (this._closing) return;
        this._closing = true;
        clearTimeout(this._autoRetryTimer);
        this._autoRetryTimer = null;
        clearTimeout(this._exitFsOnlyTimer);
        this._exitFsOnlyTimer = null;
        this._wasElFs = false;
        this._exitingFsOnly = false;
        this._stopBufSpeedSampler?.();
        this._inPiP = false;
        this._baseSubText = '';
        this.destroyInstance({ preservePrimedMedia: false });
        try {
            if (this._primedAudioCtx && this._primedAudioCtx.state !== 'closed') {
                Promise.resolve(this._primedAudioCtx.close()).catch(() => {});
            }
        } catch (_) {}
        this._primedAudioCtx = null;
        try {
            if (this._primedVideo) {
                try { this._primedVideo.pause?.(); } catch (_) {}
                try { this._primedVideo.removeAttribute?.('src'); } catch (_) {}
            }
        } catch (_) {}
        this._primedVideo = null;
        // Flush progress before invalidating the outgoing generation.
        this._claimGen();
        this._jumpSeq = (this._jumpSeq || 0) + 1;
        this._locked = false;
        this._chaptersOpen = false;
        this._toolsOpen = false;
        this._lastNonMouseAt = 0;
        this._lastTapToggleAt = 0;
        this._lastHudToggleAt = 0;
        this._setPseudoFs(false);
        this._unlockOrientation?.();
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            try { exit?.call(document)?.catch?.(() => {}); } catch (e) {}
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
            if (this._touchTrackHandler) {
                try { _ov.removeEventListener('pointerdown', this._touchTrackHandler, true); } catch (e) {}
                try { _ov.removeEventListener('touchstart', this._touchTrackHandler, true); } catch (e) {}
            }
            if (this._moveHandler) {
                try { _ov.removeEventListener('mousemove', this._moveHandler); } catch (e) {}
                try { _ov.removeEventListener('pointermove', this._moveHandler); } catch (e) {}
                try { _ov.removeEventListener('pointerdown', this._moveHandler); } catch (e) {}
            }
            if (this._wheelHandler) { try { _ov.removeEventListener('wheel', this._wheelHandler); } catch (e) {} }
        }
        this._touchTrackHandler = null; this._moveHandler = null; this._wheelHandler = null;
        if (_ov && this._epOutside) { try { _ov.removeEventListener('pointerdown', this._epOutside, true); } catch (e) {} this._epOutside = null; }
        const overlay = document.getElementById('playerOverlay');
        if (overlay) {
            if (typeof UI !== 'undefined' && UI.closeActiveModal && document.getElementById('gaDialogBackdrop')?.closest?.('#playerOverlay')) {
                UI.closeActiveModal(false, true);
            }
            const toastRoot = document.getElementById('gaToastRoot');
            if (toastRoot && overlay.contains(toastRoot) && document.body) {
                document.body.appendChild(toastRoot);
            }
            overlay.style?.removeProperty?.('--gp-vvh');
            overlay.classList.add('hidden');
            overlay.classList.remove('gp-pseudo-fs', 'gp-ios-el-fs', 'gp-ios-device', 'gp-locked', 'gp-lock-idle', 'gp-controls-idle', 'gp-buffering');
            overlay.innerHTML = '';
        }
        this.currentUrl = '';
        this._probing = null;
        this._skipIntervals = [];
        if (typeof PlayerPlus !== 'undefined') {
            PlayerPlus.clearMediaSession();
        }
        this._restoreLayout();
        this._closing = false;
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
        if (this.currentUrl && (this._inPiP || document.pictureInPictureElement || this._moviVideo?.()?.webkitPresentationMode === 'picture-in-picture')) {
            return;
        }
        const gen = this._gen;
        const y = this._scrollY || 0;
        const fix = () => {
            if (!this._genLive(gen)) return;
            try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
            try { document.documentElement?.classList?.remove?.('gp-pfs-lock'); } catch (_) {}
            try {
                const de = document.documentElement?.style;
                if (de?.removeProperty) { de.removeProperty('overflow'); de.removeProperty('touch-action'); }
                const bs = document.body?.style;
                if (bs?.removeProperty) {
                    bs.removeProperty('overflow'); bs.removeProperty('position');
                    bs.removeProperty('height'); bs.removeProperty('touch-action');
                }
            } catch (_) {}
            try { if (typeof App !== 'undefined' && App.syncStreamsLayout) App.syncStreamsLayout(); } catch (_) {}
            try { window?.dispatchEvent?.(new Event('resize')); } catch (_) {}
            try { void document.body?.offsetHeight; } catch (_) {}
            try { window?.scrollTo?.(0, y); } catch (_) {}
        };
        requestAnimationFrame(fix);
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            document.addEventListener?.('fullscreenchange', () => setTimeout(fix, 50), { once: true });
            document.addEventListener?.('webkitfullscreenchange', () => setTimeout(fix, 50), { once: true });
        }
        setTimeout(fix, 400);
    }
});
