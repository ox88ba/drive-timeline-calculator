/* 时光路书 · 新版界面
   一份行程数据 → 一次计算(plan) → 一次渲染(renderAll)。
   路线逐段向高德请求：每段的出发时间取决于前一段的到达与停留，所以按顺序取。 */
(() => {
'use strict';
const API = window.RoadbookAPI;

/* ================= utilities ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const WIDE = matchMedia('(min-width: 1000px)');
const DARK = matchMedia('(prefers-color-scheme: dark)');
const anim = (el, kf, o) => (RM.matches || !el || !el.animate) ? null : el.animate(kf, o);
// 浏览器只允许用户点过页面之后振动，否则会在控制台报错。
const buzz = (p = 8) => { try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(p); } catch (e) {} };

/* ================= motion =================
   弹簧动画：先算好整条曲线，再交给 element.animate 播放，主线程忙时也不掉帧。
   随时可以打断：springStop 返回此刻的位置和速度，由手指或下一段动画接着走。 */
function springPath(from, to, v, k, c) {
  let x = from - to, sp = v * 1000; const dt = 1 / 240, pts = [{ x: from, v }];
  for (let i = 1; i <= 360; i++) {
    sp += (-k * x - c * sp) * dt; x += sp * dt;
    if (i % 4) continue;
    if (Math.abs(x) < .3 && Math.abs(sp) < 12) break;
    pts.push({ x: to + x, v: sp / 1000 });
  }
  pts.push({ x: to, v: 0 });
  return pts;
}
function springTo(el, from, to, v, { k = 300, c = 31, tf, done } = {}) {
  springStop(el);
  el.style.transform = tf(to);
  if (RM.matches || !el.animate || Math.abs(from - to) < .5) { if (done) done(); return; }
  const pts = springPath(from, to, v || 0, k, c);
  const a = el.animate(pts.map(p => ({ transform: tf(p.x) })), { duration: (pts.length - 1) * 1000 / 60, easing: 'linear' });
  const me = el._sp = { a, pts };
  a.onfinish = () => { if (el._sp === me) { el._sp = null; if (done) done(); } };
}
function springStop(el) {
  const sp = el._sp; if (!sp) return null;
  el._sp = null;
  const f = Math.max(0, Math.min(sp.pts.length - 1, (sp.a.currentTime || 0) * .06)), i = Math.floor(f), p = sp.pts[i], q = sp.pts[Math.min(i + 1, sp.pts.length - 1)];
  sp.a.cancel();
  return { x: p.x + (q.x - p.x) * (f - i), v: p.v };
}
// 手指速度取最近 80 毫秒的平均值；停住再松手时速度为 0。
// 时间用 event.timeStamp（手指动的时刻）。用处理到事件的时刻，页面一卡速度就会算成 0，甩了也没反应。
function tracker() {
  let q = [];
  return { add(p, t) { q.push([t, p]); while (q.length > 2 && t - q[0][0] > 80) q.shift(); },
    v(t) { const a = q[0], b = q[q.length - 1]; return !a || t - b[0] > 90 || b[0] - a[0] < 4 ? 0 : (b[1] - a[1]) / (b[0] - a[0]); } };
}
// 超出边界后越拉越沉。
const rubber = (d, dim = 260) => d * .55 * dim / (dim + .55 * d);

/* 按压反馈：iPhone 上 :active 时有时无，改由脚本加 .down。
   列表里的行稍等一下再亮，滑动时不会一路闪；点得再快也至少亮 90 毫秒。 */
(() => {
  const ALL = '.press,.tb,.tab,.card,.step,.fab,.chip,.dchip,.mchip,.pin,.res,.warn-item,.sa,.switch,.leg-add,.plan-main,.grip,.menu button,.toast button,.seg,.warns-head,summary';
  const LAZY = '.card,.res,.warn-item,.plan-main,.dchip,.mchip,.leg-add,.warns-head,summary';
  let d = null;
  const on = x => { if (!x.on) { x.on = true; x.t0 = performance.now(); x.el.classList.add('down'); } };
  const off = tapped => {
    if (!d) return;
    const x = d; d = null; clearTimeout(x.t);
    if (tapped) on(x);
    if (x.on) setTimeout(() => x.el.classList.remove('down'), tapped ? Math.max(0, 90 - (performance.now() - x.t0)) : 0);
  };
  document.addEventListener('pointerdown', e => {
    off(false);
    const el = e.button ? null : e.target.closest(ALL);
    if (!el || el.disabled) return;
    const x = d = { el, x: e.clientX, y: e.clientY, on: false };
    if (el.matches(LAZY) && e.pointerType !== 'mouse') x.t = setTimeout(() => on(x), 65); else on(x);
  }, { passive: true, capture: true });
  document.addEventListener('pointermove', e => { if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) off(false); }, { passive: true, capture: true });
  document.addEventListener('pointerup', () => off(true), { passive: true, capture: true });
  document.addEventListener('pointercancel', () => off(false), { passive: true, capture: true });
})();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
function h(tag, a, ...kids) {
  const el = document.createElement(tag);
  if (a) for (const k in a) {
    const v = a[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const p in v) p.startsWith('--') ? el.style.setProperty(p, v[p]) : (el.style[p] = v[p]); }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const IC = {
  share:'<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  more:'<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  close:'<path d="M6 6l12 12M18 6L6 18"/>', plus:'<path d="M12 5v14M5 12h14"/>', minus:'<path d="M5 12h14"/>',
  car:'<path d="M5 16l1.5-5.2A2 2 0 0 1 8.4 9.3h7.2a2 2 0 0 1 1.9 1.5L19 16"/><rect x="3.5" y="16" width="17" height="3.5" rx="1.2"/>',
  moon:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  alert:'<path d="M12 3.5l9 16H3z"/><path d="M12 10v4M12 17.2v.01"/>', check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  grip:'<circle cx="9" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
  up:'<path d="M12 19V5M6 11l6-6 6 6"/>', down:'<path d="M12 5v14M6 13l6 6 6-6"/>',
  skip:'<path d="M5 5l9 7-9 7z"/><path d="M18 5v14"/>', restore:'<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>',
  undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  list:'<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><path d="M6 8v8M11 6h9M11 18h9"/>',
  map:'<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  overview:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>', clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  spark:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', chev:'<path d="M9 6l6 6-6 6"/>', back:'<path d="M15 6l-6 6 6 6"/>',
  image:'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20 16l-5-5-8 8"/>',
  save:'<path d="M6 3.5h9.5L20 8v10.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z"/><path d="M8 3.5v5h7"/><path d="M8 20.5v-6h8v6"/>',
  reorder:'<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>', refresh:'<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>',
  pin:'<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  home:'<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/>',
  theme:'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor" stroke="none"/>'
};
const clean = k => k.flat().filter(x => x != null && x !== false);
const fill = (el, ...k) => el.replaceChildren(...clean(k));
const add = (el, ...k) => el.append(...clean(k));
function icon(n, s = 20) {
  const sp = document.createElement('span');
  sp.className = 'ic'; sp.setAttribute('aria-hidden', 'true');
  sp.innerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[n]}</svg>`;
  return sp;
}

/* ================= time (China time, minutes since epoch) & sun ================= */
const CN = 480;
const nowT = () => Math.floor(Date.now() / 60000) + CN;
const isoOf = t => new Date((t - CN) * 60000).toISOString();
const tOfIso = iso => Math.round(Date.parse(iso) / 60000) + CN;
const pad = n => String(n).padStart(2, '0');
const mod = t => ((t % 1440) + 1440) % 1440;
const hm = t => { const m = mod(Math.round(t)); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const dayOf = t => Math.floor(t / 1440);
const dayDate = d => new Date(d * 86400000);
const md = d => { const x = dayDate(d); return (x.getUTCMonth() + 1) + '/' + x.getUTCDate(); };
const wk = d => '周' + '日一二三四五六'[dayDate(d).getUTCDay()];
const ymd = d => { const x = dayDate(d); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
const dayFromYmd = s => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
const dur = min => { min = Math.round(min); const h = Math.floor(min / 60), m = min % 60; return h ? h + '小时' + (m ? m + '分' : '') : m + '分'; };
const durShort = min => { min = Math.round(min); const h = Math.floor(min / 60), m = min % 60; return h ? h + 'h' + (m ? pad(m) : '') : m + 'm'; };
const signDur = d => (d > 0 ? '+' : '−') + dur(Math.abs(d));
const fmtKm = km => Math.round(km).toLocaleString('en-US');
function sun(lon, lat, d) {
  const x = dayDate(d), R = Math.PI / 180;
  const doy = Math.round((x.getTime() - Date.UTC(x.getUTCFullYear(), 0, 0)) / 86400000);
  const B = 2 * Math.PI * (doy - 81) / 365;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const dec = -23.44 * Math.cos(2 * Math.PI * (doy + 10) / 365) * R;
  const la = lat * R;
  const cosH = (Math.sin(-0.833 * R) - Math.sin(la) * Math.sin(dec)) / (Math.cos(la) * Math.cos(dec));
  const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / R;
  const noon = 720 + (120 - lon) * 4 - eot;
  return { sr: Math.round(noon - H * 4), ss: Math.round(noon + H * 4) };
}
const PH = { night:['夜间','#2B3766'], dawn:['清晨','#E0956A'], morning:['上午','#86B8E6'], noon:['正午','#3F8AD8'], afternoon:['下午','#DDB45E'], golden:['黄金时刻','#E07A3F'], blue:['蓝调时刻','#5866B0'] };
function phase(t, s) {
  const m = mod(t); let k;
  if (m < s.sr - 40 || m > s.ss + 40) k = 'night';
  else if (m < s.sr + 30) k = 'dawn';
  else if (m >= s.ss + 10) k = 'blue';
  else if (m >= s.ss - 60) k = 'golden';
  else if (m < 660) k = 'morning';
  else if (m < 870) k = 'noon';
  else k = 'afternoon';
  return { key: k, label: PH[k][0], color: PH[k][1] };
}
function skyGradient(s) {
  const p = m => (Math.max(0, Math.min(1440, m)) / 14.4).toFixed(2) + '%';
  const c = k => PH[k][1];
  return `linear-gradient(90deg, ${c('night')} 0%, ${c('night')} ${p(s.sr - 50)}, ${c('dawn')} ${p(s.sr)}, ${c('morning')} ${p(s.sr + 70)}, ${c('noon')} ${p(780)}, ${c('afternoon')} ${p(s.ss - 100)}, ${c('golden')} ${p(s.ss - 20)}, ${c('blue')} ${p(s.ss + 25)}, ${c('night')} ${p(s.ss + 60)}, ${c('night')} 100%)`;
}
function hav(a, b) {
  const R = Math.PI / 180, dLat = (b.lat - a.lat) * R, dLon = (b.lon - a.lon) * R;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
const samePlace = (a, b) => (a.poiId && a.poiId === b.poiId) || hav(a, b) < 0.05;
const shortName = p => p.name.replace(/(市|县|区)$/, '');

/* ================= storage ================= */
const KEY = 'roadbook.next.v1', RKEY = 'roadbook.next.routes.v1', RECENT = 'roadbook.next.recent';
const store = {
  get(k, fb) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? fb : v; } catch (e) { return fb; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
const validPoi = p => p && typeof p.name === 'string' && Number.isFinite(+p.lon) && Number.isFinite(+p.lat);
function cleanTrip(s) {
  if (!s || s.v !== 1 || !Array.isArray(s.stops) || !Number.isFinite(s.departAt)) return null;
  s.stops = s.stops.filter(x => x && x.id && validPoi(x.poi));
  return s;
}
function poiFromLegacy(l) { return { poiId: String(l.poiId || ''), name: String(l.name || '未命名地点'), address: String(l.address || ''), lon: Number(l.longitude), lat: Number(l.latitude) }; }
function migrateLegacy() {
  // 旧版草稿（同一浏览器）自动带过来；旧版数据本身不改动。
  try {
    const o = JSON.parse(localStorage.getItem('drive-timeline-trip-v1'));
    const ok = l => l && Number.isFinite(Number(l.latitude)) && Number.isFinite(Number(l.longitude));
    if (!o || !o.initialDepartureTime || !ok(o.startLocation)) return null;
    const stops = [{ id: 'origin', poi: poiFromLegacy(o.startLocation) }];
    (o.destinations || []).forEach(d => {
      if (!ok(d.location)) return;
      const until = d.stayMode === 'until' && /^\d\d:00$/.test(d.untilTime || '');
      const min = (d.selectedStayButtons || []).map(Number).map(v => ({ 1: 60, 2: 120, 8: 480, 10: 600 }[v] || v)).filter(Number.isFinite).reduce((a, b) => a + b, 0);
      stops.push({ id: String(d.id || uid()), poi: poiFromLegacy(d.location), mode: until ? 'until' : 'dur', min: until ? 60 : Math.min(720, min), at: until ? Number(d.untilTime.slice(0, 2)) * 60 : 480, lodging: !!d.lodgingPlanned, skipped: !!d.isSkipped });
    });
    const t = tOfIso(o.initialDepartureTime);
    if (!Number.isFinite(t)) return null;
    return { v: 1, name: '', departAt: t, stops, migrated: true };
  } catch (e) { return null; }
}
const tomorrow8 = () => (dayOf(nowT()) + 1) * 1440 + 480;
const emptyTrip = () => ({ v: 1, name: '', departAt: tomorrow8(), stops: [] });
let PREVIEW = null;
let S = cleanTrip(store.get(KEY, null)) || migrateLegacy() || emptyTrip();
const migratedNotice = !!S.migrated; delete S.migrated;
function save() { if (!PREVIEW) store.set(KEY, S); }
const UI = { sel: null, tab: 'trip', mapDay: null, spyDay: null };
const undoStack = [];
let coKey = null, coT = 0;
let P = [], SUM = null;

function mutate(fn, co) {
  const now = Date.now();
  if (!(co && co === coKey && now - coT < 1200)) { undoStack.push(JSON.stringify(S)); if (undoStack.length > 60) undoStack.shift(); }
  coKey = co || null; coT = now;
  const before = SUM && SUM.complete ? SUM.end : null;
  fn();
  save();
  renderAll();
  return before != null && SUM.complete ? SUM.end - before : null;
}
function undo() {
  if (ED) ED.ruler.flush();
  const s = undoStack.pop();
  if (!s) return;
  S = JSON.parse(s); coKey = null;
  if (UI.sel && !S.stops.some(x => x.id === UI.sel)) { UI.sel = null; if (sheetMode === 'stop') closeSheet(); }
  save(); renderAll(); buzz(6);
  toast('已撤销');
}

/* ================= routes (AMap via Worker) ================= */
const ROUTES = new Map(Object.entries(store.get(RKEY, {})));   // key -> { km, min, poly, at }
const RSTATE = new Map();                                       // key -> { state: 'loading' | 'error', err }
let inflight = null;
const ptKey = p => `${p.poiId || ''}@${(+p.lon).toFixed(5)},${(+p.lat).toFixed(5)}`;
// 与 Worker 一致：出发时间在“现在 -6h ~ +3h”内用实时路况，否则用高速优先的基础时长。
const strategyFor = t => { const n = nowT(); return t >= n - 360 && t <= n + 180 ? 'traffic' : 'highway'; };
const legKey = (a, b, t) => `${strategyFor(t)}|${ptKey(a)}>${ptKey(b)}`;
function simplify(poly) {
  const pts = poly.map(p => [Number(p[0]), Number(p[1])]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const step = Math.max(1, Math.ceil(pts.length / 240));
  const out = pts.filter((_, i) => i % step === 0);
  if (pts.length && out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
}
function persistRoutes() {
  const entries = Array.from(ROUTES.entries()).filter(([, v]) => !v.seeded).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 240);
  if (!store.set(RKEY, Object.fromEntries(entries))) store.set(RKEY, Object.fromEntries(entries.slice(0, 60).map(([k, v]) => [k, Object.assign({}, v, { poly: [] })])));
}
function ensureRoutes() {
  const need = P.find(r => r.unknown && (r.legState === 'queued' || r.legState === 'loading'));
  if (inflight) {
    if (need && need.legKey === inflight.key) { need.legState = 'loading'; return; }
    inflight.ctrl.abort(); RSTATE.delete(inflight.key); inflight = null;
  }
  if (!need || need.legState !== 'queued' && need.legState !== 'loading') return;
  const key = need.legKey, ctrl = new AbortController();
  inflight = { key, ctrl };
  RSTATE.set(key, { state: 'loading' }); need.legState = 'loading';
  API.route(need.from.s.poi, need.s.poi, isoOf(need.legT), ctrl.signal).then(leg => {
    ROUTES.set(key, { km: Math.round(leg.km * 10) / 10, min: leg.min, poly: simplify(leg.poly), at: Date.now() });
    RSTATE.delete(key); persistRoutes();
  }).catch(e => {
    if (ctrl.signal.aborted) { RSTATE.delete(key); return; }
    RSTATE.set(key, { state: 'error', err: e.message || '导航获取失败' });
  }).finally(() => {
    if (inflight && inflight.key === key) inflight = null;
    if (!ctrl.signal.aborted) renderAll();
  });
}
function retryLeg(key) { RSTATE.delete(key); buzz(5); renderAll(); }
function refetchAll() {
  P.forEach(r => { if (r.legKey) { ROUTES.delete(r.legKey); RSTATE.delete(r.legKey); } });
  persistRoutes(); renderAll(); toast('正在重新获取高德导航');
}

/* ================= planning ================= */
function plan() {
  const out = [];
  if (!S.stops.length) return out;
  const lastActive = (() => { for (let i = S.stops.length - 1; i > 0; i--) if (!S.stops[i].skipped) return i; return 0; })();
  let prev = null, broken = false;
  S.stops.forEach((s, i) => {
    const r = { s, i, id: s.id };
    if (i === 0) {
      r.dep = S.departAt; r.arr = null; r.day = dayOf(r.dep);
      r.sun = sun(s.poi.lon, s.poi.lat, r.day); r.ph = phase(r.dep, r.sun);
      prev = r; out.push(r); return;
    }
    const prevDay = prev.dep != null ? dayOf(prev.dep) : prev.day;
    if (s.skipped) { r.skipped = true; r.day = prevDay; out.push(r); return; }
    r.last = i === lastActive; r.from = prev;
    if (broken) { r.unknown = true; r.legState = 'waiting'; r.day = prevDay; prev = r; out.push(r); return; }
    r.legT = prev.dep; r.legKey = legKey(prev.s.poi, s.poi, prev.dep);
    const leg = samePlace(prev.s.poi, s.poi) ? { km: 0, min: 0, poly: [] } : ROUTES.get(r.legKey);
    if (!leg) {
      const st = RSTATE.get(r.legKey);
      r.unknown = true; r.legState = st ? st.state : 'queued'; r.legErr = st && st.err; r.day = prevDay;
      broken = true; prev = r; out.push(r); return;
    }
    r.km = leg.km; r.drive = leg.min; r.poly = leg.poly;
    r.arr = prev.dep + leg.min; r.day = dayOf(r.arr);
    r.sun = sun(s.poi.lon, s.poi.lat, r.day);
    if (r.last) r.dep = null;
    else if (s.mode === 'until') r.dep = (r.day + 1) * 1440 + (s.at ?? 480);
    else r.dep = r.arr + (s.min || 0);
    r.overnight = r.dep != null && dayOf(r.dep) > r.day;
    const d0 = r.day * 1440;
    r.dark = Math.max(0, r.arr - Math.max(prev.dep, d0 + r.sun.ss)) + Math.max(0, Math.min(r.arr, d0 + r.sun.sr) - Math.max(prev.dep, d0));
    if (r.dark < 15) r.dark = 0;
    r.ph = phase(r.arr, r.sun);
    prev = r; out.push(r);
  });
  return out;
}
/* 提醒分两级：act 需要你处理（用橙色、放在行程页），note 只是知道一下（收在总览里）。 */
const DARK_ACT = 60, DAY_LONG = 480, CLIMB_ACT = 1500;
function summarize(P) {
  const ds = {}, found = [];
  const warn = (act, key, day, text) => found.push({ act, key, day, text });
  if (!P.length) return { km: 0, drive: 0, legs: 0, total: 0, ds, warns: [], acts: [], notes: [], end: null, d0: dayOf(S.departAt), days: 0, complete: false, empty: true };
  let km = 0, drive = 0, legs = 0, total = 0, lastK = P[0], complete = true, failed = 0;
  P.forEach((r, i) => {
    if (!i || r.skipped) return;
    total++;
    if (r.unknown) { complete = false; if (r.legState === 'error') failed++; return; }
    lastK = r; km += r.km; drive += r.drive; legs++;
    const s = ds[r.day] || (ds[r.day] = { drive: 0, km: 0 });
    s.drive += r.drive; s.km += r.km;
  });
  const d0 = P[0].day;
  P.forEach(r => { if (r.legState === 'error') warn(true, 'leg:' + r.id, r.day, `前往${r.s.poi.name}的导航失败`); });
  Object.keys(ds).forEach(d => { if (ds[d].drive > DAY_LONG) warn(true, 'day:' + d, +d, `第${d - d0 + 1}天要开 ${dur(ds[d].drive)}，偏长`); });
  P.forEach((r, i) => {
    if (!i || r.skipped || r.unknown) return;
    if (r.dark > 0) warn(r.dark >= DARK_ACT, 'leg:' + r.id, r.day, `去${r.s.poi.name}，天黑驾驶 ${dur(r.dark)}`);
    if (r.overnight && !r.s.lodging) warn(true, 'stop:' + r.id, r.day, `${r.s.poi.name}过夜，未订住宿`);
    const e1 = elevOf(r.s.poi), e0 = elevOf(r.from.s.poi);
    if (e1 != null && e0 != null && e1 >= 3000 && e1 - e0 >= 800) warn(e1 - e0 >= CLIMB_ACT, 'stop:' + r.id, r.day, `${r.s.poi.name}海拔 ${fmtKm(e1)}\u00a0m，比上一站高 ${fmtKm(e1 - e0)}\u00a0m`);
  });
  const end = lastK === P[0] ? P[0].dep : lastK.arr;
  const acts = found.filter(x => x.act), notes = found.filter(x => !x.act);
  return { km, drive, legs, total, ds, warns: [...acts, ...notes], acts, notes, end, d0, days: dayOf(end) - d0 + 1, complete: complete && total > 0, failed, empty: false };
}
function buildRows(P) {
  const rows = [];
  if (!P.length) return rows;
  let cur = null;
  const ensure = d => { if (cur !== d) { cur = d; rows.push({ type: 'day', key: 'day:' + d, d }); } };
  const o = P[0];
  ensure(o.day);
  rows.push({ type: 'dep', key: 'dep:' + o.id, t: o.dep, name: o.s.poi.name, poi: o.s.poi, origin: true, day: o.day });
  let prevA = o;
  for (let i = 1; i < P.length; i++) {
    const r = P[i];
    if (r.skipped) { ensure(r.day); rows.push({ type: 'stop', key: 'stop:' + r.id, r, day: r.day }); continue; }
    if (prevA !== o && prevA.overnight) {
      const dd = dayOf(prevA.dep); ensure(dd);
      rows.push({ type: 'dep', key: 'dep:' + prevA.id, t: prevA.dep, name: prevA.s.poi.name, poi: prevA.s.poi, day: dd });
    }
    ensure(r.day);
    rows.push({ type: 'leg', key: 'leg:' + r.id, r, day: r.day });
    rows.push({ type: 'stop', key: 'stop:' + r.id, r, day: r.day });
    prevA = r;
  }
  return rows;
}
const findR = id => P.find(r => r.id === id);
const stopIndex = id => S.stops.findIndex(s => s.id === id);
const tripName = () => S.name || (S.stops.length ? `从${shortName(S.stops[0].poi)}出发` : '新行程');

/* ================= sky & glass ================= */
const app = $('#app');
// 天色跟着正在看的站点走；同一组颜色也用在站点编辑里的日照卡片。
// 颜色变量不继承，只写到真正用它的几个元素上；否则每帧都要重算整条时间轴。
const SKY = $$('[data-sky]');
function setSky(key) { if (key && SKY[0].dataset.ph !== key) SKY.forEach(n => { n.dataset.ph = key; }); }
// 分段条里的选中块：量出当前项的位置，滑过去。
function slideTo(box, on) {
  let s = box.querySelector('.slide');
  const fresh = !s;
  if (fresh) { s = h('span', { class: 'slide', 'aria-hidden': 'true' }); box.prepend(s); }
  s.hidden = !on;
  if (!on || !on.offsetWidth) return;
  if (fresh) s.style.transition = 'none';
  s.style.width = on.offsetWidth + 'px'; s.style.transform = `translateX(${on.offsetLeft}px)`;
  if (fresh) { void s.offsetWidth; s.style.transition = ''; }
}
function centerIn(box, on) { if (on) box.scrollTo({ left: on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2, behavior: RM.matches ? 'auto' : 'smooth' }); }
// 按下时，玻璃从手指的位置亮起。
document.addEventListener('pointerdown', e => {
  const g = e.target.closest('.glass'); if (!g) return;
  const r = g.getBoundingClientRect();
  g.style.setProperty('--mx', (e.clientX - r.left) + 'px'); g.style.setProperty('--my', (e.clientY - r.top) + 'px');
  g.classList.add('lit');
  const off = () => { g.classList.remove('lit'); removeEventListener('pointerup', off); removeEventListener('pointercancel', off); };
  addEventListener('pointerup', off); addEventListener('pointercancel', off);
}, { passive: true });

/* 边缘折射：按元素尺寸生成位移贴图，让玻璃边缘把背后的内容“弯”进来。
   只有桌面 Chromium 能在 backdrop-filter 里用 SVG 滤镜；Safari 会接受语法但什么都不画，
   所以按浏览器品牌判断，其余浏览器保留样式表里的模糊 + 高光。 */
const LENS = !!(navigator.userAgentData && navigator.userAgentData.brands.some(b => b.brand === 'Chromium'))
  && matchMedia('(hover:hover) and (pointer:fine)').matches
  && !matchMedia('(prefers-reduced-transparency:reduce),(prefers-contrast:more)').matches;
let lensDefs = null, lensN = 0;
function lens(el, { blur = 5, sat = 1.7, bezel = 16, power = 46 } = {}) {
  if (!LENS || !el) return;
  if (!lensDefs) { document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs></defs></svg>'); lensDefs = document.body.lastElementChild.firstElementChild; }
  const id = 'lens' + (++lensN); let sig = '', t = null;
  const build = () => {
    const W = el.offsetWidth, H = el.offsetHeight, now = W + 'x' + H;
    if (!W || !H || now === sig) return;
    sig = now;
    const k = W * H > 120000 ? .5 : 1, w = Math.max(2, Math.round(W * k)), ht = Math.max(2, Math.round(H * k));
    const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, W / 2, H / 2) * k, bz = Math.min(bezel * k, w / 2, ht / 2);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = ht;
    const cx = cv.getContext('2d'), im = cx.createImageData(w, ht), px = im.data;
    for (let y = 0, o = 0; y < ht; y++) for (let x = 0; x < w; x++, o += 4) {
      // 圆角矩形到边缘的距离与外法线
      const ax = x + .5 - w / 2, ay = y + .5 - ht / 2, qx = Math.abs(ax) - (w / 2 - r), qy = Math.abs(ay) - (ht / 2 - r);
      let d, nx = 0, ny = 0;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; d = r - l; nx = qx / l; ny = qy / l; }
      else if (qx > qy) { d = r - qx; nx = 1; } else { d = r - qy; ny = 1; }
      const u = Math.max(0, Math.min(1, 1 - d / bz)), m = u * u * u;
      px[o] = 128 - Math.sign(ax) * nx * m * 127; px[o + 1] = 128 - Math.sign(ay) * ny * m * 127; px[o + 2] = 128; px[o + 3] = 255;
    }
    cx.putImageData(im, 0, 0);
    const old = document.getElementById(id); if (old) old.remove();
    lensDefs.insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="${W}" height="${H}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="${cv.toDataURL()}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${power}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
    el.style.backdropFilter = `blur(${blur}px) url(#${id}) saturate(${sat})`;
  };
  new ResizeObserver(() => { clearTimeout(t); t = setTimeout(build, 120); }).observe(el);
}

/* ================= header ================= */
function roll(el, text, dir = 1) {
  if (el.textContent === text) return;
  el.textContent = text;
  anim(el, [{ transform: `translateY(${dir * 50}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function renderHeader() {
  $('#tripName').textContent = $('#pillName').textContent = tripName();
  const d = dayOf(S.departAt);
  $('#departChip').setAttribute('aria-label', `出发时间 ${md(d)} ${hm(S.departAt)}，点击修改`);
  roll($('#stDep'), `${md(d)} ${hm(S.departAt)}`);
  const ok = !SUM.empty && SUM.complete, end = $('#stEnd');
  end.classList.toggle('muted', !ok); $('#endWord').hidden = !ok;
  roll(end, ok ? `${md(dayOf(SUM.end))} ${hm(SUM.end)}` : SUM.failed ? '导航失败' : SUM.legs ? `导航中 ${SUM.legs}/${SUM.total}` : SUM.total ? '导航中…' : '—');
  roll($('#stSum'), SUM.empty || !SUM.legs ? '' : `${SUM.days}天 · ${fmtKm(SUM.km)} km · 驾驶 ${dur(SUM.drive)}`);
  $('#sumLine').textContent = SUM.empty ? '还没有出发地' : !SUM.legs ? (SUM.failed ? '导航失败' : SUM.total ? '导航中…' : '还没有目的地')
    : `${SUM.days}天 · ${fmtKm(SUM.km)} km · ` + (SUM.complete ? durShort(SUM.drive) : SUM.failed ? '导航失败' : `导航中 ${SUM.legs}/${SUM.total}`);
  $('#undoBtn').disabled = !undoStack.length; app.classList.toggle('can-undo', !!undoStack.length);
  renderDayChips();
}
function renderDayChips() {
  const c = $('#dayChips'), d0 = SUM.d0, btns = [];
  c.hidden = SUM.empty || !SUM.legs;
  if (c.hidden) { fill(c); return; }
  if (UI.spyDay == null || UI.spyDay < d0 || UI.spyDay > d0 + SUM.days - 1) UI.spyDay = d0;
  for (let d = d0; d < d0 + SUM.days; d++) {
    const st = SUM.ds[d] || { drive: 0 };
    const todo = SUM.acts.filter(x => x.day === d).length;
    btns.push(h('button', { class: 'dchip press' + (todo ? ' todo' : '') + (d === UI.spyDay ? ' on' : ''), type: 'button', 'data-day': d, 'aria-label': `第${d - d0 + 1}天 ${md(d)}，驾驶${dur(st.drive)}` + (todo ? `，${todo} 件事要处理` : ''), onclick: () => scrollToDay(d) },
      h('b', {}, `第${d - d0 + 1}天`)));
  }
  // 选中块保留在原处，重画按钮时不会跳动。
  fill(c, c.querySelector('.slide'), ...btns);
  slideTo(c, c.querySelector('.dchip.on'));
}

/* ================= warnings ================= */
function renderWarnings() {
  const w = $('#warns'), n = SUM.acts.length;
  w.hidden = !n;
  if (!n) return;
  $('#warnsToggle').replaceChildren(icon('alert', 18), h('span', {}, `${n} 件事要处理`), icon('chev', 16));
  $('#warnsItems').replaceChildren(...SUM.acts.map(x => h('button', { class: 'warn-item', type: 'button', onclick: () => jumpTo(x.key) }, h('span', {}, x.text), icon('chev', 14))));
}
$('#warnsToggle').addEventListener('click', () => {
  const w = $('#warns'), open = w.dataset.open !== 'true';
  w.dataset.open = String(open); $('#warnsToggle').setAttribute('aria-expanded', String(open));
});

/* ================= timeline ================= */
const tl = $('#tl');
let firstRender = true, rippleK = 0;
function createRow(d) {
  let n;
  if (d.type === 'day') {
    n = h('div', { class: 'row-day' }, h('div', { class: 'day-l' }, h('h3', {}), h('span', { class: 'day-date' })), h('p', { class: 'day-sub' }));
  } else if (d.type === 'leg') {
    // 整行都能点：在这一段中间插入地点
    const id = d.r.id;
    n = h('div', { class: 'row row-leg' }, h('div', { class: 'leg-body' },
      h('button', { class: 'leg-add', type: 'button', 'aria-label': '在这里插入地点', title: '在这里插入地点', onclick: () => openSheet('add', { at: stopIndex(id) }) }, icon('plus', 16)),
      h('span', { class: 'leg-state' }),
      h('button', { class: 'leg-retry press', type: 'button', onclick: () => { const r = findR(id); if (r && r.legKey) retryLeg(r.legKey); } }, '重试')));
  } else {
    const id = d.r.id;
    const skipB = h('button', { class: 'sa sa-skip', type: 'button', onclick: () => { closeSwipe(); toggleSkip(id); } }, icon('skip', 18), h('span', {}, '跳过'));
    const delB = h('button', { class: 'sa sa-del', type: 'button', onclick: () => { closeSwipe(); removeStop(id); } }, icon('trash', 18), '删除');
    const acts = h('div', { class: 'swipe-acts', inert: true }, skipB, delB);
    const card = h('button', { class: 'card', type: 'button' },
      h('span', { class: 'tcol' }, h('span', { class: 'time' }), h('span', { class: 'till' }), h('span', { class: 'delta', hidden: true })),
      h('span', { class: 'dot' }),
      h('span', { class: 'what' }, h('span', { class: 'name' }), h('span', { class: 'sub' })));
    const sw = h('div', { class: 'swipe' }, acts, card);
    n = h('div', { class: 'row row-stop' }, sw);
    bindSwipe(sw, card, id);
  }
  n.dataset.key = d.key;
  return n;
}
function legStateNode(r) {
  if (r.legState === 'loading') return [h('i', { class: 'spin', 'aria-hidden': 'true' }), '正在获取高德导航…'];
  if (r.legState === 'error') return [icon('alert', 16), h('span', { class: 'leg-err' }, r.legErr || '导航获取失败')];
  if (r.legState === 'waiting') return ['等待导航'];
  if (r.legState === 'queued') return [h('i', { class: 'spin', 'aria-hidden': 'true' }), '等待导航'];
  return [`车程 ${dur(r.drive)}`, r.dark >= DARK_ACT ? h('span', { class: 'todo-t' }, `天黑开 ${dur(r.dark)}`) : ''];
}
function updateRow(n, d, isNew) {
  if (d.day != null) n.dataset.day = d.day;
  if (d.type === 'day') {
    const st = SUM.ds[d.d] || { drive: 0, km: 0 };
    n.dataset.day = d.d;
    n.querySelector('h3').textContent = `第${d.d - SUM.d0 + 1}天`;
    n.querySelector('.day-date').textContent = `${md(d.d)} ${wk(d.d)}`;
    fill(n.querySelector('.day-sub'), d.dep ? `${hm(d.dep.t)} 从${d.dep.name}出发` : null, d.dep && st.drive ? ' · ' : null,
      st.drive ? h('span', { class: st.drive > DAY_LONG ? 'todo-t' : null }, `驾驶 ${dur(st.drive)}` + (st.drive > DAY_LONG ? '，偏长' : '')) : null);
  } else if (d.type === 'leg') {
    const r = d.r, sig = [r.legState, r.legErr, r.km, r.drive, r.dark].join('|');
    if (n._sig !== sig) { n._sig = sig; n.querySelector('.leg-state').replaceChildren(...legStateNode(r)); }
    n.querySelector('.leg-retry').hidden = r.legState !== 'error';
  } else {
    const r = d.r, s = r.s, idx = stopIndex(r.id), known = !r.skipped && !r.unknown;
    n.classList.toggle('skipped', !!r.skipped);
    n.classList.toggle('unknown', !!r.unknown);
    n.classList.toggle('is-sel', UI.sel === r.id);
    n.classList.toggle('fin', !!r.last);
    const tEl = n.querySelector('.time');
    const newArr = known ? r.arr : null;
    if (!isNew && !firstRender && n._arr != null && newArr != null && n._arr !== newArr) showDelta(n, newArr - n._arr, rippleK++);
    n._arr = newArr;
    tEl.textContent = known ? hm(r.arr) : '—';
    n.querySelector('.name').textContent = s.poi.name;
    n.querySelector('.dot').style.setProperty('--c', known ? r.ph.color : 'transparent');
    // 左列上面是到达时间，下面是离开时间；其余细节都在点开后的编辑页里。
    n.querySelector('.till').textContent = known && !r.last && !r.overnight && s.min ? `${hm(r.dep)} 走` : '';
    const night = known ? r.overnight : s.mode === 'until';
    fill(n.querySelector('.sub'), r.skipped ? '已跳过' : r.last ? '终点' : night ? (s.lodging ? '过夜 · 已订住宿' : ['过夜', h('span', { class: 'todo-t' }, '未订住宿')]) : s.min ? `停留 ${dur(s.min)}` : '不停留');
    n.querySelector('.card').setAttribute('aria-label', `${pad(idx + 1)} ${s.poi.name}，${r.skipped ? '已跳过' : known ? hm(r.arr) + ' 到达，' + n.querySelector('.sub').textContent : '等待导航'}`);
    const sk = n.querySelector('.sa-skip');
    sk.replaceChildren(icon(r.skipped ? 'restore' : 'skip', 18), h('span', {}, r.skipped ? '恢复' : '跳过'));
  }
}
function showDelta(n, dm, k) {
  const el = n.querySelector('.delta'), tm = n.querySelector('.time');
  el.textContent = signDur(dm); el.classList.toggle('neg', dm < 0); el.hidden = false;
  clearTimeout(n._dt);
  tm.classList.remove('flash'); void tm.offsetWidth;
  tm.style.animationDelay = Math.min(k * 30, 400) + 'ms'; tm.classList.add('flash');
  anim(el, [{ opacity: 0, transform: 'translateY(4px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: Math.min(k * 30, 400), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
  n._dt = setTimeout(() => {
    const a = anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
    const fin = () => { el.hidden = true; };
    if (a) a.onfinish = fin; else fin();
  }, 2400);
}
function renderTimeline() {
  // 出发信息并进当天标题；同一天的车程和站点连成一块面板。
  const rows = [];
  for (const d of buildRows(P)) {
    if (d.type === 'dep') { rows[rows.length - 1].dep = d; continue; }
    if (d.type !== 'day' && rows[rows.length - 1].type === 'day') d.g1 = true;
    if (d.type === 'day' && rows.length) rows[rows.length - 1].g2 = true;
    rows.push(d);
  }
  if (rows.length) rows[rows.length - 1].g2 = true;
  const visible = tl.offsetParent !== null && !firstRender && !RM.matches;
  const prev = new Map(), pos = new Map();
  for (const n of Array.from(tl.children)) if (n.dataset.key) { prev.set(n.dataset.key, n); if (visible) pos.set(n.dataset.key, n.getBoundingClientRect().top); }
  const tlTop = visible ? tl.getBoundingClientRect().top : 0;
  rippleK = 0;
  const order = [], used = new Set();
  for (const d of rows) {
    let n = prev.get(d.key); const isNew = !n;
    if (isNew) n = createRow(d);
    updateRow(n, d, isNew);
    n.classList.toggle('g1', !!d.g1); n.classList.toggle('g2', !!d.g2);
    used.add(d.key); order.push([n, isNew]);
  }
  const ghosts = [];
  for (const [k, n] of prev) {
    if (used.has(k)) continue;
    if (visible) { const top = pos.get(k) - tlTop; n.removeAttribute('data-key'); n.remove(); Object.assign(n.style, { position: 'absolute', left: '0', right: '0', top: top + 'px', pointerEvents: 'none', zIndex: '0' }); ghosts.push(n); }
    else n.remove();
  }
  order.forEach(([n], i) => { if (tl.children[i] !== n) tl.insertBefore(n, tl.children[i] || null); });
  ghosts.forEach(g => { tl.append(g); const a = anim(g, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 220, easing: 'ease-out' }); if (a) a.onfinish = () => g.remove(); else g.remove(); });
  if (visible) {
    for (const [n, isNew] of order) {
      if (isNew) { anim(n, [{ opacity: 0, transform: 'translateY(-8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 80, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); continue; }
      const dy = pos.get(n.dataset.key) - n.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) anim(n, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.32,.72,0,1)' });
    }
  }
  const empty = !S.stops.length;
  $('#welcome').hidden = !empty;
  $('#hero').hidden = empty;
  $('#tlTools').hidden = empty;
  $('#reorderBtn').hidden = S.stops.length < 3;
  if (empty) paintArc();
  $('#foot').hidden = empty;
  firstRender = false;
}
function renderSelection() {
  $$('.row-stop', tl).forEach(n => n.classList.toggle('is-sel', n.dataset.key === 'stop:' + UI.sel));
  if (mapMode === 'amap') renderAmap(false);
  else {
    $$('#pins .pin').forEach(p => p.classList.toggle('on', p.dataset.id === UI.sel));
    $$('#mapSvg .leg-l').forEach(p => p.classList.toggle('hot', p.dataset.id === UI.sel));
  }
}

/* 空行程的插画：太阳从日出走到日落，圆点落在现在的时刻 */
function paintArc() {
  const now = mod(nowT()), sr = 390, ss = 1140, k = Math.max(0, Math.min(1, (now - sr) / (ss - sr)));
  const at = t => [20 + 300 * t, 140 - Math.sin(Math.PI * t) * 112], pt = t => at(t).map(v => v.toFixed(1)).join(' ');
  const path = (a, b) => 'M' + Array.from({ length: 41 }, (_, i) => pt(a + (b - a) * i / 40)).join('L');
  const [x, y] = at(k), day = now > sr && now < ss;
  $('#arc').innerHTML = `<defs><linearGradient id="arcG" gradientUnits="userSpaceOnUse" x1="20" x2="320" y1="0" y2="0"><stop offset="0" stop-color="${PH.dawn[1]}"/><stop offset=".3" stop-color="${PH.morning[1]}"/><stop offset=".5" stop-color="${PH.noon[1]}"/><stop offset=".76" stop-color="${PH.afternoon[1]}"/><stop offset="1" stop-color="${PH.golden[1]}"/></linearGradient></defs>`
    + `<path class="hz" d="M0 140H340"/><path class="ds" d="${path(0, 1)}"/><path class="tr" stroke="url(#arcG)" d="${path(0, day ? Math.max(.01, k) : 1)}"/>`
    + (day ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="24" fill="#FFB43C" opacity=".28"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" fill="#FFB43C" stroke="#fff" stroke-width="3"/>` : '')
    + '<text x="20" y="162">清晨到</text><text x="170" y="162" text-anchor="middle">正午到</text><text x="320" y="162" text-anchor="end">日落前到</text>';
  setSky(phase(nowT(), { sr, ss }).key);
}

/* swipe-to-reveal on stop cards */
const ACT_W = 148;
let openSwipe = null;
const swipeTf = x => x ? `translateX(${x}px)` : 'none';
function setSwipe(sw, open, from, v) {
  const card = sw.querySelector('.card'), acts = sw.querySelector('.swipe-acts');
  const cur = from == null ? springStop(card) || { x: sw.classList.contains('open') ? -ACT_W : 0, v: 0 } : { x: from, v };
  sw.classList.remove('drag');
  sw.classList.add('moving'); sw.classList.toggle('open', open);
  sw.style.setProperty('--reveal', open ? 1 : 0);
  springTo(card, cur.x, open ? -ACT_W : 0, cur.v, { k: 380, c: 32, tf: swipeTf, done: () => { if (!sw.classList.contains('open')) sw.classList.remove('moving'); } });
  acts.inert = !open;
  if (open) { if (openSwipe && openSwipe !== sw) setSwipe(openSwipe, false); openSwipe = sw; if (from == null || cur.x > -ACT_W) buzz(6); }
  else if (openSwipe === sw) openSwipe = null;
}
function closeSwipe() { if (openSwipe) setSwipe(openSwipe, false); }
function bindSwipe(sw, card, id) {
  let d = null, suppress = false;
  card.addEventListener('pointerdown', e => { if (!e.button) d = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false }; });
  card.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const mx = e.clientX - d.x, my = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(my) > 8 && Math.abs(my) >= Math.abs(mx)) { d = null; return; }
      if (Math.abs(mx) < 7 || Math.abs(mx) < Math.abs(my) * 1.2) return;
      // 从此刻的位置接手：卡片还在回弹时也能直接抓住，不会跳一下。
      const cur = springStop(card);
      d.on = true; d.x = e.clientX; d.base = cur ? cur.x : sw.classList.contains('open') ? -ACT_W : 0; d.tr = tracker();
      try { card.setPointerCapture(d.id); } catch (er) {}
      if (openSwipe && openSwipe !== sw) setSwipe(openSwipe, false);
      sw.classList.add('moving', 'drag');
    }
    let x = d.base + e.clientX - d.x;
    if (x > 0) x = rubber(x, 120);
    if (x < -ACT_W) x = -ACT_W - rubber(-ACT_W - x, 160);
    d.now = x; d.tr.add(e.clientX, e.timeStamp);
    card.style.transform = swipeTf(x);
    sw.style.setProperty('--reveal', Math.min(1, Math.max(0, -x / ACT_W)).toFixed(3));
  });
  const end = e => {
    const x = d; d = null;
    if (!x || !x.on) return;
    suppress = true; setTimeout(() => { suppress = false; }, 60);
    const v = x.tr.v(e.timeStamp), at = x.now ?? x.base;
    setSwipe(sw, at + v * 160 < -ACT_W / 2, at, v);
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
  card.addEventListener('click', e => {
    if (suppress) { e.preventDefault(); return; }
    if (sw.classList.contains('open')) { setSwipe(sw, false); return; }
    select(id);
  });
}
document.addEventListener('pointerdown', e => { if (openSwipe && !openSwipe.contains(e.target)) setSwipe(openSwipe, false); }, true);

