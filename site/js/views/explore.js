// Explore: everywhere you can fly from Chicago, on a sectional-chart map and by region.
import { S, save, state } from '../store.js';
import { DB, bestByDest, belowPct, place, REGION_ORDER } from '../data.js';
import { esc, money, today, offset, daysBetween } from '../fmt.js';
import { photoCard, rerender, icon } from '../ui.js';
import { searchBar, bindSearchBar, searchDates } from './search.js';

const INTERESTS = [['beach', 'Beach'], ['warm', 'Warm in winter'], ['nature', 'Nature'], ['hiking', 'Hiking'], ['city', 'Big city'],
  ['food', 'Food'], ['nightlife', 'Nightlife'], ['culture', 'Culture'], ['ski', 'Skiing'], ['mountains', 'Mountains']];
const HOME = { lon: -87.75, lat: 41.88 };

function window_() {
  const s = S.search;
  if (s.to !== 'ANY' || s.when === 'cheapest') return { from: 0, to: 130, label: 'cheapest one-way fare, next four months' };
  const ds = searchDates(s);
  const a = offset(ds[0]), b = offset(ds[ds.length - 1]);
  return { from: a, to: b, label: ds.length === 1 ? 'cheapest one-way fare that day' : 'cheapest one-way fare in those dates' };
}

export function viewExplore() {
  const w = window_();
  const best = bestByDest({ from: w.from, to: w.to, nonstop: S.chips.nonstop, max: S.chips.under ? 100 : null });
  let list = [...best.entries()].map(([code, f]) => ({ code, f, p: place(code), pct: belowPct(code, f.price) }))
    .filter((x) => x.p.city && x.p.city !== x.code);
  const tagsPresent = new Set(list.flatMap((x) => x.p.tags));
  if (S.interest) list = list.filter((x) => x.p.tags.includes(S.interest));
  const groups = new Map();
  for (const x of list) { const g = groups.get(x.p.region) || []; g.push(x); groups.set(x.p.region, g); }
  const ordered = [...groups.entries()].sort((a, b) => REGION_ORDER.indexOf(a[0]) - REGION_ORDER.indexOf(b[0]));

  let panel = `<div class="page-head" style="padding-top:18px"><h1 style="font-size:1.5rem">Anywhere from Chicago</h1>
    <p style="margin-top:6px;font-size:.8125rem;color:var(--ink-3)">${list.length} destinations, ${esc(w.label)}</p></div>`;
  panel += searchBar('ANY');
  panel += `<div class="chips"><button class="chip" data-chip="under" aria-pressed="${S.chips.under}">Under $100</button><button class="chip" data-chip="nonstop" aria-pressed="${S.chips.nonstop}">Nonstop only</button>
    ${INTERESTS.filter(([k]) => tagsPresent.has(k)).map(([k, l]) => `<button class="chip" data-interest="${k}" aria-pressed="${S.interest === k}">${l}</button>`).join('')}</div>`;
  if (!list.length) panel += `<div class="empty" style="margin-top:20px"><b>Nothing here yet.</b><span>${S.interest || S.chips.under || S.chips.nonstop ? 'Try clearing a filter.' : 'Explore fills in as the scanner runs.'}</span></div>`;
  for (const [region, items] of ordered) {
    items.sort((a, b) => a.f.price - b.f.price);
    panel += `<div class="region-h">${esc(region)}<span>from ${money(items[0].f.price)}</span></div>
      <div class="ex-grid">${items.map((x) => photoCard(x.code, x.f, `#to/${x.code}`, { note: x.pct >= 8 ? `${x.pct}% below` : '' })).join('')}</div>`;
  }

  const html = `<div class="explore"><div class="map" id="map" aria-label="Map of fares from Chicago"><svg id="mapsvg" role="img"></svg>
      <div class="mapctl"><span>${list.length} places</span>
        <button data-view="near" aria-pressed="${(state.mapState?.view || 'near') === 'near'}">Near</button>
        <button data-view="fit" aria-pressed="${state.mapState?.view === 'fit'}">Fit</button>
        <button data-view="world" aria-pressed="${state.mapState?.view === 'world'}">World</button></div>
      <div class="mapcard" id="mapcard" hidden></div></div>
    <div class="panel">${panel}</div></div>`;
  return { html, bind: (root) => bind(root, list) };
}

function bind(root, list) {
  bindSearchBar(root);
  root.querySelectorAll('[data-chip]').forEach((b) => b.onclick = () => { S.chips[b.dataset.chip] = !S.chips[b.dataset.chip]; save(); rerender(); });
  root.querySelectorAll('[data-interest]').forEach((b) => b.onclick = () => { S.interest = S.interest === b.dataset.interest ? null : b.dataset.interest; save(); rerender(); });
  mapInit(root, list);
}

// ------------------------------------------------------------------- the map
let libs = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); }); }
async function loadLibs() {
  if (libs) return libs;
  await loadScript('vendor/d3-array.min.js');
  await loadScript('vendor/d3-geo.min.js');
  await loadScript('vendor/topojson-client.min.js');
  const [world, states] = await Promise.all([fetch('vendor/countries-110m.json').then((r) => r.json()), fetch('vendor/states-10m.json').then((r) => r.json())]);
  libs = {
    land: window.topojson.feature(world, world.objects.countries),
    states: window.topojson.mesh(states, states.objects.states, (a, b) => a !== b),
    grat: window.d3.geoGraticule10(),
  };
  return libs;
}

