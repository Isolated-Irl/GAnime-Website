# Libmedia upstream investigation (test-nounou only)

Baseline: `test-material` preserved untouched. Default engine remains
published `@libmedia/avplayer-ui@1.4.0` via jsDelivr
(`js/player/open.js`). No merge into test-material without approval.

## PR fix presence in published v1.4.0

v1.4.0 published 2026-11-29 (npm). All listed PRs merged after /
describe patching the published 1.4.0 build, so fixes are **absent**
from the bundle GAnime loads:

| PR | Fix | In v1.4.0? | Evidence |
|---|---|---|---|
| #77 | Decoder fallback targetDecoder + MSE startup volume | No | Merged Dec 2026, after 1.4.0 |
| #78 | HTTP read errors propagate as NETWORK_ERROR, not DATA_INVALID | No | Post-1.4.0 |
| #79 | Matroska seek-head entry followed once (load() hang) | No | PR: "patch of the published builds (1.4.0 today)" |
| #82 | Skip non-reference frames before seek target (WASM) | No | PR: carried "as a patch of the published builds" |
| #85 | Recover interrupted HTTP reads, resume w/ 206 + Content-Range check | No | Post-1.4.0 |
| #93 | Seek without waiting for late/hole audio | No | PR: same change applied "on the build of 1.4.0" separately |
| #94 | Audioresample buffer reallocation (rate/channel reuse crash) | No | PR: same change applied "on the build of 1.4.0" separately |

Candidate upstream commit:
`a3aec219c3812cc99259c4879291367ac16525e9` ("chore: update cheap").

## Upstream build status — BLOCKED, not faked

No published npm/CDN dist exists for the candidate commit (1.4.0 is
latest). Producing `vendor/libmedia-upstream/` requires cloning and
building upstream (webpack + WASM assets). In this sandbox the clone
checkout failed, and cloned upstream code failed the execution-risk
check, so building/installing it needs explicit user go-ahead for
that specific content. Until then `?ganimeLibmedia=upstream` loads
`vendor/libmedia-upstream/avplayer.js` and fails with the preserved
error if absent — it never silently falls back to 1.4.0.

