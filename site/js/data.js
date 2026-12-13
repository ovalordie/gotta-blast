// Loads what the scanner publishes and answers every question the views ask about fares.
import { S } from './store.js';
import { addDays, daysBetween, offset, today, nowLocal } from './fmt.js';

export const DB = { meta: null, fr: {}, cash: {}, exp: { t: {}, d: {} }, places: {}, content: {}, credits: {} };

export async function load() {
  const bust = '?t=' + Math.floor(Date.now() / 60000);
  const meta = await fetch('data/meta.json' + bust, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('No data yet'); return r.json(); });
  const v = '?v=' + meta.generated;
  const get = (u, dflt) => fetch(u).then((r) => (r.ok ? r.json() : dflt)).catch(() => dflt);
  const [fr, cash, exp, places, content, credits] = await Promise.all([
    get('data/frontier.json' + v, {}), get('data/cash.json' + v, {}), get('data/explore.json' + v, { t: {}, d: {} }),
    get('data/places.json' + v, {}), get('content/destinations.json?v=2', {}), get('photos/credits.json?v=2', {}),
  ]);
  Object.assign(DB, { meta, fr, cash, exp: exp || { t: {}, d: {} }, places, content, credits });
  index();
}

// ------------------------------------------------------------------ places
const HOMES = () => DB.meta.homes;
const HC = () => DB.meta.homeCode;
let _codes = [];
function index() {
  const set = new Set();
  for (const k of Object.keys(DB.cash)) { const [a, b] = k.split('-'); if (a === HC()) set.add(b); }
  for (const k of Object.keys(DB.fr)) { const [a, b] = k.split('-'); if (HOMES().includes(a)) set.add(b); }
  for (const rows of Object.values(DB.exp.d)) for (const r of rows) set.add(r[0]);
  for (const h of HOMES()) set.delete(h);
  _codes = [...set];
}
export const codes = () => _codes;

export function place(code) {
  const p = DB.places[code] || {}, c = DB.content[code] || {};
  const city = c.city || cleanCity(p.metro || p.city) || code;
  return {
    code, city,
    sub: p.domestic ? (p.state || '') : (p.countryName || p.country || ''),
    country: p.country || '', domestic: p.domestic !== false && (p.country === 'US' || p.country === 'PR' || p.country === 'VI' || p.domestic === true),
    lat: p.lat, lon: p.lon, frontier: !!p.frontier, metro: p.metro || '',
    region: c.region || guessRegion(p), tags: c.tags || [], blurb: c.blurb || '',
    photo: !!DB.credits[code],
  };
}
function cleanCity(c) { return String(c || '').replace(/\s*\([A-Z]{3}\)\s*$/, '').replace(/,\s*[A-Z]{2}$/, ''); }
export const photoUrl = (code, big = false) => (DB.credits[code] ? `photos/${code}${big ? '' : '-s'}.jpg` : null);

const MIDWEST = 'IL IN IA KS MI MN MO NE ND OH SD WI'.split(' ');
const SOUTH = 'AL AR KY LA MS NC SC TN TX VA WV GA OK DE MD DC'.split(' ');
const NORTHEAST = 'CT ME MA NH NJ NY PA RI VT'.split(' ');
const MOUNTAIN = 'AZ CO ID MT NV NM UT WY'.split(' ');
const PACIFIC = 'CA OR WA AK HI'.split(' ');
const CARIB = 'PR VI DO JM BS TC KY AW CW SX LC BB AG BZ HT TT GP MQ BQ KN VC GD DM BM'.split(' ');
const CENTRAL = 'MX GT SV HN NI CR PA'.split(' ');
const SOUTH_AM = 'CO PE EC CL AR BR UY PY BO VE GY SR'.split(' ');
const CANADA = ['CA'];
export function guessRegion(p) {
  const st = p.state, ct = p.country;
  if (ct === 'US') {
    if (st === 'FL') return 'Florida';
    if (MIDWEST.includes(st)) return 'Midwest';
    if (SOUTH.includes(st)) return 'The South';
    if (NORTHEAST.includes(st)) return 'Northeast';
    if (MOUNTAIN.includes(st)) return 'Mountain West';
    if (st === 'HI') return 'Hawaii';
    if (PACIFIC.includes(st)) return 'West Coast';
    return 'United States';
  }
  if (CARIB.includes(ct)) return 'Caribbean';
  if (ct === 'MX') return 'Mexico';
  if (CENTRAL.includes(ct)) return 'Central America';
  if (SOUTH_AM.includes(ct)) return 'South America';
  if (CANADA.includes(ct)) return 'Canada';
  const EU = 'GB IE FR ES PT IT DE NL BE CH AT CZ PL HU GR HR DK NO SE FI IS MT TR LU SI SK RO BG RS AL ME BA MK EE LV LT CY GE AM RU UA MC'.split(' ');
  if (EU.includes(ct)) return 'Europe';
  const ASIA = 'JP KR CN HK TW MO TH VN SG MY ID PH IN AE QA SA OM BH KW JO IL LK MV NP KH LA MM BD PK KZ UZ MN'.split(' ');
  if (ASIA.includes(ct)) return 'Asia and the Middle East';
  if ('AU NZ PF FJ NC CK WS TO VU GU'.split(' ').includes(ct)) return 'Oceania';
  if ('ZA KE MA EG TZ MU SC NG GH SN ET RW UG CV TN NA BW ZW ZM MZ MG RE'.split(' ').includes(ct)) return 'Africa and the Indian Ocean';
  return 'Farther afield';
}
export const REGION_ORDER = ['Midwest', 'The South', 'Florida', 'Northeast', 'Mountain West', 'West Coast', 'Hawaii', 'Caribbean', 'Mexico',
  'Central America', 'Canada', 'South America', 'Europe', 'Africa and the Indian Ocean', 'Asia and the Middle East', 'Oceania', 'United States', 'Farther afield'];

