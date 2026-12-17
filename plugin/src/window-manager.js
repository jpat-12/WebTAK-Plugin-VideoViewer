// Floating, draggable, resizable video windows layered over the WebTAK map.
//
// Each window owns a <video> + a Player. Resizing uses native CSS `resize: both`;
// dragging is handled via pointer events on the title bar. Windows cascade on open,
// clamp to the viewport, and bring-to-front on interaction.
//
// Grid mode (toggle with the grid button on any window, or TAKVideoViewer.setLayout('grid'))
// tiles every open window edge to edge, 2x2 for four feeds; switching back restores each
// window's free position and size. Each window shows its stream health (received bitrate
// and time since the last frame) in the bottom-left corner.

import { Player } from './player.js';
import { gridRects, viewportArea } from './layout.js';
import { StreamHealth, formatBitrate, formatAge } from './health.js';

const STATE_LABEL = { live: 'LIVE', connecting: 'Connecting', error: 'Offline', connecting_: 'Connecting' };

export class VideoWindowManager {
  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'takvv-root';
    document.body.appendChild(this.root);
    this.windows = new Set();
    this._z = 10;
    this._cascade = 0;
    this.layout = 'free';
    this._onResize = () => this._applyGrid();
  }

  /** @param {{title?:string, source:string}} opts */
  open({ title, source }) {
    const win = new VideoWindow(this, { title: title || source, source });
    this.windows.add(win);
    const offset = (this._cascade++ % 6) * 28;
    win.moveTo(60 + offset, 70 + offset);
    win.bringToFront();
    win.play();
    if (this.layout === 'grid') { win.saveFreeRect(); this._applyGrid(); }
    return win;
  }

  bringToFront(win) { win.el.style.zIndex = String(++this._z); }

  remove(win) {
    this.windows.delete(win);
    if (this.layout === 'grid') this._applyGrid();
  }

  closeAll() { [...this.windows].forEach((w) => w.close()); }

  /** 'free' (floating windows) or 'grid' (tiled wall, 2x2 for four feeds). */
  setLayout(mode) {
    const next = mode === 'grid' ? 'grid' : 'free';
    if (next === this.layout) return this.layout;
    this.layout = next;
    this.root.classList.toggle('takvv-grid-mode', next === 'grid');
    if (next === 'grid') {
      this.windows.forEach((w) => w.saveFreeRect());
      window.addEventListener('resize', this._onResize);
      this._applyGrid();
    } else {
      window.removeEventListener('resize', this._onResize);
      this.windows.forEach((w) => w.restoreFreeRect());
    }
    return this.layout;
  }

  toggleLayout() { return this.setLayout(this.layout === 'grid' ? 'free' : 'grid'); }

  _applyGrid() {
    if (this.layout !== 'grid') return;
    const wins = [...this.windows];
    const rects = gridRects(wins.length, viewportArea(window.innerWidth, window.innerHeight));
    wins.forEach((w, i) => w.setRect(rects[i]));
  }
}

class VideoWindow {
  constructor(manager, { title, source }) {
    this.manager = manager;
    this.source = source;

    const el = document.createElement('div');
    el.className = 'takvv-win';
    el.innerHTML = `
      <div class="takvv-bar">
        <span class="takvv-dot"></span>
        <span class="takvv-title"></span>
        <button class="takvv-btn takvv-grid" title="Grid layout on/off">&#8862;</button>
        <button class="takvv-btn takvv-reload" title="Reconnect">&#10227;</button>
        <button class="takvv-btn takvv-mute" title="Mute/unmute">&#128264;</button>
        <button class="takvv-btn takvv-min" title="Minimize">&#8211;</button>
        <button class="takvv-btn takvv-close" title="Close">&#10005;</button>
      </div>
      <div class="takvv-body">
        <video playsinline muted></video>
        <div class="takvv-status">Connecting…</div>
        <div class="takvv-health waiting"></div>
      </div>`;
    this.el = el;
    this.titleEl = el.querySelector('.takvv-title');
    this.dotEl = el.querySelector('.takvv-dot');
    this.statusEl = el.querySelector('.takvv-status');
    this.video = el.querySelector('video');
    this.healthEl = el.querySelector('.takvv-health');
    this.titleEl.textContent = title;
    this.titleEl.title = source;
    this.health = new StreamHealth();

    manager.root.appendChild(el);
    this._wireControls();
    this._wireDrag();
    this._startHealth();
    el.addEventListener('pointerdown', () => manager.bringToFront(this));
  }