/* ================= stop actions ================= */
function toggleSkip(id) {
  const s = S.stops.find(x => x.id === id); if (!s) return;
  mutate(() => { s.skipped = !s.skipped; });
  buzz(); toast(s.skipped ? `已跳过 ${s.poi.name}` : `已恢复 ${s.poi.name}`, true);
}
function removeStop(id) {
  const i = stopIndex(id); if (i <= 0) return;
  const name = S.stops[i].poi.name;
  if (UI.sel === id) { UI.sel = null; if (sheetMode === 'stop') closeSheet(); }
  mutate(() => { S.stops.splice(i, 1); });
  buzz([6, 40, 6]); toast(`已删除 ${name}`, true);
}
function moveStop(id, dir) {
  const i = stopIndex(id), j = i + dir;
  if (i <= 0 || j <= 0 || j >= S.stops.length) return false;
  mutate(() => { const a = S.stops; [a[i], a[j]] = [a[j], a[i]]; });
  buzz(5); return true;
}
function insertStop(p, at) {
  const id = uid();
  mutate(() => { S.stops.splice(at, 0, { id, poi: p, mode: 'dur', min: 60 }); });
  toast(`已添加 ${p.name}`, true);
  return id;
}
function select(id) {
  closeSwipe(); if (ED) ED.ruler.flush();
  UI.sel = id; buzz(5);
  renderSelection();
  if (WIDE.matches) renderInspector(true); else openSheet('stop');
}
function deselect() { if (ED) ED.ruler.flush(); UI.sel = null; renderSelection(); if (WIDE.matches) renderInspector(true); syncScroll(); }

