"use strict";
/*
 * generate-fixtures.js — builds the VariTheory reference MIDI fixture pack.
 *
 * Loads the shipped engine exactly as published (../index.html plus the
 * ../midi.js module it delegates SMF writing to; both files are read, never
 * modified), stubs the browser globals the page expects, then
 * drives the engine the way its own UI does: set root / scale / tempo / meter,
 * resize() the drum grid, and compile("classic") with the drum stem on.
 * Each compile is exported through the engine's own toMidi() and written to
 * this directory, and fixtures.json is written with the ground truth for each
 * file: root, scale, tempo, meter, and the pitch-class set the scale formula
 * predicts (root + the seven formula steps, mod 12).
 *
 * Zero dependencies. Run: node fixtures/generate-fixtures.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const HERE = __dirname;
const html = fs.readFileSync(path.join(HERE, "..", "index.html"), "utf8");
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error("FAIL: no <script> block found in index.html"); process.exit(1); }
const engineSrc = m[1];
const midiSrc = fs.readFileSync(path.join(HERE, "..", "midi.js"), "utf8");

/* The fixture matrix: several roots x all six scales x four meters x three
 * tempos. Classic compile, 16 bars, drum stem enabled. */
const SPECS = [
  // all six scales at C, 4/4, 120 BPM
  { root: 0,  scale: "major",             bpm: 120, meter: 4 },
  { root: 0,  scale: "natural_minor",     bpm: 120, meter: 4 },
  { root: 0,  scale: "harmonic_minor",    bpm: 120, meter: 4 },
  { root: 0,  scale: "melodic_minor",     bpm: 120, meter: 4 },
  { root: 0,  scale: "dorian",            bpm: 120, meter: 4 },
  { root: 0,  scale: "phrygian_dominant", bpm: 120, meter: 4 },
  // root sweep in Ionian, 4/4, 120 BPM
  { root: 2,  scale: "major",             bpm: 120, meter: 4 },
  { root: 6,  scale: "major",             bpm: 120, meter: 4 },
  { root: 7,  scale: "major",             bpm: 120, meter: 4 },
  { root: 10, scale: "major",             bpm: 120, meter: 4 },
  // meter sweep
  { root: 4,  scale: "phrygian_dominant", bpm: 120, meter: 3 },
  { root: 7,  scale: "dorian",            bpm: 120, meter: 5 },
  { root: 2,  scale: "harmonic_minor",    bpm: 120, meter: 7 },
  // tempo sweep in C Ionian, 4/4
  { root: 0,  scale: "major",             bpm: 90,  meter: 4 },
  { root: 0,  scale: "major",             bpm: 160, meter: 4 }
];

const ROOT_SLUG = ["c", "csharp", "d", "dsharp", "e", "f", "fsharp", "g", "gsharp", "a", "asharp", "b"];
const fileName = sp =>
  `${ROOT_SLUG[sp.root]}-${sp.scale.replace(/_/g, "-")}-${sp.meter}-${sp.meter === 7 ? 8 : 4}-${sp.bpm}bpm.mid`;

/* ---- browser stubs: just enough for the page's top-level code to run ---- */
function makeEl() {
  return {
    innerHTML: "", textContent: "", value: "", checked: false, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, getAttribute() { return null; }, appendChild() {},
    addEventListener() {}, querySelector() { return makeEl(); }, querySelectorAll() { return []; }
  };
}
const sandbox = {
  console, setTimeout, clearTimeout, Blob, URL,
  document: {
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    createElement() { return makeEl(); },
    addEventListener() {},
    body: makeEl()
  },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  __specs: SPECS.map(sp => ({ ...sp, file: fileName(sp) })),
  __emit(file, bytes) { fs.writeFileSync(path.join(HERE, file), Buffer.from(bytes)); },
  __fail(msg) { console.error("FAIL: engine run failed:\n" + msg); process.exit(1); },
  __done(json) { sandbox.__result = JSON.parse(json); }
};
sandbox.window = sandbox;
vm.createContext(sandbox);

