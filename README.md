# WebTAK Video Viewer Plugin

Floating, resizable video windows for **RTSP / RTSPS / SRT / RTMP / HLS** feeds, layered
over the WebTAK map. Streams are played through your **TAK Restreamer** (MediaMTX), which
ingests the raw protocols and republishes each as browser-playable **HLS** or **WebRTC (WHEP)**.

Built for the ILWG CAP / VISTA stack.

---

## Why a Restreamer is required (read this first)

Browsers **cannot** play RTSP, RTSPS, SRT, or RTMP. There is no HTML5, MSE, or WebRTC path
that consumes those directly. The only way to show them in any web client (WebTAK included)
is a server-side gateway that repackages them. Your **TAK Restreamer (MediaMTX)** already does this:

| Source (ingest)                          | Restreamer republishes as        | Plugin plays                         |
|------------------------------------------|----------------------------------|--------------------------------------|
| `rtsp:// rtsps:// srt:// rtmp:// rtmps://` | HLS + WebRTC under a **path**    | `:8888/<path>/index.m3u8` or `:8889/<path>/whep` |
| A direct `…/index.m3u8`                  | (already HLS)                    | plays directly, no Restreamer needed |

So the plugin never touches a raw socket — it resolves every source to a Restreamer URL.

---

## Layout

```
plugin/
  plugin.json            Plugin manifest
  index.js               WebTAK entry shim (registration + fallback launch button)
  src/
    core.js              Framework-free singleton (window.TAKVideoViewer)
    config.js            Runtime config, persisted to localStorage
    restreamer.js        Source → HLS/WHEP URL resolver + on-demand MediaMTX API
    player.js            HLS (hls.js) + WHEP (WebRTC) playback, fallback + reconnect
    window-manager.js    Floating, draggable, resizable windows (+ grid mode, health readout)
    layout.js            Grid maths (2x2 for four feeds)
    health.js            Per-window bitrate / time-since-last-frame bookkeeping
    tak-video-library.js Reads TAK server video connections (/Marti/api/video)
    ui.js                Add-stream modal: Manual URL / TAK Library / Settings
    styles.js            Injected CSS (VISTA/ILWG theme)
demo/
  standalone.html        Test the whole engine WITHOUT WebTAK
```

---

## Try it now (no WebTAK needed)

```bash
cd "WebTAK-Plugin-VideoViewer"
python -m http.server 8080
# open http://localhost:8080/demo/standalone.html
```

Click **Open a public HLS test feed** to verify playback, dragging, and resizing.
Then set your Restreamer host and add a real `rtsp://` / `srt://` feed.

## Watching several feeds

- **Grid layout:** the &#8862; button on any window (or `TAKVideoViewer.setLayout('grid')`)
  tiles every open window edge to edge: one fills the screen, two sit side by side, three or
  four make a 2x2 wall (more feeds add rows/columns). Tiles follow browser resizes and
  re-tile when a window opens or closes. Press &#8862; again to put every window back where
  it was.
- **Stream health:** each window's bottom-left corner shows the received bitrate (last
  10 s) and the time since the last new frame. The readout turns amber after 5 s without a
  frame and red after 15 s. With hls.js the bitrate counts downloaded fragments; with the
  browser's built-in HLS it uses the decoder's byte counters, and shows `— kbps` where the
  browser has neither.
- Tests for both: `npm test` (`test/layout.test.mjs`, `test/health.test.mjs`).

## Configuration

Set via the **Settings** tab in the Add-Stream dialog, or programmatically:

```js
window.TAKVideoViewer.configure({
  restreamerHost: 'restreamer.example.org',   // placeholder: your Restreamer, no scheme/port
  scheme: 'https',
  apiPort: '',                 // blank = reverse-proxied on 443/80; '3000' = Flask directly
  mediamtxPort: 8888,          // only for hlsMode 'direct'
  hlsMode: 'proxy',            // 'proxy' | 'abr' | 'direct'
  apiKey: '',                  // the user's own X-API-Key (see Security below)
  useOnDemandApi: false,       // POST raw sources to /api/streams/{name}/pull
});
```

All settings persist in `localStorage` (`takvv.config.v1`).

## Security

- **API key is per user.** The Restreamer `X-API-Key` (needed for the TAK Library list and
  on-demand pulls) is entered by each user in **Settings** and kept only in that browser's
  `localStorage`. `install.sh` does not put a key into the bundle, and the plugin ignores an
  `apiKey` in deploy-time defaults, because the bundle is downloaded by every WebTAK client.
  Give each user (or group) their own key so one can be revoked without touching the rest.
  If an older install baked a key into the bundle, re-run `install.sh` and rotate that key.
  Playback itself does not need a key.
