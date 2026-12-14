// Integration: the JSON data files work together and respect the design rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizePhone, repeatGuests, forecastHousekeepers } from '../docs/logic.js';

const load = f => JSON.parse(readFileSync(new URL(`../docs/data/${f}`, import.meta.url), 'utf8'));
const schema = load('schema.json');
const G = load('demo-guests.json');
const S = load('demo-staff.json');

test('schema: every relationship points at a real table', () => {
  const names = new Set(schema.tables.map(t => t.name));
  for (const [a, , b] of schema.relationships) {
    assert.ok(names.has(a), `unknown table ${a}`);
    assert.ok(names.has(b), `unknown table ${b}`);
  }
  for (const [t] of schema.access.rows) assert.ok(names.has(t), `access row for unknown table ${t}`);
});

test('schema: no license, DOB, service-animal or card columns (legal guardrails)', () => {
  const cols = schema.tables.flatMap(t => t.columns.map(c => c[1]));
  for (const c of cols) assert.doesNotMatch(c, /license|dob|birth|service|ssn|card/i, c);
});

test('demo guests: referential integrity', () => {
  const ids = key => new Set(G[key].map(x => x.id));
  const guests = ids('guests'), rooms = ids('rooms'), props = ids('properties'), accts = ids('accounts');
  for (const s of G.stays) {
    assert.ok(props.has(s.propertyId), s.id);
    assert.equal(G.rooms.find(r => r.id === s.roomId)?.propertyId, s.propertyId, `${s.id} room at wrong hotel`);
    if (s.arrival === 'TODAY') {
      // Imported arrival: no guest linked until check-in, dates resolved at load time.
      assert.equal(s.status, 'booked', s.id);
      assert.equal(s.guestId, null, s.id);
      assert.ok(s.nights >= 1 && s.booking?.lastName, s.id);
      assert.ok(normalizePhone(s.booking.phone) || s.booking.email, `${s.id} needs a match key`);
    } else {
      assert.ok(guests.has(s.guestId), s.id);
      assert.ok(s.departure > s.arrival, `${s.id} dates`);
    }
  }
  for (const f of G.flags) assert.ok(guests.has(f.guestId) && props.has(f.propertyId), f.id);
  for (const g of G.guests) {
    if (g.accountId) assert.ok(accts.has(g.accountId), g.id);
    assert.ok(normalizePhone(g.phone), `${g.id} phone`);
  }
  assert.ok(rooms.size > 0);
});

test('demo guests: confirmation numbers unique per hotel; fictional contact data only', () => {
  const keys = G.stays.map(s => `${s.propertyId}:${s.confirmationNo}`);
  assert.equal(new Set(keys).size, keys.length);
  for (const g of G.guests) {
    assert.match(normalizePhone(g.phone), /^\d{3}55501\d{2}$/, `${g.id} must use a 555-01xx number`);
    if (g.email) assert.match(g.email, /@example\.com$/);
  }
});

test('demo guests: arrivals exercise every match path and a duplicate exists to merge', async () => {
  const { matchBooking, duplicateCandidates } = await import('../docs/logic.js');
  const reasons = G.stays.filter(s => s.arrival === 'TODAY').map(s => matchBooking(G.guests, s.booking)[0]?.reason ?? 'none');
  assert.ok(reasons.some(r => r.startsWith('phone')), 'phone match');
  assert.ok(reasons.some(r => r.startsWith('email')), 'email-only match');
  assert.ok(reasons.includes('none'), 'brand-new guest');
  assert.ok(duplicateCandidates(G.guests).length >= 1, 'duplicate for merge screen');
  assert.ok(G.dnrCriteria.length >= 3 && G.preferenceOptions.length >= 5);
});

test('demo guests: the repeat-guest report shows crews and an individual', () => {
  const groups = repeatGuests(G.guests, G.stays, G.accounts);
  assert.ok(groups['Blue Ridge Paving'].length >= 2);
  assert.ok(groups['Individual travelers'].some(r => r.guest.id === 'g6'));
});

