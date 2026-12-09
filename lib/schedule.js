// Service catalog + weekly schedule, mirrored from the homepage (index.html).
// Prices are the exact approved prices — never invent a price here.
//   Classic Facial 55 min $85 · Anti-Aging Facial 80 min $125
//   Microneedling / NANO Needling add-on 20 min $65 · Microdermabrasion add-on 20 min $55
//   Light Therapy add-on 20 min $55 · Reflexology add-on 20 min $35
//   Chemical Peels 55 min $125–$475 (booked at the $125 starting price; the exact
//   price is confirmed at consultation and any balance is settled at the visit —
//   the 55 minutes includes the consultation)
//   Microneedling / NANO Needling: $65, 20 min — one treatment, two
//   needle sizes; the studio picks the size that's best for the client's
//   face at the visit
//   The Works $160 (with Classic) / $195 (with Anti-Aging)
//   Consultation (Tony Nov 19, 2026): TWO formats, one service — a video
//   call on Google Meet, or a walk-in face consultation at the studio.
//   20 min, $30 — paid up front by card, credited in full
//   toward any treatment once the consultation is done. FLAT $30 whenever
//   it happens (no $15 Private Hours premium after hours — the $30
//   consultation credit is the one first-visit offer), and it shares
//   the 4-a-day cap with treatments (A4). First-time clients only, one
//   per client ever. The $30 is
//   earned once the consultation happens and cannot be clawed back; the
//   credit is issued when the consultation is marked Completed, and
//   once the credit is used on a treatment it stays used — cancelling
//   that treatment refunds only the cash paid for it. A consultation
//   cancelled 24+ hours ahead is refundable (or free to reschedule);
//   a no-show forfeits the $30. NOTE: the consultation is in this server
//   catalog but NOT in the homepage SERVICES array in index.html — it
//   has no photo or service page (a call or a visit, not a treatment),
//   and the page builder would break on a service without one. The wizard
//   renders it from its own CONSULT object instead.
//   Private Hours (early mornings, evenings — by request through the studio,
//   never bookable online): +$15 per visit
////
// SCHEDULE (A3 slot rule — handoff Nov 20, 2026, Tony's rule; ported
// from prototype/js/slots.js, the single source of truth — do NOT write
// a second, different rule):
//   Days: Monday–Saturday. Sundays the studio is closed.
//   Starts: every 30 minutes, 9:00 AM–4:00 PM (last start 4:00 PM; a
//   visit may run past 4). At most MAX_BOOKINGS_PER_DAY bookings a day,
//   whatever they are — consultations share the cap with treatments
//   (A4: a consult and a studio visit compete for the same time, the
//   same reset, and the same max 4 a day).
//   Reset: every booking blocks its start + its real visit length +
//   a hidden 60-minute reset (never mentioned publicly). The next
//   bookable start is the first half hour at or after the block ends.
//   A start is offered only if the whole new visit + its own reset
//   fits without touching another booking or that booking's reset.
//   The reset is the admin's buffer setting, never below MIN_GAP_MINS.

const TIMES = ["9:00 AM", "9:30 AM", "10:00 AM", "10:30 AM", "11:00 AM", "11:30 AM", "12:00 PM", "12:30 PM", "1:00 PM", "1:30 PM", "2:00 PM", "2:30 PM", "3:00 PM", "3:30 PM", "4:00 PM"];
const TIMES_MORNING = ["7:00 AM", "7:45 AM", "8:30 AM"];
const TIMES_EVENING = ["7:00 PM", "7:45 PM", "8:30 PM"];
// Consultation request times (Tony Nov 19, 2026): evenings and early
// mornings BY REQUEST are a different set from Private Hours treatment
// times above — a consultation request offers 8:00/9:00 AM and 5:00–
// 8:00 PM. The wizard's AFTER_TIMES mirrors this list exactly; a
// request at one of these times must validate AND book (see timesFor).
const CONSULT_REQUEST_TIMES = ["8:00 AM", "9:00 AM", "5:00 PM", "6:00 PM", "7:00 PM", "8:00 PM"];

