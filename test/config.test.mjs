// Deploy-time defaults (window.__TAKVV_DEFAULTS__) are served to every WebTAK client,
// so they must never supply the per-user API key. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('deploy defaults apply, but an apiKey in them is ignored', async () => {
  globalThis.window = { __TAKVV_DEFAULTS__: { restreamerHost: 'restreamer.example.org', apiKey: 'shared' } };
  try {
    const { getConfig } = await import('../plugin/src/config.js?deploy');
    const c = getConfig();
    assert.equal(c.restreamerHost, 'restreamer.example.org');
    assert.equal(c.apiKey, '');
  } finally {
    delete globalThis.window;
  }
});

test('a saved floating hls.js URL is upgraded to the pinned one', async () => {
  const store = { 'takvv.config.v1': JSON.stringify({ hlsJsUrl: 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js', apiKey: 'mine' }) };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  try {
    const { getConfig, HLS_JS_CDN_URL } = await import('../plugin/src/config.js?legacy');
    assert.equal(getConfig().hlsJsUrl, HLS_JS_CDN_URL);
    assert.equal(getConfig().apiKey, 'mine', 'a user-saved key still works');
  } finally {
    delete globalThis.localStorage;
  }
});
