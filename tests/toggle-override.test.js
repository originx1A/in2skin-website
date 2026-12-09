// node tests/toggle-override.test.js — In2Skin dashboard toggle + override (Tony Dec 9, 2026)
// (a) block-add refuses when a booking overlaps the block window, and saves when none does
// (b) a walk-in with the override flag books 30 min after a previous booking; the same
//     booking without the flag is refused
// (c) the override never overlaps another appointment's treatment time, never books
//     into a blocked window, and the next booking after an overridden one still
//     needs its normal hour
// Local functions only — no live KV store, no network. The block-add HTTP handler
// calls overlappingBookingsForBlock (extracted from it, not copied), and buildBooking
// passes the override flag through to slotTaken only for admin walk-ins.
const assert = require("assert");
const { slotTaken } = require("../lib/schedule");
const { overlappingBookingsForBlock } = require("../lib/studio");

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };
const now = new Date().toISOString();
const paid = (time, service) => ({ id: "bk_" + time + "_" + (service || "classic-facial"), time, service: service || "classic-facial", status: "paid", createdAt: now });
// Classic Facial, 9:00 AM: treatment 9:00–9:55, +60 min reset → occupied until 10:55.
const day = [paid("9:00 AM")];

// ---- (a) block conflict rule: treatment time only, no reset after a booking ----
t("block 9:30-11:00 overlaps the 9:00 treatment -> refuse", () => {
  const hit = overlappingBookingsForBlock(day, 570, 660);
  assert.strictEqual(hit.length, 1);
  assert.strictEqual(hit[0].time, "9:00 AM");
});
t("block 9:00-9:30 overlaps the 9:00 treatment -> refuse", () => {
  assert.strictEqual(overlappingBookingsForBlock(day, 540, 570).length, 1);
});
t("block 11:00-12:00 (after the 9:55 treatment end) -> save", () => {
  assert.strictEqual(overlappingBookingsForBlock(day, 660, 720).length, 0);
});
t("block starting exactly at the 9:55 treatment end -> save (no reset after a booking)", () => {
  assert.strictEqual(overlappingBookingsForBlock(day, 595, 630).length, 0);
});
t("cancelled booking in the window does not block a block-off -> save", () => {
  const list = [{ ...day[0], status: "cancelled" }];
  assert.strictEqual(overlappingBookingsForBlock(list, 570, 660).length, 0);
});
t("no-show booking in the window does not block a block-off -> save", () => {
  const list = [{ ...day[0], status: "no-show" }];
  assert.strictEqual(overlappingBookingsForBlock(list, 570, 660).length, 0);
});
t("empty day -> save", () => {
  assert.strictEqual(overlappingBookingsForBlock([], 570, 660).length, 0);
});

// ---- (b) override flag: 30 min / immediately after the previous booking ----
t("10:30 AM (visit ended 9:55, normally free 11:00) refused WITHOUT the override", () => {
  assert.strictEqual(slotTaken(day, 630, 55, { bufferMins: 60, blocks: [] }), true);
});
t("10:30 AM books WITH the override", () => {
  assert.strictEqual(slotTaken(day, 630, 55, { bufferMins: 60, blocks: [], overrideGap: true }), false);
});
t("10:00 AM (immediately after the 9:55 treatment end) refused WITHOUT the override", () => {
  assert.strictEqual(slotTaken(day, 600, 55, { bufferMins: 60, blocks: [] }), true);
});
t("10:00 AM books WITH the override", () => {
  assert.strictEqual(slotTaken(day, 600, 55, { bufferMins: 60, blocks: [], overrideGap: true }), false);
});
t("11:00 AM books even without the override (normal rule)", () => {
  assert.strictEqual(slotTaken(day, 660, 55, { bufferMins: 60, blocks: [] }), false);
});

// ---- (c) override limits ----
t("override cannot book on top of another treatment time (9:30 AM)", () => {
  assert.strictEqual(slotTaken(day, 570, 55, { bufferMins: 60, blocks: [], overrideGap: true }), true);
});
t("override cannot book into a blocked window (12:00 block, 12:00 start)", () => {
  const blocks = [{ startMin: 720, endMin: 780 }];
  assert.strictEqual(slotTaken(day, 720, 55, { bufferMins: 60, blocks, overrideGap: true }), true);
});
t("override cannot book into a blocked window (12:00 block, 12:30 start)", () => {
  const blocks = [{ startMin: 720, endMin: 780 }];
  assert.strictEqual(slotTaken(day, 750, 55, { bufferMins: 60, blocks, overrideGap: true }), true);
});
t("override cannot push its own reset into a block (11:00 start, block from 12:00)", () => {
  const blocks = [{ startMin: 720, endMin: 780 }];
  assert.strictEqual(slotTaken(day, 660, 55, { bufferMins: 60, blocks, overrideGap: true }), true);
});
t("override books clear of a block (10:30 start, block from 12:30)", () => {
  const blocks = [{ startMin: 750, endMin: 810 }];
  assert.strictEqual(slotTaken(day, 630, 55, { bufferMins: 60, blocks, overrideGap: true }), false);
});
t("override's own reset still guards the NEXT booking (11:30 start, next at 1:00 PM)", () => {
  const withNext = [paid("9:00 AM"), paid("1:00 PM")];
  assert.strictEqual(slotTaken(withNext, 690, 55, { bufferMins: 60, blocks: [], overrideGap: true }), true);
});
t("override fits before the next booking when its reset clears it (10:30 start, next at 1:00 PM)", () => {
  const withNext = [paid("9:00 AM"), paid("1:00 PM")];
  assert.strictEqual(slotTaken(withNext, 630, 55, { bufferMins: 60, blocks: [], overrideGap: true }), false);
});
t("the booking after an overridden one still needs its normal hour (11:30, no override)", () => {
  const afterOverride = [paid("9:00 AM"), paid("10:30 AM")];
  assert.strictEqual(slotTaken(afterOverride, 690, 55, { bufferMins: 60, blocks: [] }), true);
});

console.log(n + " toggle/override tests passed");
