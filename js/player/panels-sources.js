// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* Link probe (diagnostic, Torrentio [TB+] failure): when
       playback errors, say WHY on screen instead of only the
       generic "can't load" line. First a Range fetch (2 bytes,
       aborted as soon as headers arrive — never a full
       download); if that throws, a no-cors fetch separates
       "server blocks website reads (CORS)" from "link
       unreachable". The _probing guard stops duplicate probes
       for one error box; close() clears it so reopening the
       same stream re-probes. */
    async _probe(url) {
        const attempt = async (opts) => {
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 12000);
            try { const r = await fetch(url, { ...opts, signal: ac.signal }); return r.status || 200; }
            catch (e) { return 0; }
            finally { clearTimeout(timer); ac.abort(); }
        };
        const s = await attempt({ headers: { Range: 'bytes=0-1' } });
        if (s >= 200 && s < 400) return 'Link opens fine (HTTP ' + s + ') → likely a video format problem.';
        if (s) return 'Server answered with an error (HTTP ' + s + ') → bad or expired link/key.';
        const o = await attempt({ mode: 'no-cors' });
        return o ? 'Link works, but the server does not allow websites to read it (CORS) → this is the problem.'
                 : 'Link could not be reached at all → network/ISP block, or the link is dead.';
    },

    showError() {
        this._showMsg(`
            <div><b>Unable to play media.</b></div>
            <p style="margin:6px 0">This browser may not support this video's codec (common with HEVC/AV1 torrent encodes).
            Send the same link to an external player instead — VLC plays nearly everything:</p>
            <p id="gpProbe" style="margin:6px 0;opacity:.8">Checking the link…</p>
            <div>
                <button class="btn-primary" onclick="if (typeof PlayerPlus !== 'undefined' && !PlayerPlus.tryNextFallbackStream()) Player.openExternal()">↻ Try next stream</button>
                <button class="btn-secondary" onclick="Player.openExternal()">⤢ External players</button>
                <button class="btn-secondary" onclick="Player.copyLink()">Copy link</button>
            </div>`);
        /* Probe kick: result lands via textContent (never
           innerHTML), so a hostile link cannot inject markup. */
        const u = this.currentUrl;
        const gen = this._gen;
        if (u && this._probing !== u) {
            this._probing = u;
            this._probe(u).then(txt => { if (!this._genLive(gen)) return; const el = document.getElementById('gpProbe'); if (el) el.textContent = txt; });
        }
    },

    /* ---------- Episode popup (dark-glass overlay) ---------- */
    toggleEpisodes() {
        if (this._episodesOpen) this.closeEpisodes(); else this.openEpisodes();
    },

    openEpisodes() {
        const pop = document.getElementById('gpMoviEp');
        if (!pop) return;
        this.closeSources();
        this._episodesOpen = true;
        /* Default to the range containing the current episode. */
        try {
            const st = (typeof App !== 'undefined' && App.streamsState) || {};
            const t = st.titleId && typeof App !== 'undefined' ? App.titleById(st.titleId) : null;
            const total = ((typeof App !== 'undefined' && App.episodeTotal && t) ? App.episodeTotal(t) : (t && t.eps)) || 1;
            const curEp = st.episode || 1;
            let chunk = 12;
            if (total > 300) chunk = 100; else if (total > 96) chunk = 24;
            this._epRangeStart = Math.floor((curEp - 1) / chunk) * chunk + 1;
        } catch (e) { this._epRangeStart = 1; }
        this.renderEpisodes();
        pop.classList.add('open');
        /* Like movi's own menus: a tap anywhere else closes it. */
        const ovEl = document.getElementById('playerOverlay');
        if (ovEl) {
            if (this._epOutside) ovEl.removeEventListener('pointerdown', this._epOutside, true);
            this._epOutside = (e) => {
                const p = document.getElementById('gpMoviEp');
                const tg = e.target;
                if (!p || p.contains(tg)) return;
                if (tg.closest && tg.closest('#gpMoviEpBtn, #gpMoviSrcBtn')) return;
                this.closeEpisodes();
            };
            ovEl.addEventListener('pointerdown', this._epOutside, true);
        }
    },

    closeEpisodes() {
        this._episodesOpen = false;
        const pop = document.getElementById('gpMoviEp');
        if (pop) pop.classList.remove('open');
        const _ovE = document.getElementById('playerOverlay');
        if (_ovE && this._epOutside) { _ovE.removeEventListener('pointerdown', this._epOutside, true); this._epOutside = null; }
            this._wakeTopBar();
    },

    setEpRange(from) {
        this._epRangeStart = from;
        this.renderEpisodes();
    },

    renderEpisodes() {
        const pop = document.getElementById('gpMoviEp');
        if (!pop || !this._episodesOpen) return;
        const st = (typeof App !== 'undefined' && App.streamsState) || {};
        const t = st.titleId && typeof App !== 'undefined' ? App.titleById(st.titleId) : null;
        const total = ((typeof App !== 'undefined' && App.episodeTotal && t) ? App.episodeTotal(t) : (t && t.eps)) || 1;
        const curEp = st.episode || 1;
        let watched = [];
        try { watched = (t && typeof Storage !== 'undefined' && (Storage.getWatched()[t.id] || {}).eps) || []; } catch (e) {}
        /* Chunk ranges, same sizes as Details: <=96 -> 12,
           <=300 -> 24, >300 -> 100. */
        let chunk = 12;
        if (total > 300) chunk = 100; else if (total > 96) chunk = 24;
        const ranges = [];
        for (let s = 1; s <= total; s += chunk) ranges.push({ from: s, to: Math.min(s + chunk - 1, total) });
        if (!this._epRangeStart) this._epRangeStart = 1;
        const range = ranges.find(r => r.from === this._epRangeStart) || ranges[0] || { from: 1, to: total };
        const rows = [];
        const end = Math.min(range.to, range.from + 119);
        for (let n = range.from; n <= end; n++) {
            const isCur = n === curEp;
            let epTitle = '';
            try {
                if (typeof App !== 'undefined' && App.epDataFor) { const d = App.epDataFor(n); if (d && d.title) epTitle = ' · ' + d.title; }
            } catch (e) {}
            const upcoming = !!(t && typeof App !== 'undefined' && App.isUpcomingEp && App.isUpcomingEp(t, n, App.epDataFor ? App.epDataFor(n) : null));
            rows.push(`
                <button class="gp-movi-row ${isCur ? 'active' : ''}" ${upcoming ? 'disabled' : `onclick="Player.jumpEpisode(${n})"`}>
                    <span>${isCur ? '▶ ' : ''}Episode ${n}${this._escLabel(epTitle)}</span>
                    ${upcoming ? '<span class="gp-tag">◷ Upcoming</span>' : (watched.includes(n) ? '<span class="gp-tag">👁 Watched ✓</span>' : '')}
                </button>`);
        }
        pop.innerHTML = `
            <div class="gp-movi-head">
                <span class="gp-movi-title">Episodes (${total})</span>
                <button type="button" class="gp-movi-close" aria-label="Close" onclick="Player.closeEpisodes()">×</button>
            </div>
            <div class="gp-movi-chips">
                ${ranges.map(r => `<button class="gp-movi-chip ${r.from === range.from ? 'active' : ''}" onclick="Player.setEpRange(${r.from})">${r.from} - ${r.to}</button>`).join('')}
            </div>
            ${rows.join('')}
            ${range.to > end ? `<div class="gp-movi-note">Showing Ep ${range.from}–${end} of this range — use Details for the full list.</div>` : ''}`;
    },

    /* ---------- Source popup (dark-glass overlay) ---------- */
    toggleSources() {
        if (this._sourcesOpen) this.closeSources(); else this.openSources();
    },

    openSources() {
        const back = document.getElementById('gpSrcBack');
        if (!back) return;
        this.closeEpisodes();
        this._sourcesOpen = true;
        this._srcFilter = 'all';
        back.onclick = (e) => { if (e.target === back) this.closeSources(); };
        /* Build the panel first, THEN add .open, so it animates in. */
        this.renderSources();
        void back.offsetWidth;
        back.classList.add('open');
    },

    closeSources() {
        this._sourcesOpen = false;
        clearInterval(this._srcPoll);
        this._srcPoll = null;
        const back = document.getElementById('gpSrcBack');
        if (back) back.classList.remove('open');
            this._wakeTopBar();
    },

    setSourcesFilter(f) {
        this._srcFilter = f;
        this.renderSources();
    },

    reloadSources() {
        if (typeof App === 'undefined' || !App.refreshStreams) return;
        App.refreshStreams();
        clearInterval(this._srcPoll);
        let n = 0;
        this._srcPoll = setInterval(() => {
            const st = App.streamsState;
            this.renderSources();
            if (!this._sourcesOpen || !st || !st.loading || ++n > 60) {
                clearInterval(this._srcPoll);
                this._srcPoll = null;
                this.renderSources();
            }
        }, 700);
        this.renderSources();
    },

    _audioBadge(s) {
        const text = String((s && (s.name || '')) + '\n' + (s && (s.description || s.title || '')));
        const surround = /\b(eac3|e-ac-3|ac3|ac-3|dts|truehd|atmos|5\.1|7\.1|ddp)\b/i.test(text);
        if (surround) return '<span class="gp-src-badge warn">⚠ Surround audio may be silent here — use VLC</span>';
        if (/\baac\b|\bopus\b/i.test(text)) return '<span class="gp-src-badge ok">✓ Browser audio ready (AAC)</span>';
        return '';
    },

    renderSources() {
        const back = document.getElementById('gpSrcBack');
        if (!back || !this._sourcesOpen) return;
        const st = (typeof App !== 'undefined' && App.streamsState) || null;
        const groups = st ? st.groups.slice().sort((a, b) => a.idx - b.idx) : [];
        const addons = st ? (st.addons || []) : [];
        const filter = this._srcFilter === undefined ? 'all' : this._srcFilter;
        const playable = g => g.streams.filter(s => s && s.url && !(typeof App !== 'undefined' && App.isStreamHiddenForDevice?.(s)));
        const chips = [`<button class="gp-src-chip ${filter === 'all' ? 'active' : ''}" onclick="Player.setSourcesFilter('all')">All</button>`]
            .concat(addons.map((a, i) => {
                const g = groups.find(x => x.idx === i);
                const label = this._escLabel(a.name) + (g ? ' · ' + playable(g).length : ' …');
                return `<button class="gp-src-chip ${filter === i ? 'active' : ''}" onclick="Player.setSourcesFilter(${i})">${label}</button>`;
            })).join('');
        const list = [];
        groups.filter(g => filter === 'all' || g.idx === filter).forEach(g => {
            playable(g).forEach(s => list.push({ addon: g.addon, stream: s }));
        });
        this._srcList = list.slice(0, 80);
        const cards = this._srcList.map((it, n) => {
            const s = it.stream;
            const current = s.url === this.currentUrl;
            const desc = String(s.description || s.title || '').trim();
            const warn = (typeof App !== 'undefined' && App.isStreamSupported && !App.isStreamSupported(s)) ? ' · surround audio may be silent here' : '';
            const res = typeof App !== 'undefined' && App._streamResolution ? App._streamResolution(s) : 0;
            const beta = res >= 1440 ? '<span class="gp-src-badge warn">Beta</span> ' : '';
            const rawName = String(s.name || it.addon.name || '');
            const displayName = res === 4320 ? rawName.replace(/\b(2160p?|4k|uhd)\b/ig, '4320p') : rawName;
            return `<button class="gp-src-card ${current ? 'current' : ''}" onclick="Player.playSource(${n})">
                <div class="gp-src-name">${this._escLabel(displayName)}</div>
                ${desc ? `<div class="gp-src-desc">${this._escLabel(desc)}</div>` : ''}
                <div class="gp-src-addon">${this._escLabel(it.addon.name)}${current ? ' · Now playing' : ''}${warn}</div>
                ${beta}${this._audioBadge(s)}
            </button>`;
        }).join('');
        let status = '';
        if (st && st.loading && !list.length) status = '<div class="gp-src-empty">Fetching streams from your addons…</div>';
        else if (!list.length) status = '<div class="gp-src-empty">No playable streams here.</div>';
        const t = st && st.titleId && typeof App !== 'undefined' ? (App.titleById?.(st.titleId) || App.titleCache?.[st.titleId]) : null;
        const labelEp = Number((/(?:Episode|Ep\.?)\s*(\d+)/i.exec(String(this.currentLabel || '')) || [])[1] || 0);
        const epNum = Number(st?.episode || 0) || labelEp || 0;
        const srcHeading = (t && t.type === 'Movie')
            ? (t.title ? `Sources · ${t.title}` : 'Sources')
            : epNum > 0
                ? `Sources · Episode ${epNum}`
                : 'Sources';
        const _prevList = back.querySelector('.gp-src-list');
        const _prevTop = _prevList ? _prevList.scrollTop : 0;
        back.innerHTML = `
            <div class="gp-src" onclick="event.stopPropagation()">
                <div class="gp-src-head">
                    <div class="gp-src-title">${this._escLabel(srcHeading)}</div>
                    <button type="button" class="gp-src-btn" onclick="Player.reloadSources()">↻ Reload</button>
                    <button type="button" class="gp-movi-close" aria-label="Close" onclick="Player.closeSources()">×</button>
                </div>
                <div class="gp-src-chips">${chips}</div>
                <div class="gp-src-list">${cards}${status}</div>
            </div>`;
        const _newList = back.querySelector('.gp-src-list');
        if (_newList && _prevTop) _newList.scrollTop = _prevTop;
    },

    playSource(n) {
        const it = (this._srcList || [])[n];
        if (!it || typeof App === 'undefined') return;
        const st = App.streamsState;
        const t = st && st.titleId ? App.titleById(st.titleId) : null;
        const label = (t ? t.title : 'Stream') + (st && st.episode ? ' · Episode ' + st.episode : '');
        this.closeSources();
        this.destroyInstance();
        this.open(it.stream.url, label, it.stream);
    },

    /* ---------- External handoff (unchanged behaviour) ---------- */
    openInM3U() {
        if (!this.currentUrl) return;
        const title = this.currentLabel || 'GAnime Stream';
        const content = '#EXTM3U\n#EXTINF:-1,' + title + '\n' + this.currentUrl + '\n';
        const blob = new Blob([content], { type: 'audio/x-mpegurl' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = title.replace(/[^a-z0-9_-]+/gi, '_') + '.m3u';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    },

    openExternalScheme(scheme) {
        if (!this.currentUrl) return;
        const a = document.createElement('a');
        a.href = scheme + this.currentUrl;
        document.body.appendChild(a);
        a.click();
        a.remove();
    },

    openExternal() {
        if (typeof PlayerPlus !== 'undefined' && PlayerPlus.openExternalPicker) {
            PlayerPlus.openExternalPicker(this.currentUrl);
            return;
        }
        this.openExternalScheme('vlc://');
        this._showMsg('<p>Sent to your external player. If nothing opened, use Copy link and paste it in VLC → Media → Open Network Stream.</p>');
    },

    copyLink() {
        if (!this.currentUrl) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(this.currentUrl).catch(() => {});
        } else {
            window.prompt('Copy this stream link:', this.currentUrl);
        }
        this._showMsg('<p>Link copied — paste it into VLC, MPV, MX Player, or any player you like.</p>', 4000);
    },

});
