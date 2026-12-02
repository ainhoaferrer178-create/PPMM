/* PPM · lógica de la app */
(function () {
  'use strict';

  var LISTEN_SECONDS = 5;
  var TAP_SECONDS = 5;
  var SONG_MARGIN = 5;          // ±PPM para sugerir canciones
  var SUGGESTED_ON_RESULT = 3;  // canciones en la pantalla de resultado
  var BLOCK = 256;              // muestras por bloque de nivel
  var WAVE_BARS = 40;

  var D = window.PPMDetector;
  var SONGS = (window.PPM_SONGS || []).filter(function (s) {
    return s && s.titulo && typeof s.ppm === 'number';
  });

  // ---------- Utilidades ----------
  function $(id) { return document.getElementById(id); }

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function icon(kind) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var paths = {
      music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
      dots: '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>',
      play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5z"/>'
    };
    svg.innerHTML = paths[kind];
    if (kind === 'dots') svg.setAttribute('class', 'dots');
    return svg;
  }

  function load(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* sin espacio */ }
  }

  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function formatWhen(ts, lower) {
    var d = new Date(ts);
    var now = new Date();
    var time = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var day;
    if (ts >= start) day = 'Hoy';
    else if (ts >= start - 86400000) day = 'Ayer';
    else day = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
    if (lower) day = day.toLowerCase();
    return day + ' · ' + time;
  }
  function sourceName(src) { return src === 'tap' ? 'Tap' : 'Micrófono'; }

  // ---------- Estado ----------
  var history = load('ppm.history', []);
  var settings = load('ppm.settings', { auto: true, sens: 0 });
  var current = 'medir';
  var beforeSettings = 'medir';
  var lastResult = null;      // medición recién hecha
  var songsContext = null;    // medición cuyas canciones se muestran
  var histFilter = null;      // etiqueta filtrada (null = todas)
  var openItem = null;        // id de la medición con el menú abierto
  var editingItem = null;
  var confirmDelete = null;
  var genreFilter = null;

  function sensitivity() { return settings.auto ? 0 : settings.sens; }
  function saveHistory() { save('ppm.history', history); }

  // ---------- Navegación ----------
  function go(view) {
    if (view !== 'medir' && mic.running) stopMic(true);
    if (view !== 'tap') resetTap();
    if (view === 'ajustes' && current !== 'ajustes') beforeSettings = current;
    current = view;

    document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + view; });
    $('topbar').parentElement.classList.toggle('no-tabs', view === 'ajustes');

    var tabFor = view;
    if (view === 'resultado') tabFor = lastResult && lastResult.source === 'tap' ? 'tap' : 'medir';
    document.querySelectorAll('.tab').forEach(function (t) {
      if (t.dataset.view === tabFor) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });

    if (view === 'historial') renderHistory();
    if (view === 'canciones') renderSongs();
    if (view === 'ajustes') renderSettings();
    if (view === 'medir') drawWave();
    window.scrollTo(0, 0);
  }

  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () { go(t.dataset.view); });
  });
  document.querySelectorAll('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () { go(b.dataset.go); });
  });
  $('btn-settings').addEventListener('click', function () { go('ajustes'); });
  $('btn-back').addEventListener('click', function () { go(beforeSettings || 'medir'); });

  // ---------- Canciones ----------
  function songsNear(ppm) {
    return SONGS.filter(function (s) { return Math.abs(s.ppm - ppm) <= SONG_MARGIN; })
      .sort(function (a, b) { return Math.abs(a.ppm - ppm) - Math.abs(b.ppm - ppm) || a.ppm - b.ppm; });
  }

  function spotifyUrl(song) {
    return 'https://open.spotify.com/search/' + encodeURIComponent(song.titulo + ' ' + song.artista);
  }

  function songItem(song, compact) {
    var text = h('div', { class: 'item-text' }, [h('span', { class: 'item-title', text: song.titulo })]);
    if (compact) {
      text.appendChild(h('span', { class: 'item-sub', text: song.artista + ' · ' + song.genero + ' · ' + song.ppm + ' PPM' }));
    } else {
      text.appendChild(h('span', { class: 'item-sub', text: song.artista }));
      text.appendChild(h('div', { class: 'tags' }, [
        h('span', { class: 'tag', text: song.genero }),
        h('span', { class: 'tag ppm', text: song.ppm + ' PPM' })
      ]));
    }
    var play = h('a', {
      class: 'play', href: spotifyUrl(song), target: '_blank', rel: 'noopener',
      'aria-label': 'Escuchar ' + song.titulo + ' en Spotify'
    }, [icon('play')]);
    return h('li', { class: 'item' }, [h('div', { class: 'item-main' }, [text, play])]);
  }

  function renderSongs() {
    var ctx = songsContext;
    var list = $('songs-list');
    var chips = $('songs-chips');
    list.innerHTML = '';
    chips.innerHTML = '';

    if (!ctx) {
      $('songs-head').hidden = true;
      $('songs-empty').hidden = false;
      $('songs-empty-title').textContent = 'Todavía no hay ninguna medición';
      $('songs-empty-text').textContent = 'Mide un ritmo y aquí verás canciones a esos PPM.';
      $('songs-empty-btn').hidden = false;
      return;
    }

    $('songs-head').hidden = false;
    var who = ctx.label ? 'Medición: ' + ctx.label + ' · ' : 'Medición: ';
    $('songs-from').textContent = who + formatWhen(ctx.ts, true);
    $('songs-range').textContent = 'De ' + (ctx.ppm - SONG_MARGIN) + ' a ' + (ctx.ppm + SONG_MARGIN) + ' PPM';
    $('songs-ppm').textContent = ctx.ppm;

    var all = songsNear(ctx.ppm);
    var genres = [];
    all.forEach(function (s) { if (genres.indexOf(s.genero) < 0) genres.push(s.genero); });
    if (genreFilter && genres.indexOf(genreFilter) < 0) genreFilter = null;

    if (genres.length > 1) {
      [null].concat(genres).forEach(function (g) {
        chips.appendChild(h('button', {
          class: 'chip', 'aria-pressed': String(genreFilter === g),
          text: g || 'Todos',
          onclick: function () { genreFilter = g; renderSongs(); }
        }));
      });
    }

    var shown = genreFilter ? all.filter(function (s) { return s.genero === genreFilter; }) : all;
    shown.forEach(function (s) { list.appendChild(songItem(s, false)); });

    $('songs-empty').hidden = shown.length > 0;
    $('songs-empty-btn').hidden = true;
    $('songs-empty-title').textContent = 'No hay canciones en este rango';
    $('songs-empty-text').textContent = 'Tu lista no tiene canciones entre ' + (ctx.ppm - SONG_MARGIN) + ' y ' + (ctx.ppm + SONG_MARGIN) + ' PPM. Puedes añadirlas en el archivo songs.js.';
  }

  function showSongsFor(ctx) {
    songsContext = { ppm: ctx.ppm, label: ctx.label || '', ts: ctx.ts };
    genreFilter = null;
    go('canciones');
  }

  // ---------- Resultado ----------
  function showResult(ppm, source, count) {
    lastResult = { id: null, ppm: ppm, source: source, count: count, ts: Date.now(), label: '' };
    songsContext = { ppm: ppm, label: '', ts: lastResult.ts };
    $('res-ppm').textContent = ppm;
    $('res-meta').textContent = sourceName(source) + ' · ' + LISTEN_SECONDS + ' s · ' + count + (source === 'tap' ? ' toques' : ' picos');
    $('res-label').value = '';
    $('res-save').disabled = false;
    $('res-save').textContent = 'Guardar en el historial';
    $('res-songs-title').textContent = 'Canciones sugeridas · ' + (ppm - SONG_MARGIN) + '–' + (ppm + SONG_MARGIN) + ' PPM';

    var list = $('res-songs');
    list.innerHTML = '';
    var near = songsNear(ppm);
    near.slice(0, SUGGESTED_ON_RESULT).forEach(function (s) { list.appendChild(songItem(s, true)); });
    if (!near.length) {
      list.appendChild(h('li', { class: 'item' }, [h('div', { class: 'item-main' }, [
        h('span', { class: 'item-sub', text: 'Tu lista no tiene canciones en este rango.' })
      ])]));
    }
    $('res-all-songs').hidden = near.length <= SUGGESTED_ON_RESULT;
    go('resultado');
  }

  $('res-save').addEventListener('click', function () {
    if (!lastResult || lastResult.id) return;
    lastResult.label = $('res-label').value.trim();
    lastResult.id = String(lastResult.ts) + Math.random().toString(36).slice(2, 6);
    history.unshift({
      id: lastResult.id, ppm: lastResult.ppm, source: lastResult.source,
      count: lastResult.count, ts: lastResult.ts, label: lastResult.label
    });
    saveHistory();
    songsContext.label = lastResult.label;
    $('res-save').disabled = true;
    $('res-save').textContent = 'Guardado en el historial';
    toast('Medición guardada');
  });

  // Si se cambia la etiqueta después de guardar, se actualiza
  $('res-label').addEventListener('change', function () {
    if (!lastResult || !lastResult.id) return;
    var item = history.find(function (x) { return x.id === lastResult.id; });
    if (item) {
      item.label = $('res-label').value.trim();
      lastResult.label = item.label;
      songsContext.label = item.label;
      saveHistory();
    }
  });

  $('res-all-songs').addEventListener('click', function () {
    if (lastResult) showSongsFor({ ppm: lastResult.ppm, label: $('res-label').value.trim(), ts: lastResult.ts });
  });
  $('res-repeat').addEventListener('click', function () {
    go(lastResult && lastResult.source === 'tap' ? 'tap' : 'medir');
  });
  $('res-discard').addEventListener('click', function () {
    var wasSaved = lastResult && lastResult.id;
    var src = lastResult && lastResult.source;
    lastResult = null;
    if (!wasSaved) toast('Medición descartada');
    go(src === 'tap' ? 'tap' : 'medir');
  });

  // ---------- Micrófono ----------
  var mic = {
    running: false, ctx: null, stream: null, src: null, proc: null, sink: null,
    env: [], frameDur: BLOCK / 48000, samples: 0, total: 0, raf: 0, peaks: []
  };

  function micError(title, text) {
    $('mic-error-title').textContent = title;
    $('mic-error-text').textContent = text;
    $('mic-error').hidden = false;
  }

  function setListenButton(recording) {
    var b = $('btn-listen');
    b.classList.toggle('recording', recording);
    b.disabled = recording;
    $('btn-listen-label').textContent = recording ? 'Escuchando…' : 'Escuchar 5 s';
  }

  async function startMic() {
    if (mic.running) return;
    $('mic-error').hidden = true;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      micError('El micrófono no está disponible',
        'El micrófono solo funciona si la app se abre desde una web segura (https). Mientras tanto, puedes usar el modo Tap.');
      return;
    }

    // El audio debe activarse dentro del toque del usuario (necesario en iPhone)
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!mic.ctx) mic.ctx = new AC();
    if (mic.ctx.state === 'suspended') mic.ctx.resume();

    setListenButton(true);
    $('mic-status').textContent = 'Pidiendo permiso para el micrófono…';

    try {
      mic.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    } catch (err) {
      setListenButton(false);
      $('mic-status').textContent = 'Pulsa el botón y haz palmas o golpes';
      micError('No puedo usar el micrófono',
        'Da permiso al micrófono en los ajustes del navegador y vuelve a intentarlo. También puedes usar el modo Tap.');
      return;
    }
    if (current !== 'medir') { releaseMic(); setListenButton(false); return; }
    if (mic.ctx.state === 'suspended') await mic.ctx.resume();

    var sr = mic.ctx.sampleRate;
    mic.env = [];
    mic.peaks = [];
    mic.samples = 0;
    mic.total = Math.round(LISTEN_SECONDS * sr);
    mic.frameDur = BLOCK / sr;
    mic.running = true;

    mic.src = mic.ctx.createMediaStreamSource(mic.stream);
    mic.proc = mic.ctx.createScriptProcessor(1024, 1, 1);
    mic.sink = mic.ctx.createGain();
    mic.sink.gain.value = 0;
    mic.proc.onaudioprocess = function (e) {
      if (!mic.running) return;
      var data = e.inputBuffer.getChannelData(0);
      for (var off = 0; off + BLOCK <= data.length; off += BLOCK) {
        if (mic.samples >= mic.total) break;
        var sum = 0;
        for (var i = off; i < off + BLOCK; i++) sum += data[i] * data[i];
        mic.env.push(Math.sqrt(sum / BLOCK));
        mic.samples += BLOCK;
      }
      if (mic.samples >= mic.total) setTimeout(finishMic, 0);
    };
    mic.src.connect(mic.proc);
    mic.proc.connect(mic.sink);
    mic.sink.connect(mic.ctx.destination);

    $('mic-ppm').textContent = '--';
    loopMic();
  }

  function loopMic() {
    if (!mic.running) return;
    var elapsed = mic.samples / (mic.total / LISTEN_SECONDS);
    var left = Math.max(0, Math.ceil(LISTEN_SECONDS - elapsed));
    $('mic-status').textContent = 'Escuchando… quedan ' + left + ' s';
    $('mic-progress').style.width = Math.min(100, (mic.samples / mic.total) * 100) + '%';

    var det = D.detectPeaks(mic.env, mic.frameDur, sensitivity());
    mic.peaks = det.peaks;
    $('mic-peaks').textContent = 'Picos detectados: ' + det.peaks.length;
    var live = D.computePPM(det.times);
    $('mic-ppm').textContent = live || '--';
    drawWave();
    mic.raf = requestAnimationFrame(loopMic);
  }

  function releaseMic() {
    try { if (mic.proc) { mic.proc.onaudioprocess = null; mic.proc.disconnect(); } } catch (e) {}
    try { if (mic.src) mic.src.disconnect(); } catch (e) {}
    try { if (mic.sink) mic.sink.disconnect(); } catch (e) {}
    if (mic.stream) mic.stream.getTracks().forEach(function (t) { t.stop(); });
    mic.proc = mic.src = mic.sink = mic.stream = null;
  }

  function stopMic(aborted) {
    mic.running = false;
    cancelAnimationFrame(mic.raf);
    releaseMic();
    setListenButton(false);
    if (aborted) {
      $('mic-status').textContent = 'Pulsa el botón y haz palmas o golpes';
      $('mic-progress').style.width = '0%';
    }
  }

  function finishMic() {
    if (!mic.running) return;
    stopMic(false);
    $('mic-progress').style.width = '100%';
    var det = D.detectPeaks(mic.env, mic.frameDur, sensitivity());
    mic.peaks = det.peaks;
    var ppm = D.computePPM(det.times);
    $('mic-peaks').textContent = 'Picos detectados: ' + det.peaks.length;
    drawWave();
    if (ppm) {
      $('mic-ppm').textContent = ppm;
      $('mic-status').textContent = 'Listo';
      setTimeout(function () {
        showResult(ppm, 'mic', det.peaks.length);
        $('mic-status').textContent = 'Pulsa el botón y haz palmas o golpes';
        $('mic-progress').style.width = '0%';
      }, 350);
    } else {
      $('mic-ppm').textContent = '--';
      $('mic-status').textContent = 'Pulsa el botón para volver a intentarlo';
      if (det.peaks.length < 3) {
        micError('No he detectado un ritmo claro',
          'Solo he encontrado ' + det.peaks.length + (det.peaks.length === 1 ? ' pico' : ' picos') +
          '. Acerca el móvil al sonido, busca un sitio con menos ruido o prueba el modo Tap.');
      } else {
        micError('El ritmo no es regular',
          'Los picos no siguen un ritmo constante entre 40 y 220 PPM. Vuelve a intentarlo o prueba el modo Tap.');
      }
    }
  }

  $('btn-listen').addEventListener('click', startMic);

  // ---------- Dibujo de la onda ----------
  function drawWave() {
    var canvas = $('wave');
    var w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (!w || !hgt) return;
    var dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
    var g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);

    var env = mic.env;
    var totalFrames = Math.max(1, Math.round(LISTEN_SECONDS / mic.frameDur));
    var per = totalFrames / WAVE_BARS;
    var top = 0;
    for (var i = 0; i < env.length; i++) if (env[i] > top) top = env[i];
    top = Math.max(top, 0.02);

    var peakBars = {};
    mic.peaks.forEach(function (p) { peakBars[Math.min(WAVE_BARS - 1, Math.floor(p / per))] = true; });

    var gap = 4;
    var bw = (w - gap * (WAVE_BARS - 1)) / WAVE_BARS;
    for (var b = 0; b < WAVE_BARS; b++) {
      var from = Math.floor(b * per), to = Math.floor((b + 1) * per);
      var v = 0, has = from < env.length;
      for (var j = from; j < to && j < env.length; j++) if (env[j] > v) v = env[j];
      var bh = has ? Math.max(6, (v / top) * hgt) : 6;
      var x = b * (bw + gap), y = (hgt - bh) / 2;
      g.fillStyle = peakBars[b] ? '#FF8FB1' : (has ? '#CFC3FA' : '#E4DCFF');
      roundRect(g, x, y, bw, bh, Math.min(4, bw / 2));
    }
  }
  function roundRect(g, x, y, w, hh, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + hh, r);
    g.arcTo(x + w, y + hh, x, y + hh, r);
    g.arcTo(x, y + hh, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fill();
  }
  window.addEventListener('resize', drawWave);

  // ---------- Tap ----------
  var tap = { taps: [], start: 0, raf: 0, done: false };

  function resetTap() {
    cancelAnimationFrame(tap.raf);
    tap.taps = [];
    tap.start = 0;
    tap.done = false;
    $('tap-ppm').textContent = '--';
    $('tap-count').textContent = '0 toques';
    $('tap-status').textContent = 'Toca el círculo al ritmo';
    $('tap-progress').style.width = '0%';
    $('tap-pad').disabled = false;
  }

  function onTap(e) {
    if (e) e.preventDefault();
    if (tap.done) return;
    var now = performance.now() / 1000;
    if (!tap.taps.length) { tap.start = now; loopTap(); }
    tap.taps.push(now);
    var pad = $('tap-pad');
    pad.classList.add('hit');
    setTimeout(function () { pad.classList.remove('hit'); }, 80);
    if (navigator.vibrate) navigator.vibrate(10);

    var n = tap.taps.length;
    $('tap-count').textContent = n + (n === 1 ? ' toque' : ' toques');
    var live = D.computePPM(tap.taps.map(function (t) { return t - tap.start; }));
    $('tap-ppm').textContent = live || '--';
  }

  function loopTap() {
    var elapsed = performance.now() / 1000 - tap.start;
    var left = Math.max(0, Math.ceil(TAP_SECONDS - elapsed));
    $('tap-status').textContent = 'Sigue tocando… quedan ' + left + ' s';
    $('tap-progress').style.width = Math.min(100, (elapsed / TAP_SECONDS) * 100) + '%';
    if (elapsed >= TAP_SECONDS) { finishTap(); return; }
    tap.raf = requestAnimationFrame(loopTap);
  }

  function finishTap() {
    tap.done = true;
    $('tap-pad').disabled = true;
    var times = tap.taps.map(function (t) { return t - tap.start; });
    var ppm = D.computePPM(times);
    if (ppm) {
      var count = tap.taps.length;
      setTimeout(function () { showResult(ppm, 'tap', count); }, 300);
    } else {
      $('tap-status').textContent = tap.taps.length < 3
        ? 'Necesito al menos 3 toques. Vuelve a intentarlo'
        : 'Los toques no siguen un ritmo regular. Vuelve a intentarlo';
      setTimeout(function () {
        var msg = $('tap-status').textContent;
        resetTap();
        $('tap-status').textContent = msg;
      }, 1500);
    }
  }

  var tapPad = $('tap-pad');
  if (window.PointerEvent) tapPad.addEventListener('pointerdown', onTap);
  else tapPad.addEventListener('touchstart', onTap);
  tapPad.addEventListener('keydown', function (e) {
    if (e.key === ' ' || e.key === 'Enter') { if (!e.repeat) onTap(e); else e.preventDefault(); }
  });
  tapPad.addEventListener('click', function (e) { e.preventDefault(); });

  // ---------- Historial ----------
  function renderHistory() {
    var list = $('hist-list');
    var chips = $('hist-chips');
    list.innerHTML = '';
    chips.innerHTML = '';

    var counts = {};
    history.forEach(function (m) { if (m.label) counts[m.label] = (counts[m.label] || 0) + 1; });
    var labels = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'es'); });
    if (histFilter && !counts[histFilter]) histFilter = null;

    if (labels.length) {
      [null].concat(labels).forEach(function (l) {
        chips.appendChild(h('button', {
          class: 'chip', 'aria-pressed': String(histFilter === l), text: l || 'Todas',
          onclick: function () { histFilter = l; openItem = null; renderHistory(); }
        }));
      });
    }

    var items = histFilter ? history.filter(function (m) { return m.label === histFilter; }) : history;
    $('hist-empty').hidden = history.length > 0;
    $('hist-summary').hidden = !items.length;

    if (items.length) {
      var vals = items.map(function (m) { return m.ppm; });
      $('sum-avg').textContent = Math.round(vals.reduce(function (a, b) { return a + b; }, 0) / vals.length);
      $('sum-max').textContent = Math.max.apply(null, vals);
      $('sum-min').textContent = Math.min.apply(null, vals);
    }

    items.forEach(function (m) { list.appendChild(historyItem(m)); });
  }

  function historyItem(m) {
    var li = h('li', { class: 'item' });
    var main = h('div', { class: 'item-main' }, [
      h('div', { class: 'ppm-box' }, [h('strong', { text: String(m.ppm) }), h('span', { text: 'PPM' })]),
      h('div', { class: 'item-text' }, [
        h('span', { class: 'item-title', text: m.label || 'Sin etiqueta' }),
        h('span', { class: 'item-sub', text: formatWhen(m.ts) + ' · ' + sourceName(m.source) })
      ]),
      h('button', {
        class: 'sq-btn pink', 'aria-label': 'Ver canciones a ' + m.ppm + ' PPM',
        onclick: function () { showSongsFor(m); }
      }, [icon('music')]),
      h('button', {
        class: 'sq-btn', 'aria-label': 'Más opciones', 'aria-expanded': String(openItem === m.id),
        onclick: function () {
          openItem = openItem === m.id ? null : m.id;
          editingItem = null; confirmDelete = null;
          renderHistory();
        }
      }, [icon('dots')])
    ]);
    li.appendChild(main);

    if (openItem === m.id) {
      if (editingItem === m.id) {
        var input = h('input', { type: 'text', maxlength: '40', value: m.label || '', 'aria-label': 'Nueva etiqueta', placeholder: 'Etiqueta' });
        var doSave = function () {
          m.label = input.value.trim();
          saveHistory();
          editingItem = null; openItem = null;
          renderHistory();
          toast('Etiqueta actualizada');
        };
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSave(); });
        li.appendChild(h('div', { class: 'edit-row' }, [input, h('button', { class: 'btn btn-primary', text: 'Guardar', onclick: doSave })]));
        setTimeout(function () { input.focus(); }, 0);
      } else {
        li.appendChild(h('div', { class: 'item-actions' }, [
          h('button', {
            class: 'btn btn-soft', text: 'Editar etiqueta',
            onclick: function () { editingItem = m.id; renderHistory(); }
          }),
          h('button', {
            class: 'btn btn-danger', text: confirmDelete === m.id ? 'Confirmar borrado' : 'Borrar',
            onclick: function () {
              if (confirmDelete !== m.id) { confirmDelete = m.id; renderHistory(); return; }
              history = history.filter(function (x) { return x.id !== m.id; });
              saveHistory();
              if (lastResult && lastResult.id === m.id) lastResult.id = null;
              openItem = null; confirmDelete = null;
              renderHistory();
              toast('Medición borrada');
            }
          })
        ]));
      }
    }
    return li;
  }

  // ---------- Ajustes ----------
  function renderSettings() {
    var sw = $('sw-auto');
    sw.setAttribute('aria-checked', String(settings.auto));
    $('sens').value = settings.sens;
    $('sens').disabled = settings.auto;
    $('fine-hint').hidden = !settings.auto;
  }
  $('sw-auto').addEventListener('click', function () {
    settings.auto = !settings.auto;
    save('ppm.settings', settings);
    renderSettings();
  });
  $('sens').addEventListener('input', function () {
    settings.sens = parseInt($('sens').value, 10) || 0;
    save('ppm.settings', settings);
  });

  // Instalación (Android / Chrome)
  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    $('btn-install').hidden = false;
  });
  $('btn-install').addEventListener('click', function () {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent.userChoice.finally(function () { installEvent = null; $('btn-install').hidden = true; });
  });
  window.addEventListener('appinstalled', function () { $('btn-install').hidden = true; });

  // ---------- Inicio ----------
  if (history.length) songsContext = { ppm: history[0].ppm, label: history[0].label, ts: history[0].ts };
  go('medir');

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