  _wireControls() {
    this.el.querySelector('.takvv-close').addEventListener('click', () => this.close());
    this.el.querySelector('.takvv-grid').addEventListener('click', () => this.manager.toggleLayout());
    this.el.querySelector('.takvv-reload').addEventListener('click', () => this.play());
    this.el.querySelector('.takvv-min').addEventListener('click', () => this.el.classList.toggle('takvv-min'));
    const muteBtn = this.el.querySelector('.takvv-mute');
    muteBtn.addEventListener('click', () => {
      this.video.muted = !this.video.muted;
      muteBtn.innerHTML = this.video.muted ? '&#128264;' : '&#128266;';
    });
  }

  _wireDrag() {
    const bar = this.el.querySelector('.takvv-bar');
    let sx, sy, ox, oy, dragging = false;
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.takvv-btn')) return;   // don't drag when hitting a control
      if (this.manager.layout === 'grid') return;   // tiles stay put in grid mode
      dragging = true;
      bar.setPointerCapture(e.pointerId);
      sx = e.clientX; sy = e.clientY;
      const r = this.el.getBoundingClientRect();
      ox = r.left; oy = r.top;
    });
    bar.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.moveTo(ox + (e.clientX - sx), oy + (e.clientY - sy));
    });
    const end = (e) => { if (dragging) { dragging = false; try { bar.releasePointerCapture(e.pointerId); } catch {} } };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }

  moveTo(x, y) {
    const maxX = window.innerWidth - 80;
    const maxY = window.innerHeight - 40;
    this.el.style.left = Math.min(Math.max(0, x), maxX) + 'px';
    this.el.style.top = Math.min(Math.max(0, y), maxY) + 'px';
  }

  /** Place the window at an exact rect (grid mode). */
  setRect({ left, top, width, height }) {
    Object.assign(this.el.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
  }

  /** Remember the free-mode position/size so leaving grid mode puts the window back. */
  saveFreeRect() {
    const { left, top, width, height } = this.el.style;
    this._freeRect = { left, top, width, height };
  }

  restoreFreeRect() {
    if (this._freeRect) Object.assign(this.el.style, this._freeRect);
  }

  bringToFront() { this.manager.bringToFront(this); }

  play() {
    if (this.player) this.player.destroy();
    this.health.reset();
    this._renderHealth();
    this.player = new Player(this.video, this.source, {
      onStatus: ({ state, detail }) => this._setStatus(state, detail),
      onBytes: (n) => this.health.addBytes(n),
    });
    this.player.start();
  }

  // Poll once a second: a decoded-frame counter or currentTime moving on counts as a
  // new frame. requestVideoFrameCallback (Chromium/Safari) marks frames exactly.
  _startHealth() {
    const v = this.video;
    this._healthTimer = setInterval(() => {
      const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
      const frames = q ? q.totalVideoFrames : (typeof v.webkitDecodedFrameCount === 'number' ? v.webkitDecodedFrameCount : null);
      const decodedBytes = typeof v.webkitVideoDecodedByteCount === 'number'
        ? v.webkitVideoDecodedByteCount + (v.webkitAudioDecodedByteCount || 0) : null;
      this.health.sample({ frames, time: v.currentTime, decodedBytes });
      this._renderHealth();
    }, 1000);
    if (typeof v.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        if (this._closed) return;
        this.health.noteFrame();
        v.requestVideoFrameCallback(onFrame);
      };
      v.requestVideoFrameCallback(onFrame);
    }
  }

  _renderHealth() {
    const now = Date.now();
    this.healthEl.textContent = `${formatBitrate(this.health.bitrateBps(now))} · ${formatAge(this.health.sinceLastFrameMs(now))}`;
    this.healthEl.className = 'takvv-health ' + this.health.level(now);
  }

  _setStatus(state, detail) {
    this.dotEl.className = 'takvv-dot ' + state;
    if (state === 'live') {
      this.statusEl.classList.add('hidden');
    } else {
      this.statusEl.classList.remove('hidden');
      this.statusEl.textContent = detail || STATE_LABEL[state] || state;
    }
  }

  close() {
    this._closed = true;
    clearInterval(this._healthTimer);
    if (this.player) this.player.destroy();
    this.el.remove();
    this.manager.remove(this);
  }
}