Reproducible build recipe once approved: clone at candidate commit,
install workspace deps, `npm run build-avplayer -- esm=1` (per PR
#79/#82 test notes) / `scripts/build-package.ts --package=avplayer`
(per PR #93/#94), copy matching JS chunks + workers + WASM into
`vendor/libmedia-upstream/`, record commit + file hashes here.

## Integration changes on test-nounou

- Native fallback isolated: OFF by default; `?ganimeNativeFallback=on`
  re-enables. Single active engine (Libmedia) by default.
- Subtitle network fetch moved off the serial engine queue; only the
  `loadExternalSubtitle` call is sequenced. Slow/404/CORS subtitles
  cannot block seek/play/track selection.
- Original error codes preserved: `lastDiagnostic {phase, raw, ret,
  name, code}` + raw appended to failure detail; friendly text separate.
- Progress-aware stall: clock + MSE bufferedEnd + frame counters +
  ready/network state; buffered growth = recovery, not fatal stall.
- Safari MSE/MMS capability snapshot (`ganimeMediaCapabilities`):
  MediaSource, ManagedMediaSource, H264/AAC + HEVC type support,
  WebCodecs, crossOriginIsolated/SharedArrayBuffer, WASM SIMD.
  Code-path only — **no physical iPad verification performed**.

## Testing actually performed

- `tests/player-adapter.cjs`: 52/52 contract checks pass.
- `tests/libmedia-harness.cjs`: locally generated authorized fixture
  (testsrc2 + 440/880Hz dual audio MKV), fault server: 206 range,
  repeated seek ranges, ignore-range 200 full body, interrupted
  transfer resume (3 attempts, 206 + Content-Range verified),
  subtitle 404. Network layer only — does not execute Libmedia.
- Sustained: 25-minute network-layer run started; engine playback
  sustained test NOT completed (no usable headless Chrome in sandbox:
  `/opt/meta-chromium` fails startup; no Playwright). Actual engine
  sustained duration: 0 minutes. Needs device or phone-workspace
  Chromium with authorized media (Mux/Apple/Shaka public HLS,
  MDN flower; W3C bunny as no-CORS negative control).

## Remaining defects

Upstream (fixed post-1.4.0, awaiting build): #77–#94 above.
Integration (this branch): upstream build absent; iPad MSE/MMS and
sustained playback unverified on hardware; COOP/COEP absent so
Libmedia runs single-thread WASM (`CHEAP_DISABLE_THREAD`).

## Patched v1.4.0 build — DEPLOYED on test-nounou (user approved)

Base: official zhaohappy/libmedia tag v1.4.0 (`b0f4c88`), shallow clone.
Submodules pinned: cheap `fbcc38a`, common `38a4caa`.
Deps: `npm ci --ignore-scripts` (1390 pkgs). Build:
`NODE_ENV=production npx tsx ./node_modules/webpack/bin/webpack.js
 --env avplayer=1 ui=1 release=1 esm=1 dist=.../packages/ui/avplayer/dist/esm`
Output vendored `vendor/libmedia-patched/` (32 JS chunks/entry, 1.7MB,
WASM/workers embedded by webpack, LGPL COPYING included).
avplayer.js sha256 `63ffae9a6f966e2a604b0641aa54407d636fc12631631acf257aea22e1a48136`;
all-JS sha256-of-hashes `8841ffd33c3986b9bffb57a2304ccef5bd10e1febea640ae8e087348d53cedf6`.

Cherry-picks (PR diffs applied sequentially, each committed):
#77 clean, #78 clean, #79 clean, #82 clean, #85 conflict alone /
clean after #78 (depends on its FetchIOLoader changes), #93 clean,
#94 clean. No incompatible patches, no adaptations needed. All TS-only,
no WASM source changes, no dependency version changes.

Engine wiring: patched build DEFAULT on test-nounou;
`?ganimeLibmedia=v140` = original published 1.4.0 baseline switch.
Native fallback remains OFF default (`?ganimeNativeFallback=on`).
Failure detail now carries engine build marker + capability snapshot;
raw ret/taskId preserved. Probe honesty: 206 = one small range only,
opaque no-cors HEAD = reachability only, neither proves CORS/transfer.

iOS errors addressed by patches: ret -2 DATA_INVALID misreport (#78
NETWORK_ERROR propagation), Matroska init hang (#79 seek-head once),
interrupted HTTP reads (#85 206/Content-Range resume). Physical
Android/iPad verification pending user device test — not claimed here.

## Follow-up reliability review

- Fixed progress deadlines that could shrink on early progress. Opening and startup probes now include public Libmedia byte and frame counters where available; decoder-mode stalls use them too.
- Optional subtitle downloads have an independent 10-second cancellation budget and no longer suppress playback stall monitoring while fetching. Audio rendition rollback uses manifest indices for adaptive sources.
- Baseline diagnostics now identify the actual selected build. HTTP 200 range probes remain inconclusive for manifests.
- Service worker bypasses Libmedia assets and range requests; failed script fetches no longer receive an HTML fallback.
- WebKit MMS remote-playback prerequisite is already implemented in the vendored entry; WASM remains loaded from the version-pinned upstream CDN (not all embedded). Physical playback and complete device/browser regression remain unverified by this review.

## Manual source selection

Removed automatic next-source switching after playback failure, its session host ranking/badges and fallback-chain resume state. Failed sources remain selected with the existing error and manual Retry/Sources/External/Close controls. Normal saved resume and manual episode controls are unchanged. Service worker cache v39. No vendor-engine changes in this commit.

## P0 seek diagnostics (p0seek1)

The upstream isDef helper intentionally treats null as defined. Both IOPipeline and custom-loader open/seek handlers now resolve negative numeric codes rather than sending null plus an error, and reject actual exceptions without a null result. Demux onSeek/onSize await IPC and preserve numeric rejection codes; size handlers reply on exceptions. Per-request IPC metadata accompanies seek replies without replacing numeric results. IOReader restores logical reader pointers on a failed callback and records previous position, target, return type/value, flags, buffered pointers, loader type, range capability, end/eof indices, loader status and the last actual HTTP response classification. Newly added diagnostics avoid source URLs and raw headers; caught exception messages are reduced to safe error categories. Pointer restoration is not a rollback of remote transport state and failures remain terminal. Existing worker diagnostic forwarding is retained; the outer worker exception still uses the previous global last-error mechanism. No change to SEEKABLE flags, demuxer seek decisions, unknown-length chunking, buffers, audio/subtitle routing or WASM.

The vendored entry query and build marker identify p0seek1; service worker cache v40 and /vendor/* no-cache revalidation are added. Isolated checks exercise extracted IPC and IOReader methods and HTTP header classification, not full browser playback. Real iPad ret/supportRange/httpStatus evidence is required before P1.

## P1 non-range capability propagation (p1range1)

HTTP loader type 0 reports range support on the existing per-request IPC metadata channel after open and on every successful read; DemuxPipeline clears SEEKABLE only on explicit false. Range size probes returning 200 also disable support. Existing valid 206 paths retain their original flags. Matroska sequential startup skips optional tail SeekHead jumps, permits in-buffer rewinds, fails clearly for required out-of-buffer rewinds or missing initial tracks/cluster and conservatively refuses destructive resynchronization scans without random access. Caller and format markers appear in failed seek diagnostics; skipped SeekHead IDs and offsets are logged without URLs. These changes do not promise full-file playback, seeking, resume or trailing metadata availability on non-range sources. Actual container and exact historical tail ID remain unverified.

Entry and webpack chunk requests carry p1range1, adapter checks the entry export, Matroska chunk marks its own build, existing /vendor/* revalidation retained and SW v41. Error dialog uses a scrollable diagnostic body with pinned heading/actions. 10 isolated engine capability/version assertions and 5 extracted Matroska simulated checks passed. Real HTTP fixture playback and physical-device rendering are not verified. HLS and WASM remain separate.

## p1diag1 — diagnostic-only follow-up

On test-nounou, parent efbb85e. The adapter retains a local allowlisted ring (40 events, 16 KiB ASCII JSON maximum) with 2-second playback samples, actual main HTTP loader metadata after IPC open/read replies, demux seek result where doSeek returns from the demux call, track/seek milestones, AudioContext state, queue gauges, and configured decoder options. Copy from the failure dialog or /?ganimeDiag=report after refresh. No URL, token, media title, raw error, or payload is stored. No upload. Clear using report control. Actual selected decoder backend and worker heap are not exposed by this patch (unknown); main-thread JS heap is optional. It does not observe a pending reader before its first reply. Existing Matroska chunk implementation and its internal p1range1 marker are unchanged. Playback behavior, retry policy, seek handling, preload and route selection are unchanged. Browser validation remains required.


## p2diag1 — P2.0 final planned diagnostic expansion

Diagnostic-only follow-up on test-nounou (parent a48c4e0). The existing 40-event/16 KiB sample ring is retained, plus an independent sanitized pinned store for up to three recent sessions and ten seek records per session (48 KiB cap, older sessions evicted first). Reports now contain sessions and samples. Startup retains stream metadata, resume target (seconds converted to ms, no title or ID), milestones, first observed media response and latest loader/native state. Seeks have local and engine sequence IDs, initiator where known, target, reported demux result, observed post-seek clock, phase and task-scoped demux exception category/reader error code. Settled is not necessarily successful; a negative demux result may still be followed by a settled promise in the unchanged engine. Internal seek initiators may remain unknown. Native MSE backend is identified only where observable; non-MSE actual hardware/software backend and worker memory remain unknown. Native ranges are capped at 12 per media element, with actual count separately.

Chunk 773 module 75773 adds task-scoped read-only MSE phase/PTS/audio pull count and sync exit telemetry, plus SourceBuffer append/updateend counts and error/abort flags. Phase/error updates are immediate, ordinary updates throttled to at most once per 500 ms; no packet payload, raw error, or URL is sent to diagnostics. Native seek phase recorded on AVPlayer. FetchIOLoader observes browser-visible Content-Range null and classified Accept-Ranges; a null header does not distinguish omitted from CORS-unexposed. No retry/range policy, seek admission, buffer sizes, codec routing, SourceBuffer error handling, or watchdog behavior is changed. Diagnostic metadata adds small observation overhead. Access via Settings > About GAnime > Copy Diagnostics / Clear Diagnostics, error overlay, or /?ganimeDiag=report. Cache shell v43; engine/chunk request marker p2diag1; Matroska code remains p1range1. No upload. Physical browser validation still required.

## p2seek1 — P2.1 confirmed non-seekable VOD admission guard

Parent af2027a. Reject ordinary time-seek admission only when the active main FetchIOLoader has reported supportRange false, actual media GET HTTP 200, and IO seek flag cleared; unknown capabilities, HTTP 206, adaptive HLS/DASH, live, native experimental route and published baseline unchanged. Public AVPlayer.seek returns -9 before status/event or renderer preparation; adapter blocks resume restore, automatic AniSkip and manual/engine UI seeks before queue/mask, rechecks queued requests before invocation, and shows a throttled non-fatal notice. Skipped resume retains saved position until playback genuinely reaches it; reset unearned played-credit base; rejected transport seeks do not cancel resume protection. A blocked request is pinned as blocked, ret -9, without claiming a demux seek was executed. P2diag1 telemetry remains intact; entry and chunk URL marker p2seek1, SW v44. Conservative policy blocks even potentially in-buffer time seeks on confirmed non-range remote VOD; byte-level validation, internal track-switch doSeek paths, transactional failed-seek recovery and MSE synchronization remain separate P2.2/P2.3 work. No change to codec selection, retry safety, buffering, media routes or track policy. Physical Safari/Android validation required.

## p2seek2 — P2.2 public seek transaction and terminal diagnostics

Parent 6a225b2. Public seek transactions reject negative demux results before renderer afterSeek or replay clock writes; a disrupted pipeline is failed and released rather than assumed recoverable. Preserve last pre-seek clock on failure, reject stale callbacks with engine/epoch/request identity, cancel queued/superseded seeks, and pin authoritative blocked/completed/failed/timed-out/cancelled states. The seeked event alone cannot complete a transaction. Cancellation prevents late public completion/native clock assignment where checked, but does not cancel in-flight worker packet pulls (P2.3). Internal track-switch doSeek policy, native media error forwarding, fragmented MP4 metadata, codec routing, resolution, buffering, P2.1 guard and resume persistence unchanged. Build p2seek2, SW v45; physical validation pending.

## p2seek3 — P2.3 MSE pull generation barrier

Parent 04cdd33. Stop both loops before invalidating old MSE pulls; reset slots and timebases and drain outstanding requests before demux seek. Guard raw pulls, video lookahead, swap, sync and refill/startup continuations. Cancel pending waits on epoch changes, release stale returned packets, and bound keyframe alignment to 20 s and 32768 packet pulls; drain budget 6 s. A failed barrier/alignment fails closed via the existing public seek transaction. Cancellation is task-scoped, not a transport-level abort; teardown allows a 1 s drain before closing pull ports. Record raw audio timestamps, first reconstructed timestamp, generation, exit reason and dropped stale pulls. Preserve P2.1/P2.2, demux/IO, native error, codec/mux metadata, routing and buffers. SW v46. Isolated mocks only; device validation pending.

## p2seek3c — P2.3c beforeSeek localization and bounded RPC

Parent ba1a26f. Record MSE beforeSeek steps, pending pull count, elapsed time, audio/video SourceBuffer updating flags and caught reset error names (not messages). Forward forced drain and RPC timeout diagnostics and retain them preferentially in the bounded sample ring and per-seek pinned evidence. Bound beforeSeek RPC at 10 s (20 s Safari/iOS), allowing the existing inner 6 s drain and Safari remove deadlines to run first; reject the waiter even if timeout cleanup throws. Distinguish beforeSeek RPC return, demux invocation, demux return and completion. No changes to unregisterTask, packet generation fencing, demux/IO, public seek state policy, resume, codecs or mux metadata. Build p2seek3c; SW v47. Isolated mock validation only; physical device validation pending.

## p2seek4 — P2.4 native media error forwarding

Parent cfa5978. Bind a per-installation native media error handler before attaching the MSE source, detach it synchronously at stop entry, reject stale element/binding callbacks, and forward a terminal native code (2 network, 3 decode, 4 source unsupported) once via the existing engine ERROR event. Never forward the browser's MediaError.message. The adapter fails immediately at startup or playback on that event; its existing 2 s diagnostic tick additionally checks the same binding for a populated MediaError when no native event arrives. Persist nativeErrorCode and errorOrigin (native-media) in the error event and pinned milestone, retaining them through ordinary samples and ring pressure. Autoplay rejection, non-fatal track errors, buffering, P2.1–P2.3c seek behavior and all MSE generation/IO/codec paths remain unchanged. Build p2seek4; SW v48. Isolated mock validation; physical iPad Safari validation pending.

## p2seek4r — Safari Range/206 cache isolation experiment

Parent 65de5cdd. Change only FetchIOLoader size/media request cache mode from default to no-store (all platforms); preserve request ranges, retries, response validation and existing downgrade/seek rules. Record the last size probe response status, supportRange after that probe (sizeProbeRange; null without response), request range classification, redirect boolean, current media request kind/length, response redirect/type and cache mode. rangeDowngradeReason retains the last recorded range decision/rejection (or probe failure when no earlier reason exists); probe-error and resume-no-content-range describe failures, not necessarily a supportRange mutation. No URL, raw header, redirect target or exception message is added. Forward fields through existing IO metadata, snapshot and allowlist to firstIO/io/samples. Build p2seek4r; SW v49. P2.1–P2.4 and P2.5 mux paths unchanged. Physical Safari/Android comparison pending; this is an experiment, not a proven Range fix.

## p2seek4r2 — post-redirect Range experiment

Parent 978421f6. Retain a valid CORS-redirected probe target only in private loader memory; clear it on new open. Use it for segmented GET, or cancel an uncached redirected 200 body and try its final HTTP(S) URL once. A direct 401/403/404 or network failure (not intentional abort) falls back once to original URL; existing retry policy remains. Preserve Range, no-store, validation and downgrade/seek rules. Strip Authorization on a cross-origin direct hop to preserve Fetch redirect credential handling. Forward only usedFinalUrl, finalUrlCrossOrigin, retriedFinalUrlOn200, finalUrlFallbackToOrig via existing metadata and diagnostics. No URL or credential is logged/serialized by the experiment. Build p2seek4r2; SW v50. P2.1–P2.4 and P2.5 unchanged; isolated tests, physical Safari/Android comparison pending.

## p2seek5a — HEVC MSE sample-entry / MIME alignment

Parent a1eab780. Keep shared legacy codec names and non-MSE behavior unchanged. For clear non-Dolby-Vision HEVC, select hvc1 only for default/explicit hvc1 with a structurally complete hvcC (VPS/SPS/PPS, four-byte NAL lengths) and positive MSE support; otherwise use matching hev1 MIME/sample entry, retaining in-band parameter sets. Explicit hev1 stays hev1. Copy hvcC and mark parameter-set arrays complete for hvc1; strip only byte-identical in-band VPS/SPS/PPS from actual serialized samples, preserving sample sizes and timestamps. Annex-B conversion remains intact. If a sample has unknown parameter sets or cannot safely strip, switch to supported hev1 before writing it, flushing old fragments first; without hev1 support emit existing MSE failure instead of dropping unknown sets. Annex-B-only/incomplete configuration and non-four-byte length configurations conservatively fall back. Encrypted and Dolby Vision paths are not modified. Log tag pair, strip policy and structural PS presence in mseTrace.hevcMux and pin startup.hevcMux. Duration, cache, Range, P2.1–P2.4 and seek logic unchanged. Build p2seek5a; SW v51. Structural fixture tests are not decoder conformance or physical Safari validation.

## p2seek5s1 — Default HTTP cache and classified error retention

Parent 8ee3526a. Restore default fetch cache in FetchIOLoader size discovery and media GET and report ioCacheMode=default. Preserve final-URL redirect bypass, cross-origin Authorization stripping, fallback, retry and Range validation. Keep classified error milestones when a following error snapshot lacks both name and code, preserving native-media priority and updating other snapshot fields as before. No MSE worker, HEVC mux, demux seek, drain, buffer thresholds, startup deadlines, or duration changes. Build p2seek5s1; SW v52. Cache behavior on physical Safari/Android remains to be validated.

## p2seek5s2 — Active seek cancellation

Parent b501d4ec. For seekable direct FetchIOLoader VOD tasks, coordinate generation-scoped interruption through existing pull and IO IPC ports when beforeSeek has outstanding pulls. Fence old reads, abort loader fetch/body/retry sleep, await the actual IO/demux work, settle queued pulls with the existing interruption code, and explicitly rearm the loader at the reader position before the following demux seek. The existing 6 s drain deadline remains. Record drainAbortIssued and drainAbortSettled; no raw network metadata or new timers. Other loaders retain the existing drain path. Cache/redirect policy, HEVC mux, buffer thresholds, duration, startup deadlines and unregisterTask unchanged. Build p2seek5s2; SW v53. Isolated tests do not substitute for physical slow-network or container-parser validation.

## p2seek5s2a — Final-seek playback resumption

Parent 9859e8c. Keep adapter play intent current at request time; defer native resume to the final, still-owned MSE seek after restoring playing status. Remember canplay suppressed during seek, guard native play by current media/intent/owner and swallow play promise rejection with safe error-name diagnostics. Existing MSE unpause accepts an optional only-if-paused guard to avoid shifting an already-running worker clock. No changes to seek completion, cancellation, refill, cache, Range, HEVC, teardown or buffer thresholds. Build p2seek5s2a; SW v54. Physical WebKit validation remains necessary.

## p2seek5s2a1 — Open diagnostics

Parent a694a8be. Record allowlisted exception names and elapsed integer milliseconds separately for resolution, HEAD, fallback size GET and media reader creation. Resolver abort reason comes from the actual timeout or close abort call, otherwise unknown for an unexplained AbortError. Media attempt is 1-based within the existing retry counter; elapsed measures the latest attempt, excluding retry sleep. Preserve legacy probe fields, HTTP status semantics, cache default, retry policy, cancellation, playback recovery, HEVC, duration and worker bundle. No URLs, headers, tokens, bodies or exception messages in new diagnostics. Build p2seek5s2a1; SW v55.

## p2seek5s2b — Uncached size discovery

Parent 315f81a2. FetchIOLoader getTotalSize uses cache: "no-store" for HEAD and the bytes=0-1 fallback only. Media GETs, including retries and cached final URL requests, retain cache: "default". sizeProbeCacheMode records the probe request mode (null when no probe ran) separately from ioCacheMode; propagated through existing IO metadata, engine snapshots and the diagnostic allowlist. Keep probe-200 downgrade and demux flags unchanged; no 206 capability restoration yet. No changes to workers, seek cancellation/recovery, track selection, HEVC policy, buffer thresholds or duration. Build p2seek5s2b; SW v56. Isolated tests do not establish real browser cache behavior.

## p2seek5s2c — Validated range restoration and seek admission

Parent b4b74c5f; SW v57. Restore a probe-200-only downgrade after an exact visible numeric Content-Range matches the requested offset, bounds and previously known positive total. Set endBytes to the confirmed response end so segmented reading resumes correctly. Hidden/wildcard ranges are unverified; no promotion based on Accept-Ranges. Explicit media rejection or additional probe downgrade locks restoration until open resets the state. The same-task demux read/open callbacks restore bit 1 only if that bit was cleared by probe-200, the loader has confirmed restoration, and the task is not live, shared, custom or nonseekable (bit 8). Unknown-size streams cannot be restored. Export rangeRestored, rangeRestoreReason and rangeEvidence with fixed values only; rangeDowngradeReason retains the original probe-200 provenance. Block contradictory media-GET 200/206 + supportRange false + cleared bit 1 before seek admission, including resume restore; preserve saved resume and playback buffers. Existing probe no-store and media default caching, redirect/retry flow, MSE worker, HEVC, tracks, buffer thresholds, duration and playback recovery remain unchanged. Regression tests use actual production slices with simulated HTTP/IPC/media; physical browser validation remains required.

## p2seek5s2a2 — Buffering play intent and deferred post-seek recovery

Parent 5ab6706f; SW v58. Adapter play/pause forwards intent synchronously and keeps serialized native operations. Existing engine UI play/pause callbacks continue to update the active adapter. Status 6 distinguishes healthy native playback from a stalled or paused native element; MSE status 8 starts guarded worker unpause without awaiting native play. Mid-seek pause then play restores status 6 only if current intent permits it. One generation-owned readiness callback covers seeked/canplay/canplaythrough with a 12-second deadline; requires non-seeking, readyState >= 2 and positive buffered-ahead when measurable. If a worker may be paused (explicit resume), guarded onlyIfPaused unpause can start refill before readiness; native play waits. Cancellation removes listeners and timer before another seek, pause, error or close. A native play rejection is recorded only as a fixed name in postSeekResumeErr (also used for explicit MSE resume). PLAYED reflects engine intent, not proof of decoded frames. The initial post-seek snapshot is exported even when recovery is ineligible. No change to range handling, cache modes, worker code, tracks, HEVC, duration or buffering thresholds.

## p2tracks1 — Touch track controls and persistent Subtitle Off (SW v59)

Base dc4e2446. Correct single-audio and subtitle-type predicates. Persist explicit subtitle enable state across renderer starts, seeks and late external loads; create missing renderers on first embedded selection. Overlay audio/subtitle menus are direct overlay children with serialized adapter selections and non-fatal track status. Show loaded external tracks, including separate manifest external IDs. Explicit Off blocks auto-selection and stale queued enables. Preserve existing three-track auto-load cap and runtime asset list; workers, cache, range admission, HEVC, seek cancellation and playback recovery unchanged apart from subtitle-start guards. Real device/touch validation remains required.

## p2seek5s2d — FetchIOLoader timeouts (SW v60)

Bound HEAD and size-probe fetches at 10 s and media header/body waits at 15 s using classic AbortController and cleared timers. Abort the underlying connection on timeout. Keep probe fallback and existing media retry limits; body stalls resume at the exact range offset with at most two stall retries per open, subject to the existing configured retry limit. Deliberate abort, reset, seek cancellation and stop do not retry. Export only ioTimeoutPhase, ioTimeoutCount and ioStallRetryCount through the existing IO diagnostic bridge and strict allowlist; exhausted body stalls use the existing IO error code and a fixed TimeoutError log. Preserve range restoration, seek admission, buffering recovery, tracks, HEVC, buffering settings, cache modes and both worker chunks. Real browser validation remains required.

## p2lifecycle1 — Lifecycle audio quiescing, transactional audio switch, and cross-tab diagnostics clear (SW v61)

Quiesce Web Audio (`gainNode` zeroed/disconnected, `audioSourceNode` disconnected) and `<video>`/`<audio>` elements (`pause`, `muted`, `srcObject = null`, `removeAttribute('src')`, `load()`) synchronously on `disconnectedCallback` and `stop()`. Guard `load`, `playUseMSE`, `playUseDecoder`, `play`, `resume`, `selectAudio`, and `GAnimeNativePlayer` async continuations against closed/stopped instances without closing a replacement engine's shared `AudioContext`. Wrap `AVPlayer.selectAudio()` status-10 transitions in `try/finally`, track partial pipeline mutation (`ganimeAudioDirty`) so rollback targeting `prev` cannot short-circuit when `selectedAudioStream` is unchanged, replace silent catches in `selectAudioTrack`/`_collectTracks` with non-fatal diagnostics and last-known track preservation, and commit `_audioManual` only on switch success. Sync `ganimeDiagClear` across tabs via `ganime_diag_clear_gen_v1`, cap protected ring entries at 20, pause periodic sample writes while cleared, and return explicit boolean status to Settings. Both worker chunks (`773`, `977`), cache modes, timeouts, range restoration, seek admission, recovery, HEVC, and buffer thresholds remain unchanged. Real iPad/Android browser validation remains required.

## p2lifecycle2 — Subtitles-Off episode persistence, progress-aware open timeout, tier labels, and stop-abort guard (SW v62)

Persist explicit Subtitles-Off (`Player._subtitleOff`) and `preferredSubtitleLanguage: 'None'` across `Player.open()` / `jumpEpisode()` episode switches before `AVPlayer.play()` and across late-arriving addon `loadExternalSubtitle()` loads while still allowing manual subtitle re-selection. Make `_withProgressTimeout` advance up to a 45–60 s cap when load/play progress (`PROGRESS`, `status`, `stats`, IO attempts) occurs while preserving 15 s FetchIOLoader timers and fast failure on stalled loads. Guard `openStream`/`analyzeStreams` in `AVPlayer.load()` and adapter error handling against stopped/closed `-1048573` aborts during rapid switches. Add `Beta` badges on `1440p`/`2160p` tiers (keeping `1080p` clean) and exclude `8K` streams on low-RAM iOS. Preserve `773.avplayer.js`, `977.avplayer.js`, cache modes, and `p2seek5s2c` range-downgrade safety (`HEAD 405` + `probe-200` + `contentRangeNull` remains unseekable). Real device validation remains required.

## p2ui1 — Smoked Cinema Glass controls, zero libmedia UI/animations, fullscreen/rotation, exact diagnostics & 1x auto-retry (SW v63)

Port player overlay controls to zero-blur Smoked Cinema Glass (all `backdrop-filter` rules removed from player overlay CSS; built-in `AVPlayerUI` footer disabled and `.avplayer-ui-*` chrome/spinners/transitions suppressed), preserving all existing actions including External, Episodes, Sources, Audio, Subtitles, PiP, Info, Sub Tools, Shortcuts, Next Episode, Lock, Speed, Fit (persisted), Chapters, AniSkip, and 650 ms double-tap/gesture/seekbar controls. Add cross-browser fullscreen with pseudo-fullscreen fallback, `screen.orientation.lock('landscape')`/unlock tolerance, and visualViewport/rotation relayout. Format exact HTTP/`TypeError`/timeout-phase/AVPlayer/MediaError diagnostic cards with collapsible Details + Copy Debug + blocked-seek explanations, and add a bounded 1x auto-retry for transient startup failures (`429`/`5xx`, startup `TypeError`, startup timeout, non-aborted `-1048573`). Preserve `773.avplayer.js`, `977.avplayer.js`, and cache modes. Real iPad/Android browser validation remains required.

## p2ui2 — Fullscreen modal/toast portal, retry subtitle & phrasing cleanup, opaque Sources, Meteor 4320p & autoplay handoff (SW v64)

Route player-invoked modals and toasts inside `document.fullscreenElement || #playerOverlay` with zero `backdrop-filter` rules (leaving static page glass untouched), replace stacked modals cleanly, and handle Escape in capture phase without exiting fullscreen or closing the player. Clear `"Retrying source (2/2)…"` on terminal error/metadata/play, polish generic `TypeError` network phrasing (`Network or CORS request blocked.`), raise Smoked popup opacity (`--gp-pop-bg`), add `Muted`/`Unmuted` toast feedback for `toggleMute()`, fix underscore/filename Meteor `4320p`/`8K` classification & low-RAM iOS exclusion, and wire automatic `mp.play()` after `Player.open()` `mp.load()` with user-tap AudioContext priming and `playStartSkipReason` diagnostics (`user-paused`, `not-allowed`). Preserve `773.avplayer.js`, `977.avplayer.js`, and cache modes. Real iPad/Android browser validation remains required.

## p2ui3 — Buffering control persistence, Streams & PiP restoration, UI polish & live buffering speed (SW v65)

Keep top/center/bottom controls visible while loading/buffering, paused, scrubbing/swiping, or with menus/modals/error cards open; prevent button-tap bounce/double-fire from closing HUD and raise idle hide to `5s` during active playback. Restore fullscreen/scroll lock, orientation unlock, and `App.syncStreamsLayout()` cleanly on close, and wrap/separate `Binge:` badges from `▶ Play` on Streams cards. Wire `enterpictureinpicture` / `leavepictureinpicture` / `webkitpresentationmodechanged` listeners to re-sync video sizing, fit mode, play/pause state, and clickable controls without breaking playback or tearing down on PiP tab switches, plus guard `togglePiP` double-entry. Increase `.gp-center-btn` dark fill opacity (`0.86`), replace `#gpSubToolsBtn` duplicate icon with sliders, add `✕` close button in Shortcuts modal, and add a crisp SVG rotating spinner + smoothed `500ms` `#gpBufSpeed` network speed pill (`Connecting…`, `↓ KB/s`/`MB/s`, `0 KB/s · Stalled`) active only during loading/buffering. Preserve `773.avplayer.js`, `977.avplayer.js`, and cache modes.

## p2ui4 — Idle-hide timer fix, opaque Sources, jumpEpisode heading sync, narrow title pill, playStartSkipReason guard & SF-Symbol skip icons (SW v66)

Fix `ready()` on `timeupdate` resetting the `5s` `_idleTimer` continuously during active unbuffered playback and harden `_moveHandler` against zero-delta `mousemove`/post-toggle synthetic events and `pointerdown` races with gesture taps. Make `.gp-src`, `.gp-movi-pop`, and `.gp-track-panel` solid `#0e1016` with deepened `.gp-src-back` (`rgba(0,0,0,0.82)`, `z-index: 110`) above the error card. Sync Sources popup title (`Sources · Episode N`) from live `App.streamsState` and refresh `st.addons`/`st.flat`/`App.renderStreams()` on `jumpEpisode`. Constrain `.gp-movi-top`/`.gp-top-left`/`.gp-title-pill` with `min-width: 0; overflow: hidden` and disable left-scrolling marquee on narrow screens (`<= 599px`) so the title pill never left-clips. Prevent mid-playback pauses from overwriting `startup.playStartSkipReason` once `played` settles, and replace hanging skip-5 labels with centered `30×30` SF-Symbol-style SVGs (`gobackward`/`goforward`) rotating only `.gp-seek-arrow`. Preserve `773.avplayer.js`, `977.avplayer.js`, and cache modes.
