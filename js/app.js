import { db } from './db.js';
import {
  DEFAULTS, buildPlan, totalReps, splitText, compareWords, firstLetters,
  stepLabel, chipLabel, isArabic,
} from './engine.js';
import {
  newSrs, applyGrade, nextInterval, isDue, gradeFromScore, daysLabel, dueLabel, GRADES, markActivity, streak,
} from './srs.js';
import { Speaker, startRecording, canRecord, readTimeMs, voicesReady, voiceFor } from './audio.js';

import {
  $app, ui, uid, esc, go, savePiece, parseTags, tagCounts, tagHref,
} from './util.js';
import { viewPalaces, viewPalace, viewLoci, viewWalk } from './palace.js';
import { viewGraph } from './graph.js';
import { viewBackup, backupOverdue, lastBackup } from './backup.js';
import { viewRecordAll } from './recordall.js';
import { trackSupported, decodePcm, renderStep, repStart, entryAt, gapSeconds, keepAliveUrl } from './track.js';

const speaker = new Speaker();
const fmtSec = (s) => `${(s || 0).toFixed(1)} ث`;

const NO_VOICE_TIPS = `
  <ul>
    <li><b>سجّل الجمل بصوتك</b> (أحسن حل، وصوتك أسهل في الحفظ).</li>
    <li>أو افتح التطبيق من <b>Microsoft Edge</b>، فيه أصوات عربي جاهزة.</li>
    <li>أو من <b>الموبايل</b>: أندرويد وآيفون فيهم صوت عربي.</li>
  </ul>`;

async function deleteAudio(id) {
  if (id) await db.del('audio', id);
}

/* ───────────── Router ───────────── */
async function route(e) {
  if (ui.cleanup) { const c = ui.cleanup; ui.cleanup = null; c(); }
  if (e?.oldURL) ui.prev = new URL(e.oldURL).hash || '#/';
  speaker.stop();
  $app.onclick = $app.onchange = $app.oninput = $app.onpointerdown = $app.onpointerup = null;
  const [, name = '', id] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  if (name === 'new') return viewEditor(null);
  if (name === 'edit') return viewEditor(id);
  if (name === 'practice') return viewPractice(id);
  if (name === 'test') return viewTest(id);
  if (name === 'review') return viewReview(id);
  if (name === 'palaces') return viewPalaces();
  if (name === 'palace') return viewPalace(id);
  if (name === 'loci') return viewLoci(id);
  if (name === 'walk') return viewWalk(id);
  if (name === 'graph') return viewGraph();
  if (name === 'backup') return viewBackup();
  if (name === 'record') return viewRecordAll(id);
  if (name === 'tag') return viewLibrary(decodeURIComponent(id || ''));
  return viewLibrary();
}
window.addEventListener('hashchange', route);

/* ───────────── المكتبة ───────────── */
async function viewLibrary(tag = '') {
  const now = Date.now();
  const everything = await db.all('pieces');
  const tags = tagCounts(everything);
  if (tag && !tags.some(([t]) => t === tag)) tag = '';
  const pieces = everything.filter((p) => !tag || (p.tags || []).includes(tag)).sort((a, b) => {
    const da = isDue(a.srs, now), dbb = isDue(b.srs, now);
    if (da !== dbb) return da ? -1 : 1;
    if (da && dbb) return a.srs.due - b.srs.due;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
  const due = everything.filter((p) => isDue(p.srs, now)).sort((a, b) => a.srs.due - b.srs.due);
  const scheduled = everything.filter((p) => p.srs);
  const st = streak(now);
  if ('setAppBadge' in navigator) (due.length ? navigator.setAppBadge(due.length) : navigator.clearAppBadge()).catch(() => {});

  const card = (p) => {
    const n = p.segments.length;
    const plan = buildPlan(n, { ...DEFAULTS, ...p.settings });
    const done = p.progress?.completed ? plan.length : (p.progress?.stepIdx || 0);
    const pct = plan.length ? Math.round((done / plan.length) * 100) : 0;
    const rec = p.segments.filter((s) => s.audioId).length;
    const last = p.tests?.[p.tests.length - 1];
    const sessions = p.progress?.sessions || 0;
    const dueNow = isDue(p.srs, now);
    const srsLine = p.srs
      ? `<span class="pill ${dueNow ? 'due' : ''}">📅 ${dueNow ? `مراجعة ${dueLabel(p.srs, now)}` : `المراجعة الجاية ${dueLabel(p.srs, now)}`}</span>`
      : `<span class="pill muted">لسه بتتحفظ — خلّص التدريب وتدخل جدول المراجعة</span>`;
    return `
      <article class="card ${dueNow ? 'is-due' : ''}">
        <h2>${esc(p.title || 'بدون عنوان')}</h2>
        ${srsLine}
        ${p.tags?.length ? `<div class="tags">${p.tags.map((t) => `<a class="tag-chip ${t === tag ? 'on' : ''}" href="${tagHref(t)}">&#8207;#${esc(t)}</a>`).join('')}</div>` : ''}
        <p class="meta">${n} جملة · ${rec ? `${rec} متسجلة` : 'من غير تسجيل'}${sessions ? ` · ${sessions} جلسة` : ''}${last ? ` · آخر اختبار <b>${last.score}%</b>` : ''}</p>
        <div class="bar" title="${pct}%"><i style="width:${pct}%"></i></div>
        <div class="row">
          ${dueNow ? `<a class="btn primary" href="#/review/${p.id}">🔁 راجعها</a><a class="btn" href="#/practice/${p.id}">▶ تدريب</a>`
            : `<a class="btn primary" href="#/practice/${p.id}">▶ تدريب</a>${p.srs ? `<a class="btn" href="#/review/${p.id}">🔁 راجع</a>` : ''}`}
          <a class="btn" href="#/test/${p.id}">✍ اختبار</a>
          ${p.palaceId ? `<a class="btn" href="#/walk/${p.id}">🚶 جولة</a>` : ''}
        </div>
        <div class="sublinks">
          <a href="#/loci/${p.id}">🏛 ${p.palaceId ? 'قصر الذاكرة' : 'حطها في قصر ذاكرة'}</a>
          <a href="#/edit/${p.id}">✏️ تعديل</a>
        </div>
      </article>`;
  };
  $app.innerHTML = `
    <header class="top home">
      <div class="brand">
        <img src="icons/icon.svg" alt="" width="44" height="44">
        <div><h1>الميمورايزر</h1><p>احفظ أي نص جملة بجملة</p></div>
      </div>
      <nav class="topnav">
        <a href="#/graph" title="خريطة المواضيع">🕸<span>الخريطة</span></a>
        <a href="#/palaces" title="قصور الذاكرة">🏛<span>القصور</span></a>
        <a href="#/backup" title="النسخة الاحتياطية">💾<span>نسخة</span></a>
      </nav>
    </header>
    <main class="wrap">
      ${everything.length ? `
      <section class="today ${due.length ? 'has-due' : ''}">
        <div class="today-main">
          ${due.length
            ? `<b>عندك ${due.length === 1 ? 'مراجعة واحدة' : due.length === 2 ? 'مراجعتين' : `${due.length} مراجعات`} النهارده</b>
               <span>المراجعة في ميعادها هي اللي بتثبّت الحفظ على المدى الطويل.</span>`
            : scheduled.length
              ? `<b>مفيش مراجعات النهارده ✓</b><span>كل القطع في ميعادها. ممكن تحفظ قطعة جديدة.</span>`
              : `<b>جدول المراجعة فاضي</b><span>أول ما تخلّص تدريب أي قطعة، هتلاقي مراجعتها هنا بكرة.</span>`}
        </div>
        <div class="streak ${st.today ? 'on' : ''}" title="أيام متتالية فيها تدريب أو مراجعة">🔥 <b>${st.count}</b><small>${st.count === 1 ? 'يوم' : st.count === 2 ? 'يومين' : 'أيام'}</small></div>
        ${due.length ? `<a class="btn primary big block" href="#/review/${due[0].id}">🔁 ابدأ المراجعة</a>` : ''}
      </section>` : ''}
      ${backupOverdue(everything.length, now) ? `
      <a class="backup-nudge" href="#/backup">💾 <span>${lastBackup() ? 'عدّى أكتر من أسبوع من آخر نسخة احتياطية.' : 'معملتش نسخة احتياطية لسه.'} <b>اعمل واحدة دلوقتي</b> عشان حفظك ميضيعش.</span></a>` : ''}
      <a class="btn ${everything.length ? '' : 'primary'} big block" href="#/new">＋ قطعة جديدة</a>
      ${tags.length ? `
        <div class="tagbar">
          <a class="tag-chip ${tag ? '' : 'on'}" href="#/">الكل <small>${everything.length}</small></a>
          ${tags.map(([t, c]) => `<a class="tag-chip ${t === tag ? 'on' : ''}" href="${tagHref(t)}">&#8207;#${esc(t)} <small>${c}</small></a>`).join('')}
        </div>` : ''}
      ${pieces.length ? `<div class="cards">${pieces.map(card).join('')}</div>` : `
        <div class="empty">
          <div class="steps-demo"><span>1</span><span>2</span><span class="j">1+2</span><span>3</span><span class="j">1+2+3</span></div>
          <h2>ابدأ بأول قطعة</h2>
          <p>اكتب النص، سجّل كل جملة بصوتك، والتطبيق يكرّرها معاك بالتراكم:<br>
          جملة ١، جملة ٢، وبعدين ١+٢، جملة ٣، وبعدين ١+٢+٣… لحد ما القطعة كلها تبقى في دماغك.</p>
          <button class="btn" data-act="sample">جرّب بقطعة مثال</button>
        </div>`}
    </main>`;

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act="sample"]');
    if (!b) return;
    const text = 'العلم نور، والجهل ظلام. من جد وجد، ومن زرع حصد. الصبر مفتاح الفرج. اطلبوا العلم من المهد إلى اللحد.';
    const p = newPiece();
    p.title = 'قطعة مثال';
    p.text = text;
    p.segments = splitText(text).map((t) => ({ id: uid(), text: t }));
    await savePiece(p);
    route();
  };
}