const QUIET_PREMIUM_CENTS = 1500; // +$15 per visit for Private Hours
const BUFFER_MINS = 60;            // hidden reset after every appointment (A3: 60 min — the room reset; the admin setting, never below MIN_GAP_MINS)
const MIN_GAP_MINS = 60;          // the reset is never less than this, whatever the admin setting says
const MAX_BOOKINGS_PER_DAY = 4;   // four bookings a day, whatever they are (Tony Nov 19) — consultations share the cap (A4)

const SERVICES = [
  { id: "classic-facial", name: "Classic Facial", mins: 55, priceNum: 85, priceLabel: "$85", cat: "Signature Facial" },
  { id: "anti-aging-facial", name: "Anti-Aging Facial", mins: 80, priceNum: 125, priceLabel: "$125", cat: "Signature Facial" },
  { id: "nano-needling", name: "Microneedling / NANO Needling", mins: 20, priceNum: 65, priceLabel: "$65", cat: "Enhancement · Add-On" },
  { id: "microdermabrasion", name: "Microdermabrasion", mins: 20, priceNum: 55, priceLabel: "$55", cat: "Enhancement · Add-On" },
  { id: "light-therapy", name: "Light Therapy", mins: 20, priceNum: 55, priceLabel: "$55", cat: "Enhancement · Add-On" },
  { id: "reflexology", name: "Reflexology", mins: 20, priceNum: 35, priceLabel: "$35", cat: "Enhancement · Add-On" },
  { id: "chemical-peels", name: "Chemical Peels", mins: 55, priceNum: 125, priceLabel: "$125–$475", cat: "Advanced Treatment" },
  { id: "microneedling", name: "Microneedling / NANO Needling", mins: 20, priceNum: 65, priceLabel: "$65", cat: "Advanced Treatment" },
  // Consultation (Tony Nov 19, 2026): counts toward the 4-a-day cap
  // like any booking (A4: consults and studio visits share the same
  // time, reset and max 4 a day).
  // flatPrice — $30 whenever it happens, no Private Hours premium.
  { id: "consultation", name: "Consultation", mins: 20, priceNum: 30, priceLabel: "$30", cat: "Consultation", flatPrice: true },
];

const COMBOS = [
  { id: "combo-classic", name: "The Works — with Classic Facial", mins: 55, priceNum: 160, priceLabel: "$160", cat: "Signature Combo" },
  { id: "combo-anti", name: "The Works — with Anti-Aging Facial", mins: 80, priceNum: 195, priceLabel: "$195", cat: "Signature Combo" },
];

const GIFT_OPTIONS = {
  "gift-classic": { name: "Classic Facial Gift Certificate", amountCents: 8500 },
  "gift-anti": { name: "Anti-Aging Facial Gift Certificate", amountCents: 12500 },
  "gift-works": { name: "The Works Gift Certificate", amountCents: 16000 },
};

// Treatment vouchers (Tony Nov 17, 2026): a named facial + add-ons, paid
// ahead. Main must be a fixed-price facial (never a custom-priced
// consultation); add-ons are the four enhancements (all 20 minutes).
// Private Hours adds a $15 fee once per visit, however many treatments
// the voucher covers.
const VOUCHER_MAIN = ["classic-facial", "anti-aging-facial", "combo-classic", "combo-anti"];
const VOUCHER_ADDONS = ["nano-needling", "microdermabrasion", "light-therapy", "reflexology"];

// Booking add-ons (Tony Nov 17, 2026; lengths per the studio Nov 19, 2026):
// the same four enhancements attach to ANY treatment in the booking
// wizard — pick the treatment first, then tick add-ons. Never standalone
// on the website.
// allowFull (Tony Dec 9, 2026): the dashboard walk-in may attach whole
// treatments to a booking (main + extras, e.g. Anti-Aging + Classic) —
// the extras ride in the same addons list so duration, price and slot
// math all see them. Only the admin walk-in path passes allowFull;
// the website, vouchers and every read of stored data keep the strict
// four-enhancement list unless they explicitly opt in.
const ADDON_IDS = VOUCHER_ADDONS.slice();

