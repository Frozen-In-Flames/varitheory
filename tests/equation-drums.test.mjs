/* VariTheory Equation Drum Stem tests.
   The generator's contract: one expression per drum voice over the
   step index i, the steps per bar n and the bar index b; a value
   above 0 places a hit and the value is the velocity, clamped to
   [0.1, 0.95]; generation is deterministic, and the module's verify
   function is the oracle: a corrupted equation or a tampered note
   list must fail it (the negative controls at the end). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const EQ = require('../equation-drums.js');
const VT = require('../midi.js');

const DNB = EQ.PRESETS.find(p => p.id === 'dnb-two-step');
const GEN = { bars: 16, stepsPerBar: 16, beatsPerBar: 4 };
const canon = notes => notes
  .map(x => [Math.round(x.t * 1e6) / 1e6, x.m, Math.round(x.d * 1e6) / 1e6, Math.round(x.v * 1e6) / 1e6])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const sha = notes => createHash('sha256').update(JSON.stringify(canon(notes))).digest('hex');

/* ---------------- parser ---------------- */

test('parser: arithmetic, precedence, parentheses, unary minus', () => {
  assert.equal(EQ.evaluate('1 + 2 * 3'), 7);
  assert.equal(EQ.evaluate('(1 + 2) * 3'), 9);
  assert.equal(EQ.evaluate('10 % 3'), 1);
  assert.equal(EQ.evaluate('-3 + 1'), -2);
  assert.equal(EQ.evaluate('7 / 2'), 3.5);
});

test('parser: exponent is right-associative', () => {
  assert.equal(EQ.evaluate('2 ^ 3 ^ 2'), 512);
  assert.equal(EQ.evaluate('pow(2, 10)'), 1024);
});

test('parser: variables i, n, b and constant pi', () => {
  assert.equal(EQ.evaluate('i + n + b', { i: 1, n: 16, b: 2 }), 19);
  assert.ok(Math.abs(EQ.evaluate('pi') - Math.PI) < 1e-12);
  assert.equal(EQ.evaluate('i == n / 2', { i: 8, n: 16 }), 1);
  assert.equal(EQ.evaluate('i == n / 2', { i: 7, n: 14 }), 1);
});

test('parser: comparisons and logical operators yield 1 or 0', () => {
  assert.equal(EQ.evaluate('i % 2 == 0', { i: 4 }), 1);
  assert.equal(EQ.evaluate('i % 2 == 0', { i: 3 }), 0);
  assert.equal(EQ.evaluate('(i == 0 || i == 10) * 0.79', { i: 10 }), 0.79);
  assert.equal(EQ.evaluate('(i > 2 && i < 5) + !(i == 3)', { i: 3 }), 1);
  assert.equal(EQ.evaluate('i != 4', { i: 4 }), 0);
});

test('parser: functions, including floored mod distinct from %', () => {
  assert.equal(EQ.evaluate('abs(-4)'), 4);
  assert.equal(EQ.evaluate('floor(2.7) + ceil(2.1) + round(2.5)'), 2 + 3 + 3);
  assert.equal(EQ.evaluate('min(3, 7) + max(3, 7)'), 10);
  assert.equal(EQ.evaluate('mod(-1, 16)'), 15);
  assert.equal(EQ.evaluate('-1 % 16'), -1);
  assert.ok(Math.abs(EQ.evaluate('sin(pi / 2)') - 1) < 1e-12);
  assert.ok(Math.abs(EQ.evaluate('sqrt(2) ^ 2') - 2) < 1e-9);
});

test('parser: malformed equations throw with a position', () => {
  for (const bad of ['i +', '(i == 0', 'i * * 2', 'foo(1)', 'q + 1', 'sin(1, 2)', 'i ==', '1.2.3 + i', 'i $ 2']) {
    assert.throws(() => EQ.parse(bad), /position/, bad);
  }
});

/* ---------------- pattern rule ---------------- */