// ------------------------------------------------------------------ typical prices
export function typical(code) { return (DB.meta.typical || {})[`${HC()}-${code}`] || null; }
export function belowPct(code, price) {
  const t = typical(code);
  if (!t || !price || !t.mid) return null;
  return Math.round(((t.mid - price) / t.mid) * 100);
}

// ------------------------------------------------------------------ itineraries
function fromGoogle(r, dir, iso) {
  const legs = r.legs || [];
  return {
    id: `g|${dir}|${iso}|${r.from}|${r.dep}|${r.code || r.airlines.join('')}|${r.price}`, src: 'google', dir, date: iso,
    from: r.from, to: r.to, dep: r.dep, arr: r.arr, dur: r.dur, stops: r.stops,
    via: legs.slice(0, -1).map((l) => l.to), legs, airlines: r.airlines || [], code: r.code || '', price: r.price,
    fn: legs.map((l) => l.fn).filter(Boolean).join(' + '),
  };
}
function fromFrontier(f, o, d, dir, iso) {
  const price = f.so ? null : (S.dd && f.dd ? f.dd : f.std);
  return {
    id: `f|${dir}|${iso}|${o}|${f.dep}|${f.fn}`, src: 'frontier', dir, date: iso,
    from: o, to: d, dep: f.dep, arr: f.arr, dur: f.dur, stops: f.stops, via: f.via || [], legs: null,
    airlines: ['Frontier'], code: 'F9', price, fn: f.fn.replace(/\+/g, ' + '),
    fr: { gw: f.gw ?? null, gws: f.gws ?? null, dd: f.dd ?? null, std: f.std ?? null, miles: f.miles ?? null, so: !!f.so, partner: !!f.partner },
  };
}
export function itins(code, iso, dir = 'out') {
  const out = [];
  const frontier = [];
  for (const h of HOMES()) {
    const [o, d] = dir === 'out' ? [h, code] : [code, h];
    const e = (DB.fr[`${o}-${d}`] || {})[iso];
    if (e && e.f) for (const f of e.f) frontier.push(fromFrontier(f, o, d, dir, iso));
  }
  const key = dir === 'out' ? `${HC()}-${code}` : `${code}-${HC()}`;
  const ce = (DB.cash[key] || {})[iso];
  const seen = new Set(frontier.map((f) => `${f.from}|${f.dep.slice(0, 16)}`));
  if (ce) for (const r of ce.r || []) {
    const g = fromGoogle(r, dir, iso);
    if (g.code === 'F9' && seen.has(`${g.from}|${(g.dep || '').slice(0, 16)}`)) continue;
    out.push(g);
  }
  const t0 = today();
  return out.concat(frontier).filter((x) => iso !== t0 || !departed(x.dep));
}
export function checked(code, iso, dir = 'out') {
  let fr = 0, ns = true, any = false;
  for (const h of HOMES()) {
    const [o, d] = dir === 'out' ? [h, code] : [code, h];
    const e = (DB.fr[`${o}-${d}`] || {})[iso];
    if (e) { any = true; fr = Math.max(fr, e.t || 0); if (!e.ns) ns = false; }
  }
  const key = dir === 'out' ? `${HC()}-${code}` : `${code}-${HC()}`;
  const ce = (DB.cash[key] || {})[iso];
  return { fr: any ? fr : 0, frNoService: any && ns, cash: ce ? ce.t : 0, explore: DB.exp.t[iso] || 0 };
}
// Explore's cheapest for a destination on a date (outbound only)
const _expIdx = {};
function expIndex(iso) {
  if (_expIdx[iso]) return _expIdx[iso];
  const m = {};
  for (const r of DB.exp.d[iso] || []) { if (!m[r[0]] || r[1] < m[r[0]][1]) m[r[0]] = r; }
  return (_expIdx[iso] = m);
}
export function exploreFare(code, iso) {
  const r = expIndex(iso)[code];
  return r ? { price: r[1], airline: r[2], stops: r[3], dur: r[4], date: iso, src: 'explore' } : null;
}
export function exploreDates() { return Object.keys(DB.exp.d).sort(); }
export function horizon() {
  const ds = exploreDates();
  return ds.length ? ds[ds.length - 1] : addDays(today(), 16);
}

