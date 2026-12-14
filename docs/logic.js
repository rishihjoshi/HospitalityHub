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
 * Front-desk search: full phone number, full email, or last name (2+ letters).
 * Short / partial queries return nothing (no browsing the guest list). Max 5 rows.
 */
export function findMatches(guests, q) {
  const query = String(q ?? '').trim();
  const phone = normalizePhone(query);
  if (phone) return guests.filter(g => normalizePhone(g.phone) === phone).slice(0, 5);
  if (query.includes('@')) return guests.filter(g => g.email && g.email.toLowerCase() === query.toLowerCase()).slice(0, 5);
  if (/\d/.test(query) || query.length < 2) return [];
  const name = query.toLowerCase();
  return guests.filter(g => g.lastName.toLowerCase().startsWith(name)).slice(0, 5);
}

/**
 * Possible matches for an imported booking: phone first, then email, then name as tiebreaker.
 * Returns [{ guest, reason }] ranked; staff must confirm. Never auto-merge, never license data.
 */
export function matchBooking(guests, b) {
  const phone = normalizePhone(b.phone);
  const email = String(b.email ?? '').toLowerCase();
  const out = [];
  for (const g of guests) {
    const reasons = [];
    if (phone && normalizePhone(g.phone) === phone) reasons.push('phone');
    if (email && g.email && g.email.toLowerCase() === email) reasons.push('email');
    const sameName = g.lastName.toLowerCase() === String(b.lastName ?? '').toLowerCase()
      && g.firstName[0]?.toLowerCase() === String(b.firstName ?? '')[0]?.toLowerCase();
    if (!reasons.length && !sameName) continue;
    if (sameName) reasons.push('name');
    const rank = reasons.includes('phone') ? 0 : reasons.includes('email') ? 1 : 2;
    out.push({ guest: g, reason: reasons.join(' + '), rank });
  }
  return out.sort((a, b2) => a.rank - b2.rank).slice(0, 5);
}

/** Flag lifecycle: expires at reviewBy unless renewed; "expiring" in the last 60 days. */
export function flagStatus(flag, todayISO) {
  if (flag.reviewBy <= todayISO) return 'expired';
  const days = (Date.parse(flag.reviewBy) - Date.parse(todayISO)) / DAY_MS;
  return days <= 60 ? 'expiring' : 'active';
}

/** Month arithmetic that clamps to month-end: Jan 31 + 1 → Feb 28, Feb 29 + 12 → Feb 28. */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Guest record deletion date: 3 years after the last departure (lawyer to confirm period). */
export function retentionDate(stays, years = 3) {
  const last = stays.filter(s => s.status !== 'cancelled').map(s => s.departure).sort().pop();
  return last ? addMonths(last, years * 12) : null;
}

/**
 * Manager merge of a duplicate guest: moves stays, flags, consent and pet profiles to `keepId`,
 * fills blank profile fields from the duplicate, then removes it. Mutates `data`.
 */
export function mergeGuests(data, keepId, dropId) {
  if (keepId === dropId) throw new Error('Pick two different guests');
  const keep = data.guests.find(g => g.id === keepId);
  const drop = data.guests.find(g => g.id === dropId);
  if (!keep || !drop) throw new Error('Guest not found');
  for (const list of [data.stays, data.flags, data.consent]) {
    for (const r of list) if (r.guestId === dropId) r.guestId = keepId;
  }
  for (const k of ['email', 'address', 'accountId']) if (!keep[k] && drop[k]) keep[k] = drop[k];
  keep.preferences = [...new Set([...(keep.preferences ?? []), ...(drop.preferences ?? [])])];
  keep.pets = [...(keep.pets ?? []), ...(drop.pets ?? []).filter(p => !(keep.pets ?? []).some(k => k.name === p.name))];
  keep.loyaltyMember = keep.loyaltyMember || drop.loyaltyMember;
  data.guests = data.guests.filter(g => g.id !== dropId);
  return keep;
}

/** Possible duplicate pairs (same phone or same email).
 *  ponytail: O(n²) scan is fine for the demo; production uses indexed SQL on phone_e164 / email_lower. */
