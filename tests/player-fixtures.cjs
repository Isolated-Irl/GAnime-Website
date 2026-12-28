// node tests/player-fixtures.cjs   (requires FFmpeg in PATH)
// Completely synthetic test patterns, speech-free tones and timed text.
// Fail if the output directory already exists to avoid replacing files.
const { mkdirSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const dir = __dirname + '/player-media';
mkdirSync(dir);
function encode(...args) {
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], {cwd:dir, stdio:'inherit'});
}

writeFileSync(dir + '/test.srt', '1\n00:00:01,000 --> 00:00:04,000\nFirst cue\n\n2\n00:00:07,000 --> 00:00:10,000\nSecond cue\n');
writeFileSync(dir + '/test.vtt', 'WEBVTT\n\n00:00:03.000 --> 00:00:06.000\nExternal cue\n');
encode('-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration=12',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=12',
    '-c:v','libx264','-preset','veryfast','-g','48','-sc_threshold','0',
    '-c:a','aac','-movflags','+faststart','pattern.mp4');
encode('-i','pattern.mp4','-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=12',
    '-i','test.srt','-map','0:v','-map','0:a','-map','1:a','-map','2:s',
    '-c','copy','-c:a:1','aac','-metadata:s:a:0','language=eng','-metadata:s:a:0','title=Low tone',
    '-metadata:s:a:1','language=jpn','-metadata:s:a:1','title=High tone',
    '-metadata:s:s:0','language=eng','tracks.mkv');
encode('-i','pattern.mp4','-c:v','libvpx-vp9','-speed','5','-c:a','libopus','pattern.webm');
const variants = ['-i','pattern.mp4','-map','0:v','-map','0:a','-map','0:v','-map','0:a',
    '-c:v','libx264','-preset','veryfast','-g','48','-sc_threshold','0','-b:v:0','900k',
    '-filter:v:1','scale=320:180','-b:v:1','240k','-c:a','copy'];
encode(...variants,'-f','hls','-hls_time','2','-hls_playlist_type','vod',
    '-var_stream_map','v:0,a:0 v:1,a:1','-master_pl_name','master.m3u8','level%v.m3u8');
encode(...variants,'-f','dash','-seg_duration','2','-adaptation_sets',
    'id=0,streams=v id=1,streams=a','pattern.mpd');