/* ================= editor (sheet on phone, inspector on desktop) ================= */
let ED = null;
function holdRepeat(btn, fn) {
  let t = null, iv = null, n = 0;
  const stop = () => { clearTimeout(t); clearInterval(iv); t = iv = null; };
  btn.addEventListener('pointerdown', e => {
    if (e.button || btn.disabled) return;
    e.preventDefault(); fn(); n = 0;
    t = setTimeout(() => { iv = setInterval(() => { if (btn.disabled) return stop(); fn(); if (++n === 6) { clearInterval(iv); iv = setInterval(() => { if (btn.disabled) return stop(); fn(); }, 70); } }, 150); }, 380);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
  btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
  btn.addEventListener('click', e => e.preventDefault());
}
function actBtn(ic, label, fn, cls) { return h('button', { class: 'act press' + (cls ? ' ' + cls : ''), type: 'button', onclick: fn }, icon(ic, 18), h('span', { class: 'act-l' }, label)); }
/* 停留时长刻度尺：用系统自带的惯性滚动和吸附，每格 15 分钟。
   滑动时先更新数字，停稳后再重算整条行程。 */
const TICK = 14;
function buildRuler(max, onLive, onDone) {
  const n = max / 15, el = h('div', { class: 'ruler', tabindex: '-1', 'aria-hidden': 'true' }, h('div', { class: 'ruler-track' }, ...Array.from({ length: n + 1 }, (_, i) => h('i', i % 4 ? {} : { class: 'h', 'data-l': i / 4 }))));
  const at = () => Math.max(0, Math.min(n, Math.round(el.scrollLeft / TICK)));
  let touch = false, goal = null, last = 0, pend = null, timer = 0;
  const flush = () => { clearTimeout(timer); if (pend) { const p = pend; pend = null; onDone(p.id, p.v); } };
  const settle = () => { clearTimeout(timer); timer = setTimeout(() => { if (!touch) flush(); }, 130); };
  el.addEventListener('scroll', () => {
    const i = at();
    if (goal != null) { last = i; if (Math.abs(el.scrollLeft - goal * TICK) < 1) goal = null; return; }
    if (i !== last) { last = i; buzz(3); pend = { id: UI.sel, v: i * 15 }; onLive(i * 15); }
    settle();
  }, { passive: true });
  const grab = () => { touch = true; goal = null; }, drop = () => { touch = false; settle(); };
  el.addEventListener('touchstart', grab, { passive: true }); el.addEventListener('touchend', drop); el.addEventListener('touchcancel', drop);
  el.addEventListener('wheel', () => { goal = null; }, { passive: true });
  // 鼠标没有原生的拖动滚动
  el.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button) return;
    e.preventDefault(); grab(); el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, s0 = el.scrollLeft, mv = ev => { el.scrollLeft = Math.round((s0 + x0 - ev.clientX) / TICK) * TICK; };
    el.addEventListener('pointermove', mv);
    el.addEventListener('lostpointercapture', () => { el.removeEventListener('pointermove', mv); drop(); }, { once: true });
  });
  return { el, flush, set(v, smooth) {
    const i = Math.round(v / 15);
    if (touch || pend || !el.clientWidth || (at() === i && goal == null)) return;
    goal = i; el.scrollTo({ left: i * TICK, behavior: smooth && !RM.matches ? 'smooth' : 'instant' });
    if (Math.abs(el.scrollLeft - i * TICK) < 1) { goal = null; last = i; }
  } };
}
const NATIVE_SWITCH = 'switch' in HTMLInputElement.prototype;
function buildEditor() {
  const e = {};
  e.root = h('div', { class: 'ed' });
  e.back = h('button', { class: 'ed-back press', type: 'button', onclick: deselect }, icon('back', 18), '返回行程总览');
  e.name = h('h2', { class: 'ed-name' }); e.region = h('span', { class: 'ed-region' });
  e.close = h('button', { class: 'icon-btn press ed-close', type: 'button', 'aria-label': '关闭', onclick: () => closeSheet() }, icon('close', 18));
  const head = h('div', { class: 'ed-head', 'data-drag': '' }, h('div', { class: 'stack' }, e.name, e.region), e.close);
  e.arr = h('strong', { class: 'big' }); e.phase = h('span', { class: 'phase-lg' }, h('i', {}), h('span', {}));
  e.bar = h('div', { class: 'daybar', role: 'img' }); e.stay = h('span', { class: 'stay' }); e.mkA = h('span', { class: 'mk' }); e.bar.append(e.stay, e.mkA);
  e.sun = h('p', { class: 'sun-text' });
  e.sunbox = h('div', { class: 'sunbox' },
    h('div', { class: 'sun-top' }, h('div', { class: 'stack' }, h('span', { class: 'lbl' }, '预计到达'), e.arr), e.phase),
    e.bar, h('div', { class: 'ticks' }, e.sr = h('span', {}), e.ss = h('span', {})), e.sun);
  e.note = h('p', { class: 'note' });
  e.segDur = h('button', { type: 'button', 'aria-pressed': 'true', onclick: () => setMode('dur') }, '停留时长');
  e.segUntil = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => setMode('until') }, '过夜，次日出发');
  e.seg = h('div', { class: 'seg', role: 'group', 'aria-label': '停留方式' }, h('span', { class: 'thumb' }), e.segDur, e.segUntil);
  e.minus = h('button', { class: 'step', type: 'button', 'aria-label': '减少 15 分钟' }, icon('minus', 22));
  e.plus = h('button', { class: 'step', type: 'button', 'aria-label': '增加 15 分钟' }, icon('plus', 22));
  e.valS = h('span', {}); e.val = h('div', { class: 'val', 'aria-live': 'polite' }, e.valS);
  holdRepeat(e.minus, () => stepStay(-15)); holdRepeat(e.plus, () => stepStay(15));
  e.ruler = buildRuler(720, v => liveStay(v), (id, v) => setStay(v, id));
  e.durPane = h('div', { class: 'stack g10' }, h('div', { class: 'stepper' }, e.minus, e.val, e.plus), h('div', { class: 'ruler-box' }, e.ruler.el));
  e.untils = h('div', { class: 'chips' }, ...[390, 420, 450, 480, 510, 540, 600].map(m => h('button', { class: 'chip mono press', type: 'button', 'data-m': m, 'aria-pressed': 'false', onclick: () => setUntil(m) }, hm(m))));
  // iPhone 上用系统自带的开关，外观、手感和震动都由系统提供。
  e.lodge = NATIVE_SWITCH ? h('input', { class: 'switch-n', type: 'checkbox', switch: '', 'aria-labelledby': 'lodgeLbl', onchange: toggleLodging })
    : h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-labelledby': 'lodgeLbl', onclick: toggleLodging });
  e.untilPane = h('div', { class: 'stack g10' }, h('span', { class: 'lbl' }, '次日出发时间'), e.untils,
    h('div', { class: 'switch-row' }, h('span', { class: 'sw-t', id: 'lodgeLbl' }, '已订住宿'), e.lodge));
  e.dep = h('strong', { class: 'mono res-v' }); e.impact = h('span', { class: 'impact' });
  e.result = h('div', { class: 'result' }, h('div', { class: 'result-row' }, h('span', { class: 'lbl' }, '预计出发'), e.dep), e.impact);
  e.controls = h('div', { class: 'stack g14' }, e.seg, e.durPane, e.untilPane, e.result);
  e.up = actBtn('up', '上移', () => { moveStop(UI.sel, -1) && toast('已上移', true); });
  e.down = actBtn('down', '下移', () => { moveStop(UI.sel, 1) && toast('已下移', true); });
  e.skip = actBtn('skip', '跳过', () => toggleSkip(UI.sel));
  e.del = actBtn('trash', '删除', () => removeStop(UI.sel), 'danger');
  e.review = h('section', { class: 'review' });
  e.root.append(e.back, head, e.sunbox, e.note, e.controls, h('div', { class: 'acts' }, e.up, e.down, e.skip, e.del), e.review);
  e.lastMin = null; e.lastId = null;
  return e;
}
function updateEditor() {
  if (!ED || !UI.sel) return;
  const r = findR(UI.sel);
  if (!r) return;
  const s = r.s, idx = stopIndex(r.id), sameStop = ED.lastId === r.id, known = !r.skipped && !r.unknown;
  ED.name.textContent = s.poi.name; ED.region.textContent = [`第 ${idx + 1} 站`, r.skipped ? '已跳过' : r.last ? '终点' : '', s.poi.address].filter(Boolean).join(' · ');
  $('#sheet').setAttribute('aria-label', '编辑 ' + s.poi.name);
  ED.sunbox.hidden = !known;
  ED.controls.hidden = !!(r.skipped || r.last);
  ED.note.hidden = known && !r.last;
  ED.note.textContent = r.skipped ? '已跳过，不计入路线。'
    : r.unknown ? (r.legState === 'error' ? `导航失败：${r.legErr || ''}` : '正在获取导航…')
    : '这是终点。';
  if (known) {
    const t = `${md(r.day)} ${hm(r.arr)}`;
    if (sameStop) roll(ED.arr, t, -1); else ED.arr.textContent = t;
    ED.phase.style.setProperty('--c', r.ph.color); ED.phase.lastChild.textContent = r.ph.label;
    ED.bar.style.background = skyGradient(r.sun);
    ED.sunbox.dataset.ph = r.ph.key;
    const a = mod(r.arr) / 14.4;
    let b = a;
    if (r.dep != null) b = dayOf(r.dep) === r.day ? mod(r.dep) / 14.4 : 100;
    ED.mkA.style.left = a + '%';
    ED.stay.style.left = a + '%'; ED.stay.style.width = Math.max(0, b - a) + '%'; ED.stay.hidden = b - a < 0.2;
    ED.bar.setAttribute('aria-label', `日照条：日出 ${hm(r.sun.sr)}，日落 ${hm(r.sun.ss)}，${hm(r.arr)} 到达`);
    const m = mod(r.arr), rel = m <= r.sun.ss ? (m < r.sun.sr ? `日出前 ${dur(r.sun.sr - m)}抵达` : `日落前 ${dur(r.sun.ss - m)}抵达`) : `日落后 ${dur(m - r.sun.ss)}抵达`;
    const elev = elevOf(s.poi);
    ED.sun.textContent = `${rel}\n车程 ${dur(r.drive)} · ${fmtKm(r.km)} km` + (elev != null ? ` · 海拔 ${fmtKm(elev)} m` : '');
    ED.sr.textContent = `日出 ${hm(r.sun.sr)}`; ED.ss.textContent = `日落 ${hm(r.sun.ss)}`;
  }
  const until = s.mode === 'until';
  ED.seg.classList.toggle('right', until);
  ED.segDur.setAttribute('aria-pressed', String(!until)); ED.segUntil.setAttribute('aria-pressed', String(until));
  ED.durPane.hidden = until; ED.untilPane.hidden = !until;
  const min = s.min || 0;
  const vt = min ? dur(min) : '不停留';
  if (sameStop && ED.lastMin != null && ED.lastMin !== min) roll(ED.valS, vt, min > ED.lastMin ? 1 : -1); else ED.valS.textContent = vt;
  ED.lastMin = min; ED.lastId = r.id;
  ED.minus.disabled = min <= 0; ED.plus.disabled = min >= 720;
  ED.ruler.set(min, sameStop);
  $$('.chip', ED.untils).forEach(c => c.setAttribute('aria-pressed', String(until && +c.dataset.m === (s.at ?? 480))));
  if (NATIVE_SWITCH) ED.lodge.checked = !!s.lodging; else ED.lodge.setAttribute('aria-checked', String(!!s.lodging));
  if (known && r.dep != null) roll(ED.dep, `${md(dayOf(r.dep))} ${hm(r.dep)}`, -1);
  else ED.dep.textContent = '—';
  const after = P.slice(P.indexOf(r) + 1).filter(x => !x.skipped).length;
  ED.impact.textContent = after && SUM.complete ? `影响后面 ${after} 站 · 终点 ${md(dayOf(SUM.end))} ${hm(SUM.end)} 抵达` : after ? `影响后面 ${after} 站` : '';
  ED.up.disabled = idx <= 1; ED.down.disabled = idx >= S.stops.length - 1;
  ED.skip.replaceChildren(icon(r.skipped ? 'restore' : 'skip', 18), h('span', { class: 'act-l' }, r.skipped ? '恢复' : '跳过'));
  paintReview(ED.review, r);
}
const curStop = () => S.stops.find(x => x.id === UI.sel);
// 改动的影响直接写在“预计出发”下面，不用提示条挡住正在改的内容。
function showImpact(delta) {
  if (!ED || delta == null) return;
  ED.impact.textContent = delta ? `终点${delta > 0 ? '推迟' : '提前'} ${dur(Math.abs(delta))}，${md(dayOf(SUM.end))} ${hm(SUM.end)} 抵达` : `终点时间不变，${md(dayOf(SUM.end))} ${hm(SUM.end)} 抵达`;
}
function editStop(patch, co, id) {
  const s = id ? S.stops.find(x => x.id === id) : curStop(); if (!s) return;
  const delta = mutate(() => Object.assign(s, patch), co);
  showImpact(delta);
}
function stepStay(d) {
  if (ED) ED.ruler.flush();
  const s = curStop(); if (!s) return;
  const v = Math.max(0, Math.min(720, (s.min || 0) + d));
  if (v === (s.min || 0)) { buzz([4, 30, 4]); ED.val.classList.remove('shake'); void ED.val.offsetWidth; ED.val.classList.add('shake'); return; }
  buzz(4); editStop({ min: v }, 'stay:' + s.id);
}
function setStay(m, id) { const s = S.stops.find(x => x.id === id); if (s && s.min !== m) editStop({ min: m }, 'stay:' + id, id); }
// 刻度尺滑动过程中：只更新停留和出发时间，不重算整条行程。
function liveStay(m) {
  const r = findR(UI.sel); if (!r || !ED) return;
  ED.valS.textContent = m ? dur(m) : '不停留'; ED.lastMin = m;
  if (r.arr != null && !r.last) { const t = r.arr + m; ED.dep.textContent = `${md(dayOf(t))} ${hm(t)}`; const a = mod(r.arr) / 14.4, b = dayOf(t) === r.day ? mod(t) / 14.4 : 100; ED.stay.hidden = b - a < .2; ED.stay.style.width = Math.max(0, b - a) + '%'; }
}
function setUntil(m) { const s = curStop(); if (s && s.at !== m) { buzz(5); editStop({ at: m }, 'until:' + s.id); } }
function setMode(m) {
  const s = curStop(); if (!s || s.mode === m) return;
  buzz(6);
  editStop(m === 'until' ? { mode: 'until', at: s.at ?? 480 } : { mode: 'dur', min: s.min || 60 });
  const pane = m === 'until' ? ED.untilPane : ED.durPane;
  pane.classList.remove('fade-in'); void pane.offsetWidth; pane.classList.add('fade-in');
}
function toggleLodging() { const s = curStop(); if (!s) return; buzz(6); mutate(() => { s.lodging = !s.lodging; }); }

