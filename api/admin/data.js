// GET /api/admin/data — the admin panel's reads, one function:
//   ?view=bookings (default) → the admin calendar (was /api/admin/bookings)
//   ?view=payments → today's payments at a glance (was /api/admin/payments)
//   ?view=transfer-hours → Sarah's call-answering hours + live status
//   ?view=referrals → every referrer: credit, free reflexology, who they referred
//   ?view=codes → every gift certificate + voucher: buyer, holder, balance, uses
//   ?view=settings → studio settings: gap between appointments + blocked-off time + video call link
//   ?view=catalog → service + combo catalog for the walk-in form
//   ?view=consult-requests → after-hours video consultation requests (newest first)
//   ?view=reports → per-client history + totals for a date range
//   ?view=messages → caller messages taken by the voice agent (newest first)
// POST /api/admin/data { view:"transfer-hours", settings } → save call hours.
// POST /api/admin/data { view:"referrals", action:"create", name, email, phone }
//   → create a referral code for a walk-in client.
// POST /api/admin/data { view:"referrals", action:"delete", code }
//   → delete a referral code for good (record, ref:all entry, email/phone
//     indexes). Any credit or banked free reflexology on it is gone.
//     BACKUP FIRST (Tony Nov 19, 2026): the record is saved into the
//     deleted-items archive before it is removed — the archive rides in
//     every full backup download and weekly backup email.
// POST /api/admin/data { view:"codes", action:"delete", code }
//   → delete a gift certificate / voucher for good. BACKUP FIRST, same
//     rule as referrals — the record is archived before it is removed.
// POST /api/admin/data { view:"payments", action:"delete", paymentId }
//   → delete a pay-on-the-spot payment record for good. BACKUP FIRST,
//     same rule. Booking-linked payments are refused here — they are the
//     audit trail for money already in a booking; delete or cancel the
//     booking from the calendar instead.
// POST /api/admin/data { view:"bookings", action:"complete"|"no-show", bookingId }
//   → mark a booking's outcome (complete voids a $0 voucher; no-show restores it).
// POST /api/admin/data { view:"bookings", action:"cancel", bookingId, reason }
//   → cancel an upcoming booking: frees the slot, restores gift/voucher +
//     referral value, emails the client.
// POST /api/admin/data { view:"bookings", action:"delete", bookingId }
//   → delete a booking for good (test bookings, unneeded ones). Removes the
//     record + its day index; gift/voucher codes and referral credits are
//     left alone (a cancelled booking already restored them).
// POST /api/admin/data { view:"bookings", action:"move", bookingId, date, time, type, endTime? }
//   → move a booking to a free slot (same slot rules as a new booking);
//     endTime ("HH:MM", optional) stretches or shortens the appointment
//     instead of sliding the end with the start.
//     Regular ↔ Private Hours changes the total by $15 (balance due / overpaid).
// POST /api/admin/data { view:"bookings", action:"walk-in", ...fields, payment }
//   → Sarah books a client herself. payment: "cash" | "e-transfer" |
//     "pay-link" (Stripe checkout link) | "later" (pay at the visit).
// POST /api/admin/data { view:"bookings", action:"record-payment", bookingId, amountCents, method }
//   → record cash / e-transfer / card received against a booking.
// POST /api/admin/data { view:"bookings", action:"set-amount", bookingId, amountCents, note }
//   → change the amount owed (e.g. the exact peel price set at consultation).
// POST /api/admin/data { view:"bookings", action:"pay-link", bookingId }
//   → send a fresh card pay link for the balance due (or resend the live
//     checkout link on a pending booking).
// POST /api/admin/data { view:"bookings", action:"resend-confirmation", bookingId }
//   → send the confirmation email again.
// POST /api/admin/data { view:"bookings", action:"email-client", bookingId, subject, message }
//   → send the client a short custom note.
// POST /api/admin/data { view:"settings", action:"buffer", bufferMins }
//   → set the gap between appointments (60–120 min, default 60).
// POST /api/admin/data { view:"settings", action:"block-add", date, start, end, reason }
//   → block off part of a day (or a whole day) — stops new bookings there.
// POST /api/admin/data { view:"settings", action:"block-remove", id }
//   → remove a block.
// POST /api/admin/data { view:"settings", action:"meet-link", link }
//   → set the Google Meet link for video consultations ("" clears it).
//     Until Sarah pastes one, confirmation emails say the link is coming.
// POST /api/admin/data { view:"consult-requests", action:"accept", id, date?, time? }
//   → say yes to an after-hours video consultation request: books it
//     (unpaid, $30 flat) and emails the client a card pay link.
// POST /api/admin/data { view:"consult-requests", action:"decline", id }
//   → say no: emails the client that the time doesn't work.
// POST /api/admin/data { view:"messages", action:"read", id, read }
//   → mark a caller message read / unread.
// POST /api/admin/data { view:"messages", action:"delete", id }
//   → delete a caller message.
// GET /api/admin/data ?view=counts&since=<ISO>
//   → what is new since `since`: unread caller messages + recent
//     events (bookings, payments, messages), for the dashboard chime,
//     banner, and icon badge; also carries the push setup state and the
//     finish checks due right now (appointments an hour in, awaiting
//     Sarah's "Done" / "Not yet").
// POST /api/admin/data { view:"finish-check", action:"notify"|"done"|"snooze", bookingId }
//   → the finish check (Tony Nov 19, 2026): "notify" fires the pop-up
//     once for a due check; "done" marks the appointment finished (the
//     room is free from now, so the next slot opens an hour from this
//     minute); "snooze" asks again in 15 minutes.
// POST /api/admin/data { view:"push", action:"subscribe", subscription }
//   → store this phone's Web Push subscription (pop-up alerts on).
// POST /api/admin/data { view:"push", action:"unsubscribe", endpoint }
//   → drop a stored subscription (pop-up alerts off).
// POST /api/admin/data { view:"push", action:"test" }
//   → send a test pop-up to every subscribed phone.
// POST /api/admin/data { view:"codes", action:"delete", code }
//   → delete a gift certificate / voucher for good (record, index entry,
//     checkout-session link). The remaining balance is gone.
// Signed in only. Merged because Vercel Hobby allows 12 serverless
// functions per deployment.
const { requireAdmin, adminEmails } = require("../../lib/auth");
const { pipeline, kvGet, kvSet, kvDel } = require("../../lib/kv");
const {
  listBookingsRange, listBookingsForDate, listPayments, listGifts, deleteGift, getGift,
  giftDisplayStatus, getBooking, markBookingOutcome, saveBooking,
  cancelBooking, moveBooking, deleteBooking, buildBooking, createBookingCheckout, createPayLink,
  sendBookingConfirmation, sendWalkInConfirmation, sendHoldEmail, finalizePaidBooking,
  balanceDue, recordPayment, getPayment, deletePayment, newId, PHONE_DISPLAY, siteUrlFor,
  dueFinishChecks, notifyFinishCheck, markFinishDone, snoozeFinishCheck,
  listConsultRequests, acceptConsultRequest, declineConsultRequest, sendDueConsultReminders,
  sendDueGiftCertificates,
} = require("../../lib/bookings");
const {
  dateKey, money, SERVICES, COMBOS, QUIET_PREMIUM_CENTS,
  dedupeServicesByName,
} = require("../../lib/schedule");
const { getSettings, saveSettings, transferStatus, DAYS, DAY_NAMES } = require("../../lib/transfer");
const { listReferrals, getOrCreateReferral, getReferralByCode, deleteReferral, normalizeReferralCode, attendeeOf } = require("../../lib/referrals");
const {
  getBufferMins, setBufferMins, listBlocks, addBlock, removeBlock, studioForDate,
  getMaxBookingsPerDay, setMaxBookingsPerDay,
  getMeetLink, setMeetLink, parseClock, fmtClock, overlappingBookingsForBlock,
} = require("../../lib/studio");
const { listMessages, markMessageRead, deleteMessage } = require("../../lib/messages");
const {
  configured: pushConfigured, publicKey: pushPublicKey, detail: pushDetail, addSub, removeSub,
  listEvents, listEventsSince, badgeCount, badgeBreakdown, sendPush,
} = require("../../lib/push");
const {
  googleConfigured,
  redirectUriFor: googleRedirectUriFor,
  buildAuthUrl: googleBuildAuthUrl,
  createState: googleCreateState,
  consumeState: googleConsumeState,
  exchangeCode: googleExchangeCode,
  storeTokens: googleStoreTokens,
  getStatus: googleStatus,
  disconnect: googleDisconnect,
  getAccessToken: googleGetAccessToken,
  createMeetEvent: googleCreateMeetEvent,
  deleteMeetEvent: googleDeleteMeetEvent,
} = require("../../lib/google");
const { sendEmail } = require("../../lib/email");