async function mapInit(root, list) {
  const el = root.querySelector('#map');
  const svg = root.querySelector('#mapsvg');
  if (!el || !svg) return;
  let L;
  try { L = await loadLibs(); } catch { svg.outerHTML = '<p class="loading" style="padding:20px">The map could not load.</p>'; return; }
  const d3 = window.d3;
  const W = () => el.clientWidth, H = () => el.clientHeight;
  const proj = d3.geoNaturalEarth1();
  const path = d3.geoPath(proj);
  const pts = list.filter((x) => x.p.lat != null && x.p.lon != null);
  const ms = state.mapState || { view: 'near' };
  state.mapState = ms;

  function fit(view) {
    ms.view = view;
    const pad = 28;
    if (view === 'world') proj.fitExtent([[pad, pad], [W() - pad, H() - pad]], { type: 'Sphere' });
    else {
      const near = view === 'near' ? pts.filter((x) => d3.geoDistance([x.p.lon, x.p.lat], [HOME.lon, HOME.lat]) < 0.55) : pts;
      const coords = (near.length > 3 ? near : pts).map((x) => [x.p.lon, x.p.lat]).concat([[HOME.lon, HOME.lat]]);
      proj.fitExtent([[pad + 20, pad + 20], [W() - pad - 20, H() - pad - 40]], { type: 'MultiPoint', coordinates: coords });
    }
    ms.scale = proj.scale(); ms.translate = proj.translate();
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  }
  if (ms.scale && ms.w === W()) { proj.scale(ms.scale).translate(ms.translate); } else fit(ms.view || 'near');
  ms.w = W();

  let selected = ms.selected || null;
  function draw() {
    const w = W(), h = H();
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const placed = [];
    const order = [...pts].sort((a, b) => ((b.pct || 0) >= 20) - ((a.pct || 0) >= 20) || a.f.price - b.f.price);
    let pins = '', dots = '';
    for (const x of order) {
      const xy = proj([x.p.lon, x.p.lat]);
      if (!xy || xy[0] < -20 || xy[1] < -20 || xy[0] > w + 20 || xy[1] > h + 20) continue;
      const label = money(x.f.price);
      const bw = label.length * 7 + 12, bh = 20;
      const r = [xy[0] - bw / 2, xy[1] - bh - 4, bw, bh];
      const hit = placed.some((q) => r[0] < q[0] + q[2] + 2 && r[0] + r[2] + 2 > q[0] && r[1] < q[1] + q[3] + 2 && r[1] + r[3] + 2 > q[1]);
      const sel = selected === x.code;
      if (hit && !sel) { dots += `<circle class="dot" cx="${xy[0].toFixed(1)}" cy="${xy[1].toFixed(1)}" r="2.6" data-code="${x.code}"/>`; continue; }
      placed.push(r);
      pins += `<g class="pin${(x.pct || 0) >= 20 ? ' deal' : ''}${sel ? ' sel' : ''}" data-code="${x.code}" transform="translate(${r[0].toFixed(1)},${r[1].toFixed(1)})" role="button" aria-label="${esc(x.p.city)} ${label}">
        <rect width="${bw}" height="${bh}" rx="6"/><text x="${bw / 2}" y="${bh / 2}">${label}</text></g>`;
    }
    const home = proj([HOME.lon, HOME.lat]);
    svg.innerHTML = `<path class="grat" d="${path(L.grat)}"/><path class="land" d="${path(L.land)}"/><path class="state" d="${path(L.states)}"/>${dots}
      ${home ? `<g class="home"><circle cx="${home[0]}" cy="${home[1]}" r="5.5"/><text x="${home[0] + 9}" y="${home[1] + 4}">CHICAGO</text></g>` : ''}${pins}`;
  }
  draw();

  const card = root.querySelector('#mapcard');
  function select(code) {
    selected = code; ms.selected = code; draw();
    const x = pts.find((p) => p.code === code);
    if (!x) { card.hidden = true; return; }
    card.innerHTML = photoCard(code, x.f, `#to/${code}`, { note: x.pct >= 8 ? `${x.pct}% below` : 'one way' });
    card.firstElementChild.style.aspectRatio = '16/10';
    card.hidden = false;
  }
  if (selected) select(selected);
  svg.addEventListener('click', (e) => {
    if (dragging) { dragging = false; return; }
    const g = e.target.closest('[data-code]');
    if (g) select(g.getAttribute('data-code')); else { selected = null; ms.selected = null; card.hidden = true; draw(); }
  });
  root.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { fit(b.dataset.view); draw(); });

  // drag to pan, wheel and pinch to zoom
  const pointers = new Map();
  let last = null, pinch0 = null, raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); ms.scale = proj.scale(); ms.translate = proj.translate(); }); };
  const zoomAt = (k, cx, cy) => {
    const s = proj.scale(), t = proj.translate();
    const ns = Math.max(80, Math.min(6000, s * k)), f = ns / s;
    proj.scale(ns).translate([cx - (cx - t[0]) * f, cy - (cy - t[1]) * f]);
    redraw();
  };
  let start = null, dragging = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.mapctl,.mapcard')) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    last = [e.clientX, e.clientY]; start = last; pinch0 = null; dragging = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    if (!dragging && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) {
      dragging = true;
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (!dragging && pointers.size < 2) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const rect = el.getBoundingClientRect();
      if (pinch0) zoomAt(d / pinch0, (a[0] + b[0]) / 2 - rect.left, (a[1] + b[1]) / 2 - rect.top);
      pinch0 = d; return;
    }
    if (!last) return;
    const t = proj.translate();
    proj.translate([t[0] + e.clientX - last[0], t[1] + e.clientY - last[1]]);
    last = [e.clientX, e.clientY];
    redraw();
  });
  const up = (e) => { pointers.delete(e.pointerId); if (!pointers.size) { last = null; pinch0 = null; } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (document.body.contains(el)) { fit(ms.view); draw(); ms.w = W(); } }, 150); });
}
