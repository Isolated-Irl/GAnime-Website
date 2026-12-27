// ============================================================
// GAnime — anilist-extra.js (Phase 3: AniList Superpowers)
// Extends AniList without altering core rate-limit gateway:
//   - Relations / Watch Order (Prequel, Sequel, Movie, OVA…)
//   - Recommendations ("More Like This" + paged View All)
//   - Characters & Voice Actors (JP / EN)
//   - Staff (Director, Creator, Music, Character Design)
//   - Score Distribution & Status Distribution
//   - Extra metadata (popularity, favourites, meanScore, tags w/ spoilers)
//   - DeleteMediaListEntry mutation
//   - In-app Airing Notifications feed
//   - Profile Taste DNA / Insights calculator
//   - Random Anime Picker helper
//   - ICS Calendar export helper
// ============================================================
const AniListExtra = {
    _cache: new Map(),
    _TTL_MS: 12 * 60 * 60 * 1000, // 12h

    _lsKey(id) { return 'ganime_al_extra_' + id; },

    async fetchExtras(anilistId) {
        const id = Number(anilistId);
        if (!id || !isFinite(id) || typeof AniList === 'undefined') return null;

        const mem = this._cache.get(id);
        if (mem && Date.now() - mem.at < this._TTL_MS) return mem.data;

        try {
            const raw = localStorage.getItem(this._lsKey(id));
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.at && Date.now() - parsed.at < this._TTL_MS && parsed.data) {
                    this._cache.set(id, parsed);
                    return parsed.data;
                }
            }
        } catch (e) {}

        const query = `query ($id: Int) {
            Media(id: $id, type: ANIME) {
                id meanScore popularity favourites siteUrl source
                tags { name rank isMediaSpoiler isGeneralSpoiler }
                stats {
                    scoreDistribution { score amount }
                    statusDistribution { status amount }
                }
                relations {
                    edges {
                        relationType(version: 2)
                        node {
                            id type format status episodes seasonYear averageScore
                            title { english romaji }
                            coverImage { large medium }
                        }
                    }
                }
                recommendations(sort: RATING_DESC, perPage: 20) {
                    nodes {
                        rating
                        mediaRecommendation {
                            id format status episodes seasonYear averageScore
                            title { english romaji }
                            coverImage { large extraLarge }
                            bannerImage
                            genres
                            studios { edges { isMain node { name } } }
                            nextAiringEpisode { episode airingAt }
                        }
                    }
                }
                characters(sort: [ROLE, RELEVANCE, ID], perPage: 16) {
                    edges {
                        role
                        node { id name { full } image { large medium } }
                        voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) {
                            id name { full } languageV2 image { medium }
                        }
                        voiceActorsEN: voiceActors(language: ENGLISH, sort: [RELEVANCE, ID]) {
                            id name { full } languageV2 image { medium }
                        }
                    }
                }
                staff(sort: [RELEVANCE, ID], perPage: 10) {
                    edges {
                        role
                        node { id name { full } image { medium } }
                    }
                }
            }
        }`;

        try {
            const res = await AniList._post(query, { id });
            const m = res && res.Media;
            if (!m) return null;
            const data = {
                id: m.id,
                meanScore: m.meanScore || null,
                popularity: m.popularity || 0,
                favourites: m.favourites || 0,
                siteUrl: m.siteUrl || `https://anilist.co/anime/${m.id}`,
                source: m.source ? String(m.source).replace(/_/g, ' ') : '',
                tags: (m.tags || []).slice(0, 18).map(tg => ({
                    name: tg.name,
                    rank: tg.rank || 0,
                    spoiler: !!(tg.isMediaSpoiler || tg.isGeneralSpoiler)
                })),
                scoreDistribution: (m.stats && m.stats.scoreDistribution) || [],
                statusDistribution: (m.stats && m.stats.statusDistribution) || [],
                relations: ((m.relations && m.relations.edges) || [])
                    .filter(e => e.node && e.node.type === 'ANIME')
                    .map(e => ({
                        relationType: String(e.relationType || '').replace(/_/g, ' '),
                        id: 'a' + e.node.id,
                        anilistId: e.node.id,
                        format: e.node.format ? String(e.node.format).replace(/_/g, ' ') : 'ANIME',
                        year: e.node.seasonYear || '',
                        eps: e.node.episodes || 0,
                        score: e.node.averageScore ? (e.node.averageScore / 10).toFixed(1) : '',
                        title: (e.node.title && (e.node.title.english || e.node.title.romaji)) || 'Unknown',
                        poster: (e.node.coverImage && (e.node.coverImage.large || e.node.coverImage.medium)) || ''
                    })),
                recommendations: ((m.recommendations && m.recommendations.nodes) || [])
                    .map(n => n && n.mediaRecommendation)
                    .filter(Boolean)
                    .map(rec => AniList.mapMedia(rec)),
                characters: ((m.characters && m.characters.edges) || []).map(e => ({
                    role: e.role === 'MAIN' ? 'Main' : 'Supporting',
                    name: (e.node && e.node.name && e.node.name.full) || '',
                    image: (e.node && e.node.image && (e.node.image.large || e.node.image.medium)) || '',
                    vaJP: (e.voiceActors && e.voiceActors[0]) ? {
                        name: e.voiceActors[0].name.full,
                        image: (e.voiceActors[0].image && e.voiceActors[0].image.medium) || ''
                    } : null,
                    vaEN: (e.voiceActorsEN && e.voiceActorsEN[0]) ? {
                        name: e.voiceActorsEN[0].name.full,
                        image: (e.voiceActorsEN[0].image && e.voiceActorsEN[0].image.medium) || ''
                    } : null
                })),
                staff: ((m.staff && m.staff.edges) || []).map(e => ({
                    role: e.role || '',
                    name: (e.node && e.node.name && e.node.name.full) || '',
                    image: (e.node && e.node.image && e.node.image.medium) || ''
                }))
            };
            const wrap = { at: Date.now(), data };
            this._cache.set(id, wrap);
            try {
                // Prune old extras gently so localStorage stays light
                const extraKeys = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith('ganime_al_extra_')) extraKeys.push(k);
                }
                if (extraKeys.length > 35) extraKeys.slice(0, 12).forEach(k => localStorage.removeItem(k));
                localStorage.setItem(this._lsKey(id), JSON.stringify(wrap));
            } catch (e) {}
            return data;
        } catch (e) {
            if (typeof UI !== 'undefined') UI.log.warn('AniListExtra fetch failed:', e);
            return null;
        }
    },

    async deleteMediaListEntry(entryId, accessToken) {
        if (!entryId || !accessToken || typeof AniList === 'undefined') return false;
        const query = `mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }`;
        const data = await AniList._gateway(query, { id: Number(entryId) }, accessToken);
        return !!(data && data.DeleteMediaListEntry && data.DeleteMediaListEntry.deleted);
    },

    async fetchNotifications(accessToken) {
        if (!accessToken || typeof AniList === 'undefined') return [];
        const query = `query {
            Page(page: 1, perPage: 20) {
                notifications(type_in: [AIRING], resetNotificationCount: false) {
                    ... on AiringNotification {
                        id type episode contexts createdAt
                        media {
                            id title { english romaji }
                            coverImage { medium large }
                        }
                    }
                }
            }
        }`;
        try {
            const data = await AniList._gateway(query, {}, accessToken);
            const list = (data && data.Page && data.Page.notifications) || [];
            return list.filter(n => n && n.media).map(n => ({
                id: n.id,
                episode: n.episode,
                createdAt: n.createdAt ? n.createdAt * 1000 : Date.now(),
                title: (n.media.title && (n.media.title.english || n.media.title.romaji)) || 'Anime',
                animeId: 'a' + n.media.id,
                poster: (n.media.coverImage && (n.media.coverImage.medium || n.media.coverImage.large)) || ''
            }));
        } catch (e) {
            if (typeof UI !== 'undefined') UI.log.warn('Notifications fetch failed:', e);
            return [];
        }
    },

    /* ---------- Profile Taste DNA / Insights Calculator ---------- */
    computeInsights(source) {
        const watchedMap = (typeof Storage !== 'undefined' && Storage.getWatched) ? Storage.getWatched() : {};
        const localLib = (typeof Storage !== 'undefined' && Storage.getLocalLibrary) ? Storage.getLocalLibrary() : {};
        const titleCache = (typeof App !== 'undefined' && App.titleCache) ? App.titleCache : {};
        const chosen=source||(typeof App!=='undefined'?App.activeTrackerName():'Local');
        const trackingLists=chosen!=='Local'?((typeof App!=='undefined'&&App.trackingCache?.[chosen]?.lists)||{}):null;

        let totalAnime = 0;
        let completed = 0;
        let watching = 0;
        let planning = 0;
        let totalEpisodes = 0;
        let totalMinutes = 0;
        const scores = [];
        const genreCounts = {};
        const studioCounts = {};
        const formatCounts = {};
        const scoreBuckets = {};
        for (let i = 1; i <= 10; i++) scoreBuckets[i] = 0;

        if (trackingLists) {
            const seen = new Set();
            Object.entries(trackingLists).forEach(([status, grp]) => {
                ((grp && grp.entries) || []).forEach(e => {
                    const m = e.media;
                    if (!m || seen.has(m.id)) return;
                    seen.add(m.id);
                    totalAnime++;
                    if (status === 'COMPLETED') completed++;
                    if (status === 'CURRENT' || status === 'REPEATING') watching++;
                    if (status === 'PLANNING') planning++;
                    const prog = Number(e.progress) || 0;
                    totalEpisodes += prog;
                    totalMinutes += prog * (Number(m.duration) || 24);
                    const sc = Number(e.score) || 0;
                    if (sc > 0) {
                        const norm = sc > 10 ? Math.round(sc / 10) : Math.round(sc);
                        scores.push(norm);
                        if (norm >= 1 && norm <= 10) scoreBuckets[norm]++;
                    }
                    const fmt = m.format || m.type || 'TV';
                    formatCounts[fmt] = (formatCounts[fmt] || 0) + 1;
                    (m.genres || []).forEach(g => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
                    if (m.studio) studioCounts[m.studio] = (studioCounts[m.studio] || 0) + 1;
                });
            });
        } else {
            const allIds = new Set([...Object.keys(watchedMap), ...Object.keys(localLib)]);
            allIds.forEach(id => {
                const entry = localLib[id] || {};
                const w = watchedMap[id] || {};
                const meta = w.meta || entry.meta || {};
                const t = titleCache[id] || {};
                totalAnime++;
                if (entry.status === 'Completed') completed++;
                if (entry.status === 'Watching' || entry.status === 'Rewatching') watching++;
                if (entry.status === 'Plan to Watch') planning++;
                const epCount = (w.eps || []).length;
                totalEpisodes += epCount;
                totalMinutes += epCount * (Number(t.duration || meta.duration) || 24);
                const fmt = t.format || t.type || 'TV';
                formatCounts[fmt] = (formatCounts[fmt] || 0) + 1;
                (t.genres || []).forEach(g => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
                if (t.studio) studioCounts[t.studio] = (studioCounts[t.studio] || 0) + 1;
            });
        }

        const avgScore = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '—';
        const hours = Math.round(totalMinutes / 60);
        const days = (totalMinutes / 1440).toFixed(1);
        const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);
        const topStudios = Object.entries(studioCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
        const formats = Object.entries(formatCounts).sort((a, b) => b[1] - a[1]);
        const completionRate = totalAnime ? Math.round((completed / totalAnime) * 100) : 0;

        return {
            source: trackingLists ? chosen : 'Local Library',
            totalAnime,
            completed,
            watching,
            planning,
            totalEpisodes,
            hours,
            days,
            avgScore,
            completionRate,
            topGenres,
            topStudios,
            formats,
            scoreBuckets
        };
    },

    /* ---------- Calendar .ics Export ---------- */
    exportCalendarICS(entries) {
        if (!entries || !entries.length) {
            if (typeof UI !== 'undefined') UI.toast('No airing entries to export.', 'warn');
            return;
        }
        const pad = (n) => String(n).padStart(2, '0');
        const toICS = (ms) => {
            const d = new Date(ms);
            return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) +
                'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z';
        };
        const escICS = (s) => String(s || '').replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
        const lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//GAnime//Airing Calendar//EN',
            'CALSCALE:GREGORIAN',
            'X-WR-CALNAME:GAnime Airing Schedule'
        ];
        entries.slice(0, 120).forEach((e, i) => {
            const startMs = e.airingAt ? e.airingAt * 1000 : Date.now();
            const endMs = startMs + 25 * 60 * 1000;
            const title = `${(e.media && e.media.title) || e.title || 'Anime'} — Ep ${e.episode || '?'}`;
            lines.push('BEGIN:VEVENT');
            lines.push(`UID:ganime-${e.scheduleId || i}-${startMs}@ganime.app`);
            lines.push(`DTSTAMP:${toICS(Date.now())}`);
            lines.push(`DTSTART:${toICS(startMs)}`);
            lines.push(`DTEND:${toICS(endMs)}`);
            lines.push(`SUMMARY:${escICS(title)}`);
            lines.push('END:VEVENT');
        });
        lines.push('END:VCALENDAR');
        const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ganime-airing-${new Date().toISOString().slice(0, 10)}.ics`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (typeof UI !== 'undefined') UI.toast(`Exported ${Math.min(entries.length, 120)} episodes to .ics`, 'success');
    }
};
window.AniListExtra = AniListExtra;
