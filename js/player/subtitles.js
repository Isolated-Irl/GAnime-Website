// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* ---------- subtitle helpers (pure, no player engine) ---------- */
    _normalizeSubs(list, source) {
        if (!Array.isArray(list)) return [];
        return list.filter(x => x && x.url).map(x => {
            const lang = x.lang || x.language || '';
            return { url: x.url, lang: lang, name: this._langName(lang || x.label), addon: source || '' };
        });
    },

    _mergeSubs(list) {
        const s = this._settings();
        const prefRe = { English: /eng|english/i, Japanese: /jpn|japanese/i, Hindi: /hin|hindi/i }[s.preferredSubtitleLanguage];
        const keyOf = x => (x.lang || '') + ' ' + (x.name || '');
        const seen = new Set();
        let all = [];
        (this._streamSubs || []).concat(list || []).forEach(x => {
            if (x && x.url && !seen.has(x.url)) { seen.add(x.url); all.push(x); }
        });
        if (s.preferredLanguagesOnly && prefRe) all = all.filter(x => prefRe.test(keyOf(x)));
        all.sort((a, b) => {
            const pa = prefRe && prefRe.test(keyOf(a)) ? 0 : 1;
            const pb = prefRe && prefRe.test(keyOf(b)) ? 0 : 1;
            if (pa !== pb) return pa - pb;
            return String(a.name).localeCompare(String(b.name));
        });
        const per = {};
        const out = [];
        all.forEach(x => { per[x.name] = (per[x.name] || 0) + 1; if (per[x.name] <= 6) out.push(x); });
        const total = {};
        out.forEach(x => { total[x.name] = (total[x.name] || 0) + 1; });
        const run = {};
        out.forEach(x => { run[x.name] = (run[x.name] || 0) + 1; x.label = total[x.name] > 1 ? x.name + ' ' + run[x.name] : x.name; });
        this._streamSubs = out;
    },

    _makeTrackEl(sub) {
        const el = document.createElement('track');
        try { el.src = sub.url; } catch (e) {}
        try { el.setAttribute('src', sub.url); } catch (e) {}
        try { el.srclang = this._langCode(sub.lang || sub.name); } catch (e) {}
        try { el.setAttribute('srclang', this._langCode(sub.lang || sub.name)); } catch (e) {}
        try { el.label = sub.label || sub.name || 'Subtitle'; } catch (e) {}
        try { el.setAttribute('label', sub.label || sub.name || 'Subtitle'); } catch (e) {}
        try { el.kind = 'subtitles'; } catch (e) {}
        try { el.setAttribute('kind', 'subtitles'); } catch (e) {}
        if (/\.srt(\?|$)/i.test(sub.url)) { try { el.setAttribute('data-format', 'srt'); } catch (e) {} }
        return el;
    },

    async loadAddonSubs(t, ep, gen) {
        if (gen == null) gen = this._gen;
        this._subsToken = (this._subsToken || 0) + 1;
        const token = this._subsToken;
        const urlAtStart = this.currentUrl;
        let addons = [];
        try {
            addons = (Storage.getAddons() || []).filter(a => a.enabled && Array.isArray(a.resources) && a.resources.includes('subtitles'));
        } catch (e) { addons = []; }
        if (!addons.length || !t || typeof App === 'undefined') { this._subsLoading = false; return; }
        this._subsLoading = true;
        let ids = { tt: null, kitsu: null, anilist: t.anilistId || null, mal: t.malId || null };
        try {
            ids = await Promise.race([App.resolveAddonIds(t), new Promise(res => setTimeout(() => res(ids), 6000))]);
        } catch (e) {}
        const session = this.movi?.requests.signal;
        if (!session || session.aborted || !this._genLive(gen)) return;
        const found = [];
        await Promise.allSettled(addons.map(async addon => {
            const types = addon.types || [];
            const type = t.type === 'Movie' ? 'movie' : (types.includes('anime') && !types.includes('series')) ? 'anime' : 'series';
            let sids = [];
            try { sids = App.streamIdsFor(addon, ids, t, ep || null) || []; } catch (e) { sids = []; }
            const base = String(addon.manifestUrl || '').replace(/^stremio:\/\//i, 'https://').replace(/\/manifest\.json.*$/i, '').replace(/\/+$/, '');
            if (!base) return;
            for (const sid of sids) {
                if (session.aborted) return;
                const ctrl = new AbortController();
                const cancel = () => ctrl.abort();
                session.addEventListener('abort', cancel, {once:true});
                const to = setTimeout(cancel, 9000);
                try {
                    const r = await fetch(base + '/subtitles/' + type + '/' + sid + '.json', { signal: ctrl.signal });
                    if (!r.ok) continue;
                    const j = await r.json();
                    found.push(...this._normalizeSubs(j && j.subtitles, addon.name));
                } catch (e) {
                    // Other subtitle providers can still succeed.
                } finally {
                    clearTimeout(to);
                    session.removeEventListener('abort', cancel);
                }
            }
        }));
        if (token !== this._subsToken || !this._genLive(gen) || this.currentUrl !== urlAtStart) return;
        this._subsLoading = false;
        if (!found.length) return;
        this._mergeSubs(found);
        // The adapter observes new track children and emits trackschange.
        if (this.movi) {
            const s = this._settings();
            const allowedUrls = s.preferredLanguagesOnly ? new Set((this._streamSubs || []).map(x => x.url)) : null;
            const toAppend = allowedUrls ? found.filter(sub => allowedUrls.has(sub.url)) : found;
            for (const sub of toAppend) this.movi.appendChild(this._makeTrackEl(sub));
        }
    },

});
