// The search bar, and the sheet that edits it (from, to, dates with prices, trip length).
import { S, save } from '../store.js';
import { DB, codes, place, dayFare, bestByDest, exploreDates, typical } from '../data.js';
import { addDays, esc, money, parts, today, offset, monthName, dshort, daysBetween } from '../fmt.js';
import { icon, openSheet, closeSheet } from '../ui.js';

const FROM = { CHI: 'Chicago, all airports', ORD: "Chicago O'Hare (ORD)", MDW: 'Chicago Midway (MDW)' };
const FROM_SHORT = { CHI: 'ORD + MDW', ORD: 'ORD', MDW: 'MDW' };
const LENGTH = { any: 'Any length', weekend: 'Weekend', long: 'Long weekend', week: 'A week', two: 'Two weeks' };

export function whenText(s = S.search) {
  if (s.when === 'exact' && s.out) return s.trip === 'rt' && s.ret ? `${dshort(s.out)} to ${dshort(s.ret)}` : dshort(s.out);
  if (s.when === 'flex' && s.out) return `${dshort(s.out)}, ±3 days`;
  if (s.when === 'month' && s.month) { const [y, m] = s.month.split('-').map(Number); return monthName(m); }
  return 'Cheapest dates';
}
export function searchBar(toOverride) {
  const s = S.search;
  const to = toOverride || s.to;
  const dest = to === 'ANY' ? 'Anywhere' : place(to).city;
  const bits = [s.trip === 'rt' ? 'Round trip' : 'One way', whenText(s), s.trip === 'rt' && s.length !== 'any' ? LENGTH[s.length].toLowerCase() : '', `${s.travellers} traveller${s.travellers > 1 ? 's' : ''}`].filter(Boolean);
  return `<button class="searchbar" data-search>${icon('search')}<span class="q">${esc(FROM_SHORT[s.from])}<span class="to">→</span>${esc(dest)}<small>${esc(bits.join(', '))}</small></span><span class="edit">${icon('edit')}Edit</span></button>`;
}
export function bindSearchBar(root, onDone) {
  root.querySelectorAll('[data-search]').forEach((b) => b.addEventListener('click', () => openSearch(onDone)));
}

