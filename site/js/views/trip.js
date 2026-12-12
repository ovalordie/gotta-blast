// One trip: the itinerary, what it really costs once time and bags are in, and where to book.
import { S, save } from '../store.js';
import { DB, place } from '../data.js';
import { esc, money, clock, dur, dshort, stopsText, offset, nextDayMark, kpts } from '../fmt.js';
import { icon, rerender } from '../ui.js';
import { trueCost, award, affordable, bagFee, BAGS, airlineCode } from '../pricing.js';
import { googleLink } from './route.js';

function frontierLink(o, d, iso) {
  const [y, m, dd] = iso.split('-').map(Number);
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = `${MO[m - 1]} ${String(dd).padStart(2, '0')}, ${y}`;
  return `https://booking.flyfrontier.com/Flight/InternalSelect?o1=${o}&d1=${d}&dd1=${encodeURIComponent(date)}&ADT=1&mon=true&promo=`;
}
export { frontierLink };

export function viewTrip(trip) {
  const { code, legs } = trip;
  const p = place(code);
  const out = legs[0], back = legs[1];
  const usePrice = (it) => (trip.gw && it.fr && it.fr.gw != null && (S.pass || !it.price) ? { v: it.fr.gw, gw: true } : { v: it.price, gw: false });
  const costs = legs.map((it) => trueCost({ ...it, price: usePrice(it).v }, trip.fastest ? trip.fastest[it.dir] : null));
  const total = legs.reduce((s, it) => s + (usePrice(it).v || 0), 0);
  const trueTotal = costs.reduce((s, c) => s + c.total, 0);
  const airlines = [...new Set(legs.flatMap((it) => it.airlines))].join(' / ');
  const sub = [airlines, back ? `${dshort(out.date)} – ${dshort(back.date)}` : dshort(out.date), back ? `${trip.nights} night${trip.nights > 1 ? 's' : ''}` : 'one way'].join(', ');

  let h = `<a class="back" href="#to/${code}">${icon('back')}Back</a>`;
  h += `<div class="trip-head"><div><div class="k">${esc(out.from)} → ${esc(out.to)}</div><h1>${esc(p.city)}${p.sub ? `<span class="soft">, ${esc(p.sub)}</span>` : ''}</h1><div class="sub">${esc(sub)}</div></div>
    <div class="tot"><b>${money(total, trip.gw)}</b><small>${back ? 'total, per person' : 'one way, per person'}</small>${trip.deal >= 8 ? `<small class="good">▼ ${trip.deal}% below typical</small>` : ''}</div></div>`;

  h += '<div class="itin">';
  for (const it of legs) h += legHtml(it, code);
  h += '</div>';

  // true cost
  h += `<div class="sec" style="margin-top:28px"><div><h2>What this trip really costs</h2></div></div><div class="cost">`;
  const merged = new Map();
  for (const c of costs) for (const [label, v] of c.lines) merged.set(label, (merged.get(label) || 0) + v);
  for (const [label, v] of merged) h += `<div class="ln"><span>${esc(label)}</span><span>${label === 'Fare' ? money(v, trip.gw) : '+' + money(v)}</span></div>`;
  h += `<div class="ln tot"><span>True cost</span><span>${money(trueTotal)}</span></div>
    <p>Longer, later or tighter itineraries rank lower; these lines are what moved this one. Your time is valued at ${money(S.vot || 12)} an hour and bags at ${S.bags === 'none' ? 'none' : S.bags === 'carry' ? 'one carry-on' : 'one checked bag'}. <a class="link" href="#settings">Change</a></p></div>`;

  // points
  const awards = legs.map(award).filter(Boolean);
  if (awards.length) {
    h += `<div class="sec pts" style="margin-top:28px"><div><h2>In points</h2><p>Estimated from the cash fare. ${awards.every((a) => a.close) ? 'This airline prices awards from cash, so it runs close.' : 'Delta, United, American and Atmos price awards dynamically; check before you transfer.'}</p></div></div><div class="cost">`;
    for (const a of awards) {
      const ways = a.ways.length ? a.ways.map((w) => `${w.via}${w.label ? ' ' + w.label : ''}`).join(', ') : 'none of your cards transfer here';
      const enough = affordable(a);
      h += `<div class="ln"><span>${esc(a.label)}${a.tax ? ` + ${money(a.tax, true)} fees` : ''}<br><small style="color:var(--ink-3);font-weight:400">${esc(ways)}${enough ? `, ${esc(enough)}` : ''}</small></span><span class="ptc">≈ ${kpts(a.pts)}</span></div>`;
    }
    h += `<p>Transfers between programs can't be undone. Set your cards in <a class="link" href="#wallet">Wallet</a>.</p></div>`;
  }

  // book
  h += '<div style="margin-top:24px;display:grid;gap:10px">';
  for (const it of legs) {
    if (it.src === 'frontier') h += `<a class="btn ${usePrice(it).gw ? 'frontier' : 'primary'} block" target="_blank" rel="noopener" href="${frontierLink(it.from, it.to, it.date)}">${icon('ext')}Book ${legs.length > 1 ? (it.dir === 'out' ? 'outbound ' : 'return ') : ''}on Frontier, ${money(usePrice(it).v, usePrice(it).gw)}</a>`;
    else h += `<a class="btn primary block" target="_blank" rel="noopener" href="${googleLink(code, it.date, it.dir)}">${icon('ext')}Book ${legs.length > 1 ? (it.dir === 'out' ? 'outbound ' : 'return ') : ''}on ${esc(it.airlines[0] || 'the airline')}, ${money(it.price)}</a>`;
  }
  h += `</div><p class="fine">Opens the airline's own site or Google Flights. Its price is the live one; prices here were checked in the last few hours. Gotta Blast never handles your booking or payment.</p>`;
  return { html: h, bind: (root) => bindTrip(root, trip) };
}

