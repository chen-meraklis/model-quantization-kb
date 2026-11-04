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
        api.printSets();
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

    if (errors.length) {
      throw new Error(errors.length + ' bitcodes checks failed:\n' + errors.join('\n'));
    }
  }

  function uniqueSorted(values) {
    var seen = {};
    var out = [];
    values.forEach(function (v) {
      var k = keyOf(v);
      if (seen[k]) return;
      seen[k] = true;
      out.push(v);
    });
    out.sort(function (a, b) {
      if (Object.is(a, b)) return 0;
      if (a === 0 && b === 0) return Object.is(a, -0) ? -1 : 1;
      return a - b;
    });
    return out;
  }

  function printSets() {
    function line(title, values) {
      console.log(title + ': ' + uniqueSorted(values).map(keyOf).join(', '));
    }
    line('E2M1 / MXFP4 scale 1', finiteValues('mxfp4', { auxExp: 127 }));
    line('NVFP4 × 0.15625', finiteValues('nvfp4', { blockScale: 0.15625 }));
    line('FP8 E4M3 finite', finiteValues('fp8'));
    line('MXFP8 scale 1 finite', finiteValues('mxfp8', { auxExp: 127 }));
    line('INT8', finiteValues('int8'));
    console.log('bitcodes check ok');
  }

  return {
    E2M1_MAG: E2M1_MAG,
    E2M1_CODES: E2M1_CODES,
    NV_BLOCK_SCALES: NV_BLOCK_SCALES,
    e2m1: e2m1,
    fp8: fp8,
    int8: int8,
    decode: decode,
    codebook: codebook,
    nearest: nearest,
    check: check,
    printSets: printSets
  };
});
