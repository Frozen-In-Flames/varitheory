/* VariTheory SMF compiler tests.
   Golden provenance: the sha256 below was produced by the original inline
   implementation in index.html at commit 390219d, before extraction. The
   extracted module must reproduce it byte for byte. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const VT = require('../midi.js');

const FIXTURE = { bpm: 120, meter: 4, tracks: { lead: [{ m: 60, t: 0, d: 1, v: .8 }, { m: 64, t: 1, d: .5 }], chords: [{ m: 57, t: 0, d: 2 }], bass: [{ m: 36, t: 0, d: 1 }], drums: [{ m: 36, t: 0, d: .25 }, { m: 42, t: .5, d: .25 }] } };
const bytes = () => Buffer.from(VT.midiBytes(FIXTURE));

function tracks(buf) {
  const out = [];
  let p = 14;
  while (p < buf.length) {
    assert.equal(buf.toString('ascii', p, p + 4), 'MTrk');
    const len = buf.readUInt32BE(p + 4);
    out.push(buf.subarray(p + 8, p + 8 + len));
    p += 8 + len;
  }
  return out;
}

test('golden: byte-identical to the pre-extraction inline implementation', () => {
  assert.equal(createHash('sha256').update(bytes()).digest('hex'),
    '3bb1c46a76496a8f046fd8df73895e4fd2715d989bda1611da8bf1f345d1ddf6');
});

test('header: SMF format 1, 5 tracks, PPQ 480 (fif-smf-1)', () => {
  const b = bytes();
  assert.equal(b.toString('ascii', 0, 4), 'MThd');
  assert.equal(b.readUInt16BE(8), 1);
  assert.equal(b.readUInt16BE(10), 5);
  assert.equal(b.readUInt16BE(12), 480);
});

test('conductor track: named Tempo, tempo and time signature at tick 0', () => {
  const [conductor] = tracks(bytes());
  assert.ok(conductor.includes(Buffer.from('Tempo')));
  const i = conductor.indexOf(Buffer.from([0xff, 0x51, 0x03]));
  assert.ok(i >= 0);
  assert.equal(conductor.readUIntBE(i + 3, 3), 500000); // 120 BPM
  const j = conductor.indexOf(Buffer.from([0xff, 0x58, 0x04]));
  assert.ok(j >= 0);
  assert.equal(conductor[j + 3], 4); // meter numerator
});

test('stem tracks are named and on their contract channels', () => {
  const t = tracks(bytes());
  const names = ['bass', 'chords', 'lead', 'drums'];
  names.forEach((n, i) => assert.ok(t[i + 1].includes(Buffer.from(n)), n));
  const has = (trk, byte) => trk.includes(byte);
  assert.ok(has(t[3], 0x90) && has(t[3], 0x80)); // lead ch 0
  assert.ok(has(t[2], 0x91));                    // chords ch 1
  assert.ok(has(t[1], 0x92));                    // bass ch 2
  assert.ok(has(t[4], 0x99) && has(t[4], 0x89)); // drums ch 9
  assert.ok(t[2].includes(Buffer.from([0xc1, 4])));   // chords program 4
  assert.ok(t[1].includes(Buffer.from([0xc2, 38])));  // bass program 38
  assert.ok(t[3].includes(Buffer.from([0xc0, 80])));  // lead program 80
});

test('every note on is paired with a note off', () => {
  const lead = tracks(bytes())[3];
  let ons = 0, offs = 0;
  for (const b of lead) { if (b === 0x90) ons++; if (b === 0x80) offs++; }
  assert.equal(ons, 2);
  assert.equal(offs, 2);
});

test('vlq encoding', () => {
  assert.deepEqual(VT.vlq(0), [0]);
  assert.deepEqual(VT.vlq(127), [127]);
  assert.deepEqual(VT.vlq(128), [0x81, 0x00]);
  assert.deepEqual(VT.vlq(480), [0x83, 0x60]);
});
