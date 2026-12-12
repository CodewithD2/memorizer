// تشغيل كل خطوة كملف صوت واحد (الجمل + أوقات الترديد جوّه الملف نفسه)
// ده اللي بيخلّي الصوت يكمّل والشاشة مقفولة: مفيش تايمرز في الخلفية، الموبايل بيشغّل ملف صوت عادي.

const SR = 22050; // جودة كفاية للكلام وحجم صغير
let ctx = null;
const pcmCache = new WeakMap(); // blob ← Float32Array (mono, SR)

export function trackSupported() {
  return !!((window.AudioContext || window.webkitAudioContext) && (window.OfflineAudioContext || window.webkitOfflineAudioContext));
}

// فك التسجيل وتحويله لقناة واحدة بنفس معدل العينات
export async function decodePcm(blob) {
  if (pcmCache.has(blob)) return pcmCache.get(blob);
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = ctx || new AC();
  const raw = await blob.arrayBuffer();
  const buf = await new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(raw, resolve, reject);
    if (p && p.then) p.then(resolve, reject);
  });
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const len = Math.max(1, Math.ceil(buf.duration * SR));
  const off = new OAC(1, len, SR);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  const pcm = rendered.getChannelData(0).slice();
  pcmCache.set(blob, pcm);
  return pcm;
}

// وقت الاستراحة بعد كل تكرار (بالثواني الحقيقية)
export function gapSeconds(playedSec, o) {
  if (o.mode === 'listen') return 0.5;
  return o.gapMode === 'echo' ? playedSec * 1.15 + 0.6 : Number(o.gapSec) || 0;
}

// يبني ملف الخطوة كلها بكل تكراراتها + جدول زمني يعرف منه التطبيق إحنا فين
// o: { rate, mode, gapMode, gapSec }
export async function renderStep(step, getPcm, o) {
  const rate = o.rate || 1;
  const parts = [];
  const timeline = [];
  let t = 0;
  const push = (pcm) => { parts.push(pcm); t += pcm.length; };
  for (let r = 0; r < step.reps; r++) {
    let played = 0;
    for (let i = step.from; i <= step.to; i++) {
      const pcm = await getPcm(i);
      timeline.push({ a: t / SR, b: (t + pcm.length) / SR, rep: r, seg: i, phase: 'play' });
      push(pcm);
      played += pcm.length;
    }
    const gap = gapSeconds(played / SR / rate, o);
    // الملف هيتشغّل بسرعة rate، فالسكوت لازم يتمدّ بنفس النسبة عشان يطلع بالطول الصح
    const g = Math.round(gap * rate * SR);
    if (g > 0) {
      timeline.push({ a: t / SR, b: (t + g) / SR, rep: r, seg: -1, phase: o.mode === 'listen' ? 'pause' : 'gap', gapMs: Math.round(gap * 1000) });
      push(new Float32Array(g));
    }
  }
  return { url: URL.createObjectURL(toWav(parts, t)), timeline, dur: t / SR };
}

// أول نقطة في الجدول لتكرار معيّن (عشان نكمّل من نفس التكرار بعد الإيقاف)
export function repStart(track, rep) {
  const e = track.timeline.find((x) => x.rep === rep);
  return e ? e.a : 0;
}

export function entryAt(track, time) {
  const tl = track.timeline;
  for (let k = 0; k < tl.length; k++) if (time < tl[k].b) return tl[k];
  return tl[tl.length - 1] || null;
}

function toWav(parts, total) {
  const buf = new ArrayBuffer(44 + total * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, total * 2, true);
  let o = 44;
  for (const p of parts) {
    for (let k = 0; k < p.length; k++) {
      const s = Math.max(-1, Math.min(1, p[k]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// صوت شبه صامت بيلف في الخلفية وقت الصوت الآلي، عشان المتصفح ميوقّفش الصفحة لما الشاشة تتقفل
let keepUrl = null;
export function keepAliveUrl() {
  if (keepUrl) return keepUrl;
  const n = SR; // ثانية واحدة
  const p = new Float32Array(n);
  for (let k = 0; k < n; k++) p[k] = (k % 2 ? 1 : -1) / 32768; // أقل من إنه يتسمع
  keepUrl = URL.createObjectURL(toWav([p], n));
  return keepUrl;
}
