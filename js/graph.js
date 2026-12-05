// خريطة المواضيع: القطع والتاجز وقصور الذاكرة كنودز مربوطة ببعض (Force-directed graph بالكود)
import { db } from './db.js';
import { $app, ui, esc, tagHref } from './util.js';
import { isDue, dueLabel } from './srs.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const short = (s, n = 18) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function viewGraph() {
  const pieces = await db.all('pieces');
  const palaces = await db.all('palaces');
  const palById = new Map(palaces.map((p) => [p.id, p]));
  const opts = { tags: true, palaces: true };
  let nodes = [];
  let edges = [];
  let byId = new Map();
  let selected = null;
  let view = { x: 0, y: 0, k: 1 };
  let alpha = 1;
  let raf = 0;

  $app.innerHTML = `
    <header class="top">
      <a class="back" href="#/">→</a>
      <h1>🕸 خريطة المواضيع</h1>
    </header>
    <main class="graph-wrap">
      <div class="graph-tools">
        <label class="check"><input type="checkbox" id="gTags" checked> التاجز كنودز</label>
        <label class="check"><input type="checkbox" id="gPal" checked> قصور الذاكرة</label>
        <span class="spacer"></span>
        <button class="btn small" data-act="zin" title="تكبير">＋</button>
        <button class="btn small" data-act="zout" title="تصغير">−</button>
        <button class="btn small" data-act="fit" title="اعرض الكل">⤢</button>
      </div>
      <div class="graph-stage">
        <svg id="graph" role="img" aria-label="خريطة القطع والتاجز"><g id="vp"><g id="edges"></g><g id="nodes"></g></g></svg>
        <div id="gEmpty" class="graph-empty" hidden></div>
        <aside id="gInfo" class="ginfo" hidden></aside>
        <div class="legend-g">
          <span><i class="dot piece"></i>قطعة</span>
          <span><i class="dot due"></i>عليها مراجعة</span>
          <span><i class="dot tag"></i>تاج</span>
          <span><i class="dot palace"></i>قصر</span>
        </div>
      </div>
    </main>`;

  const svg = $app.querySelector('#graph');
  const vp = svg.querySelector('#vp');
  const gEdges = svg.querySelector('#edges');
  const gNodes = svg.querySelector('#nodes');
  const $info = $app.querySelector('#gInfo');
  const $empty = $app.querySelector('#gEmpty');

  /* ── بناء النودز والروابط ── */
  const build = () => {
    const old = byId;
    nodes = [];
    edges = [];
    byId = new Map();
    const add = (n) => {
      const prev = old.get(n.id);
      const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 120;
      Object.assign(n, prev ? { x: prev.x, y: prev.y } : { x: Math.cos(a) * r, y: Math.sin(a) * r }, { vx: 0, vy: 0 });
      nodes.push(n);
      byId.set(n.id, n);
      return n;
    };
    for (const p of pieces) {
      add({ id: `p:${p.id}`, type: 'piece', label: p.title || 'بدون عنوان', ref: p, r: 12 + Math.min(14, p.segments.length * 1.5), due: isDue(p.srs) });
    }
    if (opts.tags) {
      const tags = new Set(pieces.flatMap((p) => p.tags || []));
      for (const t of tags) {
        const w = Math.min(160, 22 + t.length * 8);
        add({ id: `t:${t}`, type: 'tag', label: t, w, r: w / 2 });
      }
      for (const p of pieces) for (const t of p.tags || []) edges.push({ a: `p:${p.id}`, b: `t:${t}`, type: 'tag', len: 115 });
    } else {
      // من غير نودز للتاجز: اربط القطع اللي بينها تاجز مشتركة مباشرة
      for (let i = 0; i < pieces.length; i++) {
        for (let j = i + 1; j < pieces.length; j++) {
          const common = (pieces[i].tags || []).filter((t) => (pieces[j].tags || []).includes(t));
          if (common.length) edges.push({ a: `p:${pieces[i].id}`, b: `p:${pieces[j].id}`, type: 'shared', len: 130, label: common.join('، '), w: common.length });
        }
      }
    }
    if (opts.palaces) {
      for (const pal of palaces) {
        const users = pieces.filter((p) => p.palaceId === pal.id);
        if (!users.length) continue;
        add({ id: `h:${pal.id}`, type: 'palace', label: pal.name, emoji: pal.emoji, ref: pal, r: 20 });
        for (const p of users) edges.push({ a: `p:${p.id}`, b: `h:${pal.id}`, type: 'palace', len: 100 });
      }
    }
    edges = edges.filter((e) => byId.has(e.a) && byId.has(e.b)).map((e) => ({ ...e, s: byId.get(e.a), t: byId.get(e.b) }));
    for (const n of nodes) n.deg = 0;
    for (const e of edges) { e.s.deg++; e.t.deg++; }

    const hasTags = pieces.some((p) => p.tags?.length);
    $empty.hidden = pieces.length > 0 && hasTags;
    $empty.innerHTML = !pieces.length
      ? 'مفيش قطع لسه. <a href="#/new">ضيف أول قطعة</a>.'
      : 'القطع مش مربوطة ببعض لسه. افتح <b>تعديل</b> أي قطعة وضيف لها <b>تاجز</b> (زي: فقه، شعر، برمجة)، والقطع اللي ليها نفس التاج هتتربط هنا.';
    // نحسب الشكل مقدّماً (من غير أنيميشن) عشان الخريطة تظهر مترتبة ومتوسّطة على طول
    alpha = 1;
    for (let i = 0; i < 260 && alpha > 0.03; i++) { step(); alpha *= 0.985; }
    draw();
    fit();
    fitted = true;
    loop();
  };

  /* ── الرسم ── */
  const draw = () => {
    gEdges.innerHTML = '';
    gNodes.innerHTML = '';
    for (const e of edges) {
      e.el = el('line', { class: `edge ${e.type}`, 'stroke-width': e.type === 'shared' ? 1 + e.w : '' }, gEdges);
      if (e.label) { const t = el('title', {}, e.el); t.textContent = `تاجز مشتركة: ${e.label}`; }
    }
    for (const n of nodes) {
      const g = el('g', { class: `node ${n.type} ${n.due ? 'due' : ''}`, 'data-id': n.id }, gNodes);
      if (n.type === 'piece') {
        el('circle', { r: n.r }, g);
        const t = el('text', { y: n.r + 15, class: 'lbl' }, g);
        t.textContent = short(n.label);
      } else if (n.type === 'tag') {
        el('rect', { x: -n.w / 2, y: -13, width: n.w, height: 26, rx: 13 }, g);
        const t = el('text', { y: 5, class: 'lbl in' }, g);
        t.textContent = `‏#${short(n.label, 16)}`;
      } else {
        el('rect', { x: -n.r, y: -n.r, width: n.r * 2, height: n.r * 2, rx: 10 }, g);
        const em = el('text', { y: 7, class: 'emoji' }, g);
        em.textContent = n.emoji || '🏛';
        const t = el('text', { y: n.r + 15, class: 'lbl' }, g);
        t.textContent = short(n.label);
      }
      n.el = g;
    }
    applySelection();
    paint();
  };

  const paint = () => {
    for (const e of edges) {
      e.el.setAttribute('x1', e.s.x); e.el.setAttribute('y1', e.s.y);
      e.el.setAttribute('x2', e.t.x); e.el.setAttribute('y2', e.t.y);
    }
    for (const n of nodes) n.el.setAttribute('transform', `translate(${n.x},${n.y})`);
    vp.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
  };

  /* ── الفيزيا ── */
  const step = () => {
    const N = nodes.length;
    for (let i = 0; i < N; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < N; j++) {
        const b = nodes[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const d = Math.sqrt(d2);
        let f = (4200 / d2) * alpha;
        const minD = a.r + b.r + 30;
        if (d < minD) f += ((minD - d) / d) * 0.5;
        const fx = (dx / d) * f, fy = (dy / d) * f;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    for (const e of edges) {
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d - e.len) / d) * 0.06 * alpha;
      const fx = dx * f, fy = dy * f;
      e.s.vx += fx; e.s.vy += fy; e.t.vx -= fx; e.t.vy -= fy;
    }
    for (const n of nodes) {
      const g = n.deg ? 0.012 : 0.03; // النودز اللي لوحدها تتجمّع جوه
      n.vx += -n.x * g * alpha;
      n.vy += -n.y * g * alpha;
      if (n.fixed) { n.vx = n.vy = 0; continue; }
      n.vx *= 0.6; n.vy *= 0.6;
      n.x += n.vx; n.y += n.vy;
    }
  };

  let fitted = false;
  const loop = () => {
    cancelAnimationFrame(raf);
    const tick = () => {
      for (let i = 0; i < 2; i++) step();
      alpha *= 0.985;
      if (!fitted && alpha < 0.35) { fit(); fitted = true; }
      paint();
      if (alpha > 0.01 || drag) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  /* ── الكاميرا ── */
  const size = () => svg.getBoundingClientRect();
  const fit = () => {
    if (!nodes.length) return;
    const { width, height } = size();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r + 20); }
    const pad = 40;
    const k = Math.min(2, Math.max(0.2, Math.min((width - pad * 2) / (x1 - x0 || 1), (height - pad * 2) / (y1 - y0 || 1))));
    view = { k, x: width / 2 - ((x0 + x1) / 2) * k, y: height / 2 - ((y0 + y1) / 2) * k };
    paint();
  };
  const zoomAt = (factor, cx, cy) => {
    const k = Math.min(4, Math.max(0.15, view.k * factor));
    const f = k / view.k;
    view = { k, x: cx - (cx - view.x) * f, y: cy - (cy - view.y) * f };
    paint();
  };
  const toWorld = (e) => {
    const r = size();
    return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
  };

  /* ── التفاعل: سحب نود، تحريك الخريطة، تكبير ── */
  let drag = null;
  svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.node');
    const node = g ? byId.get(g.dataset.id) : null;
    svg.setPointerCapture(e.pointerId);
    drag = { node, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    if (node) { node.fixed = true; alpha = Math.max(alpha, 0.3); loop(); }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.node) {
      const w = toWorld(e);
      drag.node.x = w.x; drag.node.y = w.y;
      alpha = Math.max(alpha, 0.2);
    } else {
      view.x = drag.vx + dx; view.y = drag.vy + dy;
      paint();
    }
  });
  const end = () => {
    if (!drag) return;
    const { node, moved } = drag;
    if (node) node.fixed = false;
    drag = null;
    if (!moved) select(node ? node.id : null);
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = size();
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  /* ── الاختيار + لوحة المعلومات ── */
  const neighbors = (id) => {
    const s = new Set([id]);
    for (const e of edges) { if (e.a === id) s.add(e.b); if (e.b === id) s.add(e.a); }
    return s;
  };
  const applySelection = () => {
    svg.classList.toggle('has-sel', !!selected);
    if (!selected) return;
    const nb = neighbors(selected);
    for (const n of nodes) n.el.classList.toggle('hl', nb.has(n.id));
    for (const e of edges) e.el.classList.toggle('hl', e.a === selected || e.b === selected);
    byId.get(selected)?.el.classList.add('sel');
  };
  const select = (id) => {
    for (const n of nodes) n.el.classList.remove('hl', 'sel');
    for (const e of edges) e.el.classList.remove('hl');
    selected = id && byId.has(id) ? id : null;
    applySelection();
    renderInfo();
  };
  const pieceLinks = (list) => list.map((p) => `<li><button class="linkish" data-act="sel" data-id="p:${p.id}">${esc(p.title)}</button></li>`).join('');
  const renderInfo = () => {
    const n = selected && byId.get(selected);
    $info.hidden = !n;
    if (!n) return;
    let html = '';
    if (n.type === 'piece') {
      const p = n.ref;
      const related = pieces.filter((q) => q.id !== p.id && (q.tags || []).some((t) => (p.tags || []).includes(t)));
      const pal = p.palaceId && palById.get(p.palaceId);
      html = `
        <h3>${esc(p.title)}</h3>
        <p class="meta">${p.segments.length} جملة · ${p.srs ? (isDue(p.srs) ? '<b class="due-t">عليها مراجعة النهارده</b>' : `المراجعة الجاية ${dueLabel(p.srs)}`) : 'لسه بتتحفظ'}${pal ? ` · ${esc(pal.emoji)} ${esc(pal.name)}` : ''}</p>
        <div class="tags">${(p.tags || []).map((t) => `<button class="tag-chip" data-act="sel" data-id="t:${esc(t)}">&#8207;#${esc(t)}</button>`).join('') || '<span class="hint">مفيش تاجز</span>'}</div>
        ${related.length ? `<p class="hint">مرتبطة بـ:</p><ul class="rel">${pieceLinks(related)}</ul>` : ''}
        <div class="row">
          ${isDue(p.srs) ? `<a class="btn small primary" href="#/review/${p.id}">🔁 راجعها</a>` : ''}
          <a class="btn small ${isDue(p.srs) ? '' : 'primary'}" href="#/practice/${p.id}">▶ تدريب</a>
          ${pal ? `<a class="btn small" href="#/walk/${p.id}">🚶 جولة</a>` : ''}
          <a class="btn small ghost" href="#/edit/${p.id}">تعديل</a>
        </div>`;
    } else if (n.type === 'tag') {
      const list = pieces.filter((p) => (p.tags || []).includes(n.label));
      html = `
        <h3>&#8207;#${esc(n.label)}</h3>
        <p class="meta">${list.length} ${list.length === 1 ? 'قطعة' : 'قطع'}</p>
        <ul class="rel">${pieceLinks(list)}</ul>
        <div class="row"><a class="btn small" href="${tagHref(n.label)}">اعرضهم في القائمة</a></div>`;
    } else {
      const pal = n.ref;
      const list = pieces.filter((p) => p.palaceId === pal.id);
      html = `
        <h3>${esc(pal.emoji)} ${esc(pal.name)}</h3>
        <p class="meta">${pal.loci.length} مكان · ${list.length} قطعة</p>
        <ul class="rel">${pieceLinks(list)}</ul>
        <div class="row"><a class="btn small" href="#/palace/${pal.id}">✏️ الأماكن</a></div>`;
    }
    $info.innerHTML = `<button class="close" data-act="close" aria-label="قفل">✕</button>${html}`;
  };

  $app.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const { width, height } = size();
    if (act === 'zin') zoomAt(1.25, width / 2, height / 2);
    else if (act === 'zout') zoomAt(0.8, width / 2, height / 2);
    else if (act === 'fit') fit();
    else if (act === 'close') select(null);
    else if (act === 'sel') select(b.dataset.id);
  };
  $app.onchange = (e) => {
    if (e.target.id === 'gTags') opts.tags = e.target.checked;
    else if (e.target.id === 'gPal') opts.palaces = e.target.checked;
    else return;
    if (selected && !byId.has(selected)) selected = null;
    fitted = false;
    build();
    select(selected && byId.has(selected) ? selected : null);
  };

  const onResize = () => paint();
  window.addEventListener('resize', onResize);
  ui.cleanup = () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };

  build();
}