/* ================= sheet ================= */
const layer = $('#layer'), scrim = $('#scrim'), sheet = $('#sheet'), sheetBody = $('#sheetBody');
let sheetMode = null, sheetOpen = false, sheetOpts = {}, restoreFocus = null, closeTimer = null, sheetCleanup = null;
const dlgTf = open => `translate(-50%,-50%) scale(${open ? 1 : .94})`, sheetTf = y => `translateY(${y}px)`;
const sheetGone = () => sheet.offsetHeight + 24;
function openSheet(mode, opts) {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  sheetMode = mode; sheetOpts = opts || {};
  fillSheet();
  if (sheetOpen) { anim(sheetBody, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' }); focusSheet(); return; }
  clearTimeout(closeTimer);
  sheetOpen = true; restoreFocus = document.activeElement;
  const dlg = WIDE.matches, fresh = layer.hidden, cur = springStop(sheet);
  layer.classList.remove('closing'); layer.classList.toggle('as-dialog', dlg); layer.hidden = false;
  // 手机上遮罩跟着整个网页铺开，状态栏下面也一起变暗
  layer.style.height = dlg ? '' : Math.max(root.scrollHeight, innerHeight) + 'px'; root.classList.toggle('sheet-up', !dlg);
  if (fresh) {
    scrim.style.transition = 'none'; scrim.style.opacity = '0';
    if (dlg) { sheet.style.transition = 'none'; sheet.style.transform = dlgTf(false); sheet.style.opacity = '0'; }
    void sheet.offsetHeight;
    sheet.style.transition = scrim.style.transition = '';
  }
  sheet.style.opacity = '1'; scrim.style.opacity = '1';
  // 还在关闭途中又点开：从当前位置折返，不从头播。
  if (dlg) sheet.style.transform = dlgTf(true); else springTo(sheet, cur ? cur.x : sheetGone(), 0, cur ? cur.v : 0, { k: 270, c: 29, tf: sheetTf });
  if (mode === 'stop' && ED) { const s = curStop(); ED.ruler.set((s && s.min) || 0); }
  app.inert = true;
  focusSheet();
}
function focusSheet() { setTimeout(() => { const f = sheetBody.querySelector('[data-autofocus]'); (f || sheet).focus({ preventScroll: true }); }, sheetMode === 'add' ? 120 : 30); }
function closeSheet(from, v) {
  if (!sheetOpen) return;
  if (ED) ED.ruler.flush();
  sheetOpen = false;
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  const dlg = layer.classList.contains('as-dialog'), m = sheetMode;
  scrim.style.transition = ''; scrim.style.opacity = '0';
  app.inert = false; sheetMode = null;
  // 关闭动画不挡手：弹层一开始退场，下面的页面就能点。
  layer.classList.add('closing'); root.classList.remove('sheet-up');
  const gone = () => { clearTimeout(closeTimer); if (!sheetOpen) { layer.hidden = true; layer.classList.remove('closing'); fill(sheetBody); holdMap(); } };
  closeTimer = setTimeout(gone, RM.matches ? 0 : dlg ? 300 : 900);
  if (dlg) { sheet.style.transform = dlgTf(false); sheet.style.opacity = '0'; }
  else { const cur = springStop(sheet); springTo(sheet, typeof from === 'number' ? from : cur ? cur.x : 0, sheetGone(), typeof v === 'number' ? v : cur ? cur.v : 0, { k: 230, c: 30, tf: sheetTf, done: gone }); }
  if (m === 'stop' && !WIDE.matches) { UI.sel = null; renderSelection(); syncScroll(); }
  if (restoreFocus && document.contains(restoreFocus) && !restoreFocus.closest('[inert]')) restoreFocus.focus({ preventScroll: true });
}
scrim.addEventListener('click', () => closeSheet());
// 弹层打开时，手指落在不能滚动的地方不要带动后面的网页。
layer.addEventListener('touchmove', e => {
  if (!e.cancelable || e.target.closest('.ruler,.poster')) return;
  if (e.target.closest('.sheet-body') && sheetBody.scrollHeight > sheetBody.clientHeight) return;
  e.preventDefault();
}, { passive: false });
function fillSheet() {
  if (sheetMode === 'stop') { if (!ED) ED = buildEditor(); ED.lastId = null; fill(sheetBody, ED.root); updateEditor(); }
  else if (sheetMode === 'depart') buildDepart();
  else if (sheetMode === 'add') buildAdd(sheetOpts);
  else if (sheetMode === 'reorder') buildReorder();
  else if (sheetMode === 'share') buildShare();
  else if (sheetMode === 'save') buildSave();
  else if (sheetMode === 'plans') buildPlans();
  else if (sheetMode === 'import') buildImport();
  else if (sheetMode === 'samples') buildSamples();
}
/* 弹层跟手：标题区任何时候都能拖；内容滚到顶后继续下拉，也会带着整块弹层走。
   动画途中按住就停，松手按位置加速度决定收起还是弹回。 */
(() => {
  let d = null, tb = null;
  const begin = (y, t) => { const cur = springStop(sheet); d = { y0: y, base: cur ? cur.x : 0, y: cur ? cur.x : 0, h: sheet.offsetHeight, tr: tracker() }; scrim.style.transition = 'none'; move(y, t); };
  const move = (y, t) => {
    let p = d.base + y - d.y0;
    if (p < 0) p = -rubber(-p, 120);
    d.y = p; d.tr.add(y, t);
    sheet.style.transform = sheetTf(p); scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - p / d.h)));
  };
  const end = t => {
    if (!d) return;
    const x = d, v = x.tr.v(t); d = null;
    scrim.style.transition = '';
    if (v > -.1 && (x.y + v * 220 > x.h * .4 || (v > .5 && x.y > 16))) closeSheet(x.y, v);
    else { scrim.style.opacity = '1'; springTo(sheet, x.y, 0, v, { k: 320, c: 30, tf: sheetTf }); }
  };
  const phone = () => sheetOpen && !layer.classList.contains('as-dialog');
  let pid = null;
  sheet.addEventListener('pointerdown', e => {
    if (!phone() || e.button || !e.target.closest('.grab,[data-drag]') || e.target.closest('button,input,a')) return;
    pid = e.pointerId; begin(e.clientY, e.timeStamp);
    try { sheet.setPointerCapture(pid); } catch (er) {}
  });
  sheet.addEventListener('pointermove', e => { if (d && e.pointerId === pid) move(e.clientY, e.timeStamp); });
  const up = e => { if (e.pointerId === pid) { pid = null; end(e.timeStamp); } };
  sheet.addEventListener('pointerup', up); sheet.addEventListener('pointercancel', up);
  // 内容区：浏览器一旦开始滚动就收不回来，所以在第一下移动时就要判断。
  sheetBody.addEventListener('touchstart', e => {
    const t = e.touches[0];
    tb = phone() && e.touches.length === 1 && !e.target.closest('[data-drag],.ruler,.step,.grip,input,.poster') ? { x: t.clientX, y: t.clientY, t: e.timeStamp, on: false } : null;
  }, { passive: true });
  sheetBody.addEventListener('touchmove', e => {
    if (!tb) return;
    const t = e.touches[0], dx = t.clientX - tb.x, dy = t.clientY - tb.y;
    if (!tb.on) {
      if (dy <= 0 || Math.abs(dx) > dy || sheetBody.scrollTop > 0 || !e.cancelable) { if (Math.hypot(dx, dy) > 3) tb = null; return; }
      e.preventDefault();
      if (dy < 5) return;
      // 从越过 5px 的那一点算起：页面卡顿时几次移动会合并成一次，直接用当前位置就丢了位移
      tb.on = true; begin(tb.y + 5, tb.t);
    }
    e.preventDefault(); move(t.clientY, e.timeStamp);
  }, { passive: false });
  const tend = e => { const on = tb && tb.on; tb = null; if (on) end(e.timeStamp); };
  sheetBody.addEventListener('touchend', tend); sheetBody.addEventListener('touchcancel', tend);
})();
function sheetHead(title, sub) {
  return h('div', { class: 'sh-head', 'data-drag': '' }, h('div', { class: 'stack' }, h('h2', { class: 'sh-title' }, title), sub ? h('p', { class: 'sh-sub' }, sub) : null),
    h('button', { class: 'icon-btn press', type: 'button', 'aria-label': '关闭', onclick: () => closeSheet() }, icon('close', 18)));
}

/* ----- departure ----- */
let DEP = null;
function buildDepart() {
  const e = {}, today = dayOf(nowT());
  const setDay = d => { const cur = dayOf(S.departAt); if (cur !== d) { buzz(5); depMutate(() => { S.departAt = d * 1440 + mod(S.departAt); }); } };
  e.dates = h('div', { class: 'chips' }, ...Array.from({ length: 7 }, (_, k) => h('button', { class: 'chip press', type: 'button', 'data-d': today + k, 'aria-pressed': 'false', onclick: () => setDay(today + k) }, k === 0 ? '今天' : k === 1 ? '明天' : `${md(today + k)} ${wk(today + k)}`)));
  e.dateIn = h('input', { class: 'date-in', type: 'date', id: 'departDate', 'aria-label': '其他日期' });
  e.dateIn.addEventListener('change', () => { if (/^\d{4}-\d\d-\d\d$/.test(e.dateIn.value)) setDay(dayFromYmd(e.dateIn.value)); });
  e.dates.append(e.dateIn);
  e.minus = h('button', { class: 'step', type: 'button', 'aria-label': '提前 15 分钟' }, icon('minus', 22));
  e.plus = h('button', { class: 'step', type: 'button', 'aria-label': '推后 15 分钟' }, icon('plus', 22));
  e.valS = h('span', { class: 'mono' }); e.val = h('div', { class: 'val', 'aria-live': 'polite' }, e.valS);
  holdRepeat(e.minus, () => depStep(-15)); holdRepeat(e.plus, () => depStep(15));
  e.quick = h('div', { class: 'chips' }, ...[330, 360, 420, 480, 540].map(m => h('button', { class: 'chip mono press', type: 'button', 'data-m': m, 'aria-pressed': 'false', onclick: () => { if (mod(S.departAt) !== m) { buzz(5); depMutate(() => { S.departAt = dayOf(S.departAt) * 1440 + m; }); } } }, hm(m))));
  e.originName = h('b', {}); e.originAddr = h('small', {});
  const origin = h('div', { class: 'origin-row' }, h('div', { class: 'stack' }, e.originName, e.originAddr),
    h('button', { class: 'btn btn-ghost btn-sm press', type: 'button', onclick: () => openSheet('add', { origin: true }) }, S.stops.length ? '更换' : '选择'));
  e.end = h('strong', { class: 'mono res-v' }); e.note = h('span', { class: 'impact' });
  fill(sheetBody, h('div', { class: 'stack g14' },
    sheetHead('出发', ''),
    h('span', { class: 'lbl' }, '出发地'), origin,
    h('span', { class: 'lbl' }, '日期'), e.dates,
    h('span', { class: 'lbl' }, '时间'), h('div', { class: 'stepper' }, e.minus, e.val, e.plus), e.quick,
    h('div', { class: 'result' }, h('div', { class: 'result-row' }, h('span', { class: 'lbl' }, '最终抵达'), e.end), e.note),
    h('button', { class: 'btn btn-primary press', type: 'button', onclick: () => closeSheet() }, '完成')));
  DEP = e; e.last = mod(S.departAt); updateDepart();
}
function depMutate(fn) { const d = mutate(fn, 'depart'); if (d) toast(`全部时间 ${signDur(d)}`, true); }
function depStep(d) { const v = S.departAt + d; buzz(4); depMutate(() => { S.departAt = v; }); }
function updateDepart() {
  if (!DEP || sheetMode !== 'depart') return;
  const day = dayOf(S.departAt), m = mod(S.departAt);
  $$('.chip', DEP.dates).forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.d === day)));
  $$('.chip', DEP.quick).forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.m === m)));
  DEP.dateIn.value = ymd(day);
  const t = `${md(day)} ${hm(m)}`;
  if (DEP.valS.textContent && DEP.last !== S.departAt) roll(DEP.valS, t, S.departAt > DEP.last ? 1 : -1); else DEP.valS.textContent = t;
  DEP.last = S.departAt;
  DEP.originName.textContent = S.stops.length ? S.stops[0].poi.name : '还没有选择出发地';
  DEP.originAddr.textContent = S.stops.length ? S.stops[0].poi.address : '';
  if (SUM.complete) { roll(DEP.end, `${md(dayOf(SUM.end))} ${wk(dayOf(SUM.end))} ${hm(SUM.end)}`, -1); DEP.note.textContent = `共 ${SUM.days} 天，驾驶 ${dur(SUM.drive)}`; }
  else { DEP.end.textContent = '—'; DEP.note.textContent = SUM.total ? '导航计算中，完成后显示' : '添加目的地后计算'; }
}

/* ----- add place (AMap POI search) ----- */
function recentPois() { return store.get(RECENT, []).filter(validPoi).slice(0, 6); }
function rememberPoi(p) { const list = recentPois().filter(x => ptKey(x) !== ptKey(p)); list.unshift(p); store.set(RECENT, list.slice(0, 8)); }
function buildAdd(opts) {
  const originMode = !!opts.origin || !S.stops.length;
  let at = opts.at;
  if (!originMode && at == null) { const n = S.stops.length; at = n > 1 && samePlace(S.stops[n - 1].poi, S.stops[0].poi) ? n - 1 : n; }
  const anchor = originMode ? null : S.stops[Math.max(0, at - 1)].poi;
  const label = originMode ? '行程从这里开始' : at >= S.stops.length ? '添加到行程末尾' : `插入到「${S.stops[at].poi.name}」之前`;
  const input = h('input', { id: 'poiQ', type: 'search', placeholder: '搜索景点、城市或地址', autocomplete: 'off', enterkeyhint: 'search', 'data-autofocus': '', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'poiList', 'aria-autocomplete': 'list' });
  const list = h('div', { class: 'res-list', id: 'poiList', role: 'listbox', 'aria-label': '地点' });
  let items = [], act = -1, timer = null, seq = 0, ctrl = null;
  const hl = (text, q) => { const i = q ? text.indexOf(q) : -1; return i < 0 ? [text] : [text.slice(0, i), h('mark', {}, q), text.slice(i + q.length)]; };
  const dist = p => anchor ? h('em', {}, `直线 ${fmtKm(hav(anchor, p))} km`) : null;
  function setAct(i) {
    act = i;
    items.forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
    if (i >= 0 && items[i]) { input.setAttribute('aria-activedescendant', items[i].id); items[i].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  }
  function row(p, i, q, ic, sub) {
    return h('button', { class: 'res', type: 'button', role: 'option', id: 'opt' + i, 'aria-selected': 'false', onclick: () => pick(p), onpointerenter: () => setAct(i) },
      h('span', { class: 'res-pin' }, icon(ic || 'pin', 18)),
      h('span', { class: 'stack' }, h('b', {}, ...hl(p.name, q)), h('small', {}, sub || p.address || '')), dist(p));
  }
  function paint(head, rows, after) {
    items = rows;
    fill(list, ...(head ? [h('div', { class: 'res-h' }, head)] : []), ...rows, ...(after ? [after] : []));
    rows.forEach((b, i) => anim(b, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: i * 25, easing: 'ease-out', fill: 'backwards' }));
  }
  function showIdle() {
    const rows = [];
    const origin = S.stops[0] && S.stops[0].poi;
    if (!originMode && origin && !samePlace(anchor, origin)) rows.push(row(origin, rows.length, '', 'home', '返回出发地'));
    recentPois().forEach(p => rows.push(row(p, rows.length, '')));
    paint(rows.length ? '最近使用' : '', rows);
    setAct(-1);
  }
  async function search(q) {
    const my = ++seq;
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    try {
      const pois = await API.searchPoi(q, ctrl.signal);
      if (my !== seq) return;
      if (!pois.length) { paint('', [], h('p', { class: 'res-empty' }, `没有找到“${q}”，试试加上城市名`)); setAct(-1); return; }
      paint(`${pois.length} 个结果`, pois.map((p, i) => row(p, i, q)));
      setAct(0);
    } catch (e) {
      if (my !== seq || e.name === 'AbortError') return;
      paint('', [], h('div', { class: 'res-err' }, h('span', {}, `搜索失败：${e.message}`), h('button', { class: 'btn btn-ghost btn-sm press', type: 'button', onclick: () => search(q) }, '重试')));
      setAct(-1);
    }
  }
  function pick(p) {
    const poi = { poiId: p.poiId || '', name: p.name, address: p.address || '', lon: +p.lon, lat: +p.lat };
    rememberPoi(poi);
    if (originMode) {
      const first = !S.stops.length;
      closeSheet();
      if (first) {
        mutate(() => { S.stops = [{ id: 'origin', poi }]; });
        toast('出发地已设置');
        setTimeout(() => openSheet('add'), 480);
      } else {
        mutate(() => { S.stops[0] = Object.assign({}, S.stops[0], { poi }); });
        toast(`出发地改为 ${poi.name}`, true);
      }
      return;
    }
    closeSheet();
    const id = insertStop(poi, at);
    setTimeout(() => { jumpTo('stop:' + id); if (WIDE.matches) select(id); }, 260);
  }
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { seq++; if (ctrl) ctrl.abort(); showIdle(); return; }
    fill(list, ...[0, 1, 2].map(() => h('div', { class: 'sk', 'aria-hidden': 'true' })));
    items = []; setAct(-1);
    timer = setTimeout(() => search(q), 320);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) setAct((act + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) setAct((act - 1 + items.length) % items.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (act >= 0 && items[act]) items[act].click(); }
  });
  sheetCleanup = () => { clearTimeout(timer); seq++; if (ctrl) ctrl.abort(); };
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead(originMode ? '出发地' : '添加地点', label),
    h('label', { class: 'search', for: 'poiQ' }, icon('search', 18), input), list));
  showIdle();
}

