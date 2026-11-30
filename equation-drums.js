/* VariTheory Equation Drum Stem: a drum pattern generator driven by
   mathematical expressions, extracted as a testable module in the same
   shape as midi.js. In the browser it is exposed as
   window.VariTheoryEquationDrums; under Node it is a CommonJS module.

   Mechanism: one expression per drum voice (kick, snare, hat, clave; the
   app's GM pitches 36, 38, 42, 75). For each bar b and step i, the
   voice's expression is evaluated with variables i (step index within
   the bar), n (steps per bar) and b (bar index). A value above 0 places
   a hit on that step and the value is the hit's velocity, clamped to
   [0.1, 0.95]. Zero, negative and non-finite values are silent. Note
   duration (0.1 beats) and step timing (bar * beatsPerBar + i *
   beatsPerBar / stepsPerBar) match the grid drum stem in index.html, so
   the output is a drop-in tracks.drums array for compile() and for the
   fif-smf-1 export in midi.js (drums on channel 9).

   Expressions are parsed by the small deterministic parser below. The
   page's own text is never run as code: no eval, no Function
   constructor. The generator uses no randomness and no clock, so the
   same equations, bars, steps per bar and beats per bar always produce
   the same note list. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.VariTheoryEquationDrums = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VOICES = ["kick", "snare", "hat", "clave"];
  const PITCHES = { kick: 36, snare: 38, hat: 42, clave: 75 };

  const FUNCS = {
    sin: { n: 1, f: Math.sin }, cos: { n: 1, f: Math.cos },
    tan: { n: 1, f: Math.tan }, abs: { n: 1, f: Math.abs },
    floor: { n: 1, f: Math.floor }, ceil: { n: 1, f: Math.ceil },
    round: { n: 1, f: Math.round }, sqrt: { n: 1, f: Math.sqrt },
    exp: { n: 1, f: Math.exp }, log: { n: 1, f: Math.log },
    sign: { n: 1, f: Math.sign },
    min: { n: 2, f: Math.min }, max: { n: 2, f: Math.max },
    pow: { n: 2, f: Math.pow },
    mod: { n: 2, f: (a, b) => ((a % b) + b) % b }
  };

  /* ---------------- tokenizer ---------------- */
  function tokenize(src) {
    const toks = [];
    const fail = (msg, pos) => {
      const e = new Error(msg + " at position " + pos);
      e.pos = pos; throw e;
    };
    let p = 0;
    while (p < src.length) {
      const c = src[p];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") { p++; continue; }
      if ((c >= "0" && c <= "9") || (c === "." && src[p + 1] >= "0" && src[p + 1] <= "9")) {
        let q = p;
        while (q < src.length && /[0-9.]/.test(src[q])) q++;
        const text = src.slice(p, q), val = Number(text);
        if (!isFinite(val)) fail("bad number '" + text + "'", p);
        toks.push({ t: "num", v: val, pos: p }); p = q; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        let q = p;
        while (q < src.length && /[A-Za-z0-9_]/.test(src[q])) q++;
        toks.push({ t: "id", v: src.slice(p, q), pos: p }); p = q; continue;
      }
      const two = src.slice(p, p + 2);
      if (two === "==" || two === "!=" || two === "<=" || two === ">=" || two === "&&" || two === "||") {
        toks.push({ t: "op", v: two, pos: p }); p += 2; continue;
      }
      if ("+-*/%^<>!(),".indexOf(c) >= 0) { toks.push({ t: "op", v: c, pos: p }); p++; continue; }
      fail("unexpected character '" + c + "'", p);
    }
    toks.push({ t: "eof", pos: src.length });
    return toks;
  }

  /* ---------------- parser (recursive descent) ----------------
     Precedence, loosest first: || , && , comparisons, + - , * / % ,
     ^ (right-associative), unary - and ! , primaries. */
  function parse(src) {
    if (typeof src !== "string") throw new Error("equation must be text");
    const toks = tokenize(src);
    let p = 0;
    const peek = () => toks[p], next = () => toks[p++];
    const fail = (msg, tok) => {
      const e = new Error(msg + " at position " + (tok ? tok.pos : src.length));
      e.pos = tok ? tok.pos : src.length; throw e;
    };
    function parseOr() { let l = parseAnd(); while (peek().v === "||") { next(); l = { k: "bin", op: "||", l, r: parseAnd() }; } return l; }
    function parseAnd() { let l = parseCmp(); while (peek().v === "&&") { next(); l = { k: "bin", op: "&&", l, r: parseCmp() }; } return l; }
    function parseCmp() {
      let l = parseAdd();
      while (["==", "!=", "<", "<=", ">", ">="].indexOf(peek().v) >= 0) { const op = next().v; l = { k: "bin", op, l, r: parseAdd() }; }
      return l;
    }
    function parseAdd() { let l = parseMul(); while (peek().v === "+" || peek().v === "-") { const op = next().v; l = { k: "bin", op, l, r: parseMul() }; } return l; }
    function parseMul() { let l = parsePow(); while (peek().v === "*" || peek().v === "/" || peek().v === "%") { const op = next().v; l = { k: "bin", op, l, r: parsePow() }; } return l; }
    function parsePow() { const base = parseUnary(); if (peek().v === "^") { next(); return { k: "bin", op: "^", l: base, r: parsePow() }; } return base; }
    function parseUnary() {
      const t = peek();
      if (t.v === "-") { next(); return { k: "neg", x: parseUnary() }; }
      if (t.v === "!") { next(); return { k: "not", x: parseUnary() }; }
      if (t.v === "+") { next(); return parseUnary(); }
      return parsePrimary();
    }
    function parsePrimary() {
      const t = next();
      if (t.t === "num") return { k: "num", v: t.v };
      if (t.v === "(") {
        const e = parseOr(), c = next();
        if (c.v !== ")") fail("expected )", c);
        return e;
      }
      if (t.t === "id") {
        if (peek().v === "(") {
          next();
          const args = [];
          if (peek().v !== ")") { args.push(parseOr()); while (peek().v === ",") { next(); args.push(parseOr()); } }
          const c = next();
          if (c.v !== ")") fail("expected ) after function arguments", c);
          const spec = FUNCS[t.v];
          if (!spec) fail("unknown function '" + t.v + "'", t);
          if (args.length !== spec.n) fail("function '" + t.v + "' takes " + spec.n + " argument(s), got " + args.length, t);
          return { k: "call", name: t.v, args };
        }
        if (t.v === "i" || t.v === "n" || t.v === "b") return { k: "var", name: t.v };
        if (t.v === "pi") return { k: "num", v: Math.PI };
        fail("unknown name '" + t.v + "' (variables are i, n, b; constant pi)", t);
      }
      fail(t.t === "eof" ? "unexpected end of equation" : "unexpected '" + (t.v || t.t) + "'", t);
    }
    const ast = parseOr();
    if (peek().t !== "eof") fail("unexpected trailing input", peek());
    return ast;
  }

  /* ---------------- evaluator ---------------- */
  function evalAst(node, env) {
    switch (node.k) {
      case "num": return node.v;
      case "var": return env[node.name];
      case "neg": return -evalAst(node.x, env);
      case "not": return evalAst(node.x, env) ? 0 : 1;
      case "call": return FUNCS[node.name].f.apply(null, node.args.map(a => evalAst(a, env)));
      case "bin": {
        if (node.op === "&&") return (evalAst(node.l, env) && evalAst(node.r, env)) ? 1 : 0;
        if (node.op === "||") return (evalAst(node.l, env) || evalAst(node.r, env)) ? 1 : 0;
        const l = evalAst(node.l, env), r = evalAst(node.r, env);
        switch (node.op) {
          case "+": return l + r;
          case "-": return l - r;
          case "*": return l * r;
          case "/": return l / r;
          case "%": return l % r;
          case "^": return Math.pow(l, r);
          case "==": return l === r ? 1 : 0;
          case "!=": return l !== r ? 1 : 0;
          case "<": return l < r ? 1 : 0;
          case "<=": return l <= r ? 1 : 0;
          case ">": return l > r ? 1 : 0;
          case ">=": return l >= r ? 1 : 0;
        }
      }
    }
    throw new Error("corrupt expression tree");
  }

  function evaluate(src, env) {
    return evalAst(parse(src), { i: 0, n: 16, b: 0, ...(env || {}) });
  }

  /* ---------------- presets ----------------
     Each preset is four equations, one per voice. The first restates, as
     equations, the drum placement in Aries Hilton's "Aero-Grit
     Generator" article (Astral Gateway, 18 Nov 2025): kick on steps 0
     and 10, snare on 4 and 12, hats on even steps, velocities in the
     article's 100 : 100 : 80 ratio. The article's tempo is 174 BPM;
     the equations themselves are tempo-independent and follow the
     app's BPM setting. */
  const PRESETS = [
    {
      id: "dnb-two-step", name: "DnB Two-Step",
      note: "Kick on steps 0 and 10, snare on 4 and 12, hats on even steps: the placement from the source article, written as equations.",
      equations: {
        kick: "0.79 * (i == 0 || i == 10)",
        snare: "0.79 * (i == 4 || i == 12)",
        hat: "0.63 * (i % 2 == 0)",
        clave: "0.45 * (i == 14)"
      }
    },
    {
      id: "four-on-the-floor", name: "Four on the Floor",
      note: "Kick every four steps, snare halfway through each half bar, hats on every step with the off-steps louder.",
      equations: {
        kick: "0.85 * (i % 4 == 0)",
        snare: "0.85 * (i % 8 == 4)",
        hat: "0.35 + 0.3 * (i % 2)",
        clave: "0.5 * (i == n - 2)"
      }
    },
    {
      id: "modular-cycles", name: "Modular Cycles",
      note: "Interlocking remainder cycles: kick every 5 steps, snare every 7 offset by 3, hat every 3, clave every 5 offset by 2. The combined pattern repeats over many bars.",
      equations: {
        kick: "0.8 * (i % 5 == 0)",
        snare: "0.8 * (i % 7 == 3)",
        hat: "0.45 * (i % 3 == 0)",
        clave: "0.55 * (i % 5 == 2)"
      }
    },
    {
      id: "sine-field", name: "Sine Field",
      note: "Sine waves over the step index gate the kick, snare and clave; the hat sounds on every step with a breathing velocity.",
      equations: {
        kick: "0.85 * (sin(i * 0.9) > 0.8)",
        snare: "0.8 * (sin(i * 0.45 + 2) > 0.85)",
        hat: "0.25 + 0.45 * abs(sin(i * 1.3))",
        clave: "0.6 * (cos(i * 0.35) > 0.92)"
      }
    },
    {
      id: "half-time", name: "Half-Time",
      note: "One snare per bar at the midpoint (step n / 2), kick on step 0 and the step before it, hats on even steps with the second pair louder.",
      equations: {
        kick: "0.9 * (i == 0 || i == 7)",
        snare: "0.9 * (i == n / 2)",
        hat: "0.4 * (i % 2 == 0) + 0.2 * (i % 4 == 2)",
        clave: "0.5 * (i == 3 || i == 11)"
      }
    }
  ];

  /* ---------------- generator ---------------- */
  function compileEquations(equations) {
    const compiled = {}, errors = [];
    for (const voice of VOICES) {
      const src = equations ? equations[voice] : null;
      if (src == null || String(src).trim() === "") { compiled[voice] = null; continue; }
      try { compiled[voice] = parse(String(src)); }
      catch (e) { errors.push({ voice, message: e.message }); compiled[voice] = null; }
    }
    return { compiled, errors };
  }

  function validateEquations(equations) {
    return compileEquations(equations).errors;
  }

  function generate(opts) {
    const bars = opts.bars, n = opts.stepsPerBar, bpb = opts.beatsPerBar;
    const { compiled, errors } = compileEquations(opts.equations || {});
    const notes = [], sd = bpb / n;
    for (let b = 0; b < bars; b++) {
      for (const voice of VOICES) {
        const ast = compiled[voice];
        if (!ast) continue;
        for (let i = 0; i < n; i++) {
          const v = evalAst(ast, { i, n, b });
          if (typeof v === "number" && isFinite(v) && v > 0) {
            notes.push({ m: PITCHES[voice], t: b * bpb + i * sd, d: 0.1, v: Math.min(0.95, Math.max(0.1, v)) });
          }
        }
      }
    }
    return { notes, errors };
  }

  /* ---------------- verification oracle ----------------
     Recomputes the pattern from the equations and compares it with a
     candidate note list. Used by the test suite the way
     fixtures/verify-fixtures.js is used for the fixture pack: the
     checker shares no state with the caller's copy of the output, so
     a tampered list or a corrupted equation fails here. */
  const round6 = x => Math.round(x * 1e6) / 1e6;
  const canonical = notes => notes
    .map(nte => [round6(nte.t), nte.m, round6(nte.d), round6(nte.v)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  function verify(opts) {
    const expected = canonical(generate(opts).notes);
    const actual = canonical(opts.notes || []);
    const mismatches = [];
    if (expected.length !== actual.length) {
      mismatches.push("note count differs: expected " + expected.length + ", got " + actual.length);
    }
    const lim = Math.min(expected.length, actual.length);
    for (let k = 0; k < lim; k++) {
      if (JSON.stringify(expected[k]) !== JSON.stringify(actual[k])) {
        mismatches.push("note " + k + " differs: expected [t=" + expected[k][0] + ", m=" + expected[k][1] +
          ", d=" + expected[k][2] + ", v=" + expected[k][3] + "], got [t=" + actual[k][0] + ", m=" + actual[k][1] +
          ", d=" + actual[k][2] + ", v=" + actual[k][3] + "]");
        if (mismatches.length >= 5) break;
      }
    }
    return { ok: mismatches.length === 0, mismatches };
  }

  return { VOICES, PITCHES, PRESETS, parse, evaluate, validateEquations, generate, verify };
});
