(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QuantMath = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function roundEven(value) {
    var lower = Math.floor(value);
    return value - lower === 0.5 ? (lower % 2 === 0 ? lower : lower + 1) : Math.round(value);
  }
  function quantize(values, range, limit) {
    if (!(range > 0) || !Number.isFinite(range) || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid quantization range');
    var scale = range / limit;
    var entries = values.map(function (value) {
      var code = Math.max(-limit, Math.min(limit, roundEven(value / scale)));
      var restored = code * scale;
      return { value: value, code: code, restored: restored, error: restored - value, clipped: Math.abs(value) > range };
    });
    return {
      scale: scale,
      entries: entries,
      clipped: entries.filter(function (entry) { return entry.clipped; }).length,
      rmse: entries.length ? Math.sqrt(entries.reduce(function (sum, entry) { return sum + entry.error * entry.error; }, 0) / entries.length) : 0
    };
  }
  return { roundEven: roundEven, quantize: quantize };
});
