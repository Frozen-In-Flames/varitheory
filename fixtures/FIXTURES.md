# Reference MIDI fixtures

This directory holds a pack of Standard MIDI Files with known ground truth,
plus the tools that generate and verify them. It exists so that other tools
can validate their own key, scale, tempo and meter handling against files
whose correct answers are fixed in advance, instead of each tool checking
its own math against itself.

## What is in the pack

- 15 `.mid` files, each exported by the shipped VariTheory engine
  (`../index.html` with its `../midi.js` SMF module, V17) at recorded
  settings: classic compile, 16 bars, drum stem enabled. The matrix covers 7 roots (C, D, E, F#, G, A#),
  all six scale systems, four meters (4/4, 3/4, 5/4, 7/8) and three
  tempos (90, 120, 160 BPM).
- `fixtures.json` — the ground-truth index. For each file it records the
  root, scale, tempo, meter, and the pitch-class set the scale formula
  predicts (root plus the seven formula steps, mod 12), as both pitch
  names and pitch-class numbers.
- `generate-fixtures.js` — regenerates the pack. It loads the engine
  (`../index.html` and `../midi.js`) unmodified, drives it the way the
  app's own UI does (set root, scale, tempo, meter; resize the drum
  grid; compile), and exports through the engine's own MIDI writer. It also checks the
  determinism property the README states: the default state compiled
  twice must produce byte-identical MIDI, and it refuses to write the
  index if that check fails. Regenerating the pack reproduces every
  file byte for byte.
- `verify-fixtures.js` — the verifier described below.
- `test-negative-control.js` — the negative control described below.

## How to verify

```
node fixtures/verify-fixtures.js
```

The verifier parses each MIDI file from its bytes — it shares no code
with the engine or the generator — and re-derives the header format
(1) and PPQ (480), the tempo from the set-tempo meta event, the meter
from the time-signature meta event, and the pitch-class set of the
melodic tracks from the note-on events (the drum channel, channel 10,
is excluded from pitch classes and checked separately for presence).
Each derived value is compared against `fixtures.json`. It prints one
PASS or FAIL line per fixture, exits 0 only if all 15 match, and exits
non-zero with the mismatches listed otherwise.

## Negative control

```
node fixtures/test-negative-control.js
```

A verifier that cannot fail proves nothing, so this test writes two
corrupted copies of the index (one fixture's tempo raised by 1 BPM;
one pitch class removed from another fixture's set), runs the verifier
against each, and asserts it exits non-zero and names the corrupted
fixture. The shipped fixtures and the shipped index are never modified;
the corrupted copies are deleted afterwards.

## Using the pack from another tool

Read `fixtures.json`, open the MIDI file you want to test against, and
compare your tool's reading of it (key, scale pitch classes, tempo,
meter) with the recorded ground truth. The pitch-class set is the
scale's seven pitch classes; every melodic note in each file belongs to
its set, and every class in the set occurs in the file.

All three scripts are zero-dependency Node.js.
