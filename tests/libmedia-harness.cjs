// Controlled authorized-media fault harness (no third-party media).
// Generates local testsrc+sine fixtures with ffmpeg, serves them with
// deterministic fault modes, and exercises HTTP range / interrupted /
// slow / subtitle-failure behaviour at the network layer. This does
// NOT execute Libmedia; engine playback comparison needs a browser
// (see LIBMEDIA-UPSTREAM.md). Sustained mode: node tests/libmedia-harness.cjs --sustained-minutes=25
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ganime-libmedia-'));
const media = path.join(dir, 'fixture.mkv');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=60',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=60',
  '-f', 'lavfi', '-i', 'sine=frequency=880:duration=60',
  '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'veryfast',
  '-g', '48', '-c:a', 'aac', '-shortest', media], { stdio: 'ignore' });
const data = fs.readFileSync(media);
let dropsLeft = 2;
const log = [];
const server = http.createServer((req, res) => {
  const mode = req.url.split('/')[1] || 'ok';
  log.push({ mode, range: req.headers.range || null });
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  if (mode === 'subtitle404') { res.writeHead(404); return res.end('nope'); }
  if (mode === 'slow') {
    res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': data.length });
    let i = 0; const t = setInterval(() => {
      if (i >= data.length) { clearInterval(t); return res.end(); }
      res.write(data.subarray(i, i + 16384)); i += 16384;
    }, 100); req.on('close', () => clearInterval(t)); return;
  }
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  if (mode === 'ignore-range' || !m) {
    res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': data.length });
    return res.end(data);
  }
  const start = Number(m[1]); const end = m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
  res.writeHead(206, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes',
    'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Content-Length': end - start + 1 });
  if (mode === 'drop' && dropsLeft-- > 0) {
    res.write(data.subarray(start, start + 32768), () => res.socket.destroy());
    return;
  }
  res.end(data.subarray(start, end + 1));
});

async function rangeFetch(base, mode, start, end) {
  const r = await fetch(`${base}/${mode}/fixture.mkv`, { headers: { Range: `bytes=${start}-${end}` } });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, contentRange: r.headers.get('content-range'), bytes: buf.length };
}
async function main() {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const results = {};
  results.range206 = await rangeFetch(base, 'ok', 0, 65535);
  results.seekRanges = [];
  for (const at of [0, 0.5, 0.9, 0.05]) {
    const s = Math.floor(data.length * at);
    results.seekRanges.push(await rangeFetch(base, 'ok', s, s + 65535));
  }
  results.ignoreRange200 = await rangeFetch(base, 'ignore-range', 100000, 165535);
  // Interrupted transfer: client-side resume from next unread byte,
  // requiring 206 + matching Content-Range (PR #85 contract).
  let received = 0, attempts = 0;
  while (received < 262144 && attempts < 6) {
    attempts++;
    try {
      const r = await fetch(`${base}/drop/fixture.mkv`, { headers: { Range: `bytes=${received}-${262143}` } });
      if (received > 0 && !(r.status === 206 && (r.headers.get('content-range') || '').startsWith(`bytes ${received}-`))) {
        throw Error('resume offset mismatch: ' + r.status + ' ' + r.headers.get('content-range'));
      }
      received += Buffer.from(await r.arrayBuffer()).length;
    } catch (e) { if (attempts >= 6) throw e; }
  }
  results.interruptedResume = { received, attempts };
  const sub = await fetch(`${base}/subtitle404/sub.srt`);
  results.subtitle404 = sub.status;
  const sustainedMin = Number((process.argv.find(a => a.startsWith('--sustained-minutes=')) || '').split('=')[1] || 0);
  if (sustainedMin > 0) {
    const until = Date.now() + sustainedMin * 60000; let cycles = 0, bytes = 0;
    while (Date.now() < until) {
      const s = Math.floor(Math.random() * (data.length - 65536));
      const r = await rangeFetch(base, 'ok', s, s + 65535);
      if (r.status !== 206) throw Error('sustained range failed ' + r.status);
      cycles++; bytes += r.bytes;
      await new Promise(r2 => setTimeout(r2, 1000));
    }
    results.sustainedNetwork = { minutes: sustainedMin, cycles, bytes, note: 'network-layer only, not engine playback' };
  }
  console.log(JSON.stringify({ fixtureBytes: data.length, results, requests: log.length }, null, 2));
  server.close();
}
main().catch(e => { console.error(e); server.close(); process.exitCode = 1; });