function normalizeAddons(addonIds, allowFull) {
  const out = [];
  const seen = new Set();
  for (const id of addonIds || []) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (ADDON_IDS.includes(id)) { out.push(id); continue; }
    if (allowFull) {
      const svc = findService(id);
      // A whole treatment as an extra: never a bundle (combos already
      // bundle treatments) and never a consultation (a consultation is
      // just the consultation, on its own).
      if (svc && !COMBOS.some((c) => c.id === id) && id !== "consultation") { out.push(id); continue; }
    }
    throw new Error("That add-on is not available with a booking.");
  }
  return out;
}

function addonById(id) { return SERVICES.find((s) => s.id === id) || null; }

// One row per display name (Nov 20, 2026): SERVICES carries both needling
// ids under the one combined name — microneedling stays as an id so old
// booking records still resolve, nano-needling is the id new bookings
// use. The admin walk-in dropdown lists each treatment once: the first
// entry for a name wins (nano-needling, the current id).
function dedupeServicesByName(list) {
  const seen = new Set();
  return (list || []).filter((s) => {
    if (seen.has(s.name)) return false;
    seen.add(s.name);
    return true;
  });
}

// Full appointment length: the treatment plus each add-on's own length
// (all four add-ons are 20 minutes). allowFull lets a whole treatment
// ride as an extra (dashboard walk-in only — see normalizeAddons).
function durationForBooking(serviceId, addonIds, allowFull) {
  const svc = findService(serviceId);
  const base = svc ? durationFor(svc) : 60;
  return base + normalizeAddons(addonIds, allowFull).reduce((n, id) => {
    const a = addonById(id);
    return n + (a ? a.mins : 0);
  }, 0);
}

// Does a booking of this service count toward the 4-a-day cap? Every
// booking counts — consultations share the cap with treatments (A4:
// a consult and a studio visit compete for the same time, the same
// hidden reset and the same max 4 a day).
function countsTowardCap(serviceId) {
  return true;
}

// Base price before gift / referral credit: the
// treatment plus each add-on, with the $15 Private Hours premium ONCE per
// visit (one appointment, one premium — the same for vouchers). Flat-price
// services (the video consultation) never take the premium — $30 whenever.
// allowFull lets a whole treatment ride as an extra (dashboard walk-in).
function baseCentsFor(serviceId, addonIds, type, allowFull) {
  const svc = findService(serviceId);
  if (!svc) throw new Error("Please choose a treatment.");
  let cents = svc.priceNum * 100;
  for (const id of normalizeAddons(addonIds, allowFull)) cents += addonById(id).priceNum * 100;
  if (type === "after" && !svc.flatPrice) cents += QUIET_PREMIUM_CENTS;
  return cents;
}

// Two people in one booking (Tony Dec 9, 2026): each person has
// their own name and their own treatments. Totals sum across ALL
// people and ALL their treatments — the same treatment twice counts
// twice (two people, two facials). The $15 Private Hours premium
// applies once per visit, not once per person. A consultation can
// never be one of the people (a consultation is just the
// consultation, for one person on their own).
const MAX_PEOPLE_PER_BOOKING = 4;
function peopleTotals(people, type) {
  if (!Array.isArray(people) || !people.length) return null;
  let mins = 0, cents = 0;
  for (const p of people) {
    mins += durationForBooking(p.service, p.addons || [], true);
    cents += baseCentsFor(p.service, p.addons || [], "regular", true);
  }
  if (type === "after") cents += QUIET_PREMIUM_CENTS;
  return { mins, cents };
}

