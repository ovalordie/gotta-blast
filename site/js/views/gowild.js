// GoWild: what Frontier is selling on the pass right now, and where the pass flies.
import { S, save } from '../store.js';
import { DB, place, gowildSeats, frontierNonstops, lastFrontierCheck } from '../data.js';
import { esc, money, clock, dur, ago, drel, plural, stopsText, today, addDays } from '../fmt.js';
import { icon, rerender } from '../ui.js';

export function viewGoWild() {
  const on = S.pass === true;
  let h = `<section class="page-head gw"><h1>GoWild</h1><div class="rule"></div>
    <p>${on ? 'Seats Frontier is selling on your pass right now, from Chicago. Nothing here is a guess: it is what Frontier\'s booking page showed on the last check.' : 'Frontier\'s all-you-can-fly pass. A cent a flight plus taxes, if you can travel on Frontier\'s terms.'}</p></section>`;
  if (!on) {
    h += `<button class="gwpass" data-pass>${''}<b>Frontier GoWild</b><span>Unlimited flights, you pay the taxes</span><em>Tap to turn on</em></button>
      <p class="prose" style="margin-top:12px">Have one? Turn it on and this tab becomes your booking window, and GoWild prices lead across the app.</p>`;
  } else {
    const t = lastFrontierCheck();
    h += `<span class="status-pill">${icon('check')}Frontier checked ${esc(ago(t))}</span>
      <button class="link" data-pass style="border:0;background:none;margin-left:10px;font-size:.8125rem">Turn pass off</button>`;
  }

  // ---- bookable now
  const seats = gowildSeats([0, 1]);
  const byDay = { [today()]: new Map(), [addDays(today(), 1)]: new Map() };
  for (const s of seats) {
    const m = byDay[s.itin.date]; if (!m) continue;
    const cur = m.get(s.code) || { code: s.code, flights: [] };
    cur.flights.push(s.itin); m.set(s.code, cur);
  }
  const sec = (iso, title) => {
    const list = [...byDay[iso].values()].map((x) => { x.flights.sort((a, b) => a.fr.gw - b.fr.gw || a.dep.localeCompare(b.dep)); return x; })
      .sort((a, b) => a.flights[0].fr.gw - b.flights[0].fr.gw || place(a.code).city.localeCompare(place(b.code).city));
    if (!list.length) return `<div class="empty"><b>No pass seats from Chicago ${title.toLowerCase()}, as of the last check.</b><span>Pass inventory moves through the day as seats appear and disappear until departure. The scanner checks again about every two hours.</span></div>`;
    return `<div class="rows">${list.map((x) => {
      const f = x.flights[0], p = place(x.code);
      const meta = `${f.from}–${f.to} ${clock(f.dep)}, ${stopsText(f.stops)}${x.flights.length > 1 ? `, ${plural(x.flights.length, 'flight')} open` : ''}`;
      return `<a class="gwrow" href="#to/${x.code}/gowild" data-day="${iso}"><span class="nm">${esc(p.city)}<small>${esc(p.sub)}</small></span><span class="meta">${esc(meta)}</span>
        <span class="px">${money(f.fr.gw, true)}</span><span class="pnote">${f.fr.gws ? `${f.fr.gws} seat${f.fr.gws > 1 ? 's' : ''} left` : 'seats open'}</span></a>`;
    }).join('')}</div>`;
  };
  h += `<div class="sec gw"><div><h2>Bookable now</h2><p>Pass seats for today and tomorrow, straight from Frontier's booking page.</p></div></div>`;
  h += `<p class="label" style="margin:0 0 6px">Today</p>${sec(today(), 'Today')}`;
  h += `<p class="label" style="margin:18px 0 6px">Tomorrow</p>${sec(addDays(today(), 1), 'Tomorrow')}`;

  // ---- your windows
  if (S.windows.length) {
    h += `<div class="sec gw"><div><h2>Windows you're waiting on</h2><p>Flights you asked to hear about when their pass seats go on sale.</p></div><a class="more" href="#alerts">Manage</a></div>`;
    h += `<div class="rows">${S.windows.slice(0, 4).map((w) => `<div class="gwrow"><span class="nm">${esc(place(w.code).city)}</span><span class="meta">${esc(`${w.o}–${w.d} ${drel(w.date)} ${clock(w.dep)}, ${w.fn}`)}</span><span class="px" style="color:var(--ink-2)">${esc(opensText(w))}</span></div>`).join('')}</div>`;
  }

  // ---- where it flies
  const ns = frontierNonstops();
  const dests = [...ns.keys()].map((c) => ({ c, p: place(c), from: ns.get(c) })).sort((a, b) => a.p.city.localeCompare(b.p.city));
  h += `<div class="sec gw"><div><h2>Where the pass flies from Chicago</h2><p>${plural(dests.length, 'nonstop destination')} on Frontier. Open one to see every Frontier flight and its pass window.</p></div><a class="more" href="#explore">On the map</a></div>`;
  if (dests.length) h += `<div class="grid2">${dests.map(({ c, p, from }) => `<a class="dest" href="#to/${c}/gowild"><b>${esc(p.city)}</b><span>${esc([p.sub, from.sort().join(' and '), p.domestic ? '' : '10-day window'].filter(Boolean).join(', '))}</span></a>`).join('')}</div>`;
  else h += `<div class="empty"><b>Still mapping Frontier's network.</b><span>Nonstop routes appear here after the scanner has checked them once.</span></div>`;

  // ---- what you are buying
  h += `<div class="sec gw"><div><h2>What you are actually buying</h2></div></div>
    <div class="facts">
      <div class="f"><span>The fare</span><span>1¢ per flight plus taxes; about $15 on a domestic nonstop</span></div>
      <div class="f"><span>When seats open</span><span>Midnight the day before, local time. International, 10 days before</span></div>
      <div class="f"><span>When they close</span><span>Close to departure, or when the pass seats are gone</span></div>
      <div class="f"><span>Booking earlier</span><span>An early-booking option, at higher fares. The app labels these</span></div>
      <div class="f"><span>Peak days</span><span>The 2027 pass has no blackout dates; designated peak days can cost more</span></div>
      <div class="f"><span>Bags</span><span>Extra, like any Frontier fare. Around $69 each way at booking</span></div>
    </div>
    <p class="prose">The pass is a bet on flexibility, not a discount on a trip you've already planned. You can't hold a pass seat months out, because Frontier doesn't sell one until the window opens. If your dates are fixed, buy a ticket. If "somewhere warm on Thursday" is a plan you'd act on, it's very hard to beat.</p>`;
  return { html: h, bind };
}

export function opensText(w) {
  const open = addDays(w.date, w.intl ? -10 : -1);
  const t = today();
  if (open <= t) return 'Open now';
  if (open === addDays(t, 1)) return 'Opens tonight';
  return `Opens 12am ${drel(open)}`;
}

function bind(root) {
  root.querySelectorAll('[data-pass]').forEach((b) => b.onclick = () => { S.pass = !S.pass; save(); rerender(); });
  root.querySelectorAll('[data-day]').forEach((a) => a.addEventListener('click', () => {
    S.search.when = 'exact'; S.search.out = a.dataset.day; S.search.trip = 'ow'; save();
  }));
}