/* ----- reorder ----- */
let dragging = false;
function buildReorder() {
  const list = h('div', { class: 'ro', id: 'roList' });
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('调整顺序', ''), list,
    h('button', { class: 'btn btn-primary press', type: 'button', onclick: () => closeSheet() }, '完成')));
  renderReorder();
}
function renderReorder(focusId) {
  const list = $('#roList'); if (!list) return;
  fill(list, ...S.stops.slice(1).map((s, k) => {
    const r = findR(s.id);
    const grip = h('button', { class: 'grip', type: 'button', 'aria-label': `移动 ${s.poi.name}，当前第 ${k + 2} 站` }, icon('grip', 20));
    const sub = !r || r.skipped ? '已跳过' : r.unknown ? '等待导航' : `${md(r.day)} ${hm(r.arr)} 到达`;
    const li = h('div', { class: 'ro-item' + (s.skipped ? ' skipped' : ''), 'data-id': s.id },
      h('span', { class: 'num' }, pad(k + 2)),
      h('span', { class: 'ro-txt' }, h('b', {}, s.poi.name), h('small', { class: 'mono' }, sub)), grip);
    grip.addEventListener('pointerdown', e => startDrag(e, li, grip));
    grip.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (moveStop(s.id, e.key === 'ArrowUp' ? -1 : 1)) { renderReorder(s.id); toast('顺序已更新', true); }
    });
    return li;
  }));
  if (focusId) { const g = list.querySelector(`[data-id="${focusId}"] .grip`); if (g) g.focus(); }
}
function startDrag(e, li, grip) {
  if (e.button) return;
  e.preventDefault();
  const list = $('#roList'), items = Array.from(list.children), from = items.indexOf(li);
  const rects = items.map(x => x.getBoundingClientRect()), step = rects.length > 1 ? rects[1].top - rects[0].top : rects[0].height + 6;
  let to = from, cdy = 0;
  const y0 = e.clientY;
  dragging = true; li.classList.add('lift'); buzz(10);
  try { grip.setPointerCapture(e.pointerId); } catch (er) {}
  const move = ev => {
    const dy = ev.clientY - y0;
    const minDy = rects[0].top - rects[from].top - 10, maxDy = rects[items.length - 1].top - rects[from].top + 10;
    cdy = Math.max(minDy, Math.min(maxDy, dy));
    li.style.transform = `translateY(${cdy}px) scale(1.02)`;
    const center = rects[from].top + rects[from].height / 2 + cdy;
    let nt = from;
    for (let j = 0; j < items.length; j++) {
      if (j === from) continue;
      const mid = rects[j].top + rects[j].height / 2;
      if (j < from && center < mid) nt = Math.min(nt, j);
      if (j > from && center > mid) nt = Math.max(nt, j);
    }
    if (nt !== to) {
      to = nt; buzz(4);
      items.forEach((it, j) => {
        if (j === from) return;
        let sh = 0;
        if (from < to && j > from && j <= to) sh = -step;
        if (from > to && j < from && j >= to) sh = step;
        it.style.transform = sh ? `translateY(${sh}px)` : '';
      });
    }
  };
  const up = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
    dragging = false;
    const visualTop = rects[from].top + cdy, id = li.dataset.id;
    items.forEach(it => { it.style.transition = 'none'; it.style.transform = ''; });
    if (to !== from) {
      mutate(() => { const a = S.stops; const [m] = a.splice(from + 1, 1); a.splice(to + 1, 0, m); });
      toast('顺序已更新', true); buzz(8);
    }
    renderReorder();
    const nli = list.querySelector(`[data-id="${id}"]`);
    if (nli) anim(nli, [{ transform: `translateY(${visualTop - nli.getBoundingClientRect().top}px) scale(1.02)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)' });
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
}

/* ================= map: AMap JS when available, SVG sketch as fallback ================= */
let mapMode = 'svg', amapState = 'idle', AM = null, lastFitSig = '', mapSlow = false;
const mapVisible = () => WIDE.matches || UI.tab === 'map';
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
// 跟随页面实际生效的深浅色，而不是只看系统设置。
const isDark = () => getComputedStyle(document.documentElement).colorScheme.includes('dark');
function pinList() {
  const act = P.filter(r => !r.skipped), seen = new Map(), pins = [];
  act.forEach(r => {
    const k = ptKey(r.s.poi), idx = stopIndex(r.id) + 1;
    if (seen.has(k) || [...seen.values()].some(o => samePlace(o.r.s.poi, r.s.poi))) { const o = seen.get(k) || [...seen.values()].find(o => samePlace(o.r.s.poi, r.s.poi)); o.lbl += '/' + pad(idx); return; }
    const o = { r, lbl: pad(idx) }; seen.set(k, o); pins.push(o);
  });
  return pins;
}
const pinDim = r => UI.mapDay != null && r.day !== UI.mapDay;
const pinTap = r => () => { if (r.i === 0) openSheet('depart'); else select(r.id); };
// 地图铺满整屏，路线只排在没被悬浮控件挡住的区域里。
function mapInsets() {
  const m = $('#map').getBoundingClientRect(), dock = $('#mapDock').getBoundingClientRect();
  const b = (dock.height ? m.bottom - dock.top : 60) + 34;
  if (WIDE.matches) return { t: 84, r: m.right - $('#inspector').getBoundingClientRect().left + 40, b, l: $('#paneTrip').getBoundingClientRect().right - m.left + 40 };
  return { t: $('#top').getBoundingClientRect().bottom - m.top + 62, r: 40, b, l: 40 };
}
function renderMap(draw) {
  if (!mapVisible()) return;
  const map = $('#map');
  map.hidden = $('#mapNote').hidden = !S.stops.length;
  if (!S.stops.length) { renderMapDays(); return; }
  if (amapState === 'idle') {
    amapState = 'loading'; mapSlow = false;
    // 多数时候很快就好，不必先闪一下示意图；网络慢才用示意图垫着。
    const slow = setTimeout(() => { mapSlow = true; $('#mapLoading').hidden = false; renderMap(true); }, 700);
    API.loadAmap().then(async A => {
      // 加载途中切走了：容器没有尺寸，等下次打开再建
      if (!mapVisible()) { amapState = 'idle'; return; }
      map.classList.add('is-amap');
      const m = new A.Map($('#amap'), Object.assign({ viewMode: '2D', zooms: [3, 15], resizeEnable: true, showLabel: true, mapStyle: isDark() ? 'amap://styles/dark' : 'amap://styles/whitesmoke' }, startView()));
      // 底图画好才露出来；等不到 complete 事件时，2.5 秒后照常显示。
      await new Promise(ok => { const t = setTimeout(ok, 2500); m.on('complete', () => { clearTimeout(t); ok(); }); });
      AM = { A, map: m, ov: [] }; mapMode = 'amap'; amapState = 'ready'; lastFitSig = '';
      renderMap(true);
    }).catch(err => {
      amapState = 'failed'; AM = null; mapMode = 'svg'; map.classList.remove('is-amap', 'shown');
      console.warn('高德地图加载失败，使用示意图', err);
      renderMap(true);
    }).finally(() => { clearTimeout(slow); $('#mapLoading').hidden = true; });
  }
  renderMapDays();
  if (mapMode === 'amap') renderAmap(true, draw); else if (amapState !== 'loading' || mapSlow) { map.classList.add('sketch'); renderSvgMap(draw); }
  $('#mapNote').textContent = amapState === 'failed' ? '示意图，高德地图暂不可用' : '示意图';
}
// 按路线算出地图的初始中心和缩放。不给的话，高德会先显示北京，再滑到路线上。
function startView() {
  const m = $('#map'), W = m.clientWidth, H = m.clientHeight, i = mapInsets(), rad = Math.PI / 180;
  const pts = P.filter(r => !r.skipped && !pinDim(r)).map(r => r.s.poi);
  const xs = pts.map(p => p.lon / 360 + .5), ys = pts.map(p => { const s = Math.sin(p.lat * rad); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); });
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const fit = Math.min(Math.max(60, W - i.l - i.r) / (x1 - x0 || 1e-9), Math.max(60, H - i.t - i.b) / (y1 - y0 || 1e-9)) / 256;
  const zoom = Math.max(3, Math.min(15, Math.floor(Math.log2(fit)))), px = 256 * 2 ** zoom;
  const x = (x0 + x1) / 2 - (i.l - i.r) / 2 / px, y = (y0 + y1) / 2 - (i.t - i.b) / 2 / px;
  return { zoom, center: [(x - .5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / rad] };
}
let fitRun = 0;
// now：打开地图页时用，直接到位再露出来；否则平滑移过去（在地图上按天切换时）。list 为空表示取景不变。
function fitAmap(list, now, run = ++fitRun, tries = 0) {
  if (!AM || run !== fitRun) return;
  const box = $('#map'), el = $('#amap'), z = AM.map.getSize && AM.map.getSize();
  if (now) {
    // 从别的页面切回来时，高德可能过一两帧才量到新尺寸，这时取景和显示都会偏，先等一下
    const late = z && tries < 12 && (Math.abs(z.width - el.clientWidth) > 1 || Math.abs(z.height - el.clientHeight) > 1);
    if (late || list) box.classList.remove('shown');
    if (late) { requestAnimationFrame(() => fitAmap(list, now, run, tries + 1)); return; }
  }
  if (list) { const p = mapInsets(); AM.map.setFitView(list, !!now, [p.t, p.b, p.l, p.r]); }
  if (!box.classList.contains('shown')) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('shown')));
}
function renderAmap(fit, now) {
  if (!AM) return;
  const { A, map } = AM;
  map.remove(AM.ov);
  const ov = [], route = cssVar('--route') || '#2F6FD1', hot = cssVar('--ink') || '#15191E';
  P.forEach(r => {
    if (!r.i || r.skipped || r.unknown) return;
    const a = r.from.s.poi, b = r.s.poi;
    const path = r.poly && r.poly.length >= 2 ? r.poly : [[a.lon, a.lat], [b.lon, b.lat]];
    const sel = r.id === UI.sel;
    ov.push(new A.Polyline({ path, strokeColor: sel ? hot : route, strokeOpacity: pinDim(r) ? 0.22 : 0.92, strokeWeight: sel ? 7 : 5, lineJoin: 'round', lineCap: 'round', zIndex: sel ? 30 : 20, showDir: true }));
  });
  const fitOv = [];
  pinList().forEach(o => {
    const r = o.r, cls = 'apin' + (r.id === UI.sel ? ' on' : '') + (r.overnight ? ' night' : '') + (pinDim(r) ? ' dim' : '');
    const m = new A.Marker({ position: [r.s.poi.lon, r.s.poi.lat], content: `<div class="${cls}" title="${r.s.poi.name.replace(/[<>&"]/g, '')}">${o.lbl.split('/')[0]}</div>`, anchor: 'center', zIndex: r.id === UI.sel ? 60 : 40 });
    m.on('click', pinTap(r));
    ov.push(m);
    if (!pinDim(r)) fitOv.push(m);
  });
  map.add(ov); AM.ov = ov;
  const sig = UI.mapDay + '|' + pinList().map(o => ptKey(o.r.s.poi)).join(';');
  if (!fit) return;
  const moved = sig !== lastFitSig; lastFitSig = sig;
  if (moved || now) fitAmap(moved ? (fitOv.length ? fitOv : ov) : null, now);
}
/* 示意图的取景：k 是缩放，x/y 是平移。拖动、双指、滚轮和按天筛选都只改这三个数。 */
const MV = { k: 1, x: 0, y: 0, pins: [], raf: 0, sig: '' };
function drawView(labels) {
  const m = $('#map'), g = $('#mapView'); if (!g) return;
  g.setAttribute('transform', `translate(${MV.x.toFixed(2)} ${MV.y.toFixed(2)}) scale(${MV.k.toFixed(4)})`);
  const cell = 96 * MV.k / 2 ** Math.round(Math.log2(MV.k));
  m.style.backgroundSize = `${cell}px ${cell}px`; m.style.backgroundPosition = `${MV.x}px ${MV.y}px`;
  const at = MV.pins.map(p => ({ p, name: p.name, x: p.x * MV.k + MV.x, y: p.y * MV.k + MV.y }));
  at.forEach(({ p, x, y }) => { p.el.style.left = x.toFixed(1) + 'px'; p.el.style.top = y.toFixed(1) + 'px'; });
  if (!labels) return;
  placeLabels(at, mapInsets(), m.clientWidth, m.clientHeight);
  at.forEach(({ p, spot }) => { p.el.lastChild.className = 'pl' + (spot ? ` fit ${spot}` : ''); });
}
// 路线中心不能被拖出屏幕
function clampView() {
  const m = $('#map'), W = m.clientWidth, H = m.clientHeight;
  MV.k = Math.max(.7, Math.min(14, MV.k));
  if (!MV.pins.length) return;
  const xs = MV.pins.map(p => p.x * MV.k), ys = MV.pins.map(p => p.y * MV.k);
  MV.x = Math.max(W * .3 - Math.max(...xs), Math.min(W * .7 - Math.min(...xs), MV.x));
  MV.y = Math.max(H * .35 - Math.max(...ys), Math.min(H * .65 - Math.min(...ys), MV.y));
}
function zoomAt(px, py, k) { k = Math.max(.7, Math.min(14, k)); MV.x = px - (px - MV.x) * k / MV.k; MV.y = py - (py - MV.y) * k / MV.k; MV.k = k; }
function glideView(to, ms = 460) {
  cancelAnimationFrame(MV.raf);
  if (RM.matches) { Object.assign(MV, to); drawView(true); return; }
  const a = { k: MV.k, x: MV.x, y: MV.y }, t0 = performance.now();
  const step = t => {
    const p = Math.max(0, Math.min(1, (t - t0) / ms)), e = 1 - (1 - p) ** 4, k = a.k * (to.k / a.k) ** e, q = Math.abs(to.k - a.k) < .001 ? e : (k - a.k) / (to.k - a.k);
    MV.k = k; MV.x = a.x + (to.x - a.x) * q; MV.y = a.y + (to.y - a.y) * q;
    drawView(p === 1);
    if (p < 1) MV.raf = requestAnimationFrame(step);
  };
  MV.raf = requestAnimationFrame(step);
}
// 按天筛选时放大到这一天的路段；选“全部”回到整条路线。
function fitDay() {
  if (mapMode === 'amap' || !MV.pins.length) return;
  if (UI.mapDay == null) return glideView({ k: 1, x: 0, y: 0 });
  const act = P.filter(r => !r.skipped && !r.unknown), keep = new Set();
  act.forEach(r => { if (r.day === UI.mapDay) { keep.add(ptKey(r.s.poi)); if (r.from) keep.add(ptKey(r.from.s.poi)); } });
  const pts = MV.pins.filter(p => keep.has(p.key)); if (!pts.length) return;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), i = mapInsets(), m = $('#map'), W = m.clientWidth, H = m.clientHeight;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.max(1, Math.min(6, (W - i.l - i.r - 20) / Math.max(20, x1 - x0), (H - i.t - i.b - 20) / Math.max(20, y1 - y0)));
  glideView({ k, x: (i.l + W - i.r) / 2 - (x0 + x1) / 2 * k, y: (i.t + H - i.b) / 2 - (y0 + y1) / 2 * k });
}
(() => {
  const m = $('#map'), pts = new Map();
  let g = null, block = false, tap = 0;
  const box = () => m.getBoundingClientRect();
  const start = () => {
    const a = [...pts.values()], b = box();
    g = a.length > 1 ? { two: true, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, k: MV.k, cx: (a[0].x + a[1].x) / 2 - b.left, cy: (a[0].y + a[1].y) / 2 - b.top, on: true }
      : a.length ? { x: a[0].x, y: a[0].y, vx: MV.x, vy: MV.y, on: !!(g && g.on), tx: tracker(), ty: tracker() } : null;
  };
  m.addEventListener('pointerdown', e => {
    if (mapMode === 'amap' || e.button) return;
    cancelAnimationFrame(MV.raf);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); start();
  });
  m.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !g) return;
    p.x = e.clientX; p.y = e.clientY;
    if (g.two) {
      const a = [...pts.values()], b = box(), cx = (a[0].x + a[1].x) / 2 - b.left, cy = (a[0].y + a[1].y) / 2 - b.top;
      zoomAt(g.cx, g.cy, g.k * Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) / g.d);
      MV.x += cx - g.cx; MV.y += cy - g.cy; g.cx = cx; g.cy = cy;
    } else {
      if (!g.on) { if (Math.hypot(p.x - g.x, p.y - g.y) < 6) return; g.on = true; g.x = p.x; g.y = p.y; }
      MV.x = g.vx + p.x - g.x; MV.y = g.vy + p.y - g.y; g.tx.add(p.x, e.timeStamp); g.ty.add(p.y, e.timeStamp);
    }
    pts.forEach((_, id) => { try { m.setPointerCapture(id); } catch (er) {} });
    m.classList.add('grabbing'); clampView(); drawView(false);
  });
  const end = e => {
    if (!pts.delete(e.pointerId)) return;
    const x = g;
    if (pts.size) { start(); return; }
    g = null; m.classList.remove('grabbing');
    if (!x || !x.on) {
      const t = performance.now();
      if (e.type === 'pointerup' && !e.target.closest('.pin')) { if (t - tap < 300) { tap = 0; const b = box(), k0 = { k: MV.k, x: MV.x, y: MV.y }; zoomAt(e.clientX - b.left, e.clientY - b.top, MV.k * 2); clampView(); const to = { k: MV.k, x: MV.x, y: MV.y }; Object.assign(MV, k0); glideView(to, 320); } else tap = t; }
      return;
    }
    block = true; setTimeout(() => { block = false; }, 60);
    let vx = x.two ? 0 : x.tx.v(e.timeStamp), vy = x.two ? 0 : x.ty.v(e.timeStamp), t0 = performance.now();
    const coast = t => {
      const dt = Math.min(40, Math.max(0, t - t0)); t0 = t;
      MV.x += vx * dt; MV.y += vy * dt; vx *= .996 ** dt; vy *= .996 ** dt;
      clampView(); const go = Math.hypot(vx, vy) > .02;
      drawView(!go);
      if (go) MV.raf = requestAnimationFrame(coast);
    };
    MV.raf = requestAnimationFrame(coast);
  };
  m.addEventListener('pointerup', end); m.addEventListener('pointercancel', end);
  m.addEventListener('click', e => { if (block) { e.stopPropagation(); e.preventDefault(); } }, true);
  let wt = 0;
  m.addEventListener('wheel', e => {
    if (mapMode === 'amap') return;
    e.preventDefault(); cancelAnimationFrame(MV.raf);
    const b = box(); zoomAt(e.clientX - b.left, e.clientY - b.top, MV.k * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0022)));
    clampView(); drawView(false); clearTimeout(wt); wt = setTimeout(() => drawView(true), 140);
  }, { passive: false });
})();
function project(pts) {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  pts.forEach(p => { a = Math.min(a, p.lon); b = Math.max(b, p.lon); c = Math.min(c, p.lat); d = Math.max(d, p.lat); });
  if (b - a < 0.6) { a -= 0.3; b += 0.3; } if (d - c < 0.6) { c -= 0.3; d += 0.3; }
  const box = $('#map'), W = box.clientWidth || 1, H = box.clientHeight || 1, i = mapInsets();
  const midLat = (c + d) / 2, midLon = (a + b) / 2, k = Math.cos(midLat * Math.PI / 180);
  const s = Math.min(Math.max(60, W - i.l - i.r) / ((b - a) * k), Math.max(60, H - i.t - i.b) / (d - c));
  const cx = (i.l + W - i.r) / 2, cy = (i.t + H - i.b) / 2;
  return { W, H, xy: p => [cx + (p.lon - midLon) * k * s, cy - (p.lat - midLat) * s] };
}
// 没有底图时把地名直接标在圆点旁：依次试右、左、下、上，放不下就只在选中时显示。
function placeLabels(pins, i, W, H) {
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const taken = pins.map(p => [p.x - 17, p.y - 17, p.x + 17, p.y + 17]);
  pins.forEach(p => {
    const w = p.name.length * 13 + 4, spots = { r: [p.x + 20, p.y - 9, p.x + 20 + w, p.y + 9], l: [p.x - 20 - w, p.y - 9, p.x - 20, p.y + 9], b: [p.x - w / 2, p.y + 18, p.x + w / 2, p.y + 36], t: [p.x - w / 2, p.y - 36, p.x + w / 2, p.y - 18] };
    for (const k in spots) {
      const s = spots[k];
      if (s[0] < i.l - 34 || s[2] > W - i.r + 34 || s[1] < i.t - 40 || s[3] > H - i.b + 24 || taken.some(t => hit(s, t))) continue;
      p.spot = k; taken.push(s); break;
    }
  });
}
function renderSvgMap(draw) {
  const act = P.filter(r => !r.skipped), pj = project(act.map(r => r.s.poi)), { W, H } = pj;
  let legs = '';
  act.forEach((r, i) => {
    if (!i || r.unknown) return;
    let dd;
    if (r.poly && r.poly.length >= 2) dd = 'M' + r.poly.map(p => pj.xy({ lon: p[0], lat: p[1] }).map(v => v.toFixed(1)).join(' ')).join('L');
    else {
      const [x1, y1] = pj.xy(r.from.s.poi), [x2, y2] = pj.xy(r.s.poi), sg = i % 2 ? 1 : -1;
      dd = `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${((x1 + x2) / 2 - sg * (y2 - y1) * 0.08).toFixed(1)} ${((y1 + y2) / 2 + sg * (x2 - x1) * 0.08).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }
    const dim = pinDim(r) ? ' dim' : '';
    legs += `<path class="leg-h${dim}" pathLength="100" d="${dd}"/><path class="leg-l${dim}${r.id === UI.sel ? ' hot' : ''}" data-id="${r.id}" pathLength="100" d="${dd}"/>`;
  });
  const svg = $('#mapSvg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<g id="mapView">${legs}</g>`;
  // 路线的站点变了才回到全景，只改时间时保留当前取景。
  const sig = W + 'x' + H + act.map(r => ptKey(r.s.poi)).join(';');
  if (sig !== MV.sig) { cancelAnimationFrame(MV.raf); MV.sig = sig; MV.k = 1; MV.x = MV.y = 0; }
  const pins = pinList().map(o => { const [x, y] = pj.xy(o.r.s.poi); return { o, x, y, name: o.r.s.poi.name }; });
  MV.pins = pins.map(({ o, x, y, name }) => {
    const r = o.r, el = h('button', { class: 'pin' + (r.id === UI.sel ? ' on' : '') + (r.overnight ? ' night' : '') + (pinDim(r) ? ' dim' : ''), type: 'button', 'data-id': r.id, 'aria-label': `${o.lbl} ${name}`, onclick: pinTap(r) },
      String(+o.lbl.split('/')[0]), h('span', { class: 'pl' }, name));
    return { el, x, y, name, key: ptKey(r.s.poi) };
  });
  $('#pins').replaceChildren(...MV.pins.map(p => p.el));
  drawView(true);
  if (draw && !RM.matches) {
    $$('#mapSvg .leg-h, #mapSvg .leg-l').forEach((p, i) => {
      p.style.strokeDasharray = '100';
      const a = anim(p, [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 420, delay: Math.floor(i / 2) * 80, easing: 'ease-in-out', fill: 'backwards' });
      if (a) a.onfinish = () => { p.style.strokeDasharray = ''; };
    });
    $$('#pins .pin').forEach((p, i) => anim(p, [{ transform: 'translate(-50%,-50%) scale(0)' }, { transform: 'translate(-50%,-50%) scale(1.15)' }, { transform: 'translate(-50%,-50%) scale(1)' }], { duration: 380, delay: 120 + i * 80, easing: 'ease-out', fill: 'backwards' }));
  }
}
let mapDaysSig = '';
function renderMapDays() {
  const show = !!(!SUM.empty && SUM.legs), dock = $('#mapDock'), box = $('#mapDays'), card = $('#mapDayCard');
  dock.hidden = !show;
  if (!show) return;
  const d0 = SUM.d0;
  if (UI.mapDay != null && (UI.mapDay < d0 || UI.mapDay >= d0 + SUM.days)) UI.mapDay = null;
  const sig = d0 + '|' + SUM.days;
  if (sig !== mapDaysSig) {
    mapDaysSig = sig;
    const mk = (d, label) => h('button', { class: 'mchip', type: 'button', 'data-day': d == null ? '' : d, onclick: () => { UI.mapDay = UI.mapDay === d ? null : d; buzz(4); lastFitSig = ''; renderMap(false); fitDay(); } }, label);
    fill(box, box.querySelector('.slide'), mk(null, '全部'), ...Array.from({ length: SUM.days }, (_, j) => mk(d0 + j, `第${j + 1}天`)));
  }
  card.hidden = UI.mapDay == null;
  if (UI.mapDay != null) { const st = SUM.ds[UI.mapDay] || { drive: 0, km: 0 }; card.textContent = `${md(UI.mapDay)} ${wk(UI.mapDay)} · ` + (st.drive ? `驾驶 ${dur(st.drive)} · ${fmtKm(st.km)} km` : '休整'); }
  let on = null;
  $$('.mchip', box).forEach(b => { const x = b.dataset.day === String(UI.mapDay ?? ''); b.setAttribute('aria-pressed', String(x)); if (x) on = b; });
  slideTo(box, on); centerIn(box, on);
  $('#map').style.setProperty('--map-clear', Math.max(0, mapInsets().b - 28) + 'px');
}
function applyMapTheme() { if (AM) AM.map.setMapStyle(isDark() ? 'amap://styles/dark' : 'amap://styles/whitesmoke'); if (mapVisible()) renderMap(false); }
DARK.addEventListener('change', applyMapTheme);

/* ================= overview (phone tab / desktop inspector) ================= */
function itineraryText() {
  const lines = [`${tripName()}（${SUM.days}天 · ${fmtKm(SUM.km)} km · 驾驶 ${dur(SUM.drive)}）`];
  for (const d of buildRows(P)) {
    if (d.type === 'day') lines.push('', `第${d.d - SUM.d0 + 1}天 ${md(d.d)} ${wk(d.d)}`);
    else if (d.type === 'dep') lines.push(`${hm(d.t)} 从${d.name}出发`);
    else if (d.type === 'leg' && !d.r.unknown) lines.push(`      ↓ ${fmtKm(d.r.km)} km · ${dur(d.r.drive)}`);
    else if (d.type === 'stop' && !d.r.skipped && !d.r.unknown) lines.push(`${hm(d.r.arr)} 到达 ${d.r.s.poi.name}` + (d.r.last ? '（终点）' : d.r.overnight ? `，过夜${d.r.s.lodging ? '' : '（未订住宿）'}` : d.r.s.min ? `，停留 ${dur(d.r.s.min)}` : ''));
  }
  lines.push('', '路线与时长来自高德驾车导航 · 时光路书');
  return lines.join('\n');
}
function copyText(t, okMsg = '已复制') {
  const fallback = () => {
    const ta = h('textarea', { class: 'sr-copy', 'aria-hidden': 'true' }); ta.value = t; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove(); toast(ok ? okMsg : '没能复制，请手动选择');
  };
  try { navigator.clipboard.writeText(t).then(() => toast(okMsg), fallback); } catch (e) { fallback(); }
}
function buildOverview(c) {
  if (SUM.empty) {
    fill(c, h('div', { class: 'ov-head' }, h('h2', {}, '行程总览'), h('p', {}, '添加出发地和目的地后显示。')));
    return;
  }
  let confirmRefetch = false;
  const refetch = h('button', { class: 'btn btn-ghost btn-sm press', type: 'button', onclick: () => {
    if (!confirmRefetch) { confirmRefetch = true; refetch.textContent = `确认重取 ${SUM.total} 段`; setTimeout(() => { confirmRefetch = false; refetch.textContent = '重新获取'; }, 3000); return; }
    refetchAll();
  } }, '重新获取');
  const status = SUM.complete ? `${SUM.legs} 段导航已算好` : SUM.failed ? `${SUM.failed} 段导航获取失败` : `导航计算中 ${SUM.legs}/${SUM.total}`;
  const nodes = [
    h('div', { class: 'ov-head' }, h('h2', {}, '行程总览'), h('p', {}, SUM.legs ? `${SUM.days}天 · ${fmtKm(SUM.km)} km · 驾驶 ${dur(SUM.drive)}` + (SUM.complete ? ` · ${md(dayOf(SUM.end))} ${hm(SUM.end)} 抵达` : '') : '添加目的地后计算')),
  ];
  // 导航正常时只在页尾留一行；没算完或失败时才提到最前面。
  const nav = h('section', { class: 'navrow' + (SUM.complete ? '' : ' panel') }, h('span', {}, SUM.total ? status : '还没有目的地'), SUM.total ? refetch : null);
  if (!SUM.complete) nodes.push(nav);
  const list = xs => h('div', { class: 'wl' }, ...xs.map(x => h('button', { class: 'warn-item', type: 'button', onclick: () => jumpTo(x.key) }, h('span', {}, x.text), icon('chev', 14))));
  if (SUM.acts.length) nodes.push(h('section', { class: 'panel todo' }, h('h3', {}, icon('alert', 18), `${SUM.acts.length} 件事要处理`), list(SUM.acts)));
  if (SUM.notes.length) {
    const box = h('details', { class: 'panel notes', open: UI.notesOpen }, h('summary', {}, h('h3', {}, '其他提示'), h('span', {}, SUM.notes.length), icon('chev', 16)), list(SUM.notes));
    box.addEventListener('toggle', () => { UI.notesOpen = box.open; });
    nodes.push(box);
  }
  nodes.push(
    aiPanel(),
    h('section', { class: 'panel' }, h('h3', {}, '分享与保存'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => openSheet('share') }, icon('share', 18), '分享'),
        h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => openSheet('save') }, icon('save', 18), '保存方案')),
      h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => openSheet('plans') }, '我的方案'))
  );
  if (SUM.complete) nodes.push(nav);
  fill(c, ...nodes);
}
function renderDone() { if (!WIDE.matches && UI.tab === 'done') buildOverview($('#doneInner')); }
function renderInspector(animate) {
  if (!WIDE.matches) return;
  const box = $('#inspector');
  if (UI.sel && findR(UI.sel)) {
    if (!ED) ED = buildEditor();
    if (ED.root.parentNode !== box) { ED.lastId = null; fill(box, ED.root); }
    else if (animate) ED.lastId = null;
    updateEditor();
    if (animate) anim(ED.root, [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  } else {
    buildOverview(box);
    if (animate) anim(box, [{ opacity: 0, transform: 'translateX(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/* ================= navigation ================= */
const TABS = ['trip', 'map', 'done'];
const PANE = { trip: '#paneTrip', map: '#paneMap', done: '#paneDone' };
/* 手机滚动整个网页，桌面滚动左侧栏。
   Safari 只把“网页本身”的内容画到状态栏下面，内层滚动容器做不到；
   贴着屏幕顶边的固定元素还会让那里变成纯色块，所以悬浮控件都离边 10px 以上。 */
const root = document.documentElement;
const SC = {
  get y() { return WIDE.matches ? $('#paneTrip').scrollTop : Math.max(0, scrollY); },
  get h() { return WIDE.matches ? $('#paneTrip').clientHeight : innerHeight; },
  get end() { const e = WIDE.matches ? $('#paneTrip') : root; return e.scrollHeight - e.clientHeight; },
  get top() { return WIDE.matches ? $('#paneTrip').getBoundingClientRect().top : 0; },
  to(top, smooth) { (WIDE.matches ? $('#paneTrip') : window).scrollTo({ top: Math.max(0, top), behavior: smooth && !RM.matches ? 'smooth' : 'instant' }); }
};
// 地图页固定停在这个滚动位置，地图顶上多出的一截就在状态栏后面（见 app.css 的 --lead）
const mapLead = () => parseFloat(getComputedStyle($('#paneMap')).getPropertyValue('--lead')) || 0;
function holdMap() {
  if (WIDE.matches || UI.tab !== 'map' || sheetOpen) return;
  if (Math.abs(scrollY - mapLead()) > 1) SC.to(mapLead());
}
const tabY = {};
function setTab(t) {
  if (UI.tab === t) return;
  const dir = TABS.indexOf(t) > TABS.indexOf(UI.tab) ? 1 : -1;
  tabY[UI.tab] = SC.y;
  // 换页时底色直接换，不渐变，免得状态栏和地址栏后面留下上一页的颜色
  root.classList.add('snap'); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('snap')));
  UI.tab = t; app.dataset.tab = root.dataset.tab = t; buzz(4);
  TABS.forEach(x => $(PANE[x]).classList.toggle('is-active', x === t));
  $$('.tabs .tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $('#tabbar').style.setProperty('--i', TABS.indexOf(t));
  app.classList.remove('collapsed');
  if (t === 'done') renderDone();
  if (!WIDE.matches) SC.to(t === 'map' ? mapLead() : tabY[t] || 0);
  syncScroll();
  if (t === 'map') renderMap(true);
  // 地图里有固定定位的控件，动画只能用透明度
  anim($(PANE[t]), t === 'map' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${dir * 14}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function scrollToDay(d) {
  if (!WIDE.matches && UI.tab !== 'trip') setTab('trip');
  const row = Array.from(tl.children).find(n => n.classList.contains('row-day') && n.dataset.key && +n.dataset.day === d);
  if (!row) return;
  const top = row.getBoundingClientRect().top - SC.top + SC.y - stripBottom() + 6;
  UI.dayLock = true; markDay(d);
  SC.to(top, true);
  buzz(4);
}
function jumpTo(key) {
  if (sheetOpen) closeSheet();
  if (!WIDE.matches && UI.tab !== 'trip') setTab('trip');
  requestAnimationFrame(() => {
    const n = tl.querySelector(`[data-key="${key}"]`);
    if (!n) return;
    SC.to(n.getBoundingClientRect().top - SC.top + SC.y - SC.h / 2 + 40, true);
    const target = n.querySelector('.card,.leg-body') || n;
    target.classList.remove('pulse'); void target.offsetWidth; target.classList.add('pulse');
    setTimeout(() => target.classList.remove('pulse'), 1400);
  });
}
const strip = $('#dayChips');
const stripTop = () => parseFloat(getComputedStyle(strip).top) || 0;
const stripBottom = () => stripTop() + strip.offsetHeight;
// 按天切换条开始吸顶的滚动位置
const stuckAt = () => strip.hidden ? 90 : Math.max(8, $('#hero').offsetTop + $('#hero').offsetHeight + 16 - stripTop() - 1);
function markDay(d) {
  if (d == null || d === UI.spyDay) return;
  UI.spyDay = d;
  $$('.dchip', strip).forEach(b => b.classList.toggle('on', +b.dataset.day === d));
  const on = strip.querySelector('.dchip.on');
  slideTo(strip, on); centerIn(strip, on);
}
function syncScroll() {
  const y = SC.y;
  root.classList.toggle('deep', !WIDE.matches && y > innerHeight * .5);
  if (!WIDE.matches && UI.tab !== 'trip') { app.classList.remove('stuck'); return; }
  // 手机上提前一个按钮的高度让位，切换条不会从右上角按钮下面穿过
  app.classList.toggle('stuck', y > stuckAt() - (WIDE.matches ? 0 : $('#top').offsetHeight + 4));
  if (UI.dayLock) return;
  const ref = SC.top + (strip.hidden ? 60 : stripBottom()) + 52;
  for (const n of tl.children) {
    if (n.classList.contains('row-day') || n.dataset.day == null || !n.dataset.key) continue;
    if (n.getBoundingClientRect().bottom > ref) { markDay(+n.dataset.day); break; }
  }
}
(() => {
  const pane = $('#paneTrip');
  let lastY = 0, ticking = false, still = 0;
  const onScroll = () => {
    if (UI.tab === 'map') { clearTimeout(still); still = setTimeout(holdMap, 120); }
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = SC.y, dy = y - lastY;
      if (!WIDE.matches && UI.tab === 'trip') {
        if (y <= stuckAt() || y > SC.end - 40) app.classList.remove('collapsed');
        else if (dy > 5) app.classList.add('collapsed');
        else if (dy < -10) app.classList.remove('collapsed');
      }
      lastY = y;
      if (Math.abs(dy) > 1) closeSwipe();
      syncScroll();
    });
  };
  pane.addEventListener('scroll', onScroll, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });
  // 切换条自身变宽变窄（收起右上角按钮）后，选中块重新对齐。
  // 点了某一天之后，选中项保持不变，直到手指再次滑动时间轴。
  ['touchmove', 'wheel'].forEach(ev => pane.addEventListener(ev, () => { UI.dayLock = false; }, { passive: true }));
  new ResizeObserver(() => slideTo(strip, strip.querySelector('.dchip.on'))).observe(strip);
})();

/* 标签栏：点按切换，也可以按住选中块左右拖，松手停在最近的一项 */
(() => {
  const bar = $('#tabbar');
  let d = null, block = false;
  const pos = x => { const r = bar.getBoundingClientRect(), w = (r.width - 8) / 3; return Math.max(-.12, Math.min(2.12, (x - r.left - 4) / w - .5)); };
  bar.addEventListener('pointerdown', e => {
    if (e.button || app.classList.contains('collapsed')) return;
    d = { id: e.pointerId, x: e.clientX, on: false, i: TABS.indexOf(UI.tab) };
  });
  bar.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.abs(e.clientX - d.x) < 7) return;
      d.on = true; try { bar.setPointerCapture(d.id); } catch (er) {}
      bar.classList.add('drag');
    }
    const p = pos(e.clientX), n = Math.max(0, Math.min(2, Math.round(p)));
    bar.style.setProperty('--i', p.toFixed(3));
    if (n !== d.i) { d.i = n; buzz(4); }
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    const x = d; d = null;
    if (!x.on) return;
    block = true; setTimeout(() => { block = false; }, 60);
    bar.classList.remove('drag');
    void bar.offsetWidth;
    if (e.type === 'pointerup' && TABS[x.i] !== UI.tab) setTab(TABS[x.i]);
    else bar.style.setProperty('--i', TABS.indexOf(UI.tab));
  };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  // 收起时只剩一颗按钮，点它是展开而不是切换。
  bar.addEventListener('click', e => {
    if (block || app.classList.contains('collapsed')) { e.stopPropagation(); e.preventDefault(); if (!block) { app.classList.remove('collapsed'); buzz(4); } }
  }, true);
  bar.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) app.classList.remove('collapsed'); });
})();