function publicBooking(b) {
  return {
    id: b.id, serviceName: b.serviceName, service: b.service, format: b.format || null, date: b.date, time: b.time, type: b.type,
    // Multi-treatment + picked end (Tony Dec 9, 2026): the dashboard
    // timeline and rows need the extras and the end to show the real
    // length and the full treatment list.
    addons: b.addons || [], serviceLabel: b.serviceLabel || b.serviceName, endMin: b.endMin != null ? b.endMin : null,
    // Two people in one booking (Tony Dec 9, 2026): the people list
    // (each person: name + their treatments) — null on a one-person
    // booking, so old records read exactly as before.
    people: b.people || null,
    name: b.name, phone: b.phone, email: b.email,
    forWhom: b.forWhom || "me",
    guestName: b.guestName, guestPhone: b.guestPhone, guestEmail: b.guestEmail,
    friendMessage: b.friendMessage || null, friendNoEmail: !!b.friendNoEmail,
    status: b.status, amountCents: b.amountCents, amountPaidCents: b.amountPaidCents,
    balanceDueCents: balanceDue(b),
    payMode: b.payMode || "full", depositCents: b.depositCents != null ? b.depositCents : null,
    paymentMethod: b.paymentMethod || null, amountNote: b.amountNote || null,
    giftCode: b.giftCode, giftAppliedCents: b.giftAppliedCents, giftKind: b.giftKind || null,
    referralCode: b.referralCode || null, referralAppliedCents: b.referralAppliedCents || 0,
    freeReflexologyApplied: !!b.freeReflexologyApplied,
    referredBy: b.referredBy || null, myReferralCode: b.myReferralCode || null,
    outcomeAt: b.outcomeAt || null, cancelledAt: b.cancelledAt || null, cancelReason: b.cancelReason || null,
    checkoutUrl: b.checkoutUrl || null, paylinkId: b.paylinkId || null,
    consultCreditCode: b.consultCreditCode || null,
    consultCreditCents: b.consultCreditCents || 0,
    meetLink: b.meetLink || null,
    via: b.via || null, createdAt: b.createdAt,
  };
}

function publicPayment(p) {
  return {
    id: p.id, kind: p.kind || "pay-spot", amountCents: p.amountCents,
    clientName: p.clientName || "", email: p.email || null,
    serviceLabel: p.serviceLabel || "", method: p.method || null,
    bookingId: p.bookingId || null, note: p.note || null,
    createdAt: p.createdAt || "",
  };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ---------------- audit log + backup (Nov 18, 2026) ---------------- */

const AUDIT_MAX = 500;

// Record one admin action. Never throws — the audit log must never break
// the action it records.
async function logAudit(session, action, details) {
  try {
    const id = newId("au");
    const entry = {
      id,
      at: new Date().toISOString(),
      by: (session && session.email) || "studio",
      action,
      details: String(details || "").slice(0, 300),
    };
    await kvSet(`audit:${id}`, entry);
    const all = (await kvGet("audit:all")) || [];
    all.unshift(id);
    if (all.length > AUDIT_MAX) {
      const dropped = all.splice(AUDIT_MAX);
      for (const oldId of dropped) {
        try { await kvDel(`audit:${oldId}`); } catch { /* best-effort trim */ }
      }
    }
    await kvSet("audit:all", all);
    return entry;
  } catch (err) {
    console.error("[audit]", err.message);
    return null;
  }
}

async function listAudit(limit) {
  const ids = ((await kvGet("audit:all")) || []).slice(0, limit || 100);
  const out = [];
  for (const id of ids) {
    const e = await kvGet(`audit:${id}`);
    if (e) out.push(e);
  }
  return out;
}

// Backup-before-delete (Tony Nov 19, 2026): a payment, gift code, or
// referral is only ever deleted AFTER a backup copy of the record exists.
// archiveDeleted saves the full record into the deleted-items archive
// (key backup:deleted, newest first, capped at 200 — the archive rides
// inside every full backup download and every weekly backup email, so a
// deleted record survives in the emailed backup even after it rolls out
// of the live archive). The delete handlers below call this FIRST and
// abort the delete if the archive write throws — fail closed, never lose
// a record. Bookings and caller messages do NOT need it (Tony's rule
// names payments, gift codes, and referrals only).
const DELETED_ARCHIVE_MAX = 200;

async function archiveDeleted(session, type, record) {
  const entry = {
    type,
    record,
    deletedAt: new Date().toISOString(),
    deletedBy: (session && session.email) || "studio",
  };
  const all = (await kvGet("backup:deleted")) || [];
  all.unshift(entry);
  await kvSet("backup:deleted", all.slice(0, DELETED_ARCHIVE_MAX));
  return entry;
}

async function listDeletedArchive() {
  return (await kvGet("backup:deleted")) || [];
}

// Delete gate (Tony Nov 19, 2026): nothing — no booking, message,
// payment, gift code, or referral — can be deleted until the first
// monthly backup email has gone out. The flag is set when a monthly
// backup is sent (the 1st-of-the-month cron, or the dashboard's
// send-now button). Every delete branch below checks this first.
async function monthlyBackupActive() {
  return !!(await kvGet("backup:lastMonthly"));
}
const DELETE_BLOCKED_MSG = "Monthly backup isn't active yet — deletions are paused until the first monthly backup email goes out. Use the Backup section to send it now.";

// Every booking, found by scanning the per-day indexes — a backup must not
// miss a booking just because it is older than some window. Falls back to
// a wide date range if SCAN is unavailable.
async function listAllBookings() {
  const seen = new Set();
  const out = [];
  try {
    let cursor = "0";
    do {
      const [[next, keys]] = await pipeline([["SCAN", cursor, "MATCH", "bookings:date:*", "COUNT", "100"]]);
      cursor = String(next);
      for (const key of keys || []) {
        const ids = (await kvGet(key)) || [];
        for (const id of ids) {
          if (seen.has(id)) continue;
          seen.add(id);
          const b = await kvGet(`booking:${id}`);
          if (b) out.push(b);
        }
      }
    } while (cursor !== "0");
    return out.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));
  } catch (err) {
    console.error("[backup] SCAN failed, falling back to date range:", err.message);
    const to = new Date();
    to.setDate(to.getDate() + 60);
    return listBookingsRange("2026-01-01", to.toISOString().slice(0, 10));
  }
}

async function exportBackup() {
  const [bookings, gifts, payments, referrals, transferSettings, bufferMins, blocks, deleted, maxBookingsPerDay] = await Promise.all([
    listAllBookings(),
    listGifts(),
    listPayments(null, null),
    listReferrals(),
    getSettings(),
    getBufferMins(),
    listBlocks(),
    listDeletedArchive(),
    getMaxBookingsPerDay(),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    version: 1,
    counts: {
      bookings: bookings.length,
      gifts: gifts.length,
      payments: payments.length,
      referrals: referrals.length,
      deleted: deleted.length,
    },
    bookings,
    gifts,
    payments,
    referrals,
    deleted,
    settings: { transfer: transferSettings, bufferMins, blocks, maxBookingsPerDay },
  };
}

// ---------- human-readable backup email (Tony Dec 7, 2026) ----------
// The backup email used to be a counts paragraph plus the whole backup as
// raw JSON — a human could not read it. The body is now plain language,
// one section per kind of record, and the raw JSON is kept at the bottom
// only as the restore copy. exportBackup, the cron, the subject, the
// recipients and the backup:lastWeekly / backup:lastMonthly flags are
// untouched. Every formatter below reads real record fields only and
// falls back to plain words (never "undefined" / "NaN") when one is missing.

function escHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// "2026-12-12" (or an ISO datetime) -> "Saturday, December 12, 2026".
// Parsed as a plain calendar date so no timezone can shift it a day.
function fmtDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  if (!m) return value ? String(value) : "no date";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat("en-CA", {
    weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  }).format(d);
}

// "09:00" (24-hour) -> "9:00 AM".
function fmt24(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ""));
  if (!m) return String(hhmm || "");
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
}

function cents(n) { return money(Math.round(Number(n) || 0)); }

// One record in the email: lines of plain text (first line is the headline)
// plus the same lines as HTML (headline bold).
function backupItem(lines) {
  const clean = lines.map((l) => String(l == null ? "" : l)).filter((l) => l !== "");
  return {
    text: clean.join("\n"),
    html: clean.map((l, i) => (i === 0 ? `<strong>${escHtml(l)}</strong>` : escHtml(l))).join("<br>"),
  };
}

