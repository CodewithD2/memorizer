// محرك الحفظ: تقسيم النص، بناء خطة التكرار التراكمي، والمقارنة في الاختبار

export const DEFAULTS = {
  order: 'forward',   // forward: 1، 1+2، 1+2+3 … | backward: من آخر جملة لأول جملة
  window: 0,          // 0 = اربط كل اللي فات | 2..4 = آخر N جمل بس (نافذة منزلقة)
  segReps: 3,         // تكرار كل جملة لوحدها
  comboReps: 2,       // تكرار كل تجميعة
  source: 'auto',     // auto: تسجيلي ولو مفيش صوت آلي | tts: صوت آلي | manual: من غير صوت
  rate: 1,
  mode: 'echo',       // echo: أسمع وأردد وراه | listen: أسمع بس (من غير وقت ترديد)
  gapMode: 'echo',    // echo: وقت أردد فيه بطول اللي اتقال | fixed: ثواني ثابتة
  gapSec: 2,
  display: 'auto',    // auto: يختفي تدريجياً | full | first | hidden
};

// تقسيم النص لجمل
export function splitText(text, mode = 'sentences') {
  const t = String(text || '').replace(/\r/g, '');
  let parts;
  if (mode === 'lines') {
    parts = t.split(/\n+/);
  } else {
    const stops = mode === 'commas' ? '.!?؟؛۔،,:' : '.!?؟؛۔';
    const re = new RegExp(
      `(?<=[${stops}])\\s+|\\n+|(?<=[(﴿\\[][0-9٠-٩]+[)﴾\\]])\\s+|(?<=۝[0-9٠-٩]*)\\s+`,
    );
    parts = t.split(re);
  }
  return parts.map((s) => (s || '').trim()).filter(Boolean);
}

// خطة التكرار: كل خطوة = مجموعة جمل متتالية (from..to) بعدد تكرار
export function buildPlan(n, o) {
  const steps = [];
  if (!n) return steps;
  const W = o.window > 0 ? o.window : Infinity;
  const single = (i) => steps.push({ from: i, to: i, reps: o.segReps, kind: 'single' });
  const combo = (a, b) => { if (b > a) steps.push({ from: a, to: b, reps: o.comboReps, kind: 'combo' }); };

  if (o.order === 'backward') {
    for (let i = n - 1; i >= 0; i--) { single(i); combo(i, Math.min(n - 1, i + W - 1)); }
  } else {
    for (let i = 0; i < n; i++) { single(i); combo(Math.max(0, i - W + 1), i); }
  }
  const last = steps[steps.length - 1];
  if (n > 1 && !(last.from === 0 && last.to === n - 1)) {
    steps.push({ from: 0, to: n - 1, reps: o.comboReps, kind: 'combo' });
  }
  return steps;
}

export function totalReps(plan) {
  return plan.reduce((sum, s) => sum + s.reps * (s.to - s.from + 1), 0);
}

export function stepLabel(s, n) {
  if (s.from === s.to) return `جملة ${s.from + 1} لوحدها`;
  if (s.from === 0 && s.to === n - 1) return 'القطعة كاملة';
  return `ربط الجمل من ${s.from + 1} لـ ${s.to + 1}`;
}

export function chipLabel(s, n) {
  if (s.from === s.to) return String(s.from + 1);
  if (s.from === 0 && s.to === n - 1 && n > 2) return 'الكل';
  return `${s.from + 1}–${s.to + 1}`;
}

const words = (text) => String(text || '').split(/\s+/).filter(Boolean);

// أول حرف من كل كلمة
export function firstLetters(text) {
  return words(text).map((w) => {
    const m = w.match(/[\p{L}\p{N}]/u);
    return m ? m[0] : w;
  });
}

// توحيد الكلمة عشان المقارنة متتأثرش بالتشكيل والهمزات وعلامات الترقيم
export function normalize(w) {
  return String(w)
    .replace(/[ً-ٰٟۖ-ۭـ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

// مقارنة كلمة بكلمة (أطول تسلسل مشترك)
export function compareWords(original, typed) {
  const A = words(original).filter((w) => normalize(w));
  const B = words(typed).filter((w) => normalize(w));
  const a = A.map(normalize);
  const b = B.map(normalize);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ type: 'ok', word: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'miss', word: A[i] }); i++; }
    else { ops.push({ type: 'extra', word: B[j] }); j++; }
  }
  while (i < n) ops.push({ type: 'miss', word: A[i++] });
  while (j < m) ops.push({ type: 'extra', word: B[j++] });

  const ok = ops.filter((o) => o.type === 'ok').length;
  const miss = ops.filter((o) => o.type === 'miss').length;
  const extra = ops.filter((o) => o.type === 'extra').length;
  const score = n ? Math.round((ok / Math.max(n, ok + extra)) * 100) : 0;
  return { ops, ok, miss, extra, score, total: n };
}

export const isArabic = (text) => /[؀-ۿ]/.test(text || '');
