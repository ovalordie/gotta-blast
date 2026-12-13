// A route: every way from Chicago to one place, ranked, with the filters the prototype had.
import { S, save, resetFilters, state } from '../store.js';
import { DB, itins, place, typical, belowPct, exploreFare, dayFare, bestByDest } from '../data.js';
import { esc, money, fare, clock, dur, dshort, dmini, stopsText, today, addDays, daysBetween, offset, nextDayMark, plural, parts } from '../fmt.js';
import { icon, photo, dateStrip, openSheet, rerender } from '../ui.js';
import { searchBar, bindSearchBar, searchDates, LENGTHS } from './search.js';
import { trueCost, award, bagFee } from '../pricing.js';

const PAGE = 25;
let shown = PAGE;
let lastKey = '';

function gwWindowDays(code) { return place(code).domestic ? 1 : 10; }
const hhmm = (iso) => (iso ? +iso.slice(11, 13) * 60 + +iso.slice(14, 16) : 9999);
const depHour = (iso) => (iso ? +iso.slice(11, 13) : 12);

function legPrice(it, F) {
  const gw = it.fr && it.fr.gw != null ? it.fr.gw : null;
  if (F.fare === 'gowild') return gw != null ? { price: gw, gw: true } : null;
  if (F.fare === 'cash') return it.price != null ? { price: it.price, gw: false } : null;
  if (S.pass && gw != null && (it.price == null || gw < it.price)) return { price: gw, gw: true };
  return it.price != null ? { price: it.price, gw: false } : null;
}

function oneWays(code, dates, F) {
  const out = [];
  for (const iso of dates) {
    let priced = 0;
    for (const it of itins(code, iso, 'out')) {
      const lp = legPrice(it, F);
      if (!lp) continue;
      priced++;
      out.push({ kind: 'ow', legs: [it], price: lp.price, gw: lp.gw, date: iso, dur: it.dur, dep: it.dep });
    }
    if (!priced && F.fare !== 'gowild') {
      const e = exploreFare(code, iso);
      if (e) out.push({ kind: 'summary', legs: [], price: e.price, date: iso, dur: e.dur, stops: e.stops, airline: e.airline });
    }
  }
  return out;
}

function roundTrips(code, dates, s, F) {
  const [lo, hi] = LENGTHS[s.length] || LENGTHS.any;
  const pairs = [];
  if (s.when === 'exact' && s.out && s.ret) pairs.push([s.out, s.ret]);
  else for (const d1 of dates) for (let n = lo; n <= hi; n++) {
    const d2 = addDays(d1, n);
    if (s.length === 'weekend') { const w1 = parts(d1).wd, w2 = parts(d2).wd; if (![4, 5, 6].includes(w1) || ![0, 1].includes(w2)) continue; }
    pairs.push([d1, d2]);
  }
  const cache = {};
  const legs = (iso, dir) => (cache[iso + dir] ||= itins(code, iso, dir).map((it) => ({ it, lp: legPrice(it, F) })).filter((x) => x.lp).sort((a, b) => a.lp.price - b.lp.price).slice(0, 4));
  const out = [];
  for (const [d1, d2] of pairs.slice(0, 260)) {
    const o = legs(d1, 'out'); if (!o.length) continue;
    const b = legs(d2, 'back'); if (!b.length) continue;
    for (const x of o) for (const y of b) {
      out.push({ kind: 'rt', legs: [x.it, y.it], price: x.lp.price + y.lp.price, gw: x.lp.gw || y.lp.gw, gwBoth: x.lp.gw && y.lp.gw,
        date: d1, ret: d2, nights: daysBetween(d1, d2), dur: (x.it.dur || 0) + (y.it.dur || 0), dep: x.it.dep });
    }
  }
  return out;
}

