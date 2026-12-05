// قصر الذاكرة (Method of Loci): أماكن بترتيب ثابت، كل جملة ليها مكان وصورة ذهنية، وجولة في الخيال
import { db } from './db.js';
import { $app, ui, uid, esc, go, savePiece, header } from './util.js';
import { markActivity } from './srs.js';

const TEMPLATES = [
  { name: 'بيتي', emoji: '🏠', loci: [['🚪', 'باب الشقة'], ['👟', 'جزامة الجزم'], ['🛋', 'كنبة الصالة'], ['📺', 'التليفزيون'], ['🍽', 'ترابيزة السفرة'], ['🍳', 'البوتاجاز'], ['🧊', 'التلاجة'], ['🚿', 'الحمام'], ['🪞', 'المراية'], ['🛏', 'السرير'], ['🪟', 'الشباك'], ['🌿', 'البلكونة']] },
  { name: 'طريقي للشغل', emoji: '🚶', loci: [['🏢', 'باب العمارة'], ['🛗', 'الأسانسير'], ['🚗', 'الموقف'], ['🏪', 'السوبر ماركت'], ['🚦', 'الإشارة'], ['🕌', 'الجامع'], ['🌳', 'الجنينة'], ['🏫', 'البوابة']] },
  { name: 'جسمي', emoji: '🧍', loci: [['💇', 'شعري'], ['👁', 'عيني'], ['👃', 'مناخيري'], ['👄', 'بُقّي'], ['💪', 'كتفي'], ['🫀', 'قلبي'], ['🤲', 'إيدي'], ['🦵', 'ركبتي'], ['🦶', 'رجلي']] },
];

const TIPS = `
  <details class="tips">
    <summary>💡 إزاي تعمل صورة ذهنية قوية؟</summary>
    <ul>
      <li><b>كبّرها:</b> الحاجة تبقى عملاقة أو صغيرة جداً.</li>
      <li><b>حرّكها:</b> حاجة بتجري، بتنفجر، بتطير، بتتكسر.</li>
      <li><b>حواسك:</b> صوت، ريحة، ملمس، طعم.</li>
      <li><b>اضحك:</b> كل ما كانت غريبة أو مضحكة، كل ما اتثبتت أكتر.</li>
      <li><b>كلمة مفتاح:</b> اختار كلمة من الجملة وحوّلها لحاجة تشوفها بعينك.</li>
    </ul>
    <p class="hint">مثال: «العلم نور» عند باب الشقة ← تفتح الباب تلاقي كتاب عملاق منوّر زي الكشّاف وبيعمي عينك.</p>
  </details>`;

export function makePalace(t) {
  return {
    id: uid(),
    name: t?.name || 'قصر جديد',
    emoji: t?.emoji || '🏛',
    loci: (t?.loci || [['📍', '']]).map(([emoji, name]) => ({ id: uid(), emoji, name })),
    createdAt: Date.now(),
  };
}

const distribute = (piece, palace) => {
  piece.segments.forEach((s, i) => { s.locusId = palace.loci[i % palace.loci.length]?.id; });
};

