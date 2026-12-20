/* Position-predictive SFANC demo. Plain JavaScript, no dependencies. Data: data/demo.json and data/audio/<condition>/<method>_M<k>.mp3 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const METHODS = [
    { id: 'off', name: 'ANC off', desc: 'control loudspeakers silent', color: '--m-off' },
    { id: 'fix5', name: 'Fixed filter', desc: 'one filter, trained with the source at the centre', color: '--m-fix5' },
    { id: 'adapt', name: 'Adaptive LMS', desc: 'adapts from zero while the source moves', color: '--m-adapt' },
    { id: 'nopred', short: 'No prediction', name: 'SFANC, no prediction', desc: 'picks the filter for where the source was heard', color: '--m-nopred' },
    { id: 'pred', short: 'With prediction', name: 'SFANC with prediction', desc: 'picks the filter for where the source will be', color: '--m-pred' },
  ];
  const NOISE = { white: 'White noise', engine: 'Engine', aircraft: 'Aircraft', motorbike: 'Motorbike', suv: 'SUV pass-by' };
  const TRAJ = {
    v200: ['200 mm/s', '−1000 → +1000 → −1000 mm at a constant 200 mm/s.'],
    v300: ['300 mm/s', '−1000 → +1000 → −1000 mm at a constant 300 mm/s.'],
    v400: ['400 mm/s', '−1000 → +1000 → −1000 mm at a constant 400 mm/s.'],
    v500: ['500 mm/s', '−1000 → +1000 → −1000 mm at a constant 500 mm/s.'],
    a125: ['Slow start', 'Accelerates gently (125 mm/s²) up to 500 mm/s and stops hard at each end.'],
    d125: ['Slow stop', 'Starts hard, runs at 500 mm/s and decelerates gently (125 mm/s²) into each end.'],
    r1b: ['Back and forth', '−1000 → +400 → −400 → +1000 → −1000 mm at 400 mm/s, with two reversals mid-way.'],
  };
  // scene geometry (px): 340 px per metre, +x to the right
  const SC = 340, X0 = 500, RAIL = 96, REF = RAIL + 0.63 * SC, WIN = RAIL + 0.95 * SC;
  const px = (mm) => X0 + (mm / 1000) * SC;
  const MICS = [[610, 556], [500, 640], [390, 556], [474, 556], [526, 556], [500, 500]];   // M1..M6 (M4 below / M5 above the axis: drawn side by side)

  const state = { noise: 'white', traj: 'v400', method: 'pred', mic: 5 };
  let data = null, cond = null, T = 1;
  const muted = new URLSearchParams(location.search).has('mute');
  const el = (name, attrs = {}, text) => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const cssVar = (m) => `var(${METHODS.find((x) => x.id === m).color})`;
  const key = () => `${state.noise}_${state.traj}`;

  /* ---------- audio ---------- */
  let ctx = null, gain = null, src = null, playing = false, t0 = 0, pausedAt = 0, loadToken = 0;
  const cache = new Map();          // "cond|mic" -> {method: {buf, lead}}
  const buffers = () => cache.get(`${key()}|${state.mic}`);
  function ensureCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      gain = ctx.createGain();
      gain.gain.value = muted ? 0 : +$('volume').value;
      gain.connect(ctx.destination);
    }
    return ctx;
  }
  async function load() {
    const k = `${key()}|${state.mic}`, token = ++loadToken;
    if (cache.has(k)) { ready(); return; }
    $('play').disabled = true;
    $('tStatus').textContent = 'loading…';
    ensureCtx();
    try {
      const out = {};
      await Promise.all(METHODS.map(async (m) => {
        const r = await fetch(`data/audio/${key()}/${m.id}_M${state.mic + 1}.mp3`);
        if (!r.ok) throw new Error(`${r.status} ${r.url}`);
        const buf = await ctx.decodeAudioData(await r.arrayBuffer());
        const extra = buf.duration - cond.samples / data.meta.fs_audio;      // decoders that keep the MP3 encoder delay return a longer buffer
        out[m.id] = { buf, lead: extra > 0.03 ? 1105 / data.meta.fs_audio : 0, extra };
      }));
      cache.set(k, out);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
      if (token === loadToken) ready();
    } catch (e) {
      if (token === loadToken) $('tStatus').textContent = 'could not load the audio';
      console.error(e);
    }
  }
  function ready() {
    $('play').disabled = false;
    $('tStatus').textContent = '';
    if (playing) startSource(now());
  }
  function now() { return playing && ctx ? Math.min(ctx.currentTime - t0, T) : pausedAt; }
  function stopSource() {
    if (src) { src.onended = null; try { src.stop(); } catch (e) { /* not started */ } src.disconnect(); src = null; }
  }
  function startSource(t) {
    const b = buffers();
    stopSource();
    if (!b) return;
    const { buf, lead } = b[state.method];
    src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    src.onended = () => { if (playing) { if ($('loop').checked) { t0 = ctx.currentTime; startSource(0); } else { playing = false; pausedAt = 0; ui(); } } };
    t0 = ctx.currentTime - t;
    src.start(0, Math.min(t + lead, buf.duration - 0.01), Math.max(T - t, 0.01));
  }
  function play() {
    ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    if (!buffers()) return;
    playing = true;
    startSource(pausedAt >= T - 0.05 ? 0 : pausedAt);
    ui();
  }
  function pause() { pausedAt = now(); playing = false; stopSource(); ui(); }
  function seek(t) { pausedAt = Math.max(0, Math.min(t, T - 0.02)); if (playing) startSource(pausedAt); }

  /* ---------- lookups ---------- */
  function posAt(t) {
    const p = cond.pos[state.method], i = Math.min(Math.max(t / cond.pos_dt, 0), p.length - 1), a = Math.floor(i), b = Math.min(a + 1, p.length - 1);
    return p[a] + (p[b] - p[a]) * (i - a);
  }
  function classAt(t) {
    if (state.method === 'fix5') return 5;
    const c = cond.classes[state.method];
    if (!c) return null;
    let k = -1;
    for (const [tt, kk] of c) { if (tt <= t) k = kk; else break; }
    return k;
  }

  /* ---------- scene ---------- */
  const scene = $('scene');
  let cells = [], nums = [], srcG, ray, srcMark, micEls = [];
  function buildScene() {
    scene.setAttribute('viewBox', '0 0 1000 740');
    scene.append(el('text', { x: 126, y: 22, class: 'small' }, 'filter classes 0–10'));
    for (let k = 0; k < 11; k++) {
      const c = el('rect', { x: px(-1100 + 200 * k) + 1, y: 34, width: 0.2 * SC - 2, height: 28, rx: 5, class: 'cell' });
      const n = el('text', { x: px(-1000 + 200 * k), y: 53, class: 'cellnum' }, String(k));
      scene.append(c, n);
      cells.push(c); nums.push(n);
    }
    srcMark = el('rect', { y: 31, width: 0.2 * SC + 4, height: 34, rx: 7, class: 'srcmark' });
    scene.append(srcMark);
    scene.append(el('rect', { x: 245, y: WIN, width: 510, height: 306, class: 'room' }));
    scene.append(el('line', { x1: 245, y1: WIN, x2: 398, y2: WIN, class: 'wall' }), el('line', { x1: 602, y1: WIN, x2: 755, y2: WIN, class: 'wall' }));
    scene.append(el('line', { x1: px(-1000), y1: RAIL, x2: px(1000), y2: RAIL, class: 'rail' }));
    for (const mm of [-1000, 0, 1000]) {
      scene.append(el('line', { x1: px(mm), y1: RAIL - 7, x2: px(mm), y2: RAIL + 7, class: 'tick' }));
      scene.append(el('text', { x: px(mm), y: RAIL + 30, 'text-anchor': 'middle', class: 'small' }, mm === 0 ? '0' : `${mm > 0 ? '+' : '−'}1000 mm`));
    }
    scene.append(el('text', { x: px(1000) + 22, y: RAIL + 6, class: 'small' }, 'rail'));
    ray = el('line', { x2: X0, y2: WIN, class: 'ray' });
    scene.append(ray);
    for (const x of [-0.225, -0.075, 0.075, 0.225]) scene.append(el('circle', { cx: X0 + x * SC, cy: REF, r: 6, class: 'ref' }));
    scene.append(el('text', { x: X0 + 0.225 * SC + 16, y: REF + 5 }, '4 reference mics'));
    for (const x of [0.24, 0.14, -0.14, -0.24]) scene.append(el('rect', { x: X0 + x * SC - 7, y: WIN - 7, width: 14, height: 14, rx: 2, class: 'spk' }));
    scene.append(el('text', { x: 392, y: WIN - 14, 'text-anchor': 'end' }, 'open window'));
    scene.append(el('text', { x: 612, y: WIN - 14 }, '6 control loudspeakers'));
    for (const x of [0.15, 0.06, -0.06, -0.15]) scene.append(el('circle', { cx: X0 + x * SC, cy: WIN + 34, r: 4, class: 'err' }));
    scene.append(el('text', { x: X0 + 0.15 * SC + 14, y: WIN + 39, class: 'small' }, '6 error mics'));
    MICS.forEach(([x, y], i) => {
      const g = el('g', { class: 'mic', tabindex: 0, role: 'button', 'aria-label': `Listen at monitoring microphone M${i + 1}` });
      g.append(el('circle', { cx: x, cy: y, r: 21 }), el('text', { x, y: y + 6, 'text-anchor': 'middle' }, `M${i + 1}`));
      g.addEventListener('click', () => setMic(i));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMic(i); } });
      scene.append(g);
      micEls.push(g);
    });
    scene.append(el('text', { x: X0, y: 700, 'text-anchor': 'middle', class: 'small' }, 'monitoring mics M1–M6'));

    srcG = el('g');
    srcG.append(el('circle', { r: 19, class: 'srcring' }), el('circle', { r: 11, class: 'src' }));
    scene.append(srcG);
    scene.append(el('text', { x: px(-1000) - 4, y: RAIL - 16, 'text-anchor': 'middle', class: 'small' }, 'noise source'));
  }
  function drawScene(t) {
    const x = px(posAt(t)), kSrc = Math.max(0, Math.min(10, Math.round((posAt(t) + 1000) / 200))), kUse = classAt(t);
    srcG.setAttribute('transform', `translate(${x},${RAIL})`);
    ray.setAttribute('x1', x); ray.setAttribute('y1', RAIL);
    srcMark.setAttribute('x', px(-1100 + 200 * kSrc) - 2);
    cells.forEach((c, k) => {
      const use = kUse !== null && k === kUse;
      c.setAttribute('class', use ? 'cell use' : 'cell');
      c.style.setProperty('--c', cssVar(state.method));
      nums[k].setAttribute('class', use ? 'cellnum use' : 'cellnum');
    });
    const line = $('classLine');
    let html;
    if (state.method === 'off') html = 'ANC off: the control loudspeakers are silent.';
    else if (state.method === 'adapt') html = 'Adaptive LMS: the control filter is updated at every sample; it does not use the filter bank.';
    else if (kUse === -1 || kUse === null) html = 'Waiting for the first decision (output off).';
    else {
      const d = Math.abs(kUse - kSrc);
      html = `Filter in use: <b>class ${kUse}</b>${state.method === 'fix5' ? ' (fixed)' : ''} · source in <b>class ${kSrc}</b> `
        + (d === 0 ? '✓' : `<span class="bad">${d} class${d > 1 ? 'es' : ''} off</span>`);
    }
    if (line.dataset.h !== html) { line.innerHTML = html; line.dataset.h = html; }
  }

  /* ---------- chart ---------- */
  const chart = $('chart');
  const CH = { l: 50, r: 12, t: 30, b: 34, w: 1000, h: 280 };
  let head, yLo = 50, yHi = 80;
  const cx = (t) => CH.l + (t / T) * (CH.w - CH.l - CH.r);
  const cy = (v) => CH.t + (1 - (v - yLo) / (yHi - yLo)) * (CH.h - CH.t - CH.b);
  function drawChart() {
    chart.replaceChildren();
    const all = METHODS.flatMap((m) => cond.level[m.id][state.mic]);
    yLo = Math.floor((Math.min(...all) - 1) / 5) * 5; yHi = Math.ceil((Math.max(...all) + 1) / 5) * 5;
    for (let v = yLo; v <= yHi; v += 5) {
      chart.append(el('line', { x1: CH.l, x2: CH.w - CH.r, y1: cy(v), y2: cy(v), class: 'gridl' }));
      chart.append(el('text', { x: CH.l - 8, y: cy(v) + 4, 'text-anchor': 'end' }, String(v)));
    }
    chart.append(el('text', { x: 6, y: 16 }, 'dB SPL'));
    const step = T > 16 ? 4 : 2;
    for (let s = 0; s <= T; s += step) chart.append(el('text', { x: cx(s), y: CH.h - 12, 'text-anchor': 'middle' }, `${s} s`));
    chart.append(el('line', { x1: cx(cond.dur), x2: cx(cond.dur), y1: CH.t, y2: CH.h - CH.b, class: 'stopl' }));
    chart.append(el('text', { x: cx(cond.dur) - 6, y: CH.t + 12, 'text-anchor': 'end' }, 'source stops'));
    const order = METHODS.filter((m) => m.id !== state.method).concat(METHODS.filter((m) => m.id === state.method));
    for (const m of order) {
      const v = cond.level[m.id][state.mic];
      let d = `M${cx(0)},${cy(v[0])}`;
      for (let i = 0; i < v.length; i++) d += `V${cy(v[i]).toFixed(1)}H${cx(Math.min((i + 1) * cond.frame, T)).toFixed(1)}`;
      const p = el('path', { d, class: `ln${m.id === state.method ? ' sel' : ''}${m.id === 'off' ? ' off' : ''}` });
      p.style.setProperty('--c', cssVar(m.id));
      chart.append(p);
    }
    head = el('line', { y1: CH.t, y2: CH.h - CH.b, class: 'head' });
    chart.append(head);
  }
  function drawHead(t) {
    head.setAttribute('x1', cx(t)); head.setAttribute('x2', cx(t));
    const i = Math.min(Math.floor(t / cond.frame), cond.level.off[state.mic].length - 1);
    const a = cond.level.off[state.mic][i], b = cond.level[state.method][state.mic][i];
    const t0 = i * cond.frame, span = `${t0.toFixed(2)}–${(t0 + cond.frame).toFixed(2)} s`;
    let s = `${span} · ANC off ${a.toFixed(1)} dB SPL`;
    if (state.method !== 'off') {
      s += ` · ${METHODS.find((m) => m.id === state.method).name} ${b.toFixed(1)} dB SPL`;
      const first = (cond.classes[state.method] || []).find(([, k]) => k >= 0);   // SFANC: nothing is selected until the first decision after the start
      if (first && t0 < first[0]) s += ` · no filter in use yet (first one at ${first[0].toFixed(2)} s)`;
      else s += ` · ${Math.abs(a - b).toFixed(1)} dB ${a - b >= 0 ? 'lower' : 'higher'}`;
    }
    if ($('levelNow').textContent !== s) $('levelNow').textContent = s;
  }

  /* ---------- panels ---------- */
  function drawBars() {
    const box = $('bars');
    box.replaceChildren();
    for (const m of METHODS.slice(1)) {
      const r = cond.reduction[m.id], v = r.mics[state.mic];
      const row = document.createElement('div');
      row.className = `bar${m.id === state.method ? ' sel' : ''}`;
      row.style.setProperty('--c', cssVar(m.id));
      row.innerHTML = `<span class="lab">${m.short || m.name}</span><span class="track"><span class="fill${v < 0 ? ' neg' : ''}" style="width:${Math.min(Math.abs(v) / 14 * 100, 100)}%"></span></span>`
        + `<span class="val">${v.toFixed(1).replace('-', '−')} dB</span>`;
      box.append(row);
    }
    const mean = METHODS.slice(1).map((m) => `${m.name.replace('SFANC, no prediction', 'no prediction').replace('SFANC with prediction', 'with prediction')} ${cond.reduction[m.id].mean.toFixed(1).replace('-', '−')}`).join(' · ');
    const a = cond.accuracy[state.method];
    $('accLine').innerHTML = `Mean over M1–M6 (dB): ${mean}.` + (a ? `<br>In this run the filter in use matched the source position ${Math.round(a.right_time)} % of the time (${a.decisions} decisions).` : '');
  }
  function drawTable() {
    const t = $('table');
    const cols = METHODS.slice(1);
    t.innerHTML = `<thead><tr><th>Noise · trajectory</th>${cols.map((m) => `<th><span class="sw" style="--c:${cssVar(m.id)}"></span>${m.name}</th>`).join('')}</tr></thead>`;
    const body = document.createElement('tbody');
    for (const [k, c] of Object.entries(data.conditions)) {
      const vals = cols.map((m) => c.reduction[m.id].mean), best = Math.max(...vals);
      const tr = document.createElement('tr');
      tr.dataset.k = k;
      tr.innerHTML = `<td>${NOISE[c.noise]} · ${TRAJ[c.traj][0]}</td>` + vals.map((v) => `<td class="${v === best ? 'best' : ''}">${v.toFixed(1).replace('-', '−')} dB</td>`).join('');
      tr.addEventListener('click', () => { state.noise = c.noise; state.traj = c.traj; selectCondition(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      body.append(tr);
    }
    t.append(body);
  }
  function buttons() {
    const nb = $('noiseButtons'), tb = $('trajButtons'), mb = $('methodButtons');
    for (const [id, name] of Object.entries(NOISE)) {
      const b = document.createElement('button');
      b.textContent = name; b.dataset.id = id;
      b.addEventListener('click', () => { state.noise = id; if (id !== 'white') state.traj = 'v400'; selectCondition(); });
      nb.append(b);
    }
    for (const [id, [name]] of Object.entries(TRAJ)) {
      const b = document.createElement('button');
      b.textContent = name; b.dataset.id = id;
      b.addEventListener('click', () => { state.traj = id; selectCondition(); });
      tb.append(b);
    }
    for (let i = 0; i < 6; i++) {
      const b = document.createElement('button');
      b.textContent = `M${i + 1}`; b.dataset.i = i;
      b.addEventListener('click', () => setMic(i));
      $('micButtons').append(b);
    }
    METHODS.forEach((m, i) => {
      const b = document.createElement('button');
      b.dataset.id = m.id;
      b.style.setProperty('--c', cssVar(m.id));
      b.innerHTML = `<span class="sw"></span><span><span class="name">${m.name}</span><span class="desc">${m.desc}</span></span><span class="key">${i + 1}</span>`;
      b.addEventListener('click', () => setMethod(m.id));
      mb.append(b);
    });
  }
  function ui() {
    for (const b of $('noiseButtons').children) b.setAttribute('aria-pressed', b.dataset.id === state.noise);
    for (const b of $('trajButtons').children) {
      b.setAttribute('aria-pressed', b.dataset.id === state.traj);
      b.disabled = !data.conditions[`${state.noise}_${b.dataset.id}`];
    }
    for (const b of $('methodButtons').children) b.setAttribute('aria-pressed', b.dataset.id === state.method);
    micEls.forEach((g, i) => g.setAttribute('class', i === state.mic ? 'mic sel' : 'mic'));
    for (const x of $('micButtons').children) x.setAttribute('aria-pressed', +x.dataset.i === state.mic);
    $('micName').textContent = $('micName2').textContent = `M${state.mic + 1}`;
    $('trajNote').textContent = TRAJ[state.traj][1] + (state.noise === 'white' ? '' : ' The real noises were recorded at 400 mm/s only.');
    $('play').textContent = playing ? '❚❚' : '▶';
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    for (const tr of $('table').querySelectorAll('tbody tr')) tr.className = tr.dataset.k === key() ? 'sel' : '';
  }
  function selectCondition() {
    const wasPlaying = playing;
    if (playing) { playing = false; stopSource(); }
    pausedAt = 0;
    cond = data.conditions[key()];
    T = cond.dur + cond.post;
    $('scrub').max = T; $('tDur').textContent = `${T.toFixed(1)} s`;
    drawChart(); drawBars(); ui(); frame();
    load().then(() => { if (wasPlaying && buffers()) play(); });
  }
  function setMethod(id) { state.method = id; drawChart(); drawBars(); ui(); if (playing) startSource(now()); frame(); }
  function setMic(i) {
    if (i === state.mic) return;
    const t = now();
    state.mic = i;
    if (playing) { stopSource(); pausedAt = t; }
    drawChart(); drawBars(); ui(); frame();
    const was = playing;
    load().then(() => { if (was && buffers()) { t0 = ctx.currentTime - t; } });
  }
  function frame() {
    if (!cond) return;
    const t = Math.min(now(), T);
    drawScene(t); drawHead(t);
    $('tNow').textContent = `${t.toFixed(1)} s`;
    if (document.activeElement !== $('scrub')) $('scrub').value = t;
  }
  function loop() { frame(); requestAnimationFrame(loop); }

  /* ---------- start ---------- */
  async function init() {
    data = await (await fetch('data/demo.json')).json();
    $('dateA').textContent = data.meta.recorded.pred; $('dateB').textContent = data.meta.recorded.fix5;
    if (muted) $('muted').hidden = false;
    buildScene(); buttons(); drawTable();
    $('play').addEventListener('click', () => (playing ? pause() : play()));
    $('scrub').addEventListener('input', (e) => seek(+e.target.value));
    $('volume').addEventListener('input', (e) => { if (gain && !muted) gain.gain.value = +e.target.value; });
    document.addEventListener('keydown', (e) => {
      if (e.target.matches('input, button, [role=button]') && e.key === ' ') return;
      if (e.key === ' ') { e.preventDefault(); playing ? pause() : play(); }
      const n = '12345'.indexOf(e.key);
      if (n >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) setMethod(METHODS[n].id);
    });
    selectCondition();
    requestAnimationFrame(loop);
    window.__demo = { state, cache, now: () => now(), isPlaying: () => playing };
  }
  init().catch((e) => { document.querySelector('main').insertAdjacentHTML('afterbegin', '<p class="card">Could not load the demo data. Serve this folder over http(s); it does not work from a file:// address.</p>'); console.error(e); });
})();
