// Everything the viewer sets, kept in this browser only.

const KEY = 'gb2';
const DEFAULTS = {
  pass: null, // null = not answered yet
  dd: false,
  bags: 'carry',
  vot: 12,
  cards: {},
  balances: {},
  cpp: {},
  open: { chase: true },
  search: { from: 'CHI', to: 'ANY', trip: 'ow', when: 'cheapest', out: null, ret: null, month: null, length: 'any', travellers: 1 },
  chips: { under: false, nonstop: false },
  interest: null,
  sort: 'best',
  filters: {},
  windows: [], // pass windows to be told about: {id, o, d, date, fn, dep, gw}
  tracked: [], // routes: {code, created, price}
};

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
const saved = read();
export const S = {};
for (const k of Object.keys(DEFAULTS)) {
  const d = DEFAULTS[k];
  S[k] = k in saved ? (d && typeof d === 'object' && !Array.isArray(d) ? { ...d, ...saved[k] } : saved[k]) : JSON.parse(JSON.stringify(d));
}
// carry over the v1 wallet if someone used it
try {
  const v1 = JSON.parse(localStorage.getItem('gb-settings') || 'null');
  if (v1 && !('pass' in saved)) { if (typeof v1.pass === 'boolean') S.pass = v1.pass; if (v1.dd) S.dd = true; }
} catch { /* ignore */ }

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ }
}
export function resetFilters() { S.filters = {}; save(); }

export function theme() { try { return localStorage.getItem('gb-theme') || 'system'; } catch { return 'system'; } }
export function setTheme(t) {
  try { if (t === 'system') localStorage.removeItem('gb-theme'); else localStorage.setItem('gb-theme', t); } catch { /* ignore */ }
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

// Session-only view state (not saved): the trip being viewed, which tab it came from, the map's pan and zoom.
export const state = { trip: null, from: 'deals', mapState: null };