/* ───── قائمة القصور ───── */
export async function viewPalaces() {
  const palaces = (await db.all('palaces')).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const pieces = await db.all('pieces');
  const used = (id) => pieces.filter((p) => p.palaceId === id).length;

  $app.innerHTML = `
    ${header('🏛 قصور الذاكرة')}
    <main class="wrap">
      <section class="explain">
        <b>إزاي بيشتغل قصر الذاكرة؟</b>
        <ol>
          <li>اختار مكان تعرفه كويس جداً (بيتك، طريقك، جسمك) وحدّد فيه أماكن بترتيب ثابت.</li>
          <li>حط كل جملة في مكان، وتخيّل صورة غريبة ومبالغ فيها بتربط الجملة بالمكان.</li>
          <li>عشان تسمّع: امشي في المكان في خيالك، وكل مكان هيفكّرك بجملته.</li>
        </ol>
      </section>
      ${palaces.length ? `<div class="cards">${palaces.map((p) => `
        <article class="card">
          <div class="pal-head">
            <span class="pal-emoji">${esc(p.emoji)}</span>
            <div><h2>${esc(p.name)}</h2><p class="meta">${p.loci.length} مكان · ${used(p.id) ? `مستخدم في ${used(p.id)} قطعة` : 'مش مستخدم لسه'}</p></div>
          </div>
          <div class="loci-strip">${p.loci.map((l) => `<span title="${esc(l.name)}">${esc(l.emoji)}</span>`).join('<i></i>')}</div>
          <div class="row"><a class="btn" href="#/palace/${p.id}">✏️ تعديل الأماكن</a></div>
        </article>`).join('')}</div>` : ''}
      <h3 class="section">＋ قصر جديد</h3>
      <div class="templates">
        ${TEMPLATES.map((t, i) => `<button class="tpl" data-act="new" data-t="${i}"><span>${t.emoji}</span><b>${t.name}</b><small>${t.loci.length} مكان جاهزين تعدّل فيهم</small></button>`).join('')}
        <button class="tpl" data-act="new" data-t="-1"><span>✏️</span><b>فاضي</b><small>ابدأ من الصفر</small></button>
      </div>
    </main>`;

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act="new"]');
    if (!b) return;
    const p = makePalace(TEMPLATES[+b.dataset.t]);
    await db.put('palaces', p);
    go(`#/palace/${p.id}`);
  };
}

/* ───── تعديل قصر ───── */
export async function viewPalace(id) {
  const palace = await db.get('palaces', id);
  if (!palace) return go('#/palaces');
  const pieces = (await db.all('pieces')).filter((p) => p.palaceId === id);
  const back = ui.prev.startsWith('#/loci/') ? ui.prev : '#/palaces';

  const read = () => {
    const name = $app.querySelector('#pname');
    if (!name) return;
    palace.name = name.value.trim() || 'قصر بدون اسم';
    palace.emoji = $app.querySelector('#pemoji').value.trim() || '🏛';
    $app.querySelectorAll('.locus').forEach((li) => {
      const l = palace.loci[+li.dataset.i];
      l.emoji = li.querySelector('.le').value.trim() || '📍';
      l.name = li.querySelector('.lname').value.trim();
    });
  };

  const render = () => {
    const n = palace.loci.length;
    $app.innerHTML = `
      ${header('تعديل القصر', back)}
      <main class="wrap">
        <div class="row">
          <input id="pemoji" class="emoji-in" value="${esc(palace.emoji)}" maxlength="4" aria-label="إيموجي">
          <input id="pname" value="${esc(palace.name)}" placeholder="اسم القصر (مثلاً: بيت جدّي)" dir="auto" style="flex:1">
        </div>
        <p class="hint">رتّب الأماكن بنفس الترتيب اللي هتمشي بيه في خيالك. اختار أماكن مميزة ومختلفة عن بعض.</p>
        <ol class="loci">
          ${palace.loci.map((l, i) => `
            <li class="locus" data-i="${i}">
              <span class="num">${i + 1}</span>
              <input class="le emoji-in" value="${esc(l.emoji)}" maxlength="4" aria-label="إيموجي">
              <input class="lname" value="${esc(l.name)}" placeholder="اسم المكان" dir="auto">
              <button class="btn small ghost" data-act="up" ${i === 0 ? 'disabled' : ''} title="لفوق">↑</button>
              <button class="btn small ghost" data-act="down" ${i === n - 1 ? 'disabled' : ''} title="لتحت">↓</button>
              <button class="btn small ghost" data-act="del" title="امسح">✕</button>
            </li>`).join('')}
        </ol>
        <button class="btn" data-act="add">＋ مكان جديد</button>
        ${pieces.length ? `<p class="hint">مستخدم في: ${pieces.map((p) => `<a href="#/loci/${p.id}">${esc(p.title)}</a>`).join('، ')}</p>` : ''}
        <div class="actions">
          <button class="btn primary big" data-act="save">حفظ</button>
        </div>
        <button class="btn danger" data-act="remove">حذف القصر</button>
      </main>`;
  };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    read();
    const i = +(b.closest('.locus')?.dataset.i ?? -1);
    const act = b.dataset.act;
    if (act === 'add') {
      palace.loci.push({ id: uid(), emoji: '📍', name: '' });
      render();
      const inputs = $app.querySelectorAll('.lname');
      inputs[inputs.length - 1]?.focus();
    } else if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [palace.loci[i], palace.loci[j]] = [palace.loci[j], palace.loci[i]];
      render();
    } else if (act === 'del') {
      palace.loci.splice(i, 1);
      render();
    } else if (act === 'save') {
      palace.loci = palace.loci.filter((l) => l.name);
      if (!palace.loci.length) return alert('ضيف مكان واحد على الأقل.');
      await db.put('palaces', palace);
      go(back);
    } else if (act === 'remove') {
      if (!confirm(pieces.length ? `القصر ده مستخدم في ${pieces.length} قطعة. تحذفه؟ (القطع نفسها مش هتتمسح)` : 'تحذف القصر ده؟')) return;
      for (const p of pieces) { delete p.palaceId; await savePiece(p); }
      await db.del('palaces', palace.id);
      go('#/palaces');
    }
  };

  render();
}

