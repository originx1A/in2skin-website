// node tests/move-end-time.test.js — Dec 9, 2026: the Move panel can
// stretch or shorten an appointment's end time (Tony: Lynda's Dec 16
// Classic Facial is 9:30–11:00, not 9:30–10:25). Server side is pure
// functions here; the dashboard panel and the move POST are verified
// live against the deployed dashboard.
const assert = require("assert");
const S = require("../lib/schedule");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };
const throws = (fn) => { let ok = false; try { fn(); } catch (e) { ok = true; } assert(ok, "expected a throw"); };
const now = new Date().toISOString();
const paid = (over) => Object.assign({ status: "paid", createdAt: now }, over);

// --- parseEndTime: a valid stretch ---
t("Lynda's stretch: 9:30 to 11:00 is 660 minutes", () => {
  assert.strictEqual(S.parseEndTime("11:00", 570, 55, "Classic Facial"), 660);
});
t("end at 9:00 PM exactly is allowed", () => {
  assert.strictEqual(S.parseEndTime("21:00", 570, 55, "Classic Facial"), 1260);
});
t("two people need their combined minutes: 9:00 to 11:30 for 135 minutes", () => {
  assert.strictEqual(S.parseEndTime("11:30", 540, 135, "Lynda + Marie"), 690);
});

// --- parseEndTime: refusals, in plain words ---
t("end before start is refused", () => {
  throws(() => S.parseEndTime("09:00", 570, 55, "Classic Facial"));
});
t("end past 9:00 PM is refused", () => {
  throws(() => S.parseEndTime("21:30", 570, 55, "Classic Facial"));
});
t("end too soon is refused: Classic needs 55 minutes, earliest end 10:25 AM", () => {
  throws(() => S.parseEndTime("10:00", 570, 55, "Classic Facial"));
});
t("two people, end too soon is refused: 11:00 is only 120 of 135 minutes", () => {
  throws(() => S.parseEndTime("11:00", 540, 135, "Lynda + Marie"));
});
t("a nonsense end time is refused", () => {
  throws(() => S.parseEndTime("half past", 570, 55, "Classic Facial"));
});

// --- slotTaken with the stretched length: the overlap re-check ---
t("stretched 9:30–11:30 runs into the 12:00 booking; unstretched 55 minutes fits", () => {
  const day = [paid({ service: "classic-facial", addons: [], time: "12:00 PM" })];
  assert(S.slotTaken(day, 570, 120, { bufferMins: 60, blocks: [] }));
  assert(!S.slotTaken(day, 570, 55, { bufferMins: 60, blocks: [] }));
});
t("Lynda's 9:30–11:00 stretch fits on an empty day", () => {
  assert(!S.slotTaken([], 570, 90, { bufferMins: 60, blocks: [] }));
});

console.log(n + " move end-time tests passed");
