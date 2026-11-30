# VariTheory V18

A music theory laboratory and offline score compiler. Pure HTML, CSS, and JavaScript: no dependencies, no build step, and no network calls in operation.

## Live demonstration

- [VariTheory](https://frozen-in-flames.github.io/varitheory/): the full application, running in the browser.

The application also runs fully offline: download `index.html` and open it in any browser.

## What it does

VariTheory teaches music theory by letting you build with it. Six lessons plus a library:

1. **Rhythm & Grid** — step sequencer with 4/4, 3/4, 5/4 and 7/8 meters, BPM control, and the Syncopation Pocket Challenge mini-game. The grid also feeds the drum stem in Lesson 5.
2. **Pitch & Scales** — all 12 roots, six scale systems (Ionian, Aeolian, Harmonic Minor, Melodic Minor, Dorian, Phrygian Dominant) built from interval formulas, degree names and frequencies, and the Functional Degree Hunter mini-game.
3. **Harmony & Cadences** — chord library (triads and seventh chords) with inversions, an 8-shape cadence bank with finality ratings, the Nashville Number System in every key, and the Blind Cadence Detective mini-game.
4. **Expression & Form** — envelope sculptor (waveform, lowpass cutoff, attack) and three form templates: Radio Verse-Chorus-Bridge (36 bars), Standard 12-Bar Blues, and Cinematic Ternary (24 bars).
5. **Score & Piano Roll** — a deterministic score compiler. Arrange and compose from your lesson settings, mutate the lead with a scale-locked variation engine, edit notes directly in the piano roll with undo/redo, and export Standard MIDI File (drums on channel 10) or 16-bit stereo WAV rendered offline. The drum stem is cadence-driven: your Lesson 1 grid is the seed pattern and it varies bar by bar with the cadence shift and the meter pocket, in both Classic and Form-driven compiles. V18 adds a second drum stem source, the Equation Drum Stem: one mathematical expression per drum voice (kick, snare, hat, clave) over the step index i, the steps per bar n and the bar index b, evaluated by a deterministic parser in `equation-drums.js`. A value above 0 places the hit and sets its velocity. Five preset equation sets ship, and a custom mode lets you edit the four equations as text.
6. **Rig, Mixer & FX** — nine virtual instrument presets ported from the v14 rig, a per-stem mixer (volume, pan, mute, solo), an insert FX rack with style presets, and a bring-your-own-sample instrument loader.
7. **Library & Log** — the complete music theory reference text, a persistent notes pad, and the full engineering change log from v0 to V16.

Progress, settings, grid, mixer, FX, score and notes autosave in the browser. Save/Load project in the header gives you a portable JSON backup. A loaded sample is not stored in the project file.

## Composition model

The primary compile path is 100% deterministic: the score is the exact mathematical result of the root, scale, tempo, meter and cadence cycle you dialed in. Mutation is a separate, optional action that varies only the lead, and every mutated note stays inside the active scale.

## Equation Drum Stem

V18's second drum stem source implements the pattern-generation half of the concept in Aries Hilton's "Aero-Grit Generator" article (The Astral Gateway, 18 Nov 2025): equations deciding a drum pattern, exported as MIDI. The first preset, DnB Two-Step, restates the article's own placement as equations (kick on steps 0 and 10, snare on 4 and 12, hats on even steps, velocities in the article's 100 : 100 : 80 ratio; the article's tempo is 174 BPM, and the mode follows whatever tempo you set). The article's ten synthesis equations (sine sweep, sawtooth, pink-noise filter, tanh and arctan saturation, Butterworth filter, sidechain ducking, bus mixing, hard limiting) are not ported: VariTheory already synthesizes its drum voices in its audio engine, so the equations are applied where the app had a gap, pattern generation.

## Verification

V16 is the build that was exercised end to end in the Claude.ai demo environment across keys, scales, meters and modes, and re-verified mechanically after the version bump: data parity against the v14 source data, deterministic MIDI output (byte-identical across repeated compiles), mutation invariants over repeated runs, form-template note counts, drum-stem counts, and MIDI file structure (format 1, 480 PPQ).

## Reference fixtures

The `fixtures/` directory holds 15 MIDI files exported by this engine at recorded settings (7 roots, all six scale systems, four meters, three tempos), a ground-truth index of each file's root, scale, tempo, meter and pitch-class set, and a zero-dependency Node verifier that re-derives those values from the MIDI bytes and compares them against the index, with a negative-control test proving the verifier catches corrupted ground truth. Other tools can validate their own key, scale, tempo and meter handling against these files. See [fixtures/FIXTURES.md](fixtures/FIXTURES.md).

## Lineage

VariTheory began as Theory Engine Studio, a React/TypeScript Space (v0 to v14) with a score-conditioned AI cover engine. V15 ported the exact v14 theory data into a zero-dependency single-file app and replaced the third-party AI cover with offline style presets. V16 is the publication release: the same verified engine, shipped as a public repository with GitHub Pages. V17 adds the cadence-driven drum stem (grid seed x meter pocket x cadence shift), deterministic in every mode and unaffected by lead mutation. V18 adds the Equation Drum Stem: per-voice expressions over the step index generate the pattern, with golden-hash tests and negative controls in `tests/equation-drums.test.mjs`; the classic compile path is unchanged, proven by the fixture pack regenerating byte for byte. The full history is in the app's Library & Log tab.

## License

Apache License 2.0. See [LICENSE](LICENSE).

Copyright 2026 Aries Hilton / Frozen In Flames.

## The SMF export is a first-class handoff

The MIDI export is not a by-product of the page. The compiler lives in
`midi.js` as a testable module (the page loads it; Node tests require it),
and its output follows the fif-smf-1 contract shared across the Frozen In
Flames music stack: SMF format 1, PPQ 480, a conductor track named "Tempo"
carrying tempo and time signature at tick 0, one named track per stem, and
drums on channel 9. Downstream, the same file loads in Frozen In Flames
Studio, collaborative-midi, and Kindling, and Reactor is the default
visualizer for it.

Run the contract and regression tests with `node --test tests/`. The suite
includes a golden test: the extracted module reproduces, byte for byte,
the output of the original inline implementation it replaced.