/* ───── ربط جمل القطعة بالأماكن ───── */
export async function viewLoci(id) {
  const piece = await db.get('pieces', id);
  if (!piece) return go('#/');
  const palaces = (await db.all('palaces')).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  let palace = palaces.find((p) => p.id === piece.palaceId) || null;

  const read = () => {
    $app.querySelectorAll('.link').forEach((li) => {
      const s = piece.segments[+li.dataset.i];
      s.locusId = li.querySelector('.lsel').value || undefined;
      s.image = li.querySelector('.limg').value.trim();
    });
  };

  const render = () => {
    if (!palace) {
      $app.innerHTML = `
        ${header(`🏛 ${esc(piece.title)}`)}
        <main class="wrap">
          <section class="explain">
            <b>حط القطعة دي في قصر ذاكرة</b>
            <p>كل جملة هتاخد مكان في مكان تعرفه (زي بيتك)، وتتخيّل صورة غريبة بتربطهم. بعدين تعمل «جولة» في خيالك وتسمّع.</p>
          </section>
          ${palaces.length ? `
            <h3 class="section">اختار قصر</h3>
            <div class="templates">${palaces.map((p) => `<button class="tpl" data-act="pick" data-id="${p.id}"><span>${esc(p.emoji)}</span><b>${esc(p.name)}</b><small>${p.loci.length} مكان</small></button>`).join('')}</div>` : ''}
          <h3 class="section">أو ابدأ بقصر جاهز</h3>
          <div class="templates">${TEMPLATES.map((t, i) => `<button class="tpl" data-act="tpl" data-t="${i}"><span>${t.emoji}</span><b>${t.name}</b><small>${t.loci.length} مكان</small></button>`).join('')}</div>
        </main>`;
      return;
    }
    const n = piece.segments.length;
    const opts = (cur) => `<option value="">— اختار مكان —</option>${palace.loci.map((l, k) => `<option value="${l.id}" ${l.id === cur ? 'selected' : ''}>${k + 1}. ${esc(l.emoji)} ${esc(l.name)}</option>`).join('')}`;
    $app.innerHTML = `
      ${header(`🏛 ${esc(piece.title)}`)}
      <main class="wrap">
        <div class="row">
          <label class="inline">القصر:
            <select id="pal">${palaces.map((p) => `<option value="${p.id}" ${p.id === palace.id ? 'selected' : ''}>${esc(p.emoji)} ${esc(p.name)} (${p.loci.length})</option>`).join('')}</select>
          </label>
          <a class="btn small ghost" href="#/palace/${palace.id}">✏️ عدّل الأماكن</a>
          <a class="btn small ghost" href="#/palaces">＋ قصر جديد</a>
        </div>
        ${n > palace.loci.length ? `<div class="notice">عندك <b>${n} جملة</b> و<b>${palace.loci.length} مكان</b> بس. ضيف أماكن للقصر، أو حط أكتر من جملة في نفس المكان.</div>` : ''}
        <div class="row"><button class="btn" data-act="auto">↻ وزّع الجمل على الأماكن بالترتيب</button></div>
        ${TIPS}
        <ol class="links">
          ${piece.segments.map((s, i) => `
            <li class="link" data-i="${i}">
              <div class="link-head"><span class="num">${i + 1}</span><select class="lsel">${opts(s.locusId)}</select></div>
              <p class="stext" dir="auto">${esc(s.text)}</p>
              <textarea class="limg" rows="2" dir="auto" placeholder="🖼 الصورة الذهنية: تخيّل إيه بيحصل في المكان ده وبيفكّرك بالجملة؟">${esc(s.image || '')}</textarea>
            </li>`).join('')}
        </ol>
        <div class="actions">
          <button class="btn primary big" data-act="save">حفظ</button>
          <button class="btn big" data-act="walk">حفظ وابدأ الجولة 🚶</button>
        </div>
        <button class="btn danger" data-act="unlink">شيل القطعة من القصر</button>
      </main>`;
  };

  const choose = async (p) => {
    palace = p;
    const ids = new Set(p.loci.map((l) => l.id));
    if (!piece.segments.some((s) => ids.has(s.locusId))) distribute(piece, p);
    piece.palaceId = p.id;
    await savePiece(piece);
    render();
  };

  $app.onchange = (e) => {
    if (e.target.id !== 'pal') return;
    read();
    choose(palaces.find((p) => p.id === e.target.value));
  };

  $app.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'pick') return choose(palaces.find((p) => p.id === b.dataset.id));
    if (act === 'tpl') {
      const p = makePalace(TEMPLATES[+b.dataset.t]);
      await db.put('palaces', p);
      palaces.push(p);
      return choose(p);
    }
    read();
    if (act === 'auto') {
      if (piece.segments.some((s) => s.locusId) && !confirm('هيتغيّر مكان كل الجمل (الصور الذهنية هتفضل زي ما هي). تكمل؟')) return;
      distribute(piece, palace);
      render();
    } else if (act === 'save' || act === 'walk') {
      piece.palaceId = palace.id;
      await savePiece(piece);
      go(act === 'walk' ? `#/walk/${piece.id}` : '#/');
    } else if (act === 'unlink') {
      if (!confirm('تشيل القطعة من القصر؟ الصور الذهنية هتفضل محفوظة لو رجعتها.')) return;
      delete piece.palaceId;
      await savePiece(piece);
      go('#/');
    }
  };

  render();
}

