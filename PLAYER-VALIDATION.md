# GAnime player validation

## Release status

Stage 1 integration candidate. Browser playback remains **UNVERIFIED**. The Cloud executor failed provisioning with HTTP 429. GitHub source access and an isolated V8 runtime were available. There was no working terminal, browser, audio device or FFmpeg process. No browser performance or codec result can be inferred from the contract tests.

| Check | Result | Scope |
| --- | --- | --- |
| Original muted MSE recovery | FAIL | Replayed the upstream resume-before-played event order against 3f9f295. The prompt disappeared. |
| Changed JavaScript and inline test page scripts | PASS | V8 syntax compilation |
| Adapter and app glue | PASS | 20 V8 assertions with simulated engine, storage and DOM, including final save and demo isolation |
| Repository suite and Node CLI | UNVERIFIED | No root package.json found, no shell to discover or run other test commands |
| MDN and Bunny clips, audio, rendered frames, clock, ending, replay | UNVERIFIED | No live reproduction of the reported 0.4–0.5 second stall |
| FFmpeg generation, media seeks, speed, volume, track switches, captions, quality changes | UNVERIFIED | Fixture commands supplied below |
| Device controls, real episode/source changes, progress sync, memory and network | UNVERIFIED | Run the device checklist before promotion |

## What the source establishes

- The branch had forced MSE, workers and AudioWorklet off. The reported half-second stall was on the decoder path. An HTTP 206 response and a parsed duration establish neither continuous segment delivery nor a running audio clock. The MSE bug below cannot explain a decoder-only stall.
- Libmedia can fire `resume` before `played` and retry muted media playback. Its `isSuspended()` only tests Web Audio. The old wrapper discarded this request when there was no suspended context. The adapter now keeps it until the user calls `resume()`. On the decoder path the engine may use a video clock while audio is suspended or interrupted. A moving clock alone does not prove sound.
- The old wrapper wrote to the superclass audio context, called resume and play concurrently, and issued seeks from the played event before play settled. The new wrapper queues app operations, leaves context creation to Libmedia, and handles recovery with a separate gesture. The upstream UI still issues its own commands. Exercise fast native menu interactions during app seeks.
- The MSE preference hook runs after the v1.4.0 MSE availability and stream MIME checks. WebCodecs, hardware acceleration, worker proxies and AudioWorklet keep upstream defaults. The non-isolated build retains the existing thread guard. No COOP or COEP deployment changes were made. Without isolation do not assume shared WASM memory. Workers and shared-memory threads are distinct.
- The optional GAnime audio effects graph could take ownership of an MSE element while suspended. It now waits for a running context. Effects still require an accessible media element. External subtitle files go through Libmedia rather than a separate HTML text track. Existing cue CSS may not style the engine renderer.
- The previous close invalidated the generation before its last save. Replacement could remove the old DOM before reading the clock. Both now flush first. The adapter aborts session requests and listeners, waits for queued work, destroys the instance and stops shared pipelines before replacement. A never-settling upstream load or destroy can still delay replacement. A rejected teardown is logged. Native UI work and actual worker release need browser inspection.
- Keep the pinned ESM directory intact. Libmedia supplies the version-derived WASM base URL. Confirm each requested chunk, worker, worklet and decoder in Network. Do not infer availability from the main script. A network-first app shell service worker does not cache cross-origin media. Check CORS on the final redirect, manifests, segments, captions and byte ranges. Never share signed URLs or export an unredacted HAR.

