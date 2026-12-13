import {
  normalizePhone, maskPhone, nights, findMatches, repeatGuests, stayWarnings, weeklyHours,
  forecastHousekeepers, shiftHours, matchBooking, flagStatus, addMonths, retentionDate,
  mergeGuests, duplicateCandidates, scanPrefill, scanCheck,
} from "./logic.js";

const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs';
const KEY_G = 'hh-demo-guests-v2'; // v2: registry revamp (arrivals, audit, merge)
const KEY_S = 'hh-demo-staff';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ico = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const fmtDate = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtMonth = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const FLAG_LABEL = {
  damage: 'Damage', pet_damage: 'Pet damage', unpaid_balance: 'Unpaid balance',
  smoking: 'Smoking violation', policy: 'Policy violation', do_not_rent: 'Do not rent',
};

let seed, G, S;

function toast(msg, icon = 'ok') {
  const t = $('#toast');
  t.innerHTML = `${ico(icon, 'sm')}<span>${esc(msg)}</span>`;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 3200);
}

function loadState(key, fallback) {
  try { const v = localStorage.getItem(key); if (v) return JSON.parse(v); } catch { /* corrupt → reseed */ }
  return structuredClone(fallback);
}
function save() {
  localStorage.setItem(KEY_G, JSON.stringify(G));
  localStorage.setItem(KEY_S, JSON.stringify(S));
}
const prop = id => G.properties.find(p => p.id === id);
const propChip = id => `<span class="prop ${esc(id)}">${esc(prop(id)?.name ?? id)}</span>`;

/* ───────────────────────── Router & tabs ───────────────────────── */

function route() {
  const h = location.hash.slice(1);
  const tab = h.startsWith('demo') ? 'demo' : (h === 'database' ? 'database' : 'approach');
  const sub = h === 'demo-staff' ? 'staff' : 'guests';

  for (const [sel, key, val] of [['.tabs [role="tab"]', 'tab', tab], ['.subtabs [role="tab"]', 'sub', sub]]) {
    document.querySelectorAll(sel).forEach(b => {
      const on = b.dataset[key] === val;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      $('#' + b.getAttribute('aria-controls')).hidden = !on;
    });
  }

  if (tab === 'approach') renderDiagram('arch');
  if (tab === 'database') renderDiagram('erd');
  if (tab === 'demo') sub === 'guests' ? renderGuests() : renderStaff();
  $('.main-content').scrollTop = 0;
}

function wireTabs() {
  document.querySelectorAll('.tabs [role="tab"]').forEach(b =>
    b.addEventListener('click', () => { location.hash = b.dataset.tab === 'demo' ? 'demo-guests' : b.dataset.tab; }));
  document.querySelectorAll('.subtabs [role="tab"]').forEach(b =>
    b.addEventListener('click', () => { location.hash = 'demo-' + b.dataset.sub; }));
  document.querySelectorAll('[role="tablist"]').forEach(list => list.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  }));
  window.addEventListener('hashchange', route);
}

/* ───────────────────────── Diagrams (Mermaid) ───────────────────────── */

const ARCH = `flowchart LR
  T["Front-desk tablet<br/>installed web app"] -->|"HTTPS + MFA"| N["Next.js app<br/>hosted on Vercel"]
  M["Manager / owner<br/>laptop"] -->|"HTTPS + MFA"| N
  N -->|"staff session<br/>row-level security"| DB[("Supabase<br/>Postgres · Auth · Backups")]
  C["choiceADVANTAGE<br/>Quality Inn"] -->|"daily CSV report"| N
  W["Super 8<br/>property system"] -->|"daily CSV report"| N
  ID["ID scanner<br/>existing subscription"] -.->|"API: scan result to the check-in screen<br/>ID image, DOB, license # shown, never stored"| N
  classDef core fill:#17283F,stroke:#17283F,color:#FFFFFF
  classDef ext fill:#FFFFFF,stroke:#718A96,color:#17283F
  classDef off fill:#F6EEDC,stroke:#B7833D,color:#7A5626,stroke-dasharray:4 3
  class N,DB core
  class T,M,C,W ext
  class ID off`;

function erdText() {
  const lines = ['erDiagram'];
  for (const t of seed.schema.tables) {
    lines.push(`  ${t.name} {`);
    for (const [type, name, key] of t.columns) lines.push(`    ${type} ${name}${key ? ' ' + key : ''}`);
    lines.push('  }');
  }
  for (const [a, card, b, label] of seed.schema.relationships) lines.push(`  ${a} ${card} ${b} : "${label}"`);
  return lines.join('\n');
}

let mermaidP;
const rendered = new Set();
async function renderDiagram(name) {
  if (rendered.has(name)) return;
  rendered.add(name);
  const el = $(`[data-diagram="${name}"]`);
  try {
    mermaidP ??= import(MERMAID_URL).then(m => {
      m.default.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: 'Inter, system-ui, sans-serif',
        themeVariables: {
          primaryColor: '#E8EDF0', primaryBorderColor: '#718A96', primaryTextColor: '#17283F',
          lineColor: '#718A96', secondaryColor: '#F4F5F3', tertiaryColor: '#FFFFFF',
          attributeBackgroundColorOdd: '#FFFFFF', attributeBackgroundColorEven: '#F4F5F3',
          fontSize: '14px',
        },
        er: { useMaxWidth: false },
        flowchart: { curve: 'basis', padding: 16 },
      });
      return m.default;
    });
    const mm = await mermaidP;
    const { svg } = await mm.render('mm-' + name, name === 'erd' ? erdText() : ARCH);
    el.innerHTML = svg;
  } catch (err) {
    rendered.delete(name);
    console.error(err);
    el.innerHTML = '<p class="placeholder">The diagram needs an internet connection the first time. Reconnect, then reopen this tab.</p>';
  }
}

/* ───────────────────────── 02 · tables ───────────────────────── */