const BOOKING_STATUS_WORDS = {
  pending: "waiting for payment",
  unpaid: "booked, not paid yet",
  paid: "paid in full",
  "deposit-paid": "deposit paid, balance due at the visit",
  consultation: "consultation",
  cancelled: "cancelled",
  completed: "done",
  "no-show": "didn't show up",
};

function bookingStatusWords(b) {
  return BOOKING_STATUS_WORDS[b.status] || (b.status ? String(b.status) : "no status");
}

function bookingItem(b) {
  // A friend booking is for the guest; the booker is named separately.
  const who = b.forWhom === "friend" && b.guestName
    ? { name: b.guestName, phone: b.guestPhone, email: b.guestEmail }
    : { name: b.name, phone: b.phone, email: b.email };
  const when = `${fmtDay(b.date)} at ${b.time || "no time"}`;
  const service = b.serviceLabel || b.serviceName || b.service || "treatment";
  const hours = b.type === "after" ? " (Private Hours)" : "";
  const total = Number(b.amountCents) || 0;
  const paid = Number(b.amountPaidCents) || 0;
  const owed = Math.max(0, total - paid);
  const payBits = [`Total ${cents(total)}`, `Paid ${cents(paid)}`];
  if (owed > 0) payBits.push(`Still owed ${cents(owed)}`);
  if (b.payMode === "deposit" && owed > 0 && b.status !== "deposit-paid") payBits.push("deposit now, balance at the visit");
  else if (b.payMode === "studio") payBits.push("pay at the studio");
  const whoLine = [who.name || "no name", who.phone || "", who.email || ""].filter(Boolean).join(" · ");
  const extras = [];
  if (b.forWhom === "friend" && b.name) extras.push(`Booked by ${b.name}.`);
  if (b.giftCode && b.giftAppliedCents) extras.push(`${cents(b.giftAppliedCents)} came from gift code ${b.giftCode}.`);
  if (b.referralCode && b.referralAppliedCents) extras.push(`${cents(b.referralAppliedCents)} came from referral credit.`);
  if (b.freeReflexologyApplied) extras.push("Free reflexology add-on used.");
  const lines = [
    `${when} — ${service}${hours}`,
    `  ${whoLine}`,
    `  ${payBits.join(" · ")} · ${bookingStatusWords(b)}`,
  ];
  if (extras.length) lines.push(`  ${extras.join(" ")}`);
  return backupItem(lines);
}

function giftKindWords(g) {
  if (g.kind === "voucher") return g.voucherLabel ? `Treatment voucher — ${g.voucherLabel}` : "Treatment voucher";
  if (g.kind === "consult-credit") return "Consultation credit ($30 toward any treatment)";
  return "Gift certificate";
}

function giftItem(g) {
  const what = giftKindWords(g);
  const holder = g.holderName || g.recipientName || g.buyerName || "no name";
  const buyer = g.buyerName && g.buyerName !== holder ? ` (bought by ${g.buyerName})` : "";
  const lines = [
    `Code ${g.code || "no code"} — ${what}`,
    `  ${holder}${buyer} · Balance ${cents(g.balanceCents)} of ${cents(g.originalCents)} · ${giftDisplayStatus(g)}`,
  ];
  if (g.uses && g.uses.length) {
    const uses = g.uses.map((u) => `${fmtDay(u.date)} — ${cents(u.amountCents)}${u.usedBy ? `, used by ${u.usedBy}` : ""}`).join("; ");
    lines.push(`  Used: ${uses}`);
  }
  if (g.suggestedUseBy) lines.push(`  Suggested use by ${fmtDay(g.suggestedUseBy)}.`);
  return backupItem(lines);
}

function paymentItem(p) {
  const kind = p.kind === "pay-spot" ? "Pay on the spot" : p.kind === "booking" ? "Booking payment" : (p.kind ? `Payment (${p.kind})` : "Payment");
  const method = p.method ? ({ card: "by card", cash: "in cash", "e-transfer": "by e-transfer" }[p.method] || `by ${p.method}`) : "";
  const lines = [
    `${fmtDay(p.createdAt)} — ${cents(p.amountCents)}${method ? ` ${method}` : ""}`,
    `  ${p.clientName || "no name"} · ${p.serviceLabel || "In2Skin visit"} · ${kind}`,
  ];
  if (p.note) lines.push(`  Note: ${p.note}`);
  return backupItem(lines);
}

function referralItem(r) {
  const earned = Number(r.creditCents) || 0;
  const used = Number(r.creditUsedCents) || 0;
  const available = Math.max(0, earned - used);
  const referred = r.referred || [];
  const paidRefs = referred.filter((x) => x.paid).length;
  const lines = [
    `${r.name || "no name"} — code ${r.code || "no code"}`,
    `  Credit available ${cents(available)} (${cents(earned)} earned, ${cents(used)} used) · Free reflexology banked: ${Number(r.freeReflexology) || 0} · Friends referred: ${referred.length}, ${paidRefs} paid in full`,
  ];
  if (referred.length) {
    const names = referred.map((x) => `${x.name || "a friend"} (${fmtDay(x.date)}${x.paid ? ", paid" : ", not paid yet"})`).join("; ");
    lines.push(`  Referred: ${names}`);
  }
  return backupItem(lines);
}

function deletedSummary(entry) {
  const rec = entry.record || {};
  switch (entry.type) {
    case "booking": return `${rec.serviceName || rec.serviceLabel || "Booking"} — ${rec.name || "no name"}, ${fmtDay(rec.date)}${rec.time ? ` at ${rec.time}` : ""}`;
    case "gift": return `Gift code ${rec.code || "no code"} (${giftKindWords(rec)}) — ${rec.holderName || rec.recipientName || rec.buyerName || "no name"}`;
    case "payment": return `${cents(rec.amountCents)} payment from ${rec.clientName || "no name"}${rec.serviceLabel ? ` (${rec.serviceLabel})` : ""}`;
    case "referral": return `Referral code ${rec.code || "no code"} — ${rec.name || "no name"}`;
    case "message": return `Caller message from ${rec.name || rec.caller || "unknown"}`;
    default: return `${entry.type || "item"}${rec.id || rec.code ? ` ${rec.id || rec.code}` : ""}`.trim();
  }
}

function deletedItem(entry) {
  return backupItem([
    deletedSummary(entry),
    `  Deleted ${fmtDay(entry.deletedAt)} by ${entry.deletedBy || "studio"}.`,
  ]);
}

function settingsItem(backup) {
  const s = backup.settings || {};
  const lines = [`Gap between appointments: ${s.bufferMins != null ? `${s.bufferMins} minutes` : "not set"}.`];
  lines.push(`Bookings per day: ${s.maxBookingsPerDay != null ? s.maxBookingsPerDay : "4 (default)"} — a day with that many bookings is full.`);
  const blocks = s.blocks || [];
  if (!blocks.length) lines.push("  Blocked-off time: none.");
  else {
    lines.push("  Blocked-off time:");
    for (const b of blocks) lines.push(`    ${fmtDay(b.date)}, ${fmtClock(b.startMin)}–${fmtClock(b.endMin)}${b.reason ? ` — ${b.reason}` : ""}`);
  }
  const t = s.transfer || {};
  const week = t.week || {};
  lines.push(`  Call answering: ${t.agentMode === "direct" ? "calls go straight to the studio" : "the AI assistant answers the phone"}.`);
  for (const d of DAYS) {
    const row = week[d] || {};
    lines.push(`    ${DAY_NAMES[d]}: ${row.on ? `${fmt24(row.start)}–${fmt24(row.end)}` : "off"}`);
  }
  if (t.pausedUntil) lines.push(`Phone answering paused until ${fmtDay(t.pausedUntil)}.`);
  return backupItem(lines);
}

// One section of the readable email: a heading plus numbered records
// (or a plain "none" line when the list is empty).
function backupSection(title, items, emptyText) {
  const bodyText = items.length
    ? items.map((it, i) => `${i + 1}. ${it.text}`).join("\n\n")
    : emptyText;
  const bodyHtml = items.length
    ? `<ol style="margin:0;padding-left:20px;">${items.map((it) => `<li style="margin-bottom:10px;">${it.html}</li>`).join("")}</ol>`
    : `<p>${escHtml(emptyText)}</p>`;
  return {
    text: `${title}\n${bodyText}`,
    html: `<h2 style="font-family:Georgia,serif;color:#2F4A2C;">${escHtml(title)}</h2>${bodyHtml}`,
  };
}