function legHtml(it, code) {
  const label = `${it.dir === 'out' ? 'Outbound' : 'Return'}, ${dshort(it.date)}`;
  let lanes = '';
  if (it.fr) {
    const early = offset(it.date) > (place(code).domestic ? 1 : 10);
    if (it.fr.gw != null) lanes += `<span class="lane gw">GoWild <b>${money(it.fr.gw, true)}</b>${it.fr.gws ? ` ${it.fr.gws} left` : ''}${early ? ' early booking' : ''}</span>`;
    else if (it.fr.so) lanes += '<span class="lane off">Sold out</span>';
    else if (it.fr.partner) lanes += '<span class="lane off">Partner flight, no GoWild</span>';
    else lanes += '<span class="lane off">GoWild not open</span>';
    if (it.fr.dd) lanes += `<span class="lane">Discount Den <b>${money(it.fr.dd)}</b></span>`;
    if (it.fr.std) lanes += `<span class="lane">Standard <b>${money(it.fr.std)}</b></span>`;
    if (it.fr.miles) lanes += `<span class="lane pts"><b>${kpts(it.fr.miles)}</b> Frontier miles</span>`;
  }
  const bag = bagFee(it);
  const remind = it.fr && it.fr.gw == null && !it.fr.partner && offset(it.date) > (place(code).domestic ? 1 : 10);
  const on = S.windows.some((w) => w.id === it.id);
  return `<div class="leg"><div class="lk">${esc(label)}</div>
    <div class="line"><div class="end"><b>${clock(it.dep)}</b><span>${esc(it.from)}</span></div>
    <div class="mid"><span>${esc(dur(it.dur))}</span><br><span>${esc(stopsText(it.stops))}</span></div>
    <div class="end r"><b>${clock(it.arr)}${nextDayMark(it.dep, it.arr)}</b><span>${esc(it.to)}</span></div></div>
    <div class="via">${esc([it.airlines.join(' / '), it.fn, it.via.length ? `via ${it.via.map((v) => place(v).city).join(', ')}` : '', bag ? `${S.bags === 'checked' ? 'checked bag' : 'carry-on'} about ${money(bag)}${(BAGS[airlineCode(it)] || {}).varies ? ', varies' : ''}` : ''].filter(Boolean).join(' · '))}</div>
    ${lanes ? `<div class="lanes">${lanes}</div>` : ''}
    ${remind ? `<div style="margin-top:10px"><button class="remind" data-remind="${esc(it.id)}" aria-pressed="${on}">${on ? 'Reminder set for the GoWild window' : 'Remind me when it opens'}</button></div>` : ''}</div>`;
}

function bindTrip(root, trip) {
  root.querySelectorAll('[data-remind]').forEach((b) => b.onclick = () => {
    const it = trip.legs.find((x) => x.id === b.dataset.remind);
    const i = S.windows.findIndex((w) => w.id === it.id);
    if (i >= 0) S.windows.splice(i, 1);
    else S.windows.push({ id: it.id, code: trip.code, o: it.from, d: it.to, date: it.date, dep: it.dep, fn: it.fn, intl: !place(trip.code).domestic });
    save(); rerender();
  });
}
