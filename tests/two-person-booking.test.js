// node tests/two-person-booking.test.js — Dec 9, 2026: two people in
// ONE booking. Each person has their own name + treatments; totals
// sum across all people and all treatments (server side is pure
// functions here; the dashboard flow and the walk-in POST are verified
// live against the deployed dashboard).
const assert = require("assert");
const S = require("../lib/schedule");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };
const throws = (fn) => { let ok = false; try { fn(); } catch (e) { ok = true; } assert(ok, "expected a throw"); };
const now = new Date().toISOString();
const paid = (over) => Object.assign({ status: "paid", createdAt: now }, over);
const twoPeople = [
  { name: "Lynda", service: "classic-facial", addons: [] },
  { name: "Marie", service: "anti-aging-facial", addons: [] },
];

// --- peopleTotals: the sum across all people and all treatments ---
t("Lynda Classic + Marie Anti-Aging = 135 minutes", () => {
  assert.strictEqual(S.peopleTotals(twoPeople, "regular").mins, 135);
});
t("Lynda Classic + Marie Anti-Aging = $210 regular", () => {
  assert.strictEqual(S.peopleTotals(twoPeople, "regular").cents, 21000);
});
t("Private Hours premium applies once, not per person ($225)", () => {
  assert.strictEqual(S.peopleTotals(twoPeople, "after").cents, 22500);
});
t("the same treatment twice counts twice: two Classics = 110 minutes / $170", () => {
  const two = [
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: "Marie", service: "classic-facial", addons: [] },
  ];
  assert.strictEqual(S.peopleTotals(two, "regular").mins, 110);
  assert.strictEqual(S.peopleTotals(two, "regular").cents, 17000);
});
t("extras on the second person count: Marie Anti-Aging + Light Therapy = 155 minutes", () => {
  const p = [
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: "Marie", service: "anti-aging-facial", addons: ["light-therapy"] },
  ];
  assert.strictEqual(S.peopleTotals(p, "regular").mins, 155);
  assert.strictEqual(S.peopleTotals(p, "regular").cents, 26500);
});
t("four people sum: 2 Classics + Anti-Aging + Reflexology = 210 minutes", () => {
  const four = [
    { name: "A", service: "classic-facial", addons: [] },
    { name: "B", service: "classic-facial", addons: [] },
    { name: "C", service: "anti-aging-facial", addons: [] },
    { name: "D", service: "reflexology", addons: [] },
  ];
  assert.strictEqual(S.peopleTotals(four, "regular").mins, 210);
});

// --- normalizePeople: validation ---
t("normalizePeople cleans a two-person list", () => {
  assert.deepStrictEqual(S.normalizePeople(twoPeople), twoPeople);
});
t("normalizePeople refuses one person", () => {
  throws(() => S.normalizePeople([{ name: "Lynda", service: "classic-facial", addons: [] }]));
});
t("normalizePeople refuses five people", () => {
  const five = [1, 2, 3, 4, 5].map((i) => ({ name: "P" + i, service: "classic-facial", addons: [] }));
  throws(() => S.normalizePeople(five));
});
t("normalizePeople refuses a missing name", () => {
  throws(() => S.normalizePeople([
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: " ", service: "classic-facial", addons: [] },
  ]));
});
t("normalizePeople refuses a consultation in the list", () => {
  throws(() => S.normalizePeople([
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: "Marie", service: "consultation", addons: [] },
  ]));
});
t("normalizePeople refuses both needlings in one visit", () => {
  throws(() => S.normalizePeople([
    { name: "Lynda", service: "microneedling", addons: [] },
    { name: "Marie", service: "classic-facial", addons: ["nano-needling"] },
  ]));
});
t("normalizePeople refuses a bundle as a person's extra", () => {
  throws(() => S.normalizePeople([
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: "Marie", service: "anti-aging-facial", addons: ["combo-classic"] },
  ]));
});

// --- bookingMins: a stored two-person booking occupies the combined length ---
t("bookingMins sums both people (135)", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], people: twoPeople, time: "9:00 AM" })), 135);
});
t("bookingMins uses a picked end when it is longer (9:00–11:30 = 150)", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], people: twoPeople, time: "9:00 AM", endMin: 690 })), 150);
});
t("bookingMins keeps the treatments when the picked end is shorter", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], people: twoPeople, time: "9:00 AM", endMin: 600 })), 135);
});
t("bookingMins without people is unchanged (Classic = 55)", () => {
  assert.strictEqual(S.bookingMins(paid({ service: "classic-facial", addons: [], time: "9:00 AM" })), 55);
});

// --- slotTaken: the combined visit + the hour gap block the right times ---
t("two-person booking blocks 11:00 AM, frees 12:30 PM", () => {
  const day = [paid({ service: "classic-facial", addons: [], people: twoPeople, time: "9:00 AM" })];
  assert(S.slotTaken(day, 660, 55, { bufferMins: 60, blocks: [] }));
  assert(!S.slotTaken(day, 750, 55, { bufferMins: 60, blocks: [] }));
});
t("two Classics block 11:00 AM where one Classic would not", () => {
  const two = [
    { name: "Lynda", service: "classic-facial", addons: [] },
    { name: "Marie", service: "classic-facial", addons: [] },
  ];
  const day = [paid({ service: "classic-facial", addons: [], people: two, time: "9:00 AM" })];
  assert(S.slotTaken(day, 660, 55, { bufferMins: 60, blocks: [] }));
});

// --- freeTimes with a duration override: the whole visit must fit ---
t("135-minute visit fits at 9:00 but not 10:00 before a 1 PM booking", () => {
  const day = [paid({ service: "classic-facial", addons: [], time: "1:00 PM" })];
  const times = S.freeTimes("2026-12-16", "regular", "classic-facial", day, { bufferMins: 60, blocks: [] }, [], false, 135);
  assert(times.includes("9:00 AM") && !times.includes("10:00 AM"));
});
t("without the override the same service fits at 10:00", () => {
  const day = [paid({ service: "classic-facial", addons: [], time: "1:00 PM" })];
  const times = S.freeTimes("2026-12-16", "regular", "classic-facial", day, { bufferMins: 60, blocks: [] }, [], false);
  assert(times.includes("10:00 AM"));
});

console.log(n + " two-person booking tests passed");