// Validate + clean a people list for a multi-person booking. Returns
// [{ name, service, addons }] or throws a plain-words error. The
// first person is the booking's main client (name + treatment must
// match the booking itself — checked by the caller).
function normalizePeople(people) {
  if (!Array.isArray(people) || people.length < 2) {
    throw new Error("Add a second person to book for two people — or book one person on their own.");
  }
  if (people.length > MAX_PEOPLE_PER_BOOKING) {
    throw new Error(`A booking holds at most ${MAX_PEOPLE_PER_BOOKING} people — book the rest as a second appointment.`);
  }
  const out = [];
  let hasNeedling = false, hasNano = false;
  for (const p of people || []) {
    const name = String((p && p.name) || "").trim();
    if (!name) throw new Error("Every person needs a name — add the missing one.");
    const svc = findService(p && p.service);
    if (!svc) throw new Error(`Pick a treatment for ${name}.`);
    if (svc.id === "consultation") throw new Error("A consultation is one person on their own — it can't share a booking.");
    const addons = normalizeAddons(p.addons, true);
    const ids = [svc.id].concat(addons);
    if (ids.includes("microneedling")) hasNeedling = true;
    if (ids.includes("nano-needling")) hasNano = true;
    out.push({ name, service: svc.id, addons });
  }
  // Needling is one treatment (Tony Nov 20, 2026): microneedling and
  // NANO needling are the same thing — they can't both be in one visit.
  if (hasNeedling && hasNano) {
    throw new Error("Microneedling / NANO Needling is one treatment — the studio picks the needle size that's best for your face at the visit.");
  }
  return out;
}

// The length a stored booking actually occupies (Tony Dec 9, 2026): its
// treatments' minutes, or the end time the studio picked when the visit
// was stretched longer — whichever is longer. Reads pass allowFull so
// a dashboard multi-treatment booking never throws here. A
// multi-person booking sums every person's treatments (the same
// treatment twice counts twice — two people, two facials).
function bookingMins(booking) {
  if (booking.people && booking.people.length) {
    const tot = peopleTotals(booking.people, booking.type);
    let mins = tot ? tot.mins : 0;
    if (booking.endMin != null && parseTime(booking.time) != null) {
      mins = Math.max(mins, booking.endMin - parseTime(booking.time));
    }
    return mins;
  }
  const mins = durationForBooking(booking.service, booking.addons || [], true);
  if (booking.endMin != null && parseTime(booking.time) != null) {
    return Math.max(mins, booking.endMin - parseTime(booking.time));
  }
  return mins;
}

function priceVoucher(mainId, addonIds, type) {
  const main = findService(mainId);
  if (!main || !VOUCHER_MAIN.includes(mainId)) {
    throw new Error("Please choose a facial for the voucher — Classic, Anti-Aging, or The Works.");
  }
  const addons = [];
  const seen = new Set();
  for (const id of addonIds || []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const a = findService(id);
    if (!a || !VOUCHER_ADDONS.includes(id)) {
      throw new Error("That add-on cannot be added to a voucher.");
    }
    addons.push(a);
  }
  const premium = type === "after" ? QUIET_PREMIUM_CENTS : 0;
  const items = [main, ...addons];
  const totalCents = items.reduce((n, s) => n + s.priceNum * 100, 0) + premium;
  const label = [main.name, ...addons.map((a) => a.name)].join(" + ") + " — " + money(totalCents);
  return { totalCents, label, main, addons, type: type === "after" ? "after" : "regular" };
}

function findService(id) {
  return SERVICES.find((s) => s.id === id) || COMBOS.find((c) => c.id === id) || null;
}

function parseDateLocal(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

function dateKey(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// The studio's weekly schedule, exactly as on the homepage:
// regular hours Monday–Saturday, starts 9:00 AM–4:00 PM. Sundays the
// studio is closed — no times at all, either mode. "after" (early morning
// 7–9 AM / evening 7–8:30 PM) exists only for the studio herself in the admin
// panel — the public site and the voice agent never offer it.
function timesFor(dateStr, type, serviceId) {
  const d = parseDateLocal(dateStr);
  if (!d) return [];
  if (d.getDay() === 0) return []; // Sundays: closed
  if (type !== "after") return TIMES.slice();
  // A consultation request uses the request times, not the Private Hours
  // treatment times — the wizard offers these, so the server must accept
  // them (a request at 6:00 PM is valid; a treatment at 6:00 PM is not).
  if (serviceId === "consultation") return CONSULT_REQUEST_TIMES.slice();
  return TIMES_MORNING.concat(TIMES_EVENING);
}

function parseTime(t) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t || "");
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return h * 60 + Number(m[2]);
}

