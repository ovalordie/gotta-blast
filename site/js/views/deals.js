// Deals: the best value out of Chicago right now, scored against what each route usually costs.
import { S, save } from '../store.js';
import { DB, bestByDest, belowPct, place, typical, gowildSeats } from '../data.js';
import { esc, money, fare, dur, stopsText, dshort, dmini, offset, plural } from '../fmt.js';
import { photo, photoCard, icon, rerender } from '../ui.js';
import { searchBar, bindSearchBar, openSearch } from './search.js';

const COLLECTIONS = [
  { tag: 'beach', title: 'Somewhere on a beach', sub: 'Sand within a few hours of a gate.' },
  { tag: 'warm', title: 'Warm in winter', sub: 'Where the forecast beats Chicago in January.', winter: true },
  { tag: 'city', title: 'Big-city weekends', sub: 'Food, nightlife and a skyline, short hops.' },
  { tag: 'mountains', title: 'Mountains and big skies', sub: 'Trailheads, ski towns and national parks.' },
];

export function viewDeals() {
  const best = bestByDest({ from: 0, to: 120, nonstop: S.chips.nonstop, max: S.chips.under ? 100 : null });
  const scored = [];
  for (const [code, f] of best) {
    const p = place(code);
    if (!p.city || p.city === code) continue;
    scored.push({ code, f, p, pct: belowPct(code, f.price) });
  }
  const byPct = scored.filter((x) => x.pct != null).sort((a, b) => b.pct - a.pct || a.f.price - b.f.price);
  const used = new Set();
  const take = (arr, n, pred = () => true) => {
    const out = [];
    for (const x of arr) { if (out.length >= n) break; if (used.has(x.code) || !pred(x)) continue; out.push(x); used.add(x.code); }
    return out;
  };
  const hero = take(byPct, 1, (x) => x.p.photo && x.pct >= 10)[0] || take(byPct, 1)[0] || take([...scored].sort((a, b) => a.f.price - b.f.price), 1)[0];
  const drops = take(byPct, 3, (x) => x.pct >= 10);
  const month = new Date().getMonth() + 1;
  const winter = month >= 11 || month <= 3;

  let h = `<section class="page-head" style="padding-top:18px">${searchBar()}</section>`;
  h += `<div class="chips"><button class="chip" data-anywhere aria-pressed="false">${S.search.to === 'ANY' ? 'Anywhere' : esc(place(S.search.to).city)}</button>
    <button class="chip" data-chip="under" aria-pressed="${S.chips.under}">Under $100</button>
    <button class="chip" data-chip="nonstop" aria-pressed="${S.chips.nonstop}">Nonstop only</button></div>`;

  if (S.pass === null) {
    h += `<div class="passq"><div class="t"><b>Got a Frontier GoWild pass?</b><span>An annual Frontier subscription: you pay only the taxes on each flight, about $15 domestic. If you have one, the app shows you the seats it can book.</span></div>
      <div class="seg" role="group" aria-label="GoWild pass"><button data-pass="1">Yes</button><button data-pass="0">No</button></div></div>`;
  } else if (S.pass) {
    const seats = gowildSeats([0, 1]);
    const dests = new Map();
    for (const s of seats) { const cur = dests.get(s.code); if (!cur || s.itin.fr.gw < cur.itin.fr.gw) dests.set(s.code, s); }
    if (dests.size) {
      const list = [...dests.values()].sort((a, b) => a.itin.fr.gw - b.itin.fr.gw || a.itin.date.localeCompare(b.itin.date));
      h += `<div class="sec gw"><div><h2>GoWild seats open now</h2><p>${plural(seats.length, 'flight')} to ${plural(dests.size, 'place')} today and tomorrow, straight from Frontier.</p></div><a class="more" href="#gowild">All seats</a></div>`;
      h += `<div class="cards">${list.slice(0, 5).map((s) => photoCard(s.code, { price: s.itin.fr.gw, date: s.itin.date }, `#to/${s.code}/gowild`, { gw: true, note: s.itin.fr.gws ? `${s.itin.fr.gws} left` : 'GoWild' })).join('')}</div>`;
    }
  }

  if (!scored.length) {
    h += `<div class="empty" style="margin-top:24px"><b>Nothing matches yet.</b><span>${S.chips.under || S.chips.nonstop ? 'Try clearing the filters above.' : 'The first scans are still filling in. Check back after the next run.'}</span></div>`;
    return { html: h, bind };
  }

  if (hero) {
    const t = typical(hero.code);
    h += `<div class="sec"><div><h2>Best value from Chicago</h2><p>Scored against what this route normally costs.</p></div></div>`;
    h += `<a class="hero" href="#to/${hero.code}">${photo(hero.code, true, true)}<span class="in"><span>
        <span class="when">${esc(dshort(hero.f.date).toUpperCase())}</span><h3>${esc(hero.p.city)}</h3>
        <div class="meta">${esc([hero.p.sub, hero.f.airline, stopsText(hero.f.stops), dur(hero.f.dur)].filter(Boolean).join(', '))}</div>
        ${hero.p.blurb ? `<div class="blurb">${esc(hero.p.blurb)}</div>` : ''}</span>
      <span class="fare"><b>${money(hero.f.price)}</b>${hero.pct >= 8 ? `<small class="deal">▼ ${hero.pct}% below typical</small>` : ''}${t ? `<small>usually ${money(t.lo)} to ${money(t.hi)} one way</small>` : '<small>one way</small>'}</span></span></a>`;
  }

  if (drops.length) {
    h += `<div class="sec"><div><h2>Biggest drops right now</h2><p>Fares furthest under their usual price.</p></div><a class="more" href="#explore">Explore all ${best.size}</a></div>`;
    h += `<div class="rows">${drops.map(row).join('')}</div>`;
  }

  for (const c of COLLECTIONS) {
    if (c.winter && !winter) continue;
    const pick = take([...scored].filter((x) => x.p.tags.includes(c.tag)).sort((a, b) => (b.pct || 0) - (a.pct || 0) || a.f.price - b.f.price), 5);
    if (pick.length < 3) continue;
    h += `<div class="sec"><div><h2>${c.title}</h2><p>${c.sub}</p></div></div>`;
    h += `<div class="cards">${pick.map((x) => photoCard(x.code, x.f, `#to/${x.code}`, { note: x.pct >= 8 ? `${x.pct}% below` : '' })).join('')}</div>`;
  }

  const far = take([...scored].filter((x) => !x.p.domestic && kmFromChicago(x.p) > 3000 && (x.f.stops || 0) <= 1 && (x.pct == null ? x.f.price < 600 : x.pct >= 5))
    .sort((a, b) => (b.pct || 0) - (a.pct || 0) || a.f.price - b.f.price), 4);
  if (far.length) {
    h += `<div class="sec"><div><h2>Worth the longer flight</h2><p>Farther afield, and still under the usual fare.</p></div></div>`;
    h += `<div class="rows">${far.map(row).join('')}</div>`;
  }
  const cheap = take([...scored].filter((x) => offset(x.f.date) <= 21).sort((a, b) => a.f.price - b.f.price), 4);
  if (cheap.length) {
    h += `<div class="sec"><div><h2>Cheapest in the next three weeks</h2><p>For when the trip is soon and the budget is small.</p></div></div>`;
    h += `<div class="rows">${cheap.map(row).join('')}</div>`;
  }
  return { html: h, bind };

  function row(x) {
    const meta = [x.f.airline, stopsText(x.f.stops), dur(x.f.dur), dmini(x.f.date)].filter(Boolean).join(', ');
    const note = x.pct >= 8 ? `<span class="good">${x.pct}% below typical</span>` : 'one way';
    return `<a class="row" href="#to/${x.code}"><span class="nm">${esc(x.p.city)}<small>${esc(x.p.sub)}</small></span>
      <span class="meta">${esc(meta)}</span><span class="px">${fare(x.f.price)}</span><span class="pnote">${note}</span></a>`;
  }
}

function kmFromChicago(p) {
  if (p.lat == null) return 0;
  const r = Math.PI / 180, la1 = 41.88 * r, la2 = p.lat * r, dl = (p.lon + 87.63) * r;
  return 6371 * Math.acos(Math.min(1, Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(dl)));
}

function bind(root) {
  bindSearchBar(root);
  root.querySelectorAll('[data-chip]').forEach((b) => b.onclick = () => { S.chips[b.dataset.chip] = !S.chips[b.dataset.chip]; save(); rerender(); });
  root.querySelector('[data-anywhere]')?.addEventListener('click', () => openSearch(null, 'to'));
  root.querySelectorAll('[data-pass]').forEach((b) => b.onclick = () => { S.pass = b.dataset.pass === '1'; save(); rerender(); });
}
