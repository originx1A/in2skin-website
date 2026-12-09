// node tests/edit-button-timeline-taps.test.js — Dec 9, 2026: Tony
// looked at the Dec 16 day view on his phone and asked where the
// Edit button is. There was none — the edit ("Ends at") lived inside
// the Move panel. Now every booking row carries a gold Edit button,
// first in the row, opening the same Move panel. And every day-view
// timeline bar is tappable: booked → its row (with Edit), gap → its
// gap row, personal time → its block row, open → the book/block
// choice as before. Nothing on the day view is dead.
//
// The shipped functions are run here against stubbed DOM, as in
// move-keep-start.test.js. No real KV, no real email, no live page.
const assert = require("assert");
const fs = require("fs"), path = require("path");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };

const html = fs.readFileSync(path.join(__dirname, "..", "admin", "dashboard.html"), "utf8");
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert(start >= 0, name + " not found in dashboard.html");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error("unbalanced braces in " + name);
}

// --- stubs for the shipped timeline code ---
function mcalIsSunday() { return false; }
function todayKey() { return "2026-12-16"; }
function mcalMinLabel(min) {
  const h = Math.floor(min / 60), m = min % 60, ap = h >= 12 ? "PM" : "AM", h12 = h % 12 || 12;
  return h12 + ":" + String(m).padStart(2, "0") + " " + ap;
}
function mcalBookingNames(b) { return b.name; }
const boxes = {};
global.document = { getElementById: (id) => boxes[id] || null };
const timeouts = [];
global.setTimeout = (fn, ms) => { timeouts.push({ fn, ms }); return 0; };

eval(extractFn(html, "esc"));
eval(extractFn(html, "mcalSegLabel"));
eval(extractFn(html, "renderTimeline"));
eval(extractFn(html, "mcalScrollToDayRow"));

const lynda = { id: "bk-lynda", name: "Lynda", serviceLabel: "Classic Facial", serviceName: "Classic Facial", service: "classic-facial" };
const lunch = { id: "blk-1", reason: "Lunch" };
const dayInfo = { segments: [
  { start: 540, end: 570, kind: "open", ref: null },
  { start: 570, end: 660, kind: "book", ref: lynda },
  { start: 660, end: 720, kind: "gap", ref: lynda },
  { start: 720, end: 780, kind: "personal", ref: lunch },
] };
boxes.mcalTimeline = { innerHTML: "" };

// --- renderTimeline: every bar is a button ---
t("booked bar renders as a button with the booking id", () => {
  renderTimeline("2026-12-16", dayInfo);
  const out = boxes.mcalTimeline.innerHTML;
  assert(out.includes('<button type="button" class="tl-seg book"'), "booked bar must be a button, got: " + out);
  assert(out.includes('data-mcal-seg-book="bk-lynda"'));
  assert(out.includes("tap to see the booking"));
  assert(!out.includes('<div class="tl-seg book"'), "booked bar must not be a dead div");
});
t("gap bar renders as a button naming the booking it follows", () => {
  renderTimeline("2026-12-16", dayInfo);
  const out = boxes.mcalTimeline.innerHTML;
  assert(out.includes('<button type="button" class="tl-seg gap"'));
  assert(out.includes('data-mcal-seg-gap="bk-lynda"'));
  assert(out.includes("room reset after Lynda"));
  assert(!out.includes('<div class="tl-seg gap"'));
});
t("personal-time bar renders as a button with the block id", () => {
  renderTimeline("2026-12-16", dayInfo);
  const out = boxes.mcalTimeline.innerHTML;
  assert(out.includes('<button type="button" class="tl-seg personal"'));
  assert(out.includes('data-mcal-seg-block="blk-1"'));
  assert(out.includes("Personal time"));
  assert(!out.includes('<div class="tl-seg personal"'));
});
t("open bar still offers the book/block choice", () => {
  renderTimeline("2026-12-16", dayInfo);
  const out = boxes.mcalTimeline.innerHTML;
  assert(out.includes('data-mcal-open-start="540"'));
  assert(out.includes('data-mcal-open-end="570"'));
});
t("past day: open bar is a dead div, booked bar is still a button", () => {
  renderTimeline("2026-12-01", dayInfo);
  const out = boxes.mcalTimeline.innerHTML;
  assert(out.includes('<div class="tl-seg open"'), "past open stretch stays a div");
  assert(out.includes('data-mcal-seg-book="bk-lynda"'), "past booking bar still taps to its row");
});

