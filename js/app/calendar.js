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
    _calTimezone(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'Local time';}catch(e){return 'Local time';}},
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
        if (diff >= -30 * 60 * 1000) return { kind: 'airing', label: 'Just aired' };
        return { kind: 'aired', label: 'Aired' };
    },
    _calFilterValue() {
        const profile=Storage.getActiveProfileId();
        if(this._calFilter&&this._calFilterProfile===profile)return this._calFilter;
        this._calFilterProfile=profile;
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            const v = localStorage.getItem('ganime_cal_filter_' + pid);
            this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        } catch (e) { this._calFilter = 'all'; }
        return this._calFilter;
    },
    calSetFilter(v) {
        this._calFilterProfile=Storage.getActiveProfileId();
        this._calFilter = ['all', 'upcoming', 'aired'].includes(v) ? v : 'all';
        try {
            const pid = (typeof Storage !== 'undefined' && Storage.getActiveProfileId) ? Storage.getActiveProfileId() : 'guest';
            localStorage.setItem('ganime_cal_filter_' + pid, this._calFilter);
        } catch (e) {}
        this.renderCalendar();
    },
    _calMatches(filter,kind) {
        return filter==='all'||(filter==='upcoming'?kind==='upcoming':kind==='aired'||kind==='airing');
    },
    _calCounts(entries,nowMs) {
        const out={all:entries.length,upcoming:0,aired:0};
        for(const e of entries){const kind=this._calEntryStatus(e,nowMs).kind;if(kind==='upcoming')out.upcoming++;else if(kind==='aired'||kind==='airing')out.aired++;}
        return out;
    },
    _calApplyVisible(root) {
        const filter=this._calFilterValue(), counts={all:0,upcoming:0,aired:0};
        root.querySelectorAll('[data-cal-entry]').forEach(row=>{
            const kind=row.dataset.calKind;
            counts.all++;if(kind==='upcoming')counts.upcoming++;else if(kind==='aired'||kind==='airing')counts.aired++;
            row.hidden=!this._calMatches(filter,kind);
        });
        root.querySelectorAll('.mh-cal-time-group').forEach(group=>{group.hidden=!group.querySelector('[data-cal-entry]:not([hidden])');});
        root.querySelectorAll('[data-cal-filter]').forEach(btn=>{
            const span=btn.querySelector('.mh-cal-filter-count');if(span&&this.calPool)span.textContent=String(counts[btn.dataset.calFilter]||0);
        });
        const empty=root.querySelector('.mh-cal-filter-empty');if(empty)empty.hidden=counts[filter]>0;
    },
    _calTickUpdate() {
        const root=document.getElementById('calendarRoot');if(!root)return;
        const now=new Date(),todayKey=this._calDateKey(now);
        if(this._calSeenDay&&this._calSeenDay!==todayKey){this.renderCalendar();return;}
        root.querySelectorAll('[data-cal-entry][data-airing-at]').forEach(row=>{
            const airingAt=Number(row.dataset.airingAt);if(!airingAt)return;
            const st=this._calEntryStatus({airingAt},now.getTime());
            row.dataset.calKind=st.kind;
            row.classList.toggle('cal2-aired',st.kind==='aired');
            const pill=row.querySelector('.cal2-pill');
            if(pill&&st.label){if(pill.textContent!==st.label)pill.textContent=st.label;pill.className='cal2-pill cal2-pill-'+st.kind;}
        });
        this._calApplyVisible(root);
    },
    openCalDatePicker(ev) {
        const anchor=ev?.currentTarget;if(!anchor)return;
        const selected=this._calWeekMonday();selected.setDate(selected.getDate()+(this.calSelectedIdx||0));
        this._calPickerSelected=this._calDateKey(selected);
        this._calPickerDate=new Date(selected.getFullYear(),selected.getMonth(),1);
        this.openPopover({anchor,id:'calDatePopover',ariaLabel:'Choose date',role:'dialog',className:'ga-cal-date-popover',contentHTML:this._calPickerHTML()});
    },
    _calPickerHTML() {
        const m=this._calPickerDate,y=m.getFullYear(),month=m.getMonth(),first=(new Date(y,month,1).getDay()+6)%7,days=new Date(y,month+1,0).getDate();
        const cells=Array.from({length:first},()=>'<span aria-hidden="true"></span>');
        for(let n=1;n<=days;n++){const key=this._calDateKey(new Date(y,month,n));cells.push('<button type="button" class="ga-cal-pick-day" aria-label="'+key+'" aria-pressed="'+(key===this._calPickerSelected)+'" data-date="'+key+'" onclick="App.closePopover(false);App.calJumpDate(this.dataset.date)">'+n+'</button>');}
        return '<div class="ga-cal-picker"><div class="ga-cal-picker-head"><button type="button" aria-label="Previous month" onclick="App.calPickerMove(-1)">‹</button><strong>'+this.esc(m.toLocaleDateString('en-US',{month:'long',year:'numeric'}))+'</strong><button type="button" aria-label="Next month" onclick="App.calPickerMove(1)">›</button></div><div class="ga-cal-picker-grid">'+['M','T','W','T','F','S','S'].map(v=>'<span class="ga-cal-weekday">'+v+'</span>').join('')+cells.join('')+'</div><button type="button" class="ga-cal-pick-today" onclick="App.closePopover(false);App.calToday()">Today</button></div>';
    },
    calPickerMove(delta) {
        if(!this._calPickerDate||this._activePopover?.id!=='calDatePopover')return;
        this._calPickerDate=new Date(this._calPickerDate.getFullYear(),this._calPickerDate.getMonth()+delta,1);
        const state=this._activePopover;state.el.querySelector('.ui-popover-body').innerHTML=this._calPickerHTML();state.reposition?.();
    },
    _calStartTick() {
        if (this._calTickTimer) return;
        this._calTickTimer = setInterval(() => {
            if (this.currentScreen !== 'screen-calendar') { this._calStopTick(); return; }
            this._calTickUpdate();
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
        if(data.v!==4||data.tz!==this._calTimezone())return null;
        const baked = false;
        return { fetchedAt: baked ? 0 : (env.fetchedAt || 0), ttl: baked ? 0 : (env.ttl || this._calendarTtlMs()),
            data: { week, pool: data.pool, v:4,tz:data.tz,partial: !!data.partial }, legacy: !!env.legacy || baked };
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
        const envelope = this._cacheEnvelope({ week, pool, v: 4,tz:this._calTimezone(),partial: !!partial }, ttl || this._calendarTtlMs(), fetchedAt);
        this._calWeekCache[week] = envelope;
        let weeks = {};
        try {
            const parsed = JSON.parse(localStorage.getItem('ganime_calendar_weeks') || '{}');
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) weeks = parsed;
        } catch (e) {}
        weeks[week] = envelope;
        const entries = Object.entries(weeks).map(([key, value]) => {
            const snap = this._normalizeCalendarSnapshot(value, key);
            return snap ? [key, this._cacheEnvelope(snap.data, snap.ttl, snap.fetchedAt)] : null;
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

    _calGroupTimes(entries){
        const groups=new Map();
        for(const e of entries){
            const at=Number(e.airingAt);
            if(!Number.isFinite(at)||at<=0)continue;
            const key=Math.floor(at/60);
            if(!groups.has(key))groups.set(key,[]);
            groups.get(key).push(e);
        }
        return [...groups.entries()].sort((a,b)=>a[0]-b[0]);
    },
    calJumpDate(value){
        const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
        if(!m)return;
        const date=new Date(+m[1],+m[2]-1,+m[3],12);
        if(this._calDateKey(date)!==value)return;
        const now=new Date(),mon=new Date(now.getFullYear(),now.getMonth(),now.getDate()-((now.getDay()+6)%7),12);
        const idx=(date.getDay()+6)%7;
        const target=new Date(date.getFullYear(),date.getMonth(),date.getDate()-idx,12);
        const utc=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
        const offset=Math.round((utc(target)-utc(mon))/604800000);
        if(!Number.isFinite(offset))return;
        if(offset!==this.calWeekOffset){this._calSeq++;this.calLoading=false;}
        this.calWeekOffset=offset;this.calSelectedIdx=idx;this._calManualDay=true;this.renderCalendar();
    },
    renderCalendar() {
        const root = document.getElementById('calendarRoot');
        if (!root) return;
        const now = new Date(),zone=this._calTimezone();
        if(this._calZone&&this._calZone!==zone){this._calSeq++;this.calLoading=false;this._calPoolWeek='';this._calWeekCache={};}
        this._calZone=zone;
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
        if(this._calPoolWeek!==week){this.calPool=null;this._calPoolWeek=week;this._calPoolAt=0;this._calPartial=false;this._calStale=false;this.calFailed=false;}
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
                <button class="cal2-day ${i === this.calSelectedIdx ? 'selected' : ''} ${isToday ? 'is-today' : ''}" aria-pressed="${i===this.calSelectedIdx}" onclick="App.calSelect(${i})">
                    <span class="cal2-day-name">${name}</span>
                    <span class="cal2-day-date">${date.getDate()}</span>
                </button>`;
        }).join('');

        const selectedDate = new Date(monday);
        selectedDate.setDate(monday.getDate() + this.calSelectedIdx);
        const calFilter = this._calFilterValue();
        const nowMs = Date.now();
        const entries = (pool[this._calDateKey(selectedDate)] || []).slice()
            .sort((a,b)=>(Number(a.airingAt)||0)-(Number(b.airingAt)||0)||(a.minutes||0)-(b.minutes||0));
        const counts=this._calCounts(entries,nowMs);
        /* Layout Phase 3: no fake titles, ever. No pool + no
           failure = still loading -> skeletons. No pool +
           failure = no rows (the footer carries the error +
           Retry). A pool with an empty day = the honest
           "No releases" line. */
        const skelRow = `<div class="cal2-row cal2-skel"><div class="cal2-thumb"></div><div class="cal2-info"><div class="skl-line w70"></div><div class="skl-line w40"></div></div></div>`;
        let rows;
        if (!this.calPool && !this.calFailed && !this._calCooldownActive()) {
            rows = skelRow + skelRow + skelRow + skelRow;
        } else if (entries.length) {
            const card=e=>{ const st = this._calEntryStatus(e, nowMs);
                const sub = e.episode ? 'Episode '+e.episode : 'Episode not specified';
                return `
            <div class="cal2-row ${st.kind === 'aired' ? 'cal2-aired' : ''}" data-cal-entry data-cal-kind="${st.kind}" ${this._calMatches(calFilter,st.kind)?'':'hidden'} ${e.airingAt ? `data-airing-at="${Number(e.airingAt)}"` : ''} ${e.id ? `role="button" tabindex="0" onclick="App.openDetails('${this._sid(e.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.openDetails('${this._sid(e.id)}')}"` : ''}>
                <div class="cal2-thumb" ${e.id ? `onmouseenter="App.hoverIn(this,'${this._sid(e.id)}')" onmouseleave="App.hoverOut()"` : ''}
                    style="background:linear-gradient(150deg, hsl(${e.hue} 65% 42%), hsl(${e.hue + 40} 70% 26%))">${this._safeImgUrl(e.poster) ? `<img class="cal-poster-img" src="${this._safeImgUrl(e.poster)}" alt="" loading="lazy" decoding="async">` : `<span>${this.esc(String(e.name||'?').charAt(0))}</span>`}</div>
                <div class="cal2-info">
                    <div class="cal2-title">${this.esc(e.name)}</div>
                    <div class="cal2-sub">${this.esc(sub)}</div>
                </div>
                ${st.label ? `<span class="cal2-pill cal2-pill-${st.kind}">${this.esc(st.label)}</span>` : ''}
                <span class="cal2-chevron">›</span>
            </div>`; };
            rows=this._calGroupTimes(entries).map(([minute,items])=>{const time=new Date(minute*60000);const parts=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(time);const period=parts.find(p=>p.type==='dayPeriod')?.value||'';const clock=parts.filter(p=>p.type!=='dayPeriod').map(p=>p.value).join('').trim();return `<section class="mh-cal-time-group"><div class="mh-cal-time"><strong>${this.esc(clock)}</strong><small>${this.esc(period)}</small></div><div class="mh-cal-time-cards">${items.map(card).join('')}</div></section>`;}).join('');
        } else if (!this.calPool) {
            rows = '';
        } else {
            rows = '<div class="mh-cal-empty"><strong>'+ (this._calPartial?'No matching releases in partial data':calFilter==='all'?'No scheduled releases':'No '+calFilter+' releases')+'</strong><p>Try another day. AniList schedules may change.</p></div>';
        }

        const isTodaySelected=this._calDateKey(selectedDate)===todayKey;
        const agendaKey=this._calDateKey(selectedDate)+"|"+calFilter;
        const prevAgenda=root.querySelector?.(".mh-cal-agenda");
        const agendaScroll=this._calAgendaKey===agendaKey?(prevAgenda?.scrollTop||0):0;
        this._calAgendaKey=agendaKey;
        const busy=this.calLoading||this._calCooldownActive();
        const notice=this.calFailed?'Refresh failed · '+(this.calPool?'Showing saved schedule':'Schedule unavailable'):this.calLoading?'Refreshing…':this._calPartial?'Partial schedule':this._calStale?'Saved schedule':this.calPool?'AniList schedule':'Loading schedule';
        root.innerHTML = `
        <div class="mh-cal-heading"><h1>Calendar</h1><div class="mh-cal-mobile-date"><button type="button" class="mh-cal-date-trigger" aria-label="Jump to date" aria-haspopup="dialog" aria-expanded="false" onclick="App.openCalDatePicker(event)">${selectedDate.toLocaleDateString('en-GB',{day:'numeric',month:'short'})} ▾</button></div><button class="mh-cal-action" aria-label="Refresh schedule" ${busy?'disabled':''} onclick="App.refreshCalendar()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 7v5h-5M20 12a8 8 0 1 0-2 5"/></svg></button></div>
        <div class="mh-cal-layout"><aside class="mh-cal-sidebar"><div class="mh-cal-nav"><button class="mh-cal-action" aria-label="Previous week" onclick="App.calNav(-1)">‹</button><div class="mh-cal-range"><strong>${rangeLabel}</strong><small>${this.calWeekOffset===0?'This week':this.calWeekOffset===-1?'Last week':this.calWeekOffset===1?'Next week':'Weekly schedule'}</small></div><button class="mh-cal-action" aria-label="Next week" onclick="App.calNav(1)">›</button></div>
        <div class="cal2-strip">${strip}</div><div class="mh-cal-date-tools"><button type="button" class="mh-cal-date-trigger" aria-haspopup="dialog" aria-expanded="false" onclick="App.openCalDatePicker(event)">Jump to date · ${selectedDate.toLocaleDateString('en-GB',{day:'numeric',month:'short'})} ▾</button></div>${isTodaySelected?'':'<div class="mh-cal-today-row"><button class="mh-cal-today" onclick="App.calToday()">Today</button></div>'}
        <div class="mh-cal-tools"><div class="cal2-filters">${['all','upcoming','aired'].map(f=>`<button data-cal-filter="${f}" aria-pressed="${calFilter===f}" class="cal2-filter ${calFilter===f?'active':''}" onclick="App.calSetFilter('${f}')"><span>${f==='all'?'All':f==='upcoming'?'Upcoming':'Aired'}</span><span class="mh-cal-filter-count">${this.calPool?counts[f]:'–'}</span></button>`).join('')}</div></div></aside><section class="mh-cal-agenda" aria-label="Daily release agenda">
        <div class="mh-cal-day-heading"><h2>${this._calDateKey(selectedDate)===todayKey?'Today · ':''}${selectedDate.toLocaleString('en-US',{weekday:'long',month:'short',day:'numeric'})}</h2></div>
        <div class="mh-cal-notice" role="status">${this.esc(notice)}${this._calPartial&&notice!=='Partial schedule'?' · Partial schedule':''}${this._calCooldownActive()?' · Retry shortly':''}</div>
        <div class="cal2-rows">${rows}</div>${this.calPool&&entries.length?`<div class="mh-cal-empty mh-cal-filter-empty" ${counts[calFilter]?'hidden':''}><strong>No matching releases</strong><p>Try another filter or date.</p></div>`:''}
        ${!this.calPool&&(this.calFailed||this._calCooldownActive())?'<div class="mh-cal-empty"><strong>Schedule unavailable</strong><p>Unable to load AniList schedule.</p><button class="mh-cal-today" '+(busy?'disabled':'')+' onclick="App.retryCalendar()">Retry</button></div>':''}</section></div>`;
        const agenda=root.querySelector?.('.mh-cal-agenda');
        if(agenda&&agendaScroll)agenda.scrollTop=agendaScroll;
        this._calApplyVisible(root);

        if (this.currentScreen==='screen-calendar'&&(!this.calPool || this._calStale) && !this.calLoading && !this._calCooldownActive()) {
            this.loadLiveCalendar();
        }
    },

    calNav(dir) {
        if(dir!==1&&dir!==-1)return;
        this.calWeekOffset += dir;
        this._calSeq++;
        this.calLoading = false;
        /* Cooldown survives navigation: week-hopping during a
           429 must not hammer AniList. Explicit Retry bypasses. */
        this.renderCalendar();
    },

    calSelect(idx) {
        if(!Number.isInteger(idx)||idx<0||idx>6)return;
        this.calSelectedIdx = idx;
        this._calManualDay = true;
        this.renderCalendar();
    },

    calToday() {
        if(this.calWeekOffset===0){this.calSelectedIdx=(new Date().getDay()+6)%7;this._calManualDay=false;this.renderCalendar();return;}
        this.calWeekOffset = 0;
        this.calSelectedIdx = (new Date().getDay() + 6) % 7;
        this._calManualDay = false;
        this._calSeq++;
        this.calLoading = false;
        this.renderCalendar();
    },

    retryCalendar() {
        if(this.calLoading||this._calCooldownActive())return;
        this.calFailed = false;
        this._calSeq++;
        this.calLoading = false;
        this._calStale = true;
        this.renderCalendar();
        if (!this.calLoading) this.loadLiveCalendar(true);
    },

    refreshCalendar() {
        if(this.calLoading||this._calCooldownActive())return;
        this._calStale = true;
        this.loadLiveCalendar(true);
    },

    async loadLiveCalendar(force) {
        if(this._calCooldownActive())return;
        const monday = this._calWeekMonday();
        const week = this._calDateKey(monday);
        if (this.calLoading && this._calLoadingWeek === week) return;
        const seq = ++this._calSeq;
        this._calLoadingSeq = seq;
        this._calLoadingWeek = week;
        this.calLoading = true;
        if(this.currentScreen==='screen-calendar')this.renderCalendar();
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
            if(!result||!Array.isArray(result.rows))throw Error('Invalid schedule response');
            const rows=result.rows;
            if (seq !== this._calSeq || week !== this._calDateKey(this._calWeekMonday())) return;
            /* Thin calendar seeds: fetchedAt 0 = stale, so Details
               enriches via ensureTitle; never downgrade a fresh
               rich title already cached. */
            this.cacheTitles(rows.map(r => r.media).filter(t => t&&!t.isAdult&&!(t.genres||[]).some(g=>/^(hentai|ecchi)$/i.test(g)) && (!this.titleCache[t.id] || this._titleIsStale(this.titleCache[t.id]))), { fetchedAt: 0 });
            const grouped = {},seen=new Set();
            rows.forEach(r => {
                const t = r.media;
                if(!t||t.isAdult||(t.genres||[]).some(g=>/^(hentai|ecchi)$/i.test(g))||!Number.isFinite(Number(r.airingAt))||r.airingAt<startSec||r.airingAt>=endSec)return;
                const id=r.scheduleId??(t.id+'|'+r.episode+'|'+r.airingAt);if(seen.has(id))return;seen.add(id);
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
            else this._calWeekCache[week] = this._cacheEnvelope({ week, pool: grouped, v: 4,tz:this._calTimezone(),partial: this._calPartial }, this._calendarTtlMs(monday), this._calPoolAt);
            this.calLoading=false;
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
            this.calLoading=false;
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
