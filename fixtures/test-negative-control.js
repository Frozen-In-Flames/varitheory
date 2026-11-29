"use strict";
/*
 * test-negative-control.js — proves the fixture verifier can actually fail.
 *
 * Writes corrupted copies of fixtures.json into this directory (so the MIDI
 * paths still resolve), runs verify-fixtures.js against each, and asserts
 * the verifier exits non-zero and names the corrupted fixture. The shipped
 * fixtures and the shipped index are never modified; the corrupted copies
 * are deleted afterwards.
 *
 * Corruptions: (1) one fixture's tempo changed by 1 BPM;
 *              (2) one pitch class removed from another fixture's set.
 *
 * Run: node fixtures/test-negative-control.js
 * Zero dependencies.
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const index = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures.json"), "utf8"));

const cases = [
  {
    name: "tempo corrupted (+1 BPM)",
    file: ".tmp-corrupt-tempo.json",
    mutate(copy) { copy.fixtures[0].tempoBpm += 1; return copy.fixtures[0].file; }
  },
  {
    name: "pitch-class set corrupted (one class removed)",
    file: ".tmp-corrupt-pitch-classes.json",
    mutate(copy) {
      const f = copy.fixtures[1];
      f.pitchClassNumbers = f.pitchClassNumbers.slice(1);
      f.pitchClasses = f.pitchClasses.slice(1);
      return f.file;
    }
  }
];

let failed = 0;
for (const c of cases) {
  const tmpPath = path.join(HERE, c.file);
  const copy = JSON.parse(JSON.stringify(index));
  const target = c.mutate(copy);
  fs.writeFileSync(tmpPath, JSON.stringify(copy, null, 2) + "\n");
  let out = "", code = 0;
  try {
    out = execFileSync(process.execPath, [path.join(HERE, "verify-fixtures.js"), tmpPath], { encoding: "utf8" });
  } catch (e) {
    code = e.status; out = (e.stdout || "") + (e.stderr || "");
  } finally {
    fs.unlinkSync(tmpPath);
  }
  const caught = code !== 0 && out.includes("FAIL " + target);
  console.log(`${caught ? "PASS" : "FAIL"} negative control — ${c.name}: verifier ${caught ? "rejected the corrupted index and named " + target : "did NOT catch the corruption (exit " + code + ")"}`);
  if (!caught) failed++;
}

if (failed) { console.error(`NEGATIVE CONTROL FAILED: ${failed} corruption(s) went undetected.`); process.exit(1); }
console.log("Negative control passed: the verifier catches corrupted ground truth.");