/* ───── الجولة في القصر ───── */
export async function viewWalk(id) {
  const piece = await db.get('pieces', id);
  if (!piece) return go('#/');
  const palace = piece.palaceId ? await db.get('palaces', piece.palaceId) : null;
  if (!palace) return go(`#/loci/${id}`);
  const locusOf = (s) => palace.loci.find((l) => l.id === s.locusId);
  const locusNum = (s) => palace.loci.findIndex((l) => l.id === s.locusId) + 1;

  let order = 'forward';
  let showImage = true;
  let queue = [];
  let pos = 0;
  let revealed = false;
  let results = {};

  const start = (subset) => {
    let q = subset ? [...subset] : piece.segments.map((_, i) => i);
    // الترتيب الطبيعي = ترتيب الأماكن في القصر
    q.sort((a, b) => (locusNum(piece.segments[a]) || 999) - (locusNum(piece.segments[b]) || 999) || a - b);
    if (order === 'backward') q.reverse();
    if (order === 'random') for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    queue = q;
    pos = 0;
    revealed = false;
    results = {};
  };

  const render = () => {
    const seg = (k) => piece.segments[queue[k]];
    const path = queue.map((si, k) => {
      const l = locusOf(piece.segments[si]);
      const r = results[si];
      return `<button class="station ${k === pos ? 'on' : ''} ${r === true ? 'ok' : r === false ? 'no' : ''}" data-act="goto" data-k="${k}" title="${esc(l?.name || '')}">${esc(l?.emoji || '❔')}</button>`;
    }).join('<i class="road"></i>');

    let body;
    if (pos < queue.length) {
      const s = seg(pos);
      const l = locusOf(s);
      body = `
        <section class="walk-card">
          <div class="locus-big">${esc(l?.emoji || '❔')}</div>
          <div class="locus-name">📍 ${l ? `${locusNum(s)}. ${esc(l.name)}` : 'الجملة دي مش متحطّة في مكان'}</div>
          ${showImage ? (s.image ? `<div class="image-cue" dir="auto">🖼 ${esc(s.image)}</div>`
            : `<p class="hint">مفيش صورة ذهنية هنا — <a href="#/loci/${piece.id}">ضيف واحدة</a></p>`) : ''}
          <div class="walk-sentence ${revealed ? 'shown' : ''}" dir="auto">${revealed ? esc(s.text) : 'إيه الجملة اللي هنا؟ قولها في سرّك…'}</div>
          <div class="row center">
            ${revealed
              ? `<button class="btn big" data-act="mark" data-v="0">✗ مافتكرتهاش</button><button class="btn primary big" data-act="mark" data-v="1">✓ افتكرتها</button>`
              : `<button class="btn primary big" data-act="reveal">👁 اكشف الجملة</button>`}
          </div>
          <p class="hint center">${pos + 1} من ${queue.length}</p>
        </section>`;
    } else {
      const ok = queue.filter((si) => results[si] === true).length;
      const missed = queue.filter((si) => results[si] !== true);
      body = `
        <section class="walk-card">
          <div class="locus-big">${ok === queue.length ? '🏆' : '🚶'}</div>
          <h2>خلّصت الجولة: ${ok} من ${queue.length}</h2>
          ${missed.length ? `
            <p class="hint">الأماكن اللي محتاجة صورة أقوى:</p>
            <ul class="missed">${missed.map((si) => { const s = piece.segments[si]; const l = locusOf(s); return `<li><b>${esc(l?.emoji || '❔')} ${esc(l?.name || '')}</b><span dir="auto">${esc(s.text)}</span></li>`; }).join('')}</ul>` : '<p>كل الأماكن فكّرتك بجملها. ممتاز 👏</p>'}
          <div class="row center">
            ${missed.length ? `<button class="btn primary" data-act="again-missed">جولة على اللي نسيته بس (${missed.length})</button>` : ''}
            <button class="btn" data-act="again">🔁 جولة كاملة تانية</button>
            ${missed.length ? `<a class="btn ghost" href="#/loci/${piece.id}">✏️ قوّي الصور</a>` : ''}
          </div>
        </section>`;
    }

    $app.innerHTML = `
      ${header(`🚶 جولة: ${esc(piece.title)}`, '#/', `<span class="pal-chip">${esc(palace.emoji)} ${esc(palace.name)}</span>`)}
      <main class="wrap">
        <div class="toolbar">
          <div class="segmented">
            <button class="${order === 'forward' ? 'on' : ''}" data-act="order" data-o="forward">بالترتيب</button>
            <button class="${order === 'backward' ? 'on' : ''}" data-act="order" data-o="backward">عكسي</button>
            <button class="${order === 'random' ? 'on' : ''}" data-act="order" data-o="random">عشوائي</button>
          </div>
          <label class="check"><input type="checkbox" id="showImg" ${showImage ? 'checked' : ''}> اظهر الصورة الذهنية</label>
        </div>
        <div class="path">${path}</div>
        ${body}
      </main>`;
    $app.querySelector('.station.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };

  $app.onchange = (e) => { if (e.target.id === 'showImg') { showImage = e.target.checked; render(); } };
  $app.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'reveal') revealed = true;
    else if (act === 'mark') {
      results[queue[pos]] = b.dataset.v === '1';
      pos++;
      revealed = false;
      if (pos >= queue.length) markActivity();
    } else if (act === 'goto') { pos = +b.dataset.k; revealed = false; }
    else if (act === 'order') { order = b.dataset.o; start(); }
    else if (act === 'again') start();
    else if (act === 'again-missed') start(queue.filter((si) => results[si] !== true));
    render();
  };
  const onKey = (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === ' ' && !revealed && pos < queue.length) { e.preventDefault(); revealed = true; render(); }
  };
  document.addEventListener('keydown', onKey);
  ui.cleanup = () => document.removeEventListener('keydown', onKey);

  start();
  render();
}
