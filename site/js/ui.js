// Shared pieces: icons, photo cards, the chart-style placeholder, sheets.
import { esc, fare, money, parts, offset, addDays, today } from './fmt.js';
import { photoUrl, place } from './data.js';

const P = {
  deals: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  gowild: '<path d="M2 16.5 21 9l-2-3-6.5 3L6 6 4 7l4.5 4L5 12.5l-2-1-1 1 2.5 3z"/><path d="M3 21h18"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  alerts: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  wallet: '<rect x="2.5" y="5.5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/><path d="M16 15h2"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  edit: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  ext: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plane: '<path d="M2 16.5 21 9l-2-3-6.5 3L6 6 4 7l4.5 4L5 12.5l-2-1-1 1 2.5 3z"/>',
};
export const icon = (name, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

// When there is no photograph: a scrap of sectional chart, contour lines and the field's code.
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function chartArt(code) {
  const h = hash(code);
  const lines = [];
  for (let i = 0; i < 7; i++) {
    const y = 40 + i * 34 + (h >> i) % 18;
    const a = 18 + ((h >> (i + 3)) % 30), b = 30 + ((h >> (i + 5)) % 40);
    lines.push(`<path d="M-10 ${y} C 60 ${y - a}, 140 ${y + b}, 210 ${y - a / 2} S 330 ${y + a}, 420 ${y}" />`);
  }
  const cx = 80 + (h % 160), cy = 90 + ((h >> 4) % 140);
  const [c1, c2] = TONES[h % TONES.length];
  const id = 'g' + code;
  return `<div class="ph"><svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <rect width="300" height="400" fill="url(#${id})"/>
    <g fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="1.2">${lines.join('')}</g>
    <g fill="none" stroke="#F06292" stroke-opacity=".8" stroke-width="2"><circle cx="${cx}" cy="${cy}" r="16"/><circle cx="${cx}" cy="${cy}" r="5" fill="#F06292"/></g>
    <text x="150" y="250" text-anchor="middle" font-family="Archivo" font-weight="600" font-size="86" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.5" letter-spacing="4">${esc(code)}</text>
  </svg></div>`;
}
// deep chart inks: navy, teal, plum, forest, slate
const TONES = [['#22357A', '#121C45'], ['#14605C', '#0A3534'], ['#5A2D6B', '#2C1438'], ['#24603F', '#10301F'], ['#3A4559', '#1A202C']];
export function photo(code, big = false, eager = false) {
  const u = photoUrl(code, big);
  if (!u) return chartArt(code);
  return `<img src="${u}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async">`;
}

export function dealText(pct, long = false) {
  if (pct == null || pct < 8) return '';
  return `<span class="good">▼ ${pct}% below${long ? ' typical' : ''}</span>`;
}

export function photoCard(code, f, href, opts = {}) {
  const p = place(code);
  const meta = opts.meta != null ? opts.meta : [p.sub, f && f.date ? (offset(f.date) <= 1 ? (offset(f.date) === 0 ? 'Today' : 'Tomorrow') : `${parts(f.date).d} ${parts(f.date).mo}`) : ''].filter(Boolean).join(', ');
  const priceTag = f ? `<span class="tag${opts.gw ? ' gw' : ''}"><b>${money(f.price, opts.gw)}</b></span>` : '';
  const note = opts.note ? `<span class="top-tag${opts.gw ? ' gw' : ''}">${esc(opts.note)}</span>` : '';
  return `<a class="pcard" href="${href}">${photo(code)}${note}<span class="in"><span class="nm"><b>${esc(p.city)}</b><span>${esc(meta)}</span></span>${priceTag}</span></a>`;
}

// ------------------------------------------------------------------ sheets
let current = null;
export function openSheet(title, body, { foot = '', onClose, cls = '' } = {}) {
  closeSheet(true);
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const sh = document.createElement('div');
  sh.className = 'sheet ' + cls;
  sh.setAttribute('role', 'dialog');
  sh.setAttribute('aria-modal', 'true');
  sh.setAttribute('aria-label', title);
  sh.innerHTML = `<div class="grab"></div><div class="sh"><h2>${esc(title)}</h2><button class="iconbtn" data-close aria-label="Close">${icon('close')}</button></div>
    <div class="sb">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}`;
  document.body.append(scrim, sh);
  requestAnimationFrame(() => { scrim.classList.add('on'); sh.classList.add('on'); });
  const close = () => closeSheet();
  scrim.addEventListener('click', close);
  sh.querySelector('[data-close]').addEventListener('click', close);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  current = { scrim, sh, onClose, onKey };
  document.body.style.overflow = 'hidden';
  return sh;
}
export function closeSheet(instant = false) {
  if (!current) return;
  const { scrim, sh, onClose, onKey } = current;
  current = null;
  document.removeEventListener('keydown', onKey);
  document.body.style.overflow = '';
  if (onClose) onClose();
  if (instant) { scrim.remove(); sh.remove(); return; }
  scrim.classList.remove('on'); sh.classList.remove('on');
  setTimeout(() => { scrim.remove(); sh.remove(); }, 380);
}

export function dateStrip(selected, priceFor, { days = 17, key = 'day', start = today() } = {}) {
  let h = `<div class="dates-strip" data-strip="${key}" role="group">`;
  for (let i = 0; i < days; i++) {
    const iso = addDays(start, i), p = parts(iso), info = priceFor ? priceFor(iso) : null;
    const top = offset(iso) === 0 ? 'Today' : offset(iso) === 1 ? 'Tmrw' : p.w;
    h += `<button class="day" data-iso="${iso}" aria-pressed="${iso === selected}"><span class="dw">${top}</span><span class="dn">${p.mo} ${p.d}</span>` +
      `<span class="dp ${info && info.cls ? info.cls : ''}">${info ? esc(info.text) : ''}</span></button>`;
  }
  return h + '</div>';
}
export function fareSup(x, cents) { return fare(x, cents); }
// Re-render the current view, keeping the scroll position.
export function rerender(keep = true) { window.dispatchEvent(new CustomEvent('gb:render', { detail: { keep } })); }
