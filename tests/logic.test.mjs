import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone, maskPhone, findMatches, repeatGuests,
  stayWarnings, weeklyHours, forecastHousekeepers,
} from '../docs/logic.js';

test('phone formats normalize to the same 10 digits', () => {
  for (const p of ['(540) 555-0101', '540.555.0101', '+1 540 555 0101', '15405550101']) {
    assert.equal(normalizePhone(p), '5405550101');
  }
  assert.equal(normalizePhone('555-0101'), '');
});

test('mask shows last 4 only', () => {
  assert.equal(maskPhone('(540) 555-0101'), '•••-0101');
});

test('search refuses short / partial queries and caps at 5', () => {
  const guests = Array.from({ length: 8 }, (_, i) => ({ id: i, lastName: 'Smith', phone: '5405550101' }));
  assert.equal(findMatches(guests, 'S').length, 0);
  assert.equal(findMatches(guests, '555').length, 0);
  assert.equal(findMatches(guests, 'smi').length, 5);
  assert.equal(findMatches(guests, '540-555-0101').length, 5);
});

test('repeat guest threshold: 3 stays or 10 nights', () => {
  const guests = [
    { id: 'a', accountId: 'c1' }, { id: 'b' }, { id: 'c' },
  ];
  const s = (guestId, arrival, departure, status = 'checked_out') => ({ guestId, arrival, departure, status, propertyId: 's8' });
  const stays = [
    s('a', '2026-01-01', '2026-01-02'), s('a', '2026-02-01', '2026-02-02'), s('a', '2026-03-01', '2026-03-02'),
    s('b', '2026-01-01', '2026-01-11'),
    s('c', '2026-01-01', '2026-01-05'), s('c', '2026-02-01', '2026-02-02', 'cancelled'), s('c', '2026-03-01', '2026-03-02', 'cancelled'),
  ];
  const groups = repeatGuests(guests, stays, [{ id: 'c1', name: 'Blue Ridge Paving' }]);
  assert.deepEqual(Object.keys(groups).sort(), ['Blue Ridge Paving', 'Individual travelers']);
  assert.equal(groups['Individual travelers'][0].guest.id, 'b');
  assert.equal(groups['Individual travelers'].length, 1); // c's cancelled stays don't count
});

test('stay warnings: occupancy and pet room', () => {
  const room = { number: '101', maxOccupancy: 4, petFriendly: false };
  assert.equal(stayWarnings(room, 2, 2, 0).length, 0);
  assert.equal(stayWarnings(room, 2, 3, 1).length, 2);
});

test('24h at each hotel triggers overtime', () => {
  const shifts = [0, 1, 2].flatMap(day => [
    { staffId: 'k', propertyId: 's8', day, start: '07:00', end: '15:00' },
  ]).concat([3, 4, 5].map(day => ({ staffId: 'k', propertyId: 'qi', day, start: '07:00', end: '15:00' })));
  const h = weeklyHours(shifts).k;
  assert.equal(h.byProperty.s8, 24);
  assert.equal(h.byProperty.qi, 24);
  assert.equal(h.total, 48);
  assert.equal(h.overtime, true);
});

test('housekeeping forecast', () => {
  assert.deepEqual(forecastHousekeepers({ checkouts: 10, stayovers: 20, petRooms: 2 }), { minutes: 620, needed: 2 });
  assert.equal(forecastHousekeepers({ checkouts: 15, stayovers: 0, petRooms: 0 }).needed, 1); // 450 min exactly
});

import { matchBooking, flagStatus, retentionDate, mergeGuests, duplicateCandidates, addMonths } from '../docs/logic.js';

test('search by full email', () => {
  const guests = [{ id: 1, lastName: 'A', phone: '', email: 'x@example.com' }];
  assert.equal(findMatches(guests, 'X@example.com').length, 1);
});

test('booking match ranks phone, then email, then name; no match on nothing', () => {
  const guests = [
    { id: 'n', firstName: 'James', lastName: 'Carter', phone: '8045550000', email: '' },
    { id: 'e', firstName: 'Jim', lastName: 'Other', phone: '1115550000', email: 'jc@example.com' },
    { id: 'p', firstName: 'Zed', lastName: 'Zulu', phone: '5405550101', email: '' },
    { id: 'x', firstName: 'Nobody', lastName: 'Here', phone: '2225550000', email: '' },
  ];
  const m = matchBooking(guests, { firstName: 'James', lastName: 'Carter', phone: '(540) 555-0101', email: 'jc@example.com' });
  assert.deepEqual(m.map(r => r.guest.id), ['p', 'e', 'n']);
  assert.equal(m[1].reason, 'email');
});