function newPiece() {
  return { id: uid(), title: '', text: '', tags: [], segments: [], settings: {}, progress: { stepIdx: 0 }, tests: [], createdAt: Date.now() };
}

/* ───────────── إضافة / تعديل قطعة ───────────── */
async function viewEditor(id) {
  let piece = id ? await db.get('pieces', id) : null;
  const isNew = !piece;
  if (!piece) piece = newPiece();
  let recording = null; // { idx, handle }
  let splitMode = 'sentences';
  const micOk = canRecord();
  await voicesReady();
  const knownTags = tagCounts(await db.all('pieces')).map(([t]) => t);

  const readForm = () => {
    const t = $app.querySelector('#title');
    if (!t) return;
    piece.title = t.value.trim();
    piece.tags = parseTags($app.querySelector('#tags').value);
    piece.text = $app.querySelector('#text').value;
    splitMode = $app.querySelector('#splitMode').value;
    $app.querySelectorAll('.seg').forEach((li) => {
      const s = piece.segments[+li.dataset.i];
      if (s) s.text = li.querySelector('textarea').value.trim();
    });
  };

  const segItem = (s, i, n) => {
    const isRec = recording && recording.idx === i;
    return `
      <li class="seg ${isRec ? 'recording' : ''}" data-i="${i}">
        <span class="num">${i + 1}</span>
        <textarea rows="2" dir="auto">${esc(s.text)}</textarea>
        <div class="segbar">
          ${micOk ? `<button class="btn small ${isRec ? 'rec' : ''}" data-act="rec">${isRec ? '■ وقّف التسجيل' : (s.audioId ? '🎙 سجّل تاني' : '🎙 سجّل')}</button>` : ''}
          ${s.audioId
            ? `<button class="btn small" data-act="play">▶ اسمع · ${fmtSec(s.dur)}</button><button class="btn small ghost" data-act="rmaudio" title="امسح التسجيل">🗑</button>`
            : `<button class="btn small ghost" data-act="tts">🔊 صوت آلي</button>`}
          ${i < n - 1 ? '<button class="btn small ghost" data-act="merge" title="ادمجها مع الجملة اللي بعدها">⤓ دمج</button>' : ''}
          <button class="btn small ghost" data-act="del" title="امسح الجملة">✕</button>
        </div>
      </li>`;
  };

  const render = () => {
    const n = piece.segments.length;
    $app.innerHTML = `
      <header class="top">
        <a class="back" href="#/">→</a>
        <h1>${isNew ? 'قطعة جديدة' : 'تعديل القطعة'}</h1>
      </header>
      <main class="wrap">
        <label class="field"><span>العنوان</span>
          <input id="title" value="${esc(piece.title)}" placeholder="مثلاً: سورة الملك، قصيدة، تعريفات…" dir="auto"></label>
        <label class="field"><span>التاجز <small class="hint">(افصل بينهم بفاصلة — القطع اللي ليها نفس التاج بتتربط ببعض في الخريطة)</small></span>
          <input id="tags" value="${esc((piece.tags || []).join('، '))}" placeholder="مثلاً: قرآن، جزء تبارك" dir="auto"></label>
        ${knownTags.filter((t) => !(piece.tags || []).includes(t)).length ? `<div class="tags suggest">${knownTags.filter((t) => !(piece.tags || []).includes(t)).slice(0, 14).map((t) => `<button class="tag-chip" data-act="addtag" data-tag="${esc(t)}">＋ ${esc(t)}</button>`).join('')}</div>` : ''}
        <label class="field"><span>النص كله</span>
          <textarea id="text" rows="6" placeholder="الصق أو اكتب القطعة اللي عايز تحفظها" dir="auto">${esc(piece.text)}</textarea></label>
        <div class="row">
          <select id="splitMode">
            <option value="sentences" ${splitMode === 'sentences' ? 'selected' : ''}>قسّم عند النقط وعلامات الوقف وأرقام الآيات</option>
            <option value="commas" ${splitMode === 'commas' ? 'selected' : ''}>قسّم عند الفواصل كمان (جمل أقصر)</option>
            <option value="lines" ${splitMode === 'lines' ? 'selected' : ''}>كل سطر جملة</option>
          </select>
          <button class="btn" data-act="split">قسّم لجمل ↓</button>
        </div>

        <h3 class="section">الجمل <small>(${n})</small></h3>
        ${n && !voiceFor(piece.segments[0].text) && piece.segments.some((s) => !s.audioId) ? `
          <div class="notice">🔇 <b>المتصفح ده مفيهوش صوت آلي عربي</b>، فالجمل اللي من غير تسجيل مش هيطلع لها صوت.${NO_VOICE_TIPS}</div>` : ''}
        ${n ? `<p class="hint">${micOk ? 'سجّل صوتك لكل جملة، أو سيبها والتطبيق يقراها بصوت آلي.' : 'التسجيل مش متاح هنا (محتاج https)، التطبيق هيستخدم الصوت الآلي.'} تقدر تعدّل أي جملة أو تدمج جملتين.</p>
          <div class="recall-box">
            <button class="btn" data-act="recordAll">🎙 سجّل القطعة كلها مرة واحدة</button>
            <small>اقرا النص كله مرة، أو ارفع ملف صوتي، والتطبيق يقطّعه جمل عند السكتات.</small>
          </div>
          <ol class="segs">${piece.segments.map((s, i) => segItem(s, i, n)).join('')}</ol>`
          : '<p class="hint">اكتب النص فوق ودوس «قسّم لجمل».</p>'}

        <div class="actions">
          <button class="btn primary big" data-act="save">حفظ</button>
          ${n ? '<button class="btn big" data-act="savePractice">حفظ وابدأ التدريب ▶</button>' : ''}
        </div>
        ${!isNew ? '<button class="btn danger" data-act="remove">حذف القطعة</button>' : ''}
      </main>`;
  };

  const stopRecording = async () => {
    if (!recording) return;
    const { idx, handle } = recording;
    recording = null;
    const { blob, dur } = await handle.stop();
    const seg = piece.segments[idx];
    if (!seg) return;
    await deleteAudio(seg.audioId);
    const aid = uid();
    await db.put('audio', { id: aid, blob });
    seg.audioId = aid;
    seg.dur = dur;
    await savePiece(piece);
  };

  const save = async () => {
    readForm();
    if (!piece.segments.length && piece.text.trim()) {
      piece.segments = splitText(piece.text, splitMode).map((t) => ({ id: uid(), text: t }));
    }
    piece.segments = piece.segments.filter((s) => s.text);
    if (!piece.segments.length) { alert('اكتب النص الأول.'); return false; }
    if (!piece.title) piece.title = piece.segments[0].text.split(/\s+/).slice(0, 4).join(' ');
    await savePiece(piece);
    return true;
  };

  ui.cleanup = () => { if (recording) recording.handle.stop(); };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const li = b.closest('.seg');
    const i = li ? +li.dataset.i : -1;
    readForm();

    if (act === 'addtag') {
      piece.tags = [...new Set([...(piece.tags || []), b.dataset.tag])];
      render();
    } else if (act === 'split') {
      if (!piece.text.trim()) return alert('اكتب النص الأول.');
      if (piece.segments.some((s) => s.audioId) && !confirm('التقسيم من جديد هيمسح التسجيلات اللي عملتها. تكمل؟')) return;
      for (const s of piece.segments) await deleteAudio(s.audioId);
      piece.segments = splitText(piece.text, splitMode).map((t) => ({ id: uid(), text: t }));
      render();
    } else if (act === 'rec') {
      speaker.stop();
      if (recording && recording.idx === i) { await stopRecording(); render(); return; }
      if (recording) await stopRecording();
      try {
        recording = { idx: i, handle: await startRecording() };
      } catch (err) {
        alert('مش قادر أوصل للمايك. اسمح للتطبيق يستخدم المايكروفون.');
      }
      render();
    } else if (act === 'play') {
      speaker.stop();
      const a = await db.get('audio', piece.segments[i].audioId);
      if (a) speaker.playBlob(a.blob);
    } else if (act === 'tts') {
      speaker.stop();
      const ok = await speaker.speak(piece.segments[i].text);
      if (!ok && speaker.noVoice) alert('المتصفح ده مفيهوش صوت آلي عربي.\nسجّل الجملة بصوتك، أو افتح التطبيق من Microsoft Edge أو من الموبايل.');
    } else if (act === 'rmaudio') {
      await deleteAudio(piece.segments[i].audioId);
      delete piece.segments[i].audioId;
      delete piece.segments[i].dur;
      render();
    } else if (act === 'merge') {
      const a = piece.segments[i], c = piece.segments[i + 1];
      if ((a.audioId || c.audioId) && !confirm('الدمج هيمسح تسجيل الجملتين. تكمل؟')) return;
      await deleteAudio(a.audioId); await deleteAudio(c.audioId);
      piece.segments.splice(i, 2, { id: uid(), text: `${a.text} ${c.text}` });
      render();
    } else if (act === 'del') {
      await deleteAudio(piece.segments[i].audioId);
      piece.segments.splice(i, 1);
      render();
    } else if (act === 'save') {
      if (recording) await stopRecording();
      if (await save()) go('#/');
    } else if (act === 'recordAll') {
      if (recording) await stopRecording();
      if (await save()) go(`#/record/${piece.id}`);
    } else if (act === 'savePractice') {
      if (recording) await stopRecording();
      if (await save()) go(`#/practice/${piece.id}`);
    } else if (act === 'remove') {
      if (!confirm('تحذف القطعة دي وكل تسجيلاتها؟')) return;
      for (const s of piece.segments) await deleteAudio(s.audioId);
      await db.del('pieces', piece.id);
      go('#/');
    }
  };

  render();
}

