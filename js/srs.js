// المراجعة المتباعدة (Spaced Repetition) — نسخة مبسّطة من SM-2
// كل قطعة بعد ما تخلص تدريبها تدخل جدول المراجعة: بكرة ← 3 أيام ← أسبوع ← ~أسبوعين ونص ← …
// كل مراجعة بتقيّم نفسك: نسيتها / صعبة / كويسة / سهلة، والفترة الجاية بتتحسب على حسب التقييم.

const DAY = 86400000;

export function startOfDay(t = Date.now()) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(t, n) {
  const d = new Date(startOfDay(t));
  d.setDate(d.getDate() + n);
  return d.getTime();
}

export function newSrs(now = Date.now()) {
  return { interval: 0, ease: 2.5, reps: 0, lapses: 0, due: addDays(now, 1), last: null, history: [] };
}

export const GRADES = [
  { key: 'again', label: 'نسيتها', hint: 'ماكنتش فاكر جزء كبير' },
  { key: 'hard', label: 'صعبة', hint: 'افتكرتها بالعافية' },
  { key: 'good', label: 'كويسة', hint: 'افتكرتها بغلطات بسيطة' },
  { key: 'easy', label: 'سهلة', hint: 'صمّ من غير تفكير' },
];

// عدد الأيام لحد المراجعة الجاية لو اخترت التقييم ده
export function nextInterval(srs, grade) {
  const s = srs || newSrs();
  const good = s.reps === 0 ? 3 : s.reps === 1 ? 7 : Math.round(Math.max(s.interval, 1) * s.ease);
  if (grade === 'again') return 1;
  if (grade === 'hard') return Math.max(1, Math.round(Math.max(s.interval, 1) * 1.2), s.reps === 0 ? 2 : 1);
  if (grade === 'easy') return Math.round(good * 1.4);
  return good;
}

export function applyGrade(srs, grade, now = Date.now()) {
  const s = { ...(srs || newSrs(now)) };
  const interval = nextInterval(s, grade);
  if (grade === 'again') {
    s.reps = 0;
    s.lapses += 1;
    s.ease = Math.max(1.3, s.ease - 0.2);
  } else {
    s.reps += 1;
    if (grade === 'hard') s.ease = Math.max(1.3, s.ease - 0.15);
    if (grade === 'easy') s.ease = Math.min(3.2, s.ease + 0.15);
  }
  s.interval = interval;
  s.due = addDays(now, interval);
  s.last = now;
  s.history = [...(s.history || []), { at: now, grade, interval }].slice(-50);
  return s;
}

export function isDue(srs, now = Date.now()) {
  return !!srs && srs.due <= now;
}

// من درجة الاختبار (٪) لتقييم
export function gradeFromScore(score) {
  if (score >= 90) return 'good';
  if (score >= 70) return 'hard';
  return 'again';
}

export function daysLabel(days) {
  if (days <= 0) return 'النهارده';
  if (days === 1) return 'بكرة';
  if (days === 2) return 'بعد يومين';
  if (days <= 10) return `بعد ${days} أيام`;
  if (days < 30) return `بعد ${days} يوم`;
  const months = Math.round(days / 30);
  if (months === 1) return 'بعد شهر';
  if (months === 2) return 'بعد شهرين';
  return months <= 10 ? `بعد ${months} شهور` : `بعد ${months} شهر`;
}

export function dueLabel(srs, now = Date.now()) {
  if (!srs) return '';
  const days = Math.round((startOfDay(srs.due) - startOfDay(now)) / DAY);
  if (days < 0) return days === -1 ? 'متأخرة من امبارح' : `متأخرة ${-days} أيام`;
  return days === 0 ? 'النهارده' : daysLabel(days);
}

// الأيام المتتالية (Streak) — بتتسجل على الجهاز
const KEY = 'memorizer.activity';
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function markActivity() {
  try {
    const days = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
    days.add(dayKey());
    localStorage.setItem(KEY, JSON.stringify([...days].sort().slice(-400)));
  } catch { /* ignore */ }
}

export function streak(now = Date.now()) {
  let days;
  try { days = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { days = new Set(); }
  let t = now;
  if (!days.has(dayKey(t))) t = addDays(t, -1); // لسه ماعملتش حاجة النهارده: العدّ من امبارح
  let n = 0;
  while (days.has(dayKey(t))) { n++; t = addDays(t, -1); }
  return { count: n, today: days.has(dayKey(now)) };
}