function layovers(it) {
  if (!it.legs || it.legs.length < 2) return [];
  const out = [];
  for (let i = 1; i < it.legs.length; i++) out.push(Math.round((Date.parse(it.legs[i].dep) - Date.parse(it.legs[i - 1].arr)) / 60000));
  return out;
}
function passes(r, F) {
  if (r.kind === 'summary') {
    if (F.stops != null && F.stops !== 'any' && r.stops != null && r.stops > +F.stops) return false;
    if (F.maxPrice && r.price > F.maxPrice) return false;
    return !(F.airlines && F.airlines.length) && !(F.from && F.from.length) && !F.noOvernight;
  }
  if (F.maxPrice && r.price > F.maxPrice) return false;
  for (const [i, it] of r.legs.entries()) {
    if (F.stops != null && F.stops !== 'any' && it.stops > +F.stops) return false;
    if (F.maxDur && it.dur > F.maxDur * 60) return false;
    if (F.airlines && F.airlines.length && !it.airlines.some((a) => F.airlines.includes(a))) return false;
    if (F.avoid && F.avoid.length && it.via.some((v) => F.avoid.includes(v))) return false;
    if (F.noOvernight) { const h = depHour(it.dep); if (h >= 22 || h < 5 || nextDayMark(it.dep, it.arr)) return false; }
    if (F.layover && F.layover !== 'any') {
      const lays = layovers(it);
      if (F.layover === 'stopover') { if (!lays.some((m) => m >= 360)) return false; }
      else if (lays.some((m) => m > +F.layover * 60)) return false;
    }
    if (i === 0) {
      const h = depHour(it.dep);
      if (F.depFrom != null && h < F.depFrom) return false;
      if (F.depTo != null && h > F.depTo) return false;
      if (F.from && F.from.length && !F.from.includes(it.from)) return false;
    }
  }
  return true;
}

