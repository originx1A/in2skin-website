// node tests/booking-rebuild.test.js — Dec 9, 2026 rebuild: multiple
// treatments in one booking, picked end time, phone-optional walk-ins
// (server side is pure-function tests here; the phone rule and the
// walk-in POST are verified live against the deployed dashboard).
const assert = require("assert");
const S = require("../lib/schedule");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };
const throws = (fn) => { let ok = false; try { fn(); } catch (e) { ok = true; } assert(ok, "expected a throw"); };
const now = new Date().toISOString();
const paid = (over) => Object.assign({ status: "paid", createdAt: now }, over);

// --- addons: whole treatments as extras (admin walk-in only) ---
t("strict addons still reject a whole treatment as an extra", () => {
  throws(() => S.normalizeAddons(["classic-facial"]));
});
t("allowFull accepts a whole treatment as an extra", () => {
  assert.deepStrictEqual(S.normalizeAddons(["classic-facial"], true), ["classic-facial"]);
});
t("allowFull still rejects a bundle as an extra", () => {
  throws(() => S.normalizeAddons(["combo-classic"], true));
});
t("allowFull still rejects a consultation as an extra", () => {
  throws(() => S.normalizeAddons(["consultation"], true));
});
t("allowFull dedupes a repeated extra", () => {
  assert.deepStrictEqual(S.normalizeAddons(["classic-facial", "classic-facial"], true), ["classic-facial"]);
});

// --- duration + price: the sum of all picked treatments ---
t("Anti-Aging + Classic = 135 minutes", () => {
  assert.strictEqual(S.durationForBooking("anti-aging-facial", ["classic-facial"], true), 135);
});
t("strict duration still refuses a whole treatment as an extra", () => {
  throws(() => S.durationForBooking("anti-aging-facial", ["classic-facial"]));
});
t("Anti-Aging + Classic = $210 regular", () => {
  assert.strictEqual(S.baseCentsFor("anti-aging-facial", ["classic-facial"], "regular", true), 21000);
});
t("Private Hours premium applies once, not per treatment ($225)", () => {
  assert.strictEqual(S.baseCentsFor("anti-aging-facial", ["classic-facial"], "after", true), 22500);
});
t("existing enhancement add-on unchanged: Classic + NANO = $150", () => {
  assert.strictEqual(S.baseCentsFor("classic-facial", ["nano-needling"], "regular"), 15000);
});

// --- bookingMins: stored bookings occupy their true length ---
t("bookingMins sums main + extras (135)", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "anti-aging-facial", addons: ["classic-facial"], time: "9:00 AM" })), 135);
});
t("bookingMins uses a picked end when it is longer (9:00–11:00 = 120)", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], time: "9:00 AM", endMin: 660 })), 120);
});
t("bookingMins keeps the treatments when the picked end is shorter", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], time: "9:00 AM", endMin: 570 })), 55);
});

// --- slotTaken: the extra time and the picked end both block ---
t("multi-treatment booking blocks 11:00 AM, frees 12:30 PM", () => {
  const day = [paid({ service: "anti-aging-facial", addons: ["classic-facial"], time: "9:00 AM" })];
  assert(S.slotTaken(day, 660, 55, { bufferMins: 60, blocks: [] }));
  assert(!S.slotTaken(day, 750, 55, { bufferMins: 60, blocks: [] }));
});
t("picked end blocks 11:00 AM where the treatment alone would not", () => {
  const withEnd = [paid({ service: "classic-facial", addons: [], time: "9:00 AM", endMin: 660 })];
  const plain = [paid({ service: "classic-facial", addons: [], time: "9:00 AM" })];
  assert(S.slotTaken(withEnd, 660, 55, { bufferMins: 60, blocks: [] }));
  assert(!S.slotTaken(plain, 660, 55, { bufferMins: 60, blocks: [] }));
});

// --- freeTimes: the whole visit must fit ---
t("Anti-Aging + Classic fits at 9:00 but not 10:00 before a 1 PM booking", () => {
  const day = [paid({ service: "classic-facial", addons: [], time: "1:00 PM" })];
  const times = S.freeTimes("2026-12-16", "regular", "anti-aging-facial", day, { bufferMins: 60, blocks: [] }, ["classic-facial"], true);
  assert(times.includes("9:00 AM") && !times.includes("10:00 AM"));
});
t("Anti-Aging alone still fits at 10:00 before the same 1 PM booking", () => {
  const day = [paid({ service: "classic-facial", addons: [], time: "1:00 PM" })];
  const times = S.freeTimes("2026-12-16", "regular", "anti-aging-facial", day, { bufferMins: 60, blocks: [] }, [], false);
  assert(times.includes("10:00 AM"));
});

// --- fmtTime12 (picked-end error messages) ---
t("fmtTime12: 625 -> 10:25 AM, 1260 -> 9:00 PM", () => {
  assert.strictEqual(S.fmtTime12(625), "10:25 AM");
  assert.strictEqual(S.fmtTime12(1260), "9:00 PM");
});

console.log(n + " booking-rebuild tests passed");
