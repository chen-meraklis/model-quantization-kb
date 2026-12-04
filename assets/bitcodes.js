/* ==========================================================================
   图 2 的编码 ↔ 数值。页面和 node 自检共用这一份。
   自检：node assets/bitcodes.js
   ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    if (require.main === module) {
      try {
        api.check();
        api.printTables();
      } catch (err) {
        console.error(err && err.stack ? err.stack : err);
        process.exit(1);
      }
    }
  }
  if (root) root.BitCodes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* E2M1 低 3 位 → 幅值。符号是最高位，1000 是 −0，不是漏掉的一档。 */
  var E2M1_MAG = [0, 0.5, 1, 1.5, 2, 3, 4, 6];
  var E2M1_CODES = [0, 0.5, 1, 1.5, 2, 3, 4, 6, -0, -0.5, -1, -1.5, -2, -3, -4, -6];
  var NV_BLOCK_SCALES = [0.0625, 0.078125, 0.09375, 0.109375, 0.125, 0.140625, 0.15625, 0.1875, 0.25];
  var INT_SCALE = 1 / 127;
  var MX_BIAS = 127;

  function e2m1(u) {
    var mag = E2M1_MAG[u & 7];
    return (u & 8) ? -mag : mag;
  }

  /* OCP E4M3（不是 fnuz）：bias 7，无 Inf，0x7F / 0xFF 为 NaN，0x80 为 −0。 */
  function fp8(u) {
    var s = (u >> 7) & 1, e = (u >> 3) & 15, m = u & 7;
    if (e === 15 && m === 7) return NaN;
    var v = e === 0 ? (m / 8) * Math.pow(2, -6) : (1 + m / 8) * Math.pow(2, e - 7);
    return s ? -v : v;
  }

  function int8(u) {
    return (u < 128 ? u : u - 256) * INT_SCALE;
  }

  function element(fmt, u) {
    if (fmt === 'int8') return int8(u);
    if (fmt === 'fp8' || fmt === 'mxfp8') return fp8(u);
    return e2m1(u);
  }

  function multiplier(fmt, opt) {
    opt = opt || {};
    if (fmt === 'mxfp4' || fmt === 'mxfp8') {
      var be = opt.auxExp == null ? MX_BIAS : opt.auxExp;
      if (be >= 255) return NaN;
      return Math.pow(2, be - MX_BIAS);
    }
    if (fmt === 'nvfp4') return opt.blockScale == null ? 0.15625 : opt.blockScale;
    return 1;
  }

  function decode(fmt, u, opt) {
    var raw = element(fmt, u);
    var mult = multiplier(fmt, opt);
    return {
      raw: raw,
      value: raw * mult,
      nan: !isFinite(raw) || !isFinite(mult)
    };
  }

  function width(fmt) {
    return (fmt === 'int8' || fmt === 'fp8' || fmt === 'mxfp8') ? 8 : 4;
  }

  function codebook(fmt, opt) {
    var n = 1 << width(fmt);
    var out = [];
    for (var u = 0; u < n; u++) {
      var d = decode(fmt, u, opt);
      if (d.nan) continue;
      out.push({ u: u, value: d.value, raw: d.raw });
    }
    return out;
  }

  /* 距离相同则保留与 w 同号的编码，避免 −0 被 +0 盖掉。 */
  function nearest(book, w) {
    if (!book || !book.length) return null;
    var best = book[0];
    var dist = Math.abs(book[0].value - w);
    var wantNeg = w < 0 || Object.is(w, -0);
    for (var i = 1; i < book.length; i++) {
      var e = book[i];
      var d = Math.abs(e.value - w);
      if (d < dist - 1e-12) {
        best = e;
        dist = d;
      } else if (d <= dist + 1e-12) {
        var eNeg = e.value < 0 || Object.is(e.value, -0);
        var bNeg = best.value < 0 || Object.is(best.value, -0);
        if (wantNeg && eNeg && !bNeg) best = e;
        if (!wantNeg && !eNeg && bNeg) best = e;
      }
    }
    return best;
  }

  var SLIDER_STEPS = 10000;

  function fieldsOf(fmt) {
    if (fmt === 'int8') return ['sign', 'int', 'int', 'int', 'int', 'int', 'int', 'int'];
    if (fmt === 'fp8' || fmt === 'mxfp8') return ['sign', 'exp', 'exp', 'exp', 'exp', 'man', 'man', 'man'];
    return ['sign', 'exp', 'exp', 'man'];
  }

  function bitsOf(u, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push((u >> i) & 1);
    return out;
  }

  /* 当前编码：按符号 / 指数 / 尾数分组的二进制，再写补零的十六进制。最高位是符号。 */
  function formatCode(fmt, u) {
    var fields = fieldsOf(fmt);
    var bits = bitsOf(u, fields.length);
    var groups = [];
    var cur = '';
    var prev = null;
    for (var i = 0; i < bits.length; i++) {
      if (prev !== null && fields[i] !== prev) {
        groups.push(cur);
        cur = '';
      }
      cur += String(bits[i]);
      prev = fields[i];
    }
    groups.push(cur);
    var hex = u.toString(16).toUpperCase();
    var hexWidth = Math.ceil(fields.length / 4);
    while (hex.length < hexWidth) hex = '0' + hex;
    var text = groups.join(' ') + ' · 0x' + hex;
    if (fmt === 'int8') text += ' · q=' + (u < 128 ? u : u - 256);
    return { text: text, bits: bits, groups: groups, hex: '0x' + hex, sign: bits[0] };
  }

  function spanOf(fmt, opt) {
    var book = codebook(fmt, opt);
    var lo = Infinity;
    var hi = -Infinity;
    for (var i = 0; i < book.length; i++) {
      var v = book[i].value;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!(hi > lo)) return { lo: -1, hi: 1, book: book };
    return { lo: lo, hi: hi, book: book };
  }

  /* t = 0 与 t = steps 精确落在给定区间两端。页面把这个区间设成张量实际范围，不是格点端点。 */
  function sliderWeight(t, lo, hi, steps) {
    var n = steps == null ? SLIDER_STEPS : steps;
    if (!(hi > lo)) return lo;
    if (t <= 0) return lo;
    if (t >= n) return hi;
    return lo + (hi - lo) * (t / n);
  }

  /* 对称 minmax 用的格点。INT8 只用 −127…127，−128 留给手动翻转比特位。q 是 ŵ = q × scale 里的 q。 */
  function quantGrid(fmt, opt, amin, amax) {
    var src = codebook(fmt, opt);
    var levels = [];
    for (var i = 0; i < src.length; i++) {
      var e = src[i];
      if (fmt === 'int8') {
        if (e.u === 128) continue;
        levels.push({ u: e.u, q: e.u < 128 ? e.u : e.u - 256, raw: e.raw });
      } else {
        levels.push({ u: e.u, q: e.value, raw: e.raw });
      }
    }
    var qmax = 0;
    var gap = 0;
    var qs = [];
    for (var j = 0; j < levels.length; j++) {
      var aq = Math.abs(levels[j].q);
      if (aq > qmax) qmax = aq;
      qs.push(levels[j].q);
    }
    qs.sort(function (a, b) { return a - b; });
    for (var k = 1; k < qs.length; k++) {
      var g = qs[k] - qs[k - 1];
      if (g > gap) gap = g;
    }
    var a = Math.max(Math.abs(amin), Math.abs(amax));
    var scale = qmax > 0 ? a / qmax : 0;
    var symmetric = amin < 0 && amax > 0 &&
      Math.abs(Math.abs(amin) - Math.abs(amax)) <= 1e-9 * Math.max(1, a);
    for (var n = 0; n < levels.length; n++) levels[n].real = levels[n].q * scale;
    return {
      levels: levels,
      qmax: qmax,
      scale: scale,
      gap: gap,
      symmetric: symmetric,
      amax: a,
      block: multiplier(fmt, opt)
    };
  }

  function quantize(fmt, opt, w, amin, amax) {
    var grid = quantGrid(fmt, opt, amin, amax);
    var levels = grid.levels;
    if (!levels.length || !(grid.scale > 0) || !isFinite(w)) {
      return {
        q: 0, u: 0, raw: 0, scale: grid.scale, dequant: 0, qmax: grid.qmax,
        gap: grid.gap, symmetric: grid.symmetric, amax: grid.amax, block: grid.block, err: -w
      };
    }
    var target = w / grid.scale;
    var best = levels[0];
    var dist = Math.abs(levels[0].q - target);
    var wantNeg = target < 0 || Object.is(target, -0);
    for (var i = 1; i < levels.length; i++) {
      var e = levels[i];
      var d = Math.abs(e.q - target);
      if (d < dist - 1e-9) {
        best = e;
        dist = d;
      } else if (d <= dist + 1e-9) {
        var eNeg = e.q < 0 || Object.is(e.q, -0);
        var bNeg = best.q < 0 || Object.is(best.q, -0);
        if (wantNeg && eNeg && !bNeg) best = e;
        if (!wantNeg && !eNeg && bNeg) best = e;
      }
    }
    var dequant = best.q * grid.scale;
    return {
      q: best.q,
      u: best.u,
      raw: best.raw,
      scale: grid.scale,
      dequant: dequant,
      qmax: grid.qmax,
      gap: grid.gap,
      symmetric: grid.symmetric,
      amax: grid.amax,
      block: grid.block,
      err: dequant - w
    };
  }

  function keyOf(v) {
    if (Object.is(v, -0)) return '-0';
    if (Object.is(v, 0)) return '0';
    if (typeof v !== 'number' || !isFinite(v)) return 'nan';
    return String(v);
  }

  function hasValue(list, v) {
    for (var i = 0; i < list.length; i++) {
      if (Object.is(list[i], v)) return true;
    }
    return false;
  }

  function finiteValues(fmt, opt) {
    return codebook(fmt, opt).map(function (e) { return e.value; });
  }

  function assertSymmetric(values, allowMissing, fail) {
    values.forEach(function (v) {
      if (allowMissing && allowMissing(v)) return;
      if (v === 0) {
        if (!hasValue(values, 0) && !hasValue(values, -0)) fail('missing zero');
        return;
      }
      if (!hasValue(values, -v)) fail('missing opposite of ' + keyOf(v));
    });
  }

  /* 与 fp8() 代数上等价、写法分开，用来抓住符号位或 bias 被改掉。 */
  function fp8Oracle(u) {
    var s = (u >>> 7) & 1;
    var e = (u >>> 3) & 15;
    var m = u & 7;
    if (e === 15 && m === 7) return NaN;
    var mag = e === 0 ? m * Math.pow(2, -9) : (8 + m) * Math.pow(2, e - 10);
    return s ? -mag : mag;
  }

  function int8Oracle(u) {
    var code = u < 128 ? u : u - 256;
    return code * (1 / 127);
  }

  function check() {
    var errors = [];
    function fail(msg) { errors.push(msg); }

    E2M1_CODES.forEach(function (expect, u) {
      if (!Object.is(e2m1(u), expect)) fail('e2m1 0x' + u.toString(16) + ' → ' + keyOf(e2m1(u)) + ', want ' + keyOf(expect));
    });
    if (!Object.is(e2m1(0xD), -3)) fail('0xD must be -3');
    if (!Object.is(e2m1(0x8), -0)) fail('0x8 must be -0');
    if (!Object.is(e2m1(0), 0)) fail('+0');
    var e2set = finiteValues('mxfp4', { auxExp: 127 });
    if (e2set.length !== 16) fail('mxfp4 scale 1 count ' + e2set.length);
    E2M1_CODES.forEach(function (v) {
      if (!hasValue(e2set, v)) fail('mxfp4 set missing ' + keyOf(v));
    });
    assertSymmetric(e2set, null, fail);
    if (!hasValue(e2set, -0) || !hasValue(e2set, 0)) fail('mxfp4 both zeros');

    var scaled = decode('mxfp4', 0xD, { auxExp: 125 });
    if (scaled.value !== -0.75) fail('0xD × 2^-2 must stay -0.75, got ' + scaled.value);
    if (scaled.raw !== -3) fail('scaled raw');

    var mxNear = nearest(codebook('mxfp4', { auxExp: 127 }), -0.743);
    if (!mxNear || mxNear.u !== 0x9 || mxNear.value !== -0.5) fail('mxfp4 -0.743 snaps to ' + (mxNear && mxNear.value));
    var mxZero = nearest(codebook('mxfp4', { auxExp: 127 }), -0.1);
    if (!mxZero || mxZero.u !== 0x8 || !Object.is(mxZero.value, -0)) fail('near-zero negative must use -0');
    var mxPos = nearest(codebook('mxfp4', { auxExp: 127 }), 0.1173);
    if (!mxPos || mxPos.u !== 0 || !Object.is(mxPos.value, 0)) fail('small positive must stay +0');
    var mxOne = nearest(codebook('mxfp4', { auxExp: 127 }), 1);
    if (!mxOne || mxOne.value !== 1) fail('positive 1');

    NV_BLOCK_SCALES.forEach(function (scale) {
      var vals = [];
      for (var u = 0; u < 16; u++) {
        var d = decode('nvfp4', u, { blockScale: scale });
        var expect = e2m1(u) * scale;
        if (!Object.is(d.value, expect)) fail('nvfp4 ' + u + ' × ' + scale);
        if (d.nan) fail('nvfp4 nan');
        vals.push(d.value);
        if ((u & 8) && e2m1(u) !== 0 && !(d.value < 0)) fail('nvfp4 sign ' + u);
      }
      assertSymmetric(vals, null, fail);
    });
    var nv = nearest(codebook('nvfp4', { blockScale: 0.15625 }), -0.743);
    if (!nv || nv.u !== 0xE || nv.value !== -0.625) fail('nvfp4 -0.743');
    var nvPos = nearest(codebook('nvfp4', { blockScale: 0.15625 }), 0.1173);
    if (!nvPos || nvPos.value !== 0.15625) fail('nvfp4 positive probe');

    var fpFinite = [];
    var nanCount = 0;
    for (var u = 0; u < 256; u++) {
      var got = fp8(u);
      var oracle = fp8Oracle(u);
      if (typeof got === 'number' && typeof oracle === 'number' && isNaN(got) && isNaN(oracle)) {
        nanCount++;
        if (u !== 0x7F && u !== 0xFF) fail('unexpected nan ' + u);
        continue;
      }
      if (!Object.is(got, oracle)) fail('fp8 oracle 0x' + u.toString(16));
      if (!isFinite(got)) fail('fp8 non-finite 0x' + u.toString(16));
      var flipped = fp8(u ^ 0x80);
      if (!Object.is(got, -flipped)) fail('fp8 sign pair 0x' + u.toString(16));
      if (u & 0x80) {
        if (!(got < 0 || Object.is(got, -0))) fail('fp8 negative code 0x' + u.toString(16));
      } else if (!(got > 0 || Object.is(got, 0))) {
        fail('fp8 positive code 0x' + u.toString(16));
      }
      fpFinite.push(got);
    }
    if (nanCount !== 2) fail('nan count ' + nanCount);
    if (fp8(0x7E) !== 448 || fp8(0xFE) !== -448) fail('fp8 max');
    if (fp8(0x38) !== 1 || fp8(0xB8) !== -1) fail('fp8 one');
    if (fp8(0x30) !== 0.5 || fp8(0xB0) !== -0.5) fail('fp8 half');
    if (fp8(0xB4) !== -0.75) fail('fp8 -0.75');
    if (!Object.is(fp8(0x80), -0) || !Object.is(fp8(0), 0)) fail('fp8 zeros');
    if (fpFinite.length !== 254) fail('fp8 finite ' + fpFinite.length);
    assertSymmetric(fpFinite, null, fail);
    var fp8w = nearest(codebook('fp8'), -0.743);
    if (!fp8w || fp8w.u !== 0xB4 || fp8w.value !== -0.75) fail('fp8 snap');
    var mx8 = nearest(codebook('mxfp8', { auxExp: 127 }), -0.743);
    if (!mx8 || mx8.value !== -0.75) fail('mxfp8 snap');
    for (var be = 0; be < 255; be += 17) {
      var mxVals = finiteValues('mxfp8', { auxExp: be });
      if (mxVals.length !== 254) fail('mxfp8 count at ' + be);
      mxVals.forEach(function (v, i) {
        var expect = fp8(codebook('mxfp8', { auxExp: be })[i].u) * Math.pow(2, be - 127);
        if (!Object.is(v, expect)) fail('mxfp8 scale');
      });
      assertSymmetric(mxVals, null, fail);
    }

    var intVals = [];
    var intNeg128 = (-128) / 127;
    for (var c = 0; c < 256; c++) {
      var iv = int8(c);
      var ov = int8Oracle(c);
      if (iv !== ov) fail('int8 oracle ' + c + ' ' + iv + ' vs ' + ov);
      intVals.push(iv);
    }
    if (int8(0) !== 0 || int8(127) !== 1 || int8(15) !== 15 / 127) fail('int8 positives');
    if (int8(255) !== -1 / 127) fail('int8 -1');
    if (int8(128) !== intNeg128) fail('int8 -128');
    if (hasValue(intVals, 128 / 127)) fail('int8 has no +128');
    assertSymmetric(intVals, function (v) { return v === intNeg128; }, fail);
    var intNear = nearest(codebook('int8'), -0.743);
    if (!intNear || intNear.u !== (256 - 94) || intNear.value !== -94 / 127) fail('int8 -0.743');
    var intPos = nearest(codebook('int8'), 0.1173);
    if (!intPos || intPos.u !== 15 || intPos.value !== 15 / 127) fail('int8 positive probe');

    var formats = [
      ['int8', {}],
      ['fp8', {}],
      ['mxfp8', { auxExp: 127 }],
      ['nvfp4', { blockScale: 0.15625 }],
      ['mxfp4', { auxExp: 127 }]
    ];
    formats.forEach(function (pair) {
      var fmt = pair[0];
      var opt = pair[1];
      var n = 1 << width(fmt);
      var signMask = fmt === 'int8' || fmt === 'fp8' || fmt === 'mxfp8' ? 0x80 : 0x8;
      var book = codebook(fmt, opt);
      var span = spanOf(fmt, opt);
      for (var u = 0; u < n; u++) {
        var d = decode(fmt, u, opt);
        var label = formatCode(fmt, u);
        if (label.sign !== ((u & signMask) ? 1 : 0)) fail(fmt + ' sign bit display ' + label.text);
        if (label.bits.join('') !== bitsOf(u, width(fmt)).join('')) fail(fmt + ' bits ' + u);
        if (!d.nan) {
          var neg = d.value < 0 || Object.is(d.value, -0);
          if (label.sign !== (neg ? 1 : 0)) fail(fmt + ' sign/value ' + label.text + ' ' + keyOf(d.value));
          var hit = nearest(book, d.value);
          if (!hit || !Object.is(hit.value, d.value)) fail(fmt + ' snap ' + keyOf(d.value));
          if ((hit.u & signMask) !== (u & signMask)) fail(fmt + ' snap sign ' + u + '→' + hit.u);
        }
        if (fmt !== 'int8') {
          var pairU = u ^ signMask;
          var lowMask = signMask - 1;
          if ((pairU & lowMask) !== (u & lowMask)) fail(fmt + ' pair bits ' + u);
          var a = element(fmt, u);
          var b = element(fmt, pairU);
          if (isNaN(a) || isNaN(b)) {
            if (!(isNaN(a) && isNaN(b))) fail(fmt + ' nan pair ' + u);
          } else if (!Object.is(a, -b)) {
            fail(fmt + ' negate ' + u);
          }
        }
      }
      var atMin = nearest(book, sliderWeight(0, span.lo, span.hi));
      var atMax = nearest(book, sliderWeight(SLIDER_STEPS, span.lo, span.hi));
      if (!atMin || !Object.is(atMin.value, span.lo)) fail(fmt + ' slider min ' + (atMin && keyOf(atMin.value)));
      if (!atMax || !Object.is(atMax.value, span.hi)) fail(fmt + ' slider max ' + (atMax && keyOf(atMax.value)));
      if (atMin && formatCode(fmt, atMin.u).sign !== 1 && span.lo < 0) fail(fmt + ' min sign');
      if (atMax && formatCode(fmt, atMax.u).sign !== 0 && span.hi > 0) fail(fmt + ' max sign');
    });
    var mxSpan = spanOf('mxfp4', { auxExp: 127 });
    if (mxSpan.lo !== -6 || mxSpan.hi !== 6) fail('mxfp4 span ' + mxSpan.lo + ' ' + mxSpan.hi);
    var mxMin = nearest(mxSpan.book, sliderWeight(0, mxSpan.lo, mxSpan.hi));
    var mxMax = nearest(mxSpan.book, sliderWeight(SLIDER_STEPS, mxSpan.lo, mxSpan.hi));
    if (!mxMin || mxMin.u !== 0xF || mxMin.value !== -6) fail('mxfp4 slider cannot reach -6');
    if (!mxMax || mxMax.u !== 0x7 || mxMax.value !== 6) fail('mxfp4 slider cannot reach +6');
    if (formatCode('mxfp4', 0xF).text !== '1 11 1 · 0xF') fail('mxfp4 -6 label');
    if (formatCode('mxfp4', 0x7).text !== '0 11 1 · 0x7') fail('mxfp4 +6 label');
    if (formatCode('mxfp4', 0xD).text !== '1 10 1 · 0xD') fail('mxfp4 -3 label');
    if (formatCode('mxfp4', 0x8).text !== '1 00 0 · 0x8') fail('mxfp4 -0 label');
    if (formatCode('fp8', 0xB4).text !== '1 0110 100 · 0xB4') fail('fp8 label');
    if (formatCode('int8', 0x80).text !== '1 0000000 · 0x80 · q=-128') fail('int8 label');

    function checkRange(fmt, opt, amin, amax) {
      var grid = quantGrid(fmt, opt, amin, amax);
      var a = Math.max(Math.abs(amin), Math.abs(amax));
      var expectScale = grid.qmax > 0 ? a / grid.qmax : 0;
      if (Math.abs(grid.scale - expectScale) > 1e-12 * Math.max(1, Math.abs(expectScale))) {
        fail(fmt + ' scale ' + grid.scale + ' != ' + expectScale);
      }
      var bound = 0.5 * (grid.gap > 0 ? grid.gap : 1) * grid.scale + 1e-8;
      var big = Math.abs(amax) >= Math.abs(amin) ? amax : amin;
      var end = quantize(fmt, opt, big, amin, amax);
      var sign = big < 0 ? -1 : 1;
      if (Math.abs(end.q - sign * grid.qmax) > 1e-8) fail(fmt + ' larger end q ' + end.q + ' qmax ' + grid.qmax);
      if (Math.abs(end.dequant - end.q * end.scale) > 1e-9) fail(fmt + ' dequant identity');
      if (grid.symmetric) {
        var lo = quantize(fmt, opt, amin, amin, amax);
        var hi = quantize(fmt, opt, amax, amin, amax);
        if (Math.abs(lo.q + grid.qmax) > 1e-8) fail(fmt + ' min should hit -qmax, got ' + lo.q);
        if (Math.abs(hi.q - grid.qmax) > 1e-8) fail(fmt + ' max should hit qmax, got ' + hi.q);
      }
      for (var t = 0; t <= 200; t++) {
        var w = amin + (amax - amin) * (t / 200);
        var hit = quantize(fmt, opt, w, amin, amax);
        if (Math.abs(hit.dequant - hit.q * hit.scale) > 1e-9) fail(fmt + ' ŵ = q × scale');
        var err = Math.abs(hit.dequant - w);
        if (err > bound) fail(fmt + ' error ' + err + ' > half bin ' + bound + ' at ' + w);
        if (fmt === 'int8' && err > 0.5 * hit.scale + 1e-8) fail('int8 error exceeds 0.5 × scale');
      }
    }
    [
      ['int8', {}],
      ['fp8', {}],
      ['mxfp8', { auxExp: 127 }],
      ['nvfp4', { blockScale: 0.15625 }],
      ['mxfp4', { auxExp: 127 }]
    ].forEach(function (pair) {
      checkRange(pair[0], pair[1], -1, 1);
      checkRange(pair[0], pair[1], -0.743, 2.1);
    });
    var asym = quantize('mxfp4', { auxExp: 127 }, -0.743, -0.743, 2.1);
    if (!(asym.q > -6)) fail('asymmetric min must not be forced to -qmax');
    if (asym.symmetric) fail('asymmetric range flagged symmetric');
    var sym = quantize('mxfp4', { auxExp: 127 }, -1, -1, 1);
    if (sym.q !== -6 || !sym.symmetric) fail('symmetric -1 → -6');
    var nvq = quantize('nvfp4', { blockScale: 0.15625 }, 0.5, -1, 1);
    if (Math.abs(nvq.q - nvq.raw * 0.15625) > 1e-9) fail('nvfp4 q is element × block scale');
    if (Math.abs(nvq.dequant - nvq.q * nvq.scale) > 1e-9) fail('nvfp4 ŵ = q × tensor scale');
    var mx = quantGrid('mxfp4', { auxExp: 125 }, -1, 1);
    if (Math.abs(mx.qmax - 1.5) > 1e-9) fail('mxfp4 block 2^-2 qmax');
    if (Math.abs(mx.scale - 1 / 1.5) > 1e-9) fail('tensor scale retargets after block scale');

    if (errors.length) {
      throw new Error(errors.length + ' bitcodes checks failed:\n' + errors.join('\n'));
    }
  }

  function printTables() {
    var formats = [
      ['INT8', 'int8', {}],
      ['FP8 E4M3', 'fp8', {}],
      ['MXFP8 × 2^0', 'mxfp8', { auxExp: 127 }],
      ['NVFP4 × 0.15625', 'nvfp4', { blockScale: 0.15625 }],
      ['MXFP4 × 2^0', 'mxfp4', { auxExp: 127 }]
    ];
    formats.forEach(function (row) {
      var title = row[0], fmt = row[1], opt = row[2];
      var n = 1 << width(fmt);
      var span = spanOf(fmt, opt);
      console.log('## ' + title + '  span ' + keyOf(span.lo) + ' .. ' + keyOf(span.hi));
      for (var u = 0; u < n; u++) {
        var d = decode(fmt, u, opt);
        var label = formatCode(fmt, u);
        var shown = d.nan ? 'NaN' : keyOf(d.value);
        var raw = keyOf(d.raw);
        var extra = raw === shown ? '' : '  element ' + raw;
        console.log(label.text + '  ' + shown + extra);
      }
    });
    console.log('bitcodes check ok');
  }

  return {
    E2M1_MAG: E2M1_MAG,
    E2M1_CODES: E2M1_CODES,
    NV_BLOCK_SCALES: NV_BLOCK_SCALES,
    SLIDER_STEPS: SLIDER_STEPS,
    e2m1: e2m1,
    fp8: fp8,
    int8: int8,
    decode: decode,
    codebook: codebook,
    nearest: nearest,
    formatCode: formatCode,
    spanOf: spanOf,
    sliderWeight: sliderWeight,
    quantGrid: quantGrid,
    quantize: quantize,
    check: check,
    printTables: printTables
  };
});