export function viewRoute(code, mode) {
  if (!code) return { html: '<p class="loading">No destination.</p>' };
  const s = S.search;
  if (s.to !== code) { s.to = code; save(); }
  const F = S.filters;
  const key = code + JSON.stringify(s) + JSON.stringify(F);
  if (key !== lastKey) { shown = PAGE; lastKey = key; }
  if (mode === 'gowild' && F.fare !== 'gowild') { F.fare = 'gowild'; save(); }
  const p = place(code);
  const t = typical(code);
  const dates = searchDates(s);
  let all = s.trip === 'rt' ? roundTrips(code, dates, s, F) : oneWays(code, dates, F);
  const pool = all;
  let res = all.filter((r) => passes(r, F));
  const fast = { out: fastestFor(res, 'out'), back: fastestFor(res, 'back') };
  for (const r of res) {
    r.deal = r.kind === 'rt' ? null : belowPct(code, r.price);
    if (r.kind === 'rt' && t) r.deal = Math.round(((t.mid * 2 - r.price) / (t.mid * 2)) * 100);
    // no flight times for a summary, so it pays a small penalty for the uncertainty
    if (r.kind === 'summary') { r.cost = trueCost({ price: r.price, dur: r.dur, stops: r.stops, airlines: [r.airline] }, fast.out).total + 15; continue; }
    r.cost = r.legs.reduce((sum, it) => sum + trueCost({ ...it, price: legPrice(it, F)?.price ?? it.price }, fast[it.dir]).total, 0);
  }
  const sort = S.sort || 'best';
  const sorters = {
    best: (a, b) => a.cost - b.cost,
    cheapest: (a, b) => a.price - b.price || a.cost - b.cost,
    quickest: (a, b) => (a.dur || 1e9) - (b.dur || 1e9) || a.price - b.price,
    earliest: (a, b) => hhmm(a.dep) - hhmm(b.dep) || a.price - b.price,
    deal: (a, b) => (b.deal ?? -99) - (a.deal ?? -99) || a.price - b.price,
  };
  res.sort(sorters[sort] || sorters.best);
  const min = (fn) => res.reduce((m, r) => (fn(r) != null && (m == null || fn(r) < m) ? fn(r) : m), null);
  const cheapest = min((r) => r.price);
  const quickest = min((r) => (r.kind === 'summary' ? null : r.dur));
  const earliest = min((r) => (r.kind === 'summary' ? null : hhmm(r.dep)));
  const bestDeal = res.reduce((m, r) => (r.deal != null && (m == null || r.deal > m) ? r.deal : m), null);
  const tracked = S.tracked.some((x) => x.code === code);

  let h = `<section style="padding-top:18px">${searchBar(code)}</section>`;
  h += `<a class="back" href="#${state.from || 'deals'}">${icon('back')}Back</a>`;
  h += `<div class="route-title"><h1>Chicago → ${esc(p.city)}${p.sub ? `<span class="soft">, ${esc(p.sub)}</span>` : ''}</h1>
    <button class="iconbtn" data-track aria-pressed="${tracked}" aria-label="${tracked ? 'Stop tracking this route' : 'Track this route'}" title="${tracked ? 'Tracking' : 'Track this route'}">${icon('bell')}</button></div>`;
  if (p.photo || p.blurb) {
    h += `<div class="route-photo">${photo(code, true, true)}<div class="in">${esc(p.blurb || '')}${t ? `<small>One way usually ${money(t.lo)} to ${money(t.hi)}</small>` : ''}</div></div>`;
  }

  // dates
  const priceFor = (dir) => (iso) => {
    const f = dayFare(code, iso, dir);
    if (!f) return null;
    const cls = t && f.price <= t.lo ? 'good' : '';
    return { text: money(f.price), cls };
  };
  const sel = s.when === 'exact' ? s.out : null;
  h += `<div class="sec" style="margin:22px 0 0"><div><h2 style="font-size:1rem">${s.trip === 'rt' ? 'Going' : 'Departing'}</h2></div>
    <button class="more" data-alldates style="border:0;background:none">${s.when === 'cheapest' ? 'More dates' : 'All dates'}</button></div>`;
  h += dateStrip(sel, priceFor('out'), { key: 'out' });
  if (s.trip === 'rt') {
    h += `<div class="sec" style="margin:16px 0 0"><div><h2 style="font-size:1rem">Coming back</h2></div></div>`;
    h += dateStrip(s.when === 'exact' ? s.ret : null, priceFor('back'), { key: 'ret', start: addDays(s.out || today(), 1) });
  }

  h += `<div class="sorttabs" role="group" aria-label="Sort">
    ${tab('best', 'Best', 'true cost')}${tab('cheapest', 'Cheapest', cheapest != null ? money(cheapest) : '')}${tab('quickest', 'Quickest', quickest != null ? dur(quickest) : '')}
    ${tab('earliest', 'Earliest', earliest != null && earliest < 9999 ? clock(`2000-01-01T${String(Math.floor(earliest / 60)).padStart(2, '0')}:${String(earliest % 60).padStart(2, '0')}`) : '')}
    ${tab('deal', 'Deal', bestDeal != null && bestDeal > 0 ? `${bestDeal}% below` : '')}</div>`;
  h += `<p class="sortnote">${{ best: 'Balances price against travel time, stops, bags and departure hour.', cheapest: 'Lowest fare first.', quickest: 'Shortest time in the air and in airports.', earliest: 'Earliest departure in the day.', deal: 'Furthest under what this route usually costs.' }[sort]}</p>`;

  h += `<div class="layout"><aside class="filters" aria-label="Filters">${filtersHtml(pool, F)}</aside><div class="results">`;
  h += `<div class="rh"><span>${res.length ? `${plural(res.length, 'option')}` : 'No options'}${s.trip === 'rt' ? ', round trip' : ', one way'}, per person</span>
    <button class="btn sm filterbtn" data-filters style="margin-left:auto">${icon('filter')}Filters${activeFilters(F) ? ` (${activeFilters(F)})` : ''}</button></div>`;
  if (!res.length) h += emptyMessage(code, s, F, pool.length);
  h += res.slice(0, shown).map((r, i) => resultHtml(r, i, code)).join('');
  if (res.length > shown) h += `<div class="more-results"><button class="btn" data-more>Show ${Math.min(PAGE, res.length - shown)} more</button></div>`;
  if (s.trip === 'rt') h += `<p class="sortnote" style="margin-top:16px">Round trips are priced where both directions have been checked, which covers about the next two weeks. Each is two one-way tickets, so you can mix airlines.</p>`;
  h += '</div></div>';

  return { html: h, bind: (root) => bindRoute(root, code, res, pool) };

  function tab(k, label, sub) { return `<button data-sort="${k}" aria-pressed="${sort === k}"><b>${label}</b><small>${esc(sub || ' ')}</small></button>`; }
}

