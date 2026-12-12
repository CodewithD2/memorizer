// تشغيل الصوت (تسجيل أو صوت آلي) + التسجيل من المايك
import { isArabic } from './engine.js';

export class Speaker {
  constructor() {
    this.audio = new Audio();
    this.cancelFn = null;
    this.urls = new Map();
  }

  urlFor(blob) {
    if (!this.urls.has(blob)) this.urls.set(blob, URL.createObjectURL(blob));
    return this.urls.get(blob);
  }

  releaseUrls() {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  stop() {
    this.audio.pause();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const fn = this.cancelFn;
    this.cancelFn = null;
    if (fn) fn();
  }

  playBlob(blob, rate = 1) {
    return new Promise((resolve) => {
      const a = this.audio;
      a.onended = () => resolve(true);
      a.onerror = () => resolve(false);
      this.cancelFn = () => resolve(false);
      a.src = this.urlFor(blob);
      a.playbackRate = rate;
      a.play().catch(() => resolve(false));
    });
  }

  // تشغيل ملف خطوة كامل (من track.js) من نقطة معيّنة، مع متابعة الوقت
  playTrack(url, { rate = 1, startAt = 0, onTime } = {}) {
    return new Promise((resolve) => {
      const a = this.audio;
      const clear = () => { a.ontimeupdate = null; a.onloadedmetadata = null; };
      a.onended = () => { clear(); resolve(true); };
      a.onerror = () => { clear(); resolve(false); };
      this.cancelFn = () => { clear(); resolve(false); };
      a.ontimeupdate = onTime ? () => onTime(a.currentTime) : null;
      a.src = url;
      a.preservesPitch = true;
      a.onloadedmetadata = () => {
        a.onloadedmetadata = null;
        if (startAt > 0) { try { a.currentTime = startAt; } catch { /* ignore */ } }
      };
      a.playbackRate = rate;
      a.defaultPlaybackRate = rate;
      a.play().catch(() => { clear(); resolve(false); });
    });
  }

  // صوت شبه صامت بيلف وقت الصوت الآلي عشان الصفحة متتجمّدش والشاشة مقفولة
  keepAlive(on, url) {
    if (on) {
      if (!this.keep) { this.keep = new Audio(); this.keep.loop = true; }
      this.keep.src = url;
      this.keep.play().catch(() => {});
    } else if (this.keep) {
      this.keep.pause();
    }
  }

  async speak(text, rate = 1) {
    this.noVoice = false;
    if (!('speechSynthesis' in window)) { this.noVoice = true; return false; }
    await voicesReady();
    const voice = voiceFor(text);
    if (!voice) { this.noVoice = true; return false; } // مفيش صوت باللغة دي على الجهاز
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice.lang;
      u.voice = voice;
      u.rate = rate;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      this.cancelFn = () => resolve(false);
      speechSynthesis.speak(u);
    });
  }

  wait(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(true), ms);
      this.cancelFn = () => { clearTimeout(t); resolve(false); };
    });
  }
}

// الأصوات بتتحمّل متأخر في كروم — نستنى لحد ما تجهز (أو ثانيتين بالكتير)
let voicesPromise;
export function voicesReady() {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  if (speechSynthesis.getVoices().length) return Promise.resolve(speechSynthesis.getVoices());
  if (!voicesPromise) {
    voicesPromise = new Promise((resolve) => {
      const done = () => resolve(speechSynthesis.getVoices());
      speechSynthesis.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 2000);
    });
  }
  return voicesPromise;
}

// أحسن صوت للغة النص (عربي: يفضّل المصري، وبعدين أي عربي)
export function voiceFor(text) {
  if (!('speechSynthesis' in window)) return null;
  const voices = speechSynthesis.getVoices();
  const ar = isArabic(text);
  const pick = (re) => voices.find((v) => re.test(v.lang || ''));
  return ar ? (pick(/^ar[-_]EG/i) || pick(/^ar/i)) : (pick(/^en[-_]US/i) || pick(/^en/i) || voices[0] || null);
}

export function canRecord() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  const started = performance.now();
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start();
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        resolve({ blob: new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), dur: (performance.now() - started) / 1000 });
      };
      rec.stop();
    }),
  };
}

// وقت تقريبي لقراية الجملة لما مفيش صوت خالص
export function readTimeMs(text) {
  const w = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.max(1200, w * 450);
}