// The readable body of the backup email, in both plain text and HTML.
// Same content in both — the text version is what matters most for a
// quick read, so it is written first and the HTML mirrors it.
function backupEmailBody(backup, label) {
  const c = backup.counts || {};
  const summaryText = `In2Skin ${label} backup — exported ${fmtDay(backup.exportedAt)}.\n\n`
    + `Bookings: ${c.bookings || 0} · Gift codes: ${c.gifts || 0} · Payments: ${c.payments || 0} · Referrals: ${c.referrals || 0} · Deleted items backed up: ${c.deleted || 0}.\n\n`
    + `Everything below is listed in plain language so you can read it without opening a file. The full backup data is at the bottom, for restore — save this email somewhere safe. You can also download the same backup any time from the admin dashboard (Backup section).`;
  const summaryHtml = `<p>In2Skin ${label} backup — exported ${fmtDay(backup.exportedAt)}.</p>`
    + `<p>Bookings: <strong>${c.bookings || 0}</strong> · Gift codes: <strong>${c.gifts || 0}</strong> · Payments: <strong>${c.payments || 0}</strong> · Referrals: <strong>${c.referrals || 0}</strong> · Deleted items backed up: <strong>${c.deleted || 0}</strong>.</p>`
    + `<p>Everything below is listed in plain language so you can read it without opening a file. The full backup data is at the bottom, for restore — save this email somewhere safe. You can also download the same backup any time from the admin dashboard (Backup section).</p>`;
  const sections = [
    backupSection("Bookings", (backup.bookings || []).map(bookingItem), "No bookings."),
    backupSection("Gift codes", (backup.gifts || []).map(giftItem), "No gift codes."),
    backupSection("Payments", (backup.payments || []).map(paymentItem), "No payments."),
    backupSection("Referrals", (backup.referrals || []).map(referralItem), "No referrals."),
    backupSection("Deleted items (backed up)", (backup.deleted || []).map(deletedItem), "Nothing deleted."),
    backupSection("Settings", [settingsItem(backup)], "No settings saved."),
  ];
  return {
    text: [summaryText, ...sections.map((s) => s.text)].join("\n\n"),
    html: [summaryHtml, ...sections.map((s) => s.html)].join("\n"),
  };
}

async function sendBackupEmail(backup, period) {
  const to = adminEmails();
  if (!to.length) return false;
  const label = period === "monthly" ? "monthly" : "weekly";
  const body = backupEmailBody(backup, label);
  const json = JSON.stringify(backup, null, 2);
  return sendEmail({
    to,
    subject: `In2Skin ${label} backup — ${backup.counts.bookings} bookings, ${backup.counts.gifts} gift codes (${backup.exportedAt.slice(0, 10)})`,
    html: body.html
      + `<hr><h2 style="font-family:Georgia,serif;color:#2F4A2C;">Full backup data (for restore — save this)</h2>`
      + `<p>The complete backup is below, exactly as the system stores it. Keep this email — or copy the block below into a file — so the studio can be restored from it if ever needed.</p>`
      + `<pre style="font-size:11px; white-space:pre-wrap; word-break:break-all;">${escHtml(json)}</pre>`,
    text: body.text
      + `\n\n----\nFULL BACKUP DATA (for restore — save this)\nThe complete backup is below, exactly as the system stores it. Keep this email so the studio can be restored from it if ever needed.\n\n${json}`,
  });
}

const UPCOMING = ["pending", "unpaid", "paid", "deposit-paid", "consultation"];

