// تسجيل القطعة كلها مرة واحدة (أو رفع ملف صوتي) والتطبيق يقطّعها جمل عند السكتات
import { db } from './db.js';
import { $app, ui, uid, esc, go, savePiece, header } from './util.js';
import { canRecord } from './audio.js';

const HOP = 0.01;        // كل فريم 10 مللي ثانية
const MIN_SIL = 0.12;    // أقل سكتة نعتبرها فاصل
const PAD = 0.12;        // هامش قبل وبعد الكلام في كل جملة
const MIN_SEG = 0.3;     // أقصر جملة مسموحة
const OUT_RATE = 16000;  // الصوت المحفوظ: مونو 16 كيلوهرتز (كفاية للكلام وحجمه صغير)

/* ───────────── تحليل الصوت ───────────── */

// طاقة الصوت كل 10 مللي ثانية (بالديسيبل)
export function energy(buffer) {
  const sr = buffer.sampleRate;
  const hop = Math.max(1, Math.round(sr * HOP));
  const chs = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const n = Math.floor(buffer.length / hop);
  const lin = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * hop;
    for (let j = 0; j < hop; j++) {
      let v = 0;
      for (const ch of chs) v += ch[o + j];
      v /= chs.length;
      s += v * v;
    }
    lin[i] = Math.sqrt(s / hop);
  }
  const dbs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // تنعيم بسيط على 3 فريمات
    const v = (lin[Math.max(0, i - 1)] + lin[i] + lin[Math.min(n - 1, i + 1)]) / 3;
    dbs[i] = 20 * Math.log10(v + 1e-6);
  }
  return { lin, dbs, n };
}

// sens من 0 لـ 1: كل ما تكبر، السكتات الأخف بتتحسب فواصل
export function threshold(dbs, sens = 0.5) {
  const sorted = Float32Array.from(dbs).sort();
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -120;
  const peak = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  return floor + (peak - floor) * (0.15 + 0.3 * sens);
}

// يحدد بداية ونهاية كل جملة (بالثواني)
// weights: طول نص كل جملة — بيساعد نعرف السكتة المتوقعة فين
export function detectSegments(dbs, weights, sens = 0.5) {
  const n = dbs.length, N = weights.length;
  const thr = threshold(dbs, sens);
  let s0 = 0, s1 = n - 1;
  while (s0 < n && dbs[s0] < thr) s0++;
  while (s1 > s0 && dbs[s1] < thr) s1--;
  if (s0 >= s1) { s0 = 0; s1 = n - 1; }

  // السكتات جوه الكلام
  const minF = Math.round(MIN_SIL / HOP);
  const runs = [];
  for (let i = s0; i <= s1; i++) {
    if (dbs[i] >= thr) continue;
    let j = i;
    while (j <= s1 && dbs[j] < thr) j++;
    if (j - i >= minF) runs.push({ pos: (i + j) / 2, len: j - i });
    i = j;
  }

  const cuts = N > 1 ? chooseCuts(runs, weights, s0, s1) : [];
  const bounds = [s0, ...cuts, s1].map((f) => f * HOP);
  return { thr, bounds: bounds.map((t, k) => (k === 0 ? Math.max(0, t - PAD) : k === bounds.length - 1 ? t + PAD : t)), silences: runs.length };
}