const driver = `
;(async () => {
  const out = [];
  for (const sp of __specs) {
    S.root = sp.root; S.scale = sp.scale; S.bpm = sp.bpm; S.meter = sp.meter;
    S.drums = true; S.mode = "classic"; S.score = null; resize();
    const sc = compile("classic");
    const bytes = new Uint8Array(await toMidi(sc).arrayBuffer());
    __emit(sp.file, Array.from(bytes));
    const pcs = [...new Set(SCALES[sp.scale].formula.slice(0, 7).map(f => (sp.root + f) % 12))].sort((a, b) => a - b);
    out.push({ file: sp.file, rootSemitone: sp.root, root: PN[sp.root], scaleKey: sp.scale,
               scale: SCALES[sp.scale].name, tempoBpm: sp.bpm, meterValue: sp.meter,
               pitchClassNumbers: pcs, pitchClasses: pcs.map(p => PN[p]), bars: sc.bars });
  }
  // Determinism baseline (the README's headline verification property):
  // the default state compiled twice must give byte-identical MIDI.
  const det = [];
  for (let i = 0; i < 2; i++) {
    S.root = 0; S.scale = "major"; S.bpm = 110; S.meter = 4; S.drums = true; S.mode = "classic"; S.score = null; resize();
    det.push(Array.from(new Uint8Array(await toMidi(compile("classic")).arrayBuffer())));
  }
  const deterministic = det[0].length === det[1].length && det[0].every((b, i) => b === det[1][i]);
  __done(JSON.stringify({ fixtures: out, deterministic }));
})().catch(e => __fail(e && e.stack || String(e)));
`;

// The page loads midi.js before its inline script; do the same so the
// engine's VariTheoryMidi global exists, as it does in the browser.
vm.runInContext(midiSrc, sandbox, { filename: "midi.js" });
vm.runInContext(engineSrc + driver, sandbox, { filename: "varitheory-engine.js" });

// The driver is async; wait for __done / process exit.
const t0 = Date.now();
(function wait() {
  if (sandbox.__result) {
    const { fixtures, deterministic } = sandbox.__result;
    if (!deterministic) { console.error("FAIL: determinism baseline broken — repeated compiles differ"); process.exit(1); }
    const index = {
      pack: "VariTheory reference MIDI fixtures",
      purpose: "Fixed ground truth for cross-tool validation: each file in this directory was produced by the shipped VariTheory engine at the settings recorded here, so other tools can check their own key, scale, tempo and meter handling against files whose correct answers are known.",
      generatedBy: "fixtures/generate-fixtures.js, driving the unmodified engine in ../index.html and ../midi.js",
      engine: {
        app: "VariTheory V18", mode: "classic", bars: 16, drumStem: true,
        midiFormat: 1, ppq: 480, drumChannel: 10,
        note: "Meter value 7 is 7/8; values 3, 4 and 5 are 3/4, 4/4 and 5/4. Pitch-class sets are the melodic tracks only (lead, chords, bass); the drum channel carries no pitch classes."
      },
      fixtures: fixtures.map(f => ({
        file: f.file, root: f.root, rootSemitone: f.rootSemitone,
        scale: f.scale, scaleKey: f.scaleKey, tempoBpm: f.tempoBpm,
        meter: f.meterValue === 7 ? "7/8" : `${f.meterValue}/4`,
        meterNumerator: f.meterValue, meterDenominator: f.meterValue === 7 ? 8 : 4,
        bars: f.bars, pitchClasses: f.pitchClasses, pitchClassNumbers: f.pitchClassNumbers
      }))
    };
    fs.writeFileSync(path.join(HERE, "fixtures.json"), JSON.stringify(index, null, 2) + "\n");
    console.log(`OK: ${fixtures.length} fixtures written, fixtures.json updated. Determinism baseline: byte-identical across repeated compiles.`);
  } else if (Date.now() - t0 > 60000) {
    console.error("FAIL: timed out waiting for the engine"); process.exit(1);
  } else setTimeout(wait, 25);
})();
