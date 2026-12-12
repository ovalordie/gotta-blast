// Formatting and dates. All travel dates are Chicago-local ISO strings (YYYY-MM-DD).

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function money(x, cents = false) {
  if (x == null || Number.isNaN(x)) return '';
  if (cents && Math.round(x * 100) % 100 !== 0) return '$' + x.toFixed(2);
  return '$' + Math.round(x).toLocaleString('en-US');
}
// "$" small and raised, the way fares are printed on a timetable
export function fare(x, cents = false) {
  if (x == null || Number.isNaN(x)) return '';
  const s = money(x, cents).slice(1);
  return `<sup>$</sup>${s}`;
}
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const kpts = (n) => (n >= 10000 ? (Math.round(n / 100) / 10).toLocaleString('en-US') + 'k' : num(n));

export function clock(iso) {
  if (!iso) return '';
  const h = +iso.slice(11, 13), m = iso.slice(14, 16);
  return ((h % 12) || 12) + ':' + m + (h < 12 ? 'am' : 'pm');
}
export function dur(min) {
  if (min == null) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}
export function ago(t) {
  if (!t) return 'not yet';
  const s = Date.now() / 1000 - t;
  if (s < 90) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400 * 2) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + ' days ago';
}

const TZ = 'America/Chicago';
export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
// Chicago wall-clock time as "YYYY-MM-DDTHH:MM", plus a margin in minutes (to drop flights about to leave)
export function nowLocal(plusMin = 0) {
  const d = new Date(Date.now() + plusMin * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function nowHour() {
  return +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date());
}
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
export const offset = (iso) => daysBetween(today(), iso);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function parts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, wd, w: WD[wd], mo: MO[m - 1], month: MONTHS[m - 1] };
}
// "Thu 4 Feb"
export function dshort(iso) { const p = parts(iso); return `${p.w} ${p.d} ${p.mo}`; }
// "4 Feb"
export function dmini(iso) { const p = parts(iso); return `${p.d} ${p.mo}`; }
export function drel(iso) {
  const o = offset(iso);
  if (o === 0) return 'Today';
  if (o === 1) return 'Tomorrow';
  return dshort(iso);
}
export function monthName(m) { return MONTHS[m - 1]; }
export function nextDayMark(dep, arr) {
  if (!dep || !arr) return '';
  const n = daysBetween(dep.slice(0, 10), arr.slice(0, 10));
  return n > 0 ? `<sup>+${n}</sup>` : '';
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
export function stopsText(n) { return n === 0 ? 'nonstop' : plural(n, 'stop'); }
