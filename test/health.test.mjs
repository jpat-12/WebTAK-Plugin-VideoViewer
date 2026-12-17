// Stream health bookkeeping: bitrate window and time since the last frame. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamHealth, formatBitrate, formatAge, BITRATE_WINDOW_MS } from '../plugin/src/health.js';

test('bitrate is bytes over the last 10 s (or since connect, if shorter)', () => {
  const h = new StreamHealth();
  h.reset(0);
  assert.equal(h.bitrateBps(500), null);
  h.addBytes(250000, 1000);
  h.addBytes(250000, 2000);
  assert.equal(h.bitrateBps(2000), 2e6);                 // 500 kB in 2 s = 2 Mbit/s
  h.addBytes(0, 3000);                                   // ignored
  assert.equal(h.bitrateBps(BITRATE_WINDOW_MS), 400000); // full window: 500 kB / 10 s
  assert.equal(h.bitrateBps(11500), 200000);             // first chunk aged out
  assert.equal(h.bitrateBps(20000), null);               // nothing recent
});

test('a moving frame counter or currentTime counts as a new frame', () => {
  const h = new StreamHealth();
  h.reset(0);
  h.sample({ frames: 10, time: 1 }, 1000);
  assert.equal(h.sinceLastFrameMs(1000), null, 'first sample is only a baseline');
  assert.equal(h.level(1000), 'waiting');
  h.sample({ frames: 40, time: 2 }, 2000);
  assert.equal(h.sinceLastFrameMs(2500), 500);
  h.sample({ frames: 40, time: 2 }, 3000);               // frozen
  assert.equal(h.sinceLastFrameMs(3000), 1000);
  h.sample({ frames: null, time: 2.5 }, 4000);           // no counter, time still moves
  assert.equal(h.sinceLastFrameMs(4000), 0);
  assert.equal(h.level(8000), 'ok');
  assert.equal(h.level(9000), 'stale');
  assert.equal(h.level(19000), 'dead');
  h.noteFrame(19000);
  assert.equal(h.level(19000), 'ok');
});

test('reset clears a previous connection', () => {
  const h = new StreamHealth();
  h.reset(0);
  h.addBytes(1000, 0);
  h.noteFrame(0);
  h.reset(5000);
  assert.equal(h.bitrateBps(5000), null);
  assert.equal(h.sinceLastFrameMs(5000), null);
});

test('formatting', () => {
  assert.equal(formatBitrate(null), '— kbps');
  assert.equal(formatBitrate(640000), '640 kbps');
  assert.equal(formatBitrate(2.45e6), '2.5 Mbps');
  assert.equal(formatBitrate(12.4e6), '12 Mbps');
  assert.equal(formatAge(null), 'no frames yet');
  assert.equal(formatAge(300), 'frame <1s ago');
  assert.equal(formatAge(4200), 'frame 4s ago');
  assert.equal(formatAge(125000), 'frame 2m 5s ago');
  assert.equal(formatAge(3 * 3600e3 + 60e3), 'frame 3h 1m ago');
});

test('native playback: bitrate from decoded-byte counters, until network bytes arrive', () => {
  const h = new StreamHealth();
  h.reset(0);
  h.sample({ decodedBytes: 100000 }, 1000);              // baseline only
  assert.equal(h.bitrateBps(1000), null);
  h.sample({ decodedBytes: 350000 }, 2000);              // +250 kB
  assert.equal(h.bitrateBps(2000), 1e6);                 // 250 kB over 2 s
  h.sample({ decodedBytes: 5000 }, 3000);                // counter reset (new source): re-baseline
  assert.equal(h.bitrateBps(3000), (250000 * 8 * 1000) / 3000);
  h.addBytes(300000, 3000);                              // hls.js reports network bytes
  h.sample({ decodedBytes: 900000 }, 3000);              // decoded counter now ignored
  assert.equal(h.bitrateBps(3000), 800000);
});
