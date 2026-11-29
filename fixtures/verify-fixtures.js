"use strict";
/*
 * verify-fixtures.js — checks the VariTheory reference MIDI fixtures against
 * their ground-truth index, reading only the MIDI file bytes.
 *
 * For every fixture in the index this parses the Standard MIDI File from
 * scratch (no engine code, no generator state) and re-derives:
 *   - header format and PPQ (must match the pack constants in the index)
 *   - tempo, from the FF 51 meta event (microseconds per quarter note)
 *   - meter, from the FF 58 meta event (numerator, denominator as 2^dd)
 *   - the pitch-class set of the melodic tracks (note-ons on every channel
 *     except the drum channel, which the index names)
 * and compares each against the index. Any mismatch is a loud failure and the
 * process exits non-zero.
 *
 * Usage:
 *   node fixtures/verify-fixtures.js [path-to-index.json]
 * The index defaults to fixtures/fixtures.json next to this script; fixture
 * files are resolved relative to the index's directory. The optional path
 * argument exists so the negative-control test can verify a corrupted copy.
 *
 * Zero dependencies.
 */
const fs = require("fs");
const path = require("path");

const indexPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, "fixtures.json");
const baseDir = path.dirname(indexPath);
const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));

function parseSmf(buf) {
  let p = 0;
  const u8 = () => buf[p++];
  const u16 = () => (u8() << 8) | u8();
  const u32 = () => ((u8() << 24) | (u8() << 16) | (u8() << 8) | u8()) >>> 0;
  const tag = () => { const s = buf.toString("latin1", p, p + 4); p += 4; return s; };
  const vlq = () => { let v = 0, b; do { b = u8(); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };

  if (tag() !== "MThd") throw new Error("missing MThd header");
  const hlen = u32(); if (hlen !== 6) throw new Error("unexpected header length " + hlen);
  const format = u16(), ntrks = u16(), division = u16();

  let tempoUs = null, meter = null;
  const pitchClasses = new Set();
  const drumNotes = new Set();

  for (let t = 0; t < ntrks; t++) {
    if (tag() !== "MTrk") throw new Error("missing MTrk for track " + t);
    const tlen = u32();
    const end = p + tlen;
    let status = 0;
    while (p < end) {
      vlq(); // delta time — values not needed for ground truth
      let b = u8();
      if (b & 0x80) { status = b; } else { p--; } // running status
      if (status === 0xff) {
        const type = u8(), len = vlq(), start = p;
        if (type === 0x51 && len === 3) tempoUs = (u8() << 16) | (u8() << 8) | u8();
        else if (type === 0x58 && len === 4) meter = { numerator: u8(), denominator: 2 ** u8() };
        p = start + len;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vlq();
      } else {
        const kind = status & 0xf0, ch = status & 0x0f;
        const d1 = u8();
        if (kind !== 0xc0 && kind !== 0xd0) {
          const d2 = u8();
          if (kind === 0x90 && d2 > 0) {
            if (ch === 9) drumNotes.add(d1); else pitchClasses.add(d1 % 12);
          }
        }
      }
    }
    p = end;
  }
  return { format, division, tempoUs, meter, pitchClasses, drumNotes };
}

const eqSet = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
let failures = 0, checked = 0;

for (const f of index.fixtures) {
  checked++;
  const problems = [];
  let parsed;
  try {
    parsed = parseSmf(fs.readFileSync(path.join(baseDir, f.file)));
  } catch (e) {
    console.log(`FAIL ${f.file}: cannot parse — ${e.message}`);
    failures++;
    continue;
  }
  if (parsed.format !== index.engine.midiFormat)
    problems.push(`format: index says ${index.engine.midiFormat}, file has ${parsed.format}`);
  if (parsed.division !== index.engine.ppq)
    problems.push(`ppq: index says ${index.engine.ppq}, file has ${parsed.division}`);
  if (parsed.tempoUs == null) problems.push("tempo: no FF 51 meta event found");
  else {
    const bpm = Math.round(6e7 / parsed.tempoUs);
    if (bpm !== f.tempoBpm) problems.push(`tempo: index says ${f.tempoBpm} BPM, file encodes ${bpm} BPM (${parsed.tempoUs} us/qn)`);
  }
  if (!parsed.meter) problems.push("meter: no FF 58 meta event found");
  else if (parsed.meter.numerator !== f.meterNumerator || parsed.meter.denominator !== f.meterDenominator)
    problems.push(`meter: index says ${f.meter}, file encodes ${parsed.meter.numerator}/${parsed.meter.denominator}`);
  const pcs = [...parsed.pitchClasses].sort((a, b) => a - b);
  if (!eqSet(pcs, f.pitchClassNumbers))
    problems.push(`pitch classes: index says [${f.pitchClassNumbers}], file contains [${pcs}]`);
  if (parsed.drumNotes.size === 0) problems.push("drums: no note-ons on channel 10, but the pack records a drum stem");

  if (problems.length) {
    failures++;
    console.log(`FAIL ${f.file}:`);
    problems.forEach(pr => console.log("  - " + pr));
  } else {
    console.log(`PASS ${f.file} — ${f.root} ${f.scale}, ${f.tempoBpm} BPM, ${f.meter}, pitch classes [${pcs}]`);
  }
}

console.log(`\n${checked - failures}/${checked} fixtures match the ground-truth index.`);
if (failures) {
  console.error(`FIXTURE VERIFICATION FAILED: ${failures} fixture(s) disagree with the index.`);
  process.exit(1);
}
console.log("Fixture verification passed.");