// --- mcalScrollToDayRow: jump + flash ---
function fakeRow() {
  const cls = new Set();
  const calls = [];
  return {
    calls, _cls: cls,
    classList: { add(c) { cls.add(c); }, remove(c) { cls.delete(c); }, has(c) { return cls.has(c); } },
    scrollIntoView(opts) { calls.push(opts); },
  };
}
function fakeList(rowBySel) {
  return { querySelector(sel) { return rowBySel[sel] || null; } };
}
t("booking tap scrolls its day-list row into view and flashes it", () => {
  const row = fakeRow();
  boxes.mcalDayList = fakeList({ '[data-mcal-booking="bk-lynda"]': row });
  timeouts.length = 0;
  mcalScrollToDayRow("booking", "bk-lynda");
  assert.strictEqual(row.calls.length, 1);
  assert.strictEqual(row.calls[0].block, "center");
  assert(row._cls.has("tl-flash"));
  assert.strictEqual(timeouts.length, 1);
  assert.strictEqual(timeouts[0].ms, 2500);
  timeouts[0].fn();
  assert(!row._cls.has("tl-flash"), "flash clears itself");
});
t("gap tap targets the gap row, block tap targets the block row", () => {
  const gapRow = fakeRow(), blkRow = fakeRow();
  boxes.mcalDayList = fakeList({ '[data-mcal-gap="bk-lynda"]': gapRow, '[data-mcal-block="blk-1"]': blkRow });
  mcalScrollToDayRow("gap", "bk-lynda");
  assert.strictEqual(gapRow.calls.length, 1);
  assert(gapRow._cls.has("tl-flash"));
  mcalScrollToDayRow("block", "blk-1");
  assert.strictEqual(blkRow.calls.length, 1);
  assert(blkRow._cls.has("tl-flash"));
});
t("tap with no matching row does nothing and throws nothing", () => {
  boxes.mcalDayList = fakeList({});
  mcalScrollToDayRow("booking", "no-such-id");
});

// --- Edit button wiring (string-level, on the shipped source) ---
t("bookingRow carries a gold Edit button first, before Move", () => {
  const br = extractFn(html, "bookingRow");
  const ei = br.indexOf('data-act="edit"');
  const mi = br.indexOf('data-act="move"');
  assert(ei >= 0, "Edit button missing from bookingRow");
  assert(mi >= 0, "Move button missing from bookingRow");
  assert(ei < mi, "Edit must come before Move in the row");
  assert(br.includes('class="btn btn-book btn-book-sm" type="button" data-act="edit"'), "Edit must be the gold btn-book style, not a ghost button");
  assert(br.includes(">Edit</button>"));
});
t("Edit only shows on upcoming bookings, next to Move", () => {
  const br = extractFn(html, "bookingRow");
  const up = br.indexOf("if (upcoming){");
  const email = br.indexOf('if (b.status !== "cancelled")');
  assert(up >= 0 && email > up);
  assert(br.slice(up, email).includes('data-act="edit"'), "Edit must live inside the upcoming block");
});
t("Edit opens the same Move panel as Move", () => {
  const h = extractFn(html, "onCalRowClick");
  assert(h.includes('kind === "move" || kind === "edit"'), "onCalRowClick must treat edit like move");
});
t("day-list rows carry the anchors the timeline taps need", () => {
  assert(extractFn(html, "bookingRow").includes('data-mcal-booking="'), "booking row needs data-mcal-booking");
  assert(extractFn(html, "blockRow").includes('data-mcal-block="'), "block row needs data-mcal-block");
  assert(html.includes('data-mcal-gap="'), "gap row needs data-mcal-gap");
});
t("calendar listener handles all three segment taps", () => {
  assert(html.includes('data-mcal-seg-book'), "listener must handle seg-book");
  assert(html.includes('data-mcal-seg-gap'), "listener must handle seg-gap");
  assert(html.includes('data-mcal-seg-block'), "listener must handle seg-block");
});
t("CSS: every timeline button shows a pointer, flash outline exists", () => {
  assert(html.includes("button.tl-seg { cursor:pointer; }"));
  assert(html.includes(".after-item.tl-flash"));
});

console.log(n + " edit button + timeline tap tests passed");