// نختار N-1 سكتة بالترتيب: أطول سكتة + أقرب لمكانها المتوقع من طول النص
function chooseCuts(runs, weights, s0, s1) {
  const N = weights.length, span = s1 - s0, avg = span / N;
  const total = weights.reduce((a, b) => a + b, 0);
  const expected = [];
  let acc = 0;
  for (let k = 0; k < N - 1; k++) { acc += weights[k]; expected.push(s0 + span * (acc / total)); }

  // مرشحين: السكتات الحقيقية + نقطة احتياطية في المكان المتوقع (لو السكتات مش كفاية)
  const cands = [...runs.map((r) => ({ ...r, synth: false })), ...expected.map((pos) => ({ pos, len: 0, synth: true }))]
    .sort((a, b) => a.pos - b.pos);
  const M = cands.length;
  const minGap = MIN_SEG / HOP;
  const base = cands.map((c) => (c.synth ? -3 : 2 * Math.log(1 + (c.len * HOP) / 0.15)));
  const score = (k, j) => base[j] - 3 * (Math.abs(cands[j].pos - expected[k]) / avg);

  // برمجة ديناميكية: أحسن ترتيب لـ N-1 قطع
  const NEG = -1e9;
  let prev = cands.map((c, j) => (c.pos - s0 >= minGap ? score(0, j) : NEG));
  const back = [prev.map(() => -1)];
  for (let k = 1; k < N - 1; k++) {
    const cur = new Array(M).fill(NEG), bk = new Array(M).fill(-1);
    for (let j = 0; j < M; j++) {
      let best = NEG, bi = -1;
      for (let i = 0; i < j; i++) {
        if (prev[i] > best && cands[j].pos - cands[i].pos >= minGap) { best = prev[i]; bi = i; }
      }
      if (bi >= 0) { cur[j] = best + score(k, j); bk[j] = bi; }
    }
    prev = cur; back.push(bk);
  }
  let j = -1, best = NEG;
  for (let i = 0; i < M; i++) if (s1 - cands[i].pos >= minGap && prev[i] > best) { best = prev[i]; j = i; }
  if (j < 0) return expected; // التسجيل قصير جدًا — نقسم بالنسبة
  const out = [];
  for (let k = N - 2; k >= 0; k--) { out.unshift(cands[j].pos); j = back[k][j]; }
  return out;
}

// نشيل السكوت من أول وآخر كل جملة
export function trimRegion(dbs, thr, a, b) {
  let i = Math.floor(a / HOP), j = Math.min(dbs.length - 1, Math.ceil(b / HOP));
  while (i < j && dbs[i] < thr) i++;
  while (j > i && dbs[j] < thr) j--;
  if (i >= j) return [a, b];
  return [Math.max(a, i * HOP - PAD), Math.min(b, j * HOP + PAD)];
}