- **Lock down the HLS proxy.** The Restreamer's `/api/hls/proxy/…` endpoint (the default
  `hlsMode`) does not check credentials itself. Put the Restreamer behind a reverse proxy
  that restricts who can reach it (VPN/LAN only, client certificates, or SSO), and set
  `Access-Control-Allow-Origin` to your WebTAK origin rather than `*` where you can.
- **No real endpoints in the repo.** Hostnames in code, docs and the demo are placeholders
  (`restreamer.example.org`). Real values live in `.takvv-deploy.env` (gitignored) or in
  each user's Settings.
- **hls.js is pinned.** The CDN fallback is `hls.js@1.7.5` with a Subresource Integrity
  hash (`HLS_JS_VERSION` / `HLS_JS_CDN_INTEGRITY` in `plugin/src/config.js`). To upgrade,
  change both: `npm pack hls.js@<ver>`, then
  `openssl dgst -sha384 -binary package/dist/hls.min.js | openssl base64 -A`.

## Tests

```bash
npm test          # node --test: Restreamer URL resolution + config defaults
node build.js     # rebuild dist/ after any change under plugin/
```

## Public API (`window.TAKVideoViewer`)

| Method | Purpose |
|--------|---------|
| `.add()` | Open the Add-Stream dialog |
| `.open(source, title?)` | Open a window directly for a source |
| `.closeAll()` | Close every window |
| `.setLayout('grid' \| 'free')` / `.toggleLayout()` | Tile all windows (2x2 for four feeds) / back to floating |
| `.configure(patch)` / `.getConfig()` | Read/update config |
| `.showLaunchButton(label?)` | Floating launch button (used as WebTAK fallback) |

---

## Installing into WebTAK

WebTAK loads plugins listed in **`webtak-manifest.json`** via `loadScript()` — a classic
`<script>`, **not** an ES module. So the deployed artifact is a single self-contained bundle
built from `src/`:

```bash
node build.js            # -> dist/webtak-video-viewer.plugin.js  (classic-script IIFE)
```

Then, on the TAK Server:

```bash
sudo ./install.sh        # copies the bundle in + registers it in webtak-manifest.json
```

`install.sh` (idempotent, re-run after any WAR upgrade):
1. copies `dist/webtak-video-viewer.plugin.js` → `<webtak>/plugins/takvv-video-viewer/`
2. adds this entry to the manifest's `plugins` array:
   ```json
   { "path": "plugins/takvv-video-viewer/webtak-video-viewer.plugin.js", "title": "Video Viewer", "enabled": true }
   ```

It bakes in the Restreamer host settings only, never an API key (see **Security**).
It refuses to run if `webtak-manifest.json` is already invalid JSON (a broken manifest
disables *all* plugin loading), and backs the file up before editing.
`WEBTAK_DIR` defaults to `/opt/tak/extract/webtak` — override if yours differs.
If the extract directory (`/opt/tak/extract`, the parent of `WEBTAK_DIR`) doesn't exist yet,
`install.sh` first runs TAK Server's `setup-for-extracted-war.sh` (looked for in `/opt/tak/`
and `/opt/tak/utils/`; set `SETUP_EXTRACTED_WAR=/path/to/it` if it lives elsewhere) and
stops if that fails.
Uninstall with `sudo ./install.sh --remove`. Hard-refresh WebTAK (Ctrl-Shift-R) after either.

**Note on integration:** once loaded, the bundle's `boot()` runs and registers a real
sidebar tool via `window.WebTAK.plugin.registerPlugin()` (WebTAK 4.10's actual plugin API,
reverse-engineered from a live session + WebTAK's own bundle — not guessed). If that API
isn't present or registration fails for any reason, it falls back to a floating 📹 launch
button so the viewer stays usable regardless. `window.TAKVideoViewer` is always available.

### Dev / test without WebTAK

`plugin/` stays as ES modules for development; `demo/standalone.html` loads them directly
(see below). Only the built `dist/` bundle goes into WebTAK.

---

## Notes & limits

- **WHEP/WebRTC** uses a minimal non-trickle SDP exchange — works on LAN and most MediaMTX
  setups. Behind strict NAT you may need to configure ICE servers in MediaMTX.
- **hls.js** loads lazily from the Restreamer's `/static/hls.min.js`, falling back to a
  pinned, integrity-checked CDN copy (`config.hlsJsUrl`). If your WebTAK CSP blocks CDNs,
  point `hlsJsUrl` at a local copy, or rely on native HLS (Safari/iOS).
- **CORS**: the Restreamer must allow the WebTAK origin for HLS/WHEP fetches. MediaMTX:
  set `hlsAllowOrigin` / `webrtcAllowOrigin` (or `*`).
- Cross-origin **mixed content**: serve the Restreamer over HTTPS when WebTAK is HTTPS.
```
