/* VariTheory SMF compiler, extracted from index.html as a testable module.
   The byte-writing code below is the shipped implementation, moved verbatim.
   In the browser it is exposed as window.VariTheoryMidi; under Node it is a
   CommonJS module so tests can compile scores without a DOM.
   Contract (fif-smf-1): SMF format 1, PPQ 480, a conductor track named
   "Tempo" carrying the tempo and time signature at tick 0, one named track
   per stem, drums on channel 9. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.VariTheoryMidi = api;
})(typeof self !== "undefined" ? self : this, function () {
  const u32 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255],
    vlq = n => { const b = [n & 127]; while (n >>= 7) b.unshift(n & 127 | 128); return b },
    txt = (ty, s) => [255, ty, s.length, ...[...s].map(c => c.charCodeAt(0) & 127)];
  function trk(ev) { ev.sort((a, b) => a[0] - b[0] || a[2] - b[2]); let last = 0; const o = []; ev.forEach(e => { o.push(...vlq(e[0] - last), ...e[1]); last = e[0] }); o.push(0, 255, 47, 0); return [77, 84, 114, 107, ...u32(o.length), ...o] }
  function midiBytes(sc) {
    const P = 480, us = Math.round(6e7 / sc.bpm), dd = sc.meter == 7 ? 3 : 2,
      parts = [77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 5, P >> 8, P & 255, ...trk([[0, txt(3, "Tempo"), 0], [0, [255, 81, 3, us >> 16 & 255, us >> 8 & 255, us & 255], 0], [0, [255, 88, 4, sc.meter, dd, 24, 8], 0]])];
    [["bass", 2, 38], ["chords", 1, 4], ["lead", 0, 80], ["drums", 9, -1]].forEach(([k, ch, pg]) => {
      const ev = [[0, txt(3, k), 0]]; if (pg >= 0) ev.push([0, [192 | ch, pg], 0]);
      sc.tracks[k].forEach(n => {
        const m = Math.max(0, Math.min(127, n.m)), vel = Math.max(1, Math.min(127, Math.round((n.v || .7) * 127)));
        ev.push([Math.round(n.t * P), [144 | ch, m, vel], 1], [Math.round((n.t + n.d) * P), [128 | ch, m, 0], 0])
      }); parts.push(...trk(ev))
    });
    return parts;
  }
  return { u32, vlq, txt, trk, midiBytes, PPQ: 480 };
});