module.exports = async (req, res) => {
  // Weekly + monthly backups, fired by the Vercel crons (vercel.json) — a
  // cron call carries no admin cookie, so it authenticates with the
  // CRON_SECRET env var, which Vercel sends as a Bearer token. Fail
  // CLOSED: without the secret set, or with the wrong token, nothing is
  // sent and nothing leaks. period=monthly runs on the 1st of the month
  // (Tony Nov 19, 2026); anything else is the weekly Monday run. A
  // successful send records backup:lastWeekly / backup:lastMonthly — the
  // monthly flag is the delete gate: nothing can be deleted until the
  // first monthly backup email has gone out (Tony Nov 19, 2026).
  if (req.method === "GET" && (req.query || {}).view === "backup" && (req.query || {}).cron === "1") {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: "CRON_SECRET is not set." });
    if (String(req.headers.authorization || "") !== `Bearer ${secret}`) {
      return res.status(401).json({ error: "Not authorized." });
    }
    try {
      const period = (req.query || {}).period === "monthly" ? "monthly" : "weekly";
      const backup = await exportBackup();
      const emailed = await sendBackupEmail(backup, period);
      if (emailed) await kvSet(period === "monthly" ? "backup:lastMonthly" : "backup:lastWeekly", backup.exportedAt);
      return res.status(200).json({ ok: true, emailed, period, counts: backup.counts, exportedAt: backup.exportedAt });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  }
  // Google OAuth callback — GET /api/google-callback (rewritten here by
  // vercel.json). Runs BEFORE requireAdmin: Google redirects the browser
  // here after Sarah taps Allow, and the admin cookie may not be present
  // in that navigation. The `state` token (single-use, 15 minutes,
  // stored in KV when the connect was started) is the authentication —
  // a request without a live state token is bounced to the dashboard
  // with ?google=error. Never renders the tokens; on success it stores
  // the refresh token in KV and sends the browser back to the dashboard.
  if (req.method === "GET" && (req.query || {}).view === "google-callback") {
    const q = req.query || {};
    const dash = (flag) => `/admin/dashboard.html?google=${flag}#sec-settings`;
    try {
      if (q.error) return res.redirect(302, dash("denied"));
      const state = String(q.state || "");
      const code = String(q.code || "");
      if (!state || !code) return res.redirect(302, dash("error"));
      if (!(await googleConsumeState(state))) return res.redirect(302, dash("error"));
      const tokens = await googleExchangeCode({ code, redirectUri: googleRedirectUriFor(req) });
      await googleStoreTokens(tokens);
      await logAudit(null, "google.connect", "Google account connected — video consults get a fresh Meet link each");
      return res.redirect(302, dash("connected"));
    } catch (err) {
      return res.redirect(302, dash("error"));
    }
  }
  const session = await requireAdmin(req, res);
  if (!session) return;
  try {
    if (req.method === "POST") {
      const b = req.body || {};
      // Send the monthly backup email now (Tony Nov 19, 2026) — activates
      // the monthly backup, which opens deletions (see the delete gate).
      if (b.view === "backup" && b.action === "send-monthly") {
        const backup = await exportBackup();
        const emailed = await sendBackupEmail(backup, "monthly");
        if (emailed) {
          await kvSet("backup:lastMonthly", backup.exportedAt);
          await logAudit(session, "backup.send-monthly", `monthly backup email sent (${backup.exportedAt.slice(0, 10)}) — deletions are open now`);
        }
        return res.status(200).json({ ok: true, emailed, exportedAt: backup.exportedAt });
      }
      if (b.view === "transfer-hours" && b.settings) {
        const settings = await saveSettings(b.settings);
        await logAudit(session, "settings.transfer-hours", "call hours saved");
        return res.status(200).json({ settings, status: transferStatus(settings) });
      }
      if (b.view === "referrals" && b.action === "create") {
        if (!b.name || !String(b.name).trim() || !b.email || !b.phone) {
          return res.status(400).json({ error: "Add the client's name, email and phone." });
        }
        const referral = await getOrCreateReferral({
          name: String(b.name).trim(), email: String(b.email).trim(), phone: String(b.phone).trim(),
        });
        await logAudit(session, "referrals.create", `code ${referral.code} for ${String(b.name).trim()}`);
        return res.status(200).json({ referral });
      }
      if (b.view === "referrals" && b.action === "delete") {
        if (!(await monthlyBackupActive())) return res.status(503).json({ error: DELETE_BLOCKED_MSG });
        const ref = await getReferralByCode(b.code);
        if (!ref) return res.status(404).json({ error: "That referral code is already gone." });
        // Backup first (Tony Nov 19, 2026) — the archive write must succeed
        // before anything is deleted; a throw here aborts the delete.
        await archiveDeleted(session, "referral", ref);
        const ok = await deleteReferral(b.code);
        if (!ok) return res.status(404).json({ error: "That referral code is already gone." });
        await logAudit(session, "referrals.delete", `code ${normalizeReferralCode(b.code)} deleted (backed up first)`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "settings" && b.action === "buffer") {
        const bufferMins = await setBufferMins(b.bufferMins);
        await logAudit(session, "settings.buffer", `gap between appointments set to ${bufferMins} minutes`);
        return res.status(200).json({ bufferMins });
      }
      // Bookings per day (Tony Dec 9, 2026): four to start, changeable
      // in Settings — the same number the calendar marks a day "full"
      // with and the server enforces on every booking path.
      if (b.view === "settings" && b.action === "max-bookings") {
        const maxBookingsPerDay = await setMaxBookingsPerDay(b.maxBookingsPerDay);
        await logAudit(session, "settings.max-bookings", `bookings per day set to ${maxBookingsPerDay}`);
        return res.status(200).json({ maxBookingsPerDay });
      }
      if (b.view === "settings" && b.action === "block-add") {
        // Conflict rule (Tony Dec 9, 2026): a time with a booking in it
        // cannot be blocked off. Refuse BEFORE saving and name the
        // bookings, so the studio cancels the appointment first, then
        // blocks the time. A window with no booking in it saves exactly
        // as before. (Invalid times still fall through to addBlock,
        // which throws its usual error.)
        const blockStartMin = parseClock(b.start);
        const blockEndMin = parseClock(b.end);
        const dayBookings = await listBookingsForDate(b.date);
        const overlapping = overlappingBookingsForBlock(dayBookings, blockStartMin, blockEndMin);
        if (overlapping.length) {
          const who = overlapping.map((x) => ({
            id: x.id,
            name: x.guestName || x.name || "Client",
            service: x.serviceName || x.service,
            time: x.time,
            date: x.date,
          }));
          return res.status(409).json({
            error: "There's already a booking in that time — cancel it first, then block the time off.",
            overlapping: who,
          });
        }
        const block = await addBlock({ date: b.date, start: b.start, end: b.end, reason: b.reason });
        await logAudit(session, "settings.block-add", `${block.date} ${block.startLabel || ""}–${block.endLabel || ""}${block.reason ? " — " + block.reason : ""}`);
        return res.status(200).json({ block, overlapping: [] });
      }
      if (b.view === "settings" && b.action === "block-remove") {
        const removed = await removeBlock(b.id);
        if (!removed) return res.status(404).json({ error: "That block is already gone." });
        await logAudit(session, "settings.block-remove", `block ${b.id}`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "settings" && b.action === "meet-link") {
        const link = await setMeetLink(b.link || "");
        await logAudit(session, "settings.meet-link", link ? "video call link saved" : "video call link cleared");
        return res.status(200).json({ meetLink: link });
      }
      // Google connect (Tony Nov 20, 2026): start the one-time sign-in —
      // returns the Google authorization URL, and the dashboard sends
      // Sarah's browser there. The callback (above) finishes it.
      if (b.view === "google-connect" && b.action === "start") {
        if (!googleConfigured()) {
          return res.status(503).json({ error: "Google sign-in isn't set up yet — the studio keys are missing. Ask Cooper to finish the setup, then try again." });
        }
        const redirectUri = googleRedirectUriFor(req);
        const state = await googleCreateState();
        const authUrl = googleBuildAuthUrl({ redirectUri, state });
        await logAudit(session, "google.connect-start", "Google connect started — waiting for the studio to tap Allow on Google's screen");
        return res.status(200).json({ authUrl, redirectUri });
      }
      // Google disconnect: revoke the tokens at Google (best-effort) and
      // forget them here. Video consults go back to needing a Meet link
      // pasted in until Google is connected again.
      if (b.view === "google-connect" && b.action === "disconnect") {
        await googleDisconnect();
        await logAudit(session, "google.disconnect", "Google account disconnected — video consults need a Meet link pasted in again");
        return res.status(200).json({ connected: false });
      }
      // Proof test (Tony Nov 20, 2026 — "Can we do an example so we know
      // that it's working?"): mint ONE real Meet event on the connected
      // Google account, right now, through the same createMeetEvent the
      // booking flow uses — then delete it immediately with
      // meet-test-delete. Admin-only, fixed test values, no attendees, no
      // client data, no emails. The event is 20 minutes starting a few
      // minutes in the future. If Google isn't connected, this answers
      // 409 "not connected" instead of minting anything.
      if (b.view === "google-connect" && b.action === "meet-test") {
        const status = await googleStatus();
        if (!status.connected) {
          return res.status(409).json({ error: "Google is not connected — connect the studio's Google account first, then run the test again." });
        }
        try {
          const accessToken = await googleGetAccessToken();
          const start = new Date(Date.now() + 5 * 60 * 1000);
          const end = new Date(start.getTime() + 20 * 60 * 1000);
          const created = await googleCreateMeetEvent({
            accessToken,
            summary: "TEST — In2Skin Meet check — DELETE",
            description: "Connection proof test — delete this event right after checking the link.",
            startISO: start.toISOString(),
            endISO: end.toISOString(),
            attendeeEmail: "",
          });
          if (!created.meetLink || !created.eventId) {
            return res.status(502).json({ error: "Google answered without a Meet link — the connection may need to be re-done." });
          }
          await logAudit(session, "google.meet-test", `Meet proof test — event ${created.eventId} created, delete it right after checking the link`);
          return res.status(200).json({ ok: true, meetLink: created.meetLink, eventId: created.eventId, htmlLink: created.htmlLink || null });
        } catch (err) {
          return res.status(err.status || 500).json({ error: err.message });
        }
      }
      // Delete the proof-test event minted by meet-test. Same admin-only
      // gate; the event id comes from the meet-test answer. An event
      // that is already gone counts as deleted.
      if (b.view === "google-connect" && b.action === "meet-test-delete") {
        const eventId = String(b.eventId || "").trim();
        if (!eventId) return res.status(400).json({ error: "Missing event id — run meet-test first." });
        try {
          const accessToken = await googleGetAccessToken();
          await googleDeleteMeetEvent({ accessToken, eventId });
          await logAudit(session, "google.meet-test-delete", `Meet proof test — event ${eventId} deleted`);
          return res.status(200).json({ ok: true, deleted: true, eventId });
        } catch (err) {
          return res.status(err.status || 500).json({ error: err.message });
        }
      }
      if (b.view === "consult-requests" && (b.action === "accept" || b.action === "decline")) {
        try {
          if (b.action === "decline") {
            const request = await declineConsultRequest(b.id);
            await logAudit(session, "consult-requests.decline", `video consultation request ${request.id} declined — ${request.date} ${request.time}`);
            return res.status(200).json({ ok: true, request });
          }
          const out = await acceptConsultRequest(b.id, {
            date: b.date || undefined, time: b.time || undefined,
          });
          await logAudit(session, "consult-requests.accept", `video consultation request ${out.request.id} accepted — ${out.booking.date} ${out.booking.time} · $30 pay link sent`);
          return res.status(200).json({ ok: true, request: out.request, booking: publicBooking(out.booking), payUrl: out.payUrl });
        } catch (err) {
          return res.status(err.status || 500).json({ error: err.message });
        }
      }
      if (b.view === "messages" && b.action === "read") {
        const ok = await markMessageRead(b.id, b.read !== false);
        if (!ok) return res.status(404).json({ error: "Message not found." });
        await logAudit(session, "messages.read", `message ${b.id} marked ${b.read !== false ? "read" : "unread"}`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "messages" && b.action === "delete") {
        if (!(await monthlyBackupActive())) return res.status(503).json({ error: DELETE_BLOCKED_MSG });
        const ok = await deleteMessage(b.id);
        if (!ok) return res.status(404).json({ error: "Message not found." });
        await logAudit(session, "messages.delete", `message ${b.id} deleted`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "push" && b.action === "subscribe") {
        if (!pushConfigured()) return res.status(503).json({ error: "Pop-up alerts are not set up yet — the studio keys are missing." });
        const sub = b.subscription || {};
        if (!sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
          return res.status(400).json({ error: "That subscription looks incomplete — try again from the dashboard." });
        }
        const ok = await addSub(sub);
        if (!ok) return res.status(400).json({ error: "That subscription could not be saved." });
        await logAudit(session, "push.subscribe", "pop-up alerts turned on for this device");
        return res.status(200).json({ ok: true });
      }
      if (b.view === "push" && b.action === "unsubscribe") {
        await removeSub(String(b.endpoint || ""));
        await logAudit(session, "push.unsubscribe", "pop-up alerts turned off for this device");
        return res.status(200).json({ ok: true });
      }
      if (b.view === "push" && b.action === "test") {
        if (!pushConfigured()) return res.status(503).json({ error: "Pop-up alerts are not set up yet — the studio keys are missing." });
        const out = await sendPush({
          title: "In2Skin — test pop-up",
          body: "Pop-ups are working. New bookings, payments, and caller messages will land here.",
          badge: await badgeCount(),
          url: "/admin/dashboard.html",
        });
        await logAudit(session, "push.test", `test pop-up sent to ${out.sent} device(s)`);
        return res.status(200).json({ ok: true, sent: out.sent });
      }
      if (b.view === "finish-check" && ["notify", "done", "snooze"].includes(b.action)) {
        const id = String(b.bookingId || "");
        if (!id) return res.status(400).json({ error: "Missing booking." });
        if (b.action === "notify") {
          const booking = await notifyFinishCheck(id);
          if (!booking) return res.status(200).json({ ok: true, notified: false });
          await logAudit(session, "finish-check.notify", `finish check pop-up sent — ${booking.serviceName} ${booking.date} ${booking.time}`);
          return res.status(200).json({ ok: true, notified: true });
        }
        if (b.action === "done") {
          const booking = await markFinishDone(id);
          if (!booking) return res.status(404).json({ error: "That appointment is already marked done, or it is gone." });
          await logAudit(session, "finish-check.done", `${booking.serviceName} — ${booking.date} ${booking.time} finished, room free`);
          return res.status(200).json({ ok: true, booking: publicBooking(booking) });
        }
        const booking = await snoozeFinishCheck(id);
        if (!booking) return res.status(404).json({ error: "That appointment is gone." });
        await logAudit(session, "finish-check.snooze", `${booking.serviceName} — ${booking.date} ${booking.time} not done yet, asking again in 15 minutes`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "codes" && b.action === "delete") {
        if (!(await monthlyBackupActive())) return res.status(503).json({ error: DELETE_BLOCKED_MSG });
        const gift = await getGift(b.code);
        if (!gift) return res.status(404).json({ error: "That code is already gone." });
        // Backup first (Tony Nov 19, 2026) — the archive write must succeed
        // before anything is deleted; a throw here aborts the delete.
        await archiveDeleted(session, "gift", gift);
        const ok = await deleteGift(b.code);
        if (!ok) return res.status(404).json({ error: "That code is already gone." });
        await logAudit(session, "codes.delete", `gift code ${b.code} deleted (backed up first)`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "payments" && b.action === "delete" && b.paymentId) {
        if (!(await monthlyBackupActive())) return res.status(503).json({ error: DELETE_BLOCKED_MSG });
        const payment = await getPayment(b.paymentId);
        if (!payment) return res.status(404).json({ error: "That payment is already gone." });
        if (payment.bookingId) {
          return res.status(400).json({ error: "That payment belongs to a booking — delete or cancel the booking from the calendar instead." });
        }
        // Backup first (Tony Nov 19, 2026) — the archive write must succeed
        // before anything is deleted; a throw here aborts the delete.
        await archiveDeleted(session, "payment", payment);
        const ok = await deletePayment(b.paymentId);
        if (!ok) return res.status(404).json({ error: "That payment is already gone." });
        await logAudit(session, "payments.delete", `payment ${money(payment.amountCents)} — ${payment.clientName || ""} deleted (backed up first)`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "bookings" && b.action === "walk-in") {
        const payment = ["cash", "e-transfer", "pay-link", "later", "no-charge"].includes(b.payment) ? b.payment : "later";
        const { bufferMins, blocks, maxBookingsPerDay } = await studioForDate(b.date);
        // Where the walk-in was booked (Nov 20, 2026): the checkout
        // success URL and every later email link back to this origin.
        b.origin = siteUrlFor(req);
        const booking = await buildBooking(b, { bufferMins, blocks, maxBookingsPerDay, allowToday: true, allowAddonMain: true, via: "admin", overrideGap: b.overrideGap === true });
        // No charge (Tony Nov 19, 2026 — Tony's free test consultation,
        // and any on-the-house booking Sarah decides): nothing is owed,
        // no code is consumed, no payment step. Not a coupon — just a
        // walk-in payment choice, like cash. The $0 branch below
        // confirms it straight away.
        if (payment === "no-charge") {
          booking.amountCents = 0;
          booking.amountPaidCents = 0;
          booking.giftCode = null;
          booking.giftAppliedCents = 0;
          booking.giftKind = null;
          booking.referralCode = null;
          booking.referralAppliedCents = 0;
          booking.firstVisitDiscountCents = 0;
        }
        // $0 (consultation, or fully covered by a code): confirmed straight away.
        if (booking.amountCents === 0) {
          booking.status = booking.servicePriceLabel === "Custom" ? "consultation" : "paid";
          booking.amountPaidCents = 0;
          await saveBooking(booking);
          await finalizePaidBooking(booking);
          await logAudit(session, "bookings.walk-in", `${booking.serviceName} — ${booking.date} ${booking.time} · no payment due`);
          return res.status(200).json({ booking: publicBooking(booking), paid: true });
        }
        if (payment === "cash" || payment === "e-transfer") {
          booking.status = "paid";
          booking.amountPaidCents = booking.amountCents;
          booking.paymentMethod = payment;
          await saveBooking(booking);
          await recordPayment({
            id: newId("pay"), kind: "booking", bookingId: booking.id,
            amountCents: booking.amountCents, clientName: booking.name,
            email: booking.email, serviceLabel: booking.serviceName,
            method: payment, createdAt: new Date().toISOString(),
          });
          await finalizePaidBooking(booking);
          await logAudit(session, "bookings.walk-in", `${booking.serviceName} — ${booking.date} ${booking.time} · paid ${payment}`);
          return res.status(200).json({ booking: publicBooking(booking), paid: true });
        }
        if (payment === "pay-link") {
          booking.status = "pending";
          booking.paymentMethod = "card";
          await saveBooking(booking);
          const checkout = await createBookingCheckout(booking);
          booking.checkoutSessionId = checkout.id;
          booking.checkoutUrl = checkout.url;
          await saveBooking(booking);
          const emailed = await sendHoldEmail(booking, checkout.url);
          await logAudit(session, "bookings.walk-in", `${booking.serviceName} — ${booking.date} ${booking.time} · card pay link sent`);
          return res.status(200).json({ booking: publicBooking(booking), paid: false, checkoutUrl: checkout.url, emailed });
        }
        // Pay later: the appointment is real and holds the slot; the client
        // pays at the visit (cash, e-transfer, or card on their own phone).
        booking.status = "unpaid";
        booking.amountPaidCents = 0;
        await saveBooking(booking);
        const emailed = await sendWalkInConfirmation(booking);
        await logAudit(session, "bookings.walk-in", `${booking.serviceName} — ${booking.date} ${booking.time} · pay at the visit`);
        return res.status(200).json({ booking: publicBooking(booking), paid: false, emailed });
      }
      if (b.view === "bookings" && (b.action === "complete" || b.action === "no-show") && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (!["paid", "deposit-paid", "consultation", "unpaid"].includes(booking.status)) {
          return res.status(400).json({ error: "Only a paid, deposit-paid, consultation or unpaid booking can be marked complete or no-show." });
        }
        // A future visit can't be marked complete or no-show yet (Nov 23,
        // 2026): completing early would issue the $30 consultation credit
        // before the visit happened. Today itself is fine.
        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
        if (booking.date > todayStr) {
          return res.status(400).json({ error: "That appointment hasn't happened yet — mark it complete or no-show after the visit." });
        }
        const updated = await markBookingOutcome(booking, b.action);
        await logAudit(session, `bookings.${b.action}`, `${booking.serviceName} — ${booking.date} ${booking.time}`);
        return res.status(200).json({ booking: publicBooking(updated) });
      }
      if (b.view === "bookings" && b.action === "cancel" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (!UPCOMING.includes(booking.status)) {
          return res.status(400).json({ error: "Only an upcoming booking can be cancelled." });
        }
        const { booking: updated, emailed } = await cancelBooking(booking, b.reason);
        await logAudit(session, "bookings.cancel", `${booking.serviceName} — ${booking.date} ${booking.time}${b.reason ? " — " + String(b.reason).slice(0, 100) : ""}`);
        return res.status(200).json({ booking: publicBooking(updated), emailed });
      }
      if (b.view === "bookings" && b.action === "delete" && b.bookingId) {
        if (!(await monthlyBackupActive())) return res.status(503).json({ error: DELETE_BLOCKED_MSG });
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        await deleteBooking(booking.id);
        await logAudit(session, "bookings.delete", `${booking.serviceName} — ${booking.date} ${booking.time} · ${booking.guestName || booking.name || ""} (${booking.status})`);
        return res.status(200).json({ ok: true });
      }
      if (b.view === "bookings" && b.action === "move" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (!UPCOMING.includes(booking.status)) {
          return res.status(400).json({ error: "Only an upcoming booking can be moved." });
        }
        const { bufferMins, blocks, maxBookingsPerDay } = await studioForDate(b.date);
        const oldWhen = booking.date + " " + booking.time;
        const { booking: updated, emailed } = await moveBooking(booking, {
          date: b.date, time: b.time, type: b.type, bufferMins, blocks, maxBookingsPerDay, endTime: b.endTime,
        });
        await logAudit(session, "bookings.move", `${booking.serviceName} — ${oldWhen} → ${updated.date} ${updated.time}`);
        return res.status(200).json({ booking: publicBooking(updated), emailed });
      }
      if (b.view === "bookings" && b.action === "record-payment" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (booking.status === "pending") {
          return res.status(400).json({ error: "This booking still has a card payment link out — wait for it to be paid, or cancel it and book again." });
        }
        if (!["unpaid", "paid", "deposit-paid", "consultation"].includes(booking.status)) {
          return res.status(400).json({ error: "Payments can only be recorded on an upcoming or paid booking." });
        }
        const amountCents = Math.round(Number(b.amountCents));
        if (!Number.isInteger(amountCents) || amountCents <= 0) {
          return res.status(400).json({ error: "Enter the amount received — $1 or more." });
        }
        const method = ["cash", "e-transfer", "card"].includes(b.method) ? b.method : "cash";
        booking.amountPaidCents = (booking.amountPaidCents || 0) + amountCents;
        booking.paymentMethod = method;
        await recordPayment({
          id: newId("pay"), kind: "booking", bookingId: booking.id,
          amountCents, clientName: booking.name, email: booking.email,
          serviceLabel: booking.serviceName, method,
          note: String(b.note || "").slice(0, 200),
          createdAt: new Date().toISOString(),
        });
        let finalized = false;
        if ((booking.status === "unpaid" || booking.status === "deposit-paid") && booking.amountPaidCents >= (booking.amountCents || 0)) {
          booking.status = "paid";
          await finalizePaidBooking(booking);
          finalized = true;
        } else {
          await saveBooking(booking);
        }
        await logAudit(session, "bookings.record-payment", `${money(amountCents)} ${method} — ${booking.serviceName} ${booking.date} ${booking.time}`);
        return res.status(200).json({ booking: publicBooking(booking), paid: booking.status === "paid", finalized });
      }
      if (b.view === "bookings" && b.action === "set-amount" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (booking.status === "pending") {
          return res.status(400).json({ error: `This booking still has a card payment link out for ${money(booking.amountCents)} — cancel it and book again, or record the difference after they pay.` });
        }
        if (!["unpaid", "paid", "deposit-paid", "consultation"].includes(booking.status)) {
          return res.status(400).json({ error: "The amount can only be changed on an upcoming or paid booking." });
        }
        const amountCents = Math.round(Number(b.amountCents));
        if (!Number.isInteger(amountCents) || amountCents < 0) {
          return res.status(400).json({ error: "Enter the new amount owed — $0 or more." });
        }
        booking.amountCents = amountCents;
        if (b.note) booking.amountNote = String(b.note).slice(0, 200);
        booking.amountSetAt = new Date().toISOString();
        await saveBooking(booking);
        await logAudit(session, "bookings.set-amount", `${booking.serviceName} — ${booking.date} ${booking.time} · amount now ${money(amountCents)}${b.note ? " — " + String(b.note).slice(0, 100) : ""}`);
        return res.status(200).json({ booking: publicBooking(booking) });
      }
      if (b.view === "bookings" && b.action === "pay-link" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        if (["cancelled", "completed", "no-show"].includes(booking.status)) {
          return res.status(400).json({ error: "This booking is closed — a payment link can't be sent for it." });
        }
        if (booking.status === "pending" && booking.checkoutUrl) {
          // Resend means the client gets a fresh email (Nov 23, 2026):
          // the old code returned the link to Sarah and told her it was
          // sent, but the client got nothing.
          const who = attendeeOf(booking);
          const to = who.email || booking.email;
          const due = balanceDue(booking);
          let emailed = false;
          if (to) {
            const first = String(who.name || booking.name || "").split(" ")[0] || "there";
            await sendEmail({
              to,
              subject: `Your In2Skin payment link — ${money(due)}`,
              html: `<h2 style="font-family:Georgia,serif;color:#2F4A2C;">Your In2Skin payment link</h2><p>Hi ${first},</p><p>Here is your secure payment link for <strong>${booking.serviceName}</strong> — <strong>${money(due)}</strong>:</p><p><a href="${booking.checkoutUrl}">${booking.checkoutUrl}</a></p><p>Pay by Visa, Mastercard, Amex or Apple Pay on your own phone. The charge shows as <strong>IN2SKIN</strong> on your card statement, and your receipt arrives the moment you pay.</p><p>— In2Skin, Bolton</p>`,
            });
            emailed = true;
          }
          await logAudit(session, "bookings.pay-link", `${booking.serviceName} — ${booking.date} ${booking.time} · card link resent${emailed ? " by email" : ""}`);
          return res.status(200).json({ url: booking.checkoutUrl, resent: true, emailed });
        }
        const due = balanceDue(booking);
        if (due <= 0) return res.status(400).json({ error: "Nothing is owed on this booking." });
        const who = attendeeOf(booking);
        const out = await createPayLink({
          amountCents: due, clientName: who.name || booking.name,
          contact: who.email || booking.email, method: "email",
          serviceLabel: `${booking.serviceName} — balance`, bookingId: booking.id,
          origin: booking.origin || siteUrlFor(req),
        });
        booking.paylinkId = out.id;
        await saveBooking(booking);
        await logAudit(session, "bookings.pay-link", `${booking.serviceName} — ${booking.date} ${booking.time} · card link sent for ${money(due)}`);
        return res.status(200).json({ url: out.url, paylinkId: out.id, emailed: true });
      }
      if (b.view === "bookings" && b.action === "resend-confirmation" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        booking.emailSent = false;
        const emailed = await sendBookingConfirmation(booking);
        await logAudit(session, "bookings.resend-confirmation", `${booking.serviceName} — ${booking.date} ${booking.time}`);
        return res.status(200).json({ ok: true, emailed });
      }
      if (b.view === "bookings" && b.action === "email-client" && b.bookingId) {
        const booking = await getBooking(b.bookingId);
        if (!booking) return res.status(404).json({ error: "Booking not found." });
        const subject = String(b.subject || "").trim();
        const message = String(b.message || "").trim();
        if (!subject || !message) return res.status(400).json({ error: "Add a subject and a message." });
        if (subject.length > 200 || message.length > 4000) {
          return res.status(400).json({ error: "That message is too long — keep it under 4,000 characters." });
        }
        const who = attendeeOf(booking);
        const to = [booking.email];
        if (booking.forWhom === "friend" && booking.guestEmail && booking.guestEmail !== booking.email) to.push(booking.guestEmail);
        const emailed = await sendEmail({
          to,
          subject: subject.startsWith("In2Skin") ? subject : `In2Skin — ${subject}`,
          html: `<p>Hi ${escapeHtml(String(who.name || "").split(" ")[0] || "there")},</p><p>${escapeHtml(message).replace(/\n/g, "<br/>")}</p><p>— In2Skin, Bolton<br/>${PHONE_DISPLAY}</p>`,
        });
        await logAudit(session, "bookings.email-client", `note to ${booking.email} — ${subject.slice(0, 100)}`);
        return res.status(200).json({ ok: true, emailed });
      }
      return res.status(400).json({ error: "Nothing to save — check the action and try again." });
    }
    if ((req.query || {}).view === "transfer-hours") {
      const settings = await getSettings();
      return res.status(200).json({ settings, status: transferStatus(settings) });
    }
    if ((req.query || {}).view === "settings") {
      const bufferMins = await getBufferMins();
      const blocks = await listBlocks();
      const meetLink = await getMeetLink();
      const maxBookingsPerDay = await getMaxBookingsPerDay();
      return res.status(200).json({ bufferMins, blocks, meetLink, maxBookingsPerDay, google: await googleStatus() });
    }
    // Google connection status for the dashboard settings card — connected
    // or not, and when. Never carries any token.
    if ((req.query || {}).view === "google-connect") {
      return res.status(200).json(await googleStatus());
    }
    if ((req.query || {}).view === "consult-requests") {
      const requests = await listConsultRequests();
      return res.status(200).json({ requests });
    }
    if ((req.query || {}).view === "messages") {
      const messages = await listMessages();
      return res.status(200).json({ messages });
    }
    if ((req.query || {}).view === "counts") {
      const since = String((req.query || {}).since || "");
      const messages = await listMessages();
      const unreadMessages = messages.filter((m) => !m.read).length;
      const events = listEventsSince(await listEvents(), since);
      // Reminder sweep for today's video consultations: Vercel Hobby
      // crons run at most once a day, so the 1-hour-before reminder
      // rides this poll (only fires while the dashboard is open).
      // Never throws — a reminder failure must not break the poll.
      await sendDueConsultReminders();
      // Same ride: gift certificates scheduled for today go out on
      // this poll — no cron, no new function (see sendDueGiftCertificates).
      await sendDueGiftCertificates();
      return res.status(200).json({
        unreadMessages,
        events,
        finishChecks: await dueFinishChecks(),
        badge: await badgeCount(),
        badgeBreakdown: await badgeBreakdown(),
        pushConfigured: pushConfigured(),
        vapidPublicKey: pushPublicKey(),
        pushDetail: pushDetail(),
      });
    }
    if ((req.query || {}).view === "backup" && (req.query || {}).status === "1") {
      const lastMonthly = await kvGet("backup:lastMonthly");
      const lastWeekly = await kvGet("backup:lastWeekly");
      return res.status(200).json({ monthlyActive: !!lastMonthly, lastMonthly: lastMonthly || null, lastWeekly: lastWeekly || null });
    }
    if ((req.query || {}).view === "backup") {
      const backup = await exportBackup();
      return res.status(200).json(backup);
    }
    if ((req.query || {}).view === "audit") {
      const entries = await listAudit(100);
      return res.status(200).json({ entries });
    }
    if ((req.query || {}).view === "catalog") {
      // One row per treatment (Nov 20, 2026): SERVICES carries both
      // needling ids under the one combined name — the dropdown shows it
      // once (nano-needling, the current id, wins).
      return res.status(200).json({
        services: dedupeServicesByName(SERVICES), combos: COMBOS,
        quietPremiumCents: QUIET_PREMIUM_CENTS,
      });
    }
    if ((req.query || {}).view === "referrals") {
      const refs = await listReferrals();
      return res.status(200).json({
        referrals: refs.map((r) => ({
          code: r.code, name: r.name, email: r.email, phone: r.phone,
          creditCents: r.creditCents || 0, creditUsedCents: r.creditUsedCents || 0,
          freeReflexology: r.freeReflexology || 0, paidCount: r.paidCount || 0,
          referred: r.referred || [], createdAt: r.createdAt,
        })),
      });
    }
    if ((req.query || {}).view === "codes") {
      const gifts = await listGifts();
      return res.status(200).json({
        codes: gifts.map((g) => ({
          code: g.code, kind: g.kind || "gift", status: giftDisplayStatus(g),
          buyerName: g.buyerName, buyerEmail: g.buyerEmail,
          recipientName: g.recipientName, recipientEmail: g.recipientEmail,
          holderName: g.holderName || g.recipientName || "",
          holderEmail: g.holderEmail || g.recipientEmail || "",
          voucherLabel: g.voucherLabel || "",
          originalCents: g.originalCents, balanceCents: g.balanceCents,
          uses: g.uses || [], createdAt: g.createdAt, suggestedUseBy: g.suggestedUseBy || null,
        })),
      });
    }
    if ((req.query || {}).view === "reports") {
      const { from, to } = req.query || {};
      const today = dateKey(new Date());
      const toStr = /^\d{4}-\d{2}-\d{2}$/.test(to || "") ? to : today;
      let fromStr = /^\d{4}-\d{2}-\d{2}$/.test(from || "") ? from : null;
      if (!fromStr) {
        const d = new Date(toStr + "T00:00:00");
        d.setDate(d.getDate() - 30);
        fromStr = dateKey(d);
      }
      const bookings = await listBookingsRange(fromStr, toStr);
      const payments = await listPayments(fromStr, toStr);
      // Per-client history, grouped by the attendee's email.
      const clientsMap = new Map();
      for (const bk of bookings) {
        const who = attendeeOf(bk);
        const key = (who.email || bk.email || "").toLowerCase();
        if (!key) continue;
        if (!clientsMap.has(key)) {
          clientsMap.set(key, {
            name: who.name || "", email: key, phone: who.phone || "",
            bookings: [], payments: [], totalOwedCents: 0, totalPaidCents: 0,
          });
        }
        const c = clientsMap.get(key);
        c.bookings.push(publicBooking(bk));
        c.totalOwedCents += bk.amountCents || 0;
        c.totalPaidCents += bk.amountPaidCents || 0;
        if (who.name && !c.name) c.name = who.name;
        if (who.phone && !c.phone) c.phone = who.phone;
      }
      const unlinked = [];
      for (const p of payments) {
        let key = null;
        if (p.bookingId) {
          const bk = bookings.find((x) => x.id === p.bookingId);
          if (bk) key = (attendeeOf(bk).email || bk.email || "").toLowerCase();
        }
        if (!key && p.email) key = String(p.email).toLowerCase();
        if (key && clientsMap.has(key)) clientsMap.get(key).payments.push(publicPayment(p));
        else unlinked.push(publicPayment(p));
      }
      const clients = [...clientsMap.values()].sort((a, b) => b.totalPaidCents - a.totalPaidCents);
      // Revenue collected: what bookings actually took in, plus pay-on-the-
      // spot payments that are NOT tied to a booking (a booking-linked one
      // is already counted through the booking's amountPaidCents — counting
      // it again would double it). Booking payment records are the audit
      // trail for the same money, so they are not added either.
      const revenueCollectedCents = bookings.reduce((n, bk) => n + (bk.amountPaidCents || 0), 0)
        + payments.filter((p) => p.kind === "pay-spot" && !p.bookingId).reduce((n, p) => n + (p.amountCents || 0), 0);
      const outstandingCents = bookings
        .filter((bk) => !["cancelled", "no-show"].includes(bk.status))
        .reduce((n, bk) => n + balanceDue(bk), 0);
      return res.status(200).json({
        from: fromStr, to: toStr,
        totals: {
          bookingsCount: bookings.length,
          completedCount: bookings.filter((bk) => bk.status === "completed").length,
          cancelledCount: bookings.filter((bk) => bk.status === "cancelled").length,
          noShowCount: bookings.filter((bk) => bk.status === "no-show").length,
          unpaidCount: bookings.filter((bk) => bk.status === "unpaid").length,
          clientsCount: clients.length,
          revenueCollectedCents, outstandingCents,
          revenueCollected: money(revenueCollectedCents), outstanding: money(outstandingCents),
        },
        clients,
        payments: payments.map(publicPayment),
        unlinkedPayments: unlinked,
      });
    }
    if ((req.query || {}).view === "payments") {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || "") ? req.query.date : dateKey(new Date());
      const spot = await listPayments(date, date);
      const bookings = (await listBookingsForDate(date)).filter((b) => ["paid", "deposit-paid", "consultation", "unpaid"].includes(b.status));
      // Booking payment records are the audit trail for money already in a
      // booking's amountPaidCents — only pay-on-the-spot payments with no
      // booking add to the total, or the day's cash would count twice.
      const spotTotal = spot.filter((p) => !p.bookingId).reduce((n, p) => n + (p.amountCents || 0), 0);
      const totalCents = spotTotal
        + bookings.reduce((n, b) => n + (b.amountPaidCents || 0), 0);
      return res.status(200).json({
        date,
        totalCents,
        total: money(totalCents),
        paySpot: spot,
        bookings: bookings.map(publicBooking),
      });
    }
    const { from, to } = req.query || {};
    const today = dateKey(new Date());
    const fromStr = /^\d{4}-\d{2}-\d{2}$/.test(from || "") ? from : today;
    let toStr = /^\d{4}-\d{2}-\d{2}$/.test(to || "") ? to : null;
    if (!toStr) {
      const d = new Date(fromStr + "T00:00:00");
      d.setDate(d.getDate() + 30);
      toStr = dateKey(d);
    }
    const bookings = await listBookingsRange(fromStr, toStr);
    const meetLink = await getMeetLink();
    return res.status(200).json({
      from: fromStr,
      to: toStr,
      meetLink,
      bookings: bookings.map(publicBooking),
    });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};