// --------------------------------------------------------------------- the sheet
export function openSearch(onDone, focus) {
  const draft = JSON.parse(JSON.stringify(S.search));
  let calMonth = null;
  const body = () => {
    const destLabel = draft.to === 'ANY' ? 'Anywhere' : `${place(draft.to).city} (${draft.to})`;
    return `<div class="seg full" role="group" aria-label="Trip type">
        <button data-trip="rt" aria-pressed="${draft.trip === 'rt'}">Round trip</button><button data-trip="ow" aria-pressed="${draft.trip === 'ow'}">One way</button></div>
      <div class="field"><label for="sf-from">Flying from</label><select id="sf-from">${Object.entries(FROM).map(([k, v]) => `<option value="${k}"${draft.from === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field typeahead"><label for="sf-to">Where to</label><input id="sf-to" type="search" autocomplete="off" placeholder="Anywhere, or a city or airport" value="${esc(destLabel)}"><div class="list" hidden></div></div>
      <div class="field"><label>When</label><div class="seg full" role="group" aria-label="When">
        ${[['cheapest', 'Cheapest'], ['month', 'A month'], ['flex', '±3 days'], ['exact', 'Exact']].map(([k, v]) => `<button data-when="${k}" aria-pressed="${draft.when === k}">${v}</button>`).join('')}</div></div>
      ${calendar()}
      ${draft.trip === 'rt' ? `<div class="field"><label>How long</label><div class="chips" style="margin:0;padding:0;flex-wrap:wrap">${Object.entries(LENGTH).map(([k, v]) => `<button class="chip" data-len="${k}" aria-pressed="${draft.length === k}">${v}</button>`).join('')}</div></div>` : ''}
      <div class="field"><label>Travellers and bags</label><div style="display:flex;gap:10px">
        <select id="sf-trav" style="flex:1">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${draft.travellers === n ? ' selected' : ''}>${n} traveller${n > 1 ? 's' : ''}</option>`).join('')}</select>
        <select id="sf-bags" style="flex:1">${[['none', 'No bag'], ['carry', 'Carry-on'], ['checked', '1 checked bag']].map(([k, v]) => `<option value="${k}"${S.bags === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>`;
  };
  function priceFor(iso) {
    if (draft.to === 'ANY') {
      let low = null;
      for (const r of DB.exp.d[iso] || []) if (low == null || r[1] < low) low = r[1];
      return low;
    }
    const f = dayFare(draft.to, iso, 'out');
    return f ? f.price : null;
  }
  function calendar() {
    if (draft.when === 'cheapest') {
      return `<p class="cal-note">Every date in the next four months is in the search; you'll see the cheapest first. Tap a day below to pick it instead.</p>${monthGrid()}`;
    }
    if (draft.when === 'month') {
      const t = today(); const months = [];
      for (let i = 0; i < 5; i++) { const [y, m] = addDays(t, i * 30).split('-').map(Number); const k = `${y}-${String(m).padStart(2, '0')}`; if (!months.includes(k)) months.push(k); }
      return `<div class="chips" style="margin:12px 0 0;padding:0;flex-wrap:wrap">${months.map((k) => `<button class="chip" data-month="${k}" aria-pressed="${draft.month === k}">${monthName(+k.split('-')[1])}</button>`).join('')}</div>`;
    }
    return monthGrid();
  }
  function monthGrid() {
    const t = today();
    const first = calMonth || (draft.out || t).slice(0, 7);
    const [y, m] = first.split('-').map(Number);
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const pad = parts(start).wd;
    const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const prices = [];
    for (let d = 1; d <= daysIn; d++) prices.push(priceFor(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`));
    const valid = prices.filter((x) => x != null).sort((a, b) => a - b);
    const cheapCut = valid.length ? valid[Math.floor(valid.length * 0.25)] : null;
    let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="wd">${d}</div>`).join('');
    for (let i = 0; i < pad; i++) cells += '<div></div>';
    for (let d = 1; d <= daysIn; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const past = iso < t;
      const pr = prices[d - 1];
      const on = iso === draft.out || (draft.trip === 'rt' && iso === draft.ret);
      const inRange = draft.trip === 'rt' && draft.out && draft.ret && iso > draft.out && iso < draft.ret;
      cells += `<button class="c${on ? ' on' : ''}${inRange ? ' in' : ''}" data-day="${iso}" ${past ? 'disabled' : ''}><b>${d}</b><small class="${pr != null && cheapCut != null && pr <= cheapCut ? 'good' : ''}">${pr != null ? money(pr) : ''}</small></button>`;
    }
    const prevOk = first > t.slice(0, 7);
    const lastData = exploreDates().slice(-1)[0] || t;
    const nextOk = first < lastData.slice(0, 7);
    return `<div class="cal"><div class="mh"><button data-cal="-1" ${prevOk ? '' : 'disabled'} aria-label="Previous month">${icon('back')}</button>${monthName(m)} ${y}<button data-cal="1" ${nextOk ? '' : 'disabled'} aria-label="Next month">${icon('chev')}</button></div><div class="grid">${cells}</div>
      <p class="cal-note">${draft.to === 'ANY' ? 'Cheapest one-way fare to anywhere that day.' : `Cheapest one-way fare to ${esc(place(draft.to).city)} that day.`}${draft.trip === 'rt' ? ' Tap your outbound day, then your return.' : ''}</p></div>`;
  }
  const foot = `<button class="btn" data-reset>Reset</button><button class="btn primary" data-go>${icon('search')}Search</button>`;
  const sh = openSheet('Search', body(), { foot });
  const sb = sh.querySelector('.sb');
  const rerender = () => { sb.innerHTML = body(); wire(); };
  function wire() {
    sb.querySelectorAll('[data-trip]').forEach((b) => b.onclick = () => { draft.trip = b.dataset.trip; if (draft.trip === 'ow') draft.ret = null; rerender(); });
    sb.querySelectorAll('[data-when]').forEach((b) => b.onclick = () => { draft.when = b.dataset.when; if (draft.when === 'month' && !draft.month) draft.month = today().slice(0, 7); rerender(); });
    sb.querySelectorAll('[data-len]').forEach((b) => b.onclick = () => { draft.length = b.dataset.len; rerender(); });
    sb.querySelectorAll('[data-month]').forEach((b) => b.onclick = () => { draft.month = b.dataset.month; rerender(); });
    sb.querySelectorAll('[data-cal]').forEach((b) => b.onclick = () => {
      const base = calMonth || (draft.out || today()).slice(0, 7);
      const [y, m] = base.split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 1 + Number(b.dataset.cal), 1));
      calMonth = d.toISOString().slice(0, 7); rerender();
    });
    sb.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => {
      const iso = b.dataset.day;
      if (draft.when === 'cheapest' || draft.when === 'month') draft.when = 'exact';
      if (draft.trip === 'rt' && draft.out && !draft.ret && iso > draft.out) draft.ret = iso;
      else { draft.out = iso; draft.ret = null; }
      rerender();
    });
    const from = sb.querySelector('#sf-from'); from.onchange = () => { draft.from = from.value; };
    const trav = sb.querySelector('#sf-trav'); trav.onchange = () => { draft.travellers = +trav.value; };
    const bags = sb.querySelector('#sf-bags'); bags.onchange = () => { S.bags = bags.value; save(); };
    typeahead(sb.querySelector('#sf-to'), sb.querySelector('.typeahead .list'), (code) => { draft.to = code; rerender(); });
  }
  wire();
  if (focus === 'to') setTimeout(() => sh.querySelector('#sf-to').select(), 350);
  sh.querySelector('[data-reset]').onclick = () => {
    Object.assign(draft, { from: 'CHI', to: 'ANY', trip: 'ow', when: 'cheapest', out: null, ret: null, month: null, length: 'any', travellers: 1 });
    calMonth = null; rerender();
  };
  sh.querySelector('[data-go]').onclick = () => {
    if (draft.when === 'exact' && !draft.out) draft.when = 'cheapest';
    if (draft.when === 'flex' && !draft.out) draft.out = addDays(today(), 7);
    S.search = draft; save(); closeSheet();
    if (onDone) onDone(draft);
    else location.hash = draft.to === 'ANY' ? '#explore' : `#to/${draft.to}`;
  };
}