[Upstream guide](https://github.com/zhaohappy/libmedia/blob/v1.4.0/site/docs/guide/player.en-US.md) · [AVPlayer implementation](https://github.com/zhaohappy/libmedia/blob/v1.4.0/packages/avplayer/src/AVPlayer.ts) · [UI](https://github.com/zhaohappy/libmedia/blob/v1.4.0/packages/ui/avplayer/src/AVPlayer.ts) · [Events](https://github.com/zhaohappy/libmedia/blob/v1.4.0/packages/avplayer/src/eventType.ts)

## Compatibility matrix

Every row below is **UNVERIFIED** on hardware. MSE uses browser decoders. WebCodecs exposes browser decoding to Libmedia. Either can use hardware or software. Only report hardware acceleration after platform diagnostics confirm it. The separate WASM fallback consumes CPU and memory and needs matching assets.

| Platform | What to verify |
| --- | --- |
| Android Chrome | Hardware decoder availability, worker loading, sustained playback under thermal and memory pressure, touch and rotation |
| iPad Safari | MSE availability by WebKit version, interruption recovery, split screen, fullscreen denial and installed mode |
| iPhone Safari | Element fullscreen may be unavailable. Native video fullscreen can hide app overlays. Canvas requires CSS fullscreen and browser chrome may remain. Check system volume and PiP. |
| Chrome and Edge desktop | Codec, OS and GPU differences, especially HEVC. Check actual decoder in media diagnostics. |
| Firefox desktop | OS codec packages, MSE MIME support, WebCodecs subset, PiP controls and fallback CPU use |
| Installed PWA | Repeat tests after cold launch, shell update, backgrounding, orientation change and return |

| Media | Boundary to test |
| --- | --- |
| MP4, MKV, WebM, OGV | Libmedia demux plus browser or decoder path. Check file indexing and range seeking separately. |
| HLS, DASH | Verify rendition menus, segment redirects, switches and throughput adaptation separately. No independent ABR implementation was added. |
| AVC, VP8, VP9 | Probe exact profiles and levels. Check MSE or WebCodecs before assuming WASM. |
| HEVC, AV1 | Device and OS dependent. Measure dropped frames and CPU at target resolution. |
| AAC, MP3, Opus, Vorbis, FLAC | Listed by upstream for MSE, subject to MIME and container support. Confirm real audio on each route. |
| AC3, EAC3, DTS | Listed by the core decoder, outside its standard MSE codec list. Validate assets, channel layout and downmix. DTS-HD is unverified. |
| Embedded and external SRT, WebVTT, ASS, SSA | Verify rendering, delay, fonts and style fidelity. Manifest tracks use indices. Files use stream IDs. External selection on adaptive streams needs separate verification. |

## Repeatable tests

Run `node tests/player-adapter.cjs` at the repository root. For synthetic samples run `node tests/player-fixtures.cjs` once with FFmpeg including libx264, libvpx and libopus. It creates an ignored tests/player-media directory and refuses to overwrite it. Serve the repository from localhost or HTTPS with byte ranges and open `/tests/player-lab.html`. This isolated page uses the same adapter without storage or tracker scripts. The existing in-app Player Lab remains restricted to the test-material deployment.

1. Start in the in-app Lab with a clean cache. Try MDN flower, Bunny trailer, full short and OGV. Record device, version, isolation, selected pipeline, context state, first frames, clock at 1 and 5 seconds, and errors. Use the generated MP4 for known sound. Confirm the tone by listening at low volume.
2. In the fixture page check 12 seconds of motion through end, replay, pause, resume, 0.5× and 1.5×, mute, volume, forward and backward seek. In MKV alternate the 440 and 880 Hz tracks. Check embedded cues at 1 and 7 seconds. Add VTT during playback, select it and seek to 3 seconds. Disable captions. Check both HLS and DASH levels under throttling.
3. On each device verify menus in both orientations, fullscreen enter and exit, PiP where available, touch targets, lock screen, app interruption and recovery. Confirm the original page scroll position and controls after close. Repeat in installed mode.
4. Test denied autoplay, interrupted audio, blocked decoder requests, offline segments and recovery. Inspect console and Network with service worker enabled and bypassed. For a large authorized file verify seek generates a new range and does not transfer the entire file.
5. Switch Lab sources and episodes rapidly, close during load and immediately reopen. Repeat 20 times. Check retained DOM, workers, audio contexts, heap trend, duplicate shortcuts and lingering audio. Compare history, resume and tracker state before and after Lab playback.
6. With an authorized test profile and test tracker, verify preferences, external handoff, previous and next episode, AniSkip, resume after close, watched threshold and progress sync. Repeat privately and after profile change. Confirm no writes for private or demo sessions.