/* ================= toast & menu ================= */
const T = $('#toast');
let tTimer = null;
function toast(msg, withUndo) {
  $('#toastMsg').textContent = msg;
  $('#toastUndo').hidden = !withUndo;
  if (!T.classList.contains('show')) T.classList.add('show');
  else anim($('#toastMsg'), [{ opacity: .3 }, { opacity: 1 }], { duration: 160 });
  clearTimeout(tTimer);
  tTimer = setTimeout(() => T.classList.remove('show'), withUndo ? 4200 : 2600);
}
$('#toastUndo').addEventListener('click', () => { T.classList.remove('show'); undo(); });
T.addEventListener('pointerenter', () => clearTimeout(tTimer));
T.addEventListener('pointerleave', () => { tTimer = setTimeout(() => T.classList.remove('show'), 1800); });

let menu = null;
function themeLabel() { const t = document.documentElement.dataset.theme; return t === 'dark' ? '外观：深色' : t === 'light' ? '外观：浅色' : '外观：跟随系统'; }
function openMenu() {
  if (menu) return closeMenu();
  const btn = $('#moreBtn'), r = btn.getBoundingClientRect(), has = S.stops.length > 0;
  const item = (ic, label, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => { closeMenu(); fn(); } }, icon(ic, 18), label);
  menu = h('div', { class: 'menu', role: 'menu', 'aria-label': '更多操作' },
    has ? item('plus', '添加地点', () => openSheet('add')) : null,
    S.stops.length > 2 ? item('reorder', '调整顺序', () => openSheet('reorder')) : null,
    item('clock', '修改出发', () => openSheet('depart')),
    h('hr', {}),
    S.stops.length > 1 ? item('share', '分享', () => openSheet('share')) : null,
    has ? item('save', '保存方案', () => openSheet('save')) : null,
    item('list', '我的方案', () => openSheet('plans')),
    item('search', '打开分享码', () => openSheet('import')),
    h('hr', {}),
    item('map', '示例路线', () => openSheet('samples')),
    has ? item('restore', '新建空白行程', newTrip) : null,
    item('theme', themeLabel(), cycleTheme));
  document.body.append(menu);
  menu.style.top = (r.bottom + 10) + 'px';
  menu.style.right = Math.max(12, innerWidth - r.right) + 'px';
  btn.setAttribute('aria-expanded', 'true');
  // 从按钮的位置长出来
  anim(menu, [{ opacity: 0, transform: 'translateY(-34px) scale(.2)' }, { opacity: 1, offset: .35 }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,1.32,.45,1)' });
  menu.querySelector('button').focus({ preventScroll: true });
}
function closeMenu() {
  if (!menu) return;
  const m = menu; menu = null; $('#moreBtn').setAttribute('aria-expanded', 'false');
  m.inert = true; m.style.pointerEvents = 'none';
  const a = anim(m, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-24px) scale(.3)' }], { duration: 170, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' });
  if (a) a.onfinish = () => m.remove(); else m.remove();
}
document.addEventListener('pointerdown', e => { if (menu && !menu.contains(e.target) && !e.target.closest('#moreBtn')) closeMenu(); });
function cycleTheme() {
  const r = document.documentElement, t = r.dataset.theme, next = t === 'dark' ? 'light' : t === 'light' ? null : 'dark';
  if (next) r.dataset.theme = next; else delete r.dataset.theme;
  try { next ? localStorage.setItem('roadbook.theme', next) : localStorage.removeItem('roadbook.theme'); } catch (e) {}
  syncMode();
  applyMapTheme();
  toast(themeLabel());
}

/* ================= compact trip (share links, share codes, saved plans) =================
   与旧版完全兼容的紧凑格式：旧版生成的 #trip= 链接、分享码和方案都能直接打开。 */
const b64e = text => btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = code => { let s = String(code || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(atob(s))); };
function toCompact(T, withRoutes) {
  if (!T || !T.stops.length) return null;
  const byId = new Map(withRoutes ? P.map(r => [r.id, r]) : []);
  const pc = p => ({ n: p.name, a: p.address || '', la: +p.lat, lo: +p.lon, p: p.poiId || '', t: p.type || '' });
  const c = { v: 1, s: pc(T.stops[0].poi), st: T.stops[0].poi.name, dep: isoOf(T.departAt), d: T.stops.slice(1).map(s => {
    const r = byId.get(s.id), until = s.mode === 'until';
    return Object.assign(pc(s.poi), {
      st: s.poi.name, stay: until ? [] : [s.min || 0], m: s.min || 0, mode: until ? 'until' : 'duration', until: until ? hm(s.at ?? 480) : null,
      skip: s.skipped ? 1 : 0, lodging: s.lodging ? 1 : 0,
      r: r && !r.unknown && !r.skipped && Number.isFinite(r.km) ? { ds: Math.round(r.km * 1000), dur: r.drive * 60, str: strategyFor(r.legT) === 'traffic' ? 'traffic-highway' : 'highway' } : null
    });
  }) };
  if (T.name) c.name = T.name;
  return c;
}
function tripFromCompact(c) {
  if (!c || c.v !== 1 || !Number.isFinite(Date.parse(c.dep)) || !Array.isArray(c.d) || c.d.length > 200) return null;
  const ok = x => x && Number.isFinite(Number(x.la)) && Number.isFinite(Number(x.lo));
  if (!ok(c.s)) return null;
  const pp = x => ({ poiId: String(x.p || ''), name: String(x.n || '未命名地点'), address: String(x.a || ''), type: String(x.t || ''), lon: +x.lo, lat: +x.la });
  const stops = [{ id: 'origin', poi: pp(c.s) }], routes = [];
  let prev = stops[0];
  c.d.forEach(x => {
    if (!ok(x)) return;
    const until = x.mode === 'until' && /^\d\d:\d\d$/.test(x.until || '');
    const min = Number.isFinite(x.m) ? x.m : (Array.isArray(x.stay) ? x.stay : []).map(Number).map(v => ({ 1: 60, 2: 120, 8: 480, 10: 600 }[v] || v)).filter(Number.isFinite).reduce((a, b) => a + b, 0);
    const st = { id: uid(), poi: pp(x), mode: until ? 'until' : 'dur', min: Math.max(0, Math.min(720, until ? 60 : min)), at: until ? Number(x.until.slice(0, 2)) * 60 + Number(x.until.slice(3, 5)) : 480, lodging: !!x.lodging, skipped: !!x.skip };
    stops.push(st);
    if (!st.skipped) {
      if (x.r && Number.isFinite(Number(x.r.dur))) routes.push([`${x.r.str === 'traffic-highway' ? 'traffic' : 'highway'}|${ptKey(prev.poi)}>${ptKey(st.poi)}`, { km: (Number(x.r.ds) || 0) / 1000, min: Math.round(Number(x.r.dur) / 60) }]);
      prev = st;
    }
  });
  return { trip: { v: 1, name: typeof c.name === 'string' ? c.name.slice(0, 40) : '', departAt: tOfIso(c.dep), stops }, routes };
}
// 分享数据里带的路线摘要先用着（只在内存里，不写入缓存），地图轨迹和过期数据再向高德补取。
function seedRoutes(routes) { routes.forEach(([k, v]) => { if (!ROUTES.has(k)) ROUTES.set(k, Object.assign({ poly: [], at: 0, seeded: true }, v)); }); }
const shareLink = c => `${location.origin}${location.pathname}#trip=${b64e(JSON.stringify(c))}`;
const codeLink = code => `${location.origin}${location.pathname}?s=${code}`;
const normCode = raw => { const c = String(raw || '').replace(/[-\s]/g, '').toUpperCase(); return /^[A-HJ-NP-Z2-9]{6}$/.test(c) ? c : null; };

