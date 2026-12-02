/*
 * PPM · detector de picos
 * Funciones puras (sin audio ni pantalla) para poder probarlas por separado.
 */
(function (root) {
  'use strict';

  var MIN_PPM = 40;
  var MAX_PPM = 220;
  var REFRACTORY_S = 0.2; // tiempo mínimo entre dos picos (s)

  function percentile(values, p) {
    if (!values.length) return 0;
    var sorted = Array.prototype.slice.call(values).sort(function (a, b) { return a - b; });
    var idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
    return sorted[idx];
  }

  function median(values) {
    return percentile(values, 0.5);
  }

  /*
   * Busca picos en la envolvente de nivel (RMS por bloque).
   * env: array de niveles; frameDur: duración de cada bloque (s);
   * sens: ajuste fino de -5 (menos sensible) a +5 (más sensible), 0 = automático.
   * Devuelve { peaks: [índices], times: [s], threshold }.
   */
  function detectPeaks(env, frameDur, sens) {
    sens = sens || 0;
    var result = { peaks: [], times: [], threshold: 0 };
    if (!env || env.length < 10) return result;

    var noise = percentile(env, 0.2);
    var top = percentile(env, 0.995);
    // Sin sonido claro: nivel máximo muy bajo o casi igual al ruido de fondo
    if (top < 0.003 || top < noise * 2.2) return result;

    var f = 0.35 * Math.pow(1.25, -sens);
    f = Math.min(0.8, Math.max(0.08, f));
    var thr = noise + (top - noise) * f;
    var low = noise + (top - noise) * f * 0.5;
    result.threshold = thr;

    var armed = true;
    var lastPeak = -Infinity;
    for (var i = 0; i < env.length; i++) {
      var t = i * frameDur;
      if (armed && env[i] >= thr && t - lastPeak >= REFRACTORY_S) {
        result.peaks.push(i);
        result.times.push(t);
        lastPeak = t;
        armed = false;
      } else if (!armed && env[i] < low) {
        armed = true;
      }
    }
    return result;
  }

  /*
   * Calcula los PPM a partir de los instantes de los picos (s).
   * Devuelve un número entero entre 40 y 220, o null si no hay un ritmo claro.
   */
  function computePPM(times) {
    if (!times || times.length < 3) return null;
    var minI = 60 / (MAX_PPM + 5);
    var maxI = 60 / (MIN_PPM - 2);
    var intervals = [];
    for (var i = 1; i < times.length; i++) {
      var d = times[i] - times[i - 1];
      if (d >= minI && d <= maxI) intervals.push(d);
    }
    if (intervals.length < 2) return null;
    var med = median(intervals);
    var good = intervals.filter(function (d) { return Math.abs(d - med) / med <= 0.25; });
    if (good.length < 2) return null;
    var avg = good.reduce(function (a, b) { return a + b; }, 0) / good.length;
    var ppm = Math.round(60 / avg);
    if (ppm < MIN_PPM || ppm > MAX_PPM) return null;
    return ppm;
  }

  var api = { detectPeaks: detectPeaks, computePPM: computePPM, MIN_PPM: MIN_PPM, MAX_PPM: MAX_PPM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPMDetector = api;
})(this);