/* ───────────── WAV ───────────── */
export function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function toMono16k(buffer) {
  const len = Math.ceil(buffer.duration * OUT_RATE);
  const off = new OfflineAudioContext(1, len, OUT_RATE);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

/* ───────────── الشاشة ───────────── */
export async function viewRecordAll(id) {
  const piece = await db.get('pieces', id);
  if (!piece || !piece.segments.length) return go('#/');
  const N = piece.segments.length;
  const weights = piece.segments.map((s) => s.text.replace(/\s+/g, '').length + 4);
  const hadAudio = piece.segments.some((s) => s.audioId);

  let state = 'idle'; // idle | recording | processing | edit
  let rec = null;     // { stream, recorder, chunks, ctx, analyser, t0, raf }
  let actx = null;    // AudioContext للتشغيل
  let buffer = null, en = null, thr = 0, sens = 0.5, bounds = [], silences = 0;
  let playing = null; // { src, k }
  let pxPerSec = 60;

  const ctx = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const regions = () => Array.from({ length: N }, (_, k) => trimRegion(en.dbs, thr, bounds[k], bounds[k + 1]));

  function stopPlay() {
    if (playing) { try { playing.src.stop(); } catch { /* خلص */ } playing = null; }
    $app.querySelectorAll('.ra-seg.playing').forEach((el) => el.classList.remove('playing'));
    drawWave();
  }

  function play(k, all = false) {
    stopPlay();
    const [a] = regions()[k];
    const b = all ? buffer.duration : regions()[k][1];
    const src = ctx().createBufferSource();
    src.buffer = buffer;
    src.connect(ctx().destination);
    src.start(0, a, b - a);
    playing = { src, k, all, t0: ctx().currentTime - a };
    src.onended = () => { if (playing?.src === src) stopPlay(); };
    $app.querySelector(`.ra-seg[data-k="${k}"]`)?.classList.add('playing');
    const tick = () => { if (playing?.src === src) { drawWave(); requestAnimationFrame(tick); } };
    tick();
  }

  function runDetect() {
    const r = detectSegments(en.dbs, weights, sens);
    thr = r.thr; bounds = r.bounds; silences = r.silences;
  }

  async function loadBlob(blob) {
    state = 'processing'; render();
    try {
      buffer = await ctx().decodeAudioData(await blob.arrayBuffer());
    } catch {
      state = 'idle'; render();
      $app.querySelector('#raErr').textContent = 'معرفتش أقرا الملف ده. جرب ملف mp3 أو m4a أو wav.';
      return;
    }
    en = energy(buffer);
    runDetect();
    state = 'edit';
    render();
  }

  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      recorder.start(1000);
      const c = ctx();
      const analyser = c.createAnalyser();
      analyser.fftSize = 1024;
      c.createMediaStreamSource(stream).connect(analyser);
      rec = { stream, recorder, chunks, analyser, t0: performance.now() };
      state = 'recording';
      render();
      const data = new Float32Array(analyser.fftSize);
      const meter = () => {
        if (!rec) return;
        analyser.getFloatTimeDomainData(data);
        let s = 0; for (const v of data) s += v * v;
        const lvl = Math.min(1, Math.sqrt(s / data.length) * 6);
        const m = $app.querySelector('#raMeter'); if (m) m.style.transform = `scaleX(${lvl.toFixed(3)})`;
        const t = $app.querySelector('#raTime'); if (t) t.textContent = fmt((performance.now() - rec.t0) / 1000);
        rec.raf = requestAnimationFrame(meter);
      };
      meter();
    } catch {
      $app.querySelector('#raErr').textContent = 'مش قادر أوصل للمايك. اسمح للتطبيق يستخدم المايكروفون.';
    }
  }

  function stopRec() {
    if (!rec) return Promise.resolve(null);
    const r = rec; rec = null;
    cancelAnimationFrame(r.raf);
    return new Promise((resolve) => {
      r.recorder.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(r.chunks, { type: r.recorder.mimeType || 'audio/webm' }));
      };
      r.recorder.stop();
    });
  }

  async function save() {
    if (hadAudio && !confirm('الجمل دي ليها تسجيلات قديمة، هتتمسح ويتحط مكانها التقطيع الجديد. تكمل؟')) return;
    const btn = $app.querySelector('[data-act="save"]');
    btn.disabled = true; btn.textContent = 'بحفظ…';
    stopPlay();
    const mono = await toMono16k(buffer);
    const regs = regions();
    for (let k = 0; k < N; k++) {
      const seg = piece.segments[k];
      if (seg.audioId) await db.del('audio', seg.audioId);
      const [a, b] = regs[k];
      const blob = encodeWav(mono.subarray(Math.floor(a * OUT_RATE), Math.ceil(b * OUT_RATE)), OUT_RATE);
      const aid = uid();
      await db.put('audio', { id: aid, blob });
      seg.audioId = aid;
      seg.dur = b - a;
    }
    await savePiece(piece);
    go(`#/edit/${piece.id}`);
  }

  /* ───── رسم الموجة ───── */
  function drawWave() {
    const cv = $app.querySelector('#raWave');
    if (!cv || !en) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(cv.parentElement.clientWidth, Math.ceil(buffer.duration * pxPerSec));
    const H = 140;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#0f766e';
    const muted = css.getPropertyValue('--muted').trim() || '#888';
    const X = (t) => W - (t / buffer.duration) * W; // من اليمين للشمال زي القراية
    const regs = regions();
    // خلفية كل جملة
    regs.forEach(([a, b], k) => {
      g.fillStyle = k % 2 ? 'rgba(15,118,110,.10)' : 'rgba(180,83,9,.10)';
      g.fillRect(X(b), 0, X(a) - X(b), H);
      g.fillStyle = muted; g.font = 'bold 12px system-ui';
      g.textAlign = 'center';
      g.fillText(String(k + 1), (X(a) + X(b)) / 2, 14);
    });
    // الموجة
    const peak = Math.max(...en.lin) || 1;
    g.fillStyle = accent;
    for (let x = 0; x < W; x++) {
      const t0 = ((W - x - 1) / W) * buffer.duration, t1 = ((W - x) / W) * buffer.duration;
      let m = 0;
      for (let f = Math.floor(t0 / HOP); f <= Math.min(en.n - 1, Math.ceil(t1 / HOP)); f++) m = Math.max(m, en.lin[f]);
      const h = Math.max(1, (m / peak) * (H - 40));
      g.fillRect(x, (H + 10) / 2 - h / 2, 1, h);
    }
    // خطوط القطع
    for (let k = 1; k < N; k++) {
      const x = X(bounds[k]);
      g.fillStyle = '#b91c1c';
      g.fillRect(x - 1, 18, 2, H - 18);
      g.beginPath(); g.arc(x, H - 8, 7, 0, Math.PI * 2); g.fill();
    }
    // مكان التشغيل
    if (playing) {
      const t = ctx().currentTime - playing.t0;
      g.fillStyle = '#1d2a2e'; g.fillRect(X(t), 0, 2, H);
    }
  }

  function bindWave() {
    const cv = $app.querySelector('#raWave');
    if (!cv) return;
    const toT = (e) => { const r = cv.getBoundingClientRect(); return ((r.right - e.clientX) / r.width) * buffer.duration; };
    let drag = null, moved = false;
    cv.onpointerdown = (e) => {
      const t = toT(e);
      const tol = 14 / (cv.getBoundingClientRect().width / buffer.duration);
      let best = -1, bd = tol;
      for (let k = 1; k < N; k++) { const d = Math.abs(bounds[k] - t); if (d < bd) { bd = d; best = k; } }
      moved = false;
      if (best > 0) { drag = best; cv.setPointerCapture(e.pointerId); e.preventDefault(); }
      else drag = null;
    };
    cv.onpointermove = (e) => {
      if (!drag) return;
      moved = true;
      bounds[drag] = Math.min(bounds[drag + 1] - MIN_SEG, Math.max(bounds[drag - 1] + MIN_SEG, toT(e)));
      drawWave();
    };
    cv.onpointerup = (e) => {
      if (drag) { drag = null; renderList(); return; }
      if (moved) return;
      const t = toT(e);
      const k = bounds.findIndex((b, i) => i < N && t >= b && t < bounds[i + 1]);
      if (k >= 0) play(k);
    };
  }

  function renderList() {
    const box = $app.querySelector('#raList');
    if (!box) return;
    const regs = regions();
    box.innerHTML = piece.segments.map((s, k) => `
      <li class="ra-seg ${playing?.k === k ? 'playing' : ''}" data-k="${k}">
        <button class="btn small" data-act="play" data-k="${k}">▶</button>
        <span class="num">${k + 1}</span>
        <span class="txt" dir="auto">${esc(s.text)}</span>
        <small>${(regs[k][1] - regs[k][0]).toFixed(1)} ث</small>
        ${k < N - 1 ? `<span class="nudge"><button class="btn small ghost" data-act="nudge" data-k="${k + 1}" data-d="-0.15" title="خلّي الجملة دي تخلص بدري">⇥</button><button class="btn small ghost" data-act="nudge" data-k="${k + 1}" data-d="0.15" title="مدّ الجملة دي شوية">⇤</button></span>` : ''}
      </li>`).join('');
  }

  function render() {
    const prompter = `<ol class="ra-prompter">${piece.segments.map((s) => `<li dir="auto">${esc(s.text)}</li>`).join('')}</ol>`;
    let body = '';
    if (state === 'idle') {
      body = `
        <section class="explain">
          <b>اقرا القطعة كلها مرة واحدة، والتطبيق يقطّعها جمل لوحده.</b>
          <p>اسكت <b>ثانية تقريبًا بين كل جملة والتانية</b> عشان التقطيع يطلع مظبوط. بعد ما تخلص تقدر تسمع كل جملة وتحرك أي قطع لو جه في مكان غلط.</p>
          <p>أو ارفع ملف صوتي جاهز (تلاوة قارئ، محاضرة…) لنفس النص.</p>
        </section>
        ${hadAudio ? '<div class="notice">الجمل دي ليها تسجيلات بالفعل — التسجيل الجديد هيحل مكانها لما تحفظ.</div>' : ''}
        <div class="ra-start">
          ${canRecord() ? '<button class="btn primary big" data-act="rec">● ابدأ التسجيل</button>' : '<p class="hint">التسجيل من المايك مش متاح هنا (محتاج https).</p>'}
          <label class="btn big file-btn">📁 ارفع ملف صوتي<input type="file" id="raFile" accept="audio/*,video/*" hidden></label>
        </div>
        <p class="bk-status err" id="raErr"></p>
        <h3 class="section">النص <small>(${N} جملة)</small></h3>
        ${prompter}`;
    } else if (state === 'recording') {
      body = `
        <div class="ra-live">
          <span class="dot"></span><b id="raTime">0:00</b>
          <div class="meter"><i id="raMeter"></i></div>
          <button class="btn rec" data-act="stop">■ خلصت</button>
        </div>
        <p class="hint center">اقرا بالراحة واسكت ثانية بين كل جملة والتانية.</p>
        <p class="bk-status err" id="raErr"></p>
        ${prompter.replace('ra-prompter', 'ra-prompter big')}`;
    } else if (state === 'processing') {
      body = '<p class="hint center ra-wait">⏳ بحلل الصوت وبدوّر على السكتات…</p>';
    } else {
      body = `
        <div class="notice ${silences >= N - 1 ? 'ok' : ''}">
          ${silences >= N - 1
            ? `✓ قطّعتها ${N} جمل. اسمع كل جملة واتأكد إن القطع في مكانه.`
            : `⚠ لقيت ${silences} سكتة بس والقطعة ${N} جمل، فبعض القطع اتحط بالتقريب حسب طول الجملة. اسمع واظبطه، أو زوّد الحساسية.`}
        </div>
        <div class="ra-tools">
          <label>حساسية السكتة <input type="range" id="raSens" min="0" max="1" step="0.05" value="${sens}"></label>
          <span class="seg-zoom">
            <button class="btn small ghost" data-act="zoom" data-z="0.7">−</button>
            <button class="btn small ghost" data-act="zoom" data-z="1.4">＋</button>
          </span>
          <button class="btn small" data-act="playall">▶ اسمع الكل</button>
          <button class="btn small ghost" data-act="stopplay">■</button>
        </div>
        <div class="ra-wave"><canvas id="raWave"></canvas></div>
        <p class="hint">دوس على أي حتة في الموجة تسمعها. اسحب الخط الأحمر عشان تحرك مكان القطع.</p>
        <ol class="ra-list" id="raList"></ol>
        <div class="actions">
          <button class="btn primary big" data-act="save">✓ احفظ التقطيع</button>
          <button class="btn big" data-act="redo">↺ سجّل تاني</button>
        </div>`;
    }
    $app.innerHTML = `${header('🎙 سجّل القطعة كلها', `#/edit/${piece.id}`)}<main class="wrap ra">${body}</main>`;
    if (state === 'edit') {
      renderList();
      drawWave();
      bindWave();
      const wrap = $app.querySelector('.ra-wave');
      wrap.scrollLeft = wrap.scrollWidth; // البداية على اليمين
    }
  }

  ui.cleanup = () => {
    stopPlay();
    if (rec) { cancelAnimationFrame(rec.raf); try { rec.recorder.stop(); } catch { /* */ } rec.stream.getTracks().forEach((t) => t.stop()); rec = null; }
    actx?.close();
  };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'rec') startRec();
    else if (act === 'stop') { const blob = await stopRec(); if (blob) loadBlob(blob); }
    else if (act === 'play') { const k = +b.dataset.k; playing?.k === k && !playing.all ? stopPlay() : play(k); }
    else if (act === 'playall') play(0, true);
    else if (act === 'stopplay') stopPlay();
    else if (act === 'zoom') { pxPerSec = Math.min(400, Math.max(10, pxPerSec * +b.dataset.z)); drawWave(); }
    else if (act === 'nudge') {
      const k = +b.dataset.k;
      bounds[k] = Math.min(bounds[k + 1] - MIN_SEG, Math.max(bounds[k - 1] + MIN_SEG, bounds[k] + +b.dataset.d));
      renderList(); drawWave();
    } else if (act === 'redo') { stopPlay(); buffer = en = null; state = 'idle'; render(); }
    else if (act === 'save') save();
  };

  $app.onchange = (e) => {
    if (e.target.id === 'raFile' && e.target.files[0]) loadBlob(e.target.files[0]);
  };
  $app.oninput = (e) => {
    if (e.target.id !== 'raSens') return;
    sens = +e.target.value;
    runDetect();
    renderList(); drawWave();
    const note = $app.querySelector('.ra > .notice');
    if (note) {
      note.className = `notice ${silences >= N - 1 ? 'ok' : ''}`;
      note.textContent = silences >= N - 1 ? `✓ قطّعتها ${N} جمل. اسمع كل جملة واتأكد إن القطع في مكانه.` : `⚠ لقيت ${silences} سكتة بس والقطعة ${N} جمل، فبعض القطع اتحط بالتقريب حسب طول الجملة. اسمع واظبطه، أو زوّد الحساسية.`;
    }
  };

  render();
}
