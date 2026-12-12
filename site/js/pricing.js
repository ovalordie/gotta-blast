// What a trip really costs you: fare, bags, time, and what it is in points.
import { S } from './store.js';
import { AIRLINE_PROGRAM, AWARD_EST, CURRENCIES, ISSUERS, TRANSFERS, ratioLabel } from './wallet-data.js';

// One-way bag fees in USD, from published fee tables (PIRG, updated 27 Nov 2026). Frontier and
// Allegiant price bags by route and date; these are typical booking-time prices.
export const BAGS = {
  F9: { carry: 69, checked: 69, name: 'Frontier', varies: true },
  G4: { carry: 45, checked: 45, name: 'Allegiant', varies: true },
  WN: { carry: 0, checked: 45, name: 'Southwest' },
  UA: { carry: 0, checked: 45, name: 'United' },
  AA: { carry: 0, checked: 45, name: 'American' },
  DL: { carry: 0, checked: 45, name: 'Delta' },
  B6: { carry: 0, checked: 50, name: 'JetBlue' },
  AS: { carry: 0, checked: 45, name: 'Alaska' },
  HA: { carry: 0, checked: 45, name: 'Hawaiian' },
  SY: { carry: 45, checked: 45, name: 'Sun Country', varies: true },
  MX: { carry: 40, checked: 40, name: 'Breeze', varies: true },
  XP: { carry: 45, checked: 45, name: 'Avelo', varies: true },
};
const NAME_TO_CODE = Object.fromEntries(Object.entries(BAGS).map(([c, v]) => [v.name.toLowerCase(), c]));
export function airlineCode(itin) {
  if (itin.code) return itin.code;
  if (itin.source === 'frontier') return 'F9';
  const n = (itin.airlines && itin.airlines[0] || itin.airline || '').toLowerCase();
  return NAME_TO_CODE[n] || '';
}
export function bagFee(itin, bags = S.bags) {
  if (bags === 'none') return 0;
  const b = BAGS[airlineCode(itin)];
  if (!b) return 0; // most international carriers include a carry-on, and often a bag
  return bags === 'checked' ? b.checked : b.carry;
}

// The prototype's quality-budget rank: money plus the value of your time and the misery.
export function trueCost(itin, fastest) {
  const lines = [];
  const fare = itin.price || 0;
  lines.push(['Fare', fare]);
  const bag = bagFee(itin);
  if (bag) lines.push([S.bags === 'checked' ? 'Checked bag (est.)' : 'Carry-on (est.)', bag]);
  let extra = 0;
  if (fastest && itin.dur && itin.dur > fastest) {
    const over = itin.dur - fastest;
    const cost = Math.round((S.vot || 12) * over / 60);
    if (cost >= 1) { lines.push([`${fmtDur(over)} longer than the quickest`, cost]); extra += cost; }
  }
  const stops = itin.stops || 0;
  if (stops) { lines.push([stops === 1 ? 'One connection' : `${stops} connections`, 15 * stops]); extra += 15 * stops; }
  const h = itin.dep ? +itin.dep.slice(11, 13) : 12;
  if (h >= 22 || h < 5) { lines.push(['Overnight departure', 35]); extra += 35; }
  return { lines, total: fare + bag + extra, fare, bag };
}
function fmtDur(m) { const h = Math.floor(m / 60), r = m % 60; return h ? `${h}h ${r}m` : `${r}m`; }

// ---- wallet
export function heldCurrencies() {
  const held = {};
  for (const iss of ISSUERS) for (const c of iss.cards) if (S.cards[c.id]) {
    held[c.cur] = held[c.cur] || { cards: [] };
    held[c.cur].cards.push(c);
  }
  return held;
}
// Every way the wallet reaches an airline program: [{via, ratio, cur}]
export function waysTo(prog) {
  const held = heldCurrencies(), out = [];
  if (held[prog]) out.push({ via: CURRENCIES[prog].name, ratio: 1, cur: prog });
  for (const cur of Object.keys(held)) {
    const t = TRANSFERS[cur];
    if (!t || t[prog] == null) continue;
    let r = t[prog];
    if (r === 'card') r = Math.max(...held[cur].cards.map((c) => c.hyatt || 0)) || 0;
    if (r) out.push({ via: CURRENCIES[cur].name.replace(/ (Rewards|Membership Rewards|Ultimate Rewards|ThankYou Rewards|Miles)$/, ''), ratio: r, cur, label: ratioLabel(r) });
  }
  return out;
}
export function reachable() {
  const held = heldCurrencies(), set = new Map();
  for (const cur of Object.keys(held)) {
    if (CURRENCIES[cur] && !TRANSFERS[cur]) set.set(CURRENCIES[cur].name, !!CURRENCIES[cur].airline);
    for (const [prog, r] of Object.entries(TRANSFERS[cur] || {})) {
      if (r === 'card' && !held[cur].cards.some((c) => c.hyatt)) continue;
      const name = CURRENCIES[prog] ? CURRENCIES[prog].name : prog;
      const air = CURRENCIES[prog] ? !!CURRENCIES[prog].airline : !/Hotel|Hilton|Marriott|IHG|Hyatt|Wyndham|Choice|Accor|Preferred|Leading/i.test(prog);
      set.set(name, air);
    }
  }
  return [...set.entries()].map(([name, air]) => ({ name, air }));
}
export function walletEmpty() { return !Object.values(S.cards).some(Boolean); }

const SECURITY_FEE = 5.6;
// Points for a cash itinerary on a revenue-based program, or null.
export function award(itin) {
  const prog = AIRLINE_PROGRAM[airlineCode(itin)];
  if (prog === 'f9' && itin.fr && itin.fr.miles) return { prog, pts: itin.fr.miles, tax: null, label: 'Frontier miles', ways: waysTo('f9') };
  const est = AWARD_EST[prog];
  if (!est || !itin.price) return null;
  const segs = (itin.stops || 0) + 1;
  const cpp = parseFloat(S.cpp[prog]) > 0 ? parseFloat(S.cpp[prog]) : est.cpp;
  let pts = Math.max(0, itin.price - SECURITY_FEE * segs) / (cpp / 100);
  pts = Math.max(1000, Math.round(pts / 100) * 100);
  return { prog, pts, tax: SECURITY_FEE * segs, label: est.label, close: !!est.close, ways: waysTo(prog) };
}
export function affordable(a) {
  if (!a || !a.ways || !a.ways.length) return '';
  let have = 0;
  for (const w of a.ways) { const b = parseFloat(S.balances[w.cur]); if (b > 0) have = Math.max(have, b * w.ratio); }
  if (!have) return '';
  return have >= a.pts ? 'you have enough' : 'short ' + Math.round((a.pts - have) / 100) / 10 + 'k';
}