/* ───────────── التدريب ───────────── */
async function viewPractice(id) {
  const piece = await db.get('pieces', id);
  if (!piece || !piece.segments.length) return go('#/');
  piece.settings = { ...DEFAULTS, ...piece.settings };
  piece.progress = piece.progress || { stepIdx: 0 };
  const st = piece.settings;
  const n = piece.segments.length;

  const blobs = {};
  for (const s of piece.segments) {
    if (s.audioId) { const a = await db.get('audio', s.audioId); if (a) blobs[s.id] = a.blob; }
  }

  await voicesReady();

  let plan = buildPlan(n, st);
  let stepIdx = piece.progress.completed ? 0 : Math.min(piece.progress.stepIdx || 0, plan.length - 1);
  let rep = 0;
  let playing = false;
  let runId = 0;
  let active = -1;
  let phase = 'idle'; // idle | play | gap | done
  let gapMs = 0;
  let peek = false;
  let wake = null;
  let showSettings = false;

  $app.innerHTML = `
    <header class="top">
      <a class="back" href="#/">→</a>
      <h1>${esc(piece.title)}</h1>
      <button class="btn small ghost" data-act="settings">⚙ الإعدادات</button>
    </header>
    <main class="wrap practice">
      <section id="settings" class="settings" hidden></section>
      <div id="notice"></div>
      <section id="quick" class="quick"></section>
      <div id="chips" class="chips"></div>
      <section id="stage" class="stage"></section>
      <div id="controls" class="controls"></div>
    </main>`;
  const $chips = $app.querySelector('#chips');
  const $stage = $app.querySelector('#stage');
  const $controls = $app.querySelector('#controls');
  const $settings = $app.querySelector('#settings');
  const $notice = $app.querySelector('#notice');
  const $quick = $app.querySelector('#quick');

  // كل الجمل متسجّلة؟ يبقى نشغّل كل خطوة كملف صوت واحد ويكمّل والشاشة مقفولة
  let trackBroken = false;
  const canTrack = () => !trackBroken && st.source === 'auto' && trackSupported()
    && piece.segments.every((s) => blobs[s.id]);

  // لو فيه جمل هتتقري بصوت آلي ومفيش صوت للغة دي — قول بوضوح بدل السكوت
  const renderNotice = () => {
    const needTts = st.source === 'manual' ? [] : piece.segments.filter((s) => st.source === 'tts' || !blobs[s.id]);
    const silent = needTts.length && !voiceFor(needTts[0].text);
    $notice.innerHTML = silent ? `
      <div class="notice">🔇 <b>مفيش صوت هيطلع لـ ${needTts.length === n ? 'الجمل' : `${needTts.length} جملة من غير تسجيل`}</b>،
        لأن المتصفح ده مفيهوش صوت آلي عربي. التطبيق هيستنى وقت تقرا فيه بنفسك.${NO_VOICE_TIPS}
        <div class="row">
          <a class="btn small primary" href="#/edit/${piece.id}">🎙 سجّل بصوتي</a>
          <button class="btn small" data-act="goManual">كمّل من غير صوت (أنا بعدّ)</button>
        </div>
      </div>` : '';
  };

  const displayMode = (s) => {
    if (peek) return 'full';
    if (st.display !== 'auto') return st.display;
    if (s.reps < 2) return 'full';
    const f = rep / s.reps;
    return f < 1 / 3 ? 'full' : f < 2 / 3 ? 'first' : 'hidden';
  };

  const renderText = (text, mode) => {
    if (mode === 'first') return firstLetters(text).map((c) => `<span class="fl">${esc(c)}</span>`).join(' ');
    if (mode === 'hidden') return `<span class="hid">${esc(text)}</span>`;
    return esc(text);
  };

  const renderChips = () => {
    $chips.innerHTML = plan.map((s, k) => `
      <button class="chip ${s.from === s.to ? 'single' : 'combo'} ${k === stepIdx && phase !== 'done' ? 'on' : ''} ${k < stepIdx || phase === 'done' ? 'done' : ''}" data-act="jump" data-k="${k}">${chipLabel(s, n)}</button>`).join('');
    const on = $chips.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  };

  const renderStage = () => {
    if (phase === 'done') {
      $stage.innerHTML = `
        <div class="finish">
          <div class="party">🎉</div>
          <h2>خلّصت القطعة كلها!</h2>
          <p>دي الجلسة رقم ${piece.progress.sessions || 1}. اختبر نفسك دلوقتي.<br>📅 المراجعة الجاية: <b>${dueLabel(piece.srs)}</b> — هتلاقيها في الصفحة الرئيسية.</p>
          <div class="row center">
            <a class="btn primary big" href="#/test/${piece.id}">✍ اختبر نفسك</a>
            <button class="btn big" data-act="again">عيد من الأول</button>
          </div>
        </div>`;
      return;
    }
    const s = plan[stepIdx];
    const mode = displayMode(s);
    const dots = Array.from({ length: s.reps }, (_, k) => `<i class="${k < rep ? 'f' : k === rep ? 'c' : ''}"></i>`).join('');
    const lines = [];
    for (let i = s.from; i <= s.to; i++) {
      lines.push(`<p class="line ${i === active ? 'active' : ''}" dir="auto"><span class="ln">${i + 1}</span>${renderText(piece.segments[i].text, mode)}</p>`);
    }
    $stage.innerHTML = `
      <div class="stepinfo">
        <b>${stepLabel(s, n)}</b>
        <span>خطوة ${stepIdx + 1} من ${plan.length}</span>
      </div>
      <div class="reps"><div class="dots">${dots}</div><span>التكرار ${Math.min(rep + 1, s.reps)} من ${s.reps}</span></div>
      <div class="text ${mode}" data-peek>${lines.join('')}</div>
      <div class="status">
        ${phase === 'gap'
          ? `<div class="yourturn">🗣 دورك… ردّدها<div class="gapbar"><i style="animation-duration:${gapMs}ms"></i></div></div>`
          : mode !== 'full' ? '<span class="hint">اضغط مطوّل على النص عشان تبصّ عليه</span>' : ''}
      </div>`;
  };

  const renderControls = () => {
    if (phase === 'done') { $controls.innerHTML = ''; return; }
    const manual = st.source === 'manual';
    $controls.innerHTML = `
      <button class="btn round" data-act="prev" ${stepIdx === 0 ? 'disabled' : ''}>→<small>السابقة</small></button>
      ${manual
        ? `<button class="btn primary huge" data-act="count">✓ كرّرتها</button>
           <button class="btn round" data-act="listen" title="اسمعها مرة">🔊<small>اسمع</small></button>`
        : `<button class="btn primary huge" data-act="toggle">${playing ? '⏸ إيقاف' : (stepIdx || rep ? '▶ كمّل' : '▶ ابدأ')}</button>`}
      <button class="btn round" data-act="next">←<small>التالية</small></button>`;
  };

  const renderSettings = () => {
    const opt = (v, label, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
    $settings.hidden = !showSettings;
    $settings.innerHTML = `
      <div class="grid">
        <label><span>ترتيب الحفظ</span><select name="order">
          ${opt('forward', 'تراكمي من الأول (١، ٢، ١+٢، ٣، ١+٢+٣…)', st.order)}
          ${opt('backward', 'تراكمي من الآخر (بتختم دايماً باللي حافظه)', st.order)}
        </select></label>
        <label><span>الربط</span><select name="window">
          ${opt(0, 'اربط كل اللي فات', st.window)}
          ${opt(2, 'آخر جملتين بس (نافذة منزلقة)', st.window)}
          ${opt(3, 'آخر ٣ جمل بس', st.window)}
          ${opt(4, 'آخر ٤ جمل بس', st.window)}
        </select></label>
        <label><span>تكرار الجملة لوحدها</span><input type="number" name="segReps" min="1" max="30" value="${st.segReps}"></label>
        <label><span>تكرار كل تجميعة</span><input type="number" name="comboReps" min="1" max="30" value="${st.comboReps}"></label>
        <label><span>الصوت</span><select name="source">
          ${opt('auto', 'تسجيلي (ولو مش موجود: صوت آلي)', st.source)}
          ${opt('tts', 'صوت آلي دايماً', st.source)}
          ${opt('manual', 'من غير صوت — أنا بقرا وبعدّ', st.source)}
        </select></label>
        <label><span>السرعة</span><select name="rate">
          ${[0.75, 0.9, 1, 1.25, 1.5].map((r) => opt(r, `${r}×`, st.rate)).join('')}
        </select></label>
        <label class="wide"><span>طريقة التدريب</span><select name="mode">
          ${opt('echo', '🗣 أسمع وأردد وراه', st.mode)}
          ${opt('listen', '🎧 أسمع بس (من غير وقت ترديد)', st.mode)}
        </select></label>
        <label class="${st.mode === 'listen' ? 'dim' : ''}"><span>وقت الترديد بعد كل تكرار</span><select name="gapMode">
          ${opt('echo', 'بطول اللي اتقال (عشان أردد وراه)', st.gapMode)}
          ${opt('fixed', 'عدد ثواني ثابت', st.gapMode)}
        </select></label>
        <label class="${st.gapMode === 'fixed' && st.mode !== 'listen' ? '' : 'dim'}"><span>الثواني</span><input type="number" name="gapSec" min="0" max="30" step="0.5" value="${st.gapSec}"></label>
        <label class="wide"><span>عرض النص</span><select name="display">
          ${opt('auto', 'يختفي تدريجياً: كامل ← أول حرف ← مخفي', st.display)}
          ${opt('full', 'كامل دايماً', st.display)}
          ${opt('first', 'أول حرف من كل كلمة', st.display)}
          ${opt('hidden', 'مخفي (اضغط مطوّل تبصّ)', st.display)}
        </select></label>
      </div>
      <p class="hint">الخطة: ${plan.length} خطوة · حوالي ${totalReps(plan)} تكرار جملة</p>`;
  };

  // شريط سريع فوق: أردد ولا أسمع بس + عدد التكرارات
  const renderQuick = () => {
    const manual = st.source === 'manual';
    const stepper = (k, label) => `
      <div class="stepper"><span>${label}</span>
        <button class="btn small" data-act="inc" data-k="${k}" data-d="-1" ${st[k] <= 1 ? 'disabled' : ''} aria-label="أقل">−</button>
        <b>${st[k]}×</b>
        <button class="btn small" data-act="inc" data-k="${k}" data-d="1" ${st[k] >= 30 ? 'disabled' : ''} aria-label="أكتر">+</button>
      </div>`;
    const bg = manual ? '' : canTrack()
      ? '<p class="bgnote ok">🔒 تقدر تقفل الشاشة، الصوت هيكمّل لوحده (وتتحكم فيه من شاشة القفل).</p>'
      : `<p class="bgnote">🔒 الصوت الآلي ممكن يقف لما تقفل الشاشة على بعض الموبايلات (خصوصاً آيفون).
          عشان يكمّل مضمون والشاشة مقفولة <a href="#/record/${piece.id}">سجّل الجمل بصوتك</a>${st.source === 'tts' ? ' وخلّي الصوت «تسجيلي» من الإعدادات' : ''}.</p>`;
    $quick.innerHTML = `
      ${manual ? '' : `<div class="segbtns" role="group" aria-label="طريقة التدريب">
        <button class="${st.mode !== 'listen' ? 'on' : ''}" data-act="mode" data-v="echo">🗣 أسمع وأردد</button>
        <button class="${st.mode === 'listen' ? 'on' : ''}" data-act="mode" data-v="listen">🎧 أسمع بس</button>
      </div>`}
      <div class="steppers">${stepper('segReps', 'تكرار الجملة')}${n > 1 ? stepper('comboReps', 'تكرار الربط') : ''}</div>
      ${bg}`;
  };

  const renderAll = () => { renderChips(); renderStage(); renderControls(); };

  // لوحة التحكم في شاشة القفل / النوتيفيكيشن
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  const updateMedia = () => {
    if (!ms) return;
    try {
      const s = plan[Math.min(stepIdx, plan.length - 1)];
      ms.metadata = new MediaMetadata({
        title: piece.title,
        artist: phase === 'done' ? 'خلّصت 🎉' : `${stepLabel(s, n)} · خطوة ${stepIdx + 1} من ${plan.length}`,
        album: 'الميمورايزر',
        artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
      });
      ms.playbackState = playing ? 'playing' : 'paused';
    } catch { /* ignore */ }
  };
  const setMediaHandlers = (on) => {
    if (!ms) return;
    const h = {
      play: () => { if (!playing) run(); },
      pause: () => { if (playing) pause(); },
      nexttrack: () => jump(stepIdx + 1),
      previoustrack: () => jump(stepIdx - 1),
    };
    for (const [k, fn] of Object.entries(h)) { try { ms.setActionHandler(k, on ? fn : null); } catch { /* ignore */ } }
  };

  const saveProgress = () => {
    piece.progress = { ...piece.progress, stepIdx, completed: false, lastAt: Date.now() };
    savePiece(piece);
  };

  const acquireWake = async () => {
    try { if (!wake && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch { /* ignore */ }
  };
  const releaseWake = () => { if (wake) { wake.release().catch(() => {}); wake = null; } };

  const playSeg = async (i, my) => {
    const seg = piece.segments[i];
    if (st.source !== 'tts' && blobs[seg.id]) {
      if (await speaker.playBlob(blobs[seg.id], st.rate)) return;
      if (my !== runId) return;
    }
    if (await speaker.speak(seg.text, st.rate)) return;
    if (my !== runId) return;
    await speaker.wait(readTimeMs(seg.text) / st.rate);
  };

  const finish = () => {
    phase = 'done';
    playing = false;
    active = -1;
    releaseWake();
    speaker.keepAlive(false);
    updateMedia();
    piece.progress = { stepIdx: 0, completed: true, sessions: (piece.progress.sessions || 0) + 1, lastAt: Date.now() };
    if (!piece.srs) piece.srs = newSrs();
    markActivity();
    savePiece(piece);
    renderAll();
  };

  // تشغيل بالملفات: كل خطوة ملف واحد، والخطوة الجاية بتتجهّز وإحنا بنسمع اللي قبلها
  const runTrack = async (my) => {
    const getPcm = (i) => decodePcm(blobs[piece.segments[i].id]);
    const opts = () => ({ rate: st.rate, mode: st.mode, gapMode: st.gapMode, gapSec: st.gapSec });
    const prep = (k) => renderStep(plan[k], getPcm, opts());
    let next = prep(stepIdx);
    let shown = '';
    while (stepIdx < plan.length) {
      let tr;
      try { tr = await next; } catch { tr = null; }
      if (my !== runId) { if (tr) URL.revokeObjectURL(tr.url); return 'stopped'; }
      if (!tr) { trackBroken = true; return 'fallback'; } // التسجيل مش بيتفك على المتصفح ده — نرجع للطريقة العادية
      next = stepIdx + 1 < plan.length ? prep(stepIdx + 1) : null;
      if (next) next.catch(() => {});
      phase = 'play';
      updateMedia();
      renderAll();
      const ok = await speaker.playTrack(tr.url, {
        rate: st.rate,
        startAt: rep > 0 ? repStart(tr, rep) : 0,
        onTime: (time) => {
          const e = entryAt(tr, time);
          if (!e) return;
          rep = e.rep; active = e.seg; phase = e.phase; gapMs = e.gapMs || 0;
          const key = `${rep}|${active}|${phase}`;
          if (key !== shown && !document.hidden) { shown = key; renderStage(); }
        },
      });
      URL.revokeObjectURL(tr.url);
      if (my !== runId) { next?.then((x) => URL.revokeObjectURL(x.url), () => {}); return 'stopped'; }
      if (!ok) { next?.then((x) => URL.revokeObjectURL(x.url), () => {}); trackBroken = true; return 'fallback'; }
      rep = 0;
      active = -1;
      stepIdx++;
      if (stepIdx < plan.length) saveProgress();
    }
    return 'done';
  };

  const run = async () => {
    if (phase === 'done') { stepIdx = 0; rep = 0; }
    const my = ++runId;
    playing = true;
    acquireWake();
    setMediaHandlers(true);
    updateMedia();
    if (canTrack()) {
      const r = await runTrack(my);
      if (r === 'stopped') return;
      if (r === 'done') { finish(); return; }
      renderQuick(); // fallback: نكمّل بالطريقة العادية تحت
    }
    speaker.keepAlive(true, keepAliveUrl());
    while (stepIdx < plan.length) {
      const s = plan[stepIdx];
      while (rep < s.reps) {
        phase = 'play';
        renderAll();
        const t0 = performance.now();
        for (let i = s.from; i <= s.to; i++) {
          active = i;
          renderStage();
          await playSeg(i, my);
          if (my !== runId) return;
        }
        active = -1;
        const played = performance.now() - t0;
        gapMs = Math.round(gapSeconds(played / 1000, st) * 1000);
        if (gapMs > 0) {
          phase = st.mode === 'listen' ? 'pause' : 'gap';
          renderStage();
          await speaker.wait(gapMs);
          if (my !== runId) return;
        }
        rep++;
      }
      rep = 0;
      stepIdx++;
      if (stepIdx < plan.length) { saveProgress(); updateMedia(); }
    }
    finish();
  };

  const pause = () => {
    runId++;
    speaker.stop();
    playing = false;
    phase = 'idle';
    active = -1;
    releaseWake();
    speaker.keepAlive(false);
    updateMedia();
    renderAll();
  };

  const jump = (k) => {
    const was = playing;
    if (playing) pause();
    if (k >= plan.length) { finish(); return; }
    stepIdx = Math.max(0, k);
    rep = 0;
    phase = 'idle';
    saveProgress();
    renderAll();
    if (was) run();
  };

  const listenOnce = async () => {
    const my = ++runId;
    speaker.stop();
    const s = plan[stepIdx];
    for (let i = s.from; i <= s.to; i++) {
      active = i; renderStage();
      await playSeg(i, my);
      if (my !== runId) return;
    }
    active = -1; renderStage();
  };

  // لما ترجع للشاشة بعد ما كانت مقفولة، حدّث العرض
  const onVisible = () => { if (!document.hidden) renderAll(); };
  document.addEventListener('visibilitychange', onVisible);

  ui.cleanup = () => {
    runId++; speaker.stop(); speaker.keepAlive(false); releaseWake(); speaker.releaseUrls();
    setMediaHandlers(false);
    if (ms) { try { ms.metadata = null; ms.playbackState = 'none'; } catch { /* ignore */ } }
    document.removeEventListener('visibilitychange', onVisible);
  };

  $app.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'toggle') playing ? pause() : run();
    else if (act === 'prev') jump(stepIdx - 1);
    else if (act === 'next') jump(stepIdx + 1);
    else if (act === 'jump') jump(+b.dataset.k);
    else if (act === 'listen') listenOnce();
    else if (act === 'count') {
      runId++; speaker.stop(); active = -1;
      rep++;
      if (rep >= plan[stepIdx].reps) { jump(stepIdx + 1); return; }
      renderAll();
    } else if (act === 'again') { phase = 'idle'; stepIdx = 0; rep = 0; renderAll(); if (st.source !== 'manual') run(); }
    else if (act === 'settings') { showSettings = !showSettings; renderSettings(); }
    else if (act === 'mode') setSetting('mode', b.dataset.v);
    else if (act === 'inc') {
      const k = b.dataset.k;
      setSetting(k, Math.max(1, Math.min(30, (st[k] || 1) + Number(b.dataset.d))));
    }
    else if (act === 'goManual') {
      if (playing) pause();
      st.source = 'manual';
      piece.settings = { ...st };
      savePiece(piece);
      renderNotice(); renderQuick(); renderSettings(); renderAll();
    }
  };

  const setSetting = (k, v) => {
    if (st[k] === v) return;
    const was = playing;
    if (playing) pause();
    st[k] = v;
    piece.settings = { ...st };
    if (['order', 'window', 'segReps', 'comboReps'].includes(k)) {
      plan = buildPlan(n, st);
      if (k === 'order' || k === 'window') stepIdx = 0;
      stepIdx = Math.min(stepIdx, plan.length - 1);
      rep = 0;
      if (phase === 'done') phase = 'idle';
    }
    savePiece(piece);
    renderNotice();
    renderQuick();
    renderSettings();
    renderAll();
    if (was && st.source !== 'manual') run();
  };

  $app.onchange = (e) => {
    const el = e.target.closest('#settings [name]');
    if (!el) return;
    const k = el.name;
    let v = el.type === 'number' || k === 'rate' || k === 'window' ? Number(el.value) : el.value;
    if (el.type === 'number' && (!Number.isFinite(v) || v < Number(el.min))) { renderSettings(); return; }
    if (el.type === 'number' && el.max) v = Math.min(v, Number(el.max));
    setSetting(k, v);
  };

  // اضغط مطوّل على النص = بصّة
  $app.onpointerdown = (e) => { if (e.target.closest('[data-peek]')) { peek = true; renderStage(); } };
  $app.onpointerup = () => { if (peek) { peek = false; renderStage(); } };
  $app.onpointercancel = $app.onpointerup;

  renderNotice();
  renderQuick();
  renderSettings();
  renderAll();
  updateMedia();
}

/* ───────────── الاختبار ───────────── */
async function viewTest(id) {
  const piece = await db.get('pieces', id);
  if (!piece || !piece.segments.length) return go('#/');
  const n = piece.segments.length;
  let from = 0, to = n - 1;
  let hint = false;
  let listening = null;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const segOpts = (cur) => piece.segments.map((s, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${i + 1}. ${esc(s.text.slice(0, 28))}${s.text.length > 28 ? '…' : ''}</option>`).join('');
  const target = () => piece.segments.slice(from, to + 1).map((s) => s.text).join(' ');

  $app.innerHTML = `
    <header class="top">
      <a class="back" href="#/">→</a>
      <h1>اختبار: ${esc(piece.title)}</h1>
    </header>
    <main class="wrap">
      <div class="row range">
        <label>من <select id="from">${segOpts(from)}</select></label>
        <label>لـ <select id="to">${segOpts(to)}</select></label>
      </div>
      <p class="hint">اكتب (أو سمّع) من ذاكرتك. التشكيل والهمزات وعلامات الترقيم مش بتتحسب.</p>
      <div id="hintBox" class="hintbox" hidden></div>
      <textarea id="answer" rows="8" dir="auto" placeholder="اكتب من ذاكرتك…"></textarea>
      <div class="row">
        <button class="btn primary big" data-act="check">صحّح</button>
        ${SR ? '<button class="btn" data-act="mic">🎤 سمّع بصوتك</button>' : ''}
        <button class="btn ghost" data-act="hint">💡 تلميح: أول حرف</button>
        <button class="btn ghost" data-act="clear">امسح</button>
      </div>
      <section id="result"></section>
      <section id="history"></section>
    </main>`;

  const $answer = $app.querySelector('#answer');
  const $hint = $app.querySelector('#hintBox');
  const $result = $app.querySelector('#result');

  const renderHint = () => {
    $hint.hidden = !hint;
    if (hint) $hint.innerHTML = firstLetters(target()).map((c) => `<span class="fl">${esc(c)}</span>`).join(' ');
  };

  const renderHistory = () => {
    const t = (piece.tests || []).slice(-6).reverse();
    $app.querySelector('#history').innerHTML = t.length ? `
      <h3 class="section">آخر الاختبارات</h3>
      <ul class="history">${t.map((x) => `<li><b class="${x.score >= 90 ? 'good' : x.score >= 60 ? 'mid' : 'bad'}">${x.score}%</b>
        <span>الجمل ${x.from + 1}–${x.to + 1}</span><time>${new Date(x.at).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })}</time></li>`).join('')}</ul>` : '';
  };

  const stopMic = () => { if (listening) { listening.stop(); listening = null; } };
  ui.cleanup = stopMic;

  $app.onchange = (e) => {
    if (e.target.id === 'from' || e.target.id === 'to') {
      from = +$app.querySelector('#from').value;
      to = +$app.querySelector('#to').value;
      if (to < from) { to = from; $app.querySelector('#to').value = String(to); }
      renderHint();
    }
  };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'hint') { hint = !hint; renderHint(); }
    else if (act === 'clear') { $answer.value = ''; $result.innerHTML = ''; }
    else if (act === 'mic') {
      if (listening) { stopMic(); b.textContent = '🎤 سمّع بصوتك'; b.classList.remove('rec'); return; }
      const r = new SR();
      r.lang = isArabic(target()) ? 'ar-EG' : 'en-US';
      r.continuous = true;
      r.interimResults = false;
      r.onresult = (ev) => {
        for (let k = ev.resultIndex; k < ev.results.length; k++) {
          if (ev.results[k].isFinal) $answer.value = `${$answer.value.trim()} ${ev.results[k][0].transcript}`.trim();
        }
      };
      r.onend = () => { if (listening === r) { listening = null; b.textContent = '🎤 سمّع بصوتك'; b.classList.remove('rec'); } };
      r.onerror = () => alert('التعرّف على الصوت مش شغال دلوقتي (محتاج نت وإذن المايك).');
      listening = r;
      r.start();
      b.textContent = '■ خلّصت';
      b.classList.add('rec');
    } else if (act === 'check') {
      stopMic();
      if (!$answer.value.trim()) { $answer.focus(); return; }
      const r = compareWords(target(), $answer.value);
      const cls = r.score >= 90 ? 'good' : r.score >= 60 ? 'mid' : 'bad';
      const msg = r.score === 100 ? 'ممتاز! حافظها صمّ 👏' : r.score >= 90 ? 'حلو جداً، غلطات بسيطة.' : r.score >= 60 ? 'قربت — ركّز على الكلمات الحمرا.' : 'محتاج تكرار كمان، ارجع للتدريب.';
      $result.innerHTML = `
        <div class="scorebox ${cls}">
          <div class="score">${r.score}%</div>
          <div><b>${msg}</b><p>${r.ok} صح من ${r.total} · ${r.miss} ناقصة أو غلط · ${r.extra} زيادة</p></div>
        </div>
        <div class="legend"><span class="ok">صح</span><span class="miss">المفروض</span><span class="extra">كتبتها غلط/زيادة</span></div>
        <div class="diff" dir="auto">${r.ops.map((o) => `<span class="${o.type}">${esc(o.word)}</span>`).join(' ')}</div>
        ${r.score < 100 ? `<a class="btn" href="#/practice/${piece.id}">↺ ارجع للتدريب</a>` : ''}`;
      piece.tests = [...(piece.tests || []), { at: Date.now(), score: r.score, from, to }].slice(-30);
      markActivity();
      let note = '';
      if (from === 0 && to === n - 1) {
        if (isDue(piece.srs)) {
          const g = gradeFromScore(r.score);
          piece.srs = applyGrade(piece.srs, g);
          note = `اتحسبت مراجعة (${GRADES.find((x) => x.key === g).label}) — المراجعة الجاية <b>${daysLabel(piece.srs.interval)}</b>.`;
        } else if (!piece.srs && r.score >= 60) {
          piece.srs = newSrs();
          note = 'القطعة دخلت جدول المراجعة — أول مراجعة <b>بكرة</b>.';
        }
      }
      if (note) $result.insertAdjacentHTML('beforeend', `<p class="srsnote">📅 ${note}</p>`);
      await savePiece(piece);
      renderHistory();
    }
  };

  renderHistory();
}

/* ───────────── المراجعة ───────────── */
function textHTML(text, mode) {
  if (mode === 'first') return firstLetters(text).map((c) => `<span class="fl">${esc(c)}</span>`).join(' ');
  if (mode === 'hidden') return `<span class="hid">${esc(text)}</span>`;
  return esc(text);
}

function agoLabel(t, now = Date.now()) {
  const d = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  return d <= 0 ? 'النهارده' : d === 1 ? 'امبارح' : d === 2 ? 'من يومين' : `من ${d} ${d <= 10 ? 'أيام' : 'يوم'}`;
}

async function viewReview(id) {
  const piece = await db.get('pieces', id);
  if (!piece || !piece.segments.length) return go('#/');
  const n = piece.segments.length;
  let mode = 'hidden';
  let revealed = false;
  let graded = null;
  let listenId = 0;
  let listening = false;
  let active = -1;
  const blobs = {};
  for (const s of piece.segments) {
    if (s.audioId) { const a = await db.get('audio', s.audioId); if (a) blobs[s.id] = a.blob; }
  }
  await voicesReady();
  const others = (await db.all('pieces')).filter((p) => p.id !== piece.id && isDue(p.srs)).sort((a, b) => a.srs.due - b.srs.due);

  const render = () => {
    const srs = piece.srs;
    const count = (srs?.history?.length || 0) + 1;
    const info = `المراجعة رقم ${count}${srs?.last ? ` · آخر مراجعة ${agoLabel(srs.last)}` : ''}${srs && !isDue(srs) ? ` · ميعادها ${dueLabel(srs)}` : ''}`;
    let body;
    if (graded) {
      const g = GRADES.find((x) => x.key === graded);
      const face = { again: '💪', hard: '👍', good: '✅', easy: '🌟' }[graded];
      body = `
        <section class="stage">
          <div class="finish">
            <div class="party">${face}</div>
            <h2>اتسجلت: ${g.label}</h2>
            <p>المراجعة الجاية: <b>${daysLabel(piece.srs.interval)}</b>.
            ${graded === 'again' ? '<br>متقلقش، النسيان جزء طبيعي من الحفظ. درّبها شوية دلوقتي وهترجعلك بكرة.' : ''}</p>
            <div class="row center">
              ${graded === 'again' ? `<a class="btn primary big" href="#/practice/${piece.id}">▶ درّبها دلوقتي</a>` : ''}
              ${others.length ? `<a class="btn ${graded === 'again' ? '' : 'primary'} big" href="#/review/${others[0].id}">المراجعة اللي بعدها (${others.length}) ←</a>`
                : `<a class="btn ${graded === 'again' ? '' : 'primary'} big" href="#/">${graded === 'again' ? 'الرئيسية' : 'خلّصت مراجعات النهارده 🎉'}</a>`}
            </div>
          </div>
        </section>`;
    } else {
      const lines = piece.segments.map((s, i) => `<p class="line ${i === active ? 'active' : ''}" dir="auto"><span class="ln">${i + 1}</span>${textHTML(s.text, mode)}</p>`).join('');
      const seg = (m, label) => `<button class="${mode === m ? 'on' : ''}" data-act="mode" data-m="${m}">${label}</button>`;
      body = `
        <ol class="howto">
          <li>سمّع القطعة من ذاكرتك (بصوت عالي أو في سرّك).</li>
          <li>اكشف النص وقارن.</li>
          <li>قيّم نفسك بصراحة — التقييم بيحدد ميعاد المراجعة الجاية.</li>
        </ol>
        <section class="stage">
          <div class="toolbar">
            <div class="segmented">${seg('hidden', '🙈 مخفي')}${seg('first', '🔤 أول حرف')}${seg('full', '👁 اكشف')}</div>
            <button class="btn small ghost" data-act="listen">${listening ? '⏹ وقّف' : '🔊 اسمعها'}</button>
          </div>
          <div class="text ${mode}">${lines}</div>
        </section>
        ${revealed ? `
          <h3 class="section">افتكرتها إزاي؟</h3>
          <div class="grades">
            ${GRADES.map((g) => `
              <button class="grade ${g.key}" data-act="grade" data-g="${g.key}">
                <b>${g.label}</b><small>${g.hint}</small><span>${daysLabel(nextInterval(piece.srs, g.key))}</span>
              </button>`).join('')}
          </div>` : '<p class="hint center">اكشف النص الأول عشان تقيّم نفسك.</p>'}
        <p class="hint center">أو <a href="#/test/${piece.id}">اختبر نفسك كتابة ✍</a> والتقييم يتحسب لوحده من الدرجة.</p>`;
    }
    $app.innerHTML = `
      <header class="top">
        <a class="back" href="#/">→</a>
        <h1>مراجعة: ${esc(piece.title)}</h1>
      </header>
      <main class="wrap">
        <p class="hint">${info}</p>
        ${body}
      </main>`;
  };

  const stopListen = () => { listenId++; listening = false; active = -1; speaker.stop(); };
  const listen = async () => {
    const my = ++listenId;
    listening = true;
    render();
    for (let i = 0; i < n; i++) {
      active = i; render();
      const s = piece.segments[i];
      let ok = false;
      if (blobs[s.id]) ok = await speaker.playBlob(blobs[s.id]);
      if (my !== listenId) return;
      if (!ok) ok = await speaker.speak(s.text);
      if (my !== listenId) return;
      if (!ok && speaker.noVoice) { alert('المتصفح ده مفيهوش صوت آلي عربي، والجملة دي مش متسجلة.'); break; }
    }
    if (my === listenId) { listening = false; active = -1; render(); }
  };

  ui.cleanup = () => { stopListen(); speaker.releaseUrls(); };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'mode') {
      mode = b.dataset.m;
      if (mode === 'full') revealed = true;
      render();
    } else if (act === 'listen') {
      if (listening) { stopListen(); render(); } else listen();
    } else if (act === 'grade') {
      stopListen();
      piece.srs = applyGrade(piece.srs, b.dataset.g);
      graded = b.dataset.g;
      markActivity();
      await savePiece(piece);
      render();
      window.scrollTo(0, 0);
    }
  };

  render();
}

/* ───────────── Start ───────────── */
if ('speechSynthesis' in window) speechSynthesis.getVoices();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
route();
