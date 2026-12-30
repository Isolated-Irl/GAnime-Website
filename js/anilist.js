// ============================================================
// GAnime — anilist.js = ANILIST CLIENT (sole catalog source)
// GraphQL: https://graphql.anilist.co — public data, no key.
// Everything maps to GAnime's shared title shape and feeds
// App.titleCache so Details / My List / Calendar / hover
// panels all work on the same objects.
// ============================================================
const AniList = {
    ENDPOINT: 'https://graphql.anilist.co',
    FIELDS: `
        id idMal
        title { english romaji }
        averageScore episodes duration format status season seasonYear
        startDate { year }
        coverImage { extraLarge large }
        bannerImage
        description(asHtml: false)
        trailer { id site }
        genres
        studios { edges { isMain node { name } } }
        nextAiringEpisode { episode airingAt }
    `,

    /* Item 11 gateway: spacing for mutations/search, identical
       in-flight read coalescing, clamped Retry-After block,
       per-host circuit breaker, timeouts, and safe retry for
       READS ONLY. Mutations are never auto-retried: a 429/5xx
       may already have applied server-side. */
    _gw: { chain: Promise.resolve(), lastStart: 0, blockedUntil: 0, inflight: new Map(), failures: 0, breakerUntil: 0, spacingMs: 700, timeoutMs: 12000, maxBlockMs: 300000, breakerThreshold: 3, breakerMs: 30000 },
    _gwTimeoutSignal(ms) {
        try {
            if (typeof FirebaseAuth !== 'undefined' && FirebaseAuth._createTimeoutSignal) return FirebaseAuth._createTimeoutSignal(ms);
        } catch (e) {}
        try {
            if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
        } catch (e) {}
        const c = new AbortController();
        setTimeout(() => { try { c.abort(); } catch (e) {} }, ms);
        return c.signal;
    },
    _gwSleep(ms) { return new Promise(r => setTimeout(r, ms)); },
    _gwIsMutation(query) { return /^\s*mutation\b/.test(String(query || '')); },
    _gwIsSearch(query) { return /\bsearch\s*:/.test(String(query || '')); },
    _gwIsCalendar(query) { return /airingSchedules/.test(String(query || '')); },
    _gwParseGqlError(json, httpStatus) {
        const errs = (json && Array.isArray(json.errors)) ? json.errors : [];
        if (!errs.length) return null;
        const first = errs[0] || {};
        const msg = String(first.message || 'query error');
        let status = Number(first.status) || Number(httpStatus) || 0;
        if (!status || status === 200) {
            if (/too many requests|rate.?limit/i.test(msg)) status = 429;
            else if (/invalid token|unauthenticated|unauthorized|expired token/i.test(msg)) status = 401;
            else if (/forbidden|insufficient|scope|permission/i.test(msg)) status = 403;
            else if (/not found/i.test(msg)) status = 404;
            else if (/validation|invalid|bad request/i.test(msg)) status = 400;
            else status = 400;
        }
        const err = new Error('AniList: ' + msg);
        err.status = status;
        err.graphqlErrors = errs;
        err.provider = 'AniList';
        return err;
    },
    async _gwWaitTurn(spaced) {
        const gw = this._gw;
        const turn = gw.chain.then(async () => {
            const now = Date.now();
            if (gw.breakerUntil > now) { const e = new Error('AniList temporarily unavailable (circuit breaker)'); e.status = 0; e.circuitOpen = true; throw e; }
            let wait = Math.max(0, gw.blockedUntil - now);
            if (spaced) wait = Math.max(wait, gw.lastStart + gw.spacingMs - now, 0);
            if (wait > 0) await this._gwSleep(wait);
            gw.lastStart = Date.now();
        });
        gw.chain = turn.catch(() => {});
        return turn;
    },
    _gwNoteFailure() {
        const gw = this._gw;
        gw.failures++;
        if (gw.failures >= gw.breakerThreshold) { gw.breakerUntil = Date.now() + gw.breakerMs; gw.failures = 0; }
    },
    async _gateway(query, variables, accessToken, opts) {
        const mutation = this._gwIsMutation(query);
        const spaced = mutation || this._gwIsSearch(query) || this._gwIsCalendar(query);
        const sleep = (opts && opts.sleep) || (ms => this._gwSleep(ms));
        const key = mutation ? null : JSON.stringify([query, variables || {}, accessToken || '']);
        if (key && this._gw.inflight.has(key)) return this._gw.inflight.get(key);
        const run = (async () => {
            const maxAttempts = mutation ? 1 : 3;
            let lastErr = null;
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
                if (attempt > 0) await sleep(lastErr && lastErr._retryMs != null ? lastErr._retryMs : [1000, 2000][attempt - 1]);
                await this._gwWaitTurn(spaced);
                let res;
                try {
                    const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
                    if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
                    res = await fetch(this.ENDPOINT, { method: 'POST', headers, body: JSON.stringify({ query, variables: variables || {} }), signal: this._gwTimeoutSignal(this._gw.timeoutMs) });
                } catch (e) {
                    if (attempt + 1 >= maxAttempts) this._gwNoteFailure();
                    lastErr = e; lastErr._retryMs = null;
                    if (attempt + 1 < maxAttempts) continue;
                    throw e;
                }
                const headerGet = (name) => {
                    try { return (res.headers && typeof res.headers.get === 'function') ? res.headers.get(name) : null; } catch (e) { return null; }
                };
                const rlRem = headerGet('X-RateLimit-Remaining');
                if (rlRem !== null && rlRem !== '' && Number(rlRem) <= 0) {
                    this._gw.blockedUntil = Math.max(this._gw.blockedUntil, Date.now() + 2000);
                }
                if (res.status === 429) {
                    const raRaw = headerGet('Retry-After');
                    const ra = parseInt(raRaw || '', 10);
                    const sec = (!isNaN(ra) && ra > 0) ? Math.min(300, Math.max(1, ra)) : 60;
                    const blockMs = sec * 1000;
                    this._gw.blockedUntil = Date.now() + blockMs;
                    const err = new Error('AniList 429'); err.status = 429; err.retryAfter = String(sec); err._retryMs = blockMs; err.retryAfterMs = blockMs; err.blockedUntil = this._gw.blockedUntil; err.provider = 'AniList'; lastErr = err;
                    if (attempt + 1 < maxAttempts) continue;
                    throw err;
                }
                if (res.status >= 500) { if (attempt + 1 >= maxAttempts) this._gwNoteFailure(); } else this._gw.failures = 0;
                if (!res.ok) {
                    let detail = '';
                    let errs = null;
                    try { const j = await res.json(); if (j && Array.isArray(j.errors) && j.errors[0]) { detail = ': ' + j.errors[0].message; errs = j.errors; } } catch (e) {}
                    const err = new Error('AniList ' + res.status + detail); err.status = res.status; err.graphqlErrors = errs; err.provider = 'AniList'; err._retryMs = null; lastErr = err;
                    if (res.status >= 500 && attempt + 1 < maxAttempts) continue;
                    throw err;
                }
                const json = await res.json();
                const gqlErr = this._gwParseGqlError(json, res.status);
                if (gqlErr) {
                    if (gqlErr.status === 429) {
                        const raRaw = headerGet('Retry-After');
                        const ra = parseInt(raRaw || '', 10);
                        const sec = (!isNaN(ra) && ra > 0) ? Math.min(300, Math.max(1, ra)) : 60;
                        gqlErr.retryAfter = String(sec);
                        gqlErr.retryAfterMs = sec * 1000;
                        this._gw.blockedUntil = Date.now() + gqlErr.retryAfterMs;
                    }
                    throw gqlErr;
                }
                return json.data;
            }
            throw lastErr || new Error('AniList request failed');
        })();
        if (key) {
            this._gw.inflight.set(key, run);
            run.then(() => this._gw.inflight.delete(key), () => this._gw.inflight.delete(key));
        }
        return run;
    },
    async _post(query, variables) { return this._gateway(query, variables, null); },

    async _page(mediaArgs, variables, perPage, page) {
        const decl = variables && variables.decl ? ', ' + variables.decl : '';
        const query = `query ($page: Int, $perPage: Int${decl}) {
            Page(page: $page, perPage: $perPage) {
                media(type: ANIME, isAdult: false, ${mediaArgs}) { ${this.FIELDS} }
            }
        }`;
        const vars = Object.assign({ page: page || 1, perPage: perPage || 20 }, (variables && variables.values) || {});
        const data = await this._post(query, vars);
        const media = (data && data.Page && data.Page.media) || [];
        return media.map(m => this.mapMedia(m));
    },

    /* See-All pages: the Home rails only ever hold 18 titles
       (homeBatch perPage 18), so View All used to just re-show
       those 18 — "Top 100" with 18 titles. This re-runs the SAME
       filter as the rail, paged in 50s (AniList's perPage cap)
       up to `limit` (default 100), and stops early when a page
       comes back short (list exhausted). Unknown rail titles
       return null so the caller keeps the 18 already on screen. */
    async fetchSeeAll(title, curSeason, curYear, nextSeason, nextYear, limit) {
        const spec = this._seeAllSpec(title, curSeason, curYear, nextSeason, nextYear);
        if (!spec) return null;
        const target = limit || 100;
        const out = [];
        let page = 1;
        while (out.length < target) {
            const want = Math.min(50, target - out.length);
            const chunk = await this._page(spec.args, spec.vars, want, page);
            out.push.apply(out, chunk);
            if (chunk.length < want) break;
            page++;
        }
        return out;
    },

    /* One See-All page (infinite scroll, 2026-10-28): the same
       rail filter, exactly 50 rows (AniList's perPage cap), or
       null for an unknown rail title. Callers page until a
       short/empty page instead of stopping at a fixed cap. */
    async fetchSeeAllPage(title, curSeason, curYear, nextSeason, nextYear, page) {
        const spec = this._seeAllSpec(title, curSeason, curYear, nextSeason, nextYear);
        if (!spec) return null;
        return this._page(spec.args, spec.vars, 50, page);
    },

    _seeAllSpec(title, curSeason, curYear, nextSeason, nextYear) {
        const seasonVars = (season, year) => ({ decl: '$season: MediaSeason, $year: Int', values: { season, year } });
        return {
            'Trending Now': { args: 'sort: TRENDING_DESC', vars: null },
            'Popular This Season': { args: 'season: $season, seasonYear: $year, sort: POPULARITY_DESC', vars: seasonVars(curSeason, curYear) },
            'Upcoming Next Season': { args: 'season: $season, seasonYear: $year, sort: POPULARITY_DESC', vars: seasonVars(nextSeason, nextYear) },
            'All Time Popular': { args: 'sort: POPULARITY_DESC', vars: null },
            'Top 100 Anime': { args: 'sort: SCORE_DESC', vars: null },
            'Top 100 Movies': { args: 'format: MOVIE, sort: SCORE_DESC', vars: null },
        }[title] || null;
    },

    _cleanDesc(desc) {
        if (!desc) return '';
        const text = desc
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
            /* Second tag-strip AFTER entity decoding, so an escaped
               tag in a description cannot revive into a live tag. */
            .replace(/<[^>]+>/g, '')
            .replace(/~![\s\S]*?!~/g, '');
        const first = text.split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
        return first.length > 300 ? first.slice(0, 297) + '…' : first;
    },

    mapMedia(m) {
        const titles = m.title || {};
        let studio = '';
        const edges = (m.studios && m.studios.edges) || [];
        const main = edges.find(e => e.isMain) || edges[0];
        if (main && main.node) studio = main.node.name || '';
        return {
            id: 'a' + m.id,
            anilistId: m.id,
            malId: m.idMal || null,
            title: titles.english || titles.romaji || 'Unknown title',
            titleRomaji: titles.romaji || '',
            trailerId: (m.trailer && m.trailer.site === 'youtube' && m.trailer.id) ? m.trailer.id : null,
            year: m.seasonYear || (m.startDate && m.startDate.year) || '—',
            season: m.season || '',
            score: m.averageScore ? (m.averageScore / 10).toFixed(1) : '—',
            scorePct: m.averageScore || null,
            eps: m.episodes || 0,
            duration: m.duration || null,
            type: m.format === 'MOVIE' ? 'Movie' : 'TV',
            format: m.format || '',
            status: m.status || '',
            studio,
            /* Tracker layer Phase 4: grid cards use the lighter
               large poster (hundreds of cards — extraLarge for
               every tile was pure bandwidth); the extraLarge
               variant rides as posterXL for the one-at-a-time big
               displays (mobile hero art, Details fallbacks). */
            poster: (m.coverImage && (m.coverImage.large || m.coverImage.extraLarge || m.coverImage.medium)) || '',
            posterXL: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '',
            cover: m.bannerImage || (m.coverImage && m.coverImage.extraLarge) || '',
            synopsis: this._cleanDesc(m.description),
            genres: m.genres || [],
            nextRelease: (m.nextAiringEpisode && m.nextAiringEpisode.airingAt)
                ? new Date(m.nextAiringEpisode.airingAt * 1000).toISOString() : null,
            nextEp: (m.nextAiringEpisode && m.nextAiringEpisode.episode) || null,
            hue: (m.id * 47) % 360
        };
    },

    trending(perPage)    { return this._page('sort: TRENDING_DESC', null, perPage || 20); },
    topRated(perPage)    { return this._page('sort: SCORE_DESC', null, perPage || 20); },
    mostPopular(perPage) { return this._page('sort: POPULARITY_DESC', null, perPage || 20); },
    topMovies(perPage)   { return this._page('format: MOVIE, sort: SCORE_DESC', null, perPage || 20); },

    /* SINGLE-REQUEST HOME BATCH: all 6 Home rails in ONE GraphQL
       call. Boot used to fire 6 parallel requests (+1 calendar),
       and repeated refreshes tripped AniList's rate limit, which
       collapsed Home into the sample colored tiles. */
    async homeBatch(curSeason, curYear, nextSeason, nextYear) {
        const query = `query ($curSeason: MediaSeason, $curYear: Int, $nextSeason: MediaSeason, $nextYear: Int) {
            trending: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, sort: TRENDING_DESC) { ${this.FIELDS} }
            }
            seasonPop: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, season: $curSeason, seasonYear: $curYear, sort: POPULARITY_DESC) { ${this.FIELDS} }
            }
            nextPop: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, season: $nextSeason, seasonYear: $nextYear, sort: POPULARITY_DESC) { ${this.FIELDS} }
            }
            popular: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${this.FIELDS} }
            }
            top: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, sort: SCORE_DESC) { ${this.FIELDS} }
            }
            movies: Page(page: 1, perPage: 18) {
                media(type: ANIME, isAdult: false, format: MOVIE, sort: SCORE_DESC) { ${this.FIELDS} }
            }
        }`;
        const data = await this._post(query, { curSeason, curYear, nextSeason, nextYear });
        const mapList = (pageObj) => ((pageObj && pageObj.media) || []).map(m => this.mapMedia(m));
        return [
            { title: 'Trending Now', items: mapList(data.trending) },
            { title: 'Popular This Season', items: mapList(data.seasonPop) },
            { title: 'Upcoming Next Season', items: mapList(data.nextPop) },
            { title: 'All Time Popular', items: mapList(data.popular) },
            { title: 'Top 100 Anime', items: mapList(data.top) },
            { title: 'Top 100 Movies', items: mapList(data.movies) }
        ].filter(r => r.items.length > 0);
    },
    search(text, perPage) {
        const cleanText = text && text.trim();
        if (!cleanText) return this.mostPopular(perPage || 24);
        return this._page('sort: SEARCH_MATCH, search: $search',
            { decl: '$search: String', values: { search: cleanText } }, perPage || 24);
    },
    airing(perPage) {
        return this._page('status: RELEASING, sort: POPULARITY_DESC', null, perPage || 50);
    },

    /* Slim calendar fields: rows need title/poster/format only.
       Full FIELDS (description/trailer/banner/studios) per row
       wasted AniList complexity budget. Thin seed still opens
       Details, which enriches via ensureTitle (stale-thin). */
    CAL_FIELDS: `
        id idMal
        title { english romaji }
        episodes format status
        coverImage { medium large }
        genres isAdult
        nextAiringEpisode { episode airingAt }
    `,

    /* Week-window schedules: TIME-sorted, paged 50s, cap 20
       pages. Deduped by schedule id (fallback anime+time+ep),
       adult + Hentai-genre dropped, hasNextPage tracked so a
       truncated week is labelled partial, never silently wrong. */
    async weekSchedules(startSec, endSec) {
        const query = `query ($page: Int, $perPage: Int, $greater: Int, $lesser: Int) {
            Page(page: $page, perPage: $perPage) {
                pageInfo { hasNextPage }
                airingSchedules(airingAt_greater: $greater, airingAt_lesser: $lesser, sort: TIME) {
                    id airingAt episode media { ${this.CAL_FIELDS} }
                }
            }
        }`;
        const out = [];
        const seen = new Set();
        let partial = false;
        for (let page = 1; page <= 20; page++) {
            const data = await this._post(query, { page, perPage: 50, greater: startSec - 1, lesser: endSec });
            const pageObj=data&&data.Page;
            if(!pageObj||!Array.isArray(pageObj.airingSchedules)||!pageObj.pageInfo)throw Error('Incomplete airing schedule');
            const rows=pageObj.airingSchedules;
            const hasNext = !!(pageObj.pageInfo && pageObj.pageInfo.hasNextPage);
            rows.forEach(s => {
                if (!s || !s.media || s.media.isAdult) return;
                if ((s.media.genres || []).some(g => /^(hentai|ecchi)$/i.test(String(g)))) return;
                const key = s.id != null ? 's' + s.id : (s.media.id + '|' + s.airingAt + '|' + s.episode);
                if (seen.has(key)) return;
                seen.add(key);
                out.push({ scheduleId: s.id != null ? s.id : null, airingAt: s.airingAt, episode: s.episode, media: this.mapMedia(s.media) });
            });
            if (!hasNext) break;
            if (page === 20) partial = true;
        }
        return { rows: out, partial };
    },

    /* Current / next season helpers (AniList season rules). */
    currentSeason(date) {
        const d = date || new Date();
        const month = d.getMonth();
        const year = d.getFullYear();
        if (month === 11) return { season: 'WINTER', year: year + 1 };
        if (month <= 1) return { season: 'WINTER', year };
        if (month <= 4) return { season: 'SPRING', year };
        if (month <= 7) return { season: 'SUMMER', year };
        return { season: 'FALL', year };
    },
    nextSeason(date) {
        const cur = this.currentSeason(date);
        const order = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
        const i = order.indexOf(cur.season);
        if (i === 3) return { season: 'WINTER', year: cur.year + 1 };
        return { season: order[i + 1], year: cur.year };
    },
    seasonPopular(season, year, perPage) {
        return this._page('season: $season, seasonYear: $year, sort: POPULARITY_DESC',
            { decl: '$season: MediaSeason, $year: Int', values: { season, year } }, perPage || 18);
    },
    seasonScore(season, year, perPage) {
        return this._page('season: $season, seasonYear: $year, sort: SCORE_DESC',
            { decl: '$season: MediaSeason, $year: Int', values: { season, year } }, perPage || 18);
    },

    /* Full filter browse — powers the Search screen's filter bar.
       DYNAMICALLY built: only filters that actually have a value
       are declared and sent. AniList's backend rejects null on
       operator arguments (_in / _greater / _lesser) with a 400
       "Illegal operator and value combination", so unused filters
       are omitted from the query entirely — never sent as null. */
    /* Single-title hydration (cold-boot route restore): fetch the
       exact anime by AniList id when the cache is empty. */
    async byId(id) {
        const cleanId = parseInt(String(id).replace(/^a/, ''), 10);
        if (!cleanId) return null;
        const query = `query ($id: Int) { Media(id: $id, type: ANIME) { ${this.FIELDS} } }`;
        const data = await this._post(query, { id: cleanId });
        return (data && data.Media) ? this.mapMedia(data.Media) : null;
    },

    async browse(f = {}, perPage, page) {
        return (await this.browsePage(f,perPage,page)).items;
    },

    async browsePage(f = {}, perPage, page) {
        const norm = v => (v === '' || v === undefined || v === null) ? null : v;
        const arr = v => (Array.isArray(v) && v.length > 0) ? v : null;
        const intVal = v => (v !== '' && v != null && !isNaN(parseInt(v, 10))) ? parseInt(v, 10) : null;

        const cleanSearch = norm(f.q) ? String(f.q).trim() : null;
        let sortVal = f.sort ? (Array.isArray(f.sort) ? f.sort : [f.sort]) : ['POPULARITY_DESC'];
        /* SEARCH_MATCH is only legal alongside an active search string. */
        if (!cleanSearch && sortVal.includes('SEARCH_MATCH')) sortVal = ['POPULARITY_DESC'];

        const defs = [
            { name: 'search', type: 'String', arg: 'search', val: cleanSearch || null },
            { name: 'genreIn', type: '[String]', arg: 'genre_in', val: arr(f.genres) },
            { name: 'tagIn', type: '[String]', arg: 'tag_in', val: arr(f.tags) },
            { name: 'seasonYear', type: 'Int', arg: 'seasonYear', val: intVal(f.year) },
            { name: 'season', type: 'MediaSeason', arg: 'season', val: norm(f.season) },
            { name: 'format', type: 'MediaFormat', arg: 'format', val: norm(f.format) },
            { name: 'status', type: 'MediaStatus', arg: 'status', val: norm(f.status) },
            { name: 'sort', type: '[MediaSort]', arg: 'sort', val: sortVal },
            { name: 'country', type: 'CountryCode', arg: 'countryOfOrigin', val: norm(f.country) },
            { name: 'source', type: 'MediaSource', arg: 'source', val: norm(f.source) },
            { name: 'yearGreater', type: 'FuzzyDateInt', arg: 'startDate_greater', val: intVal(f.yearMin) !== null ? (intVal(f.yearMin) * 10000) - 1 : null },
            { name: 'yearLesser', type: 'FuzzyDateInt', arg: 'startDate_lesser', val: intVal(f.yearMax) !== null ? (intVal(f.yearMax) + 1) * 10000 : null },
            { name: 'epGreater', type: 'Int', arg: 'episodes_greater', val: intVal(f.epMin) !== null ? intVal(f.epMin) - 1 : null },
            { name: 'epLesser', type: 'Int', arg: 'episodes_lesser', val: intVal(f.epMax) !== null ? intVal(f.epMax) + 1 : null },
            { name: 'durGreater', type: 'Int', arg: 'duration_greater', val: intVal(f.durMin) !== null ? intVal(f.durMin) - 1 : null },
            { name: 'durLesser', type: 'Int', arg: 'duration_lesser', val: intVal(f.durMax) !== null ? intVal(f.durMax) + 1 : null }
        ];

        const decls = ['$page: Int', '$perPage: Int'];
        const mediaArgs = ['type: ANIME', 'isAdult: false'];
        const vars = { page: page || 1, perPage: perPage || 36 };
        for (const def of defs) {
            if (def.val !== null) {
                decls.push('$' + def.name + ': ' + def.type);
                mediaArgs.push(def.arg + ': $' + def.name);
                vars[def.name] = def.val;
            }
        }
        const query = `query (${decls.join(', ')}) {
            Page(page: $page, perPage: $perPage) {
                pageInfo { total hasNextPage }
                media(${mediaArgs.join(', ')}) { ${this.FIELDS} }
            }
        }`;
        const data = await this._post(query, vars);
        const media = (data && data.Page && data.Page.media) || [];
        const info=data?.Page?.pageInfo;
        const items=media.map(m=>this.mapMedia(m));
        return {items,total:Number.isFinite(info?.total)?info.total:null,hasNextPage:typeof info?.hasNextPage==='boolean'?info.hasNextPage:media.length>=(perPage||36)};
    },

    /* Hydrated-title TTL is status-aware: airing titles change
       weekly (next episode/score/total), finished titles are
       stable. Legacy TrackStore rows without ttl use this too. */
    titleTtlMs(media) {
        if (!media) return 24 * 60 * 60 * 1000;
        if (media.status === 'RELEASING' || media.nextEp || media.nextRelease) return 6 * 60 * 60 * 1000;
        if (media.status === 'NOT_YET_RELEASED') return 24 * 60 * 60 * 1000;
        if (media.status === 'FINISHED' || media.status === 'CANCELLED') return 7 * 24 * 60 * 60 * 1000;
        return 24 * 60 * 60 * 1000;
    },

    _hydratedTitleFresh(row) {
        if (!row || !row.media || !row.fetchedAt) return false;
        const ttl = Number(row.ttl) || this.titleTtlMs(row.media);
        if (row.media.nextRelease && new Date(row.media.nextRelease).getTime() <= Date.now()) return false;
        return Date.now() - row.fetchedAt < ttl;
    },

    /* Batch-hydrate MAL IDs into full GAnime titles (50 a page).
       TRACKSTORE-FIRST: fresh cached titles (status-aware TTL) are returned
       with zero network; only missing or stale ids are fetched.
       Chunks run through a small pool (3 at a time): a ~600-title
       Simkl/MAL list used to pay 12-13 sequential round-trips, and
       firing all of them at once risks AniList's burst limiter.
       Each chunk gets up to 3 attempts: a CORS-less 429 makes fetch
       throw (bypassing _post's retry, which is why this uses a raw
       fetch that sees the status), so thrown errors and 429/5xx are
       all retryable, with backoff 1s then 2s (Retry-After wins when
       present); other 4xx fail immediately. A chunk that still
       fails lands its ids in `pending` — never silently dropped,
       never saved as degraded media. Successful titles are cached
       via TrackStore.putTitle. Returns { byMal, pending }. */
    async byMalIds(malIds, opts) {
        const clean = Array.from(new Set((malIds || []).map(x => parseInt(x, 10)).filter(Boolean)));
        if (!clean.length) return { byMal: {}, pending: [] };
        const sleep = (opts && opts.sleep) || (ms => new Promise(r => setTimeout(r, ms)));
        const BACKOFF = [1000, 2000, 4000];
        const byMal = {};
        const toFetch = [];
        const hasStore = (typeof TrackStore !== 'undefined') && TrackStore && TrackStore.getTitleByMalId;
        for (const id of clean) {
            let row = null;
            if (hasStore) { try { row = await TrackStore.getTitleByMalId(id); } catch (e) {} }
            if (this._hydratedTitleFresh(row)) byMal[id] = row.media;
            else toFetch.push(id);
        }
        if (!toFetch.length) return { byMal, pending: [] };
        const chunks = [];
        for (let i = 0; i < toFetch.length; i += 50) chunks.push(toFetch.slice(i, i + 50));
        const fetchChunk = async (chunk) => {
            const query = `query ($ids: [Int]) {
                Page(page: 1, perPage: 50) {
                    media(type: ANIME, idMal_in: $ids) { ${this.FIELDS} }
                }
            }`;
            try {
                const data = await this._gateway(query, { ids: chunk }, null, { sleep });
                return ((data && data.Page && data.Page.media) || []).map(m => this.mapMedia(m));
            } catch (e) { return null; }
        };
        const results = new Array(chunks.length);
        let next = 0;
        const workers = Array.from({ length: Math.min(3, chunks.length) }, async () => {
            while (next < chunks.length) {
                const idx = next++;
                results[idx] = await fetchChunk(chunks[idx]);
            }
        });
        await Promise.all(workers);
        const pending = [];
        for (let idx = 0; idx < results.length; idx++) {
            const list = results[idx];
            if (!list) { pending.push.apply(pending, chunks[idx]); continue; }
            for (const mapped of list) {
                if (!mapped.malId) continue;
                byMal[mapped.malId] = mapped;
                if (hasStore && TrackStore.putTitle) { try { await TrackStore.putTitle(mapped); } catch (e) {} }
            }
        }
        return { byMal, pending };
    },

    /* Batched AniList Media lookup by AniList id_in (reuses _gateway
       rate-limit spacing, 429 handling, circuit breaker, and mapMedia).
       Returns { byId, pending }. */
    async byIds(anilistIds, opts) {
        const clean = Array.from(new Set((anilistIds || []).map(x => parseInt(x, 10)).filter(n => n > 0)));
        if (!clean.length) return { byId: {}, pending: [] };
        const sleep = (opts && opts.sleep) || (ms => new Promise(r => setTimeout(r, ms)));
        const byId = {};
        const pending = [];
        const chunks = [];
        for (let i = 0; i < clean.length; i += 50) chunks.push(clean.slice(i, i + 50));
        for (const chunk of chunks) {
            const query = `query ($ids: [Int]) {
                Page(page: 1, perPage: 50) {
                    media(type: ANIME, id_in: $ids) { ${this.FIELDS} }
                }
            }`;
            try {
                const data = await this._gateway(query, { ids: chunk }, null, { sleep });
                const list = ((data && data.Page && data.Page.media) || []).map(m => this.mapMedia(m));
                for (const mapped of list) {
                    if (!mapped.anilistId) continue;
                    byId[mapped.anilistId] = mapped;
                }
            } catch (e) {
                pending.push.apply(pending, chunk);
            }
        }
        return { byId, pending };
    },

    /* TrackStore-only lookup: fresh hydrated titles, no network.
       Used for the first render so lists show instantly; stale or
       missing ids come back as gaps for the background fetch. */
    async byMalIdsCached(malIds) {
        const clean = Array.from(new Set((malIds || []).map(x => parseInt(x, 10)).filter(Boolean)));
        const out = {};
        const hasStore = (typeof TrackStore !== 'undefined') && TrackStore && TrackStore.getTitleByMalId;
        if (!hasStore || !clean.length) return out;
        for (const id of clean) {
            let row = null;
            try { row = await TrackStore.getTitleByMalId(id); } catch (e) {}
            if (this._hydratedTitleFresh(row)) out[id] = row.media;
        }
        return out;
    },

    /* The full AniList tag list (fetched once, cached). */
    _tagsPromise: null,
    tags() {
        if (!this._tagsPromise) {
            this._tagsPromise = this._post('query { MediaTagCollection { name } }')
                .then(data => ((data && data.MediaTagCollection) || []).map(t => t.name))
                .catch(() => { this._tagsPromise = null; return []; });
        }
        return this._tagsPromise;
    },

    /* ========================================================
       TRACKING — AniList OAuth (PIN flow for local apps) + lists
       The user registers their OWN API client on AniList
       (Settings → Developer) with redirect URL set to
       https://anilist.co/api/v2/oauth/pin — AniList then shows
       a code the user pastes back here. Client secret lives only
       in this profile's local storage, used only against
       anilist.co's token endpoint.
       ======================================================== */
    OAUTH_PIN_REDIRECT: 'https://anilist.co/api/v2/oauth/pin',

    /* Implicit grant (AniList's documented flow for client-side
       apps): response_type=token sends the user to the registered
       PIN page, which displays a JWT access_token directly —
       valid 1 year, no client secret, no token-endpoint exchange
       (that endpoint has no CORS and refresh tokens don't exist
       on AniList). Verified against docs.anilist.co/guide/auth
       on 2026-10-23. */
    authorizeUrl(clientId, state) {
        return 'https://anilist.co/api/v2/oauth/authorize?client_id=' +
            encodeURIComponent(String(clientId || '').trim()) + '&response_type=token' +
            (state ? '&state=' + encodeURIComponent(state) : '');
    },

    /* Accept the bare JWT, or a full pasted redirect URL whose
       fragment carries it. Authorization codes (hex, e.g. from
       the response_type=code flow) get a specific explanation. */
    async verifyToken(pasted) {
        let clean = String(pasted || '').trim();
        const frag = clean.match(/access_token=([^&\s]+)/);
        if (frag) clean = decodeURIComponent(frag[1]);
        if (!clean) throw new Error('Paste the token from AniList first.');
        if (/^[0-9a-f]{32,}$/i.test(clean) || !clean.includes('.')) {
            throw new Error('That looks like an authorization code, not a token. Click "Open AniList approval page" and approve again — the new page shows the long token (starts with eyJ).');
        }
        const user = await this.viewer(clean);
        if (!user || !user.id) throw new Error('AniList did not recognize that token.');
        return { accessToken: clean, user };
    },

    async _postAuth(query, variables, accessToken) { return this._gateway(query, variables, accessToken); },

    async viewer(accessToken) {
        const data = await this._postAuth('query { Viewer { id name avatar { large } } }', {}, accessToken);
        const v = (data && data.Viewer) || {};
        return { id: v.id, name: v.name, avatar: (v.avatar && v.avatar.large) || '' };
    },

    /* The user's anime lists grouped by status. Entries carry
       progress + the full mapped media (same title shape as the
       catalog) so Library / Continue Watching render directly. */
    LIST_STATUSES: [
        { key: 'CURRENT', label: 'Watching' },
        { key: 'COMPLETED', label: 'Completed' },
        { key: 'PAUSED', label: 'On Hold' },
        { key: 'DROPPED', label: 'Dropped' },
        { key: 'PLANNING', label: 'Plan to Watch' },
        { key: 'REPEATING', label: 'Rewatching' }
    ],

    async myLists(accessToken, userId) {
        const query = `query ($userId: Int, $chunk: Int) {
            MediaListCollection(userId: $userId, type: ANIME, chunk: $chunk, perChunk: 250) {
                hasNextChunk
                lists { name status entries {
                    id status progress score(format: POINT_10_DECIMAL) updatedAt createdAt
                    completedAt { year month day }
                    startedAt { year month day }
                    media { ${this.FIELDS} }
                } }
            }
        }`;
        const lists = [];
        for (let chunk = 1; ; chunk++) {
            const data = await this._postAuth(query, { userId, chunk }, accessToken);
            const collection = data?.MediaListCollection;
            if (!Array.isArray(collection?.lists)) throw new Error('AniList returned an incomplete library.');
            lists.push(...collection.lists);
            if (!collection.hasNextChunk) break;
        }
        const toUnix = d => (d && d.year) ? Math.floor(Date.UTC(d.year, (d.month || 1) - 1, d.day || 1) / 1000) : 0;
        const out = {};
        const seen = new Set();
        lists.forEach(list => {
            const entries = (list.entries || []).filter(e => e?.media).map(e => ({
                entryId: e.id,
                status: e.status,
                progress: e.progress || 0,
                score: e.score || 0,
                updatedAt: e.updatedAt || 0,
                createdAt: e.createdAt || 0,
                completedAt: toUnix(e.completedAt),
                startedAt: toUnix(e.startedAt),
                media: this.mapMedia(e.media)
            })).filter(e => e.media && e.media.anilistId);
            for (const entry of entries) {
                const status = entry.status || list.status;
                if (!status) continue;
                if (!out[status]) out[status] = { name: status, entries: [] };
                if (!seen.has(entry.media.anilistId)) {
                    out[status].entries.push(entry);
                    seen.add(entry.media.anilistId);
                }
            }
        });
        return out;
    },

    async saveProgress(accessToken, mediaId, progress, status, extra) {
        /* extra (Tracking editor): { score (0–10), notes,
           startedAt / completedAt as FuzzyDate {y,m,d} } — fields
           are only added to the mutation when actually set, so an
           unset field can never clear an existing value. */
        const ex = extra || {};
        const decls = ['$mediaId: Int', '$progress: Int', '$status: MediaListStatus'];
        const args = ['mediaId: $mediaId', 'progress: $progress', 'status: $status'];
        const vars = { mediaId, progress, status };
        /* scoreRaw is always 0–100 regardless of the profile's
           display scale, so a 0–10 slider value converts exactly
           (8.5 -> 85). A bare Float score would follow the profile
           scale instead — 8.5 on a 100-point profile saves as 8.5. */
        if (typeof ex.score === 'number' && ex.score >= 0) { decls.push('$scoreRaw: Int'); args.push('scoreRaw: $scoreRaw'); vars.scoreRaw = Math.round(ex.score * 10); }
        /* Empty string is an explicit clear; null/undefined omits. */
        if (typeof ex.notes === 'string') { decls.push('$notes: String'); args.push('notes: $notes'); vars.notes = ex.notes; }
        if (ex.startedAt) { decls.push('$startedAt: FuzzyDateInput'); args.push('startedAt: $startedAt'); vars.startedAt = ex.startedAt; }
        if (ex.completedAt) { decls.push('$completedAt: FuzzyDateInput'); args.push('completedAt: $completedAt'); vars.completedAt = ex.completedAt; }
        const query = `mutation (${decls.join(', ')}) {
            SaveMediaListEntry(${args.join(', ')}) { id progress status }
        }`;
        return this._postAuth(query, vars, accessToken);
    }
};

