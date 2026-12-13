// Pure functions, no DOM. Tested by tests/logic.test.mjs (node --test).

const DAY_MS = 86400000;

/** US phone → 10 digits, or '' if it isn't one. */
export function normalizePhone(s) {
  let d = String(s ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? d : '';
}

/** Show only the last 4 digits. */
export function maskPhone(s) {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length >= 4 ? `•••-${d.slice(-4)}` : '•••';
}

export function nights(stay) {
  return Math.max(0, Math.round((Date.parse(stay.departure) - Date.parse(stay.arrival)) / DAY_MS));
}

/**
 * Front-desk search: full phone number, or last name (2+ letters).
 * Short / partial queries return nothing (no browsing the guest list). Max 5 rows.
 */
export function findMatches(guests, q) {
  const query = String(q ?? '').trim();
  const phone = normalizePhone(query);
  if (phone) return guests.filter(g => normalizePhone(g.phone) === phone).slice(0, 5);
  if (/\d/.test(query) || query.length < 2) return [];
  const name = query.toLowerCase();
  return guests.filter(g => g.lastName.toLowerCase().startsWith(name)).slice(0, 5);
}

/** Repeat guests: 3+ stays or 10+ nights across both hotels, grouped by company/crew. */
export function repeatGuests(guests, stays, accounts, minStays = 3, minNights = 10) {
  const acct = Object.fromEntries(accounts.map(a => [a.id, a.name]));
  const groups = {};
  for (const g of guests) {
    const mine = stays.filter(s => s.guestId === g.id && s.status !== 'cancelled');
    const n = mine.reduce((sum, s) => sum + nights(s), 0);
    if (mine.length < minStays && n < minNights) continue;
    const key = acct[g.accountId] ?? 'Individual travelers';
    (groups[key] ??= []).push({
      guest: g,
      stays: mine.length,
      nights: n,
      properties: [...new Set(mine.map(s => s.propertyId))],
    });
  }
  return groups;
}

/** Non-blocking check-in warnings. */
export function stayWarnings(room, adults, children, petCount) {
  const w = [];
  if (!room) return w;
  if (adults + children > room.maxOccupancy) {
    w.push(`Party of ${adults + children} exceeds room ${room.number} max occupancy (${room.maxOccupancy}).`);
  }
  if (petCount > 0 && !room.petFriendly) w.push(`Room ${room.number} is not pet-friendly.`);
  return w;
}

function hoursOf(shift) {
  const [sh, sm] = shift.start.split(':').map(Number);
  const [eh, em] = shift.end.split(':').map(Number);
  let mins = eh * 60 + em - (sh * 60 + sm);
  if (mins < 0) mins += 1440; // overnight shift
  return mins / 60;
}

/** Hours per staff member, summed across both hotels (joint employment), with overtime flag. */
export function weeklyHours(shifts, otLimit = 40) {
  const out = {};
  for (const s of shifts) {
    const h = hoursOf(s);
    const r = (out[s.staffId] ??= { total: 0, byProperty: {}, overtime: false });
    r.total += h;
    r.byProperty[s.propertyId] = (r.byProperty[s.propertyId] ?? 0) + h;
  }
  for (const r of Object.values(out)) r.overtime = r.total > otLimit;
  return out;
}

export const DEFAULT_STANDARDS = { checkout: 30, stayover: 15, pet: 10, shiftMin: 450 };

/** Cleaning minutes for a day → housekeepers needed. */
export function forecastHousekeepers(day, std = DEFAULT_STANDARDS) {
  const minutes = day.checkouts * std.checkout + day.stayovers * std.stayover + day.petRooms * std.pet;
  return { minutes, needed: Math.ceil(minutes / std.shiftMin) };
}

export function shiftHours(shift) {
  return hoursOf(shift);
}
