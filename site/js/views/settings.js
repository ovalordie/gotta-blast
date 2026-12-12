// Settings and data status.
import { S, save, theme, setTheme } from '../store.js';
import { DB, place } from '../data.js';
import { BAGS } from '../pricing.js';
import { esc, ago, money } from '../fmt.js';
import { rerender } from '../ui.js';

export function viewSettings() {
  const seg = (k, opts, cur) => `<div class="seg full" role="group">${opts.map(([v, l]) => `<button data-set="${k}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  const credits = Object.entries(DB.credits || {});
  let h = `<section class="page-head"><h1>Settings</h1><div class="rule"></div></section>`;
  h += `<div class="opt-card"><h3>Bags</h3>${seg('bags', [['none', 'No bag'], ['carry', 'Carry-on'], ['checked', '1 checked bag']], S.bags)}
    <p>Every true cost you compare includes this. A $49 Frontier fare and a $120 United fare aren't the same trip if only one of them lets you bring a bag, so the bag is in the number rather than the small print. Fees are typical booking-time prices; Frontier's vary by route and date.</p>
    <p>${Object.values(BAGS).map((b) => `${esc(b.name)} ${b.carry ? money(b.carry) : 'free'} / ${money(b.checked)}${b.varies ? ' (varies)' : ''}`).join(', ')}. Carry-on, then first checked bag, each way.</p></div>`;
  h += `<div class="opt-card"><h3>Your time</h3><div style="display:flex;align-items:center;gap:12px"><input type="range" min="0" max="60" step="1" value="${S.vot || 12}" data-vot style="flex:1" aria-label="Value of an hour"><b style="min-width:72px;text-align:right">${money(S.vot || 12)}/hour</b></div>
    <p>What an extra hour of travel is worth to you. It's how the Best sort decides that saving $100 isn't worth 20 hours. Connections add $15 each and overnight departures $35.</p></div>`;
  h += `<div class="opt-card"><h3>Appearance</h3>${seg('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], theme())}</div>`;
  h += `<div class="opt-card"><h3>Where the numbers come from</h3>
    <p>GoWild, Discount Den and standard Frontier fares are read from Frontier's own booking page, about every two hours and just after midnight, when next-day pass seats open. Other airlines and the cheapest fares to anywhere come from Google Flights. Typical prices are the middle of what each route has cost across the dates scanned. Prices change fast; the airline's site is the final word.</p>
    <p><a class="link" href="#status">Data status and recent runs</a></p></div>`;
  h += `<div class="opt-card"><h3>Photography</h3><p>Destination photographs come from Wikimedia Commons under Creative Commons and public-domain licences.</p>
    ${credits.length ? `<details style="margin-top:10px"><summary class="link" style="cursor:pointer;font-size:.8125rem">All ${credits.length} credits</summary><div class="credits">${credits.map(([code, c]) =>
      `<div><b>${esc(place(code).city)}</b>: <a href="${esc(c.page)}" target="_blank" rel="noopener">${esc(c.title.replace(/^File:/, ''))}</a>, ${esc(c.artist || 'unknown')}, ${esc(c.license)}</div>`).join('')}</div></details>` : ''}</div>`;
  return { html: h, bind };
}

function bind(root) {
  root.querySelectorAll('[data-set]').forEach((b) => b.onclick = () => {
    const k = b.dataset.set, v = b.dataset.v;
    if (k === 'theme') setTheme(v); else { S[k] = v; save(); }
    rerender();
  });
  const v = root.querySelector('[data-vot]');
  if (v) v.oninput = () => { S.vot = +v.value; save(); v.nextElementSibling.textContent = `$${v.value}/hour`; };
}

export function viewStatus() {
  const m = DB.meta, last = m.lastRun || {}, f = last.frontier || {}, c = last.cash || {}, e = last.explore || {};
  const runs = m.runs || [];
  const max = Math.max(1, ...runs.map((r) => (r.f || 0) + (r.c || 0) + (r.e || 0)));
  let h = `<section class="page-head"><h1>Data status</h1><div class="rule"></div><p>The scanner runs on GitHub about every two hours, plus just after midnight Chicago time. Each run checks the routes that are due and publishes here.</p></section>`;
  h += `<div class="opt-card"><dl class="kv">
    <dt>Last update</dt><dd>${esc(ago(m.generated))} (${esc(new Date(m.generated * 1000).toLocaleString())})</dd>
    <dt>Frontier</dt><dd>${f.ok || 0} searches, ${f.gowild || 0} GoWild flights seen, ${f.blocked || 0} refused${f.notes ? `, ${esc(f.notes.join('; '))}` : ''}</dd>
    <dt>Other airlines</dt><dd>${c.ok || 0} searches, ${c.blocked || 0} refused${c.notes ? `, ${esc(c.notes.join('; '))}` : ''}</dd>
    <dt>Explore</dt><dd>${e.ok || 0} dates, ${e.destinations || 0} fares${e.notes ? `, ${esc(e.notes.join('; '))}` : ''}</dd>
    <dt>Last good Frontier check</dt><dd>${esc(ago((m.lastOk || {}).frontier))}</dd>
    <dt>Last good airline check</dt><dd>${esc(ago((m.lastOk || {}).cash))}</dd></dl></div>`;
  h += `<div class="sec"><div><h2>Recent runs</h2><p>Searches per run. Red means Frontier refused that run.</p></div></div><div class="runs">${runs.map((r) =>
    `<span class="${r.fb && !r.f ? 'blk' : ''}" style="height:${Math.max(6, Math.round(100 * ((r.f || 0) + (r.c || 0) + (r.e || 0)) / max))}%" title="${esc(new Date(r.t * 1000).toLocaleString())}"></span>`).join('')}</div>`;
  return { html: h };
}
