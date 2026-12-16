// URL resolution tests for plugin/src/restreamer.js. Run: npm test
// Hostnames are placeholders (example.org); no real endpoints.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULTS, HLS_JS_CDN_URL } from '../plugin/src/config.js';
import {
  slugifyName, classify, hlsUrl, resolve, hlsJsLibUrl, ensurePull,
} from '../plugin/src/restreamer.js';

const cfg = (over = {}) => ({ ...DEFAULTS, restreamerHost: 'restreamer.example.org', ...over });

test('slugifyName keeps bare names and derives names from URLs', () => {
  assert.equal(slugifyName('cam_1-north'), 'cam_1-north');
  assert.equal(slugifyName('rtsp://10.0.0.5:554/live/Cam.2'), 'cam-2');
  // The URL path is percent-encoded first, so a space becomes "20" in the name.
  assert.equal(slugifyName('rtsp://10.0.0.5:554/live/Cam 2'), 'cam-202');
  assert.equal(slugifyName('srt://host:9000'), 'srt-host-9000');
  assert.equal(slugifyName('!!!'), 'stream');
});

test('classify: direct HLS, raw pull protocols, bare names', () => {
  const direct = classify('https://media.example.org/a/index.m3u8?token=x');
  assert.equal(direct.direct, true);
  assert.equal(direct.url, 'https://media.example.org/a/index.m3u8?token=x');

  for (const scheme of ['rtsp', 'rtsps', 'srt', 'rtmp', 'rtmps']) {
    const c = classify(`${scheme}://cam.example.org/feed1`);
    assert.equal(c.kind, scheme);
    assert.equal(c.needsRestreamer, true);
    assert.equal(c.rawSource, `${scheme}://cam.example.org/feed1`);
    assert.equal(c.name, 'feed1');
  }

  const bare = classify('  uav1  ');
  assert.deepEqual(bare, { name: 'uav1', kind: 'name', direct: false, needsRestreamer: true, rawSource: null });
});

test('hlsUrl builds each mode, omitting default and blank ports', () => {
  assert.equal(hlsUrl('uav1', 'proxy', cfg()), 'https://restreamer.example.org/api/hls/proxy/uav1/index.m3u8?videoonly=1');
  assert.equal(hlsUrl('uav1', 'proxy', cfg({ videoOnly: false })), 'https://restreamer.example.org/api/hls/proxy/uav1/index.m3u8');
  assert.equal(hlsUrl('uav1', 'abr', cfg({ apiPort: '3000' })), 'https://restreamer.example.org:3000/hls/uav1/master.m3u8');
  assert.equal(hlsUrl('uav1', 'direct', cfg()), 'https://restreamer.example.org:8888/uav1/index.m3u8');
  assert.equal(hlsUrl('uav1', 'abr', cfg({ apiPort: '443' })), 'https://restreamer.example.org/hls/uav1/master.m3u8');
  assert.equal(hlsUrl('uav1', 'abr', cfg({ scheme: 'http', apiPort: '80' })), 'http://restreamer.example.org/hls/uav1/master.m3u8');
  // 443 is only "default" for https.
  assert.equal(hlsUrl('uav1', 'abr', cfg({ scheme: 'http', apiPort: '443' })), 'http://restreamer.example.org:443/hls/uav1/master.m3u8');
  // Unknown mode falls back to proxy.
  assert.equal(hlsUrl('uav1', 'bogus', cfg()), hlsUrl('uav1', 'proxy', cfg()));
});

test('resolve puts the selected mode first, then the rest without duplicates', () => {
  const r = resolve('rtsp://cam.example.org/live/uav1', cfg({ hlsMode: 'abr', apiPort: '3000' }));
  assert.equal(r.name, 'uav1');
  assert.equal(r.rawSource, 'rtsp://cam.example.org/live/uav1');
  assert.deepEqual(r.candidates.map((c) => c.url), [
    'https://restreamer.example.org:3000/hls/uav1/master.m3u8',
    'https://restreamer.example.org:3000/api/hls/proxy/uav1/index.m3u8?videoonly=1',
    'https://restreamer.example.org:8888/uav1/index.m3u8',
  ]);
  assert.ok(r.candidates.every((c) => c.transport === 'hls'));
});

test('resolve plays a direct .m3u8 without a Restreamer host', () => {
  const r = resolve('https://media.example.org/x/index.m3u8', cfg({ restreamerHost: '' }));
  assert.deepEqual(r.candidates, [{ transport: 'hls', url: 'https://media.example.org/x/index.m3u8' }]);
});

test('resolve throws when a Restreamer is needed but no host is set', () => {
  assert.throws(() => resolve('uav1', cfg({ restreamerHost: '' })), /No TAK Restreamer host configured/);
});

test('hlsJsLibUrl prefers the Restreamer copy, else the pinned CDN URL', () => {
  assert.equal(hlsJsLibUrl(cfg({ apiPort: '3000' })), 'https://restreamer.example.org:3000/static/hls.min.js');
  assert.equal(hlsJsLibUrl(cfg({ restreamerHost: '' })), HLS_JS_CDN_URL);
  assert.match(HLS_JS_CDN_URL, /hls\.js@\d+\.\d+\.\d+\//, 'CDN URL must pin an exact version');
});

test('ensurePull is a no-op unless enabled, and POSTs the raw source when enabled', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200 }; };
  try {
    assert.equal(await ensurePull('rtsp://cam.example.org/live/uav1', cfg()), 'uav1');
    assert.equal(calls.length, 0);

    const name = await ensurePull('rtsp://cam.example.org/live/uav1', cfg({ useOnDemandApi: true, apiKey: 'user-key' }));
    assert.equal(name, 'uav1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://restreamer.example.org/api/streams/uav1/pull');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.headers['X-API-Key'], 'user-key');
    assert.deepEqual(JSON.parse(calls[0].opts.body), { url: 'rtsp://cam.example.org/live/uav1' });

    // Bare names are never pulled.
    await ensurePull('uav1', cfg({ useOnDemandApi: true }));
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