export function typeahead(input, list, onPick) {
  const all = codes().map((c) => ({ code: c, p: place(c) })).filter((x) => x.p.city);
  let items = [];
  const show = () => {
    const q = input.value.trim().toLowerCase();
    if (!q || q === 'anywhere') items = [{ code: 'ANY', label: 'Anywhere', sub: 'Cheapest places first' }].concat(top(8));
    else items = all.filter((x) => x.code.toLowerCase() === q || x.p.city.toLowerCase().includes(q) || (x.p.sub || '').toLowerCase().startsWith(q))
      .slice(0, 12).map((x) => ({ code: x.code, label: x.p.city, sub: x.p.sub, em: x.code }));
    list.innerHTML = items.map((x, i) => `<button type="button" data-i="${i}"><span>${esc(x.label)}</span><small>${esc(x.sub || '')}</small>${x.em ? `<em>${esc(x.em)}</em>` : ''}</button>`).join('') || '<button type="button" disabled>No match yet</button>';
    list.hidden = false;
    list.querySelectorAll('[data-i]').forEach((b) => b.onmousedown = (e) => { e.preventDefault(); onPick(items[+b.dataset.i].code); });
  };
  function top(n) {
    const best = bestByDest({ from: 0, to: 30 });
    return [...best.entries()].sort((a, b) => a[1].price - b[1].price).slice(0, n).map(([c, f]) => ({ code: c, label: place(c).city, sub: `from ${money(f.price)}`, em: c }));
  }
  input.addEventListener('focus', () => { input.select(); show(); });
  input.addEventListener('input', show);
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && items[0]) { e.preventDefault(); onPick(items[0].code); } });
}

// Which dates a search covers, as ISO strings
export function searchDates(s = S.search) {
  const t = today();
  const last = exploreDates().slice(-1)[0] || addDays(t, 16);
  const span = Math.max(16, daysBetween(t, last));
  if (s.when === 'exact' && s.out) return [s.out];
  if (s.when === 'flex' && s.out) { const out = []; for (let i = -3; i <= 3; i++) { const d = addDays(s.out, i); if (d >= t) out.push(d); } return out; }
  if (s.when === 'month' && s.month) { const out = []; for (let i = 0; i <= span; i++) { const d = addDays(t, i); if (d.startsWith(s.month)) out.push(d); } return out; }
  const out = []; for (let i = 0; i <= span; i++) out.push(addDays(t, i)); return out;
}
export const LENGTHS = { any: [1, 14], weekend: [1, 3], long: [3, 4], week: [6, 8], two: [13, 15] };
export { FROM, FROM_SHORT, LENGTH };
