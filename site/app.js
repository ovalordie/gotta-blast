/* Gotta Blast: reads the JSON the scanner publishes and renders the board, route pages and wallet. */
(function () {
  'use strict';

  // ------------------------------------------------------------------ constants
  // Revenue-based programs price awards off the cash fare, so cash / (cents per point) is a fair
  // estimate. Dynamic programs (Delta, United, American, Atmos) drift more; the UI says so.
  var PROGRAMS = {
    wn: { name: 'Southwest Rapid Rewards', short: 'Southwest pts', codes: ['WN'], cpp: 1.35 },
    b6: { name: 'JetBlue TrueBlue', short: 'TrueBlue pts', codes: ['B6'], cpp: 1.35 },
    ua: { name: 'United MileagePlus', short: 'United miles', codes: ['UA'], cpp: 1.25 },
    dl: { name: 'Delta SkyMiles', short: 'Delta miles', codes: ['DL'], cpp: 1.15 },
    aa: { name: 'American AAdvantage', short: 'AA miles', codes: ['AA'], cpp: 1.3 },
    as: { name: 'Atmos Rewards (Alaska, Hawaiian)', short: 'Atmos pts', codes: ['AS', 'HA'], cpp: 1.3 },
    f9: { name: 'Frontier Miles', short: 'Frontier miles', codes: [], cpp: null }
  };
  // Transfer partners among US airline programs, checked against two published charts in Nov 2026.
  var BANKS = {
    chase: { name: 'Chase Ultimate Rewards', to: { wn: 1, ua: 1, b6: 1 } },
    amex: { name: 'Amex Membership Rewards', to: { dl: 1, b6: 0.8 } },
    citi: { name: 'Citi ThankYou', to: { aa: 1, b6: 1 } },
    capone: { name: 'Capital One Miles', to: { b6: 0.6 } },
    bilt: { name: 'Bilt Rewards', to: { ua: 1, wn: 1, b6: 1, as: 1 } }
  };
  var CODE_TO_PROG = {};
  Object.keys(PROGRAMS).forEach(function (k) { PROGRAMS[k].codes.forEach(function (c) { CODE_TO_PROG[c] = k; }); });
  var SECURITY_FEE = 5.6; // per flight segment, paid on every US award ticket
  var DAYS = 17;

  // ------------------------------------------------------------------- settings
  var DEFAULTS = {
    pass: false, dd: false, banks: {}, progs: {}, bal: {}, cpp: {}, vot: 12,
    dir: 'out', day: 1, ret: 3, gwOnly: false, nonstop: false, under: false, sort: 'cheap', legSort: 'cheap'
  };
  var S = load();
  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem('gb-settings') || '{}') || {}; } catch (e) { s = {}; }
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) { out[k] = k in s ? s[k] : JSON.parse(JSON.stringify(DEFAULTS[k])); });
    return out;
  }
  function save() { try { localStorage.setItem('gb-settings', JSON.stringify(S)); } catch (e) { /* private mode */ } }
  function cpp(p) { var v = parseFloat(S.cpp[p]); return v > 0 ? v : PROGRAMS[p].cpp; }
  function walletEmpty() {
    return !Object.keys(S.banks).some(function (k) { return S.banks[k]; }) &&
      !Object.keys(S.progs).some(function (k) { return S.progs[k]; });
  }

  // ----------------------------------------------------------------------- data
  var D = null;
  function loadData() {
    var bust = '?t=' + Math.floor(Date.now() / 60000);
    return fetch('data/meta.json' + bust, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('meta ' + r.status);
      return r.json();
    }).then(function (meta) {
      var v = '?v=' + meta.generated;
      return Promise.all([
        fetch('data/frontier.json' + v).then(function (r) { return r.ok ? r.json() : {}; }),
        fetch('data/cash.json' + v).then(function (r) { return r.ok ? r.json() : {}; })
      ]).then(function (res) { D = { meta: meta, fr: res[0] || {}, cash: res[1] || {} }; });
    });
  }

  // --------------------------------------------------------------------- format
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(x, cents) {
    if (x == null || isNaN(x)) return '';
    if (cents && Math.round(x * 100) % 100 !== 0) return '$' + x.toFixed(2);
    return '$' + Math.round(x).toLocaleString('en-US');
  }
  function seatsLeft(n) { return n + (n === 1 ? ' seat' : ' seats') + ' left'; }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function kpts(n) { return n >= 10000 ? (Math.round(n / 100) / 10).toLocaleString('en-US') + 'k' : num(n); }
  function clock(iso) {
    if (!iso) return '';
    var h = +iso.slice(11, 13), m = iso.slice(14, 16);
    return ((h % 12) || 12) + ':' + m + (h < 12 ? ' am' : ' pm');
  }
  function dur(min) {
    if (min == null) return '';
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m + 'm';
  }
  function ago(t) {
    if (!t) return 'never';
    var s = Date.now() / 1000 - t;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400 * 2) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' days ago';
  }
  function chicagoToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function addDays(iso, n) {
    var p = iso.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dparts(iso) { var p = iso.split('-'); var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); return { w: WD[d.getUTCDay()], d: +p[2], m: MO[+p[1] - 1], y: +p[0] }; }
  function dayLabel(off, iso) {
    if (off === 0) return 'Today';
    if (off === 1) return 'Tomorrow';
    var p = dparts(iso); return p.w + ' ' + p.m + ' ' + p.d;
  }
  function nextDay(dep, arr) { return dep && arr && arr.slice(0, 10) > dep.slice(0, 10) ? ' +1' : ''; }

  // ---------------------------------------------------------------------- links
  function frontierLink(o, d, iso) {
    var p = dparts(iso);
    var dd = p.m + ' ' + (p.d < 10 ? '0' : '') + p.d + ', ' + p.y;
    return 'https://booking.flyfrontier.com/Flight/InternalSelect?o1=' + o + '&d1=' + d + '&dd1=' + encodeURIComponent(dd) + '&ADT=1&mon=true&promo=';
  }
  function varint(n) { var o = []; for (;;) { var b = n & 127; n = n >>> 7; if (n) o.push(b | 128); else { o.push(b); return o; } } }
  function lenField(f, bytes) { return varint((f << 3) | 2).concat(varint(bytes.length), bytes); }
  function utf8(s) { return Array.prototype.slice.call(new TextEncoder().encode(s)); }
  function googleLink(origins, dests, iso) {
    var fd = lenField(2, utf8(iso));
    origins.forEach(function (c) { fd = fd.concat(lenField(13, lenField(2, utf8(c)))); });
    dests.forEach(function (c) { fd = fd.concat(lenField(14, lenField(2, utf8(c)))); });
    var info = lenField(3, fd).concat([0x42, 1, 1, 0x48, 1, 0x98, 1, 2]);
    var tfs = btoa(String.fromCharCode.apply(null, info));
    return 'https://www.google.com/travel/flights/search?tfs=' + encodeURIComponent(tfs) + '&hl=en-US&curr=USD';
  }

  // --------------------------------------------------------------------- points
  function ways(p) {
    // every way the wallet reaches program p: [{label, ratio, bal}]
    var out = [];
    if (S.progs[p]) out.push({ label: 'your ' + PROGRAMS[p].name.split(' (')[0], ratio: 1, key: p });
    Object.keys(BANKS).forEach(function (b) {
      if (S.banks[b] && BANKS[b].to[p]) out.push({ label: BANKS[b].name.split(' ')[0] + ' ' + ratioText(BANKS[b].to[p]), ratio: BANKS[b].to[p], key: b });
    });
    return out;
  }
  function ratioText(r) { return r === 1 ? '1:1' : r === 0.8 ? '5:4' : r === 0.6 ? '5:3' : '1:' + r; }
  function estimate(row) {
    var p = CODE_TO_PROG[row.code];
    if (!p || !PROGRAMS[p].cpp) return null;
    var segs = (row.stops || 0) + 1;
    var pts = Math.max(0, row.price - SECURITY_FEE * segs) / (cpp(p) / 100);
    pts = Math.max(1000, Math.round(pts / 100) * 100);
    return { prog: p, pts: pts, tax: SECURITY_FEE * segs, row: row };
  }
  function pointsFor(rows, flights) {
    // cheapest award the wallet can reach (or any award, when the wallet is empty)
    var best = null, empty = walletEmpty();
    rows.forEach(function (r) {
      var e = estimate(r);
      if (!e) return;
      var w = ways(e.prog);
      if (!empty && !w.length) return;
      if (!best || e.row.price < best.row.price) { e.ways = w; best = e; }
    });
    if (S.progs.f9 || empty) {
      (flights || []).forEach(function (f) {
        if (f.miles && (!best || f.miles < best.pts)) best = { prog: 'f9', pts: f.miles, tax: null, ways: S.progs.f9 ? [{ label: 'your Frontier Miles', ratio: 1, key: 'f9' }] : [], frontier: f };
      });
    }
    return best;
  }
  function afford(e) {
    if (!e || !e.ways || !e.ways.length) return '';
    var have = 0;
    e.ways.forEach(function (w) { var b = parseFloat(S.bal[w.key]); if (b > 0) have = Math.max(have, b * w.ratio); });
    if (!have) return '';
    return have >= e.pts ? 'you have enough' : 'short ' + kpts(e.pts - have);
  }

  // -------------------------------------------------------------------- summary
  function dests(dir) {
    var homes = D.meta.homes, hc = D.meta.homeCode, set = {};
    Object.keys(D.fr).forEach(function (k) {
      var p = k.split('-');
      if (dir === 'out' && homes.indexOf(p[0]) >= 0 && homes.indexOf(p[1]) < 0) set[p[1]] = 1;
      if (dir === 'back' && homes.indexOf(p[1]) >= 0 && homes.indexOf(p[0]) < 0) set[p[0]] = 1;
    });
    Object.keys(D.cash).forEach(function (k) {
      var p = k.split('-');
      if (dir === 'out' && p[0] === hc) set[p[1]] = 1;
      if (dir === 'back' && p[1] === hc) set[p[0]] = 1;
    });
    return Object.keys(set);
  }
  function cashKey(dest, dir) { return dir === 'out' ? D.meta.homeCode + '-' + dest : dest + '-' + D.meta.homeCode; }
  function isFrontierRow(r) { return r.code === 'F9' || (r.airlines || []).every(function (a) { return /frontier/i.test(a); }); }

  function summary(dest, iso, dir) {
    var homes = D.meta.homes, flights = [], tFr = 0, any = false, allNs = true;
    homes.forEach(function (h) {
      var o = dir === 'out' ? h : dest, d = dir === 'out' ? dest : h;
      var e = (D.fr[o + '-' + d] || {})[iso];
      if (!e) return;
      any = true; tFr = Math.max(tFr, e.t || 0);
      if (e.ns) return;
      allNs = false;
      (e.f || []).forEach(function (f) { var c = Object.assign({}, f); c.o = o; c.d = d; flights.push(c); });
    });
    var ce = (D.cash[cashKey(dest, dir)] || {})[iso];
    var rows = ce ? ce.r || [] : [];
    var gwf = flights.filter(function (f) { return f.gw != null; });
    gwf.sort(function (a, b) { return a.gw - b.gw || (b.gws || 99) - (a.gws || 99); });
    var own = flights.filter(function (f) { return !f.partner; });
    var bookable = own.filter(function (f) { return !f.so; });
    var minOf = function (arr, k) { var v = null; arr.forEach(function (f) { if (f[k] && (v == null || f[k] < v)) v = f[k]; }); return v; };
    var other = rows.filter(function (r) { return !isFrontierRow(r); });
    var s = {
      dest: dest, iso: iso, dir: dir, flights: flights, rows: rows, other: other,
      checkedFr: tFr, checkedCash: ce ? ce.t : 0, frChecked: any, noService: any && allNs,
      soldOut: own.length > 0 && !bookable.length,
      gwEarly: earlyBooking(dest, iso, dir),
      gw: gwf.length ? { price: gwf[0].gw, seats: gwf[0].gws, count: gwf.length, f: gwf[0] } : null,
      std: minOf(own, 'std'), dd: minOf(own, 'dd'),
      cheapOther: other[0] || null,
      nonstop: bookable.some(function (f) { return f.stops === 0; }) || rows.some(function (r) { return r.stops === 0; }),
      typical: D.meta.typical[cashKey(dest, dir)] || null
    };
    s.points = pointsFor(rows, own);
    s.frCash = S.dd && s.dd ? s.dd : s.std;
    var opts = [];
    if (S.pass && s.gw) opts.push({ price: s.gw.price, kind: 'gw', note: gwLabel(s) + (s.gw.seats ? ', ' + seatsLeft(s.gw.seats) : '') });
    else {
      if (s.cheapOther) opts.push({ price: s.cheapOther.price, kind: 'cash', note: airlineName(s.cheapOther) + (s.cheapOther.stops ? '' : ', nonstop') });
      if (s.frCash) opts.push({ price: s.frCash, kind: 'cash', note: S.dd && s.dd ? 'Frontier Discount Den' : 'Frontier' });
      opts.sort(function (a, b) { return a.price - b.price; });
    }
    s.head = opts[0] || null;
    s.hasData = !!(s.head || s.gw || rows.length || flights.length);
    return s;
  }
  // Domestic GoWild opens the day before departure, international ten days before. A GoWild
  // price on a later date is Frontier's early-booking price, which adds a per-flight charge.
  function earlyBooking(dest, iso, dir) {
    var s = stn(dest), days = Math.round((Date.parse(iso) - Date.parse(chicagoToday())) / 86400000);
    return days > (s && s.domestic === false ? 10 : 1);
  }
  function gwLabel(s) { return s.gwEarly ? 'GoWild early booking' : 'GoWild'; }
  function airlineName(r) {
    var a = r.airlines || [];
    if (!a.length) return r.code || 'Airline';
    return a.length > 1 ? a[0] + ' + ' + (a.length - 1) : a[0];
  }
  function stn(code) { return (D.meta.stations || {})[code] || null; }
  function cityOf(code) { var s = stn(code); return s ? cleanCity(s.city) : code; }
  function cleanCity(c) { return String(c || '').replace(/\s*\([A-Z]{3}\)\s*$/, '').replace(/,\s*[A-Z]{2}$/, ''); }
  function regionOf(code) {
    var s = stn(code);
    if (!s) return '';
    return s.domestic ? (s.state || '') : (s.countryName || s.country || '');
  }
  function deal(s) {
    if (!s.typical || !s.head || s.head.kind === 'gw') return '';
    var p = s.head.price, t = s.typical;
    if (p <= t.lo) return '<span class="deal good">Below usual</span>';
    if (p >= t.hi) return '<span class="deal high">Above usual</span>';
    return '';
  }

  // ---------------------------------------------------------------- date strip
  function dateStrip(selected, onPick, perDay, label) {
    var today = chicagoToday(), html = '<div class="dates" role="group" aria-label="' + esc(label) + '">';
    for (var i = 0; i < DAYS; i++) {
      var iso = addDays(today, i), p = dparts(iso), info = perDay ? perDay(iso) : null;
      var top = i === 0 ? 'Today' : i === 1 ? 'Tmrw' : p.w;
      html += '<button class="day" data-day="' + i + '" aria-pressed="' + (i === selected) + '">' +
        '<span class="dw">' + top + '</span><span class="dn">' + p.m + ' ' + p.d + '</span>' +
        '<span class="dp' + (info && info.gw ? ' gw' : '') + '">' + (info ? esc(info.text) : '') + '</span></button>';
    }
    return html + '</div>';
  }
  function bindStrip(root, attr, cb) {
    root.querySelectorAll('.dates[data-k="' + attr + '"] .day').forEach(function (b) {
      b.addEventListener('click', function () { cb(+b.getAttribute('data-day')); });
    });
  }

  // ----------------------------------------------------------------- the board
  function viewBoard() {
    var today = chicagoToday(), iso = addDays(today, S.day), dir = S.dir;
    var list = dests(dir).map(function (d) { return summary(d, iso, dir); });
    var shown = list.filter(function (s) { return s.hasData; });
    var unchecked = list.length - shown.length;
    if (S.gwOnly) shown = shown.filter(function (s) { return s.gw; });
    if (S.nonstop) shown = shown.filter(function (s) { return s.nonstop; });
    if (S.under) shown = shown.filter(function (s) { return s.head && s.head.price < 100; });
    var byPrice = function (a, b) { return (a.head ? a.head.price : 1e9) - (b.head ? b.head.price : 1e9); };
    var sorts = {
      cheap: byPrice,
      seats: function (a, b) { return (b.gw ? b.gw.count : -1) - (a.gw ? a.gw.count : -1) || byPrice(a, b); },
      az: function (a, b) { return cityOf(a.dest).localeCompare(cityOf(b.dest)); },
      nonstop: function (a, b) { return (b.nonstop - a.nonstop) || byPrice(a, b); }
    };
    shown.sort(sorts[S.sort] || byPrice);

    var perDay = function (dIso) {
      var gw = 0, low = null;
      dests(dir).forEach(function (d) {
        var s = summary(d, dIso, dir);
        if (s.gw && !s.gwEarly) gw++;
        if (s.head && (low == null || s.head.price < low)) low = s.head.price;
      });
      if (gw && (S.pass || S.gwOnly)) return { gw: true, text: gw + ' GoWild' };
      if (low != null) return { text: 'from ' + money(low) };
      if (gw) return { gw: true, text: gw + ' GoWild' };
      return null;
    };

    var home = D.meta.homeLabel || D.meta.homes.join(' + ');
    var h = '<section class="head"><h1>' + (dir === 'out' ? 'From ' + esc(home) : 'Back to ' + esc(home)) + '</h1>' +
      '<p>' + esc(D.meta.homes.join(' and ')) + ', one way, ' + esc(S.day < 2 ? dayLabel(S.day, iso).toLowerCase() : dayLabel(S.day, iso)) +
      '. GoWild seats from flyfrontier.com, every other airline from Google Flights.</p></section>';
    h += statusBanner();
    h += '<div class="controls"><div class="seg" role="group" aria-label="Direction">' +
      '<button data-dir="out" aria-pressed="' + (dir === 'out') + '">Leaving ' + esc(home) + '</button>' +
      '<button data-dir="back" aria-pressed="' + (dir === 'back') + '">Coming home</button></div></div>';
    h += dateStrip(S.day, null, perDay, 'Travel date').replace('class="dates"', 'class="dates" data-k="day"');
    h += '<div class="passbar"><p><b>GoWild pass</b> ' + (S.pass ? 'on: GoWild prices lead where seats are open.' : 'off: showing what a ticket costs in cash.') + '</p>' +
      '<button class="switch" role="switch" aria-checked="' + S.pass + '" aria-label="I have a GoWild pass" data-act="pass"></button></div>';
    h += '<div class="chips">' +
      chip('gwOnly', 'GoWild open', 'gwchip') + chip('nonstop', 'Nonstop') + chip('under', 'Under $100') +
      '<label class="sort">Sort <select data-act="sort">' +
      opt('cheap', 'Cheapest') + opt('seats', 'Most GoWild flights') + opt('nonstop', 'Nonstop first') + opt('az', 'A to Z') +
      '</select></label></div>';

    h += '<div class="board"><div class="bhead" aria-hidden="true"><span>Destination</span><span class="gwh">GoWild</span>' +
      '<span>Frontier</span><span>Other airlines</span><span class="pth">Points</span><span>Checked</span></div>';
    if (!shown.length) {
      h += '<p class="empty">' + (list.length && !unchecked ? 'Nothing matches these filters for this date.' :
        'No fares for this date yet. Days 0 to 1 refresh every couple of hours; later dates refresh about once a day.') + '</p>';
    }
    shown.forEach(function (s) { h += boardRow(s); });
    h += '</div>';
    if (unchecked > 0 && shown.length) h += '<p class="secnote" style="margin:12px 0 0">' + unchecked + ' more destinations have not been checked for this date yet.</p>';
    return h;

    function chip(k, label, cls) { return '<button class="chip ' + (cls || '') + '" data-chip="' + k + '" aria-pressed="' + !!S[k] + '">' + label + '</button>'; }
    function opt(v, label) { return '<option value="' + v + '"' + (S.sort === v ? ' selected' : '') + '>' + label + '</option>'; }
  }

  function boardRow(s) {
    var d = s.dest, region = regionOf(d), lanes = '', airports = {};
    s.flights.forEach(function (f) { airports[s.dir === 'out' ? f.o : f.d] = 1; });
    s.rows.forEach(function (r) { airports[s.dir === 'out' ? r.from : r.to] = 1; });
    var aps = Object.keys(airports).filter(function (a) { return D.meta.homes.indexOf(a) >= 0; }).sort().join(', ');
    var bits = [];
    if (aps) bits.push(aps);
    bits.push(s.nonstop ? 'nonstop' : 'connections');
    if (s.gw) bits.push(s.gw.count + ' GoWild flight' + (s.gw.count > 1 ? 's' : '') + (s.gwEarly ? ' (early booking)' : ''));
    else if (s.noService && !s.rows.length) bits.push('no Frontier service');
    else if (s.soldOut) bits.push('Frontier sold out');

    if (s.gw) lanes += '<span class="lane gw">' + gwLabel(s) + ' <b>' + money(s.gw.price, true) + '</b>' + (s.gw.seats ? ' ' + seatsLeft(s.gw.seats) : '') + '</span>';
    else if (s.soldOut) lanes += '<span class="lane off">Frontier sold out</span>';
    else if (s.frChecked && !s.noService && s.flights.length) lanes += '<span class="lane off">GoWild not open</span>';
    if (s.frCash) lanes += '<span class="lane">Frontier <b>' + money(s.frCash) + '</b></span>';
    if (s.cheapOther) lanes += '<span class="lane">' + esc(airlineName(s.cheapOther)) + ' <b>' + money(s.cheapOther.price) + '</b></span>';
    if (s.points && !walletEmpty()) lanes += '<span class="lane pts"><b>' + kpts(s.points.pts) + '</b> ' + esc(PROGRAMS[s.points.prog].short) + '</span>';

    var head = s.head, checked = Math.max(s.checkedFr, s.checkedCash);
    var h = '<a class="row" href="#to-' + esc(d) + '">' +
      '<span class="city">' + esc(cityOf(d)) + (region ? '<small>' + esc(region) + '</small>' : '') + '</span>' +
      '<span class="meta">' + esc(bits.join(', ')) + '</span>' +
      '<span class="price' + (head && head.kind === 'gw' ? ' gw' : '') + '">' + (head ? money(head.price, head.kind === 'gw') : '<span style="color:var(--ink-4)">—</span>') + '</span>' +
      '<span class="pnote' + (head && head.kind === 'gw' ? ' gw' : '') + '">' + (head ? esc(head.note) : '') + ' ' + deal(s) + '</span>' +
      '<span class="lanes">' + lanes + '</span>';
    // desktop cells
    h += cell('gw', s.gw ? money(s.gw.price, true) : s.soldOut ? 'Sold out' : (s.frChecked && s.flights.length ? 'Not open' : '—'), s.gw ? (s.gwEarly ? 'early booking' : (s.gw.seats ? seatsLeft(s.gw.seats) : 'open')) + (s.gw.count > 1 ? ', ' + s.gw.count + ' flights' : '') : '');
    h += cell('', s.frCash ? money(s.frCash) : '—', s.frCash ? (S.dd && s.dd ? 'Discount Den' : 'standard') + (s.dd && !S.dd ? ', DD ' + money(s.dd) : '') : (s.noService ? 'no service' : s.soldOut ? 'sold out' : ''));
    h += cell('', s.cheapOther ? money(s.cheapOther.price) : '—', s.cheapOther ? airlineName(s.cheapOther) + (s.cheapOther.stops ? ', ' + s.cheapOther.stops + ' stop' + (s.cheapOther.stops > 1 ? 's' : '') : ', nonstop') : '', deal(s));
    h += cell('pt', s.points && !walletEmpty() ? kpts(s.points.pts) : '—', s.points && !walletEmpty() ? PROGRAMS[s.points.prog].short + (s.points.row ? ', ' + money(s.points.row.price) + ' fare' : '') : (walletEmpty() ? 'set up wallet' : ''));
    h += '<span class="cell r">' + esc(ago(checked)) + '</span>';
    return h + '</a>';

    function cell(cls, big, small, extra) {
      var nil = big === '—' || big === 'Not open' || big === 'Sold out';
      return '<span class="cell ' + cls + (nil ? ' nil' : '') + '"><b>' + esc(big) + '</b>' + esc(small || '') + (extra ? ' ' + extra : '') + '</span>';
    }
  }

  // ---------------------------------------------------------------- route page
  function viewRoute(dest) {
    var today = chicagoToday();
    if (S.ret <= S.day) S.ret = Math.min(DAYS - 1, S.day + 2);
    var outIso = addDays(today, S.day), retIso = addDays(today, S.ret);
    var home = D.meta.homeLabel || D.meta.homes.join(' + ');
    var out = summary(dest, outIso, 'out'), back = summary(dest, retIso, 'back');
    var region = regionOf(dest);

    var h = '<a class="back" href="#board">Back to the board</a>';
    h += '<section class="head" style="padding-top:6px"><h1>' + esc(cityOf(dest)) + '</h1>' +
      '<p>' + esc(dest) + (region ? ', ' + esc(region) : '') + '. Prices are one way, so you can mix airlines in each direction.</p></section>';

    var perOut = function (iso) { return dayInfo(summary(dest, iso, 'out')); };
    var perBack = function (iso) { return dayInfo(summary(dest, iso, 'back')); };

    h += '<h2 class="sec">' + esc(home) + ' to ' + esc(cityOf(dest)) + '</h2>';
    h += dateStrip(S.day, null, perOut, 'Outbound date').replace('class="dates"', 'class="dates" data-k="day"');
    h += legsSection(out);

    h += '<h2 class="sec">' + esc(cityOf(dest)) + ' back to ' + esc(home) + '</h2>';
    h += dateStrip(S.ret, null, perBack, 'Return date').replace('class="dates"', 'class="dates" data-k="ret"');
    h += legsSection(back);

    var tOut = out.typical;
    if (tOut) h += '<p class="usual">Cash fares ' + esc(home) + ' to ' + esc(cityOf(dest)) + ' usually run ' + money(tOut.lo) + ' to ' + money(tOut.hi) + ' one way (' + tOut.n + ' checks over the last 60 days).</p>';
    return h;

    function dayInfo(s) {
      if (s.gw && S.pass) return { gw: true, text: money(s.gw.price) };
      if (s.head) return { text: money(s.head.price) };
      if (s.gw) return { gw: true, text: 'GoWild' };
      return null;
    }
  }

  function legsSection(s) {
    var h = '', o, d, homes = D.meta.homes;
    // Frontier
    h += '<p class="sublabel">Frontier' + (s.checkedFr ? ', checked ' + esc(ago(s.checkedFr)) : '') + '</p>';
    var fl = s.flights.slice().sort(function (a, b) { return a.dep < b.dep ? -1 : 1; });
    if (!s.frChecked) h += '<p class="empty">Frontier hasn\'t been checked for this date yet.</p>';
    else if (!fl.length) h += '<p class="empty">No Frontier flights this day.</p>';
    else {
      h += '<div class="legs">';
      fl.forEach(function (f) {
        var main = f.so ? { p: '<span style="color:var(--ink-4)">—</span>', cls: '', n: 'Sold out' } : S.pass && f.gw != null ? { p: money(f.gw, true), cls: 'gw', n: gwLabel(s) + (f.gws ? ', ' + seatsLeft(f.gws) : '') } :
          (S.dd && f.dd ? { p: money(f.dd), cls: '', n: 'Discount Den' } : { p: money(f.std), cls: '', n: 'Standard' });
        var fares = '';
        if (f.gw != null) fares += '<span class="lane gw">' + gwLabel(s) + ' <b>' + money(f.gw, true) + '</b>' + (f.gws ? ' ' + seatsLeft(f.gws) : '') + '</span>';
        else if (f.so) fares += '<span class="lane off">Sold out</span>';
        else if (f.partner) fares += '<span class="lane off">Partner flight, no GoWild</span>';
        else fares += '<span class="lane off">GoWild not open</span>';
        if (f.dd) fares += '<span class="lane">Discount Den <b>' + money(f.dd) + '</b></span>';
        if (f.std) fares += '<span class="lane">Standard <b>' + money(f.std) + '</b></span>';
        if (f.miles) fares += '<span class="lane pts"><b>' + kpts(f.miles) + '</b> Frontier miles</span>';
        var route = f.o + ' to ' + f.d + (f.via && f.via.length ? ' via ' + f.via.join(', ') : '');
        h += '<div class="leg"><span class="t">' + clock(f.dep) + ' – ' + clock(f.arr) + nextDay(f.dep, f.arr) + '<small>' + esc(dur(f.dur)) + '</small></span>' +
          '<span class="s">' + esc(route + ', ' + (f.stops ? f.stops + ' stop' + (f.stops > 1 ? 's' : '') : 'nonstop') + ', ' + f.fn.replace(/\+/g, ' + ')) + '</span>' +
          '<span class="p ' + main.cls + '">' + main.p + '</span><span class="ps">' + esc(main.n) + '</span>' +
          '<span class="fares">' + fares + '</span></div>';
      });
      h += '</div>';
    }
    var origins = {};
    fl.forEach(function (f) { origins[f.o + '>' + f.d] = [f.o, f.d]; });
    if (!fl.length) homes.forEach(function (x) { origins[x] = s.dir === 'out' ? [x, s.dest] : [s.dest, x]; });
    h += '<div class="actions">';
    Object.keys(origins).forEach(function (k) {
      o = origins[k][0]; d = origins[k][1];
      h += '<a class="btn frontier" target="_blank" rel="noopener" href="' + esc(frontierLink(o, d, s.iso)) + '">Book ' + esc(o) + ' to ' + esc(d) + ' on Frontier</a>';
    });
    h += '</div>';

    // Other airlines
    h += '<p class="sublabel" style="margin-top:24px">Other airlines' + (s.checkedCash ? ', checked ' + esc(ago(s.checkedCash)) : '') + '</p>';
    var rows = s.other.slice();
    if (!s.checkedCash) h += '<p class="empty">Other airlines haven\'t been checked for this date yet.</p>';
    else if (!rows.length) h += '<p class="empty">No other airlines found this day.</p>';
    else {
      if (S.legSort === 'value') {
        var fastest = Math.min.apply(null, rows.map(function (r) { return r.dur || 1e9; }));
        rows.forEach(function (r) {
          var hr = +r.dep.slice(11, 13);
          r._cost = r.price + (S.vot || 12) * Math.max(0, (r.dur - fastest) / 60) + 15 * r.stops + ((hr >= 22 || hr < 5) ? 35 : 0);
        });
        rows.sort(function (a, b) { return a._cost - b._cost; });
      }
      h += '<div class="seg" role="group" aria-label="Sort other airlines" style="margin:2px 0 8px">' +
        '<button data-legsort="cheap" aria-pressed="' + (S.legSort !== 'value') + '">Cheapest</button>' +
        '<button data-legsort="value" aria-pressed="' + (S.legSort === 'value') + '">Worth your time</button></div>';
      h += '<div class="legs">';
      rows.forEach(function (r) {
        var e = estimate(r), pts = '';
        if (e) {
          var w = ways(e.prog), a = afford(Object.assign({ ways: w }, e));
          pts = '≈ ' + kpts(e.pts) + ' ' + PROGRAMS[e.prog].short + ' + ' + money(e.tax, true) +
            (w.length ? ', via ' + w.map(function (x) { return x.label; }).join(' or ') : '') + (a ? ', ' + a : '');
        }
        var via = r.legs && r.legs.length > 1 ? ' via ' + r.legs.slice(0, -1).map(function (l) { return l.to; }).join(', ') : '';
        var fns = (r.legs || []).map(function (l) { return l.fn; }).filter(Boolean).join(' + ');
        h += '<div class="leg"><span class="t">' + clock(r.dep) + ' – ' + clock(r.arr) + nextDay(r.dep, r.arr) + '<small>' + esc(dur(r.dur)) + '</small></span>' +
          '<span class="s">' + esc(airlineName(r) + ', ' + r.from + ' to ' + r.to + via + ', ' + (r.stops ? r.stops + ' stop' + (r.stops > 1 ? 's' : '') : 'nonstop') + (fns ? ', ' + fns : '')) + '</span>' +
          '<span class="p">' + money(r.price) + '</span><span class="ps pts">' + esc(pts) + '</span></div>';
      });
      h += '</div>';
    }
    var og = s.dir === 'out' ? homes : [s.dest], dg = s.dir === 'out' ? [s.dest] : homes;
    h += '<div class="actions"><a class="btn" target="_blank" rel="noopener" href="' + esc(googleLink(og, dg, s.iso)) + '">Open in Google Flights</a></div>';
    return h;
  }

  // -------------------------------------------------------------------- wallet
  function viewWallet() {
    var h = '<section class="head"><h1>Wallet</h1><p>Your pass and the points you carry. It changes which price leads on the board and turns cash fares into points estimates. Saved on this device only.</p></section>';
    h += '<h2 class="sec gw">Passes and clubs</h2><div class="group">' +
      optRow('pass', 'Frontier GoWild pass', 'GoWild prices lead wherever seats are open.', S.pass) +
      optRow('dd', 'Frontier Discount Den', 'Use Discount Den fares as your Frontier cash price.', S.dd) + '</div>';
    h += '<h2 class="sec pts">Card points</h2><div class="group">';
    Object.keys(BANKS).forEach(function (b) {
      var to = Object.keys(BANKS[b].to).map(function (p) { return PROGRAMS[p].name.split(' (')[0].replace(/ (Rapid Rewards|TrueBlue|MileagePlus|SkyMiles|AAdvantage)$/, '') + ' ' + ratioText(BANKS[b].to[p]); }).join(', ');
      h += optRow('bank:' + b, BANKS[b].name, 'Transfers to ' + to, !!S.banks[b], b);
    });
    h += '</div><h2 class="sec pts">Airline miles</h2><div class="group">';
    Object.keys(PROGRAMS).forEach(function (p) {
      h += optRow('prog:' + p, PROGRAMS[p].name, p === 'f9' ? 'Shown when Frontier lists a miles price.' : 'Estimated at ' + cpp(p) + '¢ per point.', !!S.progs[p], p);
    });
    h += '</div><h2 class="sec pts">Point values</h2><p class="secnote">Cents each point is worth when it replaces cash. Lower means more points per trip.</p><div class="cpp">';
    Object.keys(PROGRAMS).forEach(function (p) {
      if (!PROGRAMS[p].cpp) return;
      h += '<label>' + esc(PROGRAMS[p].name.split(' (')[0]) + '<input type="number" inputmode="decimal" step="0.05" min="0.3" max="5" data-cpp="' + p + '" value="' + cpp(p) + '"></label>';
    });
    h += '<label>Your time, $ per hour<input type="number" inputmode="decimal" step="1" min="0" max="200" data-vot value="' + (S.vot || 12) + '"></label></div>';
    h += '<p class="fine">Points are estimates from the cash fare, minus the $5.60 security fee you pay on each award flight. Southwest and JetBlue price awards from the cash fare, so their estimates run close. Delta, United, American and Atmos price awards dynamically, so check the airline before you transfer anything; transfers can\'t be undone. Transfer partners were checked against published charts in November 2026.</p>';
    h += '<h2 class="sec">Appearance</h2><div class="seg" role="group" aria-label="Theme">' +
      ['system', 'light', 'dark'].map(function (t) {
        var cur = (function () { try { return localStorage.getItem('gb-theme') || 'system'; } catch (e) { return 'system'; } })();
        return '<button data-theme="' + t + '" aria-pressed="' + (cur === t) + '">' + t.charAt(0).toUpperCase() + t.slice(1) + '</button>';
      }).join('') + '</div>';
    return h;

    function optRow(key, name, desc, on, balKey) {
      var bal = balKey && on ? '<span class="bal">Balance <input type="number" inputmode="numeric" min="0" step="1000" data-bal="' + balKey + '" value="' + (S.bal[balKey] || '') + '" placeholder="optional"></span>' : '';
      return '<div class="opt"><span class="n">' + esc(name) + '</span><span class="d">' + esc(desc) + '</span>' +
        '<button class="switch" role="switch" aria-checked="' + !!on + '" aria-label="' + esc(name) + '" data-opt="' + key + '"></button>' + bal + '</div>';
    }
  }

  // -------------------------------------------------------------------- status
  function scanState() {
    var m = D.meta, last = m.lastRun || {}, f = last.frontier || {}, c = last.cash || {};
    var age = Date.now() / 1000 - m.generated;
    var frBlocked = (f.blocked || 0) > 0 && !(f.ok > 0);
    var cashBlocked = (c.blocked || 0) > 0 && !(c.ok > 0);
    return { age: age, frBlocked: frBlocked, cashBlocked: cashBlocked };
  }
  function statusBanner() {
    var st = scanState(), msgs = [];
    if (st.frBlocked) msgs.push('Frontier refused the last check, so GoWild seats may be out of date (last good check ' + ago(D.meta.lastOk && D.meta.lastOk.frontier) + ').');
    if (st.cashBlocked) msgs.push('Google Flights refused the last check, so other airlines may be out of date.');
    if (st.age > 6 * 3600) msgs.push('No update in ' + Math.round(st.age / 3600) + ' hours. The scheduled scan may be paused.');
    if (!msgs.length) return '';
    return '<p class="banner' + (st.frBlocked || st.age > 12 * 3600 ? ' bad' : '') + '">' + esc(msgs.join(' ')) + '</p>';
  }
  function viewStatus() {
    var m = D.meta, last = m.lastRun || {}, f = last.frontier || {}, c = last.cash || {};
    var h = '<section class="head"><h1>Data status</h1><p>The scanner runs on GitHub about every two hours, plus just after midnight Chicago time, when next-day GoWild seats open. Each run checks the routes that are due and publishes here.</p></section>';
    h += statusBanner();
    h += '<dl class="kv"><dt>Last update</dt><dd>' + esc(ago(m.generated)) + ' (' + esc(new Date(m.generated * 1000).toLocaleString()) + ')</dd>' +
      '<dt>Frontier</dt><dd>' + (f.ok || 0) + ' searches, ' + (f.gowild || 0) + ' GoWild flights seen, ' + (f.blocked || 0) + ' refused' + (f.notes ? ', ' + esc(f.notes.join('; ')) : '') + '</dd>' +
      '<dt>Other airlines</dt><dd>' + (c.ok || 0) + ' searches, ' + (c.blocked || 0) + ' refused' + (c.notes ? ', ' + esc(c.notes.join('; ')) : '') + '</dd>' +
      '<dt>Last good Frontier check</dt><dd>' + esc(ago(m.lastOk && m.lastOk.frontier)) + '</dd>' +
      '<dt>Last good airline check</dt><dd>' + esc(ago(m.lastOk && m.lastOk.cash)) + '</dd></dl>';
    var runs = m.runs || [], max = 1;
    runs.forEach(function (r) { max = Math.max(max, r.f + r.c); });
    h += '<h2 class="sec">Recent runs</h2><p class="secnote">Searches per run. Red means a source refused that run.</p><div class="runs">';
    runs.forEach(function (r) {
      h += '<span class="' + (r.fb && !r.f ? 'blk' : '') + '" style="height:' + Math.max(6, Math.round(100 * (r.f + r.c) / max)) + '%" title="' + esc(new Date(r.t * 1000).toLocaleString() + ': ' + r.f + ' Frontier, ' + r.c + ' airline searches') + '"></span>';
    });
    h += '</div>';
    return h;
  }

  // ------------------------------------------------------------------- render
  var app = document.getElementById('app');
  function route() { return (location.hash || '#board').slice(1); }
  function render() {
    if (!D) return;
    var r = route(), html;
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      var on = (r === a.getAttribute('data-nav')) || (r.indexOf('to-') === 0 && a.getAttribute('data-nav') === 'board');
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (r.indexOf('to-') === 0) html = viewRoute(r.slice(3).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3));
    else if (r === 'wallet') html = viewWallet();
    else if (r === 'status') html = viewStatus();
    else html = viewBoard();
    app.innerHTML = html;
    bind();
    fresh();
  }
  function fresh() {
    var el = document.getElementById('fresh'), st = scanState();
    el.className = 'fresh' + (st.frBlocked || st.age > 12 * 3600 ? ' bad' : st.age > 4 * 3600 ? ' stale' : '');
    el.innerHTML = '<b aria-hidden="true"></b><span class="fl">Updated&nbsp;</span><span>' + esc(ago(D.meta.generated)) + '</span>';
    document.getElementById('foot').innerHTML = '<p>GoWild, Discount Den and standard fares come from flyfrontier.com; other airlines from Google Flights. Confirm the price on the airline\'s site before you book. Points are estimates.</p><p>Private tool. Not affiliated with Frontier Airlines or any airline.</p>';
  }
  function bind() {
    app.querySelectorAll('[data-dir]').forEach(function (b) { b.onclick = function () { S.dir = b.getAttribute('data-dir'); save(); render(); }; });
    bindStrip(app, 'day', function (i) { S.day = i; if (S.ret <= i) S.ret = Math.min(DAYS - 1, i + 2); save(); keepScroll(render); });
    bindStrip(app, 'ret', function (i) { S.ret = i; if (S.ret < S.day) S.day = i; save(); keepScroll(render); });
    app.querySelectorAll('[data-chip]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-chip'); S[k] = !S[k]; save(); keepScroll(render); }; });
    app.querySelectorAll('[data-legsort]').forEach(function (b) { b.onclick = function () { S.legSort = b.getAttribute('data-legsort'); save(); keepScroll(render); }; });
    var sel = app.querySelector('[data-act="sort"]');
    if (sel) sel.onchange = function () { S.sort = sel.value; save(); render(); };
    var pass = app.querySelector('[data-act="pass"]');
    if (pass) pass.onclick = function () { S.pass = !S.pass; save(); keepScroll(render); };
    app.querySelectorAll('[data-opt]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-opt');
        if (k === 'pass' || k === 'dd') S[k] = !S[k];
        else { var p = k.split(':'), bag = p[0] === 'bank' ? S.banks : S.progs; bag[p[1]] = !bag[p[1]]; }
        save(); keepScroll(render);
      };
    });
    app.querySelectorAll('[data-bal]').forEach(function (i) { i.onchange = function () { S.bal[i.getAttribute('data-bal')] = parseFloat(i.value) || 0; save(); }; });
    app.querySelectorAll('[data-cpp]').forEach(function (i) { i.onchange = function () { S.cpp[i.getAttribute('data-cpp')] = parseFloat(i.value) || null; save(); }; });
    var vot = app.querySelector('[data-vot]');
    if (vot) vot.onchange = function () { S.vot = parseFloat(vot.value) || 12; save(); };
    app.querySelectorAll('[data-theme]').forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute('data-theme');
        try { if (t === 'system') localStorage.removeItem('gb-theme'); else localStorage.setItem('gb-theme', t); } catch (e) { /* ignore */ }
        if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
        keepScroll(render);
      };
    });
    // keep the selected day in view in each strip
    app.querySelectorAll('.dates').forEach(function (strip) {
      var on = strip.querySelector('[aria-pressed="true"]');
      if (on && strip.dataset.k) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.clientWidth / 2);
    });
  }
  function keepScroll(fn) { var y = window.scrollY; fn(); window.scrollTo(0, y); }

  window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && D && Date.now() / 1000 - D.meta.generated > 1800) refresh();
  });
  function refresh() {
    return loadData().then(render).catch(function (e) {
      if (!D) app.innerHTML = '<section class="head"><h1>No data yet</h1><p>The first scan hasn\'t published anything yet. It runs about every two hours; check back after the next run.</p><p style="color:var(--ink-4)">' + esc(e.message) + '</p></section>';
    });
  }
  refresh();
  setInterval(function () { if (document.visibilityState === 'visible') refresh(); }, 15 * 60 * 1000);
})();
