// أدوات مشتركة بين الشاشات
import { db } from './db.js';

export const $app = document.getElementById('app');
export const ui = { cleanup: null, prev: '#/' };

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const go = (h) => { location.hash = h; };

export async function savePiece(p) {
  p.updatedAt = Date.now();
  await db.put('pieces', p);
}

// "فقه، حديث #سيرة" ← ['فقه', 'حديث', 'سيرة']
export function parseTags(s) {
  return [...new Set(String(s || '').split(/[,،#\n]+/).map((t) => t.trim().replace(/\s+/g, ' ')).filter(Boolean))];
}

export function tagCounts(pieces) {
  const m = new Map();
  for (const p of pieces) for (const t of p.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'));
}

export const tagHref = (t) => `#/tag/${encodeURIComponent(t)}`;

export const header = (title, back = '#/', extra = '') => `
  <header class="top">
    <a class="back" href="${back}">→</a>
    <h1>${title}</h1>
    ${extra}
  </header>`;