test('article fidelity: DnB Two-Step reproduces the source placement and velocities', () => {
  const { notes, errors } = EQ.generate({ bars: 1, stepsPerBar: 16, beatsPerBar: 4, equations: DNB.equations });
  assert.deepEqual(errors, []);
  const stepsOf = m => notes.filter(x => x.m === m).map(x => Math.round(x.t / 0.25));
  assert.deepEqual(stepsOf(36), [0, 10]);            // kick steps from the article's code
  assert.deepEqual(stepsOf(38), [4, 12]);            // snare steps
  assert.deepEqual(stepsOf(42), [0, 2, 4, 6, 8, 10, 12, 14]); // hats on even steps
  const velOf = m => notes.find(x => x.m === m).v;
  assert.equal(velOf(36), 0.79);                     // article velocity 100 of 127
  assert.equal(velOf(38), 0.79);
  assert.equal(velOf(42), 0.63);                     // article velocity 80 of 127
});

test('pattern rule: value above 0 sounds at that velocity, clamped; zero and negative are silent', () => {
  const { notes } = EQ.generate({
    bars: 1, stepsPerBar: 4, beatsPerBar: 4,
    equations: { kick: '0.5', snare: '2', hat: '0', clave: '-1' }
  });
  assert.equal(notes.length, 8); // kick and snare on all 4 steps, hat and clave silent
  assert.ok(notes.filter(x => x.m === 36).every(x => x.v === 0.5));
  assert.ok(notes.filter(x => x.m === 38).every(x => x.v === 0.95)); // clamped
});

test('pattern rule: non-finite values are silent, not errors', () => {
  const { notes, errors } = EQ.generate({
    bars: 1, stepsPerBar: 4, beatsPerBar: 4,
    equations: { kick: '1 / (i - 2)', snare: 'log(i - 1)', hat: '', clave: '0' }
  });
  assert.deepEqual(errors, []);
  assert.ok(notes.every(x => isFinite(x.t) && isFinite(x.v)));
});

test('every preset sounds in all four voices over 16 bars, with no errors', () => {
  for (const p of EQ.PRESETS) {
    const { notes, errors } = EQ.generate({ ...GEN, equations: p.equations });
    assert.deepEqual(errors, [], p.id);
    for (const m of [36, 38, 42, 75]) assert.ok(notes.some(x => x.m === m), p.id + ' pitch ' + m);
  }
});

test('contract: pitches, durations, velocity range and bar bounds hold in every meter', () => {
  for (const [n, bpb] of [[16, 4], [12, 3], [20, 5], [14, 3.5]]) {
    for (const p of EQ.PRESETS) {
      const { notes } = EQ.generate({ bars: 4, stepsPerBar: n, beatsPerBar: bpb, equations: p.equations });
      for (const x of notes) {
        assert.ok([36, 38, 42, 75].includes(x.m), p.id);
        assert.equal(x.d, 0.1);
        assert.ok(x.v >= 0.1 && x.v <= 0.95, p.id + ' velocity ' + x.v);
        assert.ok(x.t >= 0 && x.t < 4 * bpb, p.id + ' time ' + x.t);
        const stepPos = x.t / (bpb / n);
        assert.ok(Math.abs(stepPos - Math.round(stepPos)) < 1e-9, p.id + ' step alignment');
      }
    }
  }
});

test('bar index b varies the pattern across bars', () => {
  const eq = { kick: '0.8 * (b % 4 == 3 && i == 14)', snare: '', hat: '', clave: '' };
  const { notes } = EQ.generate({ bars: 8, stepsPerBar: 16, beatsPerBar: 4, equations: eq });
  assert.deepEqual(notes.map(x => x.t), [3 * 4 + 14 * 0.25, 7 * 4 + 14 * 0.25]);
});

/* ---------------- determinism ---------------- */

test('determinism: repeated generation is identical for every preset', () => {
  for (const p of EQ.PRESETS) {
    const a = EQ.generate({ ...GEN, equations: p.equations }).notes;
    const b = EQ.generate({ ...GEN, equations: p.equations }).notes;
    assert.deepEqual(a, b, p.id);
  }
});

