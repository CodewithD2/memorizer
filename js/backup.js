// النسخة الاحتياطية: تصدير كل البيانات لملف واحد، واسترجاعها على أي جهاز
import { db } from './db.js';
import { $app, esc, header } from './util.js';

const ACTIVITY_KEY = 'memorizer.activity';
const LAST_KEY = 'memorizer.lastBackup';
const FORMAT = 'memorizer-backup';

export const lastBackup = () => Number(localStorage.getItem(LAST_KEY) || 0);

// لو عندك قطع ومعملتش نسخة من أسبوع أو أكتر
export function backupOverdue(pieceCount, now = Date.now()) {
  if (!pieceCount) return false;
  const last = lastBackup();
  return !last || now - last > 7 * 864e5;
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const dataUrlToBlob = async (url) => (await fetch(url)).blob();

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} كيلوبايت`;
  return `${(bytes / 1024 / 1024).toFixed(1)} ميجا`;
}

const fmtDate = (t) => new Date(t).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export async function buildBackup({ withAudio = true } = {}) {
  const [pieces, palaces, audio] = await Promise.all([db.all('pieces'), db.all('palaces'), withAudio ? db.all('audio') : []]);
  const used = new Set(pieces.flatMap((p) => p.segments.map((s) => s.audioId).filter(Boolean)));
  const audioOut = [];
  for (const a of audio) {
    if (!used.has(a.id) || !a.blob) continue; // تسجيلات يتيمة مالهاش لازمة
    audioOut.push({ id: a.id, data: await blobToDataUrl(a.blob) });
  }
  let activity = [];
  try { activity = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || '[]'); } catch { /* تجاهل */ }
  return { format: FORMAT, version: 1, exportedAt: Date.now(), pieces, palaces, audio: audioOut, activity };
}

export function validateBackup(data) {
  if (!data || data.format !== FORMAT || !Array.isArray(data.pieces)) throw new Error('الملف ده مش نسخة احتياطية من الميمورايزر.');
  if (data.version > 1) throw new Error('النسخة دي معمولة من إصدار أحدث من التطبيق. حدّث التطبيق الأول.');
  return { pieces: data.pieces, palaces: data.palaces || [], audio: data.audio || [], activity: data.activity || [] };
}

const stamp = (x) => x.updatedAt || x.createdAt || 0;

// mode: 'merge' = ضيف الجديد وحدّث الأقدم، 'replace' = امسح كل اللي على الجهاز
export async function restoreBackup(data, mode = 'merge') {
  const b = validateBackup(data);
  if (mode === 'replace') await Promise.all(['pieces', 'palaces', 'audio'].map((s) => db.clear(s)));
  const res = { added: 0, updated: 0, skipped: 0, palaces: 0, audio: 0 };

  for (const pal of b.palaces) {
    const cur = mode === 'merge' ? await db.get('palaces', pal.id) : null;
    if (cur && stamp(cur) >= stamp(pal)) continue;
    await db.put('palaces', pal);
    res.palaces++;
  }
  const have = new Set(mode === 'merge' ? (await db.all('audio')).map((a) => a.id) : []);
  for (const a of b.audio) {
    if (have.has(a.id)) continue;
    await db.put('audio', { id: a.id, blob: await dataUrlToBlob(a.data) });
    res.audio++;
  }
  for (const p of b.pieces) {
    const cur = mode === 'merge' ? await db.get('pieces', p.id) : null;
    if (cur && stamp(cur) >= stamp(p)) { res.skipped++; continue; }
    await db.put('pieces', p);
    cur ? res.updated++ : res.added++;
  }
  // أيام النشاط (السلسلة 🔥): نجمع الاتنين
  let days = [];
  try { days = mode === 'merge' ? JSON.parse(localStorage.getItem(ACTIVITY_KEY) || '[]') : []; } catch { /* تجاهل */ }
  localStorage.setItem(ACTIVITY_KEY, JSON.stringify([...new Set([...days, ...b.activity])].sort().slice(-400)));
  return res;
}

/* ───────────── الشاشة ───────────── */
export async function viewBackup() {
  const [pieces, palaces, audio] = await Promise.all([db.all('pieces'), db.all('palaces'), db.all('audio')]);
  const audioBytes = audio.reduce((n, a) => n + (a.blob?.size || 0), 0);
  const last = lastBackup();
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  let pending = null; // الملف اللي اختاره للاسترجاع

  $app.innerHTML = `
    ${header('النسخة الاحتياطية')}
    <main class="wrap backup">
      <section class="explain">
        <b>بياناتك محفوظة على الجهاز ده بس.</b>
        <p>لو مسحت بيانات المتصفح أو شلت التطبيق أو غيرت الموبايل، هتضيع. اعمل نسخة كل فترة واحفظ الملف في مكان أمان (Google Drive، واتساب لنفسك، الإيميل).</p>
      </section>

      <section class="card">
        <h2>💾 اعمل نسخة</h2>
        <p class="meta">${pieces.length} قطعة · ${palaces.length} قصر · ${audio.length} تسجيل (${fmtSize(audioBytes)})</p>
        <p class="meta">${last ? `آخر نسخة: <b>${fmtDate(last)}</b>` : '<b>لسه معملتش ولا نسخة.</b>'}</p>
        ${audio.length ? `<label class="check"><input type="checkbox" id="bkAudio" checked> ضمّن التسجيلات الصوتية <small>(الملف هيبقى أكبر)</small></label>` : ''}
        <div class="row">
          <button class="btn primary" data-act="export" ${pieces.length || palaces.length ? '' : 'disabled'}>⬇ نزّل ملف النسخة</button>
          ${navigator.canShare ? '<button class="btn" data-act="share" ' + (pieces.length || palaces.length ? '' : 'disabled') + '>📤 ابعتها (Drive / واتساب…)</button>' : ''}
        </div>
        <p class="bk-status" id="bkOut" role="status"></p>
      </section>

      <section class="card">
        <h2>📂 استرجع من نسخة</h2>
        <p class="meta">اختار ملف <code>.json</code> عملته قبل كده من الميمورايزر.</p>
        <label class="btn file-btn">اختار ملف…<input type="file" id="bkFile" accept=".json,application/json" hidden></label>
        <div id="bkPreview"></div>
      </section>

      ${persisted === false ? `
      <section class="notice">
        المتصفح ممكن يمسح بيانات المواقع لو المساحة قلّت. ثبّت التطبيق على الشاشة الرئيسية، أو دوس هنا عشان تطلب إنه ميتمسحش:
        <div class="row"><button class="btn" data-act="persist">🔒 احمي البيانات من المسح</button></div>
      </section>` : ''}
    </main>`;

  const out = $app.querySelector('#bkOut');
  const preview = $app.querySelector('#bkPreview');

  async function makeFile() {
    const withAudio = $app.querySelector('#bkAudio')?.checked ?? true;
    out.textContent = 'بجهّز الملف…';
    const data = await buildBackup({ withAudio });
    const d = new Date();
    const name = `memorizer-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    return new File([blob], name, { type: 'application/json' });
  }

  function markDone(file) {
    localStorage.setItem(LAST_KEY, String(Date.now()));
    out.innerHTML = `✓ اتعمل الملف <b>${esc(file.name)}</b> (${fmtSize(file.size)}). احفظه في مكان أمان.`;
  }

  $app.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    try {
      if (act === 'export') {
        const file = await makeFile();
        const url = URL.createObjectURL(file);
        const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        markDone(file);
      } else if (act === 'share') {
        const file = await makeFile();
        if (!navigator.canShare({ files: [file] })) { out.textContent = 'الجهاز ده مش بيدعم إرسال الملفات. استخدم زرار التنزيل.'; return; }
        try {
          await navigator.share({ files: [file], title: 'نسخة الميمورايزر' });
          markDone(file);
        } catch (err) {
          out.textContent = err.name === 'AbortError' ? '' : `معرفتش أبعت الملف: ${err.message}`;
        }
      } else if (act === 'persist') {
        const ok = await navigator.storage.persist();
        e.target.closest('.notice').innerHTML = ok ? '✓ تمام، المتصفح مش هيمسح بياناتك لوحده.' : 'المتصفح رفض الطلب. ثبّت التطبيق على الشاشة الرئيسية وجرب تاني، وخلّي النسخة الاحتياطية عادة.';
      } else if (act === 'restore' && pending) {
        const mode = e.target.closest('[data-mode]').dataset.mode;
        if (mode === 'replace' && !confirm('ده هيمسح كل القطع والقصور والتسجيلات اللي على الجهاز دلوقتي ويحط مكانها اللي في الملف. متأكد؟')) return;
        preview.innerHTML = '<p class="bk-status">بسترجع…</p>';
        const r = await restoreBackup(pending, mode);
        pending = null;
        preview.innerHTML = `
          <div class="notice ok">
            <b>✓ تم الاسترجاع</b>
            <ul>
              <li>${r.added} قطعة جديدة${r.updated ? ` · ${r.updated} اتحدّثت` : ''}${r.skipped ? ` · ${r.skipped} كانت موجودة بالفعل (أحدث أو زي ما هي)` : ''}</li>
              <li>${r.palaces} قصر · ${r.audio} تسجيل</li>
            </ul>
            <div class="row"><a class="btn primary" href="#/">روح للقطع</a></div>
          </div>`;
      }
    } catch (err) {
      out.textContent = `حصلت مشكلة: ${err.message}`;
    }
  };

  $app.onchange = async (e) => {
    if (e.target.id !== 'bkFile') return;
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const b = validateBackup(data);
      pending = data;
      const existing = new Set(pieces.map((p) => p.id));
      const fresh = b.pieces.filter((p) => !existing.has(p.id)).length;
      preview.innerHTML = `
        <div class="notice">
          <b>${esc(f.name)}</b>${data.exportedAt ? ` — معمولة ${fmtDate(data.exportedAt)}` : ''}
          <ul>
            <li>${b.pieces.length} قطعة (${fresh} مش موجودة على الجهاز ده)</li>
            <li>${b.palaces.length} قصر · ${b.audio.length} تسجيل</li>
          </ul>
          <div class="row">
            <button class="btn primary" data-act="restore" data-mode="merge">➕ ضيفها على اللي عندي</button>
            ${pieces.length || palaces.length ? '<button class="btn danger" data-act="restore" data-mode="replace">♻ امسح اللي عندي وحط دي</button>' : ''}
          </div>
          <small>«ضيفها» مش بتمسح حاجة: القطع الجديدة بتتضاف، والموجودة بتتحدّث بس لو اللي في الملف أحدث.</small>
        </div>`;
    } catch (err) {
      pending = null;
      preview.innerHTML = `<p class="bk-status err">${esc(err instanceof SyntaxError ? 'الملف ده مش JSON سليم.' : err.message)}</p>`;
    }
  };
}
