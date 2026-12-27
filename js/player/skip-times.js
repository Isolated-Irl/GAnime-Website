// Player feature module — loaded in index.html order.
Object.assign(Player, {
    /* AniSkip: community OP/ED timestamps, keyed by MAL ID.
       duration must be the REAL movi duration. If it is unknown,
       return [] — never fall back to a hardcoded length, because
       a wrong episodeLength can return wrong skip intervals. */
    async fetchAniSkip(malId, episode, duration) {
        if (!malId || !episode || !duration || duration <= 0) return [];
        try {
            const s = this._settings();
            const len = Math.round(duration);
            const types = ['op', 'mixed-op', 'ed', 'mixed-ed'];
            if (s.aniskipRecap !== false) types.push('recap');
            const url = 'https://api.aniskip.com/v2/skip-times/' + malId + '/' + episode +
                '?' + types.map(t => 'types[]=' + t).join('&') + '&episodeLength=' + len;
            const r = await fetch(url);
            if (!r.ok) return [];
            const j = await r.json();
            const names = { op: 'Skip Intro', 'mixed-op': 'Skip Intro', ed: 'Skip Outro', 'mixed-ed': 'Skip Outro', recap: 'Skip Recap' };
            const kinds = { op: 'op', 'mixed-op': 'op', ed: 'ed', 'mixed-ed': 'ed', recap: 'recap' };
            return ((j && j.results) || []).map(item => ({
                kind: kinds[item.skipType] || 'op',
                type: names[item.skipType] || 'Skip',
                start: item.interval.startTime,
                end: item.interval.endTime
            })).filter(x => isFinite(x.start) && isFinite(x.end) && x.end > x.start);
        } catch (e) {
            return [];
        }
    },

});