test('golden: canonical pattern hashes match the pinned values', () => {
  const GOLDEN = {
    'dnb-two-step': 'fa49d469c6179a1aaee49f4badbac3424e8cb658152b0d2a330370db90b7399f',
    'four-on-the-floor': '3db37321f41eccff24b379df8924e35fa86cf0fbac437ca813a2a9f93a58b12a',
    'modular-cycles': 'd57b8c59e54455fc248fc6688ea7ad7f5565fb7de04680149ee5898528ed1a1d',
    'sine-field': '11117c5b7d4cf99f87b9e9a5fd040a91d4298f0e6b56045f6c042fd8babc72f3',
    'half-time': '1901abbd838df70a7edc1687d45d24272b129728e2666717fc2b0dfdb621d4f0'
  };
  for (const p of EQ.PRESETS) {
    const { notes } = EQ.generate({ ...GEN, equations: p.equations });
    assert.equal(sha(notes), GOLDEN[p.id], p.id);
  }
});

/* ---------------- SMF integration ---------------- */

test('integration: the generated stem exports through midi.js on channel 9', () => {
  const { notes } = EQ.generate({ ...GEN, equations: DNB.equations });
  const sc = { bpm: 174, meter: 4, tracks: { bass: [], chords: [], lead: [], drums: notes } };
  const buf = Buffer.from(VT.midiBytes(sc));
  assert.equal(buf.readUInt16BE(10), 5); // format 1, five tracks
  let p = 14, drumTrack = null;
  while (p < buf.length) {
    const len = buf.readUInt32BE(p + 4);
    const chunk = buf.subarray(p + 8, p + 8 + len);
    if (chunk.includes(Buffer.from('drums'))) drumTrack = chunk;
    p += 8 + len;
  }
  assert.ok(drumTrack, 'drums track present');
  let ons = 0, offs = 0;
  for (const byte of drumTrack) { if (byte === 0x99) ons++; if (byte === 0x89) offs++; }
  assert.equal(ons, notes.length);
  assert.equal(offs, notes.length);
});

/* ---------------- negative controls ---------------- */

test('negative control: a tampered note list fails verification', () => {
  const { notes } = EQ.generate({ ...GEN, equations: DNB.equations });
  assert.equal(EQ.verify({ ...GEN, equations: DNB.equations, notes }).ok, true);
  const pitchFlip = notes.map(x => ({ ...x }));
  pitchFlip[0] = { ...pitchFlip[0], m: pitchFlip[0].m === 36 ? 38 : 36 };
  assert.equal(EQ.verify({ ...GEN, equations: DNB.equations, notes: pitchFlip }).ok, false);
  const velTamper = notes.map(x => ({ ...x }));
  velTamper[3] = { ...velTamper[3], v: velTamper[3].v === 0.5 ? 0.6 : 0.5 };
  assert.equal(EQ.verify({ ...GEN, equations: DNB.equations, notes: velTamper }).ok, false);
  const dropped = notes.slice(1);
  assert.equal(EQ.verify({ ...GEN, equations: DNB.equations, notes: dropped }).ok, false);
});

test('negative control: a corrupted equation is reported and fails verification against the clean pattern', () => {
  const clean = EQ.generate({ ...GEN, equations: DNB.equations });
  const corruptEq = { ...DNB.equations, kick: '0.79 * (i == 0 || i ==' };
  const corrupt = EQ.generate({ ...GEN, equations: corruptEq });
  assert.equal(corrupt.errors.length, 1);
  assert.equal(corrupt.errors[0].voice, 'kick');
  assert.ok(corrupt.notes.every(x => x.m !== 36), 'corrupted voice is silent');
  assert.ok(corrupt.notes.length < clean.notes.length);
  assert.equal(EQ.verify({ ...GEN, equations: corruptEq, notes: clean.notes }).ok, false);
  assert.deepEqual(EQ.validateEquations(corruptEq).map(e => e.voice), ['kick']);
  assert.deepEqual(EQ.validateEquations(DNB.equations), []);
});

test('negative control: a semantically wrong equation fails verification', () => {
  const clean = EQ.generate({ ...GEN, equations: DNB.equations });
  const wrongEq = { ...DNB.equations, kick: '0.79 * (i == 0 || i == 11)' }; // step 11, not the article's 10
  assert.equal(EQ.verify({ ...GEN, equations: wrongEq, notes: clean.notes }).ok, false);
});
