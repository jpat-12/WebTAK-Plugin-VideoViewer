// Per-window stream health: received bitrate and time since the last decoded frame.
// Pure bookkeeping (no DOM), so it is unit-tested in node; the window feeds it bytes
// from hls.js fragment loads and polls the <video> element once a second.
//
// Native HLS playback (Safari, and Chromium builds with built-in HLS) gives no fragment
// sizes, so there the bitrate comes from the element's decoded-byte counters instead
// (webkitVideoDecodedByteCount + webkitAudioDecodedByteCount) where the browser has them.

export const BITRATE_WINDOW_MS = 10000;   // bitrate = bytes received over the last 10 s
export const STALE_MS = 5000;             // amber after 5 s without a new frame
export const DEAD_MS = 15000;             // red after 15 s

export class StreamHealth {
  constructor() { this.reset(); }

  /** Forget everything (new connection / reload). */
  reset(now = Date.now()) {
    this._chunks = [];             // [{t, bytes}]
    this._since = now;             // when this connection started measuring
    this.lastFrameAt = null;
    this._frames = null;           // last decoded-frame count seen
    this._time = null;             // last currentTime seen
    this._decoded = null;          // last decoded-byte count seen
    this._netBytes = false;        // true once the player reports network bytes
  }

  /** A media chunk of `bytes` arrived over the network at `now` (hls.js). */
  addBytes(bytes, now = Date.now()) {
    if (!(bytes > 0)) return;
    if (!this._netBytes) { this._netBytes = true; this._chunks = []; }   // network bytes win
    this._chunks.push({ t: now, bytes });
    this._prune(now);
  }

  /**
   * Poll the player. `frames` is the decoded-frame count (null if the browser has no
   * counter); `time` is video.currentTime. Either one moving on counts as a new frame.
   * `decodedBytes` (null if unsupported) is used for the bitrate only when the player
   * reports no network bytes.
   */
  sample({ frames = null, time = null, decodedBytes = null } = {}, now = Date.now()) {
    if (decodedBytes != null) {
      const delta = this._decoded == null ? 0 : decodedBytes - this._decoded;
      if (delta > 0 && !this._netBytes) { this._chunks.push({ t: now, bytes: delta }); this._prune(now); }
      this._decoded = decodedBytes;   // a drop (new source) just re-baselines
    }
    const framesMoved = frames != null && this._frames != null && frames > this._frames;
    const timeMoved = time != null && this._time != null && time > this._time;
    if (framesMoved || timeMoved) this.lastFrameAt = now;
    if (frames != null) this._frames = frames;
    if (time != null) this._time = time;
  }

  /** A frame was presented right now (requestVideoFrameCallback). */
  noteFrame(now = Date.now()) { this.lastFrameAt = now; }

  /** Bits per second over the window, or null before any data arrived. */
  bitrateBps(now = Date.now()) {
    this._prune(now);
    if (!this._chunks.length) return null;
    const bytes = this._chunks.reduce((s, c) => s + c.bytes, 0);
    // Divide by the window, or by how long we've been measuring if that's shorter.
    const span = Math.max(1000, Math.min(BITRATE_WINDOW_MS, now - this._since));
    return (bytes * 8 * 1000) / span;
  }

  /** ms since the last new frame, or null if none has been seen yet. */
  sinceLastFrameMs(now = Date.now()) {
    return this.lastFrameAt == null ? null : Math.max(0, now - this.lastFrameAt);
  }

  /** 'ok' | 'stale' | 'dead' | 'waiting' (no frame yet). */
  level(now = Date.now()) {
    const ms = this.sinceLastFrameMs(now);
    if (ms == null) return 'waiting';
    if (ms >= DEAD_MS) return 'dead';
    if (ms >= STALE_MS) return 'stale';
    return 'ok';
  }

  _prune(now) {
    const cutoff = now - BITRATE_WINDOW_MS;
    while (this._chunks.length && this._chunks[0].t < cutoff) this._chunks.shift();
  }
}

export function formatBitrate(bps) {
  if (bps == null) return '— kbps';
  if (bps >= 1e6) return (bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1) + ' Mbps';
  return Math.round(bps / 1000) + ' kbps';
}

export function formatAge(ms) {
  if (ms == null) return 'no frames yet';
  if (ms < 1000) return 'frame <1s ago';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `frame ${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `frame ${m}m ${s % 60}s ago`;
  return `frame ${Math.floor(m / 60)}h ${m % 60}m ago`;
}