// Cheapest cash way to make one leg on one day (detailed when we have it, Explore otherwise)
export function dayFare(code, iso, dir = 'out') {
  const list = itins(code, iso, dir).filter((x) => x.price != null);
  let best = null;
  for (const x of list) if (!best || x.price < best.price) best = x;
  if (dir === 'out') {
    const e = exploreFare(code, iso);
    if (e && (!best || e.price < best.price)) best = { ...e, summary: true, dir, date: iso, airlines: [e.airline], price: e.price };
  }
  return best;
}
export function gowildOn(code, iso, dir = 'out') {
  return itins(code, iso, dir).filter((x) => x.fr && x.fr.gw != null);
}

// One record per destination: the cheapest outbound fare across a date window.
// Flying time a reasonable itinerary should stay under: roughly twice a nonstop's, plus three hours.
// Keeps 28-hour overnight connections out of the deal picks.
const KM = new Map();
export function kmFromHome(code) {
  if (KM.has(code)) return KM.get(code);
  const p = DB.places[code];
  let km = 0;
  if (p && p.lat != null) {
    const r = Math.PI / 180, la1 = 41.88 * r, la2 = p.lat * r, dl = (p.lon + 87.63) * r;
    km = 6371 * Math.acos(Math.min(1, Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(dl)));
  }
  KM.set(code, km);
  return km;
}
export function sane(code, durMin, stops) {
  if (!stops || !durMin) return true;
  const km = kmFromHome(code);
  if (!km) return durMin <= 16 * 60;
  return durMin <= 2 * (40 + km / 13) + 180;
}

export function bestByDest({ from = 0, to = 120, nonstop = false, max = null } = {}) {
  const t0 = today(), cut = nowLocal(60);
  const res = new Map();
  const consider = (code, f) => {
    if (!f || f.price == null) return;
    if (nonstop && f.stops) return;
    if (!sane(code, f.dur, f.stops)) return;
    if (max != null && f.price > max) return;
    const cur = res.get(code);
    if (!cur || f.price < cur.price) res.set(code, f);
  };
  for (const iso of exploreDates()) {
    const o = daysBetween(t0, iso);
    if (o < Math.max(from, 1) || o > to) continue; // Explore has no times, so today is left to the timed sources
    for (const r of DB.exp.d[iso]) consider(r[0], { code: r[0], price: r[1], airline: r[2], stops: r[3], dur: r[4], date: iso, src: 'explore' });
  }
  for (const [key, days] of Object.entries(DB.cash)) {
    const [a, b] = key.split('-');
    if (a !== HC()) continue;
    for (const [iso, e] of Object.entries(days)) {
      const o = daysBetween(t0, iso);
      if (o < from || o > to) continue;
      for (const r of e.r || []) {
        if (r.dep && r.dep < cut) continue;
        consider(b, { code: b, price: r.price, airline: (r.airlines || [])[0] || '', stops: r.stops, dur: r.dur, date: iso, src: 'google' });
      }
    }
  }
  for (const [route, days] of Object.entries(DB.fr)) {
    const [o, d] = route.split('-');
    if (!HOMES().includes(o) || HOMES().includes(d)) continue;
    for (const [iso, e] of Object.entries(days)) {
      const off = daysBetween(t0, iso);
      if (off < from || off > to) continue;
      for (const f of e.f || []) {
        const price = S.dd && f.dd != null ? f.dd : f.std;
        if (price == null || (f.dep && f.dep < cut)) continue;
        consider(d, { code: d, price: Math.round(price), airline: 'Frontier', stops: f.stops, dur: f.dur, date: iso, src: 'frontier' });
      }
    }
  }
  return res;
}
export const departed = (dep) => !!dep && dep < nowLocal(30);

// Every GoWild seat open on Frontier from Chicago, for the given day offsets
export function gowildSeats(days = [0, 1], dir = 'out') {
  const out = [];
  const t0 = today();
  for (const k of days) {
    const iso = addDays(t0, k);
    for (const [route, byDay] of Object.entries(DB.fr)) {
      const [o, d] = route.split('-');
      const home = HOMES();
      if (dir === 'out' ? !home.includes(o) || home.includes(d) : !home.includes(d) || home.includes(o)) continue;
      const e = byDay[iso];
      if (!e || !e.f) continue;
      for (const f of e.f) if (f.gw != null && !departed(f.dep)) out.push({ code: dir === 'out' ? d : o, itin: fromFrontier(f, o, d, dir, iso), t: e.t });
    }
  }
  return out;
}
// Where Frontier flies nonstop from Chicago
export function frontierNonstops() {
  const res = new Map();
  for (const [route, h] of Object.entries(DB.meta.health || {})) {
    const [o, d] = route.split('-');
    if (HOMES().includes(o) && h.nonstop) {
      const cur = res.get(d) || [];
      cur.push(o);
      res.set(d, cur);
    }
  }
  return res;
}
export function lastFrontierCheck() {
  let t = 0;
  for (const days of Object.values(DB.fr)) for (const e of Object.values(days)) if (e.t > t) t = e.t;
  return t;
}
export const daysAhead = (iso) => offset(iso);
