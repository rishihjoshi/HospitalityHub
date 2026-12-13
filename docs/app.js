import {
  normalizePhone, maskPhone, nights, findMatches, repeatGuests,
  stayWarnings, weeklyHours, forecastHousekeepers, shiftHours,
} from './logic.js';

const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs';
const KEY_G = 'hh-demo-guests';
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
  ID["ID scanner vendor"] -.-|"no data shared"| N
  classDef core fill:#1e3a8a,stroke:#1e3a8a,color:#ffffff
  classDef ext fill:#ffffff,stroke:#cbd0c6,color:#0f172a
  classDef off fill:#fef2f2,stroke:#b91c1c,color:#7f1d1d,stroke-dasharray:4 3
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
        fontFamily: 'Roboto, system-ui, sans-serif',
        themeVariables: {
          primaryColor: '#eef2ff', primaryBorderColor: '#1e3a8a', primaryTextColor: '#0f172a',
          lineColor: '#64748b', secondaryColor: '#f3f4f1', tertiaryColor: '#ffffff',
          attributeBackgroundColorOdd: '#ffffff', attributeBackgroundColorEven: '#f8f9f6',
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

/* ───────────────────────── 3a · Guests demo ───────────────────────── */

const ui = { property: 's8', role: 'front_desk', query: '', confirmedId: null, creating: false, timerStart: null, done: null };
let timerTick;

function renderGuests() {
  const root = $('#demo-guests');
  if (!root.dataset.built) {
    root.dataset.built = '1';
    root.innerHTML = `
      <div class="toolbar">
        <span class="seg-label">Hotel</span><div class="seg" id="g-prop" role="group" aria-label="Hotel"></div>
        <span class="seg-label">Signed in as</span><div class="seg" id="g-role" role="group" aria-label="Signed-in role"></div>
        <span class="timer-box">${ico('clock', 'sm')} Check-in time <span id="g-timer" class="timer" aria-live="off">–</span><span class="small">target &lt; 30 s</span></span>
      </div>
      <div class="card">
        <label for="g-q">Find a guest</label>
        <span class="hint">Full phone number or last name, taken from the reservation or asked of the guest. Never from the ID scan.</span>
        <div class="search-box">
          <div class="search-field">${ico('search')}<input id="g-q" type="search" autocomplete="off" placeholder="540.555.0101 or Carter"></div>
          <button class="btn ghost" id="g-new">${ico('user-plus', 'sm')}<span>New guest</span></button>
        </div>
        <div id="g-results" class="results" aria-live="polite"></div>
      </div>
      <div id="g-detail"></div>
      <div class="section" style="margin-top:48px">
        <div class="section-head"><span class="section-num">Report</span><h2>Repeat guests across both hotels</h2>
          <p class="muted small">3+ stays or 10+ nights, grouped by company or crew. These become negotiated rates loaded into each brand's reservation system, so bookings keep flowing through the brand.</p></div>
        <div id="g-repeat"></div>
      </div>`;

    $('#g-q').addEventListener('input', e => {
      ui.query = e.target.value;
      ui.confirmedId = null;
      ui.creating = false;
      startTimer();
      renderGuestBody();
    });
    $('#g-new').addEventListener('click', () => { ui.creating = true; ui.confirmedId = null; startTimer(); renderGuestBody(); });
    root.addEventListener('click', onGuestClick);
    root.addEventListener('submit', onGuestSubmit);
    root.addEventListener('input', e => { if (e.target.closest('#stay-form')) updateStayForm(); });
  }
  $('#g-prop').innerHTML = G.properties.map(p =>
    `<button data-act="prop" data-id="${p.id}" aria-pressed="${ui.property === p.id}">${esc(p.name)}</button>`).join('');
  $('#g-role').innerHTML = [['front_desk', 'Front desk'], ['manager', 'Manager']].map(([id, label]) =>
    `<button data-act="role" data-id="${id}" aria-pressed="${ui.role === id}">${label}</button>`).join('');
  renderGuestBody();
}

function startTimer() {
  if (ui.timerStart && !ui.done) return;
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

function renderGuestBody() {
  const q = ui.query.trim();
  const res = $('#g-results');
  const detail = $('#g-detail');

  if (ui.creating) {
    res.innerHTML = '';
    const phone = normalizePhone(q) ? q : '';
    const last = /\d/.test(q) ? '' : q;
    detail.innerHTML = `
      <form class="card" id="create-form" style="margin-top:16px" novalidate>
        <h3>New guest</h3>
        <p class="muted small">Three fields. Address, preferences and pets can be added later.</p>
        <div class="form-grid">
          <label>First name *<input name="first" required maxlength="60" autocomplete="off"></label>
          <label>Last name *<input name="last" required maxlength="60" value="${esc(last)}" autocomplete="off"></label>
          <label>Phone *<input name="phone" type="tel" required value="${esc(phone)}" autocomplete="off"></label>
          <label>Email<input name="email" type="email" maxlength="120" autocomplete="off"></label>
        </div>
        <div id="create-msg" role="alert"></div>
        <p style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn">Create guest</button><button type="button" class="btn ghost" data-act="cancel-create">Cancel</button></p>
      </form>`;
    return void (renderRepeat(), paintTimer());
  }
  if (ui.confirmedId) {
    res.innerHTML = '';
    renderGuestDetail(G.guests.find(g => g.id === ui.confirmedId));
    return void (renderRepeat(), paintTimer());
  }

  detail.innerHTML = '';
  if (!q) {
    res.innerHTML = `<p class="note">Try <code>540.555.0101</code> (crew member), <code>4345550106</code> (family with a dog), <code>(336) 555-0112</code> (flagged guest) or <code>Carter</code>.</p>`;
  } else {
    const matches = findMatches(G.guests, q);
    const valid = normalizePhone(q) || (!/\d/.test(q) && q.length >= 2);
    if (!valid) {
      res.innerHTML = `<p class="note">Keep typing: a full 10-digit phone number or at least 2 letters of the last name. Partial searches are blocked so the guest list can't be browsed.</p>`;
    } else if (!matches.length) {
      res.innerHTML = `<div class="result"><span>No match at either hotel.</span><button class="btn small" data-act="create">${ico('user-plus', 'sm')}Create new guest</button></div>`;
    } else {
      res.innerHTML = `<p class="note">${ico('eye-off', 'sm')} ${plural(matches.length, 'possible match')}. Details stay hidden until you confirm it's the guest at the desk.</p>` +
        matches.map(g => {
          const last = G.stays.filter(s => s.guestId === g.id).sort((a, b) => b.arrival.localeCompare(a.arrival))[0];
          return `<div class="result">
            <div><strong>${esc(g.firstName)} ${esc(g.lastName)}</strong><br>
            <span class="muted small tnum">${esc(maskPhone(g.phone))} · ${last ? `last stay ${esc(fmtMonth(last.arrival))}` : 'no stays yet'}</span> ${last ? propChip(last.propertyId) : ''}</div>
            <button class="btn small" data-act="confirm" data-id="${g.id}">This is the guest</button>
          </div>`;
        }).join('');
    }
  }
  renderRepeat();
  paintTimer();
}

function renderGuestDetail(g) {
  const today = todayISO();
  const stays = G.stays.filter(s => s.guestId === g.id).sort((a, b) => b.arrival.localeCompare(a.arrival));
  const counted = stays.filter(s => s.status !== 'cancelled');
  const allFlags = G.flags.filter(f => f.guestId === g.id);
  const flags = allFlags.filter(f => f.reviewBy > today);
  const expired = allFlags.length - flags.length;
  const dnr = flags.some(f => f.type === 'do_not_rent');
  const acct = G.accounts.find(a => a.id === g.accountId);
  const manager = ui.role === 'manager';
  if (flags.length) toast(`Flag view written to audit log (${manager ? 'manager' : 'front desk'})`, 'shield');

  const p = prop(ui.property);
  const rooms = G.rooms.filter(r => r.propertyId === ui.property);

  $('#g-detail').innerHTML = `
    <div class="card" style="margin-top:16px">
      <div class="guest-head">
        <div>
          <h2>${esc(g.firstName)} ${esc(g.lastName)}</h2>
          <div class="muted small tnum">${esc(g.phone)}${g.email ? ' · ' + esc(g.email) : ''}</div>
          <div style="margin-top:6px">
            ${acct ? `<span class="chip">${ico('building', 'sm')}${esc(acct.name)}</span>` : ''}
            ${g.loyaltyMember ? `<span class="chip">${ico('star', 'sm')}Brand loyalty member</span>` : `<span class="chip">Not a loyalty member: offer enrollment</span>`}
          </div>
        </div>
        <div class="stat-pair">
          <div><div class="v tnum">${counted.length}</div><div class="l">stays</div></div>
          <div><div class="v tnum">${counted.reduce((n, s) => n + nights(s), 0)}</div><div class="l">nights</div></div>
          <div><div class="v" style="font-size:16px;line-height:28px">${[...new Set(counted.map(s => s.propertyId))].map(propChip).join(' ') || '–'}</div><div class="l">hotels</div></div>
        </div>
      </div>

      ${dnr ? `<div class="alert danger" style="margin-top:16px">${ico('stop')}<div><strong>Do-not-rent flag on file.</strong> Manager approval is required before renting a room.</div></div>` : ''}
      ${flags.length ? `<h3 class="sub-h">Flags</h3>` + flags.map(f => `
        <div class="alert ${f.type === 'do_not_rent' ? 'danger' : 'warn'}">${ico('warn')}
          <div><strong>${esc(FLAG_LABEL[f.type] ?? f.type)}</strong> · ${esc(fmtDate(f.occurredOn))} · ${propChip(f.propertyId)}
          ${manager
            ? `<span class="meta">${esc(f.facts)}</span><span class="meta">Evidence: ${esc(f.evidenceRef)} · ${esc(f.createdBy)} · review by ${esc(fmtDate(f.reviewBy))}</span>`
            : `<span class="meta">${ico('eye-off', 'sm')} Details visible to managers only.</span>`}</div>
        </div>`).join('') : ''}
      ${expired ? `<p class="note">${plural(expired, 'expired flag')} hidden under the 12-month review rule.</p>` : ''}

      ${g.preferences.length || g.pets?.length ? `<div class="grid two" style="margin-top:8px">
        ${g.preferences.length ? `<div><h3 class="sub-h">Preferences</h3>${g.preferences.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
        ${g.pets?.length ? `<div><h3 class="sub-h">Pet profile</h3>${g.pets.map(pt => `<span class="chip">${ico('paw', 'sm')}${esc(pt.name)}, ${esc(pt.size.toLowerCase())} ${esc(pt.species.toLowerCase())}</span>`).join('')}</div>` : ''}
      </div>` : ''}

      <h3 class="sub-h">Stay history · both hotels</h3>
      ${stays.length ? `<div class="table-wrap"><table>
        <thead><tr><th scope="col">Hotel</th><th scope="col">Arrival</th><th scope="col">Nights</th><th scope="col">Room</th><th scope="col">Party</th><th scope="col">Pets</th><th scope="col">Rate</th><th scope="col">Status</th></tr></thead>
        <tbody>${stays.map(s => {
          const room = G.rooms.find(r => r.id === s.roomId);
          return `<tr>
            <td>${propChip(s.propertyId)}</td>
            <td>${esc(fmtDate(s.arrival))}</td>
            <td>${nights(s)}</td>
            <td>${esc(room?.number ?? '')} <span class="muted small">${esc(room?.type ?? '')}</span></td>
            <td>${plural(s.adults, 'adult')}${s.children ? ` + ${plural(s.children, 'child').replace('childs', 'children')}` : ''}</td>
            <td>${s.pets.length ? s.pets.map(pt => `${pt.count} ${esc(pt.species.toLowerCase())} · $${pt.fee}`).join(', ') : '<span class="muted">–</span>'}</td>
            <td class="small">${esc(s.rateType)}</td>
            <td class="small">${esc(s.status.replace('_', ' '))}</td>
          </tr>`;
        }).join('')}</tbody></table></div>` : '<p class="muted">No stays yet.</p>'}
    </div>

    <form class="card" id="stay-form" style="margin-top:16px" novalidate>
      <h3>Check in at ${esc(p.name)}</h3>
      <p class="muted small">${esc(p.name)} pet policy: $${p.petFee} per ${esc(p.petFeeBasis)}, up to ${p.maxPets} pets, ${p.petWeightLimitLb} lb limit. Service animals are not pets: no fee, nothing recorded.</p>
      <fieldset><legend>Reservation</legend>
        <div class="form-grid">
          <label>Confirmation # *<input name="conf" required maxlength="20" autocomplete="off" placeholder="${ui.property === 'qi' ? '74xxxxxx' : 'W9xxxx'}"></label>
          <label>Room<select name="room">${rooms.map(r => `<option value="${r.id}">${esc(r.number)} · ${esc(r.type)}${r.petFriendly ? ' · pet-friendly' : ''}${r.accessible ? ' · accessible' : ''}</option>`).join('')}</select></label>
          <label>Nights<input name="nights" type="number" inputmode="numeric" min="1" max="60" value="1"><span class="hint">From the property system in production</span></label>
        </div>
      </fieldset>
      <fieldset><legend>Party</legend>
        <div class="form-grid">
          <label>Adults<input name="adults" type="number" inputmode="numeric" min="1" max="8" value="1"></label>
          <label>Children<input name="children" type="number" inputmode="numeric" min="0" max="8" value="0"><span class="hint">Count only, no names or ages</span></label>
        </div>
        <details style="margin-top:8px"><summary>Optional age bands for cribs and rollaways</summary>
          <div class="form-grid" style="margin-top:8px">
            <label>Under 2<input name="k1" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
            <label>Ages 2–12<input name="k2" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
            <label>Ages 13–17<input name="k3" type="number" inputmode="numeric" min="0" max="8" value="0"></label>
          </div>
        </details>
      </fieldset>
      <fieldset><legend>Pets</legend>
        <div class="form-grid">
          <label>Number of pets<input name="pets" type="number" inputmode="numeric" min="0" max="${p.maxPets}" value="0"></label>
          <label>Species<select name="species"><option>Dog</option><option>Cat</option><option>Other</option></select></label>
          <label>Size<select name="size"><option>Small</option><option>Medium</option><option>Large</option></select></label>
          <label>Pet fee ($)<input name="fee" type="number" inputmode="decimal" min="0" value="0"><span class="hint">Prefilled from the hotel's policy</span></label>
        </div>
      </fieldset>
      <fieldset><legend>Verification &amp; consent</legend>
        <label class="check"><input type="checkbox" name="age"><span>Age verified on the ID scanner<span class="hint">Yes / no only. No date of birth is stored.</span></span></label>
        <label class="check"><input type="checkbox" name="optin" ${g.email ? '' : 'disabled'}><span>${esc(G.consentWording.text)}<span class="hint">Wording ${esc(G.consentWording.version)} · ${g.email ? 'unticked by default' : 'requires an email address'}</span></span></label>
      </fieldset>
      <div id="stay-warn"></div>
      <div id="stay-msg" role="alert"></div>
      <p style="margin-top:16px"><button class="btn">${ico('check', 'sm')}Save check-in</button></p>
    </form>`;
  updateStayForm();
}

function stayFormValues(f) {
  const n = name => Math.max(0, parseInt(f.elements[name].value, 10) || 0);
  return {
    conf: f.elements.conf.value.trim().toUpperCase(),
    room: G.rooms.find(r => r.id === f.elements.room.value),
    nights: Math.max(1, n('nights')),
    adults: Math.max(1, n('adults')),
    children: n('children'),
    bands: [n('k1'), n('k2'), n('k3')],
    pets: n('pets'),
  };
}

function updateStayForm() {
  const f = $('#stay-form');
  if (!f) return;
  const v = stayFormValues(f);
  const p = prop(ui.property);
  if (document.activeElement !== f.elements.fee) {
    f.elements.fee.value = v.pets ? (p.petFeeBasis === 'night' ? p.petFee * v.nights : p.petFee) * v.pets : 0;
  }
  const w = stayWarnings(v.room, v.adults, v.children, v.pets);
  if (v.bands.reduce((a, b) => a + b, 0) > v.children) w.push('Age bands add up to more than the children count.');
  if (v.pets > p.maxPets) w.push(`${p.name} allows at most ${p.maxPets} pets.`);
  $('#stay-warn').innerHTML = w.map(x => `<div class="alert warn">${ico('warn')}<div>${esc(x)} <span class="meta">Warning only. Check-in can continue.</span></div></div>`).join('');
}

function onGuestSubmit(e) {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'create-form') {
    const first = f.elements.first.value.trim();
    const last = f.elements.last.value.trim();
    const phone = normalizePhone(f.elements.phone.value);
    const email = f.elements.email.value.trim().toLowerCase();
    const msg = $('#create-msg');
    const fail = (text, field) => { msg.innerHTML = `<div class="alert warn" style="margin-top:12px">${ico('warn')}<div>${text}</div></div>`; f.elements[field]?.focus(); };
    if (!first) return fail('Enter the guest\'s first name.', 'first');
    if (!last) return fail('Enter the guest\'s last name.', 'last');
    if (!phone) return fail('Enter a 10-digit US phone number, e.g. (540) 555-0199.', 'phone');
    if (email && !f.elements.email.checkValidity()) return fail('Check the email address format, or leave it blank.', 'email');
    const dup = G.guests.find(g => normalizePhone(g.phone) === phone || (email && g.email === email));
    if (dup) {
      msg.innerHTML = `<div class="alert warn" style="margin-top:12px">${ico('users')}<div>A guest with this ${normalizePhone(dup.phone) === phone ? 'phone' : 'email'} already exists: <strong>${esc(dup.firstName)} ${esc(dup.lastName.charAt(0))}.</strong>
        <span class="meta">Records are never merged automatically.</span>
        <button type="button" class="btn small" style="margin-top:8px" data-act="confirm" data-id="${dup.id}">Use that guest</button></div></div>`;
      return;
    }
    const g = {
      id: 'g' + Date.now(), firstName: first, lastName: last,
      phone: `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}`,
      email, accountId: null, preferences: [], loyaltyMember: false, pets: [],
    };
    G.guests.push(g);
    save();
    ui.creating = false;
    ui.confirmedId = g.id;
    renderGuestBody();
    toast('Guest created');
    return;
  }

  if (f.id === 'stay-form') {
    const v = stayFormValues(f);
    const msg = $('#stay-msg');
    const fail = (html, field) => { msg.innerHTML = `<div class="alert danger">${ico('warn')}<div>${html}</div></div>`; if (field) f.elements[field].focus(); };
    if (!/^[A-Z0-9-]{4,20}$/.test(v.conf)) return fail('Enter the confirmation # from the property system (4–20 letters or digits). Walk-ins: create the booking there first.', 'conf');
    if (v.bands.reduce((a, b) => a + b, 0) > v.children) return fail('Age bands add up to more than the children count.', 'children');
    const existing = G.stays.find(s => s.propertyId === ui.property && s.confirmationNo === v.conf);
    if (existing && existing.guestId !== ui.confirmedId) {
      return fail('<strong>This confirmation # belongs to another guest.</strong> Ask a manager. Check-in can\'t reassign a reservation.', 'conf');
    }
    const arrival = todayISO();
    const pets = v.pets ? [{ count: v.pets, species: f.elements.species.value, size: f.elements.size.value, fee: Number(f.elements.fee.value) || 0 }] : [];
    if (existing) {
      Object.assign(existing, { adults: v.adults, children: v.children, pets, ageVerified: f.elements.age.checked, roomId: v.room.id });
    } else {
      G.stays.push({
        id: 'r' + Date.now(), propertyId: ui.property, confirmationNo: v.conf, guestId: ui.confirmedId,
        roomId: v.room.id, arrival, departure: addDays(arrival, v.nights),
        adults: v.adults, children: v.children, pets, ageVerified: f.elements.age.checked, rateType: 'Regular', status: 'in_house',
      });
    }
    const optedIn = f.elements.optin.checked;
    if (optedIn) {
      G.consent.push({ guestId: ui.confirmedId, channel: 'email', optedIn: true, wordingVersion: G.consentWording.version, propertyId: ui.property, staff: ui.role, at: new Date().toISOString() });
    }
    save();
    ui.done = Date.now();
    paintTimer();
    const secs = Math.round((ui.done - ui.timerStart) / 1000);
    renderGuestDetail(G.guests.find(g => g.id === ui.confirmedId));
    renderRepeat();
    $('#stay-msg').innerHTML = `<div class="alert ok">${ico('ok')}<div><strong>Checked in at ${esc(prop(ui.property).name)} in ${secs} seconds</strong>${secs <= 30 ? ', within the 30-second target' : ''}.${optedIn ? '<span class="meta">Email opt-in recorded with wording version, time, hotel and staff member.</span>' : ''}</div></div>`;
    $('#stay-msg').scrollIntoView({ behavior: 'smooth', block: 'center' });
    ui.timerStart = null;
  }
}

function onGuestClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  if (act === 'prop') { ui.property = id; renderGuests(); }
  if (act === 'role') { ui.role = id; renderGuests(); }
  if (act === 'confirm') { ui.confirmedId = id; ui.creating = false; renderGuestBody(); }
  if (act === 'create') { ui.creating = true; renderGuestBody(); }
  if (act === 'cancel-create') { ui.creating = false; renderGuestBody(); }
}

function renderRepeat() {
  const groups = repeatGuests(G.guests, G.stays, G.accounts);
  const indiv = 'Individual travelers';
  const names = Object.keys(groups).sort((a, b) => (a === indiv) - (b === indiv) || a.localeCompare(b));
  $('#g-repeat').innerHTML = names.length ? `<div class="grid two">${names.map(n => `
    <div class="card"><h3 style="display:flex;gap:8px;align-items:center">${ico(n === indiv ? 'user' : 'building')}${esc(n)}</h3>
      <div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Stays</th><th scope="col">Nights</th><th scope="col">Hotels</th></tr></thead><tbody>
      ${groups[n].map(r => `<tr><td>${esc(r.guest.firstName)} ${esc(r.guest.lastName)}</td><td>${r.stays}</td><td>${r.nights}</td><td>${r.properties.map(propChip).join(' ')}</td></tr>`).join('')}
      </tbody></table></div></div>`).join('')}</div>` : '<p class="muted">No repeat guests yet.</p>';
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

async function boot() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p); return r.json(); });
  const [schema, notStored, guests, staff] = await Promise.all([
    get('data/schema.json'), get('data/not-stored.json'), get('data/demo-guests.json'), get('data/demo-staff.json'),
  ]);
  seed = { schema, notStored, guests, staff };
  G = loadState(KEY_G, guests);
  S = loadState(KEY_S, staff);

  renderDatabase();
  wireTabs();
  $('#reset-demo').addEventListener('click', () => {
    localStorage.removeItem(KEY_G);
    localStorage.removeItem(KEY_S);
    G = structuredClone(seed.guests);
    S = structuredClone(seed.staff);
    Object.assign(ui, { query: '', confirmedId: null, creating: false, timerStart: null, done: null });
    const q = $('#g-q');
    if (q) q.value = '';
    route();
    toast('Demo data reset', 'reset');
  });
  route();
}

boot().catch(err => {
  console.error(err);
  $('.main-content').insertAdjacentHTML('afterbegin', '<div class="alert danger page">Could not load the data files. Serve this folder over HTTP (for example <code>npx serve docs</code>) rather than opening it from disk.</div>');
});
