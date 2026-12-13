// Alerts: pass windows you asked about, and routes you're tracking.
import { S, save } from '../store.js';
import { DB, place, bestByDest, gowildOn } from '../data.js';
import { esc, money, clock, drel, dshort, addDays, today, offset } from '../fmt.js';
import { icon, rerender } from '../ui.js';
import { opensText } from './gowild.js';

export function viewAlerts() {
  // drop windows for flights that have left
  const t = today();
  const before = S.windows.length;
  S.windows = S.windows.filter((w) => w.date >= t);
  if (S.windows.length !== before) save();

  let h = `<section class="page-head"><h1>Alerts</h1><div class="rule"></div><p>Pass windows you asked to be told about, and routes you're tracking.</p></section>`;
  h += `<div class="sec gw"><div><h2>Pass windows</h2><p>A GoWild seat goes on sale at midnight the day before the flight. These are the ones you set.</p></div></div>`;
  if (!S.windows.length) {
    h += `<div class="empty"><b>No windows set.</b><span>Open any Frontier flight more than a day out and tap <b style="display:inline">Remind me when it opens</b>. You'll see it here, with a calendar reminder you can add so your phone tells you even with the app closed.</span></div>`;
  } else {
    h += `<div class="rows">${S.windows.map((w) => {
      const seat = gowildOn(w.code, w.date, 'out').find((x) => x.fn === w.fn) || gowildOn(w.code, w.date, 'back').find((x) => x.fn === w.fn);
      const inWindow = offset(w.date) <= (w.intl ? 10 : 1);
      const open = inWindow && seat;
      const status = open ? `Open now, ${money(seat.fr.gw, true)}${seat.fr.gws ? `, ${seat.fr.gws} left` : ''}`
        : inWindow ? 'Window open, no pass seats on the last check'
        : `${opensText(w)}${seat ? `. Early booking ${money(seat.fr.gw, true)} for now` : ''}`;
      return `<div class="alert-row"><span class="nm">${esc(place(w.code).city)}<small style="color:var(--ink-3);font-weight:400;margin-left:6px">${esc(w.o)}–${esc(w.d)}</small></span>
        <span class="meta">${esc(`${dshort(w.date)} ${clock(w.dep)}, ${w.fn}`)} · <span class="${open ? 'gwc' : ''}">${esc(status)}</span></span>
        <span class="act"><button class="btn sm" data-ics="${esc(w.id)}">${icon('cal')}Calendar</button><button class="btn sm" data-unwin="${esc(w.id)}" aria-label="Remove">${icon('close')}</button></span></div>`;
    }).join('')}</div>`;
  }

  h += `<div class="sec"><div><h2>Routes you're tracking</h2><p>Prices are recomputed each time new fares come in.</p></div></div>`;
  if (!S.tracked.length) {
    h += `<div class="empty"><b>Nothing tracked yet.</b><span>Open any route and tap the bell to track it.</span></div>`;
  } else {
    const best = bestByDest({ from: 0, to: 130 });
    h += `<div class="rows">${S.tracked.map((x) => {
      const now = best.get(x.code);
      let change = '';
      if (now && x.price) {
        const d = now.price - x.price;
        change = d < 0 ? `<span class="good">down ${money(-d)}</span>` : d > 0 ? `<span class="high">up ${money(d)}</span>` : 'no change';
      }
      return `<div class="alert-row"><a class="nm" href="#to/${x.code}">${esc(place(x.code).city)}</a>
        <span class="meta">${now ? `now ${money(now.price)} on ${esc(dshort(now.date))}` : 'no fare right now'}${change ? ` · ${change} since you started` : ''}</span>
        <span class="act"><a class="btn sm" href="#to/${x.code}">Open</a><button class="btn sm" data-untrack="${x.code}" aria-label="Stop tracking">${icon('close')}</button></span></div>`;
    }).join('')}</div>`;
  }
  return { html: h, bind };
}

function ics(w) {
  const open = addDays(w.date, w.intl ? -10 : -1).replace(/-/g, '');
  const p = place(w.code);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gotta Blast//EN', 'BEGIN:VEVENT',
    `UID:${w.id.replace(/[^A-Za-z0-9]/g, '')}@gottablast`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=America/Chicago:${open}T000000`, `DTEND;TZID=America/Chicago:${open}T001500`,
    `SUMMARY:GoWild window opens: ${w.o} to ${w.d} ${w.fn}`,
    `DESCRIPTION:Pass seats for ${w.fn} to ${p.city} on ${w.date} go on sale now. Book on flyfrontier.com.`,
    'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:GoWild window open', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return lines.join('\r\n');
}

function bind(root) {
  root.querySelectorAll('[data-unwin]').forEach((b) => b.onclick = () => { S.windows = S.windows.filter((w) => w.id !== b.dataset.unwin); save(); rerender(); });
  root.querySelectorAll('[data-untrack]').forEach((b) => b.onclick = () => { S.tracked = S.tracked.filter((x) => x.code !== b.dataset.untrack); save(); rerender(); });
  root.querySelectorAll('[data-ics]').forEach((b) => b.onclick = () => {
    const w = S.windows.find((x) => x.id === b.dataset.ics);
    const blob = new Blob([ics(w)], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `gowild-${w.o}-${w.d}-${w.date}.ics`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}