function renderDatabase() {
  $('#table-cards').innerHTML = seed.schema.tables.map(t => `
    <article class="card tcard">
      <header><h3>${esc(t.name)}</h3><span class="badge ${t.owner === 'copy' ? 'copy' : 'registry'}">${t.owner === 'copy' ? 'Copy · read-only' : 'Registry'}</span></header>
      <p class="muted small" style="margin:0">${esc(t.desc)}</p>
      <ul class="cols">${t.columns.map(([type, name, key, note]) => `
        <li><span class="t">${esc(type)}</span><span class="c">${esc(name)}${note ? `<small>${esc(note)}</small>` : ''}</span><span class="k">${esc(key ?? '')}</span></li>`).join('')}
      </ul>
    </article>`).join('');

  $('#not-stored').innerHTML = seed.notStored.map(([what, why]) =>
    `<div class="ns-item">${ico('x')}<div><strong>${esc(what)}</strong><span class="muted small">${esc(why)}</span></div></div>`).join('');

  const a = seed.schema.access;
  $('#access-matrix').innerHTML = `<table><thead><tr><th scope="col">Table</th>${a.roles.map(r => `<th scope="col">${esc(r)}</th>`).join('')}</tr></thead>
    <tbody>${a.rows.map(([t, ...cells]) => `<tr><td><code>${esc(t)}</code></td>${cells.map(c => `<td>${c === 'none' ? '<span class="muted">None</span>' : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/* ───────────────────────── 3a · Guest Registry demo ───────────────────────── */

const ui = {
  property: 's8', role: 'front_desk', view: 'arrivals',
  resId: null,        // reservation being checked in
  guestId: null,      // guest profile open in "Find a guest"
  query: '', editing: false, addingFlag: false, creatingFor: null,
  timerStart: null, done: null,
  scan: null,         // ID scanner API result: in memory only, never saved, cleared on leaving check-in
};
let timerTick;
const canManage = () => ui.role !== 'front_desk';
const ROLE_LABEL = { front_desk: 'Front desk', manager: 'Manager', owner: 'Owner' };

function resetGuestsUI() {
  Object.assign(ui, { view: 'arrivals', resId: null, guestId: null, query: '', editing: false, addingFlag: false, creatingFor: null, timerStart: null, done: null, scan: null });
}

/** Audit log: who did what to which record. Ids only, never names or phone numbers. */
function audit(action, table, rowId) {
  G.audit.unshift({ at: new Date().toISOString(), role: ui.role, action, table, rowId });
  G.audit.length = Math.min(G.audit.length, 200);
}

const guestById = id => G.guests.find(g => g.id === id);
const staysOf = gid => G.stays.filter(s => s.guestId === gid).sort((a, b) => b.arrival.localeCompare(a.arrival));
const arrivalsToday = () => G.stays.filter(s => s.propertyId === ui.property && s.arrival === todayISO() && s.status !== 'cancelled');
const consentStatus = gid => {
  const last = G.consent.filter(c => c.guestId === gid && c.channel === 'email').at(-1);
  return last ? (last.optedIn ? 'opted_in' : 'opted_out') : 'none';
};

function renderGuests() {
  const root = $('#demo-guests');
  if (!root.dataset.built) {
    root.dataset.built = '1';
    root.innerHTML = `
      <div class="toolbar">
        <span class="seg-label">Hotel</span><div class="seg" id="g-prop" role="group" aria-label="Hotel"></div>
        <span class="seg-label">Signed in as</span><div class="seg" id="g-role" role="group" aria-label="Signed-in role"></div>
        <span class="timer-box">${ico('clock', 'sm')} Check-in time <span id="g-timer" class="timer">–</span><span class="small">target &lt; 30 s</span></span>
      </div>
      <nav class="viewnav" id="g-views" aria-label="Guest registry views"></nav>
      <div id="g-body"></div>`;
    root.addEventListener('click', onGuestClick);
    root.addEventListener('submit', onGuestSubmit);
    root.addEventListener('input', e => {
      if (e.target.id === 'g-q') { ui.query = e.target.value; ui.guestId = null; renderSearchResults(); }
      if (e.target.closest('#stay-form')) updateStayForm();
    });
    root.addEventListener('change', e => { if (e.target.name === 'ftype') toggleCriteria(e.target.form); });
  }
  $('#g-prop').innerHTML = G.properties.map(p =>
    `<button data-act="prop" data-id="${p.id}" aria-pressed="${ui.property === p.id}">${esc(p.name)}</button>`).join('');
  $('#g-role').innerHTML = Object.entries(ROLE_LABEL).map(([id, label]) =>
    `<button data-act="role" data-id="${id}" aria-pressed="${ui.role === id}">${label}</button>`).join('');

  const waiting = arrivalsToday().filter(s => s.status === 'booked').length;
  const queue = managerQueueCount();
  const views = [
    ['arrivals', 'calendar', `Today's arrivals`, waiting],
    ['search', 'search', 'Find a guest', 0],
    ['manager', 'shield', 'Manager tools', canManage() ? queue : 0],
    ['report', 'users', 'Repeat guests', 0],
  ];
  $('#g-views').innerHTML = views.map(([id, icon, label, n]) =>
    `<button data-act="view" data-id="${id}" aria-current="${ui.view === id ? 'page' : 'false'}">${ico(icon, 'sm')}${label}${n ? `<span class="count">${n}</span>` : ''}</button>`).join('');

  if (!ui.resId) ui.scan = null;
  const body = $('#g-body');
  if (ui.view === 'arrivals') body.innerHTML = ui.resId ? checkInHTML() : arrivalsHTML();
  if (ui.view === 'search') body.innerHTML = searchHTML();
  if (ui.view === 'manager') body.innerHTML = managerHTML();
  if (ui.view === 'report') body.innerHTML = reportHTML();
  if (ui.view === 'search') renderSearchResults();
  if (ui.view === 'arrivals' && ui.resId) updateStayForm();
  paintTimer();
}

function startTimer() {
  ui.timerStart = Date.now();
  ui.done = null;
  clearInterval(timerTick);
  timerTick = setInterval(paintTimer, 250);
}
function paintTimer() {
  const el = $('#g-timer');
  if (!el) return;
  if (!ui.timerStart) { el.textContent = '–'; el.className = 'timer'; return; }
  const secs = Math.round(((ui.done ?? Date.now()) - ui.timerStart) / 1000);
  el.textContent = `${secs} s`;
  el.className = 'timer ' + (secs <= 30 ? 'good' : 'slow');
}

/* ── Today's arrivals (from the nightly property-system import) ── */

function arrivalsHTML() {
  const p = prop(ui.property);
  const list = arrivalsToday();
  const system = p.brand === 'Choice' ? 'choiceADVANTAGE' : 'Super 8 property system';
  return `
    <div class="card">
      <div class="card-head">
        <div><h3>Today's arrivals · ${esc(p.name)}</h3>
          <p class="muted small" style="margin:0">${ico('db', 'sm')} Imported from the ${esc(system)} arrivals report at 2:00 AM. Reservation fields are read-only; the next import overwrites them.</p></div>
      </div>
      ${list.length ? `<div class="table-wrap"><table>
        <thead><tr><th scope="col">Confirmation #</th><th scope="col">Name on booking</th><th scope="col">Nights</th><th scope="col">Room</th><th scope="col">Rate</th><th scope="col">Registry</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
        <tbody>${list.map(s => {
          const room = G.rooms.find(r => r.id === s.roomId);
          const top = s.guestId ? null : matchBooking(G.guests, s.booking)[0];
          const hint = s.guestId ? `<span class="badge registry">${ico('check', 'sm')}Checked in</span>`
            : top ? `<span class="badge copy">Possible repeat guest</span>` : `<span class="badge">New to registry</span>`;
          return `<tr>
            <td class="mono">${esc(s.confirmationNo)}</td>
            <td>${esc(s.booking.firstName)} ${esc(s.booking.lastName)}${s.accountId ? `<br><span class="muted small">${esc(G.accounts.find(a => a.id === s.accountId)?.name)}</span>` : ''}</td>
            <td>${s.nights ?? nights(s)}</td>
            <td>${esc(room?.number)} <span class="muted small">${esc(s.roomTypeBooked ?? room?.type)}</span></td>
            <td class="small">${esc(s.rateType)}<br><span class="muted">${esc(s.channel ?? '')}</span></td>
            <td>${hint}</td>
            <td style="text-align:right">${s.status === 'booked'
              ? `<button class="btn small" data-act="checkin" data-id="${s.id}">Check in</button>`
              : `<button class="btn ghost small" data-act="open-guest" data-id="${s.guestId}">View guest</button>`}</td>
          </tr>`;
        }).join('')}</tbody></table></div>` : '<p class="muted">No arrivals imported for today.</p>'}
      <p class="note">${ico('info', 'sm')} Walk-ins: create the booking in the property system first. It appears here with a confirmation # on the next sync.</p>
    </div>`;
}

/* ── Check-in: reservation (read-only) → link primary guest → party, pets, consent ── */

function checkInHTML() {
  const s = G.stays.find(x => x.id === ui.resId);
  const p = prop(s.propertyId);
  const room = G.rooms.find(r => r.id === s.roomId);
  const acct = G.accounts.find(a => a.id === s.accountId);
  const ro = (label, value) => `<div class="ro"><span class="ro-l">${label}</span><span class="ro-v">${value}</span></div>`;
  const g = s.guestId ? guestById(s.guestId) : null;

  return `
    <p><button class="btn ghost small" data-act="back-arrivals">← Today's arrivals</button></p>
    <div class="split">
      <aside class="card">
        <h3>Reservation <span class="badge copy">${ico('db', 'sm')}Read-only</span></h3>
        <p class="muted small">From the property system. Changes happen there, not here.</p>
        ${ro('Confirmation #', `<span class="mono">${esc(s.confirmationNo)}</span>`)}
        ${ro('Name on booking', `${esc(s.booking.firstName)} ${esc(s.booking.lastName)}`)}
        ${ro('Phone / email', `${esc(s.booking.phone || '–')}<br>${esc(s.booking.email || '–')}`)}
        ${ro('Dates', `${esc(fmtDate(s.arrival))} → ${esc(fmtDate(s.departure))} · ${plural(s.nights ?? nights(s), 'night')}`)}
        ${ro('Room', `${esc(room?.number)} · ${esc(room?.type)}${room?.petFriendly ? ' · pet-friendly' : ''}${room?.accessible ? ' · accessible' : ''}<br><span class="muted small">max ${room?.maxOccupancy} guests · booked as ${esc(s.roomTypeBooked)}</span>`)}
        ${ro('Channel', esc(s.channel))}
        ${ro('Rate', `${esc(s.rateType)}${acct ? ` · ${esc(acct.name)}` : ''}`)}
        ${ro('Room revenue', `$${Number(s.revenue ?? 0).toFixed(2)}`)}
        ${ro('Last synced', 'Today 2:00 AM')}
      </aside>
      <div>
        <section class="card step">
          <h3><span class="step-n">1</span> ID check</h3>
          ${scanStepHTML(s, p)}
        </section>
        <section class="card step">
          <h3><span class="step-n">2</span> Primary guest</h3>
          ${g ? linkedGuestHTML(g, s) : linkGuestHTML(s)}
        </section>
        ${g ? stayFormHTML(s, g, p) : `<section class="card step muted-step"><h3><span class="step-n">3</span> Party, pets &amp; consent</h3><p class="muted small">Link the primary guest first.</p></section>`}
      </div>
    </div>`;
}

/* ── ID check: the existing scanner subscription does the check; its API sends the result to this screen ── */

const scanFor = s => (ui.scan?.stayId === s.id ? ui.scan : null);
const SCAN_TOWNS = [['Danville', 'VA', '24541'], ['Martinsville', 'VA', '24112'], ['Eden', 'NC', '27288'], ['Reidsville', 'NC', '27320'], ['Roanoke', 'VA', '24011'], ['Greensboro', 'NC', '27401']];
const LEGAL_NAME = { Chris: 'Christopher', Jim: 'James' };

/** Stand-in for the scanner vendor's API. Fictional specimen data, generated on the fly, never saved. */
function mockScannerAPI(s) {
  const b = s.booking;
  const n = [...s.confirmationNo].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const [city, state, zip] = SCAN_TOWNS[n % SCAN_TOWNS.length];
  return new Promise(resolve => setTimeout(() => resolve({
    firstName: LEGAL_NAME[b.firstName] ?? b.firstName,
    lastName: s.confirmationNo === '74990104' ? 'Doyle-Ramos' : b.lastName, // demo: name on ID differs from booking
    street: `${100 + (n % 800)} ${['Oak', 'Maple', 'Church', 'Main'][n % 4]} St`, city, state, zip,
    dob: `${1965 + (n % 35)}-0${1 + (n % 9)}-1${n % 9}`,
    licenseNo: `DEMO-${String(n * 7919).padStart(8, '0').slice(-8)}`,
    expires: `${2028 + (n % 4)}-06-30`,
  }), 700));
}

function idCardSVG(d) {
  const t = (x, y, label, value, size = 12) => `<text x="${x}" y="${y}" font-size="8" fill="#4E5B66">${label}</text><text x="${x}" y="${y + size + 1}" font-size="${size}" fill="#17283F" font-weight="600">${esc(value)}</text>`;
  return `<svg class="idcard" viewBox="0 0 340 214" role="img" aria-label="ID image sent by the scanner (fictional specimen). Shown only, never saved.">
    <rect x=".5" y=".5" width="339" height="213" rx="12" fill="#F4F5F3" stroke="#B9C5CB"/>
    <path d="M12 .5h316a12 12 0 0 1 12 12V34H.5V12.5A12 12 0 0 1 12 .5z" fill="#17283F"/>
    <text x="14" y="22" font-size="12" font-weight="700" fill="#fff" letter-spacing=".5">${esc(d.state)} DRIVER'S LICENSE</text>
    <text x="326" y="22" font-size="10" fill="#E9D9AE" text-anchor="end">SPECIMEN</text>
    <rect x="14" y="46" width="82" height="104" rx="6" fill="#DCE3E7"/>
    <circle cx="55" cy="84" r="19" fill="#84919A"/><path d="M23 150c3-25 18-34 32-34s29 9 32 34z" fill="#84919A"/>
    ${t(110, 52, 'LICENSE NO', d.licenseNo)}
    ${t(110, 82, 'NAME', `${d.firstName} ${d.lastName}`.toUpperCase(), 13)}
    ${t(110, 113, 'ADDRESS', d.street.toUpperCase(), 11)}
    <text x="110" y="138" font-size="11" fill="#17283F" font-weight="600">${esc(`${d.city} ${d.state} ${d.zip}`.toUpperCase())}</text>
    ${t(14, 170, 'DOB', d.dob)}${t(110, 170, 'EXPIRES', d.expires)}
    <text x="326" y="200" font-size="28" font-weight="800" fill="#B65F5F" opacity=".2" text-anchor="end">DEMO</text>
  </svg>`;
}

function scanStepHTML(s, p) {
  const sc = scanFor(s);
  if (s.status !== 'booked') return `<p class="muted small">${ico('ok', 'sm')} ID checked (${esc(s.idCheck ?? 'scanner')}). The scan itself was never saved.</p>`;
  if (!sc) {
    return `
      <p class="muted small">The guest hands over their ID. The <strong>existing scanner subscription</strong> checks it, and its API sends the result to this screen to prefill check-in.</p>
      <p class="actions-row"><button class="btn" data-act="scan">${ico('id', 'sm')}Scan ID</button><button class="btn ghost small" data-act="scan-manual">Scanner down? Check ID by eye</button></p>`;
  }
  if (sc.status === 'loading') return `<p class="note" role="status">${ico('clock', 'sm')} Waiting for the scanner…</p>`;
  if (sc.status === 'manual') {
    return `<p class="note">${ico('info', 'sm')} Checked by eye. Tick “Age verified” in step 3; type the guest's details yourself.</p>
      <p><button class="btn ghost small" data-act="scan">${ico('id', 'sm')}Try the scanner again</button></p>`;
  }
  const d = sc.data;
  const c = scanCheck(d, s.booking, todayISO(), p.minCheckinAge ?? 21);
  const keep = scanPrefill(d);
  return `
    <div class="scan-grid">
      <figure>${idCardSVG(d)}
        <figcaption class="muted small">${ico('eye-off', 'sm')} From the scanner API. On screen only: cleared when you leave this check-in, never written to the database, browser storage or logs.</figcaption></figure>
      <div>
        ${c.ageOK ? `<div class="alert ok">${ico('ok')}<div><strong>ID valid, guest is ${p.minCheckinAge ?? 21}+.</strong><span class="meta">Saved as “age verified: yes”. No date of birth.</span></div></div>`
          : `<div class="alert danger">${ico('stop')}<div><strong>${c.expired ? 'ID expired.' : `Under ${p.minCheckinAge ?? 21}.`}</strong> Ask for another ID or call the manager. Check-in is blocked.</div></div>`}
        ${c.nameMatch ? `<p class="small">${ico('check', 'sm')} Name on ID matches the booking.</p>`
          : `<div class="alert warn">${ico('warn')}<div><strong>Name on ID differs from the booking</strong> (${esc(s.booking.firstName)} ${esc(s.booking.lastName)}). Confirm with the guest before linking.</div></div>`}
        <div class="grid two" style="gap:12px">
          <div><h4 class="small">Can be saved, after the guest confirms</h4>
            <ul class="small plain"><li>Name: ${esc(keep.firstName)} ${esc(keep.lastName)}</li><li>Home city / state: ${esc(keep.address)}</li><li>Age verified: yes / no</li></ul></div>
          <div><h4 class="small">Shown only, never saved</h4>
            <ul class="small plain muted"><li>ID photo &amp; image</li><li>Date of birth</li><li>License number</li><li>Street &amp; ZIP</li><li>Expiry date</li></ul></div>
        </div>
      </div>
    </div>`;
}

function linkGuestHTML(s) {
  if (ui.creatingFor === s.id) {
    const b = s.booking;
    const sc = scanFor(s);
    const fromId = sc?.status === 'done' ? scanPrefill(sc.data) : null;
    const tag = fromId ? ' <span class="badge copy">from ID</span>' : '';
    return `
      <form id="create-form" novalidate>
        <p class="muted small">${fromId ? 'Name and home city/state prefilled from the ID scan; phone and email from the reservation.' : 'Prefilled from the reservation.'} Confirm each with the guest.</p>
        <div class="form-grid">
          <label>First name *${tag}<input name="first" required maxlength="60" value="${esc(fromId?.firstName ?? b.firstName)}" autocomplete="off"></label>
          <label>Last name *${tag}<input name="last" required maxlength="60" value="${esc(fromId?.lastName ?? b.lastName)}" autocomplete="off"></label>
          <label>Home city / state${tag}<input name="address" maxlength="80" value="${esc(fromId?.address ?? '')}" autocomplete="off"><span class="hint">City and state only, never street or ZIP</span></label>
          <label>Phone *<input name="phone" type="tel" value="${esc(b.phone)}" autocomplete="off"></label>
          <label>Email<input name="email" type="email" maxlength="120" value="${esc(b.email)}" autocomplete="off"></label>
        </div>
        <div id="create-msg" role="alert"></div>
        <p class="actions-row"><button class="btn">Create guest &amp; link</button><button type="button" class="btn ghost" data-act="cancel-create">Back to matches</button></p>
      </form>`;
  }
  const matches = matchBooking(G.guests, s.booking);
  return `
    <p class="muted small">Matched on the booking's phone, then email, then name, never on ID data. Confirm with the guest at the desk. Records are never merged automatically.</p>
    ${matches.length ? matches.map(({ guest: m, reason }) => {
      const last = staysOf(m.id).find(x => x.status !== 'booked');
      return `<div class="result">
        <div><strong>${esc(m.firstName)} ${esc(m.lastName)}</strong> <span class="badge">${ico('search', 'sm')}matched on ${esc(reason)}</span><br>
          <span class="muted small tnum">${esc(maskPhone(m.phone))} · ${last ? `last stay ${esc(fmtMonth(last.arrival))}` : 'no stays yet'}</span> ${last ? propChip(last.propertyId) : ''}</div>
        <button class="btn small" data-act="link" data-id="${m.id}">This is the guest</button>
      </div>`;
    }).join('') : `<p class="note">No possible match at either hotel.</p>`}
    <div class="result"><span class="muted">${matches.length ? 'None of these?' : 'First stay with us.'}</span>
      <button class="btn ${matches.length ? 'ghost ' : ''}small" data-act="create-for" data-id="${s.id}">${ico('user-plus', 'sm')}Create new guest</button></div>`;
}

function linkedGuestHTML(g, s) {
  return `
    ${guestSummaryHTML(g)}
    ${s.status === 'booked' ? `<p class="actions-row"><button class="btn ghost small" data-act="unlink">Not this guest</button><button class="btn ghost small" data-act="open-guest" data-id="${g.id}">Edit profile</button></p>` : ''}`;
}

/** Compact guest card: history across both hotels, flags (role-based), prefs, pets, loyalty. Logs flag views. */
function guestSummaryHTML(g) {
  const today = todayISO();
  const stays = staysOf(g.id).filter(s => s.status !== 'cancelled' && s.status !== 'booked');
  const flags = G.flags.filter(f => f.guestId === g.id && flagStatus(f, today) !== 'expired');
  const dnr = flags.some(f => f.type === 'do_not_rent');
  const acct = G.accounts.find(a => a.id === g.accountId);
  if (flags.length) { audit('view_flags', 'flag', flags.map(f => f.id).join(',')); toast(`Flag view written to audit log (${ROLE_LABEL[ui.role]})`, 'shield'); }
  const petsSeen = stays.flatMap(s => s.pets).reduce((n, p) => n + p.count, 0);
  const kidsStays = stays.filter(s => s.children > 0).length;
  return `
    <div class="guest-head">
      <div>
        <h2 style="font-size:24px">${esc(g.firstName)} ${esc(g.lastName)}</h2>
        <div class="muted small tnum">${esc(g.phone)}${g.email ? ' · ' + esc(g.email) : ''}</div>
        <div style="margin-top:6px">
          ${acct ? `<span class="chip">${ico('building', 'sm')}${esc(acct.name)}</span>` : ''}
          ${g.loyaltyMember ? `<span class="chip">${ico('star', 'sm')}Brand loyalty member</span>` : `<span class="chip chip-cta">${ico('star', 'sm')}Not enrolled: offer Choice Privileges / Wyndham Rewards</span>`}
        </div>
      </div>
      <div class="stat-pair">
        <div><div class="v tnum">${stays.length}</div><div class="l">stays</div></div>
        <div><div class="v tnum">${stays.reduce((n, s) => n + nights(s), 0)}</div><div class="l">nights</div></div>
        <div><div class="v" style="font-size:15px;line-height:28px">${[...new Set(stays.map(s => s.propertyId))].map(propChip).join(' ') || '–'}</div><div class="l">hotels</div></div>
      </div>
    </div>
    ${dnr ? `<div class="alert danger">${ico('stop')}<div><strong>Do-not-rent flag on file.</strong> A manager must approve before a room is rented.</div></div>` : ''}
    ${flags.map(f => flagHTML(f, false)).join('')}
    <div class="facts-row">
      <span>${ico('users', 'sm')} ${kidsStays ? `Traveled with children on ${plural(kidsStays, 'stay')}` : 'No stays with children'}</span>
      <span>${ico('paw', 'sm')} ${petsSeen ? `${plural(petsSeen, 'pet')} across past stays` : 'No pets on past stays'}</span>
    </div>
    ${g.preferences.length ? `<div>${g.preferences.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
    ${g.pets?.length ? `<div>${g.pets.map(pt => `<span class="chip">${ico('paw', 'sm')}${esc(pt.name)}, ${esc(pt.size.toLowerCase())} ${esc(pt.species.toLowerCase())}</span>`).join('')}</div>` : ''}`;
}

function flagHTML(f, withActions) {
  const status = flagStatus(f, todayISO());
  const label = FLAG_LABEL[f.type] ?? f.type;
  return `
    <div class="alert ${f.type === 'do_not_rent' ? 'danger' : status === 'expired' ? 'muted-alert' : 'warn'}">${ico(f.type === 'do_not_rent' ? 'stop' : 'warn')}
      <div style="flex:1"><strong>${esc(label)}</strong> · ${esc(fmtDate(f.occurredOn))} · ${propChip(f.propertyId)}
        ${status !== 'active' ? `<span class="badge ${status === 'expired' ? '' : 'copy'}">${status === 'expired' ? 'Expired' : 'Review due ' + esc(fmtDate(f.reviewBy))}</span>` : ''}
        ${canManage()
          ? `<span class="meta">${esc(f.facts)}</span><span class="meta">Evidence: ${esc(f.evidenceRef)} · ${esc(f.createdBy)} · review by ${esc(fmtDate(f.reviewBy))}${f.criterion ? ' · criterion ' + esc(f.criterion.split(' ')[0]) : ''}</span>`
          : `<span class="meta">${ico('eye-off', 'sm')} Facts and evidence are visible to managers only.</span>`}
        ${withActions && canManage() ? `<span class="actions-row" style="margin-top:6px">
          <button class="btn ghost small" data-act="flag-renew" data-id="${f.id}">Renew 12 months</button>
          ${status !== 'expired' ? `<button class="btn ghost small" data-act="flag-expire" data-id="${f.id}">Expire now</button>` : ''}</span>` : ''}
      </div>
    </div>`;
}

function stayFormHTML(s, g, p) {
  if (s.status !== 'booked') {
    return `<section class="card step"><div class="alert ok">${ico('ok')}<div><strong>Checked in.</strong> ${plural(s.adults, 'adult')}, ${s.children} children${s.pets.length ? `, ${s.pets.map(pt => `${pt.count} ${esc(pt.species.toLowerCase())}`).join(', ')}` : ''}.<span class="meta" id="checkin-time"></span></div></div></section>`;
  }
  const opted = consentStatus(g.id);
  return `
    <form class="card step" id="stay-form" novalidate>
      <h3><span class="step-n">3</span> Party, pets &amp; consent</h3>
      <fieldset><legend>Party</legend>
        <div class="form-grid">
          <label>Adults<input name="adults" type="number" inputmode="numeric" min="1" max="8" value="${s.adults ?? 1}"></label>
          <label>Children<input name="children" type="number" inputmode="numeric" min="0" max="8" value="0"><span class="hint">A count only, never names or ages</span></label>
        </div>
        <details style="margin-top:8px"><summary>Optional age bands (cribs, rollaways, occupancy)</summary>
          <div class="form-grid" style="margin-top:8px">
            <label>Under 2<input name="k1" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
            <label>Ages 2–12<input name="k2" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
            <label>Ages 13–17<input name="k3" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
          </div>
        </details>
      </fieldset>
      <fieldset><legend>Pets</legend>
        ${g.pets?.length ? `<p class="small" style="margin-bottom:6px">On file: ${g.pets.map((pt, i) => `<button type="button" class="chip chip-btn" data-act="pet-prefill" data-i="${i}">${ico('paw', 'sm')}${esc(pt.name)}, ${esc(pt.size.toLowerCase())} ${esc(pt.species.toLowerCase())}</button>`).join('')}</p>` : ''}
        <div class="form-grid">
          <label>Number of pets<input name="pets" type="number" inputmode="numeric" min="0" max="${p.maxPets}" value="0"></label>
          <label>Species<select name="species"><option>Dog</option><option>Cat</option><option>Other</option></select></label>
          <label>Size<select name="size"><option>Small</option><option>Medium</option><option>Large</option></select></label>
          <label>Pet fee ($)<input name="fee" type="number" inputmode="decimal" min="0" value="0"><span class="hint">${esc(p.name)}: $${p.petFee} per ${esc(p.petFeeBasis)}, max ${p.maxPets}, ${p.petWeightLimitLb} lb limit</span></label>
        </div>
        <label class="check"><input type="checkbox" name="savepet"><span>Save to the guest's pet profile<span class="hint">So the desk recognizes the pet next time</span></span></label>
        <label id="petname-wrap" hidden>Pet's name<input name="petname" maxlength="40" autocomplete="off"></label>
        <div class="alert info">${ico('info')}<div><strong>Service animals are not pets.</strong> No pet fee, no documentation, and nothing is recorded here or anywhere else. Staff may ask only:
          <span class="meta">1. Is the dog required because of a disability? 2. What work or task has it been trained to perform?</span></div></div>
      </fieldset>
      <fieldset><legend>Verification &amp; consent</legend>
        ${ageCheckHTML(s, g, p)}
        ${opted === 'opted_in'
          ? `<p class="note">${ico('check', 'sm')} Already opted in to email (history on the guest profile).</p>`
          : `<label class="check"><input type="checkbox" name="optin" ${g.email ? '' : 'disabled'}><span>${esc(G.consentWording.text)}<span class="hint">Wording ${esc(G.consentWording.version)} · unticked by default${g.email ? '' : ' · needs an email on the profile'}${opted === 'opted_out' ? ' · guest previously opted out' : ''}</span></span></label>`}
        <label class="check is-disabled"><input type="checkbox" disabled><span>Text message offers<span class="hint">Not offered: texts need separate written consent under the TCPA (Phase 3).</span></span></label>
      </fieldset>
      <div id="stay-warn"></div>
      <div id="stay-msg" role="alert"></div>
      <p style="margin-top:16px"><button class="btn">${ico('check', 'sm')}Complete check-in</button></p>
    </form>`;
}

function ageCheckHTML(s, g, p) {
  const sc = scanFor(s);
  if (sc?.status !== 'done') {
    return `<label class="check"><input type="checkbox" name="age"><span>Age verified by eye (${p.minCheckinAge ?? 21}+, ID not expired)<span class="hint">Required. Yes / no only, nothing from the ID is saved.</span></span></label>`;
  }
  const ok = scanCheck(sc.data, s.booking, todayISO(), p.minCheckinAge ?? 21).ageOK;
  const addr = scanPrefill(sc.data).address;
  return `<label class="check is-disabled"><input type="checkbox" name="age" ${ok ? 'checked' : ''} disabled><span>Age verified by the ID scanner<span class="hint">${ok ? 'Set by the scan result. Only this yes/no is saved.' : 'Scan failed the age / expiry check.'}</span></span></label>
    ${addr && g.address !== addr ? `<label class="check"><input type="checkbox" name="saveaddr" checked><span>Save home city / state from the ID: ${esc(addr)}<span class="hint">Ask the guest first.${g.address ? ` Replaces “${esc(g.address)}”.` : ''}</span></span></label>` : ''}`;
}

function stayFormValues(f) {
  const n = name => Math.max(0, parseInt(f.elements[name].value, 10) || 0);
  return { adults: Math.max(1, n('adults')), children: n('children'), bands: [n('k1'), n('k2'), n('k3')], pets: n('pets') };
}

function updateStayForm() {
  const f = $('#stay-form');
  if (!f) return;
  const s = G.stays.find(x => x.id === ui.resId);
  const room = G.rooms.find(r => r.id === s.roomId);
  const v = stayFormValues(f);
  const p = prop(s.propertyId);
  const n = s.nights ?? nights(s);
  if (document.activeElement !== f.elements.fee) {
    f.elements.fee.value = v.pets ? (p.petFeeBasis === 'night' ? p.petFee * n : p.petFee) * v.pets : 0;
  }
  $('#petname-wrap').hidden = !(f.elements.savepet.checked && v.pets);
  const w = stayWarnings(room, v.adults, v.children, v.pets);
  if (v.bands.reduce((a, b) => a + b, 0) > v.children) w.push('Age bands add up to more than the children count.');
  if (v.pets > p.maxPets) w.push(`${p.name} allows at most ${p.maxPets} pets.`);
  $('#stay-warn').innerHTML = w.map(x => `<div class="alert warn">${ico('warn')}<div>${esc(x)} <span class="meta">Warning only: check-in can continue${/pet-friendly/.test(x) ? '; the stay is queued for manager review' : ''}.</span></div></div>`).join('');
}

/* ── Find a guest + full profile ── */

function searchHTML() {
  return `
    <div class="card">
      <label for="g-q">Find a guest</label>
      <span class="hint">Full phone number, full email, or last name. Never search on ID-scan data.</span>
      <div class="search-box"><div class="search-field">${ico('search')}<input id="g-q" type="search" autocomplete="off" placeholder="540.555.0101, name@example.com or Carter" value="${esc(ui.query)}"></div></div>
      <div id="g-results" class="results" aria-live="polite"></div>
    </div>
    <div id="g-profile"></div>`;
}

function renderSearchResults() {
  const res = $('#g-results');
  if (!res) return;
  const q = ui.query.trim();
  if (ui.guestId) { res.innerHTML = ''; $('#g-profile').innerHTML = profileHTML(guestById(ui.guestId)); return; }
  $('#g-profile').innerHTML = '';
  if (!q) { res.innerHTML = `<p class="note">Try <code>4345550106</code>, <code>jcarter@example.com</code> or <code>Carter</code>.</p>`; return; }
  const matches = findMatches(G.guests, q);
  const valid = normalizePhone(q) || q.includes('@') || (!/\d/.test(q) && q.length >= 2);
  if (!valid) { res.innerHTML = `<p class="note">Keep typing: a full 10-digit phone, a full email, or 2+ letters of the last name. Partial searches are blocked so the guest list can't be browsed.</p>`; return; }
  if (!matches.length) { res.innerHTML = `<p class="note">No guest found at either hotel. New guests are created at check-in from the imported reservation.</p>`; return; }
  res.innerHTML = `<p class="note">${ico('eye-off', 'sm')} ${plural(matches.length, 'possible match')}. Details stay hidden until you confirm.</p>` +
    matches.map(g => {
      const last = staysOf(g.id).find(s => s.status !== 'booked');
      return `<div class="result"><div><strong>${esc(g.firstName)} ${esc(g.lastName)}</strong><br>
        <span class="muted small tnum">${esc(maskPhone(g.phone))} · ${last ? `last stay ${esc(fmtMonth(last.arrival))}` : 'no stays yet'}</span> ${last ? propChip(last.propertyId) : ''}</div>
        <button class="btn small" data-act="open-guest" data-id="${g.id}">This is the guest</button></div>`;
    }).join('');
  audit('search', 'guest', `${matches.length} results`);
}

function profileHTML(g) {
  audit('view', 'guest', g.id);
  const stays = staysOf(g.id);
  const allFlags = G.flags.filter(f => f.guestId === g.id);
  const today = todayISO();
  const live = allFlags.filter(f => flagStatus(f, today) !== 'expired');
  const expired = allFlags.filter(f => flagStatus(f, today) === 'expired');
  const consents = G.consent.filter(c => c.guestId === g.id);
  const keep = retentionDate(stays);
  const opted = consentStatus(g.id);

  return `
    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <span class="badge registry">Guest profile · shared by both hotels</span>
        <button class="btn ghost small" data-act="edit-profile">${ui.editing ? 'Close editor' : 'Edit profile'}</button>
      </div>
      ${ui.editing ? editProfileHTML(g) : guestSummaryHTML(g)}

      <h3 class="sub-h">Flags</h3>
      ${live.length ? live.map(f => flagHTML(f, true)).join('') : '<p class="muted small">No active flags.</p>'}
      ${expired.length ? (canManage()
        ? `<details><summary>${plural(expired.length, 'expired flag')} (12-month rule)</summary>${expired.map(f => flagHTML(f, true)).join('')}</details>`
        : `<p class="note">${plural(expired.length, 'expired flag')} hidden under the 12-month review rule.</p>`) : ''}
      ${canManage()
        ? (ui.addingFlag ? flagFormHTML(g) : `<p class="actions-row"><button class="btn ghost small" data-act="add-flag">${ico('plus', 'sm')}Add flag</button></p>`)
        : `<p class="note">${ico('info', 'sm')} Report incidents to a manager. Only managers can add flags.</p>`}

      <h3 class="sub-h">Stay history · both hotels</h3>
      ${stays.length ? `<div class="table-wrap"><table>
        <thead><tr><th scope="col">Hotel</th><th scope="col">Arrival</th><th scope="col">Nights</th><th scope="col">Room</th><th scope="col">Party</th><th scope="col">Pets</th><th scope="col">Rate</th><th scope="col">Status</th></tr></thead>
        <tbody>${stays.map(s => {
          const room = G.rooms.find(r => r.id === s.roomId);
          return `<tr>
            <td>${propChip(s.propertyId)}</td><td>${esc(fmtDate(s.arrival))}</td><td>${s.nights ?? nights(s)}</td>
            <td>${esc(room?.number ?? '')} <span class="muted small">${esc(room?.type ?? '')}</span></td>
            <td>${plural(s.adults, 'adult')}${s.children ? ` + ${s.children} ${s.children === 1 ? 'child' : 'children'}` : ''}</td>
            <td>${s.pets.length ? s.pets.map(pt => `${pt.count} ${esc(pt.species.toLowerCase())} · $${pt.fee}`).join(', ') : '<span class="muted">–</span>'}${s.petRoomReview ? ` <span class="badge copy">review</span>` : ''}</td>
            <td class="small">${esc(s.rateType)}</td><td class="small">${esc(s.status.replace('_', ' '))}</td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="muted">No stays yet.</p>'}

      <div class="grid two" style="margin-top:8px">
        <div>
          <h3 class="sub-h">Marketing consent</h3>
          <p class="small">Email: <strong>${opted === 'opted_in' ? 'Opted in' : opted === 'opted_out' ? 'Opted out' : 'Not asked / no consent'}</strong> · Text: <strong>Not offered</strong></p>
          ${consents.length ? `<table><thead><tr><th scope="col">When</th><th scope="col">Change</th><th scope="col">Hotel</th><th scope="col">By</th><th scope="col">Wording</th></tr></thead><tbody>
            ${consents.map(c => `<tr><td class="small">${esc(fmtDate(c.at.slice(0, 10)))}</td><td>${c.optedIn ? 'Opt-in' : 'Opt-out'}</td><td>${propChip(c.propertyId)}</td><td class="small">${esc(ROLE_LABEL[c.staff] ?? c.staff)}</td><td class="small mono">${esc(c.wordingVersion ?? '–')}</td></tr>`).join('')}
          </tbody></table>` : '<p class="muted small">No consent records. Opt-in is offered at check-in, with the guest present.</p>'}
          ${opted === 'opted_in' ? `<p class="actions-row"><button class="btn ghost small" data-act="opt-out" data-id="${g.id}">Record opt-out</button></p>` : ''}
        </div>
        <div>
          <h3 class="sub-h">Retention</h3>
          <p class="small">${keep ? `Record scheduled for deletion on <strong>${esc(fmtDate(keep))}</strong>: 3 years after the last stay (period to be confirmed by the lawyer).` : 'No completed stays yet.'}</p>
          <p class="small muted">Consent records are kept while the guest is contacted, plus 4 years (TCPA limitation period).</p>
          <p class="small muted">${ico('shield', 'sm')} This view was written to the audit log.</p>
        </div>
      </div>
    </div>`;
}

function editProfileHTML(g) {
  return `
    <form id="profile-form" novalidate>
      <div class="form-grid">
        <label>First name *<input name="first" required maxlength="60" value="${esc(g.firstName)}"></label>
        <label>Last name *<input name="last" required maxlength="60" value="${esc(g.lastName)}"></label>
        <label>Phone *<input name="phone" type="tel" value="${esc(g.phone)}"></label>
        <label>Email<input name="email" type="email" maxlength="120" value="${esc(g.email)}"></label>
        <label>Home city / state<input name="address" maxlength="80" value="${esc(g.address)}"><span class="hint">Typed by the guest. Never from the ID scan.</span></label>
        <label>Company / crew<select name="account"><option value="">None</option>${G.accounts.map(a => `<option value="${a.id}" ${g.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      </div>
      <fieldset><legend>Preferences <span class="hint" style="display:inline">(only what the guest volunteers)</span></legend>
        <div class="pref-grid">${G.preferenceOptions.map(o => `<label class="check"><input type="checkbox" name="pref" value="${esc(o)}" ${g.preferences.includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>
      </fieldset>
      <label class="check"><input type="checkbox" name="loyalty" ${g.loyaltyMember ? 'checked' : ''}><span>Brand loyalty member<span class="hint">Yes / no only. The membership number stays in the brand system.</span></span></label>
      ${g.pets?.length ? `<fieldset><legend>Pet profiles</legend>${g.pets.map((pt, i) => `<span class="chip">${ico('paw', 'sm')}${esc(pt.name)}, ${esc(pt.size.toLowerCase())} ${esc(pt.species.toLowerCase())} <button type="button" class="link-btn" data-act="pet-remove" data-i="${i}" aria-label="Remove ${esc(pt.name)}">${ico('x', 'sm')}</button></span>`).join('')}</fieldset>` : ''}
      <div id="profile-msg" role="alert"></div>
      <p class="actions-row"><button class="btn">Save profile</button><button type="button" class="btn ghost" data-act="edit-profile">Cancel</button></p>
    </form>`;
}

function flagFormHTML(g) {
  return `
    <form id="flag-form" class="card inset" novalidate>
      <h3>New flag for ${esc(g.firstName)} ${esc(g.lastName)}</h3>
      <p class="muted small">Facts, not opinions. Same written criteria for every guest. Expires in 12 months unless renewed.</p>
      <div class="form-grid">
        <label>Type<select name="ftype">${Object.entries(FLAG_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Date it happened<input name="date" type="date" max="${todayISO()}" value="${todayISO()}"></label>
        <label>Hotel<select name="pid">${G.properties.map(p => `<option value="${p.id}" ${p.id === ui.property ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label>Evidence reference *<input name="evidence" maxlength="80" placeholder="Folio, incident report or photo ID"></label>
      </div>
      <label id="criteria-wrap" hidden style="margin-top:12px">Do-not-rent criterion *<select name="criterion"><option value="">Select the written criterion met</option>${G.dnrCriteria.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label style="margin-top:12px">What happened *<textarea name="facts" rows="3" maxlength="400" placeholder="e.g. Smoke odor and ash found in non-smoking room 204 at checkout; deep-clean fee applied."></textarea><span class="hint">Factual and specific. Don't record health, disability, race, religion or other protected traits.</span></label>
      <p class="small muted">Review by: <strong>${esc(fmtDate(addMonths(todayISO(), 12)))}</strong> · Recorded by: ${esc(ROLE_LABEL[ui.role])} (demo)</p>
      <div id="flag-msg" role="alert"></div>
      <p class="actions-row"><button class="btn">Save flag</button><button type="button" class="btn ghost" data-act="cancel-flag">Cancel</button></p>
    </form>`;
}

function toggleCriteria(form) {
  if (form?.id === 'flag-form') form.querySelector('#criteria-wrap').hidden = form.elements.ftype.value !== 'do_not_rent';
}

/* ── Manager tools ── */

function managerQueueCount() {
  const today = todayISO();
  return G.flags.filter(f => flagStatus(f, today) === 'expiring').length
    + G.stays.filter(s => s.petRoomReview).length
    + duplicateCandidates(G.guests).length;
}

function managerHTML() {
  if (!canManage()) {
    return `<div class="card"><div class="alert info">${ico('shield')}<div><strong>Managers and owner only.</strong> Switch "Signed in as" to Manager to see flag reviews, duplicate merges, company accounts and the audit log.<span class="meta">In production this is enforced by row-level security in the database, not just hidden in the UI.</span></div></div></div>`;
  }
  const today = todayISO();
  const reviewFlags = G.flags.filter(f => flagStatus(f, today) !== 'active').sort((a, b) => a.reviewBy.localeCompare(b.reviewBy));
  const petReviews = G.stays.filter(s => s.petRoomReview);
  const dups = duplicateCandidates(G.guests);
  const nameOf = id => { const g = guestById(id); return g ? `${esc(g.firstName)} ${esc(g.lastName)}` : esc(id); };
  const summary = g => `<strong>${esc(g.firstName)} ${esc(g.lastName)}</strong><br><span class="muted small tnum">${esc(g.phone)} · ${esc(g.email || 'no email')} · ${plural(staysOf(g.id).length, 'stay')}</span>`;

  return `
    <div class="grid two">
      <section class="card">
        <h3>${ico('warn')} Flag reviews</h3>
        <p class="muted small">Flags expire after 12 months unless a manager renews them. Due within 60 days or already expired:</p>
        ${reviewFlags.length ? reviewFlags.map(f => `<p class="small" style="margin:8px 0 0"><button class="link-btn" data-act="open-guest" data-id="${f.guestId}">${nameOf(f.guestId)}</button></p>${flagHTML(f, true)}`).join('') : '<p class="muted small">Nothing due.</p>'}
      </section>
      <section class="card">
        <h3>${ico('users')} Possible duplicates</h3>
        <p class="muted small">Same phone or email on two records. Merging moves all stays, flags, consent and pets to the record you keep. Never automatic.</p>
        ${dups.length ? dups.map(({ a, b, why }) => `
          <div class="dup">
            <div class="dup-pair"><div>${summary(a)}</div><div>${summary(b)}</div></div>
            <p class="small" style="margin:6px 0">${why.map(w => `<span class="badge copy">${esc(w)}</span>`).join(' ')}</p>
            <p class="actions-row"><button class="btn ghost small" data-act="merge" data-keep="${a.id}" data-drop="${b.id}">Keep ${esc(a.firstName)}, merge ${esc(b.firstName)} in</button>
              <button class="btn ghost small" data-act="merge" data-keep="${b.id}" data-drop="${a.id}">Keep ${esc(b.firstName)}, merge ${esc(a.firstName)} in</button></p>
          </div>`).join('') : '<p class="muted small">No duplicates found.</p>'}
      </section>
      <section class="card">
        <h3>${ico('paw')} Pet-room reviews</h3>
        <p class="muted small">Pets checked into rooms not marked pet-friendly. Warned at check-in, not blocked.</p>
        ${petReviews.length ? `<table><thead><tr><th scope="col">Guest</th><th scope="col">Hotel</th><th scope="col">Room</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>
          ${petReviews.map(s => `<tr><td>${nameOf(s.guestId)}</td><td>${propChip(s.propertyId)}</td><td>${esc(G.rooms.find(r => r.id === s.roomId)?.number)}</td><td style="text-align:right"><button class="btn ghost small" data-act="pet-reviewed" data-id="${s.id}">Mark reviewed</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="muted small">Nothing to review.</p>'}
      </section>
      <section class="card">
        <h3>${ico('building')} Company &amp; crew accounts</h3>
        <p class="muted small">Basis for negotiated rates loaded into each brand's reservation system.</p>
        <table><thead><tr><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Guests</th><th scope="col">Stays</th></tr></thead><tbody>
          ${G.accounts.map(a => `<tr><td>${esc(a.name)}</td><td class="small">${esc(a.type)}</td><td>${G.guests.filter(g => g.accountId === a.id).length}</td><td>${G.stays.filter(s => s.accountId === a.id || guestById(s.guestId)?.accountId === a.id).filter(s => s.status !== 'cancelled').length}</td></tr>`).join('')}
        </tbody></table>
        <form id="account-form" class="actions-row" style="margin-top:12px" novalidate>
          <input name="name" maxlength="80" placeholder="New account name" aria-label="New account name" style="flex:1;min-width:160px">
          <select name="type" aria-label="Account type" style="width:auto"><option value="crew">Crew</option><option value="company">Company</option></select>
          <button class="btn small">Add</button>
        </form>
      </section>
    </div>
    <section class="card" style="margin-top:16px">
      <h3>${ico('shield')} Audit log</h3>
      <p class="muted small">Who viewed or changed what. Stores record ids only, never names or phone numbers. Insert-only in production.</p>
      ${G.audit.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Time</th><th scope="col">Role</th><th scope="col">Action</th><th scope="col">Table</th><th scope="col">Record</th></tr></thead><tbody>
        ${G.audit.slice(0, 40).map(a => `<tr><td class="small tnum">${esc(new Date(a.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td class="small">${esc(ROLE_LABEL[a.role] ?? a.role)}</td><td><code>${esc(a.action)}</code></td><td><code>${esc(a.table)}</code></td><td class="small mono">${esc(a.rowId)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small">No activity yet. Search for a guest or open a flag to see entries appear.</p>'}
    </section>`;
}

/* ── Repeat-guest report ── */

function reportHTML() {
  const groups = repeatGuests(G.guests, G.stays.filter(s => s.status !== 'booked'), G.accounts);
  const indiv = 'Individual travelers';
  const names = Object.keys(groups).sort((a, b) => (a === indiv) - (b === indiv) || a.localeCompare(b));
  return `
    <p class="muted small">3+ stays or 10+ nights across both hotels, grouped by company or crew. Next steps: <strong>convert</strong> repeat companies into negotiated rates inside each brand's system, <strong>enroll</strong> guests in Choice Privileges / Wyndham Rewards, and <strong>contact</strong> only guests who opted in, never with an off-brand booking link.</p>
    ${names.length ? `<div class="grid two">${names.map(n => `
      <div class="card"><h3 style="display:flex;gap:8px;align-items:center">${ico(n === indiv ? 'user' : 'building')}${esc(n)}</h3>
        <div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Stays</th><th scope="col">Nights</th><th scope="col">Hotels</th><th scope="col">Email</th></tr></thead><tbody>
        ${groups[n].map(r => `<tr><td><button class="link-btn" data-act="open-guest" data-id="${r.guest.id}">${esc(r.guest.firstName)} ${esc(r.guest.lastName)}</button></td><td>${r.stays}</td><td>${r.nights}</td><td>${r.properties.map(propChip).join(' ')}</td><td class="small">${consentStatus(r.guest.id) === 'opted_in' ? 'Opted in' : '<span class="muted">No consent</span>'}</td></tr>`).join('')}
        </tbody></table></div></div>`).join('')}</div>` : '<p class="muted">No repeat guests yet.</p>'}`;
}

/* ── Events ── */

function onGuestClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.closest('dialog')) return;
  const { act, id } = b.dataset;
  const s = G.stays.find(x => x.id === ui.resId);
  switch (act) {
    case 'prop': ui.property = id; ui.resId = null; break;
    case 'role': ui.role = id; ui.addingFlag = false; break;
    case 'view': ui.view = id; ui.resId = null; ui.guestId = null; ui.editing = false; ui.addingFlag = false; break;
    case 'checkin': ui.resId = id; ui.creatingFor = null; startTimer(); break;
    case 'back-arrivals': ui.resId = null; ui.timerStart = null; break;
    case 'link': s.guestId = id; audit('link_guest', 'reservation', s.id); break;
    case 'unlink': s.guestId = null; break;
    case 'create-for': ui.creatingFor = id; break;
    case 'scan':
      ui.scan = { stayId: s.id, status: 'loading' };
      mockScannerAPI(s).then(data => {
        if (ui.scan?.stayId !== s.id) return; // left the check-in meanwhile
        ui.scan = { stayId: s.id, status: 'done', data };
        audit('id_scan', 'reservation', s.id); // result yes/no only, ids only
        save();
        renderGuests();
      });
      break;
    case 'scan-manual': ui.scan = { stayId: s.id, status: 'manual' }; break;
    case 'cancel-create': ui.creatingFor = null; break;
    case 'open-guest': ui.view = 'search'; ui.guestId = id; ui.resId = null; ui.editing = false; ui.addingFlag = false; break;
    case 'edit-profile': ui.editing = !ui.editing; break;
    case 'add-flag': ui.addingFlag = true; break;
    case 'cancel-flag': ui.addingFlag = false; break;
    case 'flag-renew': { const f = G.flags.find(x => x.id === id); f.reviewBy = addMonths(todayISO(), 12); f.renewedBy = ROLE_LABEL[ui.role]; audit('renew', 'flag', f.id); toast('Flag renewed for 12 months'); break; }
    case 'flag-expire': { const f = G.flags.find(x => x.id === id); f.reviewBy = todayISO(); audit('expire', 'flag', f.id); toast('Flag expired'); break; }
    case 'opt-out': G.consent.push({ guestId: id, channel: 'email', optedIn: false, wordingVersion: null, propertyId: ui.property, staff: ui.role, at: new Date().toISOString() }); audit('opt_out', 'consent', id); toast('Opt-out recorded'); break;
    case 'pet-reviewed': { const st = G.stays.find(x => x.id === id); delete st.petRoomReview; audit('review', 'reservation', st.id); break; }
    case 'pet-remove': { const g = guestById(ui.guestId); g.pets.splice(Number(b.dataset.i), 1); audit('update', 'guest_pet', g.id); break; }
    case 'merge': {
      const keep = guestById(b.dataset.keep), drop = guestById(b.dataset.drop);
      if (!confirm(`Merge ${drop.firstName} ${drop.lastName} (${drop.phone}) into ${keep.firstName} ${keep.lastName} (${keep.phone})?\n\nAll stays, flags, consent and pets move to ${keep.firstName}. The other record is removed.`)) return;
      mergeGuests(G, keep.id, drop.id);
      audit('merge', 'guest', `${drop.id}→${keep.id}`);
      toast('Guests merged');
      break;
    }
    case 'pet-prefill': {
      const pt = guestById(s.guestId).pets[Number(b.dataset.i)];
      const f = $('#stay-form');
      f.elements.pets.value = 1; f.elements.species.value = pt.species; f.elements.size.value = pt.size;
      updateStayForm();
      return;
    }
    default: return;
  }
  save();
  renderGuests();
}

function onGuestSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const msgBox = sel => (html, field, kind = 'warn') => { $(sel).innerHTML = `<div class="alert ${kind}" style="margin-top:12px">${ico('warn')}<div>${html}</div></div>`; if (field) f.elements[field]?.focus(); };

  if (f.id === 'create-form' || f.id === 'profile-form') {
    const fail = msgBox(f.id === 'create-form' ? '#create-msg' : '#profile-msg');
    const first = f.elements.first.value.trim(), last = f.elements.last.value.trim();
    const phone = normalizePhone(f.elements.phone.value);
    const email = f.elements.email.value.trim().toLowerCase();
    if (!first) return fail('Enter the first name.', 'first');
    if (!last) return fail('Enter the last name.', 'last');
    if (!phone) return fail('Enter a 10-digit US phone number, e.g. (540) 555-0199. Phone is the main key for spotting repeat guests.', 'phone');
    if (email && !f.elements.email.checkValidity()) return fail('Check the email format, or leave it blank.', 'email');
    const selfId = f.id === 'profile-form' ? ui.guestId : null;
    const clash = G.guests.find(g => g.id !== selfId && (normalizePhone(g.phone) === phone || (email && g.email === email)));
    if (clash) {
      return fail(`Another guest already has this ${normalizePhone(clash.phone) === phone ? 'phone' : 'email'}: <strong>${esc(clash.firstName)} ${esc(clash.lastName.charAt(0))}.</strong> Link that guest instead, or ask a manager to merge the records.${f.id === 'create-form' ? ` <button type="button" class="btn small" data-act="link" data-id="${clash.id}">Link ${esc(clash.firstName)}</button>` : ''}`);
    }
    const pretty = `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}`;
    if (f.id === 'create-form') {
      const g = { id: 'g' + Date.now(), firstName: first, lastName: last, phone: pretty, email, address: f.elements.address.value.trim(), accountId: G.stays.find(x => x.id === ui.resId)?.accountId ?? null, preferences: [], loyaltyMember: false, pets: [] };
      G.guests.push(g);
      G.stays.find(x => x.id === ui.resId).guestId = g.id;
      ui.creatingFor = null;
      audit('create', 'guest', g.id);
      toast('Guest created and linked');
    } else {
      const g = guestById(ui.guestId);
      Object.assign(g, {
        firstName: first, lastName: last, phone: pretty, email, address: f.elements.address.value.trim(),
        accountId: f.elements.account.value || null,
        preferences: [...f.querySelectorAll('[name="pref"]:checked')].map(x => x.value),
        loyaltyMember: f.elements.loyalty.checked,
      });
      ui.editing = false;
      audit('update', 'guest', g.id);
      toast('Profile saved');
    }
    save();
    return renderGuests();
  }

  if (f.id === 'flag-form') {
    const fail = msgBox('#flag-msg');
    const type = f.elements.ftype.value, facts = f.elements.facts.value.trim(), evidence = f.elements.evidence.value.trim();
    const criterion = f.elements.criterion.value;
    if (type === 'do_not_rent' && !criterion) return fail('Pick the written do-not-rent criterion this meets. Bans must follow the same criteria for every guest.', 'criterion');
    if (facts.length < 20) return fail('Describe what happened in at least 20 characters: facts, not opinions.', 'facts');
    if (!evidence) return fail('Add an evidence reference (folio, incident report or photo ID). Flags without evidence are not allowed.', 'evidence');
    const flag = { id: 'f' + Date.now(), guestId: ui.guestId, propertyId: f.elements.pid.value, type, facts, evidenceRef: evidence, occurredOn: f.elements.date.value || todayISO(), reviewBy: addMonths(todayISO(), 12), createdBy: `${ROLE_LABEL[ui.role]} (demo)`, criterion: criterion || undefined };
    G.flags.push(flag);
    ui.addingFlag = false;
    audit('create', 'flag', flag.id);
    save();
    toast('Flag saved');
    return renderGuests();
  }

  if (f.id === 'account-form') {
    const name = f.elements.name.value.trim();
    if (!name) return f.elements.name.focus();
    const a = { id: 'a' + Date.now(), name, type: f.elements.type.value };
    G.accounts.push(a);
    audit('create', 'account', a.id);
    save();
    return renderGuests();
  }

  if (f.id === 'stay-form') {
    const fail = msgBox('#stay-msg');
    const s = G.stays.find(x => x.id === ui.resId);
    const g = guestById(s.guestId);
    const v = stayFormValues(f);
    if (!f.elements.age.checked) return fail(scanFor(s)?.status === 'done' ? 'The ID scan failed the age / expiry check. Ask for another ID or call the manager.' : 'Verify the guest\'s age on their ID, then tick “Age verified”.', 'age');
    if (v.bands.reduce((a, b) => a + b, 0) > v.children) return fail('Age bands add up to more than the children count.', 'children');
    const room = G.rooms.find(r => r.id === s.roomId);
    const pets = v.pets ? [{ count: v.pets, species: f.elements.species.value, size: f.elements.size.value, fee: Number(f.elements.fee.value) || 0 }] : [];
    if (f.elements.savepet.checked && v.pets) {
      const name = f.elements.petname.value.trim();
      if (!name) return fail('Enter the pet\'s name to save it to the profile, or untick "Save to the guest\'s pet profile".', 'petname');
      if (!g.pets.some(p => p.name.toLowerCase() === name.toLowerCase())) g.pets.push({ name, species: pets[0].species, size: pets[0].size });
    }
    Object.assign(s, { adults: v.adults, children: v.children, kidsBands: v.bands, pets, ageVerified: true, idCheck: scanFor(s)?.status === 'done' ? 'scanner' : 'manual', status: 'in_house' });
    if (f.elements.saveaddr?.checked) { g.address = scanPrefill(scanFor(s).data).address; audit('update', 'guest', g.id); }
    if (pets.length && !room.petFriendly) s.petRoomReview = true;
    const optedIn = f.elements.optin?.checked;
    if (optedIn) {
      G.consent.push({ guestId: g.id, channel: 'email', optedIn: true, wordingVersion: G.consentWording.version, propertyId: s.propertyId, staff: ui.role, at: new Date().toISOString() });
      audit('opt_in', 'consent', g.id);
    }
    audit('check_in', 'reservation', s.id);
    save();
    ui.done = Date.now();
    const secs = Math.round((ui.done - ui.timerStart) / 1000);
    renderGuests();
    $('#checkin-time').textContent = `Done in ${plural(secs, 'second')}${secs <= 30 ? ', within the 30-second target' : ''}.${optedIn ? ' Email opt-in recorded with wording version, time, hotel and staff member.' : ''}`;
    ui.timerStart = null;
  }
}


/* ───────────────────────── 3b · Staff Scheduler demo ───────────────────────── */

function renderStaff() {
  const root = $('#demo-staff');
  if (!root.dataset.built) {
    root.dataset.built = '1';
    root.addEventListener('click', onStaffClick);
    root.addEventListener('change', e => {
      const k = e.target.dataset.std;
      if (!k) return;
      S.standards[k] = Math.max(1, parseInt(e.target.value, 10) || 1);
      save();
      renderStaff();
    });
  }
  const hours = weeklyHours(S.shifts);
  const std = S.standards;
  const props = G.properties;

  const hkScheduled = (pid, day) => S.shifts.filter(s => s.propertyId === pid && s.day === day &&
    S.staff.find(st => st.id === s.staffId)?.role === 'Housekeeper').length;
  const forecast = Object.fromEntries(props.map(p => [p.id, S.occupancy[p.id].map((d, day) => {
    const f = forecastHousekeepers(d, std);
    return { ...d, ...f, scheduled: hkScheduled(p.id, day) };
  })]));
  const shortDays = props.reduce((n, p) => n + forecast[p.id].filter(d => d.scheduled < d.needed).length, 0);
  const otStaff = S.staff.filter(st => hours[st.id]?.overtime);
  const totalHrs = Object.values(hours).reduce((n, h) => n + h.total, 0);
  const laborPerRoom = props.map(p => {
    const hrs = S.shifts.filter(s => s.propertyId === p.id).reduce((n, s) => n + shiftHours(s), 0);
    const occ = S.occupancy[p.id].reduce((n, d) => n + d.stayovers + d.arrivals, 0);
    return { name: p.name, v: (hrs / occ).toFixed(2) };
  });

  root.innerHTML = `
    <div class="alert warn" style="margin-bottom:8px">${ico('info')}<div><strong>Build vs. buy.</strong> Shift scheduling, time clock and payroll are <strong>bought</strong> as one tool covering both hotels. HospitalityHub builds the housekeeping forecast and staffing dashboard on top of it.
      <span class="meta">The grid shows how each person's hours add up across both hotels. If the hotels are separate LLCs, those hours count together for overtime. In production the grid is read from the scheduling tool's export. No pay or HR data is stored.</span></div></div>

    <div class="kpis">
      <div class="kpi"><div class="v ${shortDays ? 'short' : 'good'}">${shortDays}</div><div class="l">hotel-days short of housekeepers</div><div class="d">next 7 days, both hotels</div></div>
      <div class="kpi"><div class="v ${otStaff.length ? 'short' : 'good'}">${otStaff.length}</div><div class="l">overtime risk this week</div><div class="d">${otStaff.length ? otStaff.map(s => esc(s.name)).join(', ') : 'Everyone at 40 h or under'}</div></div>
      <div class="kpi"><div class="v ${S.openShifts.length ? 'short' : 'good'}">${S.openShifts.length}</div><div class="l">open shifts</div><div class="d">${S.openShifts.map(o => `${esc(prop(o.propertyId).name)} ${esc(S.days[o.day])} · ${esc(o.role)}`).join('<br>') || 'All covered'}</div></div>
      <div class="kpi"><div class="v tnum">${laborPerRoom.map(l => l.v).join(' / ')}</div><div class="l">labor hours per occupied room</div><div class="d">${laborPerRoom.map(l => esc(l.name)).join(' / ')}</div></div>
      <div class="kpi"><div class="v tnum">${totalHrs.toFixed(0)}</div><div class="l">scheduled hours</div><div class="d">both hotels, this week</div></div>
    </div>

    <div class="section wide">
      <div class="section-head"><span class="section-num">Week of ${esc(fmtDate(S.weekOf))}</span><h2>Shift schedule</h2>
        <p class="muted small">Select a cell to add, move or remove a shift. Colors show the hotel; the label repeats it in text.</p>
        <div class="legend" style="margin:0">${props.map(p => propChip(p.id)).join('')}</div></div>
      <div class="card table-wrap" style="padding:0">
        <table class="sched">
          <thead><tr><th scope="col">Staff</th>${S.days.map(d => `<th scope="col">${esc(d)}</th>`).join('')}<th scope="col">Hours</th></tr></thead>
          <tbody>${S.staff.map(st => {
            const h = hours[st.id] ?? { total: 0, byProperty: {}, overtime: false };
            return `<tr>
              <th scope="row" style="background:none;text-transform:none;letter-spacing:0;font-size:14.5px;color:var(--ink)">${esc(st.name)}<br><span class="muted small" style="font-weight:400">${esc(st.role)}</span></th>
              ${S.days.map((_, day) => {
                const s = S.shifts.find(x => x.staffId === st.id && x.day === day);
                const label = `${st.name}, ${S.days[day]}: ${s ? `${prop(s.propertyId).name} ${s.start} to ${s.end}. Edit shift` : 'no shift. Add shift'}`;
                return `<td><button class="cell ${s ? esc(s.propertyId) : ''}" data-act="cell" data-staff="${st.id}" data-day="${day}" aria-label="${esc(label)}">
                  ${s ? `<b>${esc(prop(s.propertyId).name)}</b><span class="tnum">${esc(s.start)}–${esc(s.end)}</span>` : ico('plus', 'sm')}</button></td>`;
              }).join('')}
              <td class="hours tnum ${h.overtime ? 'ot' : ''}">${h.overtime ? ico('warn', 'sm') + ' ' : ''}${h.total.toFixed(1)} h${h.overtime ? '<br><span class="small">overtime</span>' : ''}
                <br><span class="muted small" style="font-weight:400">${props.map(p => `${esc(p.name.split(' ')[0])} ${(h.byProperty[p.id] ?? 0).toFixed(1)}`).join(' · ')}</span></td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
    </div>

    <div class="section wide">
      <div class="section-head"><span class="section-num">Forecast</span><h2>Housekeeping workload</h2>
        <p class="muted small">Checkouts, stayovers and pet rooms come from the nightly property-system import. Minutes become housekeepers needed (one ${std.shiftMin}-minute shift each), compared with who is scheduled.</p></div>
      <div>
        <div class="card">
          <h3>Cleaning standards</h3>
          <div class="form-grid">
            <label>Checkout clean (min)<input type="number" inputmode="numeric" min="1" data-std="checkout" value="${std.checkout}"></label>
            <label>Stayover clean (min)<input type="number" inputmode="numeric" min="1" data-std="stayover" value="${std.stayover}"></label>
            <label>Extra for pet room (min)<input type="number" inputmode="numeric" min="1" data-std="pet" value="${std.pet}"></label>
            <label>Shift length (min)<input type="number" inputmode="numeric" min="60" data-std="shiftMin" value="${std.shiftMin}"></label>
          </div>
        </div>
        <div class="grid two">${props.map(p => `
          <div class="card table-wrap"><h3>${propChip(p.id)}</h3>
            <table><thead><tr><th scope="col">Day</th><th scope="col">Out</th><th scope="col">Stay</th><th scope="col">Pet</th><th scope="col">Min</th><th scope="col">Need</th><th scope="col">Sched</th></tr></thead>
            <tbody>${forecast[p.id].map((d, day) => `<tr>
              <td>${esc(S.days[day])}</td><td>${d.checkouts}</td><td>${d.stayovers}</td><td>${d.petRooms}</td><td>${d.minutes}</td>
              <td><strong>${d.needed}</strong></td>
              <td>${d.scheduled < d.needed
                ? `<span class="status short">${ico('warn', 'sm')}${d.scheduled} · short</span>`
                : `<span class="status good">${ico('check', 'sm')}${d.scheduled}</span>`}</td></tr>`).join('')}
            </tbody></table></div>`).join('')}
        </div>
      </div>
    </div>`;
}

function onStaffClick(e) {
  const b = e.target.closest('[data-act="cell"]');
  if (!b) return;
  const staffId = b.dataset.staff;
  const day = Number(b.dataset.day);
  const st = S.staff.find(x => x.id === staffId);
  const idx = S.shifts.findIndex(x => x.staffId === staffId && x.day === day);
  const cur = S.shifts[idx];
  const dlg = $('#shift-dialog');
  dlg.innerHTML = `
    <form method="dialog">
      <h3 id="shift-title">${esc(st.name)} · ${esc(S.days[day])}</h3>
      <label>Hotel<select name="pid">${G.properties.map(p => `<option value="${p.id}" ${cur?.propertyId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label>Shift<select name="preset">${S.presets.map((p, i) => `<option value="${i}" ${cur && cur.start === p.start && cur.end === p.end ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
      <div class="actions">
        ${cur ? '<button value="delete" class="btn danger">Remove</button>' : ''}
        <button value="cancel" class="btn ghost">Cancel</button>
        <button value="save" class="btn">${cur ? 'Update shift' : 'Add shift'}</button>
      </div>
    </form>`;
  dlg.onclose = () => {
    const f = dlg.querySelector('form');
    if (dlg.returnValue === 'delete') S.shifts.splice(idx, 1);
    if (dlg.returnValue === 'save') {
      const p = S.presets[Number(f.elements.preset.value)];
      const shift = { staffId, propertyId: f.elements.pid.value, day, start: p.start, end: p.end };
      if (cur) S.shifts[idx] = shift; else S.shifts.push(shift);
    }
    if (dlg.returnValue === 'delete' || dlg.returnValue === 'save') {
      save();
      renderStaff();
      toast(dlg.returnValue === 'delete' ? 'Shift removed' : 'Schedule updated');
      $(`[data-staff="${staffId}"][data-day="${day}"]`)?.focus();
    }
  };
  dlg.showModal();
}

/* ───────────────────────── Boot ───────────────────────── */

/** Imported demo arrivals always land on "today", so the arrivals list works on any day the demo is opened. */
function datedArrivals(data) {
  const today = todayISO();
  for (const s of data.stays) {
    if (s.arrival === 'TODAY') s.demoArrival = true;
    if (s.demoArrival && s.status === 'booked') { s.arrival = today; s.departure = addDays(today, s.nights); }
  }
}

async function boot() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p); return r.json(); });
  const [schema, notStored, guests, staff] = await Promise.all([
    get('data/schema.json'), get('data/not-stored.json'), get('data/demo-guests.json'), get('data/demo-staff.json'),
  ]);
  seed = { schema, notStored, guests, staff };
  G = loadState(KEY_G, guests);
  S = loadState(KEY_S, staff);
  datedArrivals(G);

  renderDatabase();
  wireTabs();
  $('#reset-demo').addEventListener('click', () => {
    localStorage.removeItem(KEY_G);
    localStorage.removeItem(KEY_S);
    G = structuredClone(seed.guests);
    S = structuredClone(seed.staff);
    datedArrivals(G);
    resetGuestsUI();
    route();
    toast('Demo data reset', 'reset');
  });
  route();
}

boot().catch(err => {
  console.error(err);
  $('.main-content').insertAdjacentHTML('afterbegin', '<div class="alert danger page">Could not load the data files. Serve this folder over HTTP (for example <code>npx serve docs</code>) rather than opening it from disk.</div>');
});