// Minutes since midnight → "10:25 AM" (for plain-words error messages).
function fmtTime12(mins) {
  const h24 = Math.floor(mins / 60);
  const mm = String(mins % 60).padStart(2, "0");
  const ap = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${ap}`;
}

// End time (Tony Dec 9, 2026): the dashboard may stretch an
// appointment longer than the treatments need — the hour-before and
// hour-after gap then applies after the picked end. endTime is "HH:MM"
// 24-hour from the dashboard's time picker; the website never sends
// it. Returns minutes since midnight, or throws a plain-words error.
// minMins is the shortest the visit can be (the treatments' minutes —
// every person's treatments on a multi-person booking).
function parseEndTime(endTime, startMin, minMins, label) {
  const badEnd = (msg) => { const e = new Error(msg); e.status = 400; return e; };
  const em = /^(\d{1,2}):(\d{2})$/.exec(String(endTime || "").trim());
  if (!em || Number(em[1]) > 23 || Number(em[2]) > 59) {
    throw badEnd("That end time is not a time — please pick one from the clock.");
  }
  const endMin = Number(em[1]) * 60 + Number(em[2]);
  if (endMin <= startMin) throw badEnd("The end time has to be after the start time.");
  if (endMin - startMin < minMins) {
    throw badEnd(`That end time is too soon — ${label} needs ${minMins} minutes, so the earliest end is ${fmtTime12(startMin + minMins)}.`);
  }
  if (endMin > 21 * 60) throw badEnd("The studio closes at 9:00 PM — please pick an earlier end time.");
  return endMin;
}

function durationFor(service) {
  return service.mins;
}

// Pending bookings older than this stop holding their slot (abandoned checkout).
const PENDING_HOLD_MS = 30 * 60 * 1000;

// opts: { bufferMins, blocks }
//   bufferMins — the hidden reset after every appointment (default
//     BUFFER_MINS, 60). The admin setting; the API layer reads the live
//     setting and passes it in, so this stays a pure sync function. The
//     reset never drops below MIN_GAP_MINS.
//   blocks — studio-closed ranges for the day, [{ startMin, endMin }].
//     A block is closed time: an appointment may not overlap it. The
//     reset does NOT extend into or out of a block (the room can be
//     reset while the studio is closed).
//   overrideGap — admin walk-in only (Tony Dec 9, 2026): waives the
//     reset AFTER an existing booking, so this visit may start right
//     after (or 30 minutes after) the previous appointment ends. The
//     new visit's own reset still applies — it may not eat into the
//     NEXT booking's treatment time — and the new treatment itself may
//     never overlap another treatment or a blocked window.
// A3 slot rule (port of prototype/js/slots.js slotsForDay — the single
// source of truth): a booking occupies its listed length PLUS the
// reset, and a new visit fits only if its whole length + its own reset
// touches no other booking's block and no closed range. Cancelled
// bookings never block; a pending booking whose 30-minute hold has
// expired has already released its slot.
function slotTaken(bookings, startMin, durationMin, opts) {
  const resetMins = Math.max(
    opts && Number.isFinite(opts.bufferMins) ? opts.bufferMins : BUFFER_MINS,
    MIN_GAP_MINS
  );
  const blocks = (opts && opts.blocks) || [];
  const overrideGap = !!(opts && opts.overrideGap);
  const now = Date.now();
  const end = startMin + durationMin + resetMins;
  for (const b of blocks) {
    if (startMin < b.endMin && b.startMin < end) return true;
  }
  return (bookings || []).some((b) => {
    if (b.status === "cancelled") return false;
    if (b.status === "pending" && now - new Date(b.createdAt).getTime() > PENDING_HOLD_MS) return false;
    const s = parseTime(b.time);
    if (s == null) return false;
    // With overrideGap the existing booking occupies only its treatment
    // time — its trailing reset is waived for this visit. Without it,
    // the reset counts, so the hour before and after every appointment
    // stays blocked. Either way the new visit's own reset (end) still
    // applies, so this visit can never eat into the next booking.
    // bookingMins is the stored booking's true length (its treatments,
    // or the picked end time when the visit was stretched longer).
    const occupiedEnd = overrideGap
      ? s + bookingMins(b)
      : s + bookingMins(b) + resetMins;
    return startMin < occupiedEnd && s < end;
  });
}

// How many of the day's bookings count toward the 4-a-day cap: every
// booking that is still real — cancelled ones don't count, and a pending
// booking whose 30-minute hold has expired has already released its slot.
// Consultations count like any booking (A4).
function countActiveBookings(bookings, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return (bookings || []).filter((b) => {
    if (!b || b.status === "cancelled") return false;
    if (!countsTowardCap(b.service)) return false;
    if (b.status === "pending" && now - new Date(b.createdAt).getTime() > PENDING_HOLD_MS) return false;
    return true;
  }).length;
}

function dayIsFull(bookings, nowMs, maxPerDay) {
  // maxPerDay — the studio's bookings-per-day setting (Tony Dec 9,
  // 2026: four to start, changeable in Settings). The API layer reads
  // the live setting and passes it in; the default keeps every
  // existing caller (and test) working unchanged.
  var max = Number.isFinite(maxPerDay) ? maxPerDay : MAX_BOOKINGS_PER_DAY;
  return countActiveBookings(bookings, nowMs) >= max;
}

// The finish check (Tony Nov 19, 2026): about an hour into an appointment
// the studio gets asked "are you done yet?" — due when the appointment has run
// an hour, the studio hasn't marked it done, and a snooze (if any) has expired.
// todayKey is the Toronto date (YYYY-MM-DD); nowMins is Toronto minutes
// since midnight; nowMs is the epoch time for the pending-hold check.
function finishCheckDue(booking, todayKey, nowMins, nowMs) {
  if (!booking || booking.date !== todayKey) return false;
  if (booking.finishedAt) return false;
  if (!["paid", "deposit-paid", "consultation", "pending"].includes(booking.status)) return false;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (booking.status === "pending" && now - new Date(booking.createdAt).getTime() > PENDING_HOLD_MS) return false;
  if (booking.finishSnoozedUntil && new Date(booking.finishSnoozedUntil).getTime() > now) return false;
  const s = parseTime(booking.time);
  if (s == null) return false;
  return nowMins >= s + 60;
}

function freeTimes(dateStr, type, serviceId, bookings, opts, addonIds, allowFull, durOverride) {
  // durOverride (Tony Dec 9, 2026): the dashboard already knows the
  // whole visit's length (multi-person totals, where the same
  // treatment twice counts twice) — use it instead of recomputing
  // from the service + addons, which would dedupe the repeat.
  const dur = Number.isFinite(durOverride) && durOverride > 0
    ? durOverride
    : durationForBooking(serviceId, addonIds, allowFull);
  return timesFor(dateStr, type, serviceId).filter((t) => !slotTaken(bookings, parseTime(t), dur, opts));
}

function money(cents) {
  return "$" + (cents / 100).toFixed(2).replace(/\.00$/, "");
}

module.exports = {
  TIMES, TIMES_MORNING, TIMES_EVENING, CONSULT_REQUEST_TIMES,
  QUIET_PREMIUM_CENTS, BUFFER_MINS,
  MIN_GAP_MINS, MAX_BOOKINGS_PER_DAY,
  SERVICES, COMBOS, GIFT_OPTIONS, VOUCHER_MAIN, VOUCHER_ADDONS, priceVoucher,
  ADDON_IDS, normalizeAddons, addonById, dedupeServicesByName, durationForBooking, baseCentsFor, bookingMins,
  MAX_PEOPLE_PER_BOOKING, peopleTotals, normalizePeople,
  findService, countsTowardCap, parseDateLocal, dateKey, timesFor, parseTime, fmtTime12, parseEndTime,
  durationFor, slotTaken, freeTimes, money, PENDING_HOLD_MS,
  countActiveBookings, dayIsFull, finishCheckDue,
};