test('demo staff: shifts reference real staff/hotels and the forecast shows some short days', () => {
  const staff = new Set(S.staff.map(s => s.id));
  const props = new Set(G.properties.map(p => p.id));
  for (const s of S.shifts) {
    assert.ok(staff.has(s.staffId) && props.has(s.propertyId) && s.day >= 0 && s.day < 7);
  }
  let short = 0;
  for (const p of props) {
    assert.equal(S.occupancy[p].length, 7);
    S.occupancy[p].forEach((d, day) => {
      const sched = S.shifts.filter(s => s.propertyId === p && s.day === day && S.staff.find(x => x.id === s.staffId).role === 'Housekeeper').length;
      if (sched < forecastHousekeepers(d, S.standards).needed) short++;
    });
  }
  assert.ok(short > 0, 'demo should show at least one short day');
});

/* ── 3c Contracts & compliance ── */
const C = load('demo-contracts.json');

test('demo contracts: referential integrity and required fields', () => {
  const props = new Set(G.properties.map(p => p.id));
  const vendors = new Set(C.vendors.map(v => v.id));
  const names = new Set(C.people.map(p => p.name));
  const cats = new Set(['permit', 'inspection', 'contract', 'insurance', 'franchise', 'certification']);
  const ids = C.items.map(i => i.id);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  for (const i of C.items) {
    assert.ok(i.propertyIds.length && i.propertyIds.every(p => props.has(p)), i.id);
    assert.ok(cats.has(i.category), i.id);
    assert.match(i.due, /^\d{4}-\d{2}-\d{2}$/, i.id);
    assert.ok(i.verifySource, `${i.id} must say who to verify with`);
    assert.ok(names.has(i.owner), `${i.id} owner`);
    if (i.vendorId) assert.ok(vendors.has(i.vendorId), i.id);
    if (i.autoRenew) assert.ok(i.noticeDays > 0 && i.noticeMethod, `${i.id} needs notice days and method`);
    if (i.costSplit) assert.equal(Object.values(i.costSplit).reduce((a, b) => a + b, 0), 1, i.id);
  }
  for (const r of [...C.readiness, ...C.routine]) assert.ok(props.has(r.propertyId), r.id);
});

test('demo contracts: both hotels carry pool, elevator and breakfast items', () => {
  for (const p of ['s8', 'qi']) {
    const titles = C.items.filter(i => i.propertyIds.includes(p)).map(i => i.title.toLowerCase()).join('|');
    for (const word of ['pool', 'elevator', 'breakfast']) assert.ok(titles.includes(word), `${p} ${word}`);
  }
});

test('demo contracts: dashboard has something in every bucket and every red-team flag', async () => {
  const { actionBy, dueBucket, coiStatus } = await import('../docs/logic.js');
  const live = C.items.filter(i => i.applies !== false);
  const buckets = new Set(live.map(i => dueBucket(actionBy(i, C.holidays), C.anchor)));
  for (const b of ['overdue', 'this_month', 'next_month', 'later']) assert.ok(buckets.has(b), b);
  assert.ok(live.some(i => i.due < C.anchor), 'an expired item');
  assert.ok(live.some(i => !i.verified), 'unverified starter items');
  assert.ok(C.items.some(i => i.applies === false) && C.items.some(i => i.applies === null), '"doesn\'t apply" and "to confirm"');
  assert.ok(C.items.some(i => i.propertyIds.length === 2), 'a shared contract');
  assert.ok(C.items.some(i => i.costVisibility === 'owner'), 'owner-only costs');
  const active = new Set(C.items.map(i => i.vendorId));
  assert.ok(C.vendors.some(v => active.has(v.id) && v.coiRequired && ['expired', 'missing'].includes(coiStatus(v.coiExpires, C.anchor))), 'vendor COI flag');
});

test('all demo data is fictional: 555-01xx phones, example.com emails, DEMO- references, no HR identifiers', () => {
  const files = ['demo-guests.json', 'demo-staff.json', 'demo-contracts.json'];
  for (const f of files) {
    const text = readFileSync(new URL(`../docs/data/${f}`, import.meta.url), 'utf8');
    for (const ph of text.match(/\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g) ?? []) assert.match(ph, /555[ .-]01\d\d$/, `${f}: ${ph}`);
    for (const em of text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []) assert.match(em, /(@|\.)example\.com$/, `${f}: ${em}`);
    assert.doesNotMatch(text, /\b\d{3}-\d{2}-\d{4}\b|"(ssn|dob|i9|dateOfBirth)"/i, `${f}: HR identifiers`);
  }
  for (const i of C.items) assert.match(i.ref, /^DEMO-/, i.id);
});
