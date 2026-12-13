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