function fastestFor(res, dir) {
  let m = 1e9;
  for (const r of res) if (r.kind !== 'summary') for (const it of r.legs) if (it.dir === dir && it.dur && it.dur < m) m = it.dur;
  return m === 1e9 ? null : m;
}

function emptyMessage(code, s, F, poolCount) {
  if (poolCount && activeFilters(F)) return `<div class="empty" style="margin-top:14px"><b>Nothing passes these filters.</b><span>${poolCount} options are hidden. <button class="link" data-clear style="border:0;background:none;padding:0">Clear all filters</button></span></div>`;
  if (F.fare === 'gowild') return `<div class="empty" style="margin-top:14px"><b>No GoWild seats on these dates.</b><span>Domestic pass seats open at midnight the day before the flight (international, ten days before). Pick today or tomorrow, or set a reminder from a Frontier flight.</span></div>`;
  if (s.trip === 'rt') return `<div class="empty" style="margin-top:14px"><b>No round trips priced for these dates yet.</b><span>Return flights are checked about two weeks ahead. Try one way, or dates in the next two weeks.</span></div>`;
  return `<div class="empty" style="margin-top:14px"><b>No fares found for these dates yet.</b><span>The scanner may not have reached this route. Try other dates, or open it on Google Flights.</span></div>`;
}

function activeFilters(F) {
  let n = 0;
  if (F.stops && F.stops !== 'any') n++; if (F.maxPrice) n++; if (F.depFrom != null || F.depTo != null) n++; if (F.maxDur) n++;
  if (F.airlines && F.airlines.length) n++; if (F.avoid && F.avoid.length) n++; if (F.layover && F.layover !== 'any') n++;
  if (F.from && F.from.length) n++; if (F.fare && F.fare !== 'any') n++; if (F.noOvernight) n++;
  return n;
}

