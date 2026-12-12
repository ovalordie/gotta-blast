// Shell, routing and the render loop.
import { DB, load } from './data.js';
import { S, save, state } from './store.js';
import { ago, esc } from './fmt.js';
import { closeSheet, icon } from './ui.js';
import { viewDeals } from './views/deals.js';
import { viewGoWild } from './views/gowild.js';
import { viewExplore } from './views/explore.js';
import { viewAlerts } from './views/alerts.js';
import { viewWallet } from './views/wallet.js';
import { viewSettings, viewStatus } from './views/settings.js';
import { viewRoute } from './views/route.js';
import { viewTrip } from './views/trip.js';

const app = document.getElementById('app');
const TABS = [
  ['gowild', 'GoWild', 'gowild'], ['deals', 'Deals', 'deals'], ['explore', 'Explore', 'explore'],
  ['alerts', 'Alerts', 'alerts'], ['wallet', 'Wallet', 'wallet'],
];

function shell() {
  const tabs = TABS.map(([k, label]) => `<a href="#${k}" data-tab="${k}" class="${k === 'gowild' ? 'gw' : ''}">${label}</a>`).join('');
  const bar = TABS.map(([k, label, ic]) => `<a href="#${k}" data-tab="${k}" class="${k === 'gowild' ? 'gw' : ''}">${icon(ic)}<span>${label}</span></a>`).join('');
  document.getElementById('top').innerHTML = `<div class="wrap">
    <a class="brand" href="#deals" aria-label="Gotta Blast home"><i aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M8 1.2c2.7 1.7 4 4.5 3.7 8.1l1.9 2.8-2.8-.6-.8 2.7H6l-.8-2.7-2.8.6 1.9-2.8C4 5.7 5.3 2.9 8 1.2z" fill="#fff"/><circle cx="8" cy="6.6" r="1.4" fill="#C2185B"/></svg></i>Gotta Blast</a>
    <nav class="tabs" aria-label="Main">${tabs}</nav>
    <div class="right"><a class="fresh" id="fresh" href="#status"><b></b><span class="fl">Updated&nbsp;</span><span id="freshv">…</span></a>
    <a class="iconbtn" href="#settings" aria-label="Settings">${icon('settings')}</a></div></div>`;
  document.getElementById('tabbar').innerHTML = bar;
}

function route() {
  const h = decodeURIComponent((location.hash || '#deals').slice(1));
  const [name, ...rest] = h.split('/');
  return { name: name || 'deals', args: rest };
}

export function render() {
  if (!DB.meta) return;
  const r = route();
  const tab = r.name === 'to' || r.name === 'trip' ? state.from : r.name;
  document.querySelectorAll('[data-tab]').forEach((a) => {
    if (a.getAttribute('data-tab') === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.body.classList.toggle('full', r.name === 'explore');
  let view;
  switch (r.name) {
    case 'gowild': state.from = 'gowild'; view = viewGoWild(); break;
    case 'explore': state.from = 'explore'; view = viewExplore(); break;
    case 'alerts': state.from = 'alerts'; view = viewAlerts(); break;
    case 'wallet': state.from = 'wallet'; view = viewWallet(); break;
    case 'settings': view = viewSettings(); break;
    case 'status': view = viewStatus(); break;
    case 'to': view = viewRoute((r.args[0] || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3), r.args[1]); break;
    case 'trip': view = state.trip ? viewTrip(state.trip) : null; if (!view) { location.hash = '#deals'; return; } break;
    default: state.from = 'deals'; view = viewDeals();
  }
  app.innerHTML = `<div class="wrap">${view.html}${r.name === 'explore' ? '' : footer()}</div>`;
  if (view.bind) view.bind(app);
  fresh();
}

function footer() {
  return `<footer class="foot"><p>GoWild, Discount Den and Frontier fares come from flyfrontier.com. Every other airline, and the cheapest fares to anywhere, come from Google Flights. Prices refresh through the day; confirm on the airline's site before you book.</p>
    <p>Photographs from Wikimedia Commons, credited in <a class="link" href="#settings">Settings</a>. A private tool, not affiliated with Frontier Airlines or any airline.</p></footer>`;
}

function fresh() {
  const el = document.getElementById('fresh');
  const m = DB.meta, age = Date.now() / 1000 - m.generated;
  const f = (m.lastRun || {}).frontier || {};
  const blocked = (f.blocked || 0) > 0 && !(f.ok > 0);
  el.className = 'fresh' + (blocked || age > 12 * 3600 ? ' bad' : age > 4 * 3600 ? ' stale' : '');
  document.getElementById('freshv').textContent = ago(m.generated);
}

export function go(hash) {
  if (location.hash === hash) render(); else location.hash = hash;
}

let lastHash = location.hash;
window.addEventListener('hashchange', () => {
  closeSheet(true);
  const keepScroll = state.keepScroll;
  state.keepScroll = false;
  render();
  if (!keepScroll) window.scrollTo(0, 0);
  lastHash = location.hash;
});
window.addEventListener('gb:render', (e) => { const y = window.scrollY; render(); if (e.detail && e.detail.keep) window.scrollTo(0, y); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && DB.meta && Date.now() / 1000 - DB.meta.generated > 1800) refresh();
});

async function refresh() {
  try {
    await load();
    render();
  } catch (e) {
    if (!DB.meta) app.innerHTML = `<div class="wrap"><section class="page-head"><h1>No data yet</h1><div class="rule"></div><p>The first scan hasn't published. It runs about every two hours.</p><p style="color:var(--ink-4)">${esc(e.message)}</p></section></div>`;
  }
}

shell();
refresh();
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15 * 60 * 1000);
export { save, S };
