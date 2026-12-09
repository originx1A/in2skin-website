// node tests/max-per-day.test.js — bookings-per-day is a setting (Tony Dec 9, 2026):
// dayIsFull takes the cap as a third argument (default 4); cleanMaxBookingsPerDay
// validates the setting (whole number, 1 to 8). Pure functions only — the KV-backed
// getMaxBookingsPerDay is exercised through the API, not here.
const assert = require("assert");
const S = require("../lib/schedule.js");
const T = require("../lib/studio.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("PASS", name); };

const now = Date.now();
const bk = (status, createdAgoMin) => ({ status, service: "classic-facial", createdAt: new Date(now - createdAgoMin * 60000).toISOString() });
const four = [bk("paid", 5), bk("paid", 5), bk("paid", 5), bk("paid", 5)];

t("default cap is 4: 3 active is not full, 4 active is full", () => {
  assert.strictEqual(S.dayIsFull(four.slice(0, 3), now), false);
  assert.strictEqual(S.dayIsFull(four, now), true);
});
t("explicit cap 3: same 3 bookings are full, 2 are not", () => {
  assert.strictEqual(S.dayIsFull(four.slice(0, 3), now, 3), true);
  assert.strictEqual(S.dayIsFull(four.slice(0, 2), now, 3), false);
});
t("explicit cap 6: 4 active is not full, 6 active is full", () => {
  assert.strictEqual(S.dayIsFull(four, now, 6), false);
  assert.strictEqual(S.dayIsFull([...four, bk("paid", 5), bk("paid", 5)], now, 6), true);
});
t("cancelled bookings never count toward the cap", () => {
  const list = [...four, bk("cancelled", 5)];
  assert.strictEqual(S.dayIsFull(list, now, 5), false); // 4 active of a 5 cap
  assert.strictEqual(S.dayIsFull(list, now, 4), true);
});
t("pending booking whose 30-minute hold expired does not count", () => {
  const list = [bk("paid", 5), bk("paid", 5), bk("paid", 5), bk("pending", 31)];
  assert.strictEqual(S.dayIsFull(list, now, 4), false); // only 3 still hold a slot
  assert.strictEqual(S.dayIsFull(list, now, 3), true);
});
t("pending booking inside its 30-minute hold still counts", () => {
  const list = [bk("paid", 5), bk("paid", 5), bk("paid", 5), bk("pending", 10)];
  assert.strictEqual(S.dayIsFull(list, now, 4), true);
});
t("setting validation accepts 1 to 8 whole numbers", () => {
  [1, 3, 4, 5, 6, 8].forEach(v => assert.strictEqual(T.cleanMaxBookingsPerDay(v), v));
});
t("setting validation rejects 0, 9, fractions and non-numbers", () => {
  [0, 9, 2.5, "abc", null, undefined].forEach(v => assert.throws(() => T.cleanMaxBookingsPerDay(v)));
});
console.log(n + " max-per-day tests passed");