function filtersHtml(pool, F) {
  const airlines = new Map(), via = new Map(), from = new Map();
  let lo = Infinity, hi = 0;
  for (const r of pool) {
    lo = Math.min(lo, r.price); hi = Math.max(hi, r.price);
    for (const it of r.legs) {
      for (const a of it.airlines) if (!airlines.has(a) || r.price < airlines.get(a)) airlines.set(a, r.price);
      for (const v of it.via) via.set(v, (via.get(v) || 0) + 1);
      if (it.dir === 'out' && (!from.has(it.from) || r.price < from.get(it.from))) from.set(it.from, r.price);
    }
  }
  if (!isFinite(lo)) { lo = 0; hi = 0; }
  const maxP = F.maxPrice || Math.ceil(hi);
  const air = [...airlines.entries()].sort((a, b) => a[1] - b[1]).slice(0, 12);
  const vias = [...via.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  const chk = (group, val, label, extra, on) => `<label class="check"><input type="checkbox" data-fcheck="${group}" value="${esc(val)}" ${on ? 'checked' : ''}>${esc(label)}${extra ? `<span class="v">${extra}</span>` : ''}</label>`;
  const seg = (k, opts, cur) => `<div class="seg full">${opts.map(([v, l]) => `<button data-fseg="${k}" data-v="${v}" aria-pressed="${String(cur ?? opts[0][0]) === String(v)}">${l}</button>`).join('')}</div>`;
  return `<h3>Filters<button data-clear>Clear all</button></h3>
    <div class="fgroup"><div class="fh">Fare type</div>${seg('fare', [['any', 'Any'], ['cash', 'Cash'], ['gowild', 'GoWild']], F.fare || 'any')}</div>
    <div class="fgroup"><div class="fh">Stops</div>${seg('stops', [['any', 'Any'], ['0', 'Nonstop'], ['1', '1 stop']], F.stops || 'any')}</div>
    <div class="fgroup"><div class="fh">Price<span>${money(lo)} to ${money(maxP)}</span></div><input type="range" data-frange="maxPrice" min="${Math.floor(lo)}" max="${Math.ceil(hi) || 1}" step="1" value="${maxP}" aria-label="Maximum price"></div>
    <div class="fgroup"><div class="fh">Departure time<span>${F.depFrom != null || F.depTo != null ? `${hour(F.depFrom ?? 0)} to ${hour(F.depTo ?? 23)}` : 'any'}</span></div>
      <div class="dual"><span class="fill" style="left:${((F.depFrom ?? 0) / 23) * 100}%;right:${100 - ((F.depTo ?? 23) / 23) * 100}%"></span>
      <input type="range" data-frange="depFrom" min="0" max="23" value="${F.depFrom ?? 0}" aria-label="Earliest departure hour">
      <input type="range" data-frange="depTo" min="0" max="23" value="${F.depTo ?? 23}" aria-label="Latest departure hour"></div></div>
    <div class="fgroup"><div class="fh">Flight time<span>${F.maxDur ? `under ${F.maxDur}h` : 'any'}</span></div><input type="range" data-frange="maxDur" min="1" max="30" value="${F.maxDur || 30}" aria-label="Maximum flight time"></div>
    ${air.length ? `<div class="fgroup"><div class="fh">Airlines</div>${air.map(([a, p]) => chk('airlines', a, a, money(p), (F.airlines || []).includes(a))).join('')}</div>` : ''}
    ${vias.length ? `<div class="fgroup"><div class="fh">Avoid connecting in</div>${vias.map(([v]) => chk('avoid', v, `${place(v).city} (${v})`, '', (F.avoid || []).includes(v))).join('')}</div>` : ''}
    <div class="fgroup"><div class="fh">Layover</div><div class="chips" style="margin:0;padding:0;flex-wrap:wrap">
      ${[['any', 'Any'], ['2', 'Under 2h'], ['4', 'Under 4h'], ['stopover', 'City stopover 6h+']].map(([v, l]) => `<button class="chip" data-fseg="layover" data-v="${v}" aria-pressed="${(F.layover || 'any') === v}">${l}</button>`).join('')}</div>
      <p class="note">A six-hour stop in the right city is a bonus visit, long enough to get out and eat somewhere real.</p></div>
    ${from.size > 1 ? `<div class="fgroup"><div class="fh">Departure airport</div>${[...from.entries()].map(([a, p]) => chk('from', a, a === 'ORD' ? "Chicago O'Hare (ORD)" : a === 'MDW' ? 'Chicago Midway (MDW)' : a, money(p), (F.from || []).includes(a))).join('')}</div>` : ''}
    <div class="fgroup"><label class="check"><input type="checkbox" data-fbool="noOvernight" ${F.noOvernight ? 'checked' : ''}>No overnight flights</label></div>`;
}
const hour = (h) => `${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}`;

function resultHtml(r, i, code) {
  const n = String(i + 1).padStart(2, '0');
  if (r.kind === 'summary') {
    const link = googleLink(code, r.date);
    return `<a class="res" href="${link}" target="_blank" rel="noopener"><span class="n">${n}</span><span>
      <span class="when">${esc(dshort(r.date))}<small>cheapest found</small></span>
      <div class="seg-l"><div class="rt">${esc([r.airline, stopsText(r.stops), dur(r.dur)].filter(Boolean).join(', '))}</div></div>
      <div class="air">Flight times on Google Flights ${icon('ext')}</div></span>
      <span class="pr"><span><b>${fare(r.price)}</b><small>one way</small></span>${r.deal >= 8 ? `<span class="dl good">▼ ${r.deal}% below typical</span>` : ''}</span></a>`;
  }
  const when = r.kind === 'rt' ? `${dshort(r.date)} – ${dshort(r.ret)}<small>${plural(r.nights, 'night')}</small>` : `${dshort(r.date)}`;
  const segs = r.legs.map(segHtml).join('');
  const airlines = [...new Set(r.legs.flatMap((it) => it.airlines))].join(' / ');
  const lanes = [];
  for (const it of r.legs) {
    if (it.fr) {
      if (it.fr.gw != null) lanes.push(`<span class="lane gw">${r.kind === 'rt' ? (it.dir === 'out' ? 'Out ' : 'Back ') : ''}GoWild <b>${money(it.fr.gw, true)}</b>${it.fr.gws ? ` ${it.fr.gws} left` : ''}${offset(it.date) > gwWindowDays(code) ? ' early booking' : ''}</span>`);
      if (it.fr.dd && !S.dd && r.kind === 'ow') lanes.push(`<span class="lane">Discount Den <b>${money(it.fr.dd)}</b></span>`);
    }
    const a = award(it);
    if (a && Object.values(S.cards).some(Boolean) && a.ways.length && r.kind === 'ow') lanes.push(`<span class="lane pts">≈ <b>${Math.round(a.pts / 100) / 10}k</b> ${esc(a.label)}</span>`);
  }
  const cls = r.gw ? 'gw' : r.deal >= 15 ? 'deal' : '';
  const bags = r.legs.reduce((sum, it) => sum + bagFee(it), 0);
  const bagNote = bags ? `<small class="bagn">+${money(bags)} ${S.bags === 'checked' ? 'bag' : 'carry-on'}</small>` : '';
  return `<a class="res ${cls}" href="#trip" data-trip="${i}"><span class="bar"></span><span class="n">${n}</span><span>
    <span class="when">${when}</span>${segs}<div class="air">${esc(airlines)}</div>${lanes.length ? `<div class="lanes">${lanes.join('')}</div>` : ''}</span>
    <span class="pr"><span><b>${fare(r.price, r.gw)}</b><small>${r.gw ? (r.gwBoth || r.kind === 'ow' ? 'GoWild' : 'with GoWild') : r.kind === 'rt' ? 'round trip' : 'one way'}</small>${bagNote}</span>
    ${r.deal >= 8 ? `<span class="dl good">▼ ${r.deal}% below typical</span>` : ''}</span></a>`;
}
function segHtml(it) {
  const route = `${it.from}–${it.to}`;
  const bits = [route, dur(it.dur), it.stops ? `${stopsText(it.stops)} (${it.via.join(', ')})` : 'nonstop'];
  return `<div class="seg-l"><div class="tm">${clock(it.dep)}<span class="dash">–</span>${clock(it.arr)}${nextDayMark(it.dep, it.arr)}</div><div class="rt">${esc(bits.join(' · '))}</div></div>`;
}
export function googleLink(code, iso, dir = 'out') {
  const homes = DB.meta.homes;
  const varint = (n) => { const o = []; for (;;) { const b = n & 127; n >>>= 7; if (n) o.push(b | 128); else { o.push(b); return o; } } };
  const lf = (f, b) => varint((f << 3) | 2).concat(varint(b.length), b);
  const u8 = (s) => Array.from(new TextEncoder().encode(s));
  let fd = lf(2, u8(iso));
  const [orig, dest] = dir === 'out' ? [S.search.from === 'CHI' ? homes : [S.search.from], [code]] : [[code], homes];
  for (const c of orig) fd = fd.concat(lf(13, lf(2, u8(c))));
  for (const c of dest) fd = fd.concat(lf(14, lf(2, u8(c))));
  const info = lf(3, fd).concat([0x42, 1, 1, 0x48, 1, 0x98, 1, 2]);
  return 'https://www.google.com/travel/flights/search?tfs=' + encodeURIComponent(btoa(String.fromCharCode(...info))) + '&hl=en-US&curr=USD';
}

function bindRoute(root, code, res, pool) {
  bindSearchBar(root);
  const F = S.filters;
  root.querySelector('[data-track]').onclick = () => {
    const i = S.tracked.findIndex((x) => x.code === code);
    if (i >= 0) S.tracked.splice(i, 1);
    else { const b = bestByDest({ from: 0, to: 120 }).get(code); S.tracked.push({ code, created: Date.now(), price: b ? b.price : null, date: b ? b.date : null }); }
    save(); rerender();
  };
  root.querySelectorAll('[data-sort]').forEach((b) => b.onclick = () => { S.sort = b.dataset.sort; save(); rerender(); });
  root.querySelector('[data-alldates]').onclick = () => {
    if (S.search.when === 'cheapest') import('./search.js').then((m) => m.openSearch(() => rerender(false)));
    else { S.search.when = 'cheapest'; S.search.out = null; S.search.ret = null; save(); rerender(); }
  };
  root.querySelectorAll('[data-strip="out"] .day').forEach((b) => b.onclick = () => {
    const iso = b.dataset.iso, s = S.search;
    if (s.when === 'exact' && s.out === iso) { s.when = 'cheapest'; s.out = null; s.ret = null; }
    else { s.when = 'exact'; s.out = iso; if (s.trip === 'rt' && (!s.ret || s.ret <= iso)) s.ret = addDays(iso, 3); }
    save(); rerender();
  });
  root.querySelectorAll('[data-strip="ret"] .day').forEach((b) => b.onclick = () => {
    const s = S.search; s.when = 'exact'; if (!s.out) s.out = today(); s.ret = b.dataset.iso; save(); rerender();
  });
  root.querySelector('[data-more]')?.addEventListener('click', () => { shown += PAGE; rerender(); });
  root.querySelectorAll('[data-trip]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const r = res[+a.dataset.trip];
    state.trip = { code, legs: r.legs, price: r.price, gw: r.gw, kind: r.kind, deal: r.deal, nights: r.nights, fastest: { out: fastestFor(res, 'out'), back: fastestFor(res, 'back') } };
    location.hash = '#trip';
  }));
  root.querySelector('[data-filters]')?.addEventListener('click', () => {
    const sh = openSheet('Filters', `<div class="filters in-sheet" style="display:block;padding:0;border:0;background:none;position:static;max-height:none">${filtersHtml(pool, F)}</div>`,
      { foot: '<button class="btn primary block" data-close-f>Show results</button>' });
    wireFilters(sh, true);
    sh.querySelector('[data-close-f]').onclick = () => import('../ui.js').then((m) => { m.closeSheet(); rerender(); });
  });
  wireFilters(root, false);
}