/* ================= shared-trip preview ================= */
let pvLoading = null;
function clearShareUrl() { if (location.hash || location.search) history.replaceState(null, '', location.pathname); }
function enterPreview(parsed, label) {
  if (!PREVIEW) PREVIEW = { own: JSON.stringify(S) };
  PREVIEW.label = label;
  seedRoutes(parsed.routes);
  S = parsed.trip; UI.sel = null; UI.mapDay = null;
  if (sheetOpen) closeSheet();
  undoStack.length = 0; pvLoading = null;
  renderAll();
  SC.to(0);
}
function leavePreview(adopt) {
  if (!PREVIEW) return;
  const own = PREVIEW.own;
  PREVIEW = null; clearShareUrl(); UI.sel = null;
  if (sheetOpen) closeSheet();
  if (adopt) { undoStack.length = 0; undoStack.push(own); save(); toast('已存为你的行程', true); }
  else { S = JSON.parse(own); undoStack.length = 0; toast('已回到你的行程'); }
  renderAll();
}
function renderPreviewBar() {
  const bar = $('#previewBar');
  bar.hidden = !PREVIEW && !pvLoading;
  if (bar.hidden) return;
  $('#pvTitle').replaceChildren(...(pvLoading ? [h('i', { class: 'spin', 'aria-hidden': 'true' }), `正在打开分享码 ${pvLoading}`] : [PREVIEW.label]));
  $('#pvNote').textContent = pvLoading ? '' : '你的行程不受影响';
  $('#pvActs').hidden = !!pvLoading;
}
async function openCode(raw) {
  const code = normCode(raw);
  if (!code) { toast('分享码是 6 位字母和数字'); clearShareUrl(); return; }
  pvLoading = code; renderPreviewBar();
  try {
    const parsed = tripFromCompact(await API.readShareCode(code));
    if (!parsed) throw new Error('这个分享码里的行程无法识别');
    enterPreview(parsed, `分享码 ${code} 的行程`);
  } catch (e) {
    pvLoading = null; renderPreviewBar(); clearShareUrl(); toast(e.message);
  }
}
function openShareInput(value) {
  const v = String(value || '').trim();
  if (v.includes('#trip=')) {
    let parsed = null;
    try { parsed = tripFromCompact(JSON.parse(b64d(v.split('#trip=')[1]))); } catch (e) {}
    if (!parsed) { toast('这个链接里的行程无法识别'); return; }
    enterPreview(parsed, '分享链接里的行程');
    return;
  }
  let code = v;
  try { if (/^https?:/.test(v)) code = new URL(v).searchParams.get('s') || ''; } catch (e) {}
  openCode(code);
}
function bootShared() {
  if (location.hash.startsWith('#trip=')) {
    let parsed = null, c = null;
    try { c = JSON.parse(b64d(location.hash.slice(6))); parsed = tripFromCompact(c); } catch (e) {}
    if (parsed) enterPreview(parsed, c.kind === 'sample' ? '示例路线' : '分享链接里的行程');
    else { clearShareUrl(); toast('这个分享链接无法识别'); }
    return;
  }
  const code = new URLSearchParams(location.search).get('s');
  if (code) openCode(code);
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#trip=')) bootShared(); });

/* ================= samples ================= */
const SAMPLES = [
  { id: 'qinggan', name: '青甘大环线', desc: '西宁起止 · 湖泊、盐湖、沙漠、丹霞', stops: [
    ['西宁市', '青海省西宁市', 101.778, 36.617], ['塔尔寺', '青海省西宁市湟中区', 101.569, 36.487, 120], ['青海湖二郎剑景区', '青海省海南州共和县', 100.481, 36.580, 180],
    ['茶卡盐湖', '青海省海西州乌兰县', 99.083, 36.701, 'until', 480, true], ['大柴旦翡翠湖', '青海省海西州大柴旦行委', 95.253, 37.815, 180],
    ['鸣沙山月牙泉', '甘肃省酒泉市敦煌市', 94.671, 40.091, 'until', 510, true], ['莫高窟', '甘肃省酒泉市敦煌市', 94.809, 40.042, 180],
    ['嘉峪关关城', '甘肃省嘉峪关市', 98.224, 39.801, 'until', 480, false], ['张掖七彩丹霞', '甘肃省张掖市临泽县', 100.076, 38.967, 240],
    ['门源百里油菜花海', '青海省海北州门源县', 101.620, 37.380, 'until', 510, true], ['西宁市', '青海省西宁市', 101.778, 36.617]] },
  { id: 'chuanxi', name: '川西小环线', desc: '成都起止 · 雪山、藏寨、新都桥', stops: [
    ['成都市', '四川省成都市', 104.067, 30.573], ['四姑娘山双桥沟', '四川省阿坝州小金县', 102.827, 31.014, 'until', 480, true],
    ['甲居藏寨', '四川省甘孜州丹巴县', 101.889, 30.879, 'until', 480, true], ['新都桥镇', '四川省甘孜州康定市', 101.496, 30.050, 'until', 450, true],
    ['折多山观景台', '四川省甘孜州康定市', 101.797, 30.112, 30], ['康定市', '四川省甘孜州康定市', 101.964, 30.050, 120], ['成都市', '四川省成都市', 104.067, 30.573]] },
  { id: 'hainan', name: '海南环岛', desc: '海口起止 · 东线海湾、西线盐田', stops: [
    ['海口市', '海南省海口市', 110.199, 20.044], ['东郊椰林', '海南省文昌市东郊镇', 110.866, 19.617, 120], ['石梅湾', '海南省万宁市', 110.294, 18.658, 'until', 510, true],
    ['亚龙湾', '海南省三亚市', 109.651, 18.213, 'until', 540, true], ['南山文化旅游区', '海南省三亚市', 109.190, 18.303, 240],
    ['鱼鳞洲', '海南省东方市', 108.687, 19.099, 'until', 480, true], ['千年古盐田', '海南省儋州市', 109.218, 19.729, 60], ['海口市', '海南省海口市', 110.199, 20.044]] }
];
function sampleTrip(sm) {
  return { v: 1, name: sm.name, departAt: tomorrow8(), stops: sm.stops.map((x, i) => {
    const s = { id: i ? uid() : 'origin', poi: { poiId: '', name: x[0], address: x[1], type: '', lon: x[2], lat: x[3] } };
    if (!i) return s;
    if (x[4] === 'until') Object.assign(s, { mode: 'until', at: x[5], lodging: x[6] });
    else Object.assign(s, { mode: 'dur', min: x[4] || 0 });
    return s;
  }) };
}
function loadSample(sm) {
  if (PREVIEW) leavePreview(false);
  UI.sel = null; if (sheetOpen) closeSheet();
  mutate(() => { S = sampleTrip(sm); });
  toast(`已载入${sm.name}`, true);
}
function newTrip() { if (PREVIEW) leavePreview(false); UI.sel = null; if (sheetOpen) closeSheet(); mutate(() => { S = emptyTrip(); }); toast('已新建空白行程', true); }
function buildSamples() {
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('示例路线', S.stops.length ? '替换当前行程，可撤销' : ''),
    h('div', { class: 'stack g6' }, ...SAMPLES.map(sm => h('button', { class: 'res', type: 'button', onclick: () => loadSample(sm) },
      h('span', { class: 'res-pin' }, icon('map', 18)), h('span', { class: 'stack' }, h('b', {}, sm.name), h('small', {}, `${sm.desc} · ${sm.stops.length - 1} 站`)))))));
}

/* ================= saved plans (same storage as the old page) ================= */
const PLANKEY = 'drive-timeline-snapshots-v1';
const readPlans = () => store.get(PLANKEY, []).filter(x => x && x.trip && x.name);
(() => {
  // /next/ 预览期保存的方案并入同一列表
  const old = store.get('roadbook.next.saved', null);
  if (!Array.isArray(old)) return;
  const list = readPlans();
  old.forEach(x => { const T = cleanTrip(x && x.trip); const c = T && toCompact(T, false); if (c) list.unshift({ id: uid(), name: (T.name || `从${T.stops[0].poi.name}出发`) + ' · 已保存', savedAt: new Date(x.at || Date.now()).toISOString(), trip: c }); });
  if (store.set(PLANKEY, list.slice(0, 12))) { try { localStorage.removeItem('roadbook.next.saved'); } catch (e) {} }
})();
function buildSave() {
  const list = readPlans();
  const input = h('input', { class: 'field', id: 'planName', type: 'text', maxlength: '30', value: `${tripName()} · ${md(dayOf(nowT()))}`, 'data-autofocus': '', autocomplete: 'off' });
  const full = list.length >= 12;
  const doSave = () => {
    const name = input.value.trim() || tripName();
    const c = toCompact(S, true);
    if (!c) return;
    const next = [{ id: uid(), name, savedAt: new Date().toISOString(), trip: c }, ...readPlans()];
    if (!store.set(PLANKEY, next)) { toast('浏览器存储空间不足，没能保存'); return; }
    closeSheet(); buzz(8); toast(`已保存「${name}」`);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!full) doSave(); } });
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('保存方案', '保存在这台设备上'),
    h('label', { class: 'lbl', for: 'planName' }, '名称'), input,
    full ? h('p', { class: 'note' }, '已存满 12 个，先删掉一些。') : null,
    full ? h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => openSheet('plans') }, '管理我的方案')
      : h('button', { class: 'btn btn-primary press', type: 'button', onclick: doSave }, '保存')));
}
function buildPlans() {
  const box = h('div', { class: 'stack g6' });
  const paint = () => {
    const list = readPlans();
    if (!list.length) { fill(box, h('p', { class: 'res-empty' }, '还没有保存的方案')); return; }
    fill(box, ...list.map(p => {
      const parsed = tripFromCompact(p.trip);
      const n = parsed ? parsed.trip.stops.length - 1 : 0, d = parsed ? dayOf(parsed.trip.departAt) : 0;
      let armed = false;
      const del = h('button', { class: 'btn btn-ghost btn-sm press', type: 'button', onclick: () => {
        if (!armed) { armed = true; del.textContent = '确认删除'; setTimeout(() => { armed = false; del.textContent = '删除'; }, 3000); return; }
        store.set(PLANKEY, readPlans().filter(x => x.id !== p.id)); paint(); toast(`已删除「${p.name}」`);
      } }, '删除');
      const open = h('button', { class: 'plan-main', type: 'button', disabled: !parsed, onclick: () => {
        if (PREVIEW) leavePreview(false);
        closeSheet(); UI.sel = null; seedRoutes(parsed.routes);
        mutate(() => { S = parsed.trip; if (!S.name) S.name = p.name; });
        toast(`已打开「${p.name}」`, true);
      } }, h('b', {}, p.name), h('small', {}, parsed ? `${n} 站 · ${md(d)} ${wk(d)} 出发 · 保存于 ${(p.savedAt || '').slice(5, 10).replace('-', '/')}` : '方案数据已损坏'));
      return h('div', { class: 'plan' }, open, del);
    }));
  };
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('我的方案', '打开会替换当前行程，可撤销'), box));
  paint();
}
function buildImport() {
  const input = h('input', { class: 'field', id: 'shareIn', type: 'text', placeholder: '6 位分享码或分享链接', autocomplete: 'off', autocapitalize: 'characters', 'data-autofocus': '' });
  const go = () => { const v = input.value.trim(); if (!v) return; closeSheet(); openShareInput(v); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('打开分享的行程', '先预览，不覆盖你的行程'), input,
    h('button', { class: 'btn btn-primary press', type: 'button', onclick: go }, '打开')));
}

/* ================= elevation ================= */
const ELEVKEY = 'drive-timeline-elevation-cache-v1';
const ELEV = store.get(ELEVKEY, {});
const elevKey = p => `${(+p.lat).toFixed(4)},${(+p.lon).toFixed(4)}`;
const elevOf = p => { const v = ELEV[elevKey(p)]; return Number.isFinite(v) ? v : null; };
let elevBusy = false;
const elevFailed = new Set();
function ensureElevations() {
  if (elevBusy) return;
  const p = S.stops.map(s => s.poi).find(p => elevOf(p) == null && !elevFailed.has(elevKey(p)));
  if (!p) return;
  const k = elevKey(p);
  elevBusy = true;
  API.elevation(p).then(m => { ELEV[k] = m; store.set(ELEVKEY, ELEV); }).catch(() => elevFailed.add(k)).finally(() => { elevBusy = false; renderAll(); });
}

/* ================= AI place review (Dots) ================= */
const REVKEY = 'drive-poi-review-v1', REV_TTL = 7 * 86400000;
let REV = store.get(REVKEY, {});
const revJobs = new Map();
const revKey = p => JSON.stringify([p.poiId || '', p.name || '', p.address || '', (+p.lat).toFixed(4), (+p.lon).toFixed(4)]);
const CAT = { scenic: '景区', hotel: '酒店民宿', restaurant: '餐馆' };
function categoryOf(p) {
  const name = String(p.name || ''), type = String(p.type || '');
  if (/风景名胜/.test(type) || /景区|景点|公园|古镇|古城|博物馆|纪念馆|遗址|寺|国家森林|湿地|观景|游客中心|峡谷|雅丹|草原|沙漠|瀑布|盐湖|翡翠湖|丹霞|雪山|冰川/.test(name)) return 'scenic';
  if (/住宿服务/.test(type) || /酒店|宾馆|民宿|客栈|旅馆|青旅|度假村/.test(name)) return 'hotel';
  if (/餐饮服务/.test(type) || /餐厅|餐馆|饭店|小吃|火锅|烧烤|面馆|咖啡|美食|菜馆|酒楼/.test(name)) return 'restaurant';
  return null;
}
function revFresh(p) { const e = REV[revKey(p)]; return e && e.review && Date.now() - e.createdAt < REV_TTL ? e : null; }
function requestReview(p, cat) {
  const id = revKey(p);
  if (revJobs.has(id) && !revJobs.get(id).err) return;
  const ctrl = new AbortController(), job = { ctrl, err: '' };
  revJobs.set(id, job); updateEditor();
  API.placeReview({ name: p.name, address: p.address || '', longitude: +p.lon, latitude: +p.lat }, cat, ctrl.signal).then(data => {
    const review = String(data && data.analysis && data.analysis.review || '').trim();
    if (!review) throw new Error('没有生成内容，请重试');
    REV[id] = { review, category: cat, generic: true, createdAt: Date.now() };
    REV = Object.fromEntries(Object.entries(REV).filter(([, v]) => Date.now() - v.createdAt < REV_TTL).sort((a, b) => b[1].createdAt - a[1].createdAt).slice(0, 60));
    store.set(REVKEY, REV);
    revJobs.delete(id);
  }).catch(e => { if (ctrl.signal.aborted) revJobs.delete(id); else job.err = e.message || '生成失败'; }).finally(() => updateEditor());
}
function splitReview(text) {
  let blocks = String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
  if (blocks.length === 1) blocks = blocks[0].split(/\n/).map(s => s.trim()).filter(Boolean);
  return { lead: (blocks[0] || '').replace(/^一句话结论[:：]\s*/, ''), rest: blocks.slice(1) };
}
function paintReview(box, r) {
  if (!r || r.skipped) { box.hidden = true; box._sig = ''; return; }
  box.hidden = false;
  const p = r.s.poi, id = revKey(p), entry = revFresh(p), job = revJobs.get(id);
  const state = entry ? 'done' : job ? (job.err ? 'error' : 'loading') : 'idle';
  const sig = `${id}|${state}|${box._cat || ''}`;
  if (box._sig === sig) return;
  box._sig = sig;
  if (box._id !== id) { box._id = id; box._cat = null; }
  const cat = box._cat || categoryOf(p) || 'scenic';
  const head = h('div', { class: 'rv-head' }, h('h3', {}, 'AI 点评'));
  if (state === 'done') {
    const { lead, rest } = splitReview(entry.review);
    const more = h('div', { class: 'rv-more', hidden: true }, ...rest.map(t => h('p', {}, t)));
    const toggle = rest.length ? h('button', { class: 'rv-link', type: 'button', 'aria-expanded': 'false', onclick: () => { more.hidden = !more.hidden; toggle.textContent = more.hidden ? '展开全部' : '收起'; toggle.setAttribute('aria-expanded', String(!more.hidden)); } }, '展开全部') : null;
    head.append(h('button', { class: 'rv-link', type: 'button', onclick: () => { delete REV[id]; store.set(REVKEY, REV); box._sig = ''; paintReview(box, r); } }, '清除'));
    fill(box, head, h('p', { class: 'rv-lead' }, lead), more, toggle, h('small', { class: 'rv-meta' }, `AI 生成于 ${new Date(entry.createdAt).toLocaleDateString('zh-CN')} · 价格和开放时间以现场为准`));
  } else if (state === 'loading') {
    head.append(h('button', { class: 'rv-link', type: 'button', onclick: () => job.ctrl.abort() }, '取消'));
    fill(box, head, h('p', { class: 'rv-wait' }, h('i', { class: 'spin', 'aria-hidden': 'true' }), '生成中，约半分钟'));
  } else {
    const chips = h('div', { class: 'chips' }, ...Object.keys(CAT).map(k => h('button', { class: 'chip press', type: 'button', 'aria-pressed': String(k === cat), onclick: () => { box._cat = k; box._sig = ''; paintReview(box, r); } }, CAT[k])));
    fill(box, head,
      state === 'error' ? h('p', { class: 'rv-err' }, job.err) : null,
      chips,
      h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => { revJobs.delete(id); requestReview(p, cat); } }, icon('spark', 18), state === 'error' ? '重试' : `生成${CAT[cat]}点评`));
  }
}

/* ================= AI trip review ================= */
const AIKEY = 'roadbook.ai.v1';
const AI = { loading: false, err: '', ctrl: null };
const bjIso = t => `${new Date((t - CN) * 60000 + 8 * 3600e3).toISOString().slice(0, 19)}+08:00`;
function buildAiTrip() {
  if (!SUM || !SUM.complete) return null;
  const act = P.filter((r, i) => i && !r.skipped);
  return {
    departureTime: bjIso(P[0].dep), startName: P[0].s.poi.name,
    summary: { distanceMeters: Math.round(SUM.km * 1000), drivingSeconds: SUM.drive * 60, stayMinutes: act.reduce((a, r) => a + (r.dep != null ? r.dep - r.arr : 0), 0), finalArrivalTime: bjIso(SUM.end) },
    stops: act.map(r => ({ id: r.id, name: r.s.poi.name, arrivalTime: bjIso(r.arr), departureTime: r.dep != null ? bjIso(r.dep) : null, stayMinutes: r.dep != null ? r.dep - r.arr : 0, elevationMeters: elevOf(r.s.poi), sunrise: hm(r.sun.sr), sunset: hm(r.sun.ss), photoState: r.ph.key })),
    segments: act.map(r => ({ fromStopId: r.from.i ? r.from.id : 'start', toStopId: r.id, fromName: r.from.s.poi.name, toName: r.s.poi.name, distanceMeters: Math.round(r.km * 1000), durationSeconds: r.drive * 60, departureTime: bjIso(r.legT), arrivalTime: bjIso(r.arr) }))
  };
}
async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function runAi() {
  const payload = buildAiTrip();
  if (!payload || AI.loading) return;
  const source = JSON.stringify(payload);
  AI.loading = true; AI.err = ''; AI.ctrl = new AbortController(); paintOverviews();
  try {
    const fp = await sha256(source);
    const data = await API.aiAnalysis(fp, payload, AI.ctrl.signal);
    if (data.fingerprint !== fp || !data.analysis) throw new Error('返回结果校验失败，请重试');
    store.set(AIKEY, { source, ids: S.stops.map(x => x.id), analysis: data.analysis, createdAt: Date.now() });
    toast('AI 总评已生成');
  } catch (e) { if (!AI.ctrl.signal.aborted) AI.err = e.message || '生成失败'; }
  finally { AI.loading = false; AI.ctrl = null; paintOverviews(); }
}
function paintOverviews() { renderDone(); if (WIDE.matches && !UI.sel) renderInspector(false); }
// 只认同一份行程的总评：站点有一半以上相同才算“改过的同一行程”。
function aiCache() {
  const c = store.get(AIKEY, null);
  if (!c || !c.analysis || !Array.isArray(c.ids)) return null;
  const ids = new Set(S.stops.map(x => x.id)), same = c.ids.filter(id => ids.has(id)).length;
  return same * 2 >= Math.max(c.ids.length, ids.size) ? c : null;
}
function aiPanel() {
  const payload = buildAiTrip(), cache = aiCache();
  const stale = cache && (!payload || cache.source !== JSON.stringify(payload));
  const sec = h('section', { class: 'panel ai' }, h('h3', {}, 'AI 行程总评'));
  if (AI.loading) {
    add(sec, h('p', { class: 'rv-wait' }, h('i', { class: 'spin', 'aria-hidden': 'true' }), '正在分析，约半分钟'), h('button', { class: 'btn btn-ghost btn-sm press', type: 'button', onclick: () => AI.ctrl && AI.ctrl.abort() }, '取消'));
    return sec;
  }
  const gen = h('button', { class: 'btn btn-primary press', type: 'button', disabled: !payload, onclick: runAi }, icon('spark', 18), cache && cache.analysis ? '重新生成' : '生成总评');
  if (!cache || !cache.analysis) {
    add(sec, h('p', {}, payload ? '按天总结驾驶强度、风险和调整建议。' : '导航算完后可生成。'), AI.err ? h('p', { class: 'rv-err' }, AI.err) : null, gen);
    return sec;
  }
  const a = cache.analysis, stopName = id => { const r = findR(id); return r ? r.s.poi.name : ''; };
  const goto = id => findR(id) ? h('button', { class: 'rv-link', type: 'button', onclick: () => jumpTo('stop:' + id) }, `查看${stopName(id)}`) : null;
  add(sec, 
    stale ? h('p', { class: 'ai-stale' }, '行程已修改，这是之前的总评。') : null,
    h('p', { class: 'ai-head' }, a.headline), h('p', {}, a.overview),
    a.daySummaries && a.daySummaries.length ? h('div', { class: 'ai-list' }, ...a.daySummaries.map(d => h('div', { class: 'ai-day lv-' + d.level }, h('b', {}, d.date), h('span', {}, `${d.title}：${d.summary}`)))) : null,
    a.risks && a.risks.length ? h('div', { class: 'ai-list' }, h('h4', {}, '风险'), ...a.risks.map(x => h('div', { class: 'ai-risk sv-' + x.severity }, h('p', {}, x.message), x.suggestion ? h('small', {}, x.suggestion) : null, x.stopId ? goto(x.stopId) : null))) : null,
    a.suggestions && a.suggestions.length ? h('div', { class: 'ai-list' }, h('h4', {}, '建议'), ...a.suggestions.map(x => h('div', { class: 'ai-sug' }, h('b', {}, x.title), h('p', {}, x.detail), x.stopId ? goto(x.stopId) : null))) : null,
    h('small', { class: 'rv-meta' }, `AI 生成 · ${new Date(cache.createdAt).toLocaleDateString('zh-CN')}`),
    AI.err ? h('p', { class: 'rv-err' }, AI.err) : null, gen);
  return sec;
}
const aiFresh = () => { const payload = buildAiTrip(), cache = aiCache(); return payload && cache && cache.analysis && cache.source === JSON.stringify(payload) ? cache.analysis : null; };

