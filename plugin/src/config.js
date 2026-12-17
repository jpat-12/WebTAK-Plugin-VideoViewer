// Plugin-wide configuration for the WebTAK Video Viewer.
//
// Overridable at runtime via TAKVideoViewer.configure({...}) and persisted to
// localStorage, so field users can point the plugin at their own TAK Video
// Restreamer without editing code.
//
// Backend: raytheonbbn/tak-video-restreamer — MediaMTX + a Flask API on :3000.
// Browser playback is HLS only (no WebRTC/WHEP). The Flask CORS proxy endpoint is
// the default because it sends Access-Control-Allow-Origin: * , which is what lets
// WebTAK (a different origin) embed the video. The Restreamer does not authenticate
// that endpoint itself; restrict it at your reverse proxy (see README "Security").
//
// The API key is per-user only: it comes from the Settings tab (this browser's
// localStorage), never from deploy-time defaults, so no shared key is ever shipped
// inside the plugin bundle that every WebTAK client downloads.

const STORAGE_KEY = 'takvv.config.v1';

// hls.js 1.7.5 from npm, served verbatim by jsDelivr. The integrity hash is the
// sha384 of dist/hls.min.js in the npm tarball. Bump both together.
export const HLS_JS_VERSION = '1.7.5';
export const HLS_JS_CDN_URL = `https://cdn.jsdelivr.net/npm/hls.js@${HLS_JS_VERSION}/dist/hls.min.js`;
export const HLS_JS_CDN_INTEGRITY = 'sha384-OYXwUsBNRex9vwWB4Qxhv5BJQXmysScivKT6Q/AC3xiCOcczxtUcVMrTZ4DbM7M2';

// Settings that must never come from deploy-time defaults (they'd be served to every client).
const PER_USER_ONLY = ['apiKey'];

// Earlier builds saved this floating-version URL into localStorage; upgrade it to the pinned one.
const LEGACY_HLS_JS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';

export const DEFAULTS = {
  // Restreamer host WITHOUT scheme/port, e.g. "restreamer.example.org".
  restreamerHost: '',
  scheme: 'https',            // 'https' | 'http'

  // Flask API + HLS proxy + ABR playlists. Blank = reverse-proxied on 443/80
  // (e.g. https://restreamer.example.org). Use 3000 to hit Flask directly.
  apiPort: '',
  mediamtxPort: 8888,         // MediaMTX native HLS (used only by hlsMode 'direct')

  // Which HLS URL to play:
  //   'proxy'  -> :apiPort/api/hls/proxy/{name}/index.m3u8   (CORS *, recommended)
  //   'abr'    -> :apiPort/hls/{name}/master.m3u8            (adaptive bitrate)
  //   'direct' -> :mediamtxPort/{name}/index.m3u8            (MediaMTX native; may lack CORS)
  hlsMode: 'proxy',

  // Drop the audio track from proxy playback (?videoonly=1). Lighter; matches the wall.
  videoOnly: true,

  // API key (X-API-Key) — needed to list streams (TAK Library) and to pull external sources.
  // Per-user: set in Settings, stored only in this browser. Ignored in deploy defaults.
  apiKey: '',

  // When a raw rtsp/rtsps/srt/rtmp URL is added, POST it to /api/streams/{name}/pull
  // so the server pulls it. Requires apiKey.
  useOnDemandApi: false,

  // hls.js fallback URL, used if window.Hls is absent and the Restreamer's /static copy
  // can't be loaded. Pinned to an exact version and checked with Subresource Integrity
  // (HLS_JS_CDN_INTEGRITY) when it is this default URL.
  hlsJsUrl: HLS_JS_CDN_URL,

  // TAK server base for reading the video library (VideoConnections). Blank = current origin.
  takServerBase: '',

  // Reconnect backoff for a dropped stream (ms).
  retryDelayMs: 4000,
};

let current = load();

// Deploy-time defaults injected by install.sh as `window.__TAKVV_DEFAULTS__ = {...}`
// (prepended to the served bundle) so operators never have to open Settings.
function deployDefaults() {
  let d = {};
  try { d = (typeof window !== 'undefined' && window.__TAKVV_DEFAULTS__) || {}; }
  catch { return {}; }
  const out = { ...d };
  for (const k of PER_USER_ONLY) delete out[k];
  return out;
}

// Precedence: built-in DEFAULTS < install.sh deploy defaults < the user's saved settings.
function load() {
  const base = { ...DEFAULTS, ...deployDefaults() };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) : {};
    if (saved.hlsJsUrl === LEGACY_HLS_JS_URL) delete saved.hlsJsUrl;
    return { ...base, ...saved };
  } catch {
    return base;
  }
}

export function getConfig() {
  return { ...current };
}

export function setConfig(patch) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* private mode / quota — keep in-memory only */
  }
  return getConfig();
}