function wireFilters(root, inSheet) {
  const F = S.filters;
  const apply = () => { save(); if (!inSheet) rerender(); else refreshSheetLabels(root); };
  root.querySelectorAll('[data-clear]').forEach((b) => b.onclick = () => { resetFilters(); if (inSheet) import('../ui.js').then((m) => m.closeSheet()); rerender(); });
  root.querySelectorAll('[data-fseg]').forEach((b) => b.onclick = () => {
    F[b.dataset.fseg] = b.dataset.v;
    root.querySelectorAll(`[data-fseg="${b.dataset.fseg}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    apply();
  });
  root.querySelectorAll('.dual').forEach((d) => {
    const [a, b] = d.querySelectorAll('input'), fill = d.querySelector('.fill');
    const sync = (e) => {
      if (+a.value > +b.value) { if (e.target === a) a.value = b.value; else b.value = a.value; }
      fill.style.left = `${(a.value / 23) * 100}%`; fill.style.right = `${100 - (b.value / 23) * 100}%`;
    };
    a.addEventListener('input', sync); b.addEventListener('input', sync);
  });
  root.querySelectorAll('[data-frange]').forEach((r) => r.onchange = () => {
    const k = r.dataset.frange, v = +r.value;
    if (k === 'maxPrice') F.maxPrice = v >= +r.max ? null : v;
    if (k === 'maxDur') F.maxDur = v >= 30 ? null : v;
    if (k === 'depFrom') F.depFrom = v <= 0 ? null : v;
    if (k === 'depTo') F.depTo = v >= 23 ? null : v;
    apply();
  });
  root.querySelectorAll('[data-fcheck]').forEach((c) => c.onchange = () => {
    const g = c.dataset.fcheck; F[g] = F[g] || [];
    if (c.checked) F[g].push(c.value); else F[g] = F[g].filter((x) => x !== c.value);
    apply();
  });
  root.querySelectorAll('[data-fbool]').forEach((c) => c.onchange = () => { F[c.dataset.fbool] = c.checked; apply(); });
}
function refreshSheetLabels() { /* labels refresh on close */ }
