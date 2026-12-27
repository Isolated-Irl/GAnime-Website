// App feature module — loaded in index.html order.
Object.assign(App, {
    /* ---------- Calendar: day strip + week navigation + row list ---------- */
    calPool: null,        // live entries grouped by LOCAL DATE (YYYY-MM-DD); null = no data yet (skeletons)
    calLoading: false,      // a calendar fetch is in flight (prevents dupes)
    _calPoolAt: 0,          // when the shown pool was fetched / cached (drives the 30min rule mid-session)
    _calPoolWeek: '',       // Monday date-key of the week the pool covers (pools are per-week now)
    _calStale: false,       // cached pool older than 30min — show it, refresh behind it
    calFailed: false,       // last calendar fetch failed — tab visits retry, footer offers Retry
    calWeekOffset: 0,     // 0 = this week, -1 = last week, +1 = next week…
    calSelectedIdx: null, // 0 = Monday … 6 = Sunday (defaults to today)
    _calWeekCache: {},    // week -> {fetchedAt, ttl, data:{week,pool}} (RAM SWR)
    _calSeq: 0,           // sequence guard: only latest week fetch may paint/persist
    _calLoadingSeq: 0,
    _calLoadingWeek: '',
    _calFailedAt: 0,      // last calendar fetch failure (cooldown anchor)
    _calCooldownUntil: 0, // no auto-retry before this (60s min, honours 429 reset)
    _calPartial: false,   // shown week truncated at page cap
    _calFilter: null,     // all|upcoming|aired (per-profile persisted)
    _calTickTimer: null,  // 1-min countdown tick, calendar-visible only
    _calManualDay: false, // user picked a day (midnight rollover guard)
    _calSeenDay: '',      // last local date-key renderCalendar saw

    /* Local-date key (YYYY-MM-DD) for calendar pools. Local,
       not UTC: an episode airing Monday night IST must not
       land on Sunday via toISOString. */
    _calDateKey(date) {
        return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    },

    /* Calendar rebuild (2026-10-28): pools belong to ONE shown
       week — the Monday date-key of the week (offset weeks
       included). A pool from another week is never rendered. */
    _calWeekMonday() {
        const now = new Date();
        const monday = new Date(now);
        monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + this.calWeekOffset * 7);
        monday.setHours(0, 0, 0, 0);
        return monday;
    },

    /* Freshness windows (Test app parity): past weeks barely
       change, current week moves fast. */
    _calendarTtlMs(monday) {
        const m = monday || this._calWeekMonday();
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const thisMonday = new Date(today);
        thisMonday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        if (m.getTime() < thisMonday.getTime()) return 24 * 60 * 60 * 1000;
        if (m.getTime() > thisMonday.getTime()) return 15 * 60 * 1000;
        return 10 * 60 * 1000;
    },
    _calCooldownActive(now) { return (now || Date.now()) < (this._calCooldownUntil || 0); },
    /* Status derived from epoch at render — never baked strings. */
    _calEntryStatus(e, nowMs) {
        const at = e && Number(e.airingAt) ? Number(e.airingAt) * 1000 : null;
        if (!at) return { kind: 'unknown', label: '' };
        const diff = at - (nowMs || Date.now());
        if (diff > 0) {
            const mins = Math.round(diff / 60000);
            const label = mins < 60 ? 'In ' + Math.max(1, mins) + 'm'
                : mins < 1440 ? 'In ' + Math.floor(mins / 60) + 'h' + (mins % 60 ? ' ' + (mins % 60) + 'm' : '')
                : 'In ' + Math.floor(mins / 1440) + 'd' + (Math.floor((mins % 1440) / 60) ? ' ' + Math.floor((mins % 1440) / 60) + 'h' : '');
            return { kind: 'upcoming', label };
        }
        if (diff >= -30 * 60 * 1000) return { kind: 'airing', label: 'Airing now' };
        return { kind: 'aired', label: 'Aired' };
    },
    _calFilterValue() {
        if (this._calFilter) return this._calFilter;
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            const v = localStorage.getItem('ganime_cal_filter_' + pid);
            this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        } catch (e) { this._calFilter = 'all'; }
        return this._calFilter;
    },
    calSetFilter(v) {
        this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            localStorage.setItem('ganime_cal_filter_' + pid, this._calFilter);
        } catch (e) {}
        this.renderCalendar();
    },
    _calStartTick() {
        if (this._calTickTimer) return;
        this._calTickTimer = setInterval(() => {
            if (this.currentScreen !== 'screen-calendar') { this._calStopTick(); return; }
            this.renderCalendar();
        }, 60000);
    },
    _calStopTick() {
        if (this._calTickTimer) { clearInterval(this._calTickTimer); this._calTickTimer = null; }
    },

    _normalizeCalendarSnapshot(saved, week) {
        if (!saved || typeof saved !== 'object') return null;
        const env = this._unwrapCacheEnvelope(saved, Number(saved.at) || 0, this._calendarTtlMs());
        const data = env && env.data;
        if (!data || data.week !== week || !data.pool || typeof data.pool !== 'object' || Array.isArray(data.pool)) return null;
        /* v3 pools carry airingAt epochs. Older baked-string
           pools still render (sub fallback) but are forced stale
           so they rebuild with epochs behind the UI. */
        const baked = data.v !== 3;
        return { fetchedAt: baked ? 0 : (env.fetchedAt || 0), ttl: baked ? 0 : (env.ttl || this._calendarTtlMs()),
            data: { week, pool: data.pool, partial: !!data.partial }, legacy: !!env.legacy || baked };
    },

    _readCalendarSnapshot(week) {
        const ram = this._normalizeCalendarSnapshot(this._calWeekCache[week], week);
        if (ram) return ram;
        try {
            const snapshots = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
            let saved = snapshots && typeof snapshots === 'object' ? snapshots[week] : null;
            if (!saved) saved = JSON.parse(localStorage.getItem('ganime_cal_pool_v2') || 'null');
            const snap = this._normalizeCalendarSnapshot(saved, week);
            if (!snap) return null;
            this._calWeekCache[week] = this._cacheEnvelope(snap.data, snap.ttl, snap.fetchedAt);
            /* Legacy entries keep their original timestamp (or 0 =
               stale) and are healed into the envelope shape; they
               are shown instantly, then refreshed behind the UI. */
            if (snap.legacy) this._persistCalendarSnapshot(week, snap.data.pool, snap.fetchedAt, snap.ttl);
            return snap;
        } catch (e) { return null; }
    },

    _persistCalendarSnapshot(week, pool, fetchedAt, ttl, partial) {
        const envelope = this._cacheEnvelope({ week, pool, v: 3, partial: !!partial }, ttl || this._calendarTtlMs(), fetchedAt);
        this._calWeekCache[week] = envelope;
        let weeks = {};
        try {
            const parsed = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) weeks = parsed;
        } catch (e) {}
        weeks[week] = envelope;
        const entries = Object.entries(weeks).map(([key, value]) => {
            const snap = this._normalizeCalendarSnapshot(value, key);
            return snap ? [key, this._cacheEnvelope(Object.assign({ v: 3 }, snap.data), snap.ttl, snap.fetchedAt)] : null;
        }).filter(Boolean).sort((a, b) => (b[1].fetchedAt || 0) - (a[1].fetchedAt || 0));
        let kept = entries.slice(0, 5);
        const encode = list => JSON.stringify(Object.fromEntries(list));
        while (kept.length > 1 && encode(kept).length > 768 * 1024) kept.pop();
        this._storageSetWithEviction(localStorage, 'ganime_calendar_weeks', () => encode(kept), () => {
            try { localStorage.removeItem('ganime_cal_pool_v2'); } catch (e) {}
            kept = kept.slice(0, Math.max(1, Math.ceil(kept.length / 2)));
        });
        const keepKeys = new Set(kept.map(([key]) => key));
        Object.keys(this._calWeekCache).forEach(key => { if (!keepKeys.has(key) && key !== week) delete this._calWeekCache[key]; });
    },

    renderCalendar() {
        const root = document.getElementById('calendarRoot');
        if (!root) return;
        const now = new Date();
        /* Midnight rollover: tab left open overnight re-selects
           today unless the user manually picked a day today. */
        const todayKey = this._calDateKey(now);
        if (this._calSeenDay && this._calSeenDay !== todayKey) {
            this._calManualDay = false;
            if (this.calWeekOffset === 0) this.calSelectedIdx = (now.getDay() + 6) % 7;
        }
        this._calSeenDay = todayKey;
        if (this.calSelectedIdx === null) this.calSelectedIdx = (now.getDay() + 6) % 7;
        if (this.currentScreen === 'screen-calendar') this._calStartTick();
        const monday = this._calWeekMonday();
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const rangeLabel = monday.toLocaleString('en-US', { month: 'short', day: 'numeric' }) + ' – ' +
            sunday.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        /* Calendar fix (2026-10-28): pools are keyed by DATE,
           not weekday — weekday buckets showed the same titles
           on every week (next week = this week's shows) and the
           strip counts never changed across weeks. An old
           weekday-keyed pool is discarded, not rendered. */
        const week = this._calDateKey(monday);
        if (this._calPoolWeek !== week) this.calPool = null;
        if (!this.calPool) {
            const saved = this._readCalendarSnapshot(week);
            if (saved) {
                this.calPool = saved.data.pool;
                this._calPoolWeek = week;
                this._calPoolAt = saved.fetchedAt || 0;
                this._calPartial = !!saved.data.partial;
                this._calStale = !this._calPoolAt || Date.now() - this._calPoolAt > (saved.ttl || this._calendarTtlMs(monday));
            }
        }
        /* Calendar fix (2026-10-28): staleness is re-checked on
           every render, not just at cache-load time. Before,
           a pool loaded fresh stayed "fresh" for the whole
           session no matter how old it got, and a failed
           background refresh cleared the flag up front — so
           after one failure the calendar never tried AniList
           again. Now a >30min pool re-arms _calStale here,
           and only a successful fetch clears it. */
        if (this.calPool && (!this._calPoolAt || Date.now() - this._calPoolAt > this._calendarTtlMs(monday))) this._calStale = true;
        const pool = this.calPool || {};
        const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

        const strip = dayNames.map((name, i) => {
            const date = new Date(monday);
            date.setDate(monday.getDate() + i);
            const count = (pool[this._calDateKey(date)] || []).length;
            const isToday = date.toDateString() === now.toDateString();
            return `
                <button class="cal2-day ${i === this.calSelectedIdx ? 'selected' : ''} ${isToday ? 'is-today' : ''}" onclick="App.calSelect(${i})">
                    <span class="cal2-day-name">${name}</span>
                    <span class="cal2-day-date">${date.getDate()}</span>
                    <span class="cal2-day-count">${!this.calPool ? '-' : (count ? count + (count === 1 ? ' show' : ' shows') : '—')}</span>
                </button>`;
        }).join('');

        const selectedDate = new Date(monday);
        selectedDate.setDate(monday.getDate() + this.calSelectedIdx);
        const calFilter = this._calFilterValue();
        const nowMs = Date.now();
        const entries = (pool[this._calDateKey(selectedDate)] || []).slice()
            .sort((a, b) => (Number(a.airingAt) || 0) - (Number(b.airingAt) || 0) || (a.minutes || 0) - (b.minutes || 0))
            .filter(e => {
                if (calFilter === 'all') return true;
                const kind = this._calEntryStatus(e, nowMs).kind;
                return calFilter === 'upcoming' ? (kind === 'upcoming' || kind === 'airing') : kind === 'aired';
            });
        /* Layout Phase 3: no fake titles, ever. No pool + no
           failure = still loading -> skeletons. No pool +
           failure = no rows (the footer carries the error +
           Retry). A pool with an empty day = the honest
           "No releases" line. */
        const skelRow = `<div class="cal2-row cal2-skel"><div class="cal2-thumb"></div><div class="cal2-info"><div class="skl-line w70"></div><div class="skl-line w40"></div></div></div>`;
        let rows;
        if (!this.calPool && !this.calFailed) {
            rows = skelRow + skelRow + skelRow + skelRow;
        } else if (entries.length) {
            rows = entries.map(e => { const st = this._calEntryStatus(e, nowMs);
                const sub = e.airingAt ? ((e.episode ? 'EP ' + e.episode + ' · ' : 'Next EP · ') + new Date(e.airingAt * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) : (e.sub || '');
                return `
            <div class="cal2-row ${st.kind === 'aired' ? 'cal2-aired' : ''}" ${e.id ? `onclick="App.openDetails('${this._sid(e.id)}')"` : ''}>
                <div class="cal2-thumb" ${e.id ? `onmouseenter="App.hoverIn(this,'${this._sid(e.id)}')" onmouseleave="App.hoverOut()"` : ''}
                    style="background:linear-gradient(150deg, hsl(${e.hue} 65% 42%), hsl(${e.hue + 40} 70% 26%))">${this._safeImgUrl(e.poster) ? `<img class="cal-poster-img" src="${this._safeImgUrl(e.poster)}" alt="" loading="lazy">` : `<span>${this.esc(String(e.name||'?').charAt(0))}</span>`}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(e.name)}</div>
                    <div class="cal2-sub">${this.esc(sub)}</div>
                </div>
                ${st.label ? `<span class="cal2-pill cal2-pill-${st.kind}">${this.esc(st.label)}</span>` : ''}
                <span class="cal2-chevron">›</span>
            </div>`; }).join('');
        } else if (!this.calPool) {
            rows = '';
        } else {
            rows = '<div class="cal-none">' + (calFilter === 'all' ? 'No releases this day in the current data.' : 'No ' + calFilter + ' releases this day.') + '</div>';
        }

        root.innerHTML = `
            <div class="panel-title">Anime Release Calendar</div>
            <div class="cal2-nav">
                <button class="cal2-arrow" onclick="App.calNav(-1)">‹</button>
                <div class="cal2-range">${rangeLabel}${this.calWeekOffset === 0 ? ' · This week' : ''}</div>
                <button class="cal2-arrow" onclick="App.calNav(1)">›</button>
                ${selectedDate.toDateString() !== now.toDateString() ? '<button class="btn-mini" onclick="App.calToday()">Today</button>' : ''}
                <button class="btn-mini cal2-refresh" onclick="App.refreshCalendar()" title="Refresh schedule">↻</button>
            </div>
            <div class="cal2-strip">${strip}</div>
            <div class="cal2-filters">${['all', 'upcoming', 'aired'].map(f => `<button class="cal2-filter ${calFilter === f ? 'active' : ''}" onclick="App.calSetFilter('${f}')">${f === 'all' ? 'All' : f === 'upcoming' ? 'Upcoming' : 'Aired'}</button>`).join('')}</div>
            <div class="section-label" style="margin-top:18px">${selectedDate.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}${this.calPool ? ' · ANILIST' + (this._calPartial ? ' (PARTIAL)' : '') + (this._calPoolAt ? ' · UPDATED ' + (Math.max(0, Math.round((Date.now() - this._calPoolAt) / 60000)) < 1 ? 'JUST NOW' : Math.round((Date.now() - this._calPoolAt) / 60000) + 'M AGO') : ' · SAVED SCHEDULE') : ''}</div>
            <div class="cal2-rows">${rows}</div>
            ${this.calPool
                ? ''
                : (this.calFailed
                    ? `<p class="text-secondary" style="margin-top:14px">Couldn't load the live schedule - AniList may be rate-limiting.</p>
                       <button class="btn-primary" style="max-width:220px; margin-top:6px" onclick="App.retryCalendar()">↻ Retry Live Calendar</button>`
                    : '')}`;
        if ((!this.calPool || this._calStale) && !this.calLoading && !this._calCooldownActive()) {
            this.loadLiveCalendar();
        }
    },

    calNav(dir) {
        this.calWeekOffset += dir;
        this._calSeq++;
        this.calLoading = false;
        /* Cooldown survives navigation: week-hopping during a
           429 must not hammer AniList. Explicit Retry bypasses. */
        this.renderCalendar();
    },

    calSelect(idx) {
        this.calSelectedIdx = idx;
        this._calManualDay = true;
        this.renderCalendar();
    },

    calToday() {
        this.calWeekOffset = 0;
        this.calSelectedIdx = (new Date().getDay() + 6) % 7;
        this._calManualDay = false;
        this._calSeq++;
        this.calLoading = false;
        this.renderCalendar();
    },

    retryCalendar() {
        this.calFailed = false;
        this._calCooldownUntil = 0;
        this._calSeq++;
        this.calLoading = false;
        this._calStale = true;
        this.renderCalendar();
        if (!this.calLoading) this.loadLiveCalendar(true);
    },

    refreshCalendar() {
        this._calCooldownUntil = 0;
        this._calStale = true;
        this.loadLiveCalendar(true);
    },

    async loadLiveCalendar(force) {
        if (!force && this._calCooldownActive()) return;
        const monday = this._calWeekMonday();
        const week = this._calDateKey(monday);
        if (this.calLoading && this._calLoadingWeek === week) return;
        const seq = ++this._calSeq;
        this._calLoadingSeq = seq;
        this._calLoadingWeek = week;
        this.calLoading = true;
        try {
            /* Rebuild (2026-10-28): fetch the SHOWN week's actual
               schedule (every episode airing that week), not the
               top-50 popular list — the old source is why whole
               days like Nov 4 came up empty. Window is local
               Monday 00:00 to next Monday 00:00, as unix seconds. */
            const startSec = Math.floor(monday.getTime() / 1000);
            const followingMonday = new Date(monday);
            followingMonday.setDate(monday.getDate() + 7);
            const endSec = followingMonday.getTime() / 1000;
            const result = await AniList.weekSchedules(startSec, endSec);
            const rows = (result && result.rows) || [];
            if (seq !== this._calSeq || week !== this._calDateKey(this._calWeekMonday())) return;
            /* Thin calendar seeds: fetchedAt 0 = stale, so Details
               enriches via ensureTitle; never downgrade a fresh
               rich title already cached. */
            this.cacheTitles(rows.map(r => r.media).filter(t => t && (!this.titleCache[t.id] || this._titleIsStale(this.titleCache[t.id]))), { fetchedAt: 0 });
            const grouped = {};
            rows.forEach(r => {
                const t = r.media;
                if (!t) return;
                const d = new Date(r.airingAt * 1000);
                const key = this._calDateKey(d);
                if (!grouped[key]) grouped[key] = [];
                grouped[key].push({
                    name: t.title, episode: r.episode || null,
                    airingAt: r.airingAt, scheduleId: r.scheduleId != null ? r.scheduleId : null,
                    hue: t.hue, poster: t.poster, id: t.id
                });
            });
            Object.values(grouped).forEach(list => list.sort((a, b) => a.airingAt - b.airingAt));
            /* Success counts even if nothing had a next episode:
               an empty (truthy) pool stops renderCalendar from
               refetching on every nav click. Only non-empty pools
               are persisted, so an empty one never blocks a fresh
               fetch next session; the v2 cache carries a
               timestamp for the 6h / 30min rules. */
            this.calPool = grouped;
            this.calFailed = false;
            this._calFailedAt = 0;
            this._calCooldownUntil = 0;
            this._calPartial = !!(result && result.partial);
            /* Calendar fix (2026-10-28): the stale flag clears
               ONLY here, on success. Clearing it up front meant
               a failed refresh left the pool looking fresh, so
               the calendar never retried AniList again. */
            this._calPoolAt = Date.now();
            this._calStale = false;
            this._calPoolWeek = week;
            if (Object.keys(grouped).length) this._persistCalendarSnapshot(week, grouped, this._calPoolAt, this._calendarTtlMs(monday), this._calPartial);
            else this._calWeekCache[week] = this._cacheEnvelope({ week, pool: grouped, v: 3, partial: this._calPartial }, this._calendarTtlMs(monday), this._calPoolAt);
            this.renderCalendar();
        } catch (e) {
            if (seq !== this._calSeq || week !== this._calDateKey(this._calWeekMonday())) return;
            /* No pool -> skeletons give way to the error text +
               Retry; a cached pool stays on screen untouched and
               the next tab visit retries automatically (the
               stale flag survives the failure, so the trigger
               in renderCalendar fires again). */
            this.calFailed = true;
            this._calFailedAt = Date.now();
            /* Cooldown: 60s minimum, honour AniList 429 reset. */
            const gwBlock = (typeof AniList !== 'undefined' && AniList._gw && AniList._gw.blockedUntil) || 0;
            this._calCooldownUntil = Math.max(Date.now() + 60000, gwBlock, (e && e.blockedUntil) || 0);
            this.renderCalendar();
        } finally {
            if (this._calLoadingSeq === seq) {
                this.calLoading = false;
                this._calLoadingWeek = '';
            }
            if (seq === this._calSeq && week !== this._calDateKey(this._calWeekMonday())) this.renderCalendar();
        }
    },

});
