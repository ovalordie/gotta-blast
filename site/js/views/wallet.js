// Wallet: your pass, and the cards whose points can turn into flights.
import { S, save } from '../store.js';
import { ISSUERS, CURRENCIES, AWARD_EST } from '../wallet-data.js';
import { reachable, heldCurrencies } from '../pricing.js';
import { esc, plural } from '../fmt.js';
import { icon, rerender } from '../ui.js';

export function viewWallet() {
  const held = heldCurrencies();
  const mine = ISSUERS.flatMap((i) => i.cards).filter((c) => S.cards[c.id]);
  const reach = reachable();
  let h = `<section class="page-head"><h1>Wallet</h1><div class="rule"></div><p>Your pass, and the cards whose points can turn into flights. It recolours prices around what a trip costs you. Saved on this device only.</p></section>`;
  h += `<div class="sec gw"><div><h2>Flight pass</h2></div></div>
    <div class="passrow"><span class="badge gw">GW</span><span class="t"><b>Frontier GoWild</b><span>${S.pass ? 'On: live pass seats and windows are in the GoWild tab' : 'Off'}</span></span>
      <button class="switch gw" role="switch" aria-checked="${!!S.pass}" aria-label="Frontier GoWild pass" data-pass></button></div>
    <div class="passrow"><span class="badge gw">DD</span><span class="t"><b>Frontier Discount Den</b><span>Use Discount Den fares as your Frontier price</span></span>
      <button class="switch gw" role="switch" aria-checked="${!!S.dd}" aria-label="Discount Den" data-dd></button></div>`;

  h += `<div class="sec pts"><div><h2>Cards</h2><p>${mine.length ? `${plural(mine.length, 'card')}, points reach ${plural(reach.length, 'airline and hotel program')}` : 'Switch on the cards you carry'}</p></div></div>
    <p class="prose" style="margin-top:0">On a trip page you'll see what it would cost in points on the airline that flies it, and which of your cards can get you there. Southwest and JetBlue price awards from the cash fare, so those estimates run close; the others are a guide.</p>`;
  if (mine.length) {
    h += `<p class="label" style="margin:18px 0 0">In your wallet</p>`;
    h += mine.map((c) => cardRow(c, true)).join('');
  }
  for (const iss of ISSUERS) {
    const open = !!S.open[iss.id];
    const rest = iss.cards.filter((c) => !S.cards[c.id]);
    if (!rest.length) continue;
    h += `<div class="issuer"><button data-issuer="${iss.id}" aria-expanded="${open}">${icon('chev')}${esc(iss.name)} <span>${rest.length}</span></button>${open ? rest.map((c) => cardRow(c, false)).join('') : ''}</div>`;
  }
  if (reach.length) {
    h += `<div class="sec pts"><div><h2>Your points can reach</h2><p>Based on the cards you hold and where their points transfer. Transfer partners as of November 2026.</p></div></div>
      <div class="reach">${reach.sort((a, b) => b.air - a.air || a.name.localeCompare(b.name)).map((r) => `<span class="${r.air ? 'air' : ''}">${esc(r.name)}</span>`).join('')}</div>`;
  }
  h += `<div class="sec pts"><div><h2>Point values</h2><p>Cents each point is worth when it replaces cash. Used to estimate award prices; lower means more points per trip.</p></div></div>
    <div class="cpp" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px">
    ${Object.entries(AWARD_EST).map(([k, v]) => `<label class="field" style="margin:0"><label for="cpp-${k}">${esc(CURRENCIES[k].name.split(' (')[0])}</label><input id="cpp-${k}" type="number" inputmode="decimal" step="0.05" min="0.3" max="5" data-cpp="${k}" value="${S.cpp[k] || v.cpp}"></label>`).join('')}</div>`;
  return { html: h, bind };

  function cardRow(c, inWallet) {
    const cur = CURRENCIES[c.cur];
    return `<div class="cardrow"><span class="badge">${cur.short}</span><span class="t"><b>${esc(c.name)}</b><span>${esc(cur.name)}${c.note ? `. ${esc(c.note)}` : ''}</span></span>
      ${inWallet ? `<input class="bal" type="number" inputmode="numeric" min="0" step="1000" placeholder="Balance" aria-label="${esc(cur.name)} balance" data-bal="${c.cur}" value="${S.balances[c.cur] || ''}">` : ''}
      <button class="switch" role="switch" aria-checked="${!!S.cards[c.id]}" aria-label="${esc(c.name)}" data-card="${c.id}"></button></div>`;
  }
}

function bind(root) {
  root.querySelector('[data-pass]').onclick = () => { S.pass = !S.pass; save(); rerender(); };
  root.querySelector('[data-dd]').onclick = () => { S.dd = !S.dd; save(); rerender(); };
  root.querySelectorAll('[data-issuer]').forEach((b) => b.onclick = () => { S.open[b.dataset.issuer] = !S.open[b.dataset.issuer]; save(); rerender(); });
  root.querySelectorAll('[data-card]').forEach((b) => b.onclick = () => { S.cards[b.dataset.card] = !S.cards[b.dataset.card]; save(); rerender(); });
  root.querySelectorAll('[data-bal]').forEach((i) => i.onchange = () => { S.balances[i.dataset.bal] = parseFloat(i.value) || 0; save(); });
  root.querySelectorAll('[data-cpp]').forEach((i) => i.onchange = () => { S.cpp[i.dataset.cpp] = parseFloat(i.value) || null; save(); });
}