export function duplicateCandidates(guests) {
  const pairs = [];
  for (let i = 0; i < guests.length; i++) {
    for (let j = i + 1; j < guests.length; j++) {
      const a = guests[i], b = guests[j];
      const why = [];
      if (normalizePhone(a.phone) && normalizePhone(a.phone) === normalizePhone(b.phone)) why.push('same phone');
      if (a.email && a.email.toLowerCase() === (b.email ?? '').toLowerCase()) why.push('same email');
      if (a.lastName.toLowerCase() === b.lastName.toLowerCase() && a.firstName[0]?.toLowerCase() === b.firstName[0]?.toLowerCase()) why.push('similar name');
      if (why.includes('same phone') || why.includes('same email')) pairs.push({ a, b, why });
    }
  }
  return pairs;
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

/* ── ID scanner API (existing subscription) ── */

/** Allowlist: the only scan fields that may be saved, after the guest confirms them.
 *  Photo, date of birth, license number, street, ZIP and expiry are shown on screen, never returned here. */
export function scanPrefill(scan) {
  return { firstName: scan.firstName, lastName: scan.lastName, address: [scan.city, scan.state].filter(Boolean).join(', ') };
}

/** Checks done on screen. Only the yes/no outcome (ageOK) is stored. */
export function scanCheck(scan, booking, today, minAge = 21) {
  const [y, m, d] = scan.dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  const expired = scan.expires < today;
  const nameMatch = scan.lastName.toLowerCase() === booking.lastName.toLowerCase()
    && scan.firstName[0]?.toLowerCase() === booking.firstName[0]?.toLowerCase();
  return { ageOK: age >= minAge && !expired, expired, nameMatch };
}

/* ── Contracts, licenses & inspections ── */

const shiftDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** Weekends and holidays move a deadline EARLIER, never later. */
export function prevBusinessDay(iso, holidays = []) {
  let d = iso;
  for (;;) {
    const wd = new Date(d + 'T00:00:00Z').getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.includes(d)) return d;
    d = shiftDays(d, -1);
  }
}

/** The date to start acting. Auto-renewing contracts: end − notice days − mailing buffer. Others: due − lead days. */
export function actionBy(item, holidays = []) {
  const back = item.autoRenew ? (item.noticeDays ?? 0) + (item.noticeBuffer ?? 7) : (item.leadDays ?? 30);
  return prevBusinessDay(shiftDays(item.due, -back), holidays);
}

/** 'overdue' | 'this_month' | 'next_month' | 'later', based on the action-by date. */
export function dueBucket(iso, today) {
  if (iso < today) return 'overdue';
  if (iso.slice(0, 7) === today.slice(0, 7)) return 'this_month';
  if (iso.slice(0, 7) === addMonths(today.slice(0, 7) + '-01', 1).slice(0, 7)) return 'next_month';
  return 'later';
}

const PROOF_TYPES = /\.(pdf|jpe?g|png)$/i;
export const MAX_PROOF_BYTES = 20 * 1024 * 1024;

/** "Mark done" needs proof and the new expiry date from that proof. Returns an error message, or null. */
export function validateDone({ proofName, proofSize = 0, newDue, today }) {
  if (!proofName) return 'Upload the proof (inspection report, permit, certificate or signed renewal).';
  if (!PROOF_TYPES.test(proofName)) return 'Proof must be a PDF, JPG or PNG.';
  if (proofSize > MAX_PROOF_BYTES) return 'Proof must be 20 MB or smaller.';
  if (!newDue) return 'Enter the new expiry or next-due date shown on the proof.';
  if (newDue <= today) return 'The new expiry date must be in the future.';
  return null;
}

/** Vendor certificate of insurance: 'missing' | 'expired' | 'expiring' (≤ 30 days) | 'ok'. */
export function coiStatus(expires, today) {
  if (!expires) return 'missing';
  if (expires < today) return 'expired';
  return expires <= shiftDays(today, 30) ? 'expiring' : 'ok';
}

/** A hotel's share of an item's annual cost (shared contracts split evenly unless a split is given). */
export function costShare(item, propertyId) {
  if (!item.propertyIds.includes(propertyId)) return 0;
  const share = item.costSplit?.[propertyId] ?? 1 / item.propertyIds.length;
  return Math.round((item.annualCost ?? 0) * share * 100) / 100;
}

/** Weekly email for one recipient. Titles, hotels and dates only: never costs, documents or document links. */
export function digestFor(items, recipient, today, holidays = []) {
  const mine = items.filter(i => i.applies !== false && i.tier !== 'routine' &&
    (recipient.role === 'owner' || i.propertyIds.includes(recipient.propertyId)));
  const line = i => ({ id: i.id, title: i.title, propertyIds: i.propertyIds, actionBy: actionBy(i, holidays), due: i.due });
  const soonLimit = shiftDays(today, 30), noticeLimit = shiftDays(today, 60);
  const overdue = mine.filter(i => actionBy(i, holidays) < today).map(line);
  const soon = mine.filter(i => { const a = actionBy(i, holidays); return a >= today && a <= soonLimit && !i.autoRenew; }).map(line);
  const notice = mine.filter(i => { const a = actionBy(i, holidays); return i.autoRenew && a >= today && a <= noticeLimit; }).map(line);
  return { overdue, soon, notice, total: overdue.length + soon.length + notice.length };
}

/** The digest heartbeat is healthy if one was sent within maxDays. */
export const digestHealthy = (lastSent, today, maxDays = 8) => !!lastSent && shiftDays(lastSent, maxDays) >= today;

/** When a login is deactivated, their items move to the owner. Returns how many moved. */
export function reassignOwner(items, from, to) {
  let n = 0;
  for (const i of items) if (i.owner === from) { i.owner = to; i.reassignedFrom = from; n++; }
  return n;
}