test('flag lifecycle: active, expiring within 60 days, expired', () => {
  assert.equal(flagStatus({ reviewBy: '2027-06-01' }, '2026-12-12'), 'active');
  assert.equal(flagStatus({ reviewBy: '2027-01-15' }, '2026-12-12'), 'expiring');
  assert.equal(flagStatus({ reviewBy: '2026-12-12' }, '2026-12-12'), 'expired');
  assert.equal(addMonths('2026-12-12', 12), '2027-12-12');
});

test('retention: 3 years after last non-cancelled departure', () => {
  const stays = [{ departure: '2025-01-05', status: 'checked_out' }, { departure: '2026-03-06', status: 'checked_out' }, { departure: '2026-11-29', status: 'cancelled' }];
  assert.equal(retentionDate(stays), '2029-03-06');
  assert.equal(retentionDate([]), null);
});

test('merge moves history to the kept guest and removes the duplicate', () => {
  const data = {
    guests: [
      { id: 'k', firstName: 'James', lastName: 'Carter', phone: '5405550101', email: '', preferences: ['Quiet room'], pets: [] },
      { id: 'd', firstName: 'Jim', lastName: 'Carter', phone: '5405550116', email: 'j@example.com', preferences: ['Ground floor'], pets: [{ name: 'Rex' }], loyaltyMember: true },
    ],
    stays: [{ guestId: 'd' }], flags: [{ guestId: 'd' }], consent: [{ guestId: 'd' }],
  };
  assert.equal(duplicateCandidates(data.guests).length, 0); // different phone and email
  data.guests[0].email = 'j@example.com';
  assert.equal(duplicateCandidates(data.guests).length, 1);
  const keep = mergeGuests(data, 'k', 'd');
  assert.equal(data.guests.length, 1);
  assert.ok([data.stays, data.flags, data.consent].every(l => l[0].guestId === 'k'));
  assert.deepEqual(keep.preferences, ['Quiet room', 'Ground floor']);
  assert.equal(keep.pets.length, 1);
  assert.equal(keep.loyaltyMember, true);
  assert.throws(() => mergeGuests(data, 'k', 'k'));
});

import { scanPrefill, scanCheck } from '../docs/logic.js';

test('ID scan: only name and city/state can be saved', () => {
  const scan = { firstName: 'Christopher', lastName: 'Walker', street: '1 Main St', city: 'Danville', state: 'VA', zip: '24540', dob: '1990-05-01', licenseNo: 'T123', expires: '2030-01-01', photo: 'x' };
  const out = scanPrefill(scan);
  assert.deepEqual(out, { firstName: 'Christopher', lastName: 'Walker', address: 'Danville, VA' });
  assert.doesNotMatch(JSON.stringify(out), /1990|T123|24540|Main St/);
});

test('ID scan: age, expiry and name-vs-booking checks', () => {
  const b = { firstName: 'Chris', lastName: 'Walker' };
  const base = { firstName: 'Christopher', lastName: 'Walker', dob: '2005-12-14', expires: '2030-01-01' };
  assert.deepEqual(scanCheck(base, b, '2026-12-13'), { ageOK: false, expired: false, nameMatch: true }); // 20, birthday tomorrow
  assert.equal(scanCheck({ ...base, dob: '2005-12-13' }, b, '2026-12-13').ageOK, true);                  // 21 today
  assert.equal(scanCheck({ ...base, dob: '1980-01-01', expires: '2026-12-12' }, b, '2026-12-13').ageOK, false);
  assert.equal(scanCheck({ ...base, lastName: 'Doyle-Ramos' }, b, '2026-12-13').nameMatch, false);
});

import { prevBusinessDay, actionBy, dueBucket, validateDone, coiStatus, costShare, digestFor, digestHealthy, reassignOwner } from '../docs/logic.js';

test('addMonths clamps month-end and leap day', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2026-12-31', 2), '2027-02-28');
  assert.equal(addMonths('2026-12-14', -1), '2026-11-14');
});