// ============================================================
// TRACKERS ENGINE — Simkl (PIN flow, api.simkl.com) and
// MyAnimeList (public-list sync). Both map into the SAME list
// shape AniList.myLists returns, so Library sorting, cards and
// Continue Watching work identically for every provider.
// ============================================================
const Trackers = {
    SIMKL_API: 'https://api.simkl.com',

    async simklStartPin(clientId) {
        const r = await fetch(this.SIMKL_API + '/oauth/pin?client_id=' + encodeURIComponent(clientId), { method: 'POST', signal: AniList._gwTimeoutSignal(12000) });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || !j.user_code) {
            if (r.status === 400 && j && j.error === 'unauthorized_client') {
                throw new Error('This Simkl Client ID is not enabled for the legacy PIN/device flow (unauthorized_client). Use one-tap browser OAuth on https://ganime.pages.dev or enter a separate device-flow Client ID.');
            }
            throw new Error((j && (j.error_description || j.error)) || 'Simkl did not return a PIN — check your Client ID.');
        }
        return j;
    },

    async simklCheckPin(clientId, userCode) {
        const full = await this.simklCheckPinFull(clientId, userCode);
        return full ? full.access_token : null;
    },

    async simklCheckPinFull(clientId, userCode) {
        const r = await fetch(this.SIMKL_API + '/oauth/pin/' + encodeURIComponent(userCode) + '?client_id=' + encodeURIComponent(clientId), { signal: AniList._gwTimeoutSignal(12000) });
        const j = await r.json().catch(() => null);
        if (j && j.result === 'OK' && j.access_token) {
            return {
                access_token: j.access_token,
                refresh_token: j.refresh_token || '',
                expires_in: j.expires_in || 0,
                scope: j.scope || ''
            };
        }
        return null;
    },

    /* Simkl Phase 1: one shared helper for every AUTHENTICATED
       Simkl call — identification query params, token header,
       JSON parse, and a structured error ({status, error,
       message, retryAfter, rateLimitRemaining}) so callers can
       report Simkl's own words and enforce rate-limit policy. */
    async _simklFetch(path, opts) {
        opts = opts || {};
        const sep = path.indexOf('?') !== -1 ? '&' : '?';
        const url = this.SIMKL_API + path + sep + 'client_id=' + encodeURIComponent(opts.clientId || '') + '&app-name=ganime&app-version=1.0';
        const headers = { 'Authorization': 'Bearer ' + opts.token };
        if (opts.clientId) headers['simkl-api-key'] = opts.clientId;
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
        const r = await fetch(url, { method: opts.method || 'GET', headers: headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: AniList._gwTimeoutSignal(12000) });
        const headerGet = (name) => {
            try { return (r.headers && typeof r.headers.get === 'function') ? r.headers.get(name) : null; } catch (e) { return null; }
        };
        const retryAfter = headerGet('Retry-After');
        const rlRemRaw = headerGet('X-RateLimit-Remaining');
        const rateLimitRemaining = (rlRemRaw !== null && rlRemRaw !== '' && !isNaN(Number(rlRemRaw))) ? Number(rlRemRaw) : null;
        if (rateLimitRemaining !== null && rateLimitRemaining <= 0) {
            this._simklCooldownUntil = Math.max(this._simklCooldownUntil || 0, Date.now() + 2000);
        }
        const data = (r && typeof r.json === 'function') ? await r.json().catch(() => ({})) : {};
        if (!r.ok) {
            const err = new Error('Simkl request failed (' + r.status + ') - ' + (data.error || 'error') + ': ' + (data.message || ''));
            err.simkl = { status: r.status, error: data.error || null, message: data.message || null, retryAfter: retryAfter, rateLimitRemaining: rateLimitRemaining };
            throw err;
        }
        return { status: r.status, data: data, rateLimitRemaining: rateLimitRemaining, retryAfter: retryAfter };
    },

    async simklViewer(clientId, token) {
        const { data: j } = await this._simklFetch('/users/settings', { clientId: clientId, token: token });
        if (!j || !j.user) throw new Error('Simkl auth check failed');
        return {
            id: (j.account && j.account.id) || j.user.name,
            name: j.user.name || 'Simkl User',
            avatar: j.user.avatar || ''
        };
    },

    /* Simkl poster URL. The API's show.poster is NOT a full URL —
       it's a CDN path fragment, so the old 'simkl.in' + poster
       build 404'd and left gradient tiles. Per Simkl's image
       scheme the real form is simkl.in/posters/{prefix}/{image}
       _m.webp, where the prefix dir is the first 2 chars of the
       image hash (every documented example matches: 74/74415…,
       71/71040…, 26/26531…). Full URLs pass through untouched,
       and any existing size suffix is normalised to _m. */
    simklPosterUrl(poster) {
        if (!poster) return '';
        const p = String(poster).trim();
        if (p.startsWith('http://') || p.startsWith('https://')) return p;
        if (p.startsWith('//')) return 'https:' + p;
        const hasSizeSuffix = /_(m|c|ca|cm|s|w)(\.webp|\.jpg|\.jpeg|\.png)?$/.test(p);
        if (p.indexOf('simkl.in/') !== -1) {
            const path = p.replace(/^https?:\/\//, '');
            return 'https://' + (hasSizeSuffix ? path : path.replace(/\.(webp|jpg|jpeg|png)$/, '') + '_m.webp');
        }
        const bare = p.replace(/_(m|c|ca|cm|s|w)(\.webp|\.jpg|\.jpeg|\.png)?$/, '').replace(/\.(webp|jpg|jpeg|png)$/, '');
        if (bare.startsWith('posters/')) return 'https://simkl.in/' + bare + '_m.webp';
        if (bare.indexOf('/') !== -1) return 'https://simkl.in/posters/' + bare + '_m.webp';
        return 'https://simkl.in/posters/' + bare.slice(0, 2) + '/' + bare + '_m.webp';
    },

    /* Simkl lists, fallback-first: the returned entries render
       IMMEDIATELY from cached titles + Simkl's own metadata
       (flagged needsHydration when unhydrated), while the full
       AniList hydration runs in the background and reports via
       onDone(byMal, pending) so the caller can upgrade cards in
       place. No await on hydration here — awaiting it was what
       made the tab skeleton until every chunk landed. */
    /* One Simkl item -> the unified entry shape. Shared by
       the full download and the Phase 5 delta merge, so the
       two paths can never drift apart. */
    _simklItemToEntry(item, cached) {
        const statusMap = { watching: 'CURRENT', completed: 'COMPLETED', hold: 'PAUSED', dropped: 'DROPPED', plantowatch: 'PLANNING' };
        const st = statusMap[item.status] || 'CURRENT';
        const ids = (item.show && item.show.ids) || {};
        const malId = ids.mal ? parseInt(ids.mal, 10) : null;
        const media = (malId && cached[malId]) || Object.assign({
            id: malId ? 'mal_' + malId : 'simkl_' + (ids.simkl || ids.simkl_id || 0),
            anilistId: null,
            malId: malId,
            title: (item.show && item.show.title) || 'Unknown title',
            year: (item.show && item.show.year) || '—',
            score: item.user_rating ? Number(item.user_rating).toFixed(1) : '—',
            scorePct: item.user_rating ? item.user_rating * 10 : null,
            eps: item.total_episodes_count || 0,
            type: 'TV', poster: this.simklPosterUrl(item.show && item.show.poster), cover: '', synopsis: '', genres: [],
            hue: ((malId || ids.simkl || ids.simkl_id || 1) * 47) % 360
        }, { needsHydration: true });
        const updatedTs = item.last_watched_at ? Math.floor(new Date(item.last_watched_at).getTime() / 1000) : 0;
        return { st: st, entry: {
            entryId: ids.simkl || ids.simkl_id || malId || 0,
            status: st,
            progress: item.watched_episodes_count || 0,
            score: item.user_rating || 0,
            updatedAt: updatedTs,
            createdAt: updatedTs,
            completedAt: st === 'COMPLETED' ? updatedTs : 0,
            startedAt: 0,
            media: media
        } };
    },
    _simklKickHydration(onDone, malIds) {
        // Background hydration only when the caller wants the result
        // (App passes onDone; the paste flow doesn't — its relay fetch
        // right after does the hydration itself, so no double fetch).
        if (typeof onDone === 'function' && malIds.length) {
            AniList.byMalIds(malIds).then(
                r => { try { onDone(r.byMal, r.pending); } catch (e) {} },
                () => { try { onDone({}, malIds); } catch (e) {} }
            );
        }
    },
    /* Simkl Phase 5: delta list sync. opts = { cursor (the
       saved activities.anime.all ISO string), cachedLists
       (the last grouped lists), force, onCursor }.
       - No cursor, no cached lists, or force -> full download
         (also the first-connect and Force-refresh cases).
       - Else one small /sync/activities call: anime.all at or
         before the cursor means nothing changed -> the cached
         lists come back with no download at all.
       - Else /sync/all-items/anime/?date_from=<cursor> and
         only the changed items merge in (updated in place,
         moved across status groups, new ones appended).
       Removals are the known gap: a title dropped from Simkl
       no longer appears in all-items, so it lingers here
       until the next full download. Any activities/delta
       failure falls back to the full download — the list
       must never fail over the optimisation — except a 401,
       which propagates so App's refresh-and-retry can run. */
    async simklLists(clientId, token, onDone, opts) {
        opts = opts || {};
        const fullDownload = async () => {
            const { data: j } = await this._simklFetch('/sync/all-items/anime/', { clientId: clientId, token: token });
            const items = Array.isArray(j) ? j : ((j && j.anime) || []);
            const malIds = items.map(x => x.show && x.show.ids && x.show.ids.mal).filter(Boolean);
            const cached = await AniList.byMalIdsCached(malIds);
            const out = {};
            items.forEach(item => {
                const built = this._simklItemToEntry(item, cached);
                if (!out[built.st]) out[built.st] = { name: built.st, entries: [] };
                out[built.st].entries.push(built.entry);
            });
            this._simklKickHydration(onDone, malIds);
            /* Cursor from server time, not the client clock:
               the newest last_watched_at among the items. A
               client clock running ahead would otherwise pin
               the cursor in the future and freeze delta sync
               at "unchanged" forever. Empty lists set nothing
               (next load full-downloads again — safe). */
            let maxMs = 0;
            items.forEach(item => { const t = item.last_watched_at ? Date.parse(item.last_watched_at) : NaN; if (!isNaN(t) && t > maxMs) maxMs = t; });
            if (maxMs && typeof opts.onCursor === 'function') { try { opts.onCursor(new Date(maxMs).toISOString()); } catch (e) {} }
            return out;
        };
        if (!opts.force && opts.cursor && opts.cachedLists) {
            try {
                const { data: act } = await this._simklFetch('/sync/activities', { clientId: clientId, token: token });
                const animeAll = act && act.anime && act.anime.all;
                const animeMs = animeAll ? Date.parse(animeAll) : NaN;
                if (!isNaN(animeMs)) {
                    if (animeMs <= Date.parse(opts.cursor)) return opts.cachedLists;
                    const { data: dj } = await this._simklFetch('/sync/all-items/anime/?date_from=' + encodeURIComponent(opts.cursor), { clientId: clientId, token: token });
                    const changed = Array.isArray(dj) ? dj : ((dj && dj.anime) || []);
                    const malIds = changed.map(x => x.show && x.show.ids && x.show.ids.mal).filter(Boolean);
                    const cached = await AniList.byMalIdsCached(malIds);
                    const merged = {};
                    Object.keys(opts.cachedLists).forEach(g => {
                        const grp = opts.cachedLists[g];
                        merged[g] = { name: (grp && grp.name) || g, entries: ((grp && grp.entries) || []).slice() };
                    });
                    changed.forEach(item => {
                        const built = this._simklItemToEntry(item, cached);
                        const ids = (item.show && item.show.ids) || {};
                        const simklId = ids.simkl || ids.simkl_id || null;
                        const malId = ids.mal ? parseInt(ids.mal, 10) : null;
                        let found = null;
                        Object.keys(merged).forEach(g => {
                            if (found) return;
                            const idx = merged[g].entries.findIndex(e => e && ((simklId && e.entryId === simklId) || (malId && e.media && e.media.malId === malId)));
                            if (idx !== -1) found = { g: g, idx: idx };
                        });
                        if (found) merged[found.g].entries.splice(found.idx, 1);
                        if (!merged[built.st]) merged[built.st] = { name: built.st, entries: [] };
                        merged[built.st].entries.push(built.entry);
                    });
                    this._simklKickHydration(onDone, malIds);
                    if (typeof opts.onCursor === 'function') { try { opts.onCursor(animeAll); } catch (e) {} }
                    return merged;
                }
            } catch (e) {
                if (e && e.simkl && e.simkl.status === 401) throw e;
            }
        }
        return fullDownload();
    },

    /* Simkl progress (+ optional status) in ONE history call.
       Simkl's docs steer sync flows to /sync/history, which
       carries status per item; /sync/add-to-list is only for
       explicit watchlist buttons, and it 403s for this flow —
       and a status failure there used to abort the episode push
       entirely. One call means that can't happen. A status-only
       change sends history with status and no seasons. Failures
       throw so the editor reports them instead of a false ✓. */
    async simklSaveProgress(clientId, token, t, progress, status, extra) {
        const ids = {};
        if (t.malId) ids.mal = t.malId;
        if (t.anilistId) ids.anilist = t.anilistId;
        /* Phase 7: the map takes BOTH vocabularies — the editor's
           labels ('Watching'/'Completed'/…) and the funnel's
           AniList enums ('CURRENT'/'COMPLETED'/…) — so plain
           marks can send status in the same ONE /sync/history
           call instead of progress alone. */
        const simklStatusMap = { 'Watching': 'watching', 'Completed': 'completed', 'Plan to Watch': 'plantowatch', 'On Hold': 'hold', 'Dropped': 'dropped', 'Rewatching': 'watching', 'CURRENT': 'watching', 'COMPLETED': 'completed', 'PLANNING': 'plantowatch', 'PAUSED': 'hold', 'DROPPED': 'dropped', 'REPEATING': 'watching' };
        const show = { title: t.title, ids };
        if (status) show.status = simklStatusMap[status] || 'watching';
        if (progress > 0) {
            const episodes = [];
            for (let i = 1; i <= progress; i++) episodes.push({ number: i });
            show.seasons = [{ number: 1, episodes }];
        }
        /* Tracking editor extras ride the same history call:
           rating (1–10) and memo {text, is_private} are per-item
           fields on /sync/history. Only set when the caller
           passes them (editor sends touched fields only). */
        const ex = extra || {};
        if (typeof ex.rating === 'number' && ex.rating >= 1 && ex.rating <= 10) show.rating = Math.round(ex.rating);
        if (ex.memo && typeof ex.memo.text === 'string') show.memo = { text: ex.memo.text.slice(0, 140), is_private: !!ex.memo.is_private };
        if (!show.status && !show.seasons && !show.rating && !show.memo) return; // nothing to send
        /* Simkl Phase 4: saves go through the write queue
           (serialised, batched, rate-limit aware) instead of
           firing straight at the API. The promise resolves
           when this title's batched POST lands, so callers
           keep the same await-and-catch contract. */
        return new Promise((resolve, reject) => {
            this._simklEnqueueWrite({ clientId: clientId, token: token, show: show, resolve: resolve, reject: reject });
        });
    },

    /* Explicit unmark propagation: /sync/history only ADDS
       watched episodes, so lowering needs the remove endpoint
       with the exact episode range above the new progress.
       Goes through _simklFetch directly (not the write queue):
       a remove must not batch-merge with history adds for the
       same title, and callers await it before any status save. */
    async simklRemoveProgress(clientId, token, t, fromEp, toEp) {
        const ids = {};
        if (t.malId) ids.mal = t.malId;
        if (t.anilistId) ids.anilist = t.anilistId;
        const episodes = [];
        for (let i = Math.max(1, fromEp); i <= toEp; i++) episodes.push({ number: i });
        if (!episodes.length) return;
        const show = { title: t.title, ids, seasons: [{ number: 1, episodes }] };
        return this._simklFetch('/sync/history/remove', { clientId: clientId, token: token, method: 'POST', body: { shows: [show] } });
    },

    /* Simkl Phase 4: the write queue. Rapid marks used to
       fire a POST per title with no spacing, so Simkl could
       429 the burst; now saves collect for a short window
       into ONE history call (shows: [...]), POSTs stay
       >=1.1s apart, and limit responses get the spec's
       treatment instead of a bare failure. Tunables are
       fields so tests can run fast without touching the
       production defaults. */
    _simklPostGapMs: 1100,
    _simklBatchWindowMs: 100,
    _simklRetryMs: { rateLimit: 2000, rateLimit400: 2000, backoff: [1000, 2000, 4000] },
    _simklWriteStopMs: 15 * 60 * 1000,
    _simklCooldownUntil: 0,
    _simklWriteQueue: [],
    _simklWriteTimer: null,
    _simklLastPostAt: 0,
    _simklWriteStoppedUntil: 0,
    _simklSleep(ms) { return new Promise(r => setTimeout(r, ms)); },
    _simklClampLimitMs(retryAfter, fallbackMs) {
        const raw = retryAfter == null ? '' : String(retryAfter).trim();
        let ms = NaN;
        if (raw && /^\d+$/.test(raw)) ms = Number(raw) * 1000;
        else if (raw) {
            const dt = Date.parse(raw);
            if (!isNaN(dt)) ms = dt - Date.now();
        }
        if (!isFinite(ms) || ms <= 0) ms = fallbackMs;
        return Math.max(60 * 1000, Math.min(24 * 60 * 60 * 1000, ms));
    },
    _simklMatchNotFound(jobShow, notFoundShows) {
        if (!jobShow || !Array.isArray(notFoundShows) || !notFoundShows.length) return false;
        const jIds = jobShow.ids || {};
        const jTitle = String(jobShow.title || '').trim().toLowerCase();
        return notFoundShows.some(nf => {
            if (!nf || typeof nf !== 'object') return false;
            const nIds = nf.ids || {};
            if (jIds.mal != null && nIds.mal != null && String(jIds.mal) === String(nIds.mal)) return true;
            if (jIds.anilist != null && nIds.anilist != null && String(jIds.anilist) === String(nIds.anilist)) return true;
            if (jIds.simkl != null && nIds.simkl != null && String(jIds.simkl) === String(nIds.simkl)) return true;
            if (jTitle && nf.title && String(nf.title).trim().toLowerCase() === jTitle) return true;
            return false;
        });
    },
    _simklEnqueueWrite(job) {
        if (this._simklWriteStoppedUntil > Date.now()) {
            const mins = Math.ceil((this._simklWriteStoppedUntil - Date.now()) / 60000);
            const err = new Error('Simkl writes paused for ' + mins + ' more minute(s) — retry later');
            err.simkl = { status: 429, error: 'paused', pausedUntil: this._simklWriteStoppedUntil, retryAfter: String(Math.ceil((this._simklWriteStoppedUntil - Date.now()) / 1000)) };
            job.reject(err);
            return;
        }
        this._simklWriteQueue.push(job);
        if (!this._simklWriteTimer) this._simklWriteTimer = setTimeout(() => this._simklDrainWrites(), this._simklBatchWindowMs);
    },
    async _simklDrainWrites() {
        this._simklWriteTimer = null;
        if (!this._simklWriteQueue.length) return;
        const first = this._simklWriteQueue[0];
        const batch = [];
        const rest = [];
        this._simklWriteQueue.forEach(j => { if (j.clientId === first.clientId && j.token === first.token) batch.push(j); else rest.push(j); });
        this._simklWriteQueue = rest;
        if (rest.length && !this._simklWriteTimer) this._simklWriteTimer = setTimeout(() => this._simklDrainWrites(), this._simklBatchWindowMs);
        if (this._simklWriteStoppedUntil > Date.now()) {
            const mins = Math.ceil((this._simklWriteStoppedUntil - Date.now()) / 60000);
            const err = new Error('Simkl writes paused for ' + mins + ' more minute(s) — retry later');
            err.simkl = { status: 429, error: 'paused', pausedUntil: this._simklWriteStoppedUntil, retryAfter: String(Math.ceil((this._simklWriteStoppedUntil - Date.now()) / 1000)) };
            batch.forEach(j => j.reject(err));
            return;
        }
        const coolWait = Math.max(0, (this._simklCooldownUntil || 0) - Date.now());
        const gapWait = Math.max(this._simklPostGapMs - (Date.now() - this._simklLastPostAt), coolWait);
        if (gapWait > 0) await this._simklSleep(gapWait);
        const failAll = (err) => batch.forEach(j => j.reject(err));
        const historyErr = (s) => {
            const err = new Error('Simkl history update failed (' + s.status + ') - ' + (s.error || 'error') + ': ' + (s.message || ''));
            err.simkl = s;
            return err;
        };
        let attempt = 0;
        for (;;) {
            this._simklLastPostAt = Date.now();
            try {
                const res = await this._simklFetch('/sync/history', { clientId: first.clientId, token: first.token, method: 'POST', body: { shows: batch.map(j => j.show) } });
                // Simkl reports unresolved entries under not_found.shows even when sent under anime[].
                // Dequeue succeeded items and reject only the unmatched item(s).
                const nfShows = (res.data && res.data.not_found && Array.isArray(res.data.not_found.shows)) ? res.data.not_found.shows : [];
                if (nfShows.length) {
                    let matchedAny = false;
                    batch.forEach(j => {
                        if (this._simklMatchNotFound(j.show, nfShows)) {
                            matchedAny = true;
                            const nfErr = new Error('Simkl could not match this title');
                            nfErr.simkl = { status: 404, error: 'not_found', message: 'Title not found on Simkl' };
                            j.reject(nfErr);
                        } else {
                            j.resolve();
                        }
                    });
                    if (!matchedAny && batch.length === 1) {
                        const nfErr = new Error('Simkl could not match this title');
                        nfErr.simkl = { status: 404, error: 'not_found', message: 'Title not found on Simkl' };
                        batch[0].reject(nfErr);
                    }
                    return;
                }
                batch.forEach(j => j.resolve());
                return;
            } catch (e) {
                const s = e && e.simkl;
                if (s && s.status === 409 && (!s.error || s.error === 'already_watched' || /already.?watched/i.test(String(s.message || '')))) {
                    batch.forEach(j => j.resolve({ alreadyWatched: true }));
                    return;
                }
                if (s && s.status === 429 && s.error === 'rate_limit') {
                    // IGNORE Retry-After on Simkl rate_limit (contains daily reset timestamp).
                    if (attempt === 0) { await this._simklSleep(this._simklRetryMs.rateLimit); attempt++; continue; }
                    failAll(historyErr({ ...s, retryAfter: null })); return;
                }
                if (s && s.status === 429 && (s.error === 'user_limit_exceeded' || s.error === 'app_limit_exceeded')) {
                    const pauseMs = this._simklClampLimitMs(s.retryAfter, this._simklWriteStopMs);
                    this._simklWriteStoppedUntil = Date.now() + pauseMs;
                    const err = new Error('Simkl rate limit (' + s.error + ') — paused for ' + Math.ceil(pauseMs / 60000) + 'm');
                    err.simkl = { ...s, pausedUntil: this._simklWriteStoppedUntil, pauseMs };
                    failAll(err); return;
                }
                if (s && s.status === 400 && s.error === 'RATE_LIMIT') {
                    if (attempt === 0) { await this._simklSleep(this._simklRetryMs.rateLimit400); attempt++; continue; }
                    failAll(historyErr(s)); return;
                }
                if (s && s.status === 412) {
                    const pauseMs = this._simklClampLimitMs(s.retryAfter, this._simklWriteStopMs);
                    this._simklWriteStoppedUntil = Date.now() + pauseMs;
                    const err = new Error('Simkl paused (' + (s.error || 'client_id_failed') + ', HTTP 412) for ' + Math.ceil(pauseMs / 60000) + 'm');
                    err.simkl = { ...s, pausedUntil: this._simklWriteStoppedUntil, pauseMs };
                    failAll(err); return;
                }
                if (s && s.status >= 500) {
                    if (attempt < 3) { await this._simklSleep(this._simklRetryMs.backoff[attempt] || 1000); attempt++; continue; }
                    failAll(historyErr(s)); return;
                }
                failAll(s ? historyErr(s) : e); return;
            }
        }
    },

    /* MAL: parse an api.myanimelist.net v2 animelist response
       into the unified list shape. Fallback-first like simklLists:
       cached titles + MAL's own main_picture render immediately
       (flagged needsHydration when unhydrated); the full AniList
       hydration runs in the background and reports via onDone. */
    async malParseListJson(rawItems, onDone) {
        const statusMap = { watching: 'CURRENT', completed: 'COMPLETED', on_hold: 'PAUSED', dropped: 'DROPPED', plan_to_watch: 'PLANNING' };
        const malIds = (rawItems || []).map(x => (x.node && x.node.id) || x.mal_id).filter(Boolean);
        const cached = await AniList.byMalIdsCached(malIds);
        const out = {};
        (rawItems || []).forEach(x => {
            const node = x.node || x;
            const ls = x.list_status || x;
            const malId = node.id || node.mal_id;
            if (!malId) return;
            const rawStatus = String(ls.status || 'watching').toLowerCase().replace(/\s+/g, '_');
            const st = statusMap[rawStatus] || 'CURRENT';
            const media = cached[malId] || Object.assign({
                id: 'mal_' + malId,
                anilistId: null,
                malId: malId,
                title: node.title || 'Unknown title',
                year: (node.start_season && node.start_season.year) || node.year || '—',
                score: node.mean ? Number(node.mean).toFixed(1) : '—',
                scorePct: node.mean ? Math.round(node.mean * 10) : null,
                eps: node.num_episodes || node.episodes || 0,
                type: 'TV',
                poster: (node.main_picture && (node.main_picture.large || node.main_picture.medium)) || '',
                cover: '', synopsis: '', genres: [],
                hue: (malId * 47) % 360
            }, { needsHydration: true });
            const updatedTs = ls.updated_at ? Math.floor(new Date(ls.updated_at).getTime() / 1000) : 0;
            const finishTs = ls.finish_date ? Math.floor(new Date(ls.finish_date).getTime() / 1000) || 0 : 0;
            const entry = {
                entryId: malId,
                status: st,
                progress: ls.num_episodes_watched || ls.episodes_watched || 0,
                score: ls.score || 0,
                updatedAt: updatedTs,
                createdAt: updatedTs,
                completedAt: finishTs || (st === 'COMPLETED' ? updatedTs : 0),
                startedAt: 0,
                media
            };
            if (!out[st]) out[st] = { name: st, entries: [] };
            out[st].entries.push(entry);
        });
        if (typeof onDone === 'function' && malIds.length) {
            AniList.byMalIds(malIds).then(
                r => { try { onDone(r.byMal, r.pending); } catch (e) {} },
                () => { try { onDone({}, malIds); } catch (e) {} }
            );
        }
        return out;
    }
};