/* ================= share sheet: code, link, long image ================= */
const shareCodes = new Map();
let posterUrl = null;
function buildShare() {
  const c = toCompact(S, true), has = c && c.d.length > 0;
  if (!has) { fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('分享', ''), h('p', { class: 'note' }, '先添加目的地。'))); return; }
  const key = JSON.stringify(c);
  const codeBox = h('div', { class: 'stack g10' });
  const paintCode = (state, err) => {
    const got = shareCodes.get(key);
    if (got && got.expiresAt > Date.now() + 60000) {
      const link = codeLink(got.code);
      fill(codeBox, 
        h('div', { class: 'sharecode' }, h('strong', { class: 'mono' }, got.code.slice(0, 3) + ' ' + got.code.slice(3)), h('span', {}, '7 天内有效')),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-primary press', type: 'button', onclick: () => copyText(link, '链接已复制') }, icon('copy', 18), '复制链接'),
          h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => copyText(got.code, '分享码已复制') }, '复制分享码')),
        navigator.share ? h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => navigator.share({ title: tripName(), text: `${tripName()} · 时光路书`, url: link }).catch(() => {}) }, icon('share', 18), '发送给…') : null);
      return;
    }
    const gen = h('button', { class: 'btn btn-primary press', type: 'button', disabled: state === 'loading', onclick: async () => {
      paintCode('loading');
      try { shareCodes.set(key, await API.createShareCode(c)); paintCode(); buzz(8); }
      catch (e) { paintCode('error', e.message); }
    } }, state === 'loading' ? [h('i', { class: 'spin', 'aria-hidden': 'true' }), '正在生成'] : '生成分享码');
    fill(codeBox, gen,
      err ? h('p', { class: 'rv-err' }, `${err}。可以改用完整链接。`) : null,
      h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => copyText(shareLink(c), '完整链接已复制') }, '复制完整链接'));
  };
  paintCode();

  const optMap = h('button', { class: 'chip press', type: 'button', 'aria-pressed': 'true' }, '地图');
  const optAi = aiFresh() ? h('button', { class: 'chip press', type: 'button', 'aria-pressed': 'false' }, 'AI 总评') : null;
  [optMap, optAi].forEach(b => b && b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  const imgBox = h('div', { class: 'stack g10' });
  const make = h('button', { class: 'btn btn-accent press', type: 'button', onclick: async () => {
    make.disabled = true; make.replaceChildren(h('i', { class: 'spin', 'aria-hidden': 'true' }), '正在生成');
    try {
      const blob = await drawPoster({ map: optMap.getAttribute('aria-pressed') === 'true', ai: optAi && optAi.getAttribute('aria-pressed') === 'true' ? aiFresh() : null, code: (shareCodes.get(key) || {}).code });
      if (posterUrl) URL.revokeObjectURL(posterUrl);
      posterUrl = URL.createObjectURL(blob);
      const fname = `${tripName().replace(/[\\/:*?"<>|]/g, '')}.png`;
      const file = new File([blob], fname, { type: 'image/png' });
      const canShare = navigator.canShare && navigator.canShare({ files: [file] });
      fill(imgBox, 
        h('div', { class: 'poster' }, h('img', { src: posterUrl, alt: `${tripName()} 行程长图` })),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn btn-primary press', href: posterUrl, download: fname }, '保存图片'),
          canShare ? h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => navigator.share({ files: [file], title: tripName() }).catch(() => {}) }, icon('share', 18), '发送给…') : null),
        matchMedia('(pointer: coarse)').matches ? h('p', { class: 'lbl' }, '也可以长按图片保存到相册') : null);
      buzz(8);
    } catch (e) { fill(imgBox, h('p', { class: 'rv-err' }, e.message || '长图生成失败')); }
    make.disabled = false; make.replaceChildren('重新生成');
  } }, '生成长图');

  fill(sheetBody, h('div', { class: 'stack g14' }, sheetHead('分享', ''),
    h('h3', { class: 'sh-sec' }, '链接与分享码'), codeBox,
    h('h3', { class: 'sh-sec' }, '长图'), h('div', { class: 'chips' }, optMap, optAi), make, imgBox,
    h('button', { class: 'btn btn-ghost press', type: 'button', onclick: () => copyText(itineraryText(), '行程文字已复制') }, icon('copy', 18), '复制行程文字')));
}

/* ----- long image, drawn directly on canvas ----- */
async function drawPoster(opt) {
  const W = 1080, M = 64, IW = W - M * 2;
  const C = { bg: '#F2F3EE', card: '#FFFFFF', ink: '#15191E', ink2: '#3B424B', ink3: '#5C636D', line: '#DCDFD7', accent: '#B4640F', warnBg: '#FFF4E2', warnInk: '#7A4306', nightBg: '#E6E9F3', nightInk: '#283353', route: '#2F6FD1', mapBg: '#E3E7DE' };
  const SANS = '-apple-system,"PingFang SC","HarmonyOS Sans SC","MiSans","Noto Sans SC","Microsoft YaHei",sans-serif', SERIF = SANS, MONO = 'ui-rounded,' + SANS;
  const rows = buildRows(P), d0 = SUM.d0;
  const mctx = document.createElement('canvas').getContext('2d');
  const wrap = (text, font, maxW) => {
    mctx.font = font; const out = []; let line = '';
    for (const ch of String(text)) { if (ch === '\n') { out.push(line); line = ''; continue; } if (mctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch; }
    if (line) out.push(line); return out.length ? out : [''];
  };
  const ops = []; let y = 0;
  const op = f => ops.push(f);
  const rr = (ctx, x, yy, w, hh, r) => { ctx.beginPath(); ctx.moveTo(x + r, yy); ctx.arcTo(x + w, yy, x + w, yy + hh, r); ctx.arcTo(x + w, yy + hh, x, yy + hh, r); ctx.arcTo(x, yy + hh, x, yy, r); ctx.arcTo(x, yy, x + w, yy, r); ctx.closePath(); };
  const text = (t, x, yy, font, color, align) => op(ctx => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, x, yy); });
  const para = (t, font, color, lh, x = M, maxW = IW) => { wrap(t, font, maxW).forEach(l => { y += lh; text(l, x, y, font, color); }); };

  y = 80; text('时光路书 · ROADBOOK', M, y, `500 22px ${SANS}`, C.ink3);
  y += 8; para(tripName(), `700 64px ${SERIF}`, C.ink, 82);
  y += 14; para(`${md(P[0].day)} ${wk(P[0].day)} ${hm(P[0].dep)} 从${P[0].s.poi.name}出发 · ${SUM.days} 天`, `400 26px ${SANS}`, C.ink2, 38);
  y += 28;
  { const top = y, stats = [['天数', `${SUM.days}天`], ['里程', `${fmtKm(SUM.km)} km`], ['驾驶', dur(SUM.drive)], ['最终抵达', `${md(dayOf(SUM.end))} ${hm(SUM.end)}`]], cw = IW / 4;
    op(ctx => { rr(ctx, M, top, IW, 128, 22); ctx.fillStyle = C.card; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke(); for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(M + cw * i, top + 24); ctx.lineTo(M + cw * i, top + 104); ctx.stroke(); } });
    stats.forEach(([k, v], i) => { text(k, M + cw * i + cw / 2, top + 50, `400 22px ${SANS}`, C.ink3, 'center'); text(v, M + cw * i + cw / 2, top + 96, `500 ${v.length > 9 ? 26 : 32}px ${i === 2 ? SANS : MONO}`, C.ink, 'center'); });
    y = top + 128 + 36; }

  if (opt.map) {
    const mapH = Math.round(IW * 440 / 1000), top = y, img = await posterMap().catch(() => null);
    op(ctx => {
      ctx.save(); rr(ctx, M, top, IW, mapH, 22); ctx.clip();
      ctx.fillStyle = C.mapBg; ctx.fillRect(M, top, IW, mapH);
      if (img && img.image) ctx.drawImage(img.image, M, top, IW, mapH);
      if (img) {
        const s = IW / 1000;
        ctx.lineJoin = ctx.lineCap = 'round';
        img.paths.forEach(pth => { if (pth.length < 2) return; ctx.beginPath(); pth.forEach(([px, py], i) => i ? ctx.lineTo(M + px * s, top + py * s) : ctx.moveTo(M + px * s, top + py * s)); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 11; ctx.stroke(); ctx.strokeStyle = C.route; ctx.lineWidth = 6; ctx.stroke(); });
        img.markers.forEach(({ label, point: [px, py] }) => { const x = M + px * s, yy = top + py * s; ctx.beginPath(); ctx.arc(x, yy, 19, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = C.ink; ctx.stroke(); ctx.fillStyle = C.ink; ctx.font = `500 16px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, yy + 1); });
      }
      ctx.restore();
    });
    y = top + mapH + 36;
  }

  if (SUM.warns.length) {
    const lines = SUM.warns.map(w => wrap('· ' + w.text, `400 24px ${SANS}`, IW - 56));
    const hh = 64 + lines.reduce((a, l) => a + l.length * 36, 0) + 18, top = y;
    op(ctx => { rr(ctx, M, top, IW, hh, 20); ctx.fillStyle = C.warnBg; ctx.fill(); });
    text(`${SUM.warns.length} 处需要留意`, M + 28, top + 46, `700 26px ${SANS}`, C.warnInk);
    let yy = top + 58; lines.forEach(ls => ls.forEach(l => { yy += 36; text(l, M + 28, yy, `400 24px ${SANS}`, C.warnInk); }));
    y = top + hh + 36;
  }

  if (opt.ai) {
    const head = wrap(opt.ai.headline, `700 28px ${SANS}`, IW - 56), body = wrap(opt.ai.overview, `400 24px ${SANS}`, IW - 56);
    const hh = 70 + head.length * 40 + body.length * 36 + 24, top = y;
    op(ctx => { rr(ctx, M, top, IW, hh, 20); ctx.fillStyle = C.card; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke(); });
    text('AI 总评', M + 28, top + 44, `500 22px ${SANS}`, C.ink3);
    let yy = top + 50; head.forEach(l => { yy += 40; text(l, M + 28, yy, `700 28px ${SANS}`, C.ink); }); body.forEach(l => { yy += 36; text(l, M + 28, yy, `400 24px ${SANS}`, C.ink2); });
    y = top + hh + 36;
  }

  const TX = M + 112, RX = M + 136, CX = M + 170, CW = W - M - CX;
  for (const d of rows) {
    if (d.type === 'day') {
      y += 34; const st = SUM.ds[d.d] || { drive: 0, km: 0 };
      text(`第${d.d - d0 + 1}天`, M, y + 36, `700 40px ${SERIF}`, C.ink);
      text(`${md(d.d)} ${wk(d.d)}`, M + 150, y + 34, `500 24px ${MONO}`, C.ink3);
      if (st.drive) text(`驾驶 ${dur(st.drive)} · ${fmtKm(st.km)} km`, W - M, y + 34, `400 22px ${SANS}`, st.drive > 480 ? C.warnInk : C.ink3, 'right');
      y += 64;
    } else if (d.type === 'dep') {
      const top = y;
      text(hm(d.t), TX, top + 32, `500 26px ${MONO}`, C.ink, 'right');
      op(ctx => { ctx.beginPath(); ctx.arc(RX, top + 24, 9, 0, Math.PI * 2); ctx.fillStyle = C.bg; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = C.ink; ctx.stroke(); });
      text(`从${d.name}出发`, CX, top + 32, `400 24px ${SANS}`, C.ink2);
      y += 50;
    } else if (d.type === 'leg') {
      if (d.r.unknown) continue;
      const top = y;
      op(ctx => { ctx.setLineDash([6, 8]); ctx.beginPath(); ctx.moveTo(RX, top + 2); ctx.lineTo(RX, top + 46); ctx.strokeStyle = '#B9BEB4'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); });
      text(`${fmtKm(d.r.km)} km · ${dur(d.r.drive)}`, CX, top + 32, `400 22px ${SANS}`, C.ink3);
      if (d.r.dark > 0) { mctx.font = `400 22px ${SANS}`; const x = CX + mctx.measureText(`${fmtKm(d.r.km)} km · ${dur(d.r.drive)}`).width + 16; text(`天黑驾驶 ${dur(d.r.dark)}`, x, top + 32, `700 20px ${SANS}`, C.warnInk); }
      y += 48;
    } else if (d.type === 'stop') {
      const r = d.r;
      if (r.skipped || r.unknown) continue;
      const name = wrap(r.s.poi.name, `700 30px ${SANS}`, CW - 48);
      const sub = r.last ? '终点' : r.overnight ? `过夜 · 次日 ${hm(r.dep)} 出发 · ${r.s.lodging ? '已订住宿' : '未订住宿'}` : r.s.min ? `停留 ${dur(r.s.min)} · ${hm(r.dep)} 出发` : '不停留';
      const hh = 34 + name.length * 40 + 40, top = y + 6, elev = elevOf(r.s.poi);
      text(hm(r.arr), TX, top + 44, `500 30px ${MONO}`, C.ink, 'right');
      op(ctx => { ctx.beginPath(); ctx.arc(RX, top + 34, 11, 0, Math.PI * 2); ctx.fillStyle = r.ph.color; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = C.bg; ctx.stroke(); rr(ctx, CX, top, CW, hh, 18); ctx.fillStyle = C.card; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke(); });
      let yy = top + 8; name.forEach(l => { yy += 40; text(l, CX + 24, yy, `700 30px ${SANS}`, C.ink); });
      text(`${r.ph.label} · ${sub}${elev != null && elev >= 2500 ? ` · 海拔 ${fmtKm(elev)} m` : ''}`, CX + 24, yy + 38, `400 22px ${SANS}`, C.ink3);
      y = top + hh + 6;
    }
  }
  y += 40;
  { const top = y;
    op(ctx => { ctx.beginPath(); ctx.moveTo(M, top); ctx.lineTo(W - M, top); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke(); });
    text('路线与时长来自高德驾车导航，不含休息与临时路况', M, top + 50, `400 20px ${SANS}`, C.ink3);
    text(opt.code ? `分享码 ${opt.code} · road.ox88.work` : 'road.ox88.work', W - M, top + 50, `500 20px ${MONO}`, C.ink2, 'right');
    y = top + 90; }

  // iOS Safari 单张画布上限约 1670 万像素，超长行程整体缩小。
  const scale = Math.min(1, 15000 / y), canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale); canvas.height = Math.round(y * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, y);
  ops.forEach(f => { ctx.save(); f(ctx); ctx.restore(); });
  return new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('长图生成失败')), 'image/png'));
}
// 用 Web 墨卡托把道路轨迹投到 1000×440 的高德静态底图上（与 Worker 的 /api/static-map 尺寸一致）。
async function posterMap() {
  const merc = ([lng, lat]) => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2];
  const act = P.filter(r => !r.skipped && !r.unknown);
  const paths = act.filter(r => r.i).map(r => (r.poly && r.poly.length >= 2 ? r.poly : [[r.from.s.poi.lon, r.from.s.poi.lat], [r.s.poi.lon, r.s.poi.lat]]).map(merc));
  const pins = pinList().filter(o => !o.r.unknown).map(o => ({ label: o.lbl.split('/')[0], point: merc([o.r.s.poi.lon, o.r.s.poi.lat]) }));
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  [...paths.flat(), ...pins.map(p => p.point)].forEach(([x, yy]) => { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, yy); d = Math.max(d, yy); });
  if (!Number.isFinite(a)) throw new Error('没有可画的路线');
  const zoom = Math.min(13, Math.floor(Math.log2(Math.min(860 / Math.max(c - a, 1e-9), 340 / Math.max(d - b, 1e-9)) / 256)));
  const cx = (a + c) / 2, cy = (b + d) / 2, world = 256 * 2 ** zoom;
  const px = ([x, yy]) => [500 + (x - cx) * world, 220 + (yy - cy) * world];
  const center = [+(cx * 360 - 180).toFixed(6), +(Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180 / Math.PI).toFixed(6)];
  const out = { paths: paths.map(p => p.map(px)), markers: pins.map(p => ({ label: p.label, point: px(p.point) })), image: null };
  if (zoom >= 3) {
    try {
      const first = act[0].s.poi, last = act[act.length - 1].s.poi;
      const blob = await API.staticMap(JSON.stringify({ center, zoom, path: [[first.lon, first.lat], [last.lon, last.lat]] }));
      const img = new Image(), url = URL.createObjectURL(blob);
      img.src = url; await img.decode(); URL.revokeObjectURL(url);
      if (Math.abs(img.naturalWidth / img.naturalHeight - 1000 / 440) < 0.02) out.image = img;
    } catch (e) { /* 底图不可用时只画道路轨迹 */ }
  }
  return out;
}

/* ================= wiring ================= */
function renderAll() {
  P = plan();
  ensureRoutes();
  SUM = summarize(P);
  renderHeader(); renderWarnings(); renderTimeline();
  if (mapVisible()) renderMap(false);
  renderDone();
  if (WIDE.matches) renderInspector(false);
  else if (sheetMode === 'stop') updateEditor();
  if (sheetMode === 'depart') updateDepart();
  if (sheetMode === 'reorder' && !dragging) renderReorder();
  renderPreviewBar();
  ensureElevations();
  if (S.stops.length) { setSky(P[0].ph.key); syncScroll(); }
}
$('#undoBtn').append(icon('undo', 20));
$('#shareBtn').append(icon('share', 20));
$('#moreBtn').append(icon('more', 20));
$('#reorderBtn').append(icon('reorder', 18), '调整顺序');
$('#addBtn').append(icon('plus', 18), '添加地点');
const tabFace = t => [icon(t === 'trip' ? 'list' : t === 'map' ? 'map' : 'overview', 24), t === 'trip' ? '行程' : t === 'map' ? '地图' : '总览'];
$$('.tab').forEach(b => { b.append(...tabFace(b.dataset.tab)); b.addEventListener('click', () => setTab(b.dataset.tab)); });
$('#tabClone').append(...TABS.map(t => h('span', { class: 'tab' }, ...tabFace(t))));
$('#addFab').append(icon('plus', 26));
$('#addFab').addEventListener('click', () => openSheet('add'));
$('#undoBtn').addEventListener('click', undo);
$('#moreBtn').addEventListener('click', openMenu);
$('#departChip').addEventListener('click', () => openSheet('depart'));
$('#reorderBtn').addEventListener('click', () => openSheet('reorder'));
$('#addBtn').addEventListener('click', () => openSheet('add'));
$('#pickOrigin').addEventListener('click', () => openSheet('add', { origin: true }));
$('#loadSample').addEventListener('click', () => openSheet('samples'));
$('#openCode').addEventListener('click', () => openSheet('import'));
$('#pvAdopt').addEventListener('click', () => leavePreview(true));
$('#pvLeave').addEventListener('click', () => leavePreview(false));
$('#shareBtn').addEventListener('click', () => openSheet('share'));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (menu) { closeMenu(); $('#moreBtn').focus(); } else if (sheetOpen) closeSheet(); else if (openSwipe) closeSwipe(); else if (WIDE.matches && UI.sel) deselect(); return; }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest('input,textarea')) { e.preventDefault(); undo(); }
});
let wasWide = WIDE.matches;
WIDE.addEventListener('change', () => {
  const w = WIDE.matches;
  if (w === wasWide) return;
  wasWide = w;
  if (sheetOpen) closeSheet();
  app.classList.remove('collapsed', 'stuck'); root.classList.remove('deep');
  if (!w) { $('#inspector').replaceChildren(); UI.sel = null; renderSelection(); renderDone(); }
  renderInspector(false);
  if (mapVisible()) renderMap(false);
});
let rz = 0;
let vw = innerWidth, vh = innerHeight;
addEventListener('resize', () => {
  // Safari 收起地址栏也会触发 resize，这种小变化不用重画地图
  const minor = !WIDE.matches && innerWidth === vw && Math.abs(innerHeight - vh) < 120;
  if (!minor) { vw = innerWidth; vh = innerHeight; }
  cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { holdMap(); if (!minor && mapVisible()) renderMap(false); syncScroll(); });
});

renderAll();
if (WIDE.matches) renderMap(true);
lens($('.top-actions')); lens($('#mapDock'));
if (WIDE.matches) { lens($('#paneTrip'), { blur: 16, bezel: 26, power: 70 }); lens($('#inspector'), { blur: 16, bezel: 26, power: 70 }); }
if (migratedNotice) save();
bootShared();
})();