test('action-by: notice period + mailing buffer, moved earlier off weekends and holidays', () => {
  // Contract ends 2027-01-30; 60 days notice + 7 days mailing buffer = Tue 2026-11-24 (a weekday, so unchanged)
  assert.equal(actionBy({ due: '2027-01-30', autoRenew: true, noticeDays: 60, noticeBuffer: 7 }), '2026-11-24');
  // Lands on Saturday 2026-12-26 → Friday 12-25 is a holiday → Thursday 12-24
  assert.equal(actionBy({ due: '2027-01-25', leadDays: 30 }, ['2026-12-25']), '2026-12-24');
  assert.equal(prevBusinessDay('2026-12-13'), '2026-12-11'); // Sunday → Friday
  assert.equal(prevBusinessDay('2026-12-14'), '2026-12-14'); // Monday stays
});

test('buckets: overdue, this month, next month, later', () => {
  const t = '2026-12-14';
  assert.equal(dueBucket('2026-12-13', t), 'overdue');
  assert.equal(dueBucket('2026-12-31', t), 'this_month');
  assert.equal(dueBucket('2027-01-31', t), 'next_month');
  assert.equal(dueBucket('2027-02-01', t), 'later');
});

test('mark done needs proof of an allowed type and a future expiry', () => {
  const t = '2026-12-14';
  assert.match(validateDone({ newDue: '2027-12-01', today: t }), /Upload the proof/);
  assert.match(validateDone({ proofName: 'report.exe', newDue: '2027-12-01', today: t }), /PDF, JPG or PNG/);
  assert.match(validateDone({ proofName: 'r.pdf', proofSize: 21 * 1024 * 1024, newDue: '2027-12-01', today: t }), /20 MB/);
  assert.match(validateDone({ proofName: 'r.pdf', today: t }), /new expiry/);
  assert.match(validateDone({ proofName: 'r.pdf', newDue: t, today: t }), /future/);
  assert.equal(validateDone({ proofName: 'Inspection 2026.PDF', newDue: '2027-12-01', today: t }), null);
});

test('vendor COI status and shared-contract cost split', () => {
  const t = '2026-12-14';
  assert.equal(coiStatus(null, t), 'missing');
  assert.equal(coiStatus('2026-12-01', t), 'expired');
  assert.equal(coiStatus('2027-01-10', t), 'expiring');
  assert.equal(coiStatus('2027-06-01', t), 'ok');
  const shared = { propertyIds: ['s8', 'qi'], annualCost: 1000 };
  assert.equal(costShare(shared, 's8'), 500);
  assert.equal(costShare({ ...shared, costSplit: { s8: 0.6, qi: 0.4 } }, 'qi'), 400);
  assert.equal(costShare({ propertyIds: ['qi'], annualCost: 300 }, 's8'), 0);
});

test('digest: owner sees both hotels, manager only theirs, routine checks and costs never included', () => {
  const t = '2026-12-14';
  const items = [
    { id: 'a', title: 'Pool permit', propertyIds: ['s8'], due: '2026-12-20', leadDays: 30, annualCost: 150 },
    { id: 'b', title: 'Elevator AMC', propertyIds: ['qi'], due: '2027-02-10', autoRenew: true, noticeDays: 30, annualCost: 2400 },
    { id: 'c', title: 'Extinguisher visual', propertyIds: ['s8'], due: '2026-12-15', tier: 'routine' },
    { id: 'd', title: 'Sign permit', propertyIds: ['s8'], due: '2027-12-01', applies: false },
  ];
  const owner = digestFor(items, { role: 'owner' }, t);
  assert.deepEqual(owner.overdue.map(x => x.id), ['a']);
  assert.deepEqual(owner.notice.map(x => x.id), ['b']);
  assert.equal(owner.total, 2);
  const mgr = digestFor(items, { role: 'manager', propertyId: 'qi' }, t);
  assert.equal(mgr.total, 1);
  assert.doesNotMatch(JSON.stringify(owner), /annualCost|2400|150/);
});

test('digest heartbeat and hand-off when a login is deactivated', () => {
  assert.equal(digestHealthy('2026-12-07', '2026-12-14'), true);
  assert.equal(digestHealthy('2026-12-05', '2026-12-14'), false);
  assert.equal(digestHealthy(null, '2026-12-14'), false);
  const items = [{ owner: 'Grace Holt' }, { owner: 'Owner' }, { owner: 'Grace Holt' }];
  assert.equal(reassignOwner(items, 'Grace Holt', 'Owner'), 2);
  assert.ok(items.every(i => i.owner === 'Owner') && items[0].reassignedFrom === 'Grace Holt');
});
